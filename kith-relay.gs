/* RELAY · kith-relay.gs · v9 · goes in the "KITH whatsapp" project (the web app: Deploy → New version after pasting) ====
   KITH WHATSAPP + TEXT + EMAIL + STRIPE RELAY  ·  kith-relay.gs  ·  v8 (1 Dec 2026)
   =============================================================================
   Paste this whole file into a Google Apps Script project, set the Script
   Properties below, and Deploy → New deployment → Web app:
       Execute as: Me      Who has access: Anyone
   Paste the /exec address into the CRM:  ⚙ Settings → Channels.

   What it does
     1. SEND      the CRM posts {action:'send', ...}; this sends it through the
                  WhatsApp Cloud API and hands back the message id.
     2. STATUS    Meta tells this script when each message is sent, delivered
                  and read. Kept in the CRM database (jobs row '__wa_status__')
                  so the Awaiting Decision screen can show ✓ / ✓✓ / blue ✓✓.
     3. REPLIES   customer messages land in the unified Inbox (through the
                  inbox), so a "YES" shows up against the job
                  it answers in Awaiting Decision.
     3b. PHOTOS   (v6) a photo, video, voice note or file a customer sends is
                  fetched from Meta and saved in Supabase Storage (bucket
                  MEDIA_BUCKET, default job-sheets, folder whatsapp/), so staff
                  see the real picture in KITH Chats. Captions are kept, and an
                  ad click (Click-to-WhatsApp) is saved with the message.
     4. EMAIL     the CRM posts {action:'email', ...}; this sends it from the
                  Gmail of the Google account the script is deployed under
                  (use kithcarsinfo@gmail.com), with the estimate PDF attached.
                  Works straight away — it doesn't need Meta at all.

   Updating from v2: paste this file over the old one, Save, then
   Deploy → Manage deployments → ✏ edit → Version: New version → Deploy.
   (Keeps the same /exec address.) Google asks once to allow Gmail — Allow.

   Script Properties (Project Settings → Script properties)
     META_TOKEN      permanent access token from Meta (System User token)
     PHONE_ID        WhatsApp phone number ID (not the number itself)
     VERIFY_TOKEN    any word you choose — typed again in Meta's webhook setup
     SHARED_SECRET   any long random phrase — typed again in the CRM Settings
     SB_URL          https://mxyrxyhvjndgjqupgstu.supabase.co
     SB_KEY          the Supabase anon key (same one the CRM uses)
     TWILIO_SID      Twilio Account SID (AC…)            ┐ text messages for
     TWILIO_TOKEN    Twilio Auth Token                    │ customers without
     TWILIO_FROM     the Twilio number (+44…) or a        │ WhatsApp (v4,
                     Messaging Service SID (MG…)          ┘ 29 Nov 2026)

     MEDIA_BUCKET    optional — Supabase Storage bucket for WhatsApp photos
                     (default job-sheets, the CRM's public photo bucket)

     STRIPE_KEY      Stripe restricted key (rk_live_…) — Payment Links,     ┐ deposit /
                     Prices, Products: Write · Checkout Sessions,          │ balance
                     Events: Read                                           ┘ links (v5)

   Stripe (dashboard.stripe.com → Developers → Webhooks → Add endpoint)
     Endpoint URL:   this script's /exec address
     Events:         checkout.session.completed

   Twilio (console.twilio.com → Phone Numbers → your number → Messaging)
     A message comes in → Webhook → this script's /exec address, HTTP POST

   Meta webhook (developers.facebook.com → your app → WhatsApp → Configuration)
     Callback URL:   this script's /exec address
     Verify token:   the VERIFY_TOKEN above
     Subscribe to:   messages
   ============================================================================= */

var GRAPH = 'https://graph.facebook.com/v20.0/';

function P(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------------------------------------------------------------- GET ----- */
// Meta checks the webhook with a GET before it will send anything.
function doGet(e) {
  var p = (e && e.parameter) || {};
  var lc = leadCall(p); if (lc) return lc;
  var vc = voiceCall(p); if (vc) return vc;
  var mc = missedCallFrom(p, null); if (mc) return mc;
  if (p['hub.mode'] === 'subscribe') {
    if (p['hub.verify_token'] === P('VERIFY_TOKEN')) return ContentService.createTextOutput(p['hub.challenge'] || '');
    return ContentService.createTextOutput('wrong verify token');
  }
  return json({ ok: true, relay: 'kith', version: 9 });
}

/* --------------------------------------------------------------- POST ----- */
function doPost(e) {
  // Twilio: a customer texted the KITH number (form post, not JSON)
  var tp = (e && e.parameter) || {};
  var lc = leadCall(tp); if (lc) return lc;
  var vc = voiceCall(tp); if (vc) return vc;
  var mc = missedCallFrom(tp, null); if (mc) return mc;
  if (tp.MessageSid && tp.From && tp.AccountSid) {
    if (P('TWILIO_SID') && tp.AccountSid === P('TWILIO_SID')) {
      try {
        saveIncoming({ id: tp.MessageSid, from: String(tp.From).replace(/\D/g, ''), timestamp: String(Math.floor(Date.now() / 1000)),
          type: 'text', text: { body: String(tp.Body || '') } }, '', 'sms');
      } catch (err) { console.error(err); }
    }
    return ContentService.createTextOutput('<Response></Response>').setMimeType(ContentService.MimeType.XML);
  }
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json({ ok: false, error: 'bad json' }); }

  // Meta webhook — statuses and incoming messages
  if (body.object === 'whatsapp_business_account') {
    try { handleWebhook(body); } catch (err) { console.error(err); }
    return json({ ok: true });
  }

  // Stripe webhook — a customer paid a deposit / balance link
  if (body.object === 'event' && body.id && /^evt_/.test(body.id)) {
    try { handleStripe(body.id); } catch (err) { console.error(err); }
    return json({ ok: true });
  }

  // Everything else comes from the CRM and must carry the secret
  if (!P('SHARED_SECRET') || body.secret !== P('SHARED_SECRET')) return json({ ok: false, error: 'wrong secret' });

  if (body.action === 'missed_call') return json(missedCallSave(body.from, 'crm'));
  if (body.action === 'ping') {
    return json({ ok: true, version: 9, voice: !!P('OPENAI_API_KEY'), echoes: true, tplLangs: true, media: true, email: true, sms: smsReady(), stripe: !!P('STRIPE_KEY'),
      ready: { token: !!P('META_TOKEN'), phoneId: !!P('PHONE_ID'), key: !!(P('SB_URL') && P('SB_KEY')), webhook: !!P('VERIFY_TOKEN'), sms: smsReady() },
      sentThisHour: countThisHour(false), paused: waPaused(), hourCap: waHourCap() });
  }
  if (body.action === 'send') return json(sendMessage(body));
  if (body.action === 'email') return json(sendEmail(body));
  if (body.action === 'sms') return json(sendSms(body));
  if (body.action === 'paylink') return json(makePayLink(body));
  // 10 Dec (Logan: intake "Work out where this goes" → "Gemini: Request has empty input"): pages ask Claude through here
  // instead of the old Gemini proxy. Same key Sarah/Joseph use; capped at 300 calls an hour.
  if (body.action === 'ai') return json(relayAi(body));
  // 1 Jan 2027 (WhatsApp number "Offline", every send "(#133010) Account not registered"): read the number's state, and
  // register it again with its 6-digit two-step PIN. Logan types the PIN himself on wa.html; it is never stored.
  if (body.action === 'wa_status') return json(waNumberStatus());
  if (body.action === 'wa_register') return json(waRegister(body.pin));
  return json({ ok: false, error: 'unknown action' });
}

