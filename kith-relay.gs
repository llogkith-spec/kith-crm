/* =============================================================================
   KITH WHATSAPP + TEXT + EMAIL + STRIPE RELAY  ·  kith-relay.gs  ·  v5 (29 Nov 2026)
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
  if (p['hub.mode'] === 'subscribe') {
    if (p['hub.verify_token'] === P('VERIFY_TOKEN')) return ContentService.createTextOutput(p['hub.challenge'] || '');
    return ContentService.createTextOutput('wrong verify token');
  }
  return json({ ok: true, relay: 'kith', version: 2 });
}

/* --------------------------------------------------------------- POST ----- */
function doPost(e) {
  // Twilio: a customer texted the KITH number (form post, not JSON)
  var tp = (e && e.parameter) || {};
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

  if (body.action === 'ping') {
    return json({ ok: true, version: 5, email: true, sms: smsReady(), stripe: !!P('STRIPE_KEY'),
      ready: { token: !!P('META_TOKEN'), phoneId: !!P('PHONE_ID'), key: !!(P('SB_URL') && P('SB_KEY')), webhook: !!P('VERIFY_TOKEN'), sms: smsReady() },
      sentThisHour: countThisHour(false) });
  }
  if (body.action === 'send') return json(sendMessage(body));
  if (body.action === 'email') return json(sendEmail(body));
  if (body.action === 'sms') return json(sendSms(body));
  if (body.action === 'paylink') return json(makePayLink(body));
  return json({ ok: false, error: 'unknown action' });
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
function smsReady() { return !!(P('TWILIO_SID') && P('TWILIO_TOKEN') && P('TWILIO_FROM')); }
function sendSms(b) {
  if (!smsReady()) return { ok: false, error: 'Text messages not set up — TWILIO_SID / TWILIO_TOKEN / TWILIO_FROM missing', permanent: true };
  var to = toIntl(b.to);
  if (!to) return { ok: false, error: 'No number', permanent: true };
  var text = String(b.text || '').trim();
  if (b.document && b.document.link) text += '\n\nYour estimate (PDF): ' + b.document.link;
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
function sendMessage(b) {
  if (!P('META_TOKEN') || !P('PHONE_ID')) return { ok: false, error: 'Relay not set up — META_TOKEN / PHONE_ID missing' };
  var to = toIntl(b.to);
  if (!to) return { ok: false, error: 'No number' };
  var payload;
  if (b.useTemplate && b.template) {
    var comps = [];
    // a template with a PDF header (kith_estimate) carries the document here
    if (b.document && b.document.link) comps.push({ type: 'header', parameters: [{ type: 'document', document: { link: b.document.link, filename: b.document.filename || 'estimate.pdf' } }] });
    if (b.params && b.params.length) comps.push({ type: 'body', parameters: b.params.map(function (x) { return { type: 'text', text: String(x) }; }) });
    payload = { messaging_product: 'whatsapp', to: to, type: 'template',
      template: { name: b.template, language: { code: 'en_GB' }, components: comps } };
  } else if (b.document && b.document.link) {
    payload = { messaging_product: 'whatsapp', to: to, type: 'document',
      document: { link: b.document.link, filename: b.document.filename || 'estimate.pdf', caption: String(b.text || '').slice(0, 1000) } };
  } else {
    payload = { messaging_product: 'whatsapp', to: to, type: 'text', text: { body: String(b.text || ''), preview_url: true } };
  }
  var res = UrlFetchApp.fetch(GRAPH + P('PHONE_ID') + '/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + P('META_TOKEN') }, payload: JSON.stringify(payload) });
  var out = {};
  try { out = JSON.parse(res.getContentText()); } catch (err) {}
  if (res.getResponseCode() < 300 && out.messages && out.messages[0]) {
    var id = out.messages[0].id;
    countThisHour(true);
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
      (v.statuses || []).forEach(function (s) {
        saveStatus(s.id, s.status, parseInt(s.timestamp, 10) * 1000, s.recipient_id,
          s.errors && s.errors[0] ? (s.errors[0].title || s.errors[0].message || '') : '');
      });
      var names = {};
      (v.contacts || []).forEach(function (c) { names[c.wa_id] = (c.profile && c.profile.name) || ''; });
      (v.messages || []).forEach(function (m) { saveIncoming(m, names[m.from] || ''); });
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
  try {
    var r = leadsCas(function (data) {
      data = data || {}; var leads = Array.isArray(data.leads) ? data.leads : [];
      if (leads.some(function (l) { return l && (l.messages || []).some(function (x) { return x && x.waId === m.id; }); })) return null;
      var msg = { dir: 'in', channel: channel, at: 'just now', t: ms, text: text, waId: m.id };
      var samePhone = function (l) { return l && digits(l.phone) && digits(l.phone) === digits(phone); };
      var open = leads.filter(function (l) {
        // still open = not yet in the CRM, OR linked to a job that already existed (website quote)
        // and not yet dealt with — the same test as kith-bot.js leadState()
        var closed = l.jobId && (l.state === 'job' || !l.linkedJob);
        return samePhone(l) && !closed && l.state !== 'junk' && !l.deleted && (ms - (l.t || 0)) < 7 * 864e5;
      })[0];
      if (open) {
        open.messages = (open.messages || []).concat([msg]).slice(-100);
        if (!open.what && text) open.what = text;
        if (!open.name && name) open.name = name;
        open.t = Math.max(open.t || 0, ms); open.at = 'just now';
        if (open.triage) delete open.triage.text_hash;   // the autopilot triages the new message
        if (open.noAuto) open.noAuto = false;            // the customer wrote again: handle it normally
      } else {
        var old = leads.filter(function (l) { return samePhone(l) && l.jobId; })[0];
        leads.unshift({ id: 'LD' + ms + Math.random().toString(36).slice(2, 5), channel: channel, source: channel,
          handle: phone, name: name || '', phone: phone, email: '', reg: '', year: null, make: '', model: '',
          what: text, state: 'new', jobId: '', returningJobId: old ? old.jobId : '', notes: '',
          by: 'relay/' + channel, at: 'just now', t: ms, messages: [msg] });
      }
      data.leads = leads.slice(0, 2000);
      return data;
    });
    if (m.id) seen.put(key, '1', 21600);
    console.log(channel + ' from ' + phone + (r ? ' saved to the inbox' : ' already in the inbox'));
  } catch (err) {
    // ONE INBOX (29 Nov 2026): second try through the inbox's front door,
    // so the message still lands in the Lead Inbox. The old kith_leads table
    // is the very last resort (the CRM moves anything there across).
    try {
      var res = UrlFetchApp.fetch(P('SB_URL').replace(/\/$/, '') + '/functions/v1/inbox-ingest', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { apikey: P('SB_KEY'), Authorization: 'Bearer ' + P('SB_KEY'), 'x-caller': 'kith-relay' },
        payload: JSON.stringify({ channel: channel, sender_name: name || '', sender_phone: phone, message_text: text,
          received_at: new Date(ms).toISOString(), wa_message_id: m.id || '' })
      });
      if (res.getResponseCode() < 300) { if (m.id) seen.put(key, '1', 21600); console.log(channel + ' from ' + phone + ' saved through inbox-ingest'); return; }
      throw new Error('inbox-ingest ' + res.getResponseCode());
    } catch (err2) {
      console.error('Could not save the WhatsApp from ' + phone + ' to the inbox: ' + err + ' / ' + err2 + ' — saved to kith_leads; the CRM moves it across');
      saveIncomingTable(m, name);
    }
  }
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
  return '[' + m.type + ']';
}
function saveIncomingTable(m, name) {
  if (!P('SB_URL')) return;
  var text = msgText(m);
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
    sb('kith_leads', { method: 'post', prefer: 'resolution=merge-duplicates,return=minimal',
      body: [{ id: lead.id, data: lead, updated_at: lead.updatedAt }] });
  } finally { lock.releaseLock(); }
}


/* -------------------------------------------------------------- EMAIL ----- */
// From the Gmail of the account this script runs as. The PDF is fetched from
// its link and attached, so the customer gets a real attachment.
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
    GmailApp.sendEmail(to, b.subject || 'Your estimate — KITH Cars', b.text || '', opts);
    return { ok: true, via: 'gmail', from: Session.getEffectiveUser().getEmail() };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}