/* --------------------------------------------------- SARAH ON THE PHONE ----- */
// 7 Dec 2026 (Logan: "Sarah handles calls — answers the phone when nobody picks up"). A Twilio number (or the KITH line
// forwarded to it on no answer) points its Voice webhook at <relay URL>?voice=1. Sarah answers: "Hi, you've reached KITH
// Cars, this is Sarah …", records the caller (up to 2 min), the recording is turned into words (OpenAI, the same key as
// WhatsApp voice notes) and lands in the chats as the caller's message: "📞 Voicemail: …". Sarah then replies on
// WhatsApp/SMS like any chat, Joseph's 30-min digest shows it, and the call goes on the Missed calls list. No words
// (silence / hang-up) → the normal missed-call text instead. Only answers Twilio requests from our account.
var VOICE_GREETING = 'Hi, you\'ve reached KITH Cars in Hackbridge, this is Sarah. Sorry nobody could get to the phone. After the beep, tell me your name, your car and what you need, and I\'ll message you straight back on WhatsApp. Press hash when you\'re done.';
function twiml(x) { return ContentService.createTextOutput('<?xml version="1.0" encoding="UTF-8"?><Response>' + x + '</Response>').setMimeType(ContentService.MimeType.XML); }
function xmlEsc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function voiceCall(p) {
  if (!p || !p.voice || !p.CallSid || !P('TWILIO_SID') || p.AccountSid !== P('TWILIO_SID')) return null;
  var say = function (t) { return '<Say voice="' + (P('VOICE_TTS') || 'Polly.Amy-Neural') + '" language="en-GB">' + xmlEsc(t) + '</Say>'; };
  var base = P('RELAY_URL') || ScriptApp.getService().getUrl();
  if (p.voice === '1') return twiml(say(P('VOICE_GREETING') || VOICE_GREETING) +
    '<Record action="' + xmlEsc(base + '?voice=rec') + '" method="POST" maxLength="120" timeout="6" finishOnKey="#" playBeep="true" trim="trim-silence"/>' + say('Sorry, I didn\'t catch that. I\'ll send you a message now. Bye!'));
  if (p.voice === 'rec') {
    var from = String(p.From || p.Caller || '').replace(/\D/g, ''), words = '';
    try { words = voiceTranscribe(p.RecordingUrl, +p.RecordingDuration || 0); } catch (e) { console.error('voice ' + e); }
    if (words && from.length >= 10) {
      try { saveIncoming({ id: 'call-' + p.CallSid, from: from, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text',
        text: { body: '📞 Voicemail (called the KITH line): ' + words + (p.RecordingUrl ? ' [recording: ' + p.RecordingUrl + ']' : '') } }, '', smsReady() ? 'sms' : 'whatsapp'); } catch (e) { console.error(e); }
      try { var q = []; try { q = JSON.parse(P('VOICEMAILS') || '[]'); } catch (e) {} q.push({ from: from, t: Date.now(), words: words.slice(0, 300), sid: p.CallSid });
        PropertiesService.getScriptProperties().setProperty('VOICEMAILS', JSON.stringify(q.slice(-30))); } catch (e) {}
      return twiml(say('Thanks, got it. I\'ll message you in a minute. Bye!') + '<Hangup/>');
    }
    missedCallSave(from, 'voice-no-message');
    return twiml(say('No problem, I\'ll send you a message now. Bye!') + '<Hangup/>');
  }
  return null;
}
function voiceTranscribe(url, secs) {
  if (!url || !P('OPENAI_API_KEY') || secs < 2) return '';
  var rec = UrlFetchApp.fetch(url + '.mp3', { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(P('TWILIO_SID') + ':' + P('TWILIO_TOKEN')) } });
  if (rec.getResponseCode() >= 300) return '';
  var tr = UrlFetchApp.fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'post', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + P('OPENAI_API_KEY') },
    payload: { model: P('VOICE_MODEL') || 'whisper-1', language: 'en', file: rec.getBlob().setName('call.mp3') } });
  var tj = {}; try { tj = JSON.parse(tr.getContentText() || '{}'); } catch (e) {}
  var t = tr.getResponseCode() < 300 && tj.text ? String(tj.text).trim() : '';
  return t.replace(/\s+/g, ' ').length >= 4 ? t.slice(0, 1500) : '';
}

/* ------------------------------------------------------- LEAD CALLS ----- */
// 8 Dec 2026 (Logan: "the CRM calls the service adviser when they're online when a lead comes in, then they're put
// through to the customer — before that a message saying you'll get a call in 5 min, and after, if the phone isn't
// answered, an automated message saying we tried to call you. Force the sales team to be calling.")
// Website quote leads only. kith-autopilot.gs apStepLeadCalls texts the customer, then after the delay starts here:
//   lcNext  → rings the next adviser who is signed in to the pipeline (rows __online__<name>) on THEIR number
//             (set per adviser on calls.html, row __callcfg__ .numbers) from the Twilio number.
//   ?lc=say → the adviser hears the lead and presses 1      ?lc=go → put through to the customer (KITH caller id)
//   ?lc=done → customer answered (spoke) or not (texted "we tried to call you")
//   ?lc=status → the adviser didn't answer / didn't press 1 → the next adviser; nobody left → customer texted.
// Everything is logged on the job (callFlow) so calls.html can show each adviser's record.
function lcCfg() { var r = sb('jobs?id=eq.__callcfg__&select=data'); return (r && Array.isArray(r.data) && r.data[0] && r.data[0].data) || {}; }
function lcFrom() { return P('TWILIO_VOICE_FROM') || (/^\+?\d{10,}$/.test(P('TWILIO_FROM')) ? P('TWILIO_FROM') : ''); }
function lcVoiceReady() { return !!(P('TWILIO_SID') && P('TWILIO_TOKEN') && lcFrom()); }
function lcBase() { return P('RELAY_URL') || ScriptApp.getService().getUrl(); }
function lcSay(t) { return '<Say voice="' + (P('VOICE_TTS') || 'Polly.Amy-Neural') + '" language="en-GB">' + xmlEsc(t) + '</Say>'; }
function lcUrl(kind, job, who) { return lcBase() + '?lc=' + kind + '&job=' + encodeURIComponent(job) + '&who=' + encodeURIComponent(who || ''); }
function lcJob(id) { var r = sb('jobs?id=eq.' + encodeURIComponent(id) + '&select=data'); var j = r && Array.isArray(r.data) && r.data[0] && r.data[0].data; if (j) j.id = id; return j || null; }
function lcCar(j) { var v = j.vehicle || {}; return [v.year, v.make, v.model].filter(Boolean).join(' ') || [j.make, j.model].filter(Boolean).join(' ') || String(j.reg || '').toUpperCase() || 'their car'; }
function lcWants(j) { var n = (j.jobs || []).map(function (x) { return x && x.name; }).filter(Boolean); return n.length ? n.join(', ') : (j.service || j.work || 'a quote'); }
function lcFirst(j) { var n = String(j.name || '').trim().split(/\s+/)[0] || ''; return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase(); }
function lcText(j, kind, cfg) {
  cfg = cfg || {}; var tel = cfg.tel || '020 4629 9469', car = lcCar(j), hi = 'Hi' + (lcFirst(j) ? ' ' + lcFirst(j) : '') + ', ';
  var t = kind === 'quote_soon' ? hi + 'your quote for your ' + car + ' has just been sent. ' + (cfg.quoteName || 'Logan') + ' from KITH Cars will call you in a moment to go through it. – KITH Cars'
    : kind === 'soon' ? hi + 'thanks for your quote request for your ' + car + '. One of our team will call you in the next ' + (+cfg.delayMin || 5) + ' minutes to go through it. – KITH Cars'
    : kind === 'tried' ? hi + 'we just tried to call you about your ' + car + ' quote. Call us on ' + tel + ' or reply here with a good time to call. – KITH Cars'
    : hi + 'sorry — our team are all on calls right now. We\'ll call you back shortly about your ' + car + ' quote, or call us on ' + tel + '. – KITH Cars';
  var res = null;
  // 29 Dec 2026 (Logan): no automatic customer texts — WhatsApp only (AP_CUSTOMER_SMS in kith-autopilot.gs)
  try { if (smsReady() && (typeof AP_CUSTOMER_SMS === 'undefined' || AP_CUSTOMER_SMS)) res = sendSms({ to: j.phone, text: t }); } catch (e) { res = { ok: false, error: String(e) }; }
  if ((!res || !res.ok) && typeof apQueue === 'function' && typeof apMsg === 'function') {
    try { apQueue([apMsg({ kind: 'lead_call_' + kind, jobId: j.id, phone: j.phone, route: ['whatsapp', 'sms'], idSuffix: '-lc' + kind + String(j.id).slice(-6), text: t })]); res = { ok: true, via: 'queued' }; } catch (e) {}
  }
  return res || { ok: false, error: 'no way to text' };
}
// 11 Dec 2026: the quote total read out on a quote call (whichever field the job carries)
function lcQuoteTotal(j) {
  // 29 Dec: the pipeline keeps it as a plain number in j.quote — it was never read out before
  var v = [j.signedOff && j.signedOffAmount, j.quoteTotal, j.estimateTotal, j.total, j.quote, j.quote && j.quote.total, j.quote && j.quote.totalIncVat].filter(function (x) { return +x > 0; })[0];
  return v ? String(Math.round(+v)) : '';
}
function lcEvent(c, s) { c.events = (c.events || []).concat([{ t: Date.now(), s: s }]).slice(-40); }
// advisers signed in to the pipeline in the last 3 minutes who have a number to ring
function lcOnline(cfg, now) {
  var nums = cfg.numbers || {}, r = sb('jobs?select=id,data&id=like.__online__*');
  return ((r && r.data) || []).map(function (x) { return x.data || {}; })
    .filter(function (o) { return o.name && (now - (+o.t || 0)) < 3 * 60e3 && nums[o.name] && cfg.off !== true && !(cfg.skip || {})[o.name]; })
    .map(function (o) { return { name: o.name, number: nums[o.name] }; });
}
// today's rings per adviser, so leads are shared out evenly (fewest rings today goes first)
function lcLoad() { var d = Utilities.formatDate(new Date(), 'Europe/London', 'yyyy-MM-dd'), o = {}; try { o = JSON.parse(P('LC_LOAD') || '{}'); } catch (e) {} return o.d === d ? o : { d: d, n: {} }; }
function lcLoadAdd(name) { var o = lcLoad(); o.n[name] = (o.n[name] || 0) + 1; PropertiesService.getScriptProperties().setProperty('LC_LOAD', JSON.stringify(o)); }
function lcPlace(jobId, who, number) {
  if (typeof TWILIO_STOPPED !== 'undefined' && TWILIO_STOPPED) return { ok: false, error: 'Twilio stopped (21 Dec)' };
  var to = String(number || '').replace(/[^\d+]/g, ''); if (to.indexOf('0') === 0) to = '+44' + to.slice(1); if (to.indexOf('+') !== 0) to = '+' + to;
  var res = UrlFetchApp.fetch('https://api.twilio.com/2010-04-01/Accounts/' + P('TWILIO_SID') + '/Calls.json', { method: 'post', muteHttpExceptions: true,
    payload: { To: to, From: lcFrom(), Url: lcUrl('say', jobId, who), Method: 'POST', StatusCallback: lcUrl('status', jobId, who), StatusCallbackMethod: 'POST', Timeout: '25' },
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(P('TWILIO_SID') + ':' + P('TWILIO_TOKEN')) } });
  var o = {}; try { o = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
  return res.getResponseCode() < 300 && o.sid ? { ok: true, sid: o.sid } : { ok: false, error: 'Twilio ' + (o.message || res.getResponseCode()) };
}
// ring the next online adviser for this lead (fewest calls today first); nobody left → text the customer
function lcNext(jobId, now) {
  now = now || Date.now();
  var cfg = lcCfg(), online = lcOnline(cfg, now);
  // 11 Dec 2026 (Logan: "just call me — I want to do all the sales"): a quote call rings ONE person (c.only), signed in or not
  var cur0 = lcJob(jobId), c0 = cur0 && cur0.callFlow;
  // 13 Dec 2026 (Logan: paid leads "come into the CRM, call me, and I convert the calls"): calls.html "New leads ring → Logan only"
  var only1 = (c0 && c0.only) || (cfg.leadOnly == null ? 'Logkith' : cfg.leadOnly);   // default: Logan
  if (only1) online = (cfg.numbers || {})[only1] ? [{ name: only1, number: cfg.numbers[only1] }] : [];
  for (var attempt = 0; attempt < 4; attempt++) {
    var pick = null, job = null;
    rowCas(jobId, function (j) {
      var c = j.callFlow; if (!c || /^(spoke|connecting|noanswer|nobody|done)$/.test(c.state)) return null;
      var tried = c.tried || [], load = lcLoad().n;
      var cands = online.filter(function (a) { return tried.indexOf(a.name) < 0; })
        .sort(function (a, b) { return ((load[a.name] || 0) - (load[b.name] || 0)) || (a.name < b.name ? -1 : 1); });
      // 29 Dec: a final-price customer has been told Logan is calling — if he misses the ring, try him once more in 5 minutes
      if (!cands.length && c.kind === 'quote' && tried.length && !c.retried) { c.retried = 1; c.tried = []; c.state = 'texted'; c.ringAt = now + 5 * 60e3; lcEvent(c, tried.join(', ') + ' missed it — ringing again in 5 minutes'); j.callFlow = c; job = j; return j; }
      if (!cands.length) { c.state = 'nobody'; c.endAt = now; lcEvent(c, tried.length ? 'No adviser picked up (' + tried.join(', ') + ')' : 'No adviser online to call'); j.callFlow = c; job = j; return j; }
      pick = cands[0]; c.state = 'calling'; c.who = pick.name; c.callAt = now; c.tried = tried.concat([pick.name]); lcEvent(c, 'Ringing ' + pick.name);
      j.callFlow = c; job = j; return j;
    });
    if (!job) return { ok: false, why: 'nothing to do' };
    job.id = jobId;
    if (!pick) { if (!(job.callFlow && /^(quote|manual)$/.test(job.callFlow.kind || ''))) lcText(job, 'nobody', cfg); return { ok: true, state: 'nobody' }; }
    var pl = lcPlace(jobId, pick.name, pick.number);
    if (pl.ok) { lcLoadAdd(pick.name); rowCas(jobId, function (j) { if (j.callFlow) j.callFlow.sid = pl.sid; return j; }); return { ok: true, state: 'calling', who: pick.name }; }
    rowCas(jobId, function (j) { if (j.callFlow) { lcEvent(j.callFlow, 'Could not ring ' + pick.name + ': ' + pl.error); j.callFlow.state = 'texted'; } return j; });
  }
  return { ok: false, why: 'could not place a call' };
}
function leadCall(p) {
  if (!p || !p.lc || !p.job || !P('TWILIO_SID') || p.AccountSid !== P('TWILIO_SID')) return null;
  var job = lcJob(p.job), who = String(p.who || '');
  if (!job) return twiml(lcSay('Sorry, that lead is no longer on the system.') + '<Hangup/>');
  var c = job.callFlow || {}, cfg = lcCfg();
  if (p.lc === 'say') {
    if (c.state !== 'calling' || c.who !== who) return twiml(lcSay('Thanks, this lead has already been taken.') + '<Hangup/>');
    var price = job.webEstimate && job.webEstimate.lo ? (job.webEstimate.lo === job.webEstimate.hi ? Math.round(job.webEstimate.lo) + ' pounds' : Math.round(job.webEstimate.lo) + ' to ' + Math.round(job.webEstimate.hi) + ' pounds') : '';
    var info = 'New website lead. ' + (job.name || 'No name') + '. ' + lcCar(job) + '. Wants ' + lcWants(job) + '.' + (price ? ' The website quoted ' + price + '.' : '');
    if (c.kind === 'quote') { var qt = lcQuoteTotal(job); info = 'Final price call. ' + (job.name || 'No name') + '. ' + lcCar(job) + '. ' + lcWants(job) + '.' + (qt ? ' The final price is ' + qt + ' pounds.' : '') + (c.notice ? ' They know you are calling.' : ' They have not had a message to say you are calling.'); }
    return twiml('<Gather numDigits="1" timeout="8" action="' + xmlEsc(lcUrl('go', p.job, who)) + '" method="POST">' + lcSay(info + ' Press 1 to call them now.') + '</Gather>' +
      lcSay('No problem, passing it on.') + '<Hangup/>');
  }
  if (p.lc === 'go') {
    if (String(p.Digits || '') !== '1') return twiml(lcSay('Passing it on.') + '<Hangup/>');
    var ok = rowCas(p.job, function (j) { var x = j.callFlow || {}; if (x.state !== 'calling' || x.who !== who) return null; x.state = 'connecting'; x.connectAt = Date.now(); lcEvent(x, who + ' pressed 1 — calling the customer'); j.callFlow = x; return j; });
    if (!ok) return twiml(lcSay('Thanks, this lead has already been taken.') + '<Hangup/>');
    var to = '+' + toIntl(job.phone), cid = P('CALLER_ID') || lcFrom();
    return twiml(lcSay('Hold on, calling ' + (lcFirst(job) || 'them') + ' now. Stay on the line until they pick up.') + '<Dial callerId="' + xmlEsc(cid) + '" timeout="25" action="' + xmlEsc(lcUrl('done', p.job, who)) + '" method="POST"><Number>' + xmlEsc(to) + '</Number></Dial>');
  }
  if (p.lc === 'done') {
    var spoke = String(p.DialCallStatus || '') === 'completed' && (+p.DialCallDuration || 0) >= 5;
    var j2 = rowCas(p.job, function (j) { var x = j.callFlow || {}; x.state = spoke ? 'spoke' : 'noanswer'; x.endAt = Date.now(); x.secs = +p.DialCallDuration || 0;
      lcEvent(x, spoke ? who + ' spoke to the customer (' + x.secs + 's)' : 'Customer didn\'t answer (' + (p.DialCallStatus || '?') + ') — texted "we tried to call you"'); j.callFlow = x;
      j.log = (j.log || []).concat([{ t: new Date().toISOString(), s: spoke ? '📞 ' + who + ' called the customer (' + x.secs + 's)' : '📞 ' + who + ' called — no answer; customer texted' }]); return j; });
    if (!spoke && j2) { j2.id = p.job; lcText(j2, 'tried', cfg); }
    return twiml(lcSay(spoke ? 'Thanks.' : 'They didn\'t answer. We\'ve texted them to say we tried.') + '<Hangup/>');
  }
  if (p.lc === 'status') {
    // the adviser's leg ended: if they never pressed 1, the lead goes to the next adviser
    if (c.state === 'calling' && c.who === who) {
      rowCas(p.job, function (j) { var x = j.callFlow || {}; if (x.state !== 'calling' || x.who !== who) return null; lcEvent(x, who + ' missed it (' + (p.CallStatus || '?') + ')'); x.missed = (x.missed || []).concat([who]); j.callFlow = x; return j; });
      lcNext(p.job);
    }
    return ContentService.createTextOutput('<Response></Response>').setMimeType(ContentService.MimeType.XML);
  }
  return null;
}

/* ------------------------------------------------------- MISSED CALLS ----- */
// 5 Dec 2026 (Logan): missed-call text-back. Whatever runs the phone line tells us about a missed call, and Sarah texts
// the caller within a minute (kith-autopilot.gs apStepMissedCalls). Three ways in:
//   1. any phone system / Zapier "call a URL":  <relay URL>?missed=<caller number>&key=<MISSED_CALL_KEY>   (GET or POST)
//   2. a Twilio number's voice status callback  (CallStatus no-answer / busy / failed / canceled, our AccountSid)
//   3. the CRM: { action: 'missed_call', from, secret }
function missedCallFrom(p, _) {
  if (p.missed && P('MISSED_CALL_KEY') && p.key === P('MISSED_CALL_KEY')) return json(missedCallSave(p.missed, 'phone system'));
  if (p.CallSid && p.From && /^(no-answer|busy|failed|canceled)$/.test(String(p.CallStatus || '')) && P('TWILIO_SID') && p.AccountSid === P('TWILIO_SID')) {
    missedCallSave(p.From, 'twilio'); return ContentService.createTextOutput('<Response></Response>').setMimeType(ContentService.MimeType.XML);
  }
  return null;
}
function missedCallSave(from, src) {
  var num = String(from || '').replace(/\D/g, ''); if (num.indexOf('00') === 0) num = num.slice(2); if (num.indexOf('0') === 0) num = '44' + num.slice(1);
  if (num.length < 10) return { ok: false, error: 'no caller number' };
  var lock = LockService.getScriptLock(); try { lock.waitLock(5000); } catch (e) {}
  try {
    var q = []; try { q = JSON.parse(P('MISSED_CALLS') || '[]'); } catch (e) {}
    q.push({ from: num, t: Date.now(), src: src }); PropertiesService.getScriptProperties().setProperty('MISSED_CALLS', JSON.stringify(q.slice(-50)));
  } finally { try { lock.releaseLock(); } catch (e) {} }
  return { ok: true, queued: num };
}

/* ------------------------------------------------------------ STRIPE ----- */
// A card payment link for one job (deposit or balance). The job id rides on
// the link as client_reference_id, so the webhook knows which job was paid.
function stripe(path, form, method) {
  var res = UrlFetchApp.fetch('https://api.stripe.com/v1/' + path, {
    method: method || (form ? 'post' : 'get'), muteHttpExceptions: true, payload: form || undefined,
    headers: { Authorization: 'Bearer ' + P('STRIPE_KEY') } });
  var out = {}; try { out = JSON.parse(res.getContentText()); } catch (e) {}
  if (res.getResponseCode() >= 300) throw new Error((out.error && out.error.message) || ('Stripe said ' + res.getResponseCode()));
  return out;
}
function makePayLink(b) {
  if (!P('STRIPE_KEY')) return { ok: false, error: 'Stripe not set up — STRIPE_KEY missing in the relay' };
  var pence = Math.round((parseFloat(b.amount) || 0) * 100);
  if (pence < 100) return { ok: false, error: 'Amount too small' };
  var kind = b.kind === 'balance' ? 'balance' : 'deposit';
  var name = 'KITH Cars ' + (kind === 'deposit' ? 'deposit' : 'payment') + (b.reg ? ' — ' + String(b.reg).toUpperCase() : '') + (b.jobNo ? ' (' + b.jobNo + ')' : '');
  try {
    var price = stripe('prices', { currency: 'gbp', unit_amount: String(pence), 'product_data[name]': name.slice(0, 250) });
    var link = stripe('payment_links', {
      'line_items[0][price]': price.id, 'line_items[0][quantity]': '1',
      'metadata[job_id]': String(b.jobId || ''), 'metadata[kind]': kind,
      'after_completion[type]': 'hosted_confirmation',
      'after_completion[hosted_confirmation][custom_message]': 'Thank you — KITH Cars has your payment. We will be in touch to confirm.' });
    var url = link.url + '?client_reference_id=' + encodeURIComponent(String(b.jobId || '') + '__' + kind);
    return { ok: true, url: url, id: link.id, amount: pence / 100 };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
// The webhook body is never trusted: the event is fetched back from Stripe.
function handleStripe(evtId) {
  if (!P('STRIPE_KEY')) return;
  var seen = CacheService.getScriptCache(); if (seen.get('st-' + evtId)) return;
  var ev = stripe('events/' + evtId);
  if (ev.type !== 'checkout.session.completed') return;
  var s = ev.data && ev.data.object || {};
  if (s.payment_status !== 'paid') return;
  var ref = String(s.client_reference_id || ''), jobId = ref.split('__')[0], kind = ref.split('__')[1] || 'deposit';
  if (!jobId) return;
  var amt = (s.amount_total || 0) / 100;
  rowCas(jobId, function (d) {
    if (!d) return null;
    d.payments = d.payments || [];
    if (d.payments.some(function (p) { return p && p.stripe === s.id; })) return null;   // already recorded
    var at = Utilities.formatDate(new Date(), 'Europe/London', 'dd MMM yyyy, HH:mm');
    d.payments.push({ amount: amt, method: 'Card (Stripe)', ref: kind === 'deposit' ? 'DEPOSIT' : 'STRIPE', stripe: s.id, at: at, ts: Date.now(), by: 'Stripe' });
    if (kind === 'deposit') { d.depositConfirmed = true; d.depositAt = at; d.depositBy = 'Stripe'; }
    var paid = d.payments.reduce(function (a, p) { return a + (parseFloat(p.amount) || 0); }, 0), q = parseFloat(d.quote) || 0;
    d.payStatus = (q && paid >= q - 0.005) ? 'Paid' : (paid > 0 ? 'Part paid' : 'Unpaid');
    d.log = (d.log || []).concat([{ t: at, s: '💳 £' + amt.toFixed(2) + ' paid by card (Stripe ' + kind + ' link)' }]);
    d.updatedAt = new Date().toISOString();
    return d;
  });
  seen.put('st-' + evtId, '1', 21600);
}
// Read → change → write a job row only if nobody saved in between.
function rowCas(id, fn) {
  for (var i = 0; i < 6; i++) {
    var r = sb('jobs?id=eq.' + encodeURIComponent(id) + '&select=data,updated_at');
    var row = Array.isArray(r.data) && r.data[0]; if (!row) return null;
    var next = fn(JSON.parse(JSON.stringify(row.data || {}))); if (next == null) return null;
    var cond = row.updated_at == null ? 'updated_at=is.null' : 'updated_at=eq.' + encodeURIComponent(row.updated_at);
    var w = sb('jobs?id=eq.' + encodeURIComponent(id) + '&' + cond, { method: 'patch', prefer: 'return=representation', body: { data: next, updated_at: new Date().toISOString() } });
    if (w.code < 300 && Array.isArray(w.data) && w.data.length) return next;
    Utilities.sleep(150 + Math.floor(Math.random() * 300));
  }
  throw new Error('could not save the payment to ' + id);
}

/* ------------------------------------------------------------ TWILIO ----- */
// Text message for customers who aren't on WhatsApp. The estimate PDF goes as
// a link in the text (texts can't carry a PDF).
function smsOneWay() { var f = String(P('TWILIO_FROM') || ''); return !!f && !/^MG/.test(f) && /^[A-Za-z][A-Za-z0-9 ]{1,10}$/.test(f); }
// 21 Dec 2026 (Logan: "Stop Twilio now"): every Twilio text and call is OFF. Set to false to switch it back on.
// 28 Dec 2026 23:01 (Logan: "Yeah, you can turn [Twilio] on"): back ON — customers only (AP_TEAM_TEXTS = false in
// kith-autopilot.gs), old pre-arrival jobs held (apJobStale), only messages queued in the last 30 min go (AP_MAX_AGE_HOURS).
var TWILIO_STOPPED = false;
// 23 Dec 2026 (Logan: "just for sending quotes etc"): the ONE exception — texts Logan sends himself from the Latest Leads
// Breakdown page (apStepLeadTexts passes allowWhenStopped). Everything else stays stopped.
function smsReady(allowWhenStopped) { if (TWILIO_STOPPED && !allowWhenStopped) return false; return !!(P('TWILIO_SID') && P('TWILIO_TOKEN') && P('TWILIO_FROM')); }
function sendSms(b) {
  if (!smsReady(b && b.allowWhenStopped === true)) return { ok: false, error: 'Text messages not set up — TWILIO_SID / TWILIO_TOKEN / TWILIO_FROM missing', permanent: true };
  var to = toIntl(b.to);
  if (!to) return { ok: false, error: 'No number', permanent: true };
  var text = String(b.text || '').trim();
  if (b.document && b.document.link) text += '\n\nYour estimate (PDF): ' + b.document.link;
  // 13 Dec 2026 (Logan: "I need Twilio up and running ASAP"): until the UK number is approved (up to 3 working days),
  // TWILIO_FROM can be a sender NAME such as KITHCars — texts go out straight away but nobody can reply to them, so
  // every text then ends with how to reach us.
  if (smsOneWay() && !/020 4629 9469/.test(text)) text += '\n\n(Replies to this text don\'t reach us — call KITH Cars on 020 4629 9469.)';
  var form = { To: '+' + to, Body: text.slice(0, 1550) };
  if (/^MG/.test(P('TWILIO_FROM'))) form.MessagingServiceSid = P('TWILIO_FROM'); else form.From = P('TWILIO_FROM');
  var res = UrlFetchApp.fetch('https://api.twilio.com/2010-04-01/Accounts/' + P('TWILIO_SID') + '/Messages.json', {
    method: 'post', muteHttpExceptions: true, payload: form,
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(P('TWILIO_SID') + ':' + P('TWILIO_TOKEN')) } });
  var out = {};
  try { out = JSON.parse(res.getContentText()); } catch (err) {}
  if (res.getResponseCode() < 300 && out.sid) { countThisHour(true); return { ok: true, id: out.sid, via: 'sms' }; }
  // 21211 invalid number, 21610 the customer texted STOP, 21614 not a mobile
  return { ok: false, error: 'Twilio: ' + (out.message || res.getResponseCode()), permanent: /^(21211|21610|21614|21408)$/.test(String(out.code || '')) };
}

/* --------------------------------------------------------------- SEND ----- */
function toIntl(n) {
  n = String(n || '').replace(/\D/g, '');
  if (n.indexOf('0') === 0) n = '44' + n.slice(1);
  return n;
}
/* ------------------------------------------------- WHATSAPP PAUSE ------- */
// 9 Dec 2026 (Logan): WhatsApp put the KITH number "in review" (Business Terms). While paused, NOTHING goes out on
// WhatsApp from this number — Sarah, Joseph, Aisha, reminders, campaigns, and sends from the CRM. Queued messages wait
// in the outbox and drop off after 24 h (AP_MAX_AGE_HOURS), so there's no flood when it's switched back on.
//   • WA_HOLD below = paused in code (a Claude chat sets it to '' once WhatsApp clears the account).
//   • Script Property WA_PAUSE = 'off' → sending allowed whatever WA_HOLD says; any other text → paused with that reason.
//   • Meta flags the number (quality / account webhook) → WA_PAUSE is set automatically and Logan is emailed.
var WA_HOLD = '';   // 30 Dec 2026 12:45: Logan "WhatsApp on" (review cleared 29 Dec). Paused 9 Dec–30 Dec.
function waPaused() {
  var p = String(P('WA_PAUSE') || '').trim();
  if (/^off$/i.test(p)) return '';
  return p || WA_HOLD || '';
}
// Brake: at most WA_HOUR_CAP WhatsApps an hour (default 120). Past it, the rest wait for the next hour.
// 30 Dec 2026: back on after the review — start gentle, 40 an hour (was 120). Script Property WA_HOUR_CAP overrides.
function waHourCap() { return parseInt(P('WA_HOUR_CAP'), 10) || 40; }
function waAutoPause(why) {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('WA_PAUSE') === why) return;
  props.setProperty('WA_PAUSE', why);
  try {
    MailApp.sendEmail(P('ALERT_EMAIL') || 'llogkith@gmail.com', '⚠️ KITH WhatsApp paused — ' + why,
      'Meta flagged the KITH WhatsApp number: ' + why + '\n\nAll automatic WhatsApps (Sarah, Joseph, Aisha, reminders, campaigns) are paused so it does not get worse. ' +
      'Messages wait in the outbox for up to 24 hours.\n\nCheck WhatsApp Manager (business.facebook.com → WhatsApp Manager → Phone numbers) for the quality rating. ' +
      'When it is green again, tell Claude "turn WhatsApp back on".');
  } catch (e) { console.error(e); }
}
// Meta webhook fields phone_number_quality_update / account_update (tick them in the Meta app's webhook settings)
function waFlagCheck(field, v) {
  var ev = String((v && (v.event || v.ban_info && v.ban_info.waba_ban_state)) || '').toUpperCase();
  if (field === 'phone_number_quality_update' && (/FLAGGED|DOWNGRADE/.test(ev) && !/UNFLAGGED/.test(ev)))
    waAutoPause('Meta quality ' + ev + (v.current_limit ? ' (limit ' + v.current_limit + ')' : ''));
  else if (field === 'account_update' && /VIOLATION|RESTRICT|DISABLE|BAN|SUSPEND/.test(ev))
    waAutoPause('Meta account ' + ev + (v.violation_info && v.violation_info.violation_type ? ' — ' + v.violation_info.violation_type : ''));
}

// 9 Dec 2026 (Logan: "maybe we get them a separate number as my main WhatsApp is banned"). Team messages (Joseph /
// Aisha / Sarah's pings to staff) can go from a SECOND WhatsApp number: put its phone number ID in Script Property
// STAFF_PHONE_ID (same Meta app + token, same WhatsApp Business Account so the templates work). Then b.staff messages
// use it, with their own pause (STAFF_WA_PAUSE) and their own hourly count, so a pause or flag on the customer number
// never stops the team — and the team's volume never counts against the customer number.
function waPhoneId(staff) { return staff && P('STAFF_PHONE_ID') ? P('STAFF_PHONE_ID') : P('PHONE_ID'); }
function waStaffNumber() { return !!P('STAFF_PHONE_ID'); }
function waPausedFor(staff) {
  if (!(staff && P('STAFF_PHONE_ID'))) return waPaused();
  var p = String(P('STAFF_WA_PAUSE') || '').trim(); return /^off$/i.test(p) ? '' : p;
}
function sendMessage(b) {
  var STAFF = !!(b && b.staff && P('STAFF_PHONE_ID'));
  if (!P('META_TOKEN') || !waPhoneId(STAFF)) return { ok: false, error: 'Relay not set up — META_TOKEN / PHONE_ID missing' };
  var held = waPausedFor(STAFF);
  if (held) return { ok: false, paused: true, error: 'WhatsApp paused — ' + held };
  if (!STAFF && countThisHour(false) >= waHourCap()) return { ok: false, capped: true, error: 'WhatsApp hourly limit (' + waHourCap() + ') reached — waits for the next hour' };
  var to = toIntl(b.to);
  if (!to) return { ok: false, error: 'No number' };
  var payload;
  if (b.useTemplate && b.template) {
    var comps = [];
    // a template with a PDF header (kith_estimate) carries the document here
    if (b.document && b.document.link) comps.push({ type: 'header', parameters: [{ type: 'document', document: { link: b.document.link, filename: b.document.filename || 'estimate.pdf' } }] });
    if (b.params && b.params.length) comps.push({ type: 'body', parameters: b.params.map(function (x) { return { type: 'text', text: String(x) }; }) });
    // 1 Dec 2026: a template can be saved in Meta as English (UK), English or English (US).
    // Use the one that worked last time; on "does not exist in the translation" (132001)
    // try the next and remember the one Meta accepts.
    var known = P('TPL_LANG_' + b.template), langs = [known, 'en_GB', 'en', 'en_US'].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    for (var li = 0; li < langs.length; li++) {
      var tp = { messaging_product: 'whatsapp', to: to, type: 'template',
        template: { name: b.template, language: { code: langs[li] }, components: comps } };
      var tr = UrlFetchApp.fetch(GRAPH + waPhoneId(STAFF) + '/messages', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + P('META_TOKEN') }, payload: JSON.stringify(tp) });
      var to2 = {}; try { to2 = JSON.parse(tr.getContentText()); } catch (err) {}
      if (tr.getResponseCode() < 300 && to2.messages && to2.messages[0]) {
        if (langs[li] !== known) PropertiesService.getScriptProperties().setProperty('TPL_LANG_' + b.template, langs[li]);
        if (!STAFF) countThisHour(true); saveStatus(to2.messages[0].id, 'accepted', Date.now(), to);
        return { ok: true, id: to2.messages[0].id, lang: langs[li] };
      }
      var te = to2.error || {};
      if (!(te.code === 132001 || /does not exist in the translation/i.test(te.message || ''))) return { ok: false, error: te.message || ('Meta said ' + tr.getResponseCode()) };
    }
    return { ok: false, error: 'Template ' + b.template + ' not found in English (UK), English or English (US) — check it is approved in Meta' };
  } else if (b.document && b.document.link && b.document.audio) {        // 5 Dec 2026: Joseph's morning voice briefing
    payload = { messaging_product: 'whatsapp', to: to, type: 'audio', audio: { link: b.document.link } };
  } else if (b.document && b.document.link) {
    payload = { messaging_product: 'whatsapp', to: to, type: 'document',
      document: { link: b.document.link, filename: b.document.filename || 'estimate.pdf', caption: String(b.text || '').slice(0, 1000) } };
  } else {
    payload = { messaging_product: 'whatsapp', to: to, type: 'text', text: { body: String(b.text || ''), preview_url: true } };
  }
  var res = UrlFetchApp.fetch(GRAPH + waPhoneId(STAFF) + '/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + P('META_TOKEN') }, payload: JSON.stringify(payload) });
  var out = {};
  try { out = JSON.parse(res.getContentText()); } catch (err) {}
  if (res.getResponseCode() < 300 && out.messages && out.messages[0]) {
    var id = out.messages[0].id;
    if (!STAFF) countThisHour(true);
    saveStatus(id, 'accepted', Date.now(), to);
    return { ok: true, id: id };
  }
  var e = out.error || {};
  // 131047 = more than 24 hours since the customer last messaged: needs a template
  if (e.code === 131047 || /re-engagement|24 hour/i.test(e.message || '')) return { ok: false, needsTemplate: true, error: 'Outside the 24-hour window — needs an approved template' };
  return { ok: false, error: (e.message || ('Meta said ' + res.getResponseCode())) };
}
function countThisHour(add) {
  var c = CacheService.getScriptCache(), k = 'sent-' + Math.floor(Date.now() / 3600000);
  var n = parseInt(c.get(k) || '0', 10);
  if (add) { n++; c.put(k, String(n), 4000); }
  return n;
}

/* ------------------------------------------------------------ WEBHOOK ----- */
function handleWebhook(body) {
  (body.entry || []).forEach(function (en) {
    (en.changes || []).forEach(function (ch) {
      var v = ch.value || {};
      try { waFlagCheck(ch.field, v); } catch (e) { console.error(e); }
      (v.statuses || []).forEach(function (s) {
        saveStatus(s.id, s.status, parseInt(s.timestamp, 10) * 1000, s.recipient_id,
          s.errors && s.errors[0] ? (s.errors[0].title || s.errors[0].message || '') : '');
      });
      var names = {};
      (v.contacts || []).forEach(function (c) { names[c.wa_id] = (c.profile && c.profile.name) || ''; });
      (v.messages || []).forEach(function (m) { saveIncoming(m, names[m.from] || ''); });
      // 1 Dec 2026 (Logan): messages typed on the WhatsApp Business app on the KITH phone
      // (coexistence). Meta sends them as "smb_message_echoes" — they go in the chat too.
      (v.message_echoes || []).forEach(function (m) { try { saveEcho(m); } catch (e) { console.error(e); } });
    });
  });
}

function ukPhone(n) {
  n = String(n || '').replace(/\D/g, '');
  if (n.indexOf('44') === 0) n = '0' + n.slice(2);
  else if (n && n.charAt(0) !== '0') n = '0' + n;
  return n;
}

/* -------------------------------------------------------- SUPABASE ------- */
function sb(path, opt) {
  opt = opt || {};
  var h = { apikey: P('SB_KEY'), Authorization: 'Bearer ' + P('SB_KEY'), 'Content-Type': 'application/json' };
  if (opt.prefer) h.Prefer = opt.prefer;
  var res = UrlFetchApp.fetch(P('SB_URL') + '/rest/v1/' + path, {
    method: opt.method || 'get', headers: h, muteHttpExceptions: true,
    payload: opt.body ? JSON.stringify(opt.body) : undefined });
  var t = res.getContentText();
  try { return { code: res.getResponseCode(), data: t ? JSON.parse(t) : null }; } catch (err) { return { code: res.getResponseCode(), data: null }; }
}

// One row holds every message's latest status. Order matters: a late
// "delivered" never overwrites "read".
var RANK = { accepted: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
function saveStatus(id, status, at, to, err) {
  if (!id || !P('SB_URL')) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var r = sb('jobs?id=eq.__wa_status__&select=data');
    var data = (r.data && r.data[0] && r.data[0].data) || { msgs: {} };
    data.msgs = data.msgs || {};
    var cur = data.msgs[id];
    if (!cur || (RANK[status] || 0) >= (RANK[cur.s] || 0)) {
      data.msgs[id] = { s: status, at: at || Date.now(), to: to || (cur && cur.to) || '', err: err || '' };
    }
    // keep the newest 3000
    var ids = Object.keys(data.msgs);
    if (ids.length > 3000) {
      ids.sort(function (a, b) { return (data.msgs[a].at || 0) - (data.msgs[b].at || 0); });
      ids.slice(0, ids.length - 3000).forEach(function (k) { delete data.msgs[k]; });
    }
    data.updatedAt = Date.now();
    sb('jobs', { method: 'post', prefer: 'resolution=merge-duplicates,return=minimal',
      body: [{ id: '__wa_status__', data: data, updated_at: new Date().toISOString() }] });
  } finally { lock.releaseLock(); }
}

// A customer message → the unified Inbox (jobs row '__leads__').
// Written straight to the database by this script, so it no longer depends on
// the inbox-ingest function being deployed. Matching rules:
//   - same phone, lead still open (not a job, not junk), last 7 days → the
//     message is added to that lead's thread
//   - otherwise a NEW lead is started, so a returning customer whose old lead
//     is already a job still shows up in the inbox (returningJobId links the job)
function saveIncoming(m, name, channel) {
  channel = channel || 'whatsapp';
  var seen = CacheService.getScriptCache(), key = 'in-' + m.id;
  if (m.id && seen.get(key)) return;            // Meta sometimes sends the same message twice
  var text = msgText(m);
  var phone = '+' + String(m.from || '').replace(/\D/g, '');
  var ms = (parseInt(m.timestamp, 10) * 1000) || Date.now();
  var media = null, ref = null;
  try { media = saveMedia(m); } catch (e) {}
  if (media && media.transcript) text = '🎤 ' + media.transcript + ' [voice note]';   // read like a typed message
  try { ref = referralOf(m); } catch (e) {}
  var qlock = LockService.getScriptLock(), queued = false;
  try { queued = qlock.tryLock(28000); } catch (e) {}   // v6: a burst of WhatsApps waits its turn instead of clashing
  try {
    var r = leadsCas(function (data) {
      data = data || {}; var leads = Array.isArray(data.leads) ? data.leads : [];
      if (leads.some(function (l) { return l && (l.messages || []).some(function (x) { return x && x.waId === m.id; }); })) return null;
      var msg = { dir: 'in', channel: channel, at: 'just now', t: ms, text: text, waId: m.id };
      if (m.context && m.context.id) msg.replyTo = m.context.id;   // 2 Dec 2026: a WhatsApp swipe-reply — which of our messages it answers
      if (media) msg.media = media;
      if (ref) msg.referral = ref;
      var samePhone = function (l) { return l && digits(l.phone) && digits(l.phone) === digits(phone); };
      var open = leads.filter(function (l) {
        // still open = not yet in the CRM, OR linked to a job that already existed (website quote)
        // and not yet dealt with — the same test as kith-bot.js leadState()
        var closed = l.jobId && (l.state === 'job' || !l.linkedJob);
        return samePhone(l) && !closed && l.state !== 'junk' && !l.deleted && (ms - (l.t || 0)) < 7 * 864e5;
      })[0];
      if (open) {
        open.messages = (open.messages || []).concat([msg]).slice(-250);
        if (!open.what && text) open.what = text;
        if (!open.name && name) open.name = name;
        open.t = Math.max(open.t || 0, ms); open.at = 'just now';
        if (open.triage) delete open.triage.text_hash;   // the autopilot triages the new message
        if (open.noAuto) open.noAuto = false;            // the customer wrote again: handle it normally
      } else {
        var old = leads.filter(function (l) { return samePhone(l) && l.jobId; })[0];
        leads.unshift({ id: 'LD' + ms + Math.random().toString(36).slice(2, 5), channel: channel, source: channel,
          handle: phone, name: name || '', phone: phone, email: '', reg: '', year: null, make: '', model: '',
          what: text, state: 'new', jobId: '', returningJobId: old ? old.jobId : '', notes: '', referral: ref || undefined,
          by: 'relay/' + channel, at: 'just now', t: ms, messages: [msg] });
      }
      data.leads = trimLeads(leads, 2000);
      return data;
    });
    if (queued) { try { qlock.releaseLock(); } catch (e) {} queued = false; }
    if (m.id) seen.put(key, '1', 21600);
    console.log(channel + ' from ' + phone + (r ? ' saved to the inbox' : ' already in the inbox'));
    // 1 Dec 2026 (Logan): staff talking to Joseph / Aisha get an answer straight away, not at the next minute
    if (r && (channel === 'whatsapp' || channel === 'sms') && typeof mgFastReply === 'function') { try { mgFastReply(m.from); } catch (e) { console.error(e); } }
  } catch (err) {
    if (queued) { try { qlock.releaseLock(); } catch (e) {} queued = false; }
    // ONE INBOX (29 Nov 2026): second try through the inbox's front door,
    // so the message still lands in the Lead Inbox. The old kith_leads table
    // is the very last resort (the CRM moves anything there across).
    try {
      var res = UrlFetchApp.fetch(P('SB_URL').replace(/\/$/, '') + '/functions/v1/inbox-ingest', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { apikey: P('SB_KEY'), Authorization: 'Bearer ' + P('SB_KEY'), 'x-caller': 'kith-relay' },
        payload: JSON.stringify({ channel: channel, sender_name: name || '', sender_phone: phone, message_text: text + (media && media.url ? ' ' + media.url : ''),
          received_at: new Date(ms).toISOString(), wa_message_id: m.id || '' })
      });
      if (res.getResponseCode() < 300) { if (m.id) seen.put(key, '1', 21600); console.log(channel + ' from ' + phone + ' saved through inbox-ingest'); return; }
      throw new Error('inbox-ingest ' + res.getResponseCode());
    } catch (err2) {
      console.error('Could not save the WhatsApp from ' + phone + ' to the inbox: ' + err + ' / ' + err2 + ' — saved to kith_leads; the CRM moves it across');
      try { saveIncomingTable(m, name, media); }
      catch (err3) { parkIncoming(m, name, channel, String(err3 && err3.message || err3)); }
    }
  }
}
// A message the team sent from the WhatsApp Business app on the phone: added to that
// customer's chat as an outgoing staff message, so KITH Chats shows it and stops saying
// "Needs you". Never creates a new lead on its own unless the customer has none.
function saveEcho(m) {
  var to = String(m.to || '').replace(/\D/g, '');
  if (!to || !m.id) return;
  var seen = CacheService.getScriptCache(), key = 'echo-' + m.id;
  if (seen.get(key)) return;
  var ms = (parseInt(m.timestamp, 10) * 1000) || Date.now();
  var text = msgText(m);
  leadsCas(function (data) {
    data = data || {}; var leads = Array.isArray(data.leads) ? data.leads : [];
    if (leads.some(function (l) { return l && (l.messages || []).some(function (x) { return x && x.waId === m.id; }); })) return null;
    var mine = leads.filter(function (l) { return l && !l.deleted && digits(l.phone) === to; })
      .sort(function (a, b) { return (b.t || 0) - (a.t || 0); })[0];
    var msg = { dir: 'out', channel: 'whatsapp', at: 'just now', t: ms, text: text, waId: m.id, status: 'sent', by: 'KITH phone (WhatsApp app)', fromPhone: true };
    if (mine) {
      mine.messages = (mine.messages || []).concat([msg]).slice(-250);
      mine.t = Math.max(mine.t || 0, ms);
    } else {
      leads.unshift({ id: 'LD' + ms + Math.random().toString(36).slice(2, 5), channel: 'whatsapp', source: 'whatsapp',
        handle: '+' + to, name: '', phone: '+' + to, email: '', reg: '', year: null, make: '', model: '',
        what: '', state: 'new', jobId: '', notes: '', by: 'relay/phone', at: 'just now', t: ms, messages: [msg] });
    }
    data.leads = trimLeads(leads, 2000);
    return data;
  });
  seen.put(key, '1', 21600);
}
// v6: nothing is ever dropped. Every save route failed (database down?) → keep the
// raw WhatsApp in Script Properties; replayParked() (run by the autopilot every
// minute) tries again until it lands, then deletes it.
// 1 Jan 2027: the Claude key can come from the GitHub secret ANTHROPIC_API_KEY — the deploy workflow writes it into the
// line below in the Apps Script copy only (never in the repo). It wins over the Script Property, because Apps Script's
// settings page goes read-only past 50 properties. Empty here = use the Script Property as before.
var KITH_CLAUDE_KEY_DEPLOYED = '';
function kithClaudeKey() {
  return KITH_CLAUDE_KEY_DEPLOYED || PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY') || '';
}
function parkIncoming(m, name, channel, why) {
  try {
    PropertiesService.getScriptProperties().setProperty('PARKED_' + String(m.id || Date.now()).replace(/[^A-Za-z0-9]/g, '').slice(-60),
      JSON.stringify({ m: m, name: name || '', channel: channel || 'whatsapp', why: why || '', at: Date.now(), tries: 0 }).slice(0, 8500));
    console.error('PARKED WhatsApp ' + m.id + ' — will retry: ' + why);
  } catch (e) { console.error('Could not even park WhatsApp ' + (m && m.id) + ': ' + e); }
}
function replayParked() {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties(), done = 0, left = 0;
  Object.keys(all).filter(function (k) { return k.indexOf('PARKED_') === 0; }).slice(0, 10).forEach(function (k) {
    var p; try { p = JSON.parse(all[k]); } catch (e) { props.deleteProperty(k); return; }
    try {
      CacheService.getScriptCache().remove('in-' + p.m.id);
      var ping = sb('jobs?id=eq.__leads__&select=id');            // is the database back?
      if (ping.code >= 300) throw new Error('database still down');
      props.deleteProperty(k);                                   // saveIncoming parks it again if it still fails
      saveIncoming(p.m, p.name, p.channel); done++;
    } catch (e) { left++; }
  });
  return { replayed: done, waiting: left };
}
// Keep the inbox under its size limit without ever dropping a lead someone still needs:
// finished leads (in the CRM, junk, deleted) go first, oldest first.
function trimLeads(leads, max) {
  if (leads.length <= max) return leads;
  var over = leads.length - max, finished = function (l) { return !l || l.deleted || l.state === 'junk' || l.state === 'job' || (l.jobId && !l.linkedJob); };
  var order = leads.map(function (l, i) { return i; }).filter(function (i) { return finished(leads[i]); })
    .sort(function (a, b) { return ((leads[a] || {}).t || 0) - ((leads[b] || {}).t || 0); });
  var drop = {}; order.slice(0, over).forEach(function (i) { drop[i] = 1; });
  var kept = leads.filter(function (l, i) { return !drop[i]; });
  return kept.length > max ? kept.slice(0, max) : kept;
}
function digits(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('0') === 0) d = '44' + d.slice(1); return d; }
// Read → change → write only if nobody saved in between, else go round again.
function leadsCas(fn) {
  for (var i = 0; i < 6; i++) {
    var r = sb('jobs?id=eq.__leads__&select=data,updated_at');
    var row = Array.isArray(r.data) && r.data[0];
    var next = fn(row ? JSON.parse(JSON.stringify(row.data || {})) : null);
    if (next == null) return null;
    var stamp = new Date().toISOString(), w;
    if (!row) {
      w = sb('jobs', { method: 'post', prefer: 'return=representation', body: [{ id: '__leads__', data: next, updated_at: stamp }] });
      if (w.code === 409) continue;
    } else {
      var cond = row.updated_at == null ? 'updated_at=is.null' : 'updated_at=eq.' + encodeURIComponent(row.updated_at);
      w = sb('jobs?id=eq.__leads__&' + cond, { method: 'patch', prefer: 'return=representation', body: { data: next, updated_at: stamp } });
    }
    if (w.code < 300 && Array.isArray(w.data) && w.data.length) return next;
    if (w.code >= 300 && w.code !== 409) throw new Error('database said ' + w.code);
    Utilities.sleep(150 + Math.floor(Math.random() * 300));
  }
  throw new Error('too many saves at once');
}
function msgText(m) {
  if (m.type === 'text') return (m.text && m.text.body) || '';
  if (m.type === 'button') return (m.button && m.button.text) || '';
  if (m.type === 'interactive') return ((m.interactive && (m.interactive.button_reply || m.interactive.list_reply)) || {}).title || '';
  var o = m[m.type] || {}, extra = '';
  if (m.type === 'location') extra = [o.name, o.address, (o.latitude != null ? o.latitude + ',' + o.longitude : '')].filter(Boolean).join(' · ');
  else extra = [o.caption, m.type === 'document' && !o.caption ? o.filename : ''].filter(Boolean).join(' ');
  return '[' + m.type + ']' + (extra ? ' ' + String(extra).slice(0, 1000) : '');
}
// v6 (30 Nov 2026): keep the actual photo / video / voice note / file.
// Meta keeps media for 30 days behind the token; we copy it into Supabase
// Storage once, when it arrives, so it never expires and staff can open it.
var MEDIA_TYPES = { image: 1, video: 1, audio: 1, document: 1, sticker: 1 };
var MEDIA_MAX = 25 * 1024 * 1024;
function mediaExt(mime, type) {
  var x = String(mime || '').split(';')[0].split('/')[1] || '';
  x = { jpeg: 'jpg', quicktime: 'mov', mpeg: 'mp3', 'vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx' }[x] || x;
  return /^[a-z0-9]{2,5}$/.test(x) ? x : ({ image: 'jpg', video: 'mp4', audio: 'ogg', sticker: 'webp' }[type] || 'bin');
}
function saveMedia(m) {
  if (!MEDIA_TYPES[m.type]) return null;
  var o = m[m.type] || {};
  var out = { type: m.type, id: o.id || '', mime: o.mime_type || '', caption: o.caption || '', filename: o.filename || '', voice: !!o.voice };
  if (!o.id) { out.err = 'no media id'; return out; }
  if (!P('META_TOKEN') || !P('SB_URL')) { out.err = 'relay not set up for photos'; return out; }
  try {
    var info = UrlFetchApp.fetch(GRAPH + o.id, { headers: { Authorization: 'Bearer ' + P('META_TOKEN') }, muteHttpExceptions: true });
    var meta = JSON.parse(info.getContentText() || '{}');
    if (info.getResponseCode() >= 300 || !meta.url) throw new Error('Meta media ' + info.getResponseCode());
    if (meta.file_size && meta.file_size > MEDIA_MAX) { out.err = 'too big to copy (' + Math.round(meta.file_size / 1048576) + ' MB)'; return out; }
    var file = UrlFetchApp.fetch(meta.url, { headers: { Authorization: 'Bearer ' + P('META_TOKEN') }, muteHttpExceptions: true });
    if (file.getResponseCode() >= 300) throw new Error('Meta download ' + file.getResponseCode());
    out.mime = meta.mime_type || out.mime || 'application/octet-stream';
    var bucket = P('MEDIA_BUCKET') || 'job-sheets', base = P('SB_URL').replace(/\/$/, '');
    var path = 'whatsapp/' + String(m.from || 'unknown').replace(/\D/g, '') + '/' + String(m.id || o.id).replace(/[^A-Za-z0-9_-]/g, '').slice(-40) + '.' + mediaExt(out.mime, m.type);
    var up = UrlFetchApp.fetch(base + '/storage/v1/object/' + bucket + '/' + path, {
      method: 'post', contentType: out.mime, muteHttpExceptions: true, payload: file.getBlob().getBytes(),
      headers: { apikey: P('SB_KEY'), Authorization: 'Bearer ' + P('SB_KEY'), 'x-upsert': 'true' } });
    if (up.getResponseCode() >= 300) throw new Error('Storage ' + up.getResponseCode() + ' ' + up.getContentText().slice(0, 120));
    out.url = base + '/storage/v1/object/public/' + bucket + '/' + path;
    // 3 Dec 2026 (Logan: "voice notes"): a voice note is turned into words so Joseph / Sarah can read it. Needs the
    // OPENAI_API_KEY script property (Logan adds it); without it the voice note is kept as before, unread.
    if (m.type === 'audio' && P('OPENAI_API_KEY')) { try {
      var tr = UrlFetchApp.fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'post', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + P('OPENAI_API_KEY') },
        payload: { model: P('VOICE_MODEL') || 'whisper-1', language: 'en', file: file.getBlob().setName('voice.' + mediaExt(out.mime, 'audio')) } });
      var tj = JSON.parse(tr.getContentText() || '{}');
      if (tr.getResponseCode() < 300 && tj.text) out.transcript = String(tj.text).trim().slice(0, 2000); else out.terr = 'voice ' + tr.getResponseCode();
    } catch (e2) { out.terr = String(e2 && e2.message || e2).slice(0, 120); } }
  } catch (err) { out.err = String(err && err.message || err).slice(0, 200); console.error('media ' + o.id + ': ' + out.err); }
  return out;
}
// Click-to-WhatsApp ad → which ad the customer came from
function referralOf(m) {
  var r = m.referral; if (!r) return null;
  return { source: r.source_type || '', id: r.source_id || '', headline: r.headline || '', body: String(r.body || '').slice(0, 300), url: r.source_url || '', ctwa: r.ctwa_clid || '' };
}
function saveIncomingTable(m, name, media) {
  if (!P('SB_URL')) throw new Error('SB_URL not set');
  var text = msgText(m) + (media && media.url ? ' ' + media.url : '');
  var phone = ukPhone(m.from);
  var ms = parseInt(m.timestamp, 10) * 1000 || Date.now();
  var msg = { dir: 'in', text: text, at: Utilities.formatDate(new Date(ms), 'Europe/London', 'dd MMM yyyy, HH:mm'), ts: ms, channel: 'whatsapp', waId: m.id };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var r = sb('kith_leads?select=id,data&order=updated_at.desc&limit=200');
    var rows = (r.data || []).filter(function (x) {
      var d = x.data || {};
      return d.source === 'whatsapp' && d.status !== 'converted' && d.status !== 'junk' && d.status !== 'moved' &&
        ukPhone((d.from || {}).phone) === phone;
    });
    var lead;
    if (rows.length) {
      lead = rows[0].data;
      lead.msgs = lead.msgs || [];
      if (lead.msgs.some(function (x) { return x.waId === m.id; })) return;   // Meta sends twice sometimes
      lead.msgs.push(msg);
      lead.ts = ms; lead.at = msg.at; lead.unread = true;
      if (lead.status === 'closed') lead.status = 'open';
    } else {
      lead = { id: 'WA' + ms + Math.floor(Math.random() * 997), source: 'whatsapp',
        from: { name: name, phone: phone, email: '', handle: '' }, subject: '', reg: '', work: '',
        status: 'new', unread: true, at: msg.at, ts: ms, msgs: [msg], assignedTo: '', meta: { via: 'relay' } };
    }
    lead.updatedAt = new Date().toISOString();
    var w = sb('kith_leads', { method: 'post', prefer: 'resolution=merge-duplicates,return=minimal',
      body: [{ id: lead.id, data: lead, updated_at: lead.updatedAt }] });
    if (!w || w.code >= 300) throw new Error('kith_leads said ' + (w && w.code));   // v6: tell the caller, so it parks the message
  } finally { lock.releaseLock(); }
}


/* -------------------------------------------------------------- EMAIL ----- */
// From the Gmail of the account this script runs as. The PDF is fetched from
// its link and attached, so the customer gets a real attachment.
// 8 Dec 2026: Google needs Logan to allow Gmail once for this script (the relay's email action failed with "The script
// does not have permission… gmail"). In the Apps Script editor: pick allowEmail → Run → Allow. Sends nothing.
function allowEmail() {
  var n = GmailApp.getInboxUnreadCount();
  Logger.log('Gmail allowed for ' + Session.getEffectiveUser().getEmail() + ' (' + n + ' unread). Email from the CRM will now send.');
  return true;
}
function sendEmail(b) {
  var to = String(b.to || '').trim();
  if (!/@/.test(to)) return { ok: false, error: 'no email address' };
  var opts = { name: b.fromName || 'KITH Cars' };
  if (b.replyTo) opts.replyTo = b.replyTo;
  if (b.html) opts.htmlBody = b.html;
  try {
    if (b.pdfUrl) {
      var blob = UrlFetchApp.fetch(b.pdfUrl, { muteHttpExceptions: true }).getBlob();
      blob.setName(b.pdfName || 'KITH Cars estimate.pdf');
      opts.attachments = [blob];
    }
    // 8 Dec 2026 (Logan: send Qdos the claim form "straight away" with the documents attached) — cc, plus any number
    // of attachments: files built in the CRM (b.files: {name, mime, b64}) and stored photos/documents (b.urls: {url,
    // name}). Gmail's limit is 25 MB a message, so attachments stop at 20 MB and the rest are listed in `skipped`.
    var cc = String(b.cc || '').split(/[,;\s]+/).filter(function (x) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); });
    if (cc.length) opts.cc = cc.join(',');
    var att = opts.attachments || [], bytes = 0, skipped = [], LIMIT = 20 * 1024 * 1024;
    (b.files || []).forEach(function (f) {
      if (!f || !f.b64) return;
      var bl = Utilities.newBlob(Utilities.base64Decode(String(f.b64)), f.mime || 'application/octet-stream', f.name || 'file');
      var n = bl.getBytes().length; if (bytes + n > LIMIT) { skipped.push(f.name || 'file'); return; }
      bytes += n; att.push(bl);
    });
    (b.urls || []).forEach(function (u) {
      if (!u || !/^https:\/\//.test(String(u.url || ''))) return;
      try {
        var r = UrlFetchApp.fetch(u.url, { muteHttpExceptions: true });
        if (r.getResponseCode() >= 300) { skipped.push(u.name || u.url); return; }
        var bl = r.getBlob(); if (u.name) bl.setName(u.name);
        var n = bl.getBytes().length; if (bytes + n > LIMIT) { skipped.push(u.name || u.url); return; }
        bytes += n; att.push(bl);
      } catch (e) { skipped.push(u.name || u.url); }
    });
    if (att.length) opts.attachments = att;
    GmailApp.sendEmail(to, b.subject || 'Your estimate — KITH Cars', b.text || '', opts);
    return { ok: true, via: 'gmail', from: Session.getEffectiveUser().getEmail(), attached: att.length, skipped: skipped };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

function relayAi(body) {
  var prompt = String(body.prompt || '').slice(0, 30000); if (!prompt.trim() && !(body.payload && body.payload.messages)) return { ok: false, error: 'nothing to ask' };
  var c = CacheService.getScriptCache(), k = 'aicalls:' + Utilities.formatDate(new Date(), 'Europe/London', 'yyyyMMddHH'), n = +(c.get(k) || 0);
  if (n >= 300) return { ok: false, error: 'too many AI calls this hour — try again shortly' };
  c.put(k, String(n + 1), 3700);
  // 14 Dec: the accounts app sends a whole Claude request (model / messages / max_tokens) — pass it straight through
  if (body.payload && body.payload.messages) {
    try {
      var k2 = kithClaudeKey(); if (!k2) return { ok: false, error: 'the AI key is not set on the relay' };
      var pl = body.payload; pl.max_tokens = Math.min(+pl.max_tokens || 2000, 8000); if (!pl.model) pl.model = PropertiesService.getScriptProperties().getProperty('JOSEPH_MODEL') || 'claude-sonnet-4-6';
      var rp = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-api-key': k2, 'anthropic-version': '2023-06-01' }, payload: JSON.stringify(pl) });
      var out = JSON.parse(rp.getContentText()); out.ok = rp.getResponseCode() < 300; if (!out.ok) out.error = (out.error && out.error.message) || ('AI ' + rp.getResponseCode());
      return out;
    } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 200) }; }
  }
  // 14 Dec: scanners (PO invoices, receipts, returns notes) send a photo too — read it with Claude directly
  if (body.image) {
    try {
      var key = kithClaudeKey(); if (!key) return { ok: false, error: 'the AI key is not set on the relay' };
      var mime = /pdf/i.test(body.mimeType || '') ? 'application/pdf' : (/png|webp|gif/i.test(body.mimeType || '') ? String(body.mimeType) : 'image/jpeg');
      var block = mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: mime, data: String(body.image) } } : { type: 'image', source: { type: 'base64', media_type: mime, data: String(body.image) } };
      var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: PropertiesService.getScriptProperties().getProperty('JOSEPH_MODEL') || 'claude-sonnet-4-6', max_tokens: 3000, temperature: 0, messages: [{ role: 'user', content: [block, { type: 'text', text: prompt }] }] }) });
      if (res.getResponseCode() >= 300) return { ok: false, error: 'AI ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 120) };
      return { ok: true, text: (JSON.parse(res.getContentText()).content || []).map(function (c) { return c.text || ''; }).join('') };
    } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 200) }; }
  }
  try { var t = mgLLM(String(body.system || 'You are the KITH Cars garage assistant. Answer exactly in the format asked.').slice(0, 8000), prompt);
    return t ? { ok: true, text: t } : { ok: false, error: 'the AI key is not set on the relay' }; }
  catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 200) }; }
}


/* 1 Jan 2027: WhatsApp number state + re-register (see doPost). */
function waNumberStatus() {
  if (!P('META_TOKEN') || !P('PHONE_ID')) return { ok: false, error: 'META_TOKEN / PHONE_ID not set' };
  var r = UrlFetchApp.fetch(GRAPH + P('PHONE_ID') + '?fields=display_phone_number,verified_name,status,name_status,code_verification_status,quality_rating,platform_type,throughput,messaging_limit_tier,is_official_business_account',
    { headers: { Authorization: 'Bearer ' + P('META_TOKEN') }, muteHttpExceptions: true });
  var d = {}; try { d = JSON.parse(r.getContentText()); } catch (e) {}
  return { ok: r.getResponseCode() === 200, code: r.getResponseCode(), number: d, error: d.error ? (d.error.message || '') + ' (' + d.error.code + ')' : '' };
}
function waRegister(pin) {
  pin = String(pin || '').replace(/\D/g, '');
  if (pin.length !== 6) return { ok: false, error: 'the PIN must be 6 digits' };
  if (!P('META_TOKEN') || !P('PHONE_ID')) return { ok: false, error: 'META_TOKEN / PHONE_ID not set' };
  var r = UrlFetchApp.fetch(GRAPH + P('PHONE_ID') + '/register', { method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + P('META_TOKEN') }, muteHttpExceptions: true,
    payload: JSON.stringify({ messaging_product: 'whatsapp', pin: pin }) });
  var d = {}; try { d = JSON.parse(r.getContentText()); } catch (e) {}
  var ok = r.getResponseCode() === 200 && d.success !== false;
  try { console.log('wa_register ' + r.getResponseCode() + ' ' + (ok ? 'ok' : JSON.stringify(d.error || d).slice(0, 300))); } catch (e) {}
  return { ok: ok, code: r.getResponseCode(), error: d.error ? (d.error.error_user_msg || d.error.message || '') + ' (' + d.error.code + (d.error.error_subcode ? '/' + d.error.error_subcode : '') + ')' : '' };
}
