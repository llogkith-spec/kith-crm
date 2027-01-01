/* AUTOPILOT · kith-autopilot.gs · goes in the "KITH whatsapp" project ====================================
   KITH AUTOPILOT  ·  kith-autopilot.gs  ·  v1.0 (13 Nov 2026)
   =============================================================================
   The part that works when nobody has the CRM or the inbox open. It runs once
   a minute on Google's servers, next to kith-relay.gs, in the SAME Apps Script
   project (it uses the relay's Script Properties and its sendMessage()).

   Every minute it does four things:

     0. AGENT     The AI adviser (Supabase function "adviser") answers new
                  WhatsApp messages in its own words — receptionist, service
                  adviser and salesperson. It asks for what's missing (name,
                  reg, what's wrong), answers from KITH's real terms, sends the
                  Brain's price range on retail mechanical work, and hands the
                  chat to a person (WhatsApp ping with a summary) on a YES, a
                  booking, a complaint, haggling, bodywork photos, or anything
                  it is unsure of. Then it goes quiet on that chat. Staff can
                  press "Take over" in the inbox to stop it on any chat.
                  In test mode it writes DRAFTS into the thread — nothing goes.

     1. TRIAGE    New inbox messages (last 24 h) go through the triage AI —
                  exactly what kith-inbox.html does when it is open: a rapid
                  fire price range for retail mechanical enquiries, otherwise
                  a short "we've got your enquiry" reply, plus a WhatsApp ping
                  to the right person. Ambiguous ones are left for Logan.
     2. RANGE     Retail jobs typed in on the intake form get their instant
                  price range from the Brain on WhatsApp — the same message
                  as the CRM's "Send this range" button. Not for trade, AA,
                  warranty, insurance, comebacks, walk-ins, BMG, MOT-only,
                  tyre-fit-only, recovery, "diagnostic first" (safety) jobs,
                  or a customer the inbox already sent a range to.
     3. SEND      Empties the outbox: every queued WhatsApp message from the
                  inbox and the CRM (acks, ranges, staff pings, the quote you
                  approve at sign-off) goes out through the relay. Outside
                  Meta's 24-hour window it uses the approved template instead
                  (see WHATSAPP-TEMPLATES.md). Nothing older than 24 h is
                  sent, so an old backlog never goes out by surprise.

   MODES — Script property AUTOPILOT
     off   does nothing
     test  (default) triages and works out ranges, but sends NOTHING to a
           customer. The CRM job log shows "Autopilot would send …" so you can
           check the wording and the prices first.
     on    sends for real

   Script Properties it reads (the relay already has the first four)
     META_TOKEN, PHONE_ID, SB_URL, SB_KEY     — as for kith-relay.gs
     AUTOPILOT          off | test | on                       (default test)
     AP_TRIAGE          on | off   inbox triage step          (default on)
     AP_RANGE           on | off   intake-form range step     (default on)
     AP_SEND            on | off   outbox sender step         (default on)
     AP_AGENT           on | off   AI adviser on WhatsApp     (default on)
     AP_TOCRM           on | off   every customer enquiry → CRM job at 1 · Intake (default on)
     AP_MANAGER         on | off   AI manager (kith-manager.gs, own MANAGER switch) (default on)
     AP_MAX_AGE_HOURS   oldest message/job it will act on     (default 24)
     INBOX_URL          link put in staff pings (default the GitHub page)

   SET UP
     1. In the relay's Apps Script project: + → Script → name it
        kith-autopilot, paste this whole file in, save.
     2. Run autopilotSetup() once from the editor (approve the permissions).
        It adds the one-minute trigger and tells you what is missing.
     3. Leave AUTOPILOT on test for a day. Check the CRM job logs and the
        inbox. Then set AUTOPILOT = on.
   ============================================================================= */

var AP_VERSION = '1.1';

/* --------------------------------------------------------------- config --- */
// PB_SEEN: { '<intl number>': '<last-in t>:<len>' }, trimmed to the last 30 days. Old PB_<number> properties move in and are deleted.
function apPbSeen(P) {
  var seen = {}; try { seen = JSON.parse(P.getProperty('PB_SEEN') || '{}') || {}; } catch (e) { seen = {}; }
  var all = P.getProperties(), moved = false;
  Object.keys(all).forEach(function (k) { if (k.indexOf('PB_') === 0 && k !== 'PB_SEEN') { seen[k.slice(3)] = seen[k.slice(3)] || all[k]; P.deleteProperty(k); moved = true; } });
  if (moved) apPbSave(P, seen);
  return seen;
}
function apPbSave(P, seen) {
  var cut = Date.now() - 30 * 864e5;
  Object.keys(seen).forEach(function (n) { var t = parseInt(String(seen[n]).split(':')[0], 10) || 0; if (t && t < cut) delete seen[n]; });
  P.setProperty('PB_SEEN', JSON.stringify(seen));
}
function apProp(k, d) {
  if (k === 'ANTHROPIC_API_KEY' && typeof KITH_CLAUDE_KEY_DEPLOYED === 'string' && KITH_CLAUDE_KEY_DEPLOYED) return KITH_CLAUDE_KEY_DEPLOYED;   // 1 Jan 2027 — see kith-relay.gs
  var v = PropertiesService.getScriptProperties().getProperty(k);
  return v == null || v === '' ? (d == null ? '' : d) : v;
}
function apMode() {
  var m = String(apProp('AUTOPILOT', 'test')).toLowerCase().trim();
  return m === 'on' || m === 'off' ? m : 'test';
}
function apOn(k) { return String(apProp(k, 'on')).toLowerCase().trim() !== 'off'; }
function apSafe(fn, dflt) { try { return fn(); } catch (e) { return dflt; } }
function apMaxAgeMs() { return (parseFloat(apProp('AP_MAX_AGE_HOURS', '24')) || 24) * 3600e3; }

// Per-run limits keep one run well inside Apps Script's 6-minute limit
var AP_LIMIT = { agent: 4, triage: 4, range: 3, send: 25 };

// Who gets the staff ping for each triage category — same table as the inbox
var AP_STAFF_BY_ROLE = {                                     // numbers updated 30 Nov 2026 (Logan)
  adviser:  [{ name: 'Ali', wa: '2348126024190' }, { name: 'Elvis', wa: '254791757606' }],
  parts:    [{ name: 'Harith', wa: '447803469637' }, { name: 'Paul', wa: '2347069265766' }, { name: 'Sudha', wa: '447514422991' }],
  accounts: [{ name: 'Sudha', wa: '447514422991' }],
  director: [{ name: 'Logan', wa: '447470114333' }, { name: 'Sudha', wa: '447514422991' }],
  estimator: [{ name: 'Elvis', wa: '254791757606' }, { name: 'Paul', wa: '2347069265766' }, { name: 'Joel', wa: '' }],
  workshop: [{ name: 'Sudha', wa: '447514422991' }]          // workshop manager: today's bookings
};
// A role with no WhatsApp numbers yet hands over to the adviser instead
var AP_ROLE_FALLBACK = 'adviser';

// The template to use when Meta says we are outside the 24-hour window.
// Each returns [templateName, params] or null when it cannot be templated.
var AP_TEMPLATES = {
  triage_rapid_fire: function (m, ctx) {
    var l = ctx.lead, rf = l && l.triage && l.triage.rapidFireRange;
    if (!rf || !rf.lo || !rf.hi) return null;
    var ex = apExRange(rf.lo, rf.hi);
    return ['kith_price_range_exvat', [apFirst(l.name), String(ex.lo), String(ex.hi)]];
  },
  range: function (m, ctx) {
    var j = ctx.job; if (!j || !j.rangeLow) return null;
    var ex = apExRange(j.rangeLow, j.rangeHigh);
    return ['kith_price_range_exvat', [apFirst(j.name), String(ex.lo), String(ex.hi)]];
  },
  triage_ack: function (m, ctx) {
    return ['kith_enquiry_received', [apFirst(ctx.lead ? ctx.lead.name : '')]];
  },
  agent_reply: function () { return null; },   // only ever sent inside the 24-hour window
  still_there: function (m, ctx) {             // 31 Dec: "is this job still there?" outside the 24 h window → template {{1}} name, {{2}} link
    var l = ctx.lead || {}, u = (String(m.text || '').match(/https:\/\/www\.kithcars\.com\/\S+/) || ['https://www.kithcars.com'])[0];
    return ['kith_job_check', [apFirst(l.name || '') || 'there', u]];
  },
  campaign: function (m, ctx) {                // 31 Dec: bodywork win-back → template {{1}} first name, {{2}} the tracked link
    var l = ctx.lead || {}, u = (String(m.text || '').match(/https:\/\/www\.kithcars\.com\/\S+/) || [AP_BW.url])[0];
    return [AP_BW.tpl, [apFirst(l.name || '') || 'there', u]];
  },
  late: function (m, ctx) {
    var j = ctx.job || {};
    return ['kith_booking_late', [apFirst(j.name || ''), m.bookedTime ? apNiceTime(m.bookedTime) : 'today']];
  },
  on_way: function (m, ctx) {
    var j = ctx.job || {};
    return ['kith_booking_today', [apFirst(j.name || ''), m.bookedTime ? apNiceTime(m.bookedTime) : 'today']];
  },
  booking_reminder: function (m, ctx) {
    var j = ctx.job || {};
    return ['kith_booking_reminder', [apFirst(j.name || ''), m.bookedTime ? apNiceTime(m.bookedTime) : 'during opening hours']];
  },
  follow_up: function (m, ctx) {
    var l = ctx.lead || {};
    return ['kith_quote_follow_up', [apFirst(l.name || ''), String(m.veh || 'car').replace(/^your\s+/i, '')]];   // body: "…the quote we sent for your {{2}}…"
  },
  review: function (m, ctx) {                  // Joseph's day-after-payment review request (kith-manager.gs mgReviewAsk)
    var j = ctx.job || {};
    return ['kith_review_request', [apFirst(j.name || ''), String(apVeh(j) || 'car').replace(/^your\s+/i, '')]];
  },
  // 5 Dec 2026 — reminders / win-back / missed call (templates to create in Meta: see NOW.md "Waiting on Logan")
  mot_reminder: function (m, ctx) { var j = ctx.job || {}; return ['kith_mot_reminder', [apFirst(j.name || ''), String(j.reg || 'your car').toUpperCase()]]; },
  service_reminder: function (m, ctx) { var j = ctx.job || {}; return ['kith_service_reminder', [apFirst(j.name || ''), String(apVeh(j) || 'car').replace(/^your\s+/i, '')]]; },
  winback: function (m, ctx) { var j = ctx.job || {}; return ['kith_we_miss_you', [apFirst(j.name || ''), String(apVeh(j) || 'car').replace(/^your\s+/i, '')]]; },
  missed_call: function () { return ['kith_missed_call', []]; },
  // 8 Dec: deposit link outside the 24 h window — amount and link are read back out of Sarah's message
  deposit_request: function (m, ctx) { var j = ctx.job || {}, a = (String(m.text || '').match(/£\s?([\d,]+(?:\.\d\d)?)/) || [])[1], u = (String(m.text || '').match(/https?:\/\/\S+/) || [])[0];
    return a && u ? ['kith_deposit_request', [apFirst(j.name || ''), a, u]] : null; },
  xmas_winback: function (m, ctx) { var j = ctx.job || {}; return ['kith_christmas_miss_you', [apFirst(j.name || ''), String(apVeh(j) || 'car').replace(/^your\s+/i, '')]]; },
  staff_ping: function (m) {
    return ['kith_staff_alert', [apOneLine(m.text, 200)]];
  },
  quote: function (m, ctx) {
    var j = ctx.job; if (!j) return null;
    var amt = parseFloat(j.quote) || parseFloat(j.finalEst) || 0;
    var doc = apEstDoc(j);
    // With the TechMan PDF: the same kith_estimate template the CRM uses
    if (doc) return ['kith_estimate', [apFirst(j.name), apVeh(j), amt ? '£' + (amt / 1.2).toFixed(2) + ' + VAT' : 'on the attached estimate'], doc];
    if (!amt) return null;
    return ['kith_quote_ready', [apFirst(j.name), apVeh(j), amt.toFixed(2)]];
  }
};

/* ------------------------------------------------- WhatsApp templates in Meta -- */
// 8 Dec 2026 (Logan: "let's get this sorted" — the templates were his to create by hand). Every 6 hours the autopilot
// lists the templates on the WhatsApp Business Account and submits any of these that are missing (English UK), then
// tells Logan once when each is submitted, approved or rejected. Wording as written in NOW.md. WABA_ID is found from the
// token (debug_token) if it isn't set. Needs the token to have whatsapp_business_management.
var AP_TPL_SPECS = [
  { name: 'kith_mot_reminder', category: 'UTILITY', text: 'Hi {{1}}, just a heads-up — the MOT on {{2}} is due soon. Want us to book it in at KITH Cars? Reply with a day that suits.', ex: ['Sam', 'AB12 CDE'] },
  { name: 'kith_service_reminder', category: 'UTILITY', text: 'Hi {{1}}, it\'s nearly a year since we serviced your {{2}}, so it\'s due again soon. Want us to book it in? Reply with a day that suits.', ex: ['Sam', 'Ford Focus'] },
  { name: 'kith_we_miss_you', category: 'MARKETING', text: 'Hi {{1}}, it\'s been a while since we saw your {{2}} at KITH Cars. If it needs anything, reply here — £20 off your next job if you book before the end of next month. Reply STOP to opt out.', ex: ['Sam', 'Ford Focus'] },
  { name: 'kith_missed_call', category: 'UTILITY', text: 'Sorry we missed your call at KITH Cars! How can we help? Reply here and we\'ll get straight back to you.', ex: [] },
  { name: 'kith_christmas_miss_you', category: 'MARKETING', text: 'Hi {{1}}, Merry Christmas from all of us at KITH Cars! 🎄 We haven\'t seen your {{2}} for a while — if it needs anything before the new year, just reply here. As a thank-you for coming back: £20 off your next job if you book before 31 January. Reply STOP to opt out.', ex: ['Sam', 'Ford Focus'] },
  { name: 'kith_deposit_request', category: 'UTILITY', text: 'Hi {{1}}, to hold your booking at KITH Cars we take a 50% deposit of £{{2}}, which comes off your final bill. You can pay securely by card here: {{3}}', ex: ['Sam', '120.00', 'https://buy.stripe.com/example'] }];
function apWabaId() {
  var w = apProp('WABA_ID'); if (w) return w;
  var tok = apProp('META_TOKEN'); if (!tok) return '';
  var r = UrlFetchApp.fetch('https://graph.facebook.com/v21.0/debug_token?input_token=' + encodeURIComponent(tok) + '&access_token=' + encodeURIComponent(tok), { muteHttpExceptions: true });
  var d = {}; try { d = JSON.parse(r.getContentText() || '{}').data || {}; } catch (e) {}
  (d.granular_scopes || []).forEach(function (g) { if (!w && /whatsapp_business_(management|messaging)/.test(g.scope) && (g.target_ids || [])[0]) w = g.target_ids[0]; });
  if (w) PropertiesService.getScriptProperties().setProperty('WABA_ID', w);
  return w;
}
function apEnsureTemplates(out, now) {
  var P = PropertiesService.getScriptProperties(); if (now - +(P.getProperty('TPL_CHECK_V2') || 0) < 6 * 3600e3) return;
  P.setProperty('TPL_CHECK_V2', String(now));
  var note = function (t) { out.templates = t; apSafe(function () { apCasRow('__setup__', function (d) { d = d || {}; d.templates = { at: apTs(new Date(now)), result: t }; return d; }); }); };
  var waba = apSafe(apWabaId, ''), tok = apProp('META_TOKEN'); if (!waba || !tok) { note('no WABA_ID — add WABA_ID (WhatsApp Business Account ID) in Script Properties'); return; }
  var G = 'https://graph.facebook.com/v21.0/' + waba + '/message_templates', H = { Authorization: 'Bearer ' + tok };
  var lr = UrlFetchApp.fetch(G + '?fields=name,status,language&limit=250', { headers: H, muteHttpExceptions: true });
  if (lr.getResponseCode() >= 300) { note('Meta refused the template list (' + lr.getResponseCode() + '): ' + apOneLine(lr.getContentText(), 200)); return; }
  var have = {}; ((JSON.parse(lr.getContentText() || '{}').data) || []).forEach(function (t) { have[t.name] = have[t.name] === 'APPROVED' ? 'APPROVED' : t.status; });
  var was = {}; try { was = JSON.parse(P.getProperty('TPL_STATUS') || '{}'); } catch (e) {}
  var news = [];
  AP_TPL_SPECS.forEach(function (t) {
    if (!have[t.name]) {
      var comp = { type: 'BODY', text: t.text }; if (t.ex.length) comp.example = { body_text: [t.ex] };
      var cr = UrlFetchApp.fetch(G, { method: 'post', contentType: 'application/json', headers: H, muteHttpExceptions: true,
        payload: JSON.stringify({ name: t.name, language: 'en_GB', category: t.category, components: [comp] }) });
      var cj = {}; try { cj = JSON.parse(cr.getContentText() || '{}'); } catch (e) {}
      have[t.name] = cr.getResponseCode() < 300 ? (cj.status || 'PENDING') : 'FAILED: ' + apOneLine(((cj.error || {}).error_user_msg || (cj.error || {}).message || cr.getResponseCode()), 120);
    }
    if (was[t.name] !== have[t.name]) news.push(t.name + ': ' + have[t.name]);
    was[t.name] = have[t.name];
  });
  P.setProperty('TPL_STATUS', JSON.stringify(was));
  note(Object.keys(was).map(function (k) { return k + ' ' + was[k]; }).join('; '));
  if (news.length) {
    var text = '📝 WhatsApp templates in Meta (I submit and check these myself):\n' + news.map(function (x) { return '• ' + x.replace(/: APPROVED$/, ' ✅ approved').replace(/: (PENDING|IN_APPEAL)$/, ' ⏳ waiting for Meta').replace(/: REJECTED$/, ' ❌ rejected — tell Claude'); }).join('\n');
    var msgs = (AP_STAFF_BY_ROLE.director || []).filter(function (s) { return s.wa && s.name === 'Logan'; }).map(function (s, i) { return apMsg({ kind: 'staff_ping', phone: s.wa, route: ['whatsapp'], idSuffix: '-tpl' + i + now, text: text }); });
    if (msgs.length) apQueue(msgs);
  }
}

/* ----------------------------------------------------------- setup / run -- */
function autopilotSetup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'autopilotRun') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('autopilotRun').timeBased().everyMinutes(1).create();
  var need = ['SB_URL', 'SB_KEY', 'META_TOKEN', 'PHONE_ID'].filter(function (k) { return !apProp(k); });
  var msg = 'Autopilot v' + AP_VERSION + ' — trigger added (every minute). Mode: ' + apMode() + '.' +
    (need.length ? ' MISSING Script properties: ' + need.join(', ') + ' — triage and ranges still run, sending waits.' : ' All properties present.');
  console.log(msg);
  return msg;
}

// 16 Dec 2026 (live: runs hitting Google's 6-minute limit every ~5 min since at least 07:25). Diagnostic only — sends
// nothing: every step that takes over 3 s is logged (Executions → the run → Cloud logs: "slow step …") and the run's
// totals go in the heartbeat (autopilot.last.slow). Remove once the slow step is found and fixed.
var AP_TIMED_STEPS = ['apStepAgent', 'apStepCallEmails', 'apStepLeadBookings', 'apStepLeadTexts', 'apStepCourtesy', 'apStepFollowUp', 'apStepLeadCalls', 'apStepLoganFeed', 'apStepMissedCalls', 'apStepOnWay', 'apStepPaymentNews', 'apStepPhoneBookings', 'apStepQuotePicks', 'apStepRange', 'apStepReminders', 'apStepSend', 'apStepSpinWins', 'apStepSupplierJobs', 'apStepTerms', 'apStepToCrm', 'apStepTriage', 'apStepVoicemails', 'apStepWebDupes', 'apEnsureTemplates', 'apJosephQuick', 'mgrStep', 'alStep', 'ciStep', 'mgAnswers', 'mgArrivalAsk', 'mgBadReviews', 'mgBoards', 'mgBookedNews', 'mgCallStep', 'mgCapacity', 'mgChats', 'mgClaimAlertStep', 'mgCollection', 'mgCourtesyDay', 'mgDaily', 'mgDepositStep', 'mgEmailStep', 'mgEveSend', 'mgGarageStep', 'mgHcOffer', 'mgInbound', 'mgInvoiceNews', 'mgInvoiceServer', 'mgKpi', 'mgLeads', 'mgLifecycle', 'mgLogan', 'mgMarketing', 'mgMechanics', 'mgNoShows', 'mgPdfWaiters', 'mgPhotoQuote', 'mgPlanTomorrow', 'mgPoChecks', 'mgPriceCheck', 'mgProblems', 'mgProgress', 'mgQcStep', 'mgQuestions', 'mgQuoteRescue', 'mgReferralCredits', 'mgRegLookup', 'mgReports', 'mgReschedule', 'mgReviewAsk', 'mgReviewPush', 'mgSafety', 'mgScopeStep', 'mgScorecard', 'mgSeedDirectory', 'mgServiceStep', 'mgSetupCheck', 'mgSignoffDigest', 'mgSop', 'mgSpinAsk', 'mgStuckRoll', 'mgSubs', 'mgSupplierChase', 'mgTaskStep', 'mgTasks', 'mgTeamLessons', 'mgUndoStep', 'mgUpsellYes', 'mgVoiceBrief', 'mgWarn', 'mgWhichRemind', 'mgXmas', 'aiBankMatch', 'aiBillsStep', 'aiCarFinance', 'aiCashForecast', 'aiChaseCall', 'aiClaimCheck', 'aiInvoiceMail', 'aiMoneySummary', 'aiMonthEnd', 'aiPayList', 'aiPayReminders', 'aiReturns', 'aiTillCount', 'aiVatPack', 'aiWarranty'];
var _apTimed = false, _apSlowOut = null;
function apTimeSteps(out) {
  out.slow = {}; _apSlowOut = out;
  if (_apTimed) return; _apTimed = true;
  var g = (function () { return this; })() || {};
  AP_TIMED_STEPS.forEach(function (k) {
    var f = g[k]; if (typeof f !== 'function' || f._timed) return;
    var w = function () { var t = Date.now(); try { return f.apply(this, arguments); } finally {
      var ms = Date.now() - t; if (ms > 3000) { console.log('slow step ' + k + ' ' + ms + ' ms'); if (_apSlowOut) _apSlowOut.slow[k] = (_apSlowOut.slow[k] || 0) + ms; } } };
    w._timed = true; g[k] = w;
  });
}
function autopilotRun() {
  // Its own "running" marker, NOT the script lock: kith-relay.gs takes the
  // script lock for every incoming customer message, and holding it here for
  // a minute could make Meta's webhook time out and drop a message.
  var cache = CacheService.getScriptCache();
  var mine = String(Date.now()) + Math.random();
  if (cache.get('ap-running')) return { skipped: 'another run is still going' };
  cache.put('ap-running', mine, 330);               // expires on its own after 5½ min
  var lock = { releaseLock: function () { if (cache.get('ap-running') === mine) cache.remove('ap-running'); } };
  var out ={ at: new Date().toISOString(), mode: apMode(), version: AP_VERSION,
              agent: 0, handovers: 0, triaged: 0, ranges: 0, sent: 0, failed: 0, wouldSend: 0, notes: [] };
  try {
    if (out.mode === 'off') { apHeartbeat(out); return out; }
    if (out.mode === 'on' && !apWhatsAppReady()) out.notes.push('AUTOPILOT is on but META_TOKEN / PHONE_ID are missing — working in test mode until they are set');
    var now = Date.now();
    _apCal = null; _apLastIn = null; _apRowMemo = {}; _apRowMemoOn = true; _apFetchN = 0;
    apSafe(function () { apTimeSteps(out); });
    // 2 Dec 2026 (Logan: "Joseph takes forever"): staff WhatsApps that came in while the last run was busy are
    // answered FIRST (Joseph's quick pass, before Sarah's slower AI work), and again at the end of this run.
    apJosephQuick(out, cache);
    if (apOn('AP_AGENT'))  apStepAgent(out, now);
    if (apOn('AP_AGENT'))  apSafe(function () { apStepPhoneBookings(out, now); });
    if (apOn('AP_AGENT'))  apSafe(function () { apStepPaymentNews(out, now); });
    apSafe(function () { apStepMissedCalls(out, now); });
    apSafe(function () { apEnsureTemplates(out, now); });   // 8 Dec: submit missing WhatsApp templates to Meta, tell Logan when approved
    apSafe(function () { apStepLeadTexts(out, now); });     // 23 Dec: texts Logan sends from the Leads Breakdown page (Twilio's only exception)
    apSafe(function () { apStepLeadBookings(out, now); });  // 23 Dec: bookings made on the Leads Breakdown page → CRM calendar
    apSafe(function () { apStepCallEmails(out, now); });     // 8 Dec: CircleLoop / phone-system missed-call emails → missed calls
    apSafe(function () { apStepVoicemails(out, now); });    // 7 Dec: Sarah took a message on the phone → team told
    apSafe(function () { apStepCourtesy(out, now); });
    apSafe(function () { apStepQuotePicks(out, now); });   // 13 Dec: customer pressed Book on quote.html
    apSafe(function () { apStepTerms(out, now); });   // 11 Dec: booked retail customers sign the T&Cs (terms.html)
    try { apStepLeadCalls(out, now); } catch (e) { out.notes.push('lead calls: ' + String(e && e.message || e).slice(0, 160)); }   // 8 Dec: website lead → text → ring an online adviser → put through
    try { apStepWebDupes(out, now); } catch (e) { out.notes.push('website duplicates: ' + String(e && e.message || e).slice(0, 160)); }     // 8 Dec: website form sent twice → merged (strict: same phone + reg + work)
    apSafe(function () { apStepLoganFeed(out, now); });     // 6 Dec: every 30 min, Logan gets what Sarah's customers want      // 6 Dec: courtesy car — customer asks → T&Cs link; signed → on the job, team told
    apSafe(function () { apStepSupplierJobs(out, now); });  // 5 Dec: a job Sarah made from a supplier's auto-greeting → Lost (not a job)   // 5 Dec: missed call → Sarah texts the caller within a minute, team told
    apSafe(function () { apStepSpinWins(out, now); });   // 5 Dec: "WIN K3F9QX" from the spin-the-wheel → Logan sends the voucher   // 4 Dec: "I've paid / sent £150" → accounts told + customer thanked   // 4 Dec: a booking agreed in a chat a person is having → on the calendar + confirmed
    if (apOn('AP_TRIAGE')) apStepTriage(out, now);
    if (apOn('AP_TOCRM'))  apStepToCrm(out, now);
    if (apOn('AP_RANGE'))  apStepRange(out, now);
    if (apOn('AP_ONWAY'))  apStepOnWay(out, now);
    if (apOn('AP_REMIND')) apStepReminders(out, now);
    if (apOn('AP_FOLLOWUP')) apStepFollowUp(out, now);
    apSafe(function () { apStepBodyWinback(out, now); });   // 28 Dec: old bodywork enquiries that never booked → bodywork price page (tracked link)
    apSafe(function () { apStepLinkOpens(out, now); });     // 28 Dec: who opened a tracked website link
    apSafe(function () { apStepLinkNudge(out, now); });     // 30 Dec: Sarah guides people who were sent a price link and didn't finish
    apSafe(function () { apStepStillThere(out, now); });    // 31 Dec: "is this job still there?" to work enquiries that went quiet
    // 30 Nov 2026: the AI manager (kith-manager.gs) — chases staff, asks Logan, sends the reports
    // 8 Dec 2026 (live: "Service invoked too many times for one day: urlfetch" — everything stopped): Joseph's full
    // pass reads ~13 rows each time. Now every 2 minutes in the day and every 10 at night (21:30–07:00). Staff replies
    // still get his quick pass straight away (apJosephQuick). MG_EVERY_MIN=1 in Script Properties = every minute again.
    if (apOn('AP_MANAGER') && typeof mgrStep === 'function' && apManagerDue(now)) {
      try { mgrStep(out, now); } catch (e) { out.notes.push('manager: ' + String(e && e.message || e)); }
    }
    // 30 Nov 2026: WhatsApps the relay couldn't save (database down) are parked and retried here
    if (typeof replayParked === 'function') { try { var rp = replayParked(); if (rp.replayed || rp.waiting) out.notes.push('parked WhatsApps: ' + rp.replayed + ' saved, ' + rp.waiting + ' still waiting'); } catch (e) {} }
    if (apOn('AP_SEND'))   apStepSend(out, now);
    apJosephQuick(out, cache);                      // anything staff sent during this run
    apFetchCount(out);
    apHeartbeat(out);
  } catch (e) {
    out.error = String(e && e.message || e);
    console.error(e);
    try { apFetchCount(out); } catch (x) {}
    try { apDownAlert(out); } catch (x) {}
    try { apHeartbeat(out); } catch (x) {}
  } finally {
    _apRowMemoOn = false; _apRowMemo = {};
    lock.releaseLock();
  }
  return out;
}

// 8 Dec 2026 (Logan: "keep them running"). Database calls are counted per run and per day (Script Property FETCH_<date>);
// the heartbeat shows both, and past 15,000 in a day Joseph drops to every 10 minutes so Sarah keeps her share.
function apFetchCount(out) {
  var P = PropertiesService.getScriptProperties(), k = 'FETCH_' + apLondon(new Date(), 'yyyyMMdd');
  var n = (+(P.getProperty(k) || 0)) + _apFetchN; P.setProperty(k, String(n));
  out.fetches = _apFetchN; out.fetchToday = n;
  if (!out.error && P.getProperty('ERR_RUNS') && P.getProperty('ERR_RUNS') !== '0') P.setProperty('ERR_RUNS', '0');
  var y = 'FETCH_' + apLondon(new Date(Date.now() - 2 * 864e5), 'yyyyMMdd'); if (P.getProperty(y)) P.deleteProperty(y);
}
function apFetchToday() { return +(PropertiesService.getScriptProperties().getProperty('FETCH_' + apLondon(new Date(), 'yyyyMMdd')) || 0); }
// When a run dies on Google's daily limit (or any repeated error), Logan gets an EMAIL (a separate quota from fetching),
// at most every 6 hours — WhatsApp can't be relied on when the thing that sends WhatsApp is down.
function apDownAlert(out) {
  var P = PropertiesService.getScriptProperties(), last = +(P.getProperty('DOWN_MAIL_AT') || 0), err = String(out.error || '');
  if (!err || Date.now() - last < 6 * 3600e3) return;
  var quota = /too many times|quota|rate limit/i.test(err);
  if (!quota) { var n = +(P.getProperty('ERR_RUNS') || 0) + 1; P.setProperty('ERR_RUNS', String(n)); if (n < 5) return; }
  P.setProperty('DOWN_MAIL_AT', String(Date.now())); P.setProperty('ERR_RUNS', '0');
  MailApp.sendEmail(apProp('ALERT_EMAIL') || 'llogkith@gmail.com', '⚠️ KITH agents stopped — ' + (quota ? 'Google daily limit' : 'repeated error'),
    'Sarah, Joseph and Aisha could not run at ' + apLondon(new Date(), 'HH:mm EEE d MMM') + '.\n\nError: ' + err.slice(0, 500) +
    (quota ? '\n\nGoogle\'s daily limit on outside requests is used up. They start again by themselves when it resets (within 24 hours). Messages wait in the outbox and go out then.' : '\n\nIt has failed 5 runs in a row. Tell Claude: "the agents are down" and paste this email.') +
    '\n\nLive status: https://llogkith-spec.github.io/kith-crm/agents.html');
}
function apManagerDue(now) {
  if (apProp('MG_EVERY_MIN') === '1') return true;
  if (apFetchToday() > 15000) return Math.floor(now / 60e3) % 10 === 0;      // nearly at Google's daily limit — Sarah first
  var m = parseInt(apLondon(new Date(now), 'H'), 10) * 60 + parseInt(apLondon(new Date(now), 'm'), 10), min = Math.floor(now / 60e3);
  return (m >= 21 * 60 + 30 || m < 7 * 60) ? min % 10 === 0 : min % 2 === 0;
}
// Joseph's quick pass inside the minute run, only when a staff message arrived while a run was going.
function apJosephQuick(out, cache, at) {
  if (!apOn('AP_MANAGER') || typeof mgrStep !== 'function' || !cache.get('mg-fast-pending')) return;
  cache.remove('mg-fast-pending');
  try {
    _apCal = null; _apLastIn = null;
    var t = at || Date.now();
    mgrStep(out, t, true);
    if (apOn('AP_SEND')) apStepSend(out, t);
  } catch (e) { out.notes.push('joseph quick: ' + String(e && e.message || e)); }
}

/* ======================================================= BOOKED TODAY */
// 30 Nov 2026 (Logan): every car on the calendar for today gets one message
// before its drop-off time — "are you on your way? we have you booked in" — and
// the workshop manager gets the day's list. Replies come back into Sarah's chat.
var AP_ONWAY_BEFORE_MS = 30 * 60e3;          // this long before the booked time
var AP_LATE_AFTER_MS = 30 * 60e3;
// On the calendar but not checked in yet (the calendar shows a car from sign-off onwards)
var AP_NOT_ARRIVED = ['booked', 'po', 'raised', 'so', 'soraised', 'ready', 'signoff', 'contact', 'contacted', 'waiting', 'waiting2'];            // not checked in this long after → "are you still coming?"
var AP_ONWAY_DEFAULT = { mon_fri: '08:00', sat: '09:00' };   // no time booked → opening time
function apOnWayTime(j, today) {
  var t = String(j.bookedTime || '').match(/^(\d{1,2}):(\d{2})/);
  if (t) return ('0' + t[1]).slice(-2) + ':' + t[2];
  return new Date(today + 'T12:00:00Z').getUTCDay() === 6 ? AP_ONWAY_DEFAULT.sat : AP_ONWAY_DEFAULT.mon_fri;
}
// London wall-clock "yyyy-MM-dd HH:mm" → epoch ms
function apLondonMs(ds, hm) {
  var guess = Date.parse(ds + 'T' + hm + ':00Z');
  if (isNaN(guess)) return NaN;                                // bad date/time on a job (e.g. "25:99") — never crash
  var off = parseInt(apLondon(new Date(guess), 'H'), 10) - parseInt(hm.split(':')[0], 10);   // 0 in winter, 1 in summer
  if (off > 12) off -= 24; if (off < -12) off += 24;
  return guess - off * 3600e3;
}
// The last few days of the chat say the booking is off: the customer cancelled, or KITH replied as if it was off
var AP_CANCEL_IN = /\b(cancel+(ed|ing)?|can'?[’]?t make it|cannot make it|won'?[’]?t (be (coming|able)|make it)|not coming|no longer (need|coming|required)|don'?[’]?t need (it|you|the booking)|found (someone|another garage)|going (elsewhere|with another)|got it (done|fixed) elsewhere|sorted it elsewhere)\b/i;
var AP_CANCEL_OUT = /if you need us (in|for) the future|sorry (to hear|you can'?[’]?t)|booking (is |has been )?cancel+ed|we'?ve cancel+ed|i'?ve cancel+ed|no problem,? (we'?ll|i'?ll) cancel|cancel+(ation|ed|ing)?\b.{0,60}\b(noted|passed (it|this|that)? ?on|let the team know|told the team|sorted)|(noted|passed (it|this|that)? ?on|let the team know|told the team)\b.{0,60}\bcancel/i;   // 4 Dec: Sarah's own "noted your cancellation" replies count
function apCancelledInChat(leads, num, j) {
  var l = (leads || []).filter(function (x) { return x && !x.deleted && apIntl(x.phone) === num; })[0]; if (!l) return '';
  var since = Date.parse(j.bookedAt || j.stageAt || '') || (Date.now() - 7 * 864e5);
  since = Math.max(since - 864e5, Date.now() - 10 * 864e5);
  var hit = (l.messages || []).filter(function (m) { return m && m.text && (m.t || 0) >= since && (m.dir === 'in' ? AP_CANCEL_IN.test(m.text) : AP_CANCEL_OUT.test(m.text)); }).slice(-1)[0];
  if (!hit) return '';
  // they booked again AFTER cancelling ("actually can I still come tomorrow?") → not cancelled
  // 4 Dec 2026 (live): "I cancelled on Wednesday…" must never read as booking again — a message that cancels is never a rebook
  if ((l.messages || []).some(function (m) { return m && m.dir === 'in' && (m.t || 0) > hit.t && !AP_CANCEL_IN.test(m.text || '') && /\b(still (come|coming|on for)|book (me )?(in|again)|rebook|see you (tomorrow|today|then)|yes,? (i'?ll|i will|i am|i'?m) (be )?(there|coming))\b/i.test(m.text || ''); })) return '';
  return hit.text;
}
// 4 Dec 2026 (live, Logan: "why does he keep doing this"): a customer who'd cancelled on Wednesday AND told us again after
// the reminder still got "are you on your way?" at 08:32 and "we were expecting you" at 09:36 — only the day-before reminder
// read the chat. Every booking message (reminder, on-the-way, not-arrived) now checks it; the workshop + director are told
// once per day to move the job to Lost.
function apHeldForCancel(msgs, j, num, allLeads, day, what) {
  var cx = apCancelledInChat(allLeads, num, j); if (!cx) return false;
  var held = apCasJob(j.id, function (x) { if (x.cxToldFor === day) return null; x.cxToldFor = day;
    x.log = (x.log || []).concat([{ t: apTs(), s: '🔕 No ' + what + ' sent — the customer cancelled on WhatsApp: "' + apOneLine(cx, 80) + '". Move the job to Lost.' }]); return x; });
  var seen = {};
  if (held) (AP_STAFF_BY_ROLE.workshop || []).concat(AP_STAFF_BY_ROLE.director || []).filter(function (s) { if (!s || !s.wa || seen[s.wa]) return false; seen[s.wa] = 1; return true; }).forEach(function (s, i) {
    msgs.push(apMsg({ kind: 'staff_ping', jobId: j.id, phone: s.wa, route: ['whatsapp'], idSuffix: '-cx' + day + i + j.id,
      text: '🔕 ' + (j.name || '?') + ' · ' + (j.reg || '') + ' is still booked in but cancelled on WhatsApp ("' + apOneLine(cx, 60) + '"). I have NOT messaged them. Please move the job to Lost in the CRM.' })); });
  return true;
}
// 4 Dec 2026 (live, Logan: "look, vehicle arrived"): the customer answered "Yeah I'm here" at 09:07, Sarah even said
// "welcome in", and at 09:36 they still got "we were expecting you at 9am" — the job hadn't been checked in on the CRM.
// The chat counts: "I'm here / arrived / dropped it off" → no late message, the workshop is told to check the car in;
// "on my way / running late / 10 mins" → no late message either.
var AP_HERE_RX = /\b(i'?m here|i am here|we'?re here|here now|just arrived|arrived|i'?m outside|outside now|in the car ?park|pulled in|at the garage|at yours|dropped (it|the car|off)|left (it|the car|the keys))\b/i;
var AP_COMING_RX = /\b(on (my|the|our) way|omw|running (a bit |abit )?late|be there (in|at|soon)|\d+\s*min(ute)?s?( away)?|stuck in traffic|nearly there|leaving now|coming now|5 mins)\b/i;
function apArrivalInChat(leads, num, since) {
  var l = (leads || []).filter(function (x) { return x && !x.deleted && apIntl(x.phone) === num; })[0]; if (!l) return null;
  var ins = (l.messages || []).filter(function (m) { return m && m.dir === 'in' && (m.t || 0) >= since && m.text; });
  var here = ins.filter(function (m) { return AP_HERE_RX.test(m.text); }).slice(-1)[0];
  if (here) return { here: true, text: here.text };
  var coming = ins.filter(function (m) { return AP_COMING_RX.test(m.text); }).slice(-1)[0];
  return coming ? { here: false, text: coming.text } : null;
}
// The day before (from 6pm): every car on tomorrow's calendar gets one reminder
var AP_REMIND_FROM_H = 18, AP_REMIND_TO_H = 21;
function apStepReminders(out, now) {
  var h = parseInt(apLondon(new Date(now), 'H'), 10);
  if (h < AP_REMIND_FROM_H || h >= AP_REMIND_TO_H) return;
  var tomorrow = apLondon(new Date(now + 864e5), 'yyyy-MM-dd');
  var res = apSb('jobs?select=id,data,updated_at&data-%3E%3Estage=in.(' + AP_NOT_ARRIVED.join(',') + ')&data-%3E%3EbookedFor=eq.' + tomorrow + '&limit=200');
  if (res.code >= 300 || !Array.isArray(res.data)) { out.notes.push('could not read tomorrow’s bookings: ' + res.code); return; }
  var msgs = [], leadMsgs = {}, allLeads = null;
  res.data.forEach(function (r) {
    var j = r.data || {}; j.id = j.id || r.id;
    if (!j || j.mergedInto || j.isInternal || j.jobType === 'recovery' || j.bookedFor !== tomorrow || j.remindedFor === tomorrow) return;
    var num = apJobNumber(j); if (!/^447\d{9}$/.test(num)) return;
    // 3 Dec 2026 (live, Logan): a customer who had CANCELLED on WhatsApp the day before still got "just a reminder you're
    // booked in" — the job was never moved. The chat is read first: a cancellation → no reminder, the workshop is told.
    allLeads = allLeads || apSafe(function () { return (apGetRow('__leads__').data || {}).leads || []; }, []);
    var cx = apCancelledInChat(allLeads, num, j);
    if (cx) {
      var held = apCasJob(j.id, function (x) { if (x.remindedFor === tomorrow) return null; x.remindedFor = tomorrow;
        x.log = (x.log || []).concat([{ t: apTs(), s: '🔕 No reminder sent — the customer cancelled on WhatsApp: "' + apOneLine(cx, 80) + '". Move the job to Lost.' }]); return x; });
      var cxSeen = {};
      if (held) (AP_STAFF_BY_ROLE.workshop || []).concat(AP_STAFF_BY_ROLE.director || []).filter(function (s) { if (!s || !s.wa || cxSeen[s.wa]) return false; cxSeen[s.wa] = 1; return true; }).forEach(function (s, i) {
        msgs.push(apMsg({ kind: 'staff_ping', jobId: j.id, phone: s.wa, route: ['whatsapp'], idSuffix: '-cx' + i + j.id,
          text: '🔕 ' + (j.name || '?') + ' · ' + (j.reg || '') + ' is still booked in tomorrow but cancelled on WhatsApp ("' + apOneLine(cx, 60) + '"). I have NOT sent a reminder. Please move the job to Lost in the CRM.' })); });
      out.reminderHeld = (out.reminderHeld || 0) + 1;
      return;
    }
    var hm = String(j.bookedTime || '').match(/^\d{1,2}:\d{2}/) ? apOnWayTime(j, tomorrow) : '';
    var veh = [j.make, j.model].filter(Boolean).join(' ');
    var m = apMsg({ kind: 'booking_reminder', jobId: j.id, leadId: j.leadId || '', phone: num, route: ['whatsapp', 'sms'], idSuffix: '-rem' + j.id,
      text: 'Hi ' + apFirst(j.name) + ', just a reminder you\'re booked in at KITH Cars tomorrow' + (hm ? ' at ' + apNiceTime(hm) : '') +
        (veh || j.reg ? ' for your ' + (veh || 'car') + (j.reg ? ' (' + j.reg + ')' : '') : '') +
        ' — Unit 1, Soho Mills, London Road, Hackbridge SM6 7HN.' + apBringText(j) + apCourtesyOffer(j) + ' Reply here if anything changes. — Sarah, KITH Cars' });
    m.bookedFor = tomorrow; m.bookedTime = hm;
    var marked = apCasJob(j.id, function (x) {
      if (x.remindedFor === tomorrow || x.bookedFor !== tomorrow || AP_NOT_ARRIVED.indexOf(x.stage) < 0) return null;
      x.remindedFor = tomorrow;
      x.log = (x.log || []).concat([{ t: apTs(), s: '🔔 Sarah sent the day-before reminder' + (hm ? ' (booked ' + apNiceTime(hm) + ' tomorrow)' : '') }]);
      return x;
    });
    if (!marked) return;
    msgs.push(m); leadMsgs[num] = m;
    out.reminded = (out.reminded || 0) + 1;
  });
  if (Object.keys(leadMsgs).length) apSafe(function () {
    apCasRow('__leads__', function (data) {
      data = data || {}; var seen = {};
      data.leads = (data.leads || []).map(function (l) {
        var m = l && leadMsgs[apIntl(l.phone)];
        if (!m || seen[m.to] || l.deleted) return l;
        seen[m.to] = 1; l = JSON.parse(JSON.stringify(l));
        l.messages = (l.messages || []).concat([apThreadMsg(m)]).slice(-100);
        return l;
      });
      return data;
    });
  });
  if (msgs.length) apQueue(msgs);
}

/* ---------------------------------------------------------- follow-ups -- */
// 1 Dec 2026 (Logan): "a follow-up Sarah does, like after 2 days". A customer who was given a
// price (range, quote or estimate) and then went quiet gets a friendly nudge from Sarah after
// 2 days, and a last one 5 days after that. Never: trade contacts, opted out, won/lost, booked
// or later jobs, junk, staff, or a chat with a question still waiting on us. A reply puts the
// chat back to normal. Mon–Sat 9am–6pm only. Template outside the 24h window: kith_quote_follow_up.
var AP_FOLLOWUP_DAYS = [2, 5, 7];              // first after 2 days quiet, second 5 days later, third (win-back offer) 7 days after that = day 14
var AP_FOLLOWUP_MAX = 8;                       // per run
var AP_FOLLOWUP_PAST = ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog'].concat(AP_DONE_STAGES);
function apFollowWhyNot(l, now, stageOf) {
  if (!l || l.deleted || l.state === 'junk' || l.quiet || apIsSupplier(l)) return 'skip';
  if (!/^447\d{9}$/.test(apIntl(l.phone)) || apIsStaff(l.phone)) return 'no mobile / staff';
  var a = l.agent || {}, msgs = (l.messages || []).filter(function (m) { return m && m.text; });
  if (a.optedOut || apIsStopReply(l)) return 'opted out';
  if (a.outcome && (a.outcomeAt || 0) >= ((msgs[msgs.length - 1] || {}).t || 0)) return 'won/lost';
  if (l.jobId && AP_FOLLOWUP_PAST.indexOf(stageOf(l.jobId)) >= 0) return 'booked or done';
  if (stageOf('num:' + apIntl(l.phone))) return 'another job for this number is booked, done or paid';   // 4 Dec (live): done + paid yesterday, still chased
  var last = msgs[msgs.length - 1]; if (!last || !last.t) return 'no messages';
  var priced = !!apLeadRange(l) || !!a.rangeSent || msgs.some(function (m) { return m.dir === 'out' && (/£\s?\d/.test(m.text) || /estimate|quote/i.test(m.kind || '')); });
  if (!priced) return 'no price given yet';
  if (last.dir === 'in' && /\?/.test(last.text)) return 'their question is waiting on us';
  var fu = a.followUps || [], lastFu = fu[fu.length - 1];
  if (fu.length >= AP_FOLLOWUP_DAYS.length) return 'already followed up ' + AP_FOLLOWUP_DAYS.length + ' times';
  if (lastFu && (last.t || 0) > (lastFu.t || 0) + 60e3) {
    if (last.dir === 'in') return 'they replied after the follow-up';
  }
  var quiet = now - last.t, need = AP_FOLLOWUP_DAYS[fu.length] * 864e5;
  if (quiet < need) return 'not quiet long enough';
  return '';
}
// Answers from the team to "shall I chase …?": "chase AB12CDE" / "follow up AB12CDE" → go; "done / paid / leave / no AB12CDE" → stop
function apFollowAnswers(leads, now) {
  var out = {};
  (leads || []).forEach(function (l) {
    if (!l || !apIsStaff(l.phone)) return;
    (l.messages || []).forEach(function (m) {
      if (!m || m.dir !== 'in' || (m.t || 0) < now - 3 * 864e5) return;
      var t = String(m.text || '').replace(/\s+/g, ' ').trim(), g = t.match(/^(chase|follow ?up|send( it)?|yes)\s+([a-z0-9 ]{4,9})$/i), s2 = t.match(/^(done|paid|leave( it)?|no|stop|don'?t)\s+([a-z0-9 ]{4,9})$/i);
      var hit = g || s2; if (!hit) return;
      var reg = hit[3].toUpperCase().replace(/\s+/g, '');
      if (!out[reg] || m.t > out[reg].t) out[reg] = { go: !!g, t: m.t };
    });
  });
  return out;
}
function apFollowAsk(list, now) {
  var lines = list.map(function (l) { var reg = String(l.reg || '').toUpperCase().replace(/\s+/g, '');
    return '• ' + (l.name || 'Customer') + ' · ' + (reg || 'no reg') + ' · ' + apOneLine(l.what || '', 50); });
  var text = '⏰ Sarah: these customers were given a price and went quiet — someone on the team has been talking to them, so I won\'t chase on my own:\n' +
    lines.join('\n') + '\nReply "chase <reg>" and I\'ll send a friendly follow-up, or "done <reg>" if it\'s sorted / paid. No answer = I leave it.';
  var msgs = [], seen = {};
  (AP_STAFF_BY_ROLE.adviser || []).concat(AP_STAFF_BY_ROLE.director || []).filter(function (p) { if (!p || !p.wa || seen[p.wa]) return false; seen[p.wa] = 1; return true; }).forEach(function (p, i) {
    msgs.push(apMsg({ kind: 'staff_ping', phone: p.wa, route: ['whatsapp'], idSuffix: '-fuask' + i + now, text: text })); });
  var ids = {}; list.forEach(function (l) { ids[l.id] = 1; });
  apCasRow('__leads__', function (data) { data.leads = (data.leads || []).map(function (x) { if (x && ids[x.id]) { x = JSON.parse(JSON.stringify(x)); x.agent = Object.assign(x.agent || {}, { fuAsk: { t: now } }); } return x; }); return data; });
  if (msgs.length) apQueue(msgs);
}
// 28 Dec 2026 (Logan: "make sure Sarah goes through all the WhatsApp messages and sees if we can try and send it to our
// bodywork landing page" → "yes"; "also need to track who's opened it"): ONE text per old chat that asked about bodywork
// and never booked → the bodywork price page with a tracked link (?k=<token>). The website reports an open (row
// __lo_<tok>_…__), apStepLinkOpens notes it on the chat; opens.html lists who was sent it, who opened, who booked.
// Mon–Sat 10:00–18:00, 20 a run, 120 a day. Never: STOP'd, quiet/junk/deleted, staff, suppliers, booked/done on that
// number, chats active in the last 3 days, or anyone already sent it. Off: AP_BW.on = false (or Script Property AP_BW = off).
// 31 Dec 2026 (Logan): win-back goes as an APPROVED TEMPLATE (kith_bodywork_winback). Paused until Meta approves it —
// free text to people outside the 24-hour window just fails and counts against the number. Logan says "approved" → on: true.
var AP_BW = { on: false, tpl: 'kith_bodywork_winback', perRun: 20, perDay: 120, quietDays: 3, row: '__bwcamp__',
  url: 'https://www.kithcars.com/price-bodywork',
  re: /body ?work|\bpanels?\b|bumper|\bwing\b|respray|\bpaint|\bdents?\b|\bdented\b|scratch|scuff|bonnet|tailgate|smart repair|accident damage/i };
function apBwWhyNot(l, now, stageOf) {
  if (!l || l.deleted || l.state === 'junk' || l.quiet || l.noAuto || apIsSupplier(l)) return 'skip';
  if (!/^447\d{9}$/.test(apIntl(l.phone)) || apIsStaff(l.phone)) return 'no mobile / staff';
  var a = l.agent || {};
  if (a.bwSentAt) return 'already sent';
  if (a.optedOut || (l.triage && l.triage.optedOut) || apIsStopReply(l)) return 'opted out';
  if (l.jobId && AP_FOLLOWUP_PAST.indexOf(stageOf(l.jobId)) >= 0) return 'booked or done';
  if (stageOf('num:' + apIntl(l.phone))) return 'booked or done on this number';
  var msgs = (l.messages || []).filter(function (m) { return m && m.text; });
  var last = msgs[msgs.length - 1]; if (!last || !last.t) return 'no messages';
  if (now - last.t < AP_BW.quietDays * 864e5) return 'chat still active';
  var asked = String(l.service || '') + ' ' + msgs.filter(function (m) { return m.dir === 'in'; }).map(function (m) { return m.text; }).join(' ');
  if (!AP_BW.re.test(asked) || /\bpaintless\b|\bpdr\b/i.test(asked) && !/respray|scratch|bumper/i.test(asked)) return 'not bodywork';
  return '';
}
function apStepBodyWinback(out, now) {
  if (!AP_BW.on || /^off$/i.test(String(apProp('AP_BW', '') || '')) || !apCanReachNow({})) return;   // 29 Dec: WhatsApp only
  var d = new Date(now), h = parseInt(apLondon(d, 'H'), 10), wd = parseInt(apLondon(d, 'u'), 10);
  if (wd === 7 || h < 10 || h >= 18) return;
  var cache = apSafe(function () { return CacheService.getScriptCache(); }, null);
  if (cache && cache.get('ap-bw')) return; if (cache) cache.put('ap-bw', '1', 600);
  var day = apLondon(d, 'yyyy-MM-dd'), camp = apGetRow(AP_BW.row).data || {}, today = ((camp.days || {})[day]) || 0;
  var room = Math.min(AP_BW.perRun, AP_BW.perDay - today); if (room <= 0) return;
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  var stages = {}, ids = leads.filter(function (l) { return l && l.jobId; }).map(function (l) { return l.jobId; });
  for (var i = 0; i < ids.length; i += 80) {
    var r = apSb('jobs?select=id,data-%3E%3Estage&id=in.(' + ids.slice(i, i + 80).map(encodeURIComponent).join(',') + ')');
    if (r.code < 300 && Array.isArray(r.data)) r.data.forEach(function (x) { stages[x.id] = x.stage || ''; });
  }
  var stageOf = function (id) { return stages[id] || ''; }, seen = {};
  var pre = leads.filter(function (l) { if (apBwWhyNot(l, now, stageOf)) return false; var n = apIntl(l.phone); if (seen[n] || (camp.sent || {})[n]) return false; seen[n] = 1; return true; }).slice(0, room);
  pre.forEach(function (l) {
    var last = apIntl(l.phone).slice(-10);
    var r = apSb('jobs?select=id,stage:data->>stage,merged:data->>mergedInto&or=(data->>phone.ilike.*' + last + '*,data->>waNumber.ilike.*' + last + '*)&limit=20');
    if (r.code < 300 && Array.isArray(r.data) && r.data.some(function (x) { return !x.merged && AP_FOLLOWUP_PAST.indexOf(x.stage) >= 0; })) stages['num:' + apIntl(l.phone)] = 'past';
  });
  var msgs = [], byLead = {};
  pre.filter(function (l) { return !apBwWhyNot(l, now, stageOf); }).forEach(function (l) {
    var tok = Utilities.getUuid().replace(/-/g, '').slice(0, 10), fn = apFirst(l.name);
    var text = 'Hi' + (fn ? ' ' + fn : '') + ', it\'s Sarah from KITH Cars. You asked us about bodywork a while back — you can now see your price range for your car online and book your slot through the same link: ' +
      AP_BW.url + '?k=' + tok + ' . Any questions, just reply here. Reply STOP to opt out.';
    var m = apMsg({ kind: 'campaign', leadId: l.id, jobId: l.jobId || '', phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-bw' + String(l.id).replace(/\W/g, '').slice(-12), text: text });
    msgs.push(m); byLead[l.id] = { m: m, tok: tok };
  });
  if (!msgs.length) return;
  var done = {};
  apCasRow('__leads__', function (data) {
    data = data || {};
    data.leads = (data.leads || []).map(function (l) {
      var x = l && byLead[l.id];
      if (!x || apBwWhyNot(l, now, stageOf)) return l;
      l = JSON.parse(JSON.stringify(l)); l.agent = l.agent || {};
      l.agent.bwSentAt = now; l.agent.bwTok = x.tok;
      l.messages = (l.messages || []).concat([apThreadMsg(x.m)]).slice(-100);
      done[l.id] = 1; return l;
    });
    return data;
  });
  var send = msgs.filter(function (m) { return done[m.leadId]; });
  if (!send.length) return;
  apCasRow(AP_BW.row, function (c) {
    c = c || {}; c.days = c.days || {}; c.sent = c.sent || {}; c.toks = c.toks || {};
    c.days[day] = (c.days[day] || 0) + send.length;
    send.forEach(function (m) { c.sent[m.to] = now; c.toks[byLead[m.leadId].tok] = { leadId: m.leadId, to: m.to, at: now }; });
    return c;
  });
  apQueue(send);
  out.bodyWinback = send.length;
}
// 31 Dec 2026 (Logan: "Sarah must go through each WhatsApp… if they haven't converted, send 'hey, is this job still
// there?'… and if they haven't gone through the link, they have to go through the link"). ONE check-in per chat: a real
// work enquiry (triage), not booked / no finished form, our message was the last word, 2 days of silence, enquiry no older
// than 21 days. Carries the right price-page link (the one Sarah sent, else the page for the job). Inside WhatsApp's 24 h
// window it goes as text; outside, as the approved template kith_job_check (AP_TEMPLATES.still_there). Mon–Sat 10–18.
// Their reply ("no, sorted it" / "yes") goes back to Sarah like any message. Script Property AP_STILL_THERE = off stops it.
function apStillThereWhyNot(l, leads, now) {
  var a = (l && l.agent) || {}, tr = (l && l.triage) || {};
  if (!l || l.channel !== 'whatsapp') return 'not WhatsApp';
  if (a.stillThereAt) return 'already asked';
  if (tr.is_work_enquiry === false || l.junk) return 'not a work enquiry';
  if (a.optedOut || a.declinedAt || a.handedOverAt || l.returningJobId) return 'not Sarah\'s to chase';
  if (apFormDone(l, leads, now)) return 'finished the form';
  if (l.state === 'job' || l.state === 'booked' || l.state === 'won' || l.state === 'lost') return 'already a job / closed';
  var ms = (l.messages || []).filter(Boolean); if (!ms.length) return 'no messages';
  var ins = ms.filter(function (m) { return m.dir === 'in'; });
  if (!ins.length) return 'they never wrote';
  if (now - (ins[0].t || 0) > 21 * 864e5) return 'older than 21 days';
  var last = ms[ms.length - 1];
  if (last.dir === 'in') return 'they spoke last — Sarah answers that';
  if (now - (last.t || 0) < 2 * 864e5) return 'not quiet for 2 days yet';
  if (!apUkMobile(l.phone)) return 'no mobile';
  return '';
}
function apStepStillThere(out, now) {
  if (!apOn('AP_STILL_THERE')) return;
  var d = new Date(now), h = parseInt(apLondon(d, 'H'), 10), wd = parseInt(apLondon(d, 'u'), 10);
  if (wd === 7 || h < 10 || h >= 18) return;
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  var due = leads.filter(function (l) { return !apStillThereWhyNot(l, leads, now); }).slice(0, 15);
  if (!due.length) return;
  var byLead = {}, msgs = [];
  due.forEach(function (l) {
    var a = l.agent || {}, fn = apFirst(apGreetName(l));
    var said = (l.messages || []).filter(function (m) { return m && m.dir === 'in'; }).map(function (m) { return m.text || ''; }).join(' ');
    var page = a.linkPage || apFunnelPage(said) || 'price-repairs', url = apFunnelUrl(page, l);
    var what = String((l.triage && (l.triage.summary || l.triage.job)) || '').replace(/\s+/g, ' ').slice(0, 60);
    var text = 'Hi' + (fn ? ' ' + fn : '') + ', it\'s Sarah from KITH Cars. Is ' + (what ? 'the ' + what.toLowerCase().replace(/[.!]+$/, '') : 'your job') +
      ' still something you need? You can see your price range and book your slot in a couple of minutes here: ' + url + ' — or just reply and I\'ll help.';
    var m = apMsg({ kind: 'still_there', leadId: l.id, jobId: l.jobId || '', phone: l.phone, route: ['whatsapp'], idSuffix: '-st' + String(l.id).replace(/\W/g, '').slice(-12), text: text });
    msgs.push(m); byLead[l.id] = { m: m, page: page };
  });
  var done = {};
  apCasRow('__leads__', function (data) {
    data = data || {};
    data.leads = (data.leads || []).map(function (l) {
      var x = l && byLead[l.id]; if (!x || apStillThereWhyNot(l, data.leads, now)) return l;
      l = JSON.parse(JSON.stringify(l)); l.agent = l.agent || {};
      l.agent.stillThereAt = new Date(now).toISOString();
      if (!l.agent.linkSentAt) { l.agent.linkSentAt = l.agent.stillThereAt; l.agent.linkPage = x.page; }
      l.messages = (l.messages || []).concat([apThreadMsg(x.m)]).slice(-100);
      done[l.id] = 1; return l;
    });
    return data;
  });
  var send = msgs.filter(function (m) { return done[m.leadId]; });
  if (send.length) apQueue(send);
  out.stillThere = send.length;
}

// 30 Dec 2026 (Logan: "can Sarah guide customers to go through the links?"): ONE friendly nudge per link, from Sarah,
// to someone she sent a price-page link who hasn't finished it. 2 h after the link, no reply since, still inside
// WhatsApp's 24-hour window (they messaged us in the last 23 h), Mon–Sat 9am–7pm. What she says depends on how far they
// got on the page (the website's __lf_<ref>_<step>__ rows): not opened → "did it come through?"; started → "pick up where
// you left off, or ask me". Script Property AP_LINK_NUDGE = off stops it.
var AP_LINK_NUDGE_AFTER_MS = 2 * 3600e3;
function apLinkNudgeWhyNot(l, leads, now) {
  var a = (l && l.agent) || {};
  if (!a.linkSentAt || a.linkNudgeAt) return 'no link / already nudged';
  var sent = Date.parse(a.linkSentAt) || 0;
  if (!sent || now - sent < AP_LINK_NUDGE_AFTER_MS) return 'too soon';
  if (!apAgentOwns(l) || a.optedOut || a.declinedAt || a.handedOverAt || l.returningJobId) return 'not Sarah\'s to chase';
  if (apFormDone(l, leads, now)) return 'finished the form';
  var ins = (l.messages || []).filter(function (m) { return m && m.dir === 'in'; }), last = ins.length ? (ins[ins.length - 1].t || 0) : 0;
  if (last > sent) return 'replied since — Sarah is talking to them';
  if (!last || now - last > 23 * 3600e3) return 'outside the 24-hour WhatsApp window';
  if (!apUkMobile(l.phone)) return 'no mobile';
  return '';
}
function apStepLinkNudge(out, now) {
  if (!apOn('AP_LINK_NUDGE')) return;
  var d = new Date(now), h = parseInt(apLondon(d, 'H'), 10), wd = parseInt(apLondon(d, 'u'), 10);
  if (wd === 7 || h < 9 || h >= 19) return;
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  var due = leads.filter(function (l) { return l && !apLinkNudgeWhyNot(l, leads, now); }).slice(0, 10);
  if (!due.length) return;
  var msgs = [], byLead = {};
  due.forEach(function (l) {
    var a = l.agent || {}, refs = [l.jobId, l.id].filter(Boolean).map(function (r) { return String(r).replace(/[^A-Za-z0-9-]/g, ''); });
    var r = apSb('jobs?select=id&or=(' + refs.map(function (x) { return 'id.like.__lf_' + x + '_*'; }).join(',') + ')&limit=40');
    var steps = (r && r.code < 300 && Array.isArray(r.data)) ? r.data.map(function (x) { return x.id; }) : [];
    var fn = apFirst(apGreetName(l)), url = apFunnelUrl(a.linkPage || 'price-repairs', l);
    var text = steps.length
      ? 'Hi' + (fn ? ' ' + fn : '') + ', it\'s Sarah from KITH Cars. I can see you made a start on your price range — you can pick up where you left off here: ' + url + ' . You can book your slot through the same link, and if you get stuck there\'s a help button on the page that brings you back here.'
      : 'Hi' + (fn ? ' ' + fn : '') + ', it\'s Sarah from KITH Cars. Just checking the link came through OK — it takes a couple of minutes, shows your price range straight away, and you can book your slot through it: ' + url + ' . If you get stuck, tap the help button on the page or just reply here.';
    var m = apMsg({ kind: 'follow_up', leadId: l.id, jobId: l.jobId || '', phone: l.phone, route: ['whatsapp'], idSuffix: '-ln' + String(l.id).replace(/\W/g, '').slice(-12), text: text });
    msgs.push(m); byLead[l.id] = { m: m, started: steps.length > 0 };
  });
  var done = {};
  apCasRow('__leads__', function (data) {
    data = data || {};
    data.leads = (data.leads || []).map(function (l) {
      var x = l && byLead[l.id]; if (!x || apLinkNudgeWhyNot(l, data.leads, now)) return l;
      l = JSON.parse(JSON.stringify(l)); l.agent = l.agent || {};
      l.agent.linkNudgeAt = new Date(now).toISOString(); l.agent.linkNudge = x.started ? 'started' : 'not opened';
      l.messages = (l.messages || []).concat([apThreadMsg(x.m)]).slice(-100);
      done[l.id] = 1; return l;
    });
    return data;
  });
  var send = msgs.filter(function (m) { return done[m.leadId]; });
  if (send.length) apQueue(send);
  out.linkNudges = send.length;
}
// 28 Dec 2026: the website writes __lo_<tok>_<ms>__ when someone opens a tracked link (?k=…). Note it on the chat.
function apStepLinkOpens(out, now) {
  var r = apSb('jobs?select=id,data&id=like.__lo_*&data->>done=is.null&limit=50');
  var rows = (r && r.data) || []; if (!rows.length) return;
  var camp = apGetRow(AP_BW.row).data || {}, toks = camp.toks || {}, hits = {};
  rows.forEach(function (x) {
    var e = x.data || {}, tok = String(e.tok || '').replace(/[^a-z0-9]/gi, '');
    var mark = function (s) { apCasRow(x.id, function (dd) { dd = dd || {}; dd.done = s; dd.doneAt = apTs(); return dd; }); };
    var who = toks[tok]; if (!who) return mark('unknown link');
    (hits[who.leadId] = hits[who.leadId] || []).push({ at: e.at || now, page: String(e.page || '').slice(0, 60) });
    mark('ok');
  });
  if (!Object.keys(hits).length) return;
  apCasRow('__leads__', function (data) {
    var hit = false; data = data || {};
    data.leads = (data.leads || []).map(function (l) {
      var h = l && hits[l.id]; if (!h) return l;
      l = JSON.parse(JSON.stringify(l)); l.agent = l.agent || {};
      var o = l.agent.linkOpens || { n: 0 }; o.n = (o.n || 0) + h.length; o.first = o.first || h[0].at; o.last = h[h.length - 1].at; o.page = h[h.length - 1].page || o.page;
      l.agent.linkOpens = o; hit = true; return l;
    });
    return hit ? data : null;
  });
  out.linkOpens = rows.length;
}
function apStepFollowUp(out, now) {
  var d = new Date(now), h = parseInt(apLondon(d, 'H'), 10), wd = parseInt(apLondon(d, 'u'), 10);
  if (wd === 7 || h < 9 || h >= 18) return;                     // Mon–Sat 9am–6pm
  var cache = apSafe(function () { return CacheService.getScriptCache(); }, null);
  if (cache && cache.get('ap-followup')) return;                // every 30 min is plenty
  if (cache) cache.put('ap-followup', '1', 1800);
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  var stages = {}, ids = leads.filter(function (l) { return l && l.jobId; }).map(function (l) { return l.jobId; });
  for (var i = 0; i < ids.length; i += 80) {
    var r = apSb('jobs?select=id,data-%3E%3Estage&id=in.(' + ids.slice(i, i + 80).map(encodeURIComponent).join(',') + ')');
    if (r.code < 300 && Array.isArray(r.data)) r.data.forEach(function (x) { stages[x.id] = x.stage || ''; });
  }
  var stageOf = function (id) { return stages[id] || ''; };
  // 4 Dec 2026 (live, Logan: "she's got to ask us if it's done before sending"): Elise's check was done and paid
  // yesterday on a job her chat wasn't linked to, and she still got "just checking in about the price".
  // (1) every job on the customer's number counts — booked, in the workshop, done or paid in the last 30 days → no chase;
  // (2) a chat a PERSON has been handling isn't chased by Sarah on her own — she asks the advisers first:
  //     "chase <reg>" sends it, "done <reg>" (or nothing) and she leaves it.
  var pre = leads.filter(function (l) { return !apFollowWhyNot(l, now, stageOf); }).slice(0, 25);
  pre.forEach(function (l) {
    var last = apIntl(l.phone).slice(-10);
    var r = apSb('jobs?select=id,stage:data->>stage,up:data->>updatedAt,merged:data->>mergedInto&or=(data->>phone.ilike.*' + last + '*,data->>waNumber.ilike.*' + last + '*)&limit=20');
    if (r.code < 300 && Array.isArray(r.data) && r.data.some(function (x) { return !x.merged && AP_FOLLOWUP_PAST.indexOf(x.stage) >= 0 && (AP_DONE_STAGES.indexOf(x.stage) < 0 || (Date.parse(x.up || '') || now) > now - 30 * 864e5); }))
      stages['num:' + apIntl(l.phone)] = 'past';
  });
  var answers = apFollowAnswers(leads, now);
  var asks = [];
  var due = leads.filter(function (l) {
    if (apFollowWhyNot(l, now, stageOf)) return false;
    var a = l.agent || {}, reg = String(l.reg || '').toUpperCase().replace(/\s+/g, '');
    var human = apThread(l).some(function (m) { return m.dir === 'out' && (m.fromPhone || apStaffSent(m)) && (m.t || 0) > now - 21 * 864e5; });
    if (!human) return true;
    var ans = reg && answers[reg];
    if (ans && ans.t > ((a.fuAsk || {}).t || 0)) return ans.go;          // they answered our question
    if (!a.fuAsk || now - a.fuAsk.t > 3 * 864e5) asks.push(l);           // ask (again after 3 days without an answer)
    return false;
  }).slice(0, AP_FOLLOWUP_MAX);
  if (asks.length) apFollowAsk(asks.slice(0, 5), now);
  if (!due.length) return;
  var msgs = [], byLead = {};
  due.forEach(function (l) {
    var n = ((l.agent || {}).followUps || []).length, fn = apFirst(l.name);
    var veh = [l.make, l.model].filter(Boolean).join(' ') || (l.reg ? String(l.reg).toUpperCase() : 'your car');
    var acct = /trade|b2b|fleet|insur|warrant|account|supplier/i.test(String((l.agent || {}).custType || l.custType || ''));
    var text = n === 0
      ? 'Hi ' + fn + ', just checking in about the price we sent for ' + veh + '. Any questions, or would you like me to get you booked in? We\'ve got space this week. — Sarah, KITH Cars'
      : n === 1
      ? 'Hi ' + fn + ', a quick nudge about ' + veh + ' — if you\'d like to go ahead just reply here and I\'ll get you booked in. If it\'s not for now, no problem at all. — Sarah, KITH Cars'
      // 1 Dec 2026 (Logan): day-14 win-back — the standing retail book-in offer, then Sarah stops
      : acct
      ? 'Hi ' + fn + ', last message from me about ' + veh + ' — if you still need it done, just reply here and I\'ll get it booked in. — Sarah, KITH Cars'
      : 'Hi ' + fn + ', last message from me about ' + veh + ' — if you book in with us this week we\'ll take £50 off the final bill (£20 off if it\'s a service). Just reply here and I\'ll find you a slot. — Sarah, KITH Cars';
    var m = apMsg({ kind: 'follow_up', leadId: l.id, jobId: l.jobId || '', phone: l.phone, route: ['whatsapp'], idSuffix: '-fu' + n + String(l.id).replace(/\W/g, ''), text: text });
    m.veh = veh;
    msgs.push(m); byLead[l.id] = { m: m, n: n };
  });
  var done = {};
  apCasRow('__leads__', function (data) {
    data = data || {};
    data.leads = (data.leads || []).map(function (l) {
      var x = l && byLead[l.id];
      if (!x || apFollowWhyNot(l, now, stageOf)) return l;        // changed meanwhile
      l = JSON.parse(JSON.stringify(l)); l.agent = l.agent || {};
      l.agent.followUps = (l.agent.followUps || []).concat([{ t: now, n: x.n + 1, msgId: x.m.id }]);
      l.messages = (l.messages || []).concat([apThreadMsg(x.m)]).slice(-100);
      done[l.id] = 1;
      return l;
    });
    return data;
  });
  var send = msgs.filter(function (m) { return done[m.leadId]; });
  send.forEach(function (m) {
    if (m.jobId) apSafe(function () { apCasJob(m.jobId, function (j) { j.log = (j.log || []).concat([{ t: apTs(), s: '⏰ Sarah followed up (no reply for ' + ['2', '5 more', '7 more — win-back offer'][byLead[m.leadId].n] + ' days)' }]); return j; }); });
  });
  if (send.length) apQueue(send);
  out.followUps = send.length;
}

function apStepOnWay(out, now) {
  var today = apLondon(new Date(now), 'yyyy-MM-dd');
  if (parseInt(apLondon(new Date(now), 'H'), 10) < 7) return;       // nobody gets a message before 7am
  var res = apSb('jobs?select=id,data,updated_at&data-%3E%3Estage=in.(' + AP_NOT_ARRIVED.join(',') + ')&data-%3E%3EbookedFor=eq.' + today + '&limit=200');
  if (res.code >= 300 || !Array.isArray(res.data)) { out.notes.push('could not read today’s bookings: ' + res.code); return; }
  var jobs = res.data.map(function (r) { var j = r.data || {}; j.id = j.id || r.id; return j; })
    .filter(function (j) { return j && !j.mergedInto && j.bookedFor === today; });
  var msgs = [], leadMsgs = {}, allLeads = null;
  jobs.forEach(function (j) {
    if (j.isInternal || j.jobType === 'recovery') return;
    var num = apJobNumber(j); if (!/^447\d{9}$/.test(num)) return;
    var hm = apOnWayTime(j, today), at = apLondonMs(today, hm);
    var due = (j.lateAsked !== today && now >= at + AP_LATE_AFTER_MS && now <= at + 4 * 3600e3) || (j.onWayAsked !== today && now >= at - AP_ONWAY_BEFORE_MS && now < at + AP_LATE_AFTER_MS);
    if (due) { allLeads = allLeads || apSafe(function () { return (apGetRow('__leads__').data || {}).leads || []; }, []);
      if (apHeldForCancel(msgs, j, num, allLeads, today, 'on-the-way / not-arrived message')) { out.onWayHeld = (out.onWayHeld || 0) + 1; return; } }
    // Still not checked in 30 min after the booked time → one nudge + tell the workshop manager
    if (j.lateAsked !== today && now >= at + AP_LATE_AFTER_MS && now <= at + 4 * 3600e3) {
      allLeads = allLeads || apSafe(function () { return (apGetRow('__leads__').data || {}).leads || []; }, []);
      var arr = apArrivalInChat(allLeads, num, Math.min(apLondonMs(today, '00:00'), at - 3 * 3600e3));
      if (arr) {
        var told = apCasJob(j.id, function (x) { if (x.lateAsked === today) return null; x.lateAsked = today;
          x.log = (x.log || []).concat([{ t: apTs(), s: (arr.here ? '📍 Customer said on WhatsApp they\'re here' : '🚗 Customer said on WhatsApp they\'re on the way') + ': "' + apOneLine(arr.text, 60) + '" — no "are you still coming?" sent' }]); return x; });
        if (told && arr.here) (AP_STAFF_BY_ROLE.workshop || []).filter(function (s) { return s.wa; }).forEach(function (s, i) {
          msgs.push(apMsg({ kind: 'staff_ping', jobId: j.id, phone: s.wa, route: ['whatsapp'], idSuffix: '-here' + i + j.id,
            text: '📍 ' + (j.name || '?') + ' · ' + (j.reg || '') + ' says they\'re here ("' + apOneLine(arr.text, 40) + '") but the job isn\'t checked in. Please check the car in on the CRM.' })); });
        out.lateHeld = (out.lateHeld || 0) + 1;
        return;
      }
      var lm = apMsg({ kind: 'late', jobId: j.id, leadId: j.leadId || '', phone: num, route: ['whatsapp', 'sms'], idSuffix: '-owl' + j.id,
        text: 'Hi ' + apFirst(j.name) + ', we were expecting you at ' + apNiceTime(hm) + ' — are you still coming in today? If today doesn\'t suit, just say and I\'ll find you another day. — Sarah' });
      lm.bookedTime = hm; lm.bookedFor = today;
      var lmarked = apCasJob(j.id, function (x) {
        if (x.lateAsked === today || AP_NOT_ARRIVED.indexOf(x.stage) < 0 || x.bookedFor !== today) return null;   // they've arrived / moved
        x.lateAsked = today;
        x.log = (x.log || []).concat([{ t: apTs(), s: '⏰ Not checked in 30 min after ' + apNiceTime(hm) + ' — Sarah asked if they\'re still coming; workshop manager told' }]);
        return x;
      });
      if (!lmarked) return;
      msgs.push(lm); leadMsgs[num] = lm;
      (AP_STAFF_BY_ROLE.workshop || []).filter(function (s) { return s.wa; }).forEach(function (s, i) {
        msgs.push(apMsg({ kind: 'staff_ping', jobId: j.id, phone: s.wa, route: ['whatsapp'], idSuffix: '-late' + i + j.id,
          text: '⏰ Not arrived: ' + (j.name || '?') + ' · ' + (j.reg || '') + ' · booked ' + apNiceTime(hm) + '\n' + apOneLine(j.work || '', 80) + '\nSarah has asked if they\'re still coming.' }));
      });
      out.late = (out.late || 0) + 1;
      return;
    }
    if (j.onWayAsked === today) return;
    if (now < at - AP_ONWAY_BEFORE_MS || now >= at + AP_LATE_AFTER_MS) return;   // not yet / late (handled above)
    var veh = [j.make, j.model].filter(Boolean).join(' ');
    var text = 'Morning ' + apFirst(j.name) + ' — just checking you\'re still on your way? We have you booked in today at ' + apNiceTime(hm) +
      (veh || j.reg ? ' for your ' + (veh || 'car') + (j.reg ? ' (' + j.reg + ')' : '') : '') + '. — Sarah, KITH Cars';
    var m = apMsg({ kind: 'on_way', jobId: j.id, leadId: j.leadId || '', phone: num, route: ['whatsapp', 'sms'], idSuffix: '-ow' + j.id, text: text });
    m.bookedTime = hm; m.bookedFor = today;
    var marked = apCasJob(j.id, function (x) {
      if (x.onWayAsked === today || AP_NOT_ARRIVED.indexOf(x.stage) < 0 || x.bookedFor !== today) return null;
      x.onWayAsked = today; x.onWayAskedAt = new Date(now).toISOString();
      x.log = (x.log || []).concat([{ t: apTs(), s: '📲 Sarah asked the customer if they\'re on their way (booked ' + apNiceTime(hm) + ' today)' }]);
      return x;
    });
    if (!marked) return;
    msgs.push(m); leadMsgs[num] = m;
    out.onWay = (out.onWay || 0) + 1;
  });
  // Put the question in the customer's WhatsApp chat so Sarah sees it when they reply
  if (Object.keys(leadMsgs).length) apSafe(function () {
    apCasRow('__leads__', function (data) {
      data = data || {}; var seen = {};
      data.leads = (data.leads || []).map(function (l) {
        var m = l && leadMsgs[apIntl(l.phone)];
        if (!m || seen[m.to] || l.deleted) return l;
        seen[m.to] = 1; l = JSON.parse(JSON.stringify(l));
        l.messages = (l.messages || []).concat([apThreadMsg(m)]).slice(-100);
        l.agent = l.agent || {}; l.agent.onWayFor = m.jobId; l.agent.onWayAt = m.at;
        return l;
      });
      return data;
    });
  });
  // The workshop manager gets today's list once, from 7:30
  if (parseInt(apLondon(new Date(now), 'H'), 10) * 60 + parseInt(apLondon(new Date(now), 'm'), 10) >= 450 && jobs.length) {
    var sent = false;
    apCasRow('__msgcfg__', function (data) {
      data = data || {}; if (data.workshopDayList === today) return null;
      data.workshopDayList = today; sent = true; return data;
    });
    if (sent) {
      var lines = jobs.slice().sort(function (a, b) { return apOnWayTime(a, today) < apOnWayTime(b, today) ? -1 : 1; }).map(function (j) {
        return '• ' + apNiceTime(apOnWayTime(j, today)) + (j.bookedTime ? '' : ' (no time)') + ' — ' + (j.name || '?') + ' · ' + (j.reg || '') + ' · ' + apOneLine(j.work || '', 50);
      });
      (AP_STAFF_BY_ROLE.workshop || []).filter(function (s) { return s.wa; }).forEach(function (s, i) {
        msgs.push(apMsg({ kind: 'staff_ping', phone: s.wa, route: ['whatsapp'], idSuffix: '-day' + i,
          text: '📅 Booked in today (' + jobs.length + '):\n' + lines.join('\n') + '\n\nSarah asks each customer if they\'re on their way 30 min before their time. Replies come into the WhatsApp chats.' }));
      });
    }
  }
  if (msgs.length) apQueue(msgs);
}

/* ================================================================= 0 AGENT */
// Wait this long after a customer's last message before answering, so three
// quick messages in a row get one reply, not three.
var AP_AGENT_WAIT_MS = 30e3;
var AP_AGENT_MAX_REPLIES = 12;     // then a person takes over
var AP_AGENT_STAFF_WAIT_MS = 10 * 60e3;   // staff have the chat: AI answers if the customer waits this long
var AP_AGENT_REPING_MS = 30 * 60e3;       // don't ping staff about the same chat more often than this
var AP_AGENT_MAX_ERRORS = 3;       // then the normal triage reply takes over

// Does this look like a person's name? (WhatsApp profile names are often
// "Boomboom 😎", ".", "~Sudha" or "ALHAMDULILAH THANKS TO ALLAH")
function apRealName(n) {
  var t = String(n == null ? '' : n).trim();
  return /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’\-]{1,19}( [A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’\-]{0,19}){0,2}$/.test(t);
}
// The name the AI may greet them by ('' = just "Hi")
function apGreetName(l) {
  if (!l || !l.name) return '';
  return l.nameFrom === 'customer' || apRealName(l.name) ? String(l.name).trim() : '';
}

// Is this a chat the AI adviser looks after?
// WhatsApp placeholders that are not something to answer (deleted, edited, emoji reaction)
var AP_NOISE_RE = /^\s*\[(revoke|edit|reaction|deleted)\]\s*$/i;
// Staff numbers never get the AI (anyone in AP_STAFF_BY_ROLE, plus AP_STAFF_NUMBERS e.g. "447...,447...")
function apIsStaff(phone) {
  var n = apIntl(phone); if (!n) return false;
  var all = String(apProp('AP_STAFF_NUMBERS', '')).split(/[\s,]+/).map(apIntl);
  Object.keys(AP_STAFF_BY_ROLE).forEach(function (r) { AP_STAFF_BY_ROLE[r].forEach(function (p) { if (p.wa) all.push(p.wa); }); });
  if (typeof mgrStaffNumbers === 'function') all = all.concat(apSafe(mgrStaffNumbers, []));   // the manager's roster
  return all.indexOf(n) >= 0;
}
// 13 Dec 2026 (Logan, Command Centre "Enquiry into the unified inbox — Mechanical · Acquire": "Inbox + triage bot route it
// to Sarah"): a retail MECHANICAL work enquiry from ANY channel — website form, email, Facebook, Instagram, Google, TikTok —
// goes to Sarah, not only WhatsApp/SMS. Triage marks it (triage.toSarahAt) instead of its own one-off range / "we've got it"
// message; Sarah then has the whole conversation. She writes to their MOBILE (WhatsApp, or text while WhatsApp is paused);
// email only if they gave no mobile, or WhatsApp is paused with no Twilio. Script Property AP_SARAH_ALL = off → old way.
var AP_SARAH_CH_RE = /^(website|webform|web|email|facebook|instagram|messenger|gbp|google|tiktok)$/i;
function apUkMobile(p) { return /^447\d{9}$/.test(apIntl(p)); }
function apSarahRouted(l) { return !!(l && l.triage && l.triage.toSarahAt); }
function apToSarahWhyNot(l, t) {
  if (!apOn('AP_AGENT') || !apOn('AP_SARAH_ALL')) return 'switched off';
  if (!l || !AP_SARAH_CH_RE.test(String(l.channel || ''))) return 'channel';
  if (!t || t.is_ambiguous || !t.is_work_enquiry || !t.is_mechanical || t.is_bodywork) return 'not a mechanical work enquiry';
  if (l.deleted || l.junk || l.noAuto || l.quiet || apIsSupplier(l) || apIsStaff(l.phone)) return 'not a customer chat';
  var ct = [l.custType, (l.agent || {}).custType, t.customer_type].join(' ');
  if (/b2b|trade|fleet|insurance|warranty|aa\b/i.test(ct)) return 'trade / insurance — a person';
  if (AP_BODY_RE.test(String(l.what || '')) && /accident|crash|claim/i.test(String(l.what || ''))) return 'accident — a person';
  if (!apUkMobile(l.phone) && !apIsEmail(l.email)) return 'no mobile or email';
  return '';
}
// Where Sarah's reply goes for this chat
function apSarahRoute(l) {
  if (l.channel === 'sms') return ['sms'];
  if (!apSarahRouted(l) || l.channel === 'whatsapp') return ['whatsapp', 'sms'];
  var paused = typeof waPaused === 'function' ? waPaused() : '';
  if (apUkMobile(l.phone) && !(paused && !apSmsReady() && apIsEmail(l.email))) return ['whatsapp', 'sms'];
  return apIsEmail(l.email) ? ['email'] : ['whatsapp', 'sms'];
}
function apAgentOwns(l) {
  if (!l || !apOn('AP_AGENT') || l.deleted || l.junk || l.noAuto) return false;   // noAuto: staff took it in, or moved from the old inbox
  if (l.channel !== 'whatsapp' && l.channel !== 'sms') {
    if (!apSarahRouted(l) || !apOn('AP_SARAH_ALL') || !(apUkMobile(l.phone) || apIsEmail(l.email))) return false;
  } else if (!apIntl(l.phone)) return false;
  if (apIsStaff(l.phone)) return false;
  var a = l.agent || {};
  if (a.paused) return false;                               // staff pressed "Take over"
  if (l.quiet || apIsSupplier(l)) return false;            // 1 Dec 2026: trade contact / supplier — people only
  if (a.fallback && a.fallback === apTriageHash(l)) return false;   // adviser kept failing on this message
  return true;
}
// …and should it answer right now?
function apAgentWhyNot(l, now) {
  var _lin = (l.messages || []).filter(function (m) { return m && m.dir === 'in'; }).slice(-1)[0];
  if (_lin && /^\s*WIN\s*K[A-Z0-9]{3,6}\s*$/i.test(String(_lin.text || ''))) return 'spin-the-wheel code — handled by apStepSpinWins';
  if (!apAgentOwns(l)) return 'not the agent’s';
  var a = l.agent || {};
  if (a.optedOut || (l.triage && l.triage.optedOut)) return 'opted out';
  var msgs = l.messages || [], last = msgs[msgs.length - 1];
  if (!last || last.dir !== 'in') return 'nothing to answer';
  if (!(last.t >= now - apMaxAgeMs())) return 'too old';
  if (now - last.t < AP_AGENT_WAIT_MS) return 'waiting for them to finish typing';
  if (a.hash === apTriageHash(l)) return 'already answered';
  // 1 Dec 2026 (Logan): someone typed on the WhatsApp app on the KITH phone → a person is
  // having the conversation. Sarah stays out of that chat (no 10-min step-back) until
  // someone presses "Let Sarah reply" in KITH Chats.
  if (apPhoneHuman(l)) return 'a person is chatting from the KITH phone';
  // A website lead arrives already on the pipeline (jobId) — that's not a person having the chat
  var staffOn = !!a.handedOverAt || (!!l.jobId && !apSarahRouted(l)) || apThread(l).some(function (m) { return apStaffSent(m) && !((m.t || 0) < (a.resumedAtMs || 0)); });
  // A person has the chat (handed over, or staff replied). The customer still
  // never goes unanswered: if they've waited AP_AGENT_STAFF_WAIT_MS with no
  // reply from staff, the AI steps back in.
  // They're answering Sarah's "are you on your way?" — she answers straight away
  if (apOnWayReply(l, now)) staffOn = msgs.slice(msgs.indexOf(apLastOnWay(l))).some(apStaffSent);
  if (staffOn && now - last.t < AP_AGENT_STAFF_WAIT_MS) return 'waiting for staff to reply';
  return '';
}

function apLastOnWay(l) {
  var msgs = l.messages || [];
  for (var i = msgs.length - 1; i >= 0; i--) if (msgs[i].dir === 'out' && /-ow\w*$/.test(String(msgs[i].msgId || ''))) return msgs[i];
  return null;
}
function apOnWayReply(l, now) { var m = apLastOnWay(l); return !!m && (m.t || 0) >= now - 8 * 3600e3; }
// A message typed on the KITH phone's WhatsApp app (relay v7 echoes), since Sarah was last switched back on
function apPhoneHuman(l, after) {
  var a = (l && l.agent) || {};
  return apThread(l).some(function (m) { return m && m.dir === 'out' && m.fromPhone && (m.t || 0) >= (a.resumedAtMs || 0) && (m.t || 0) > (after || 0); });
}
// A message a person sent from the inbox or CRM (not the AI, not an automatic ack/range)
function apStaffSent(m) {
  return m && m.dir === 'out' && m.by !== 'ai' && !/-(ack|rf|ai\d+|ow\w*|rem\w*)$/.test(String(m.msgId || '')) && m.status !== 'draft';
}

// 1 Dec 2026: one customer can have several chat records under the same number (KITH Chats
// shows them as one conversation). Sarah reads them the same way — all of that number's
// messages, in order — so a reply typed on the KITH phone that landed on another record still
// counts, and she sees it in the conversation.
var _apThreads = null;
function apThreadsByPhone(leads) {
  var g = {};
  (leads || []).forEach(function (l) {
    var n = l && !l.deleted && apIntl(l.phone); if (!n) return;
    (g[n] = g[n] || []).push.apply(g[n], (l.messages || []).filter(Boolean));
  });
  Object.keys(g).forEach(function (n) {
    var seen = {};
    g[n] = g[n].filter(function (m) { var k = m.msgId || m.waId || (m.dir + (m.t || 0) + m.text); if (seen[k]) return false; seen[k] = 1; return true; })
      .sort(function (x, y) { return (x.t || 0) - (y.t || 0); });
  });
  return g;
}
function apThread(l) { var n = l && apIntl(l.phone); return (_apThreads && n && _apThreads[n]) || (l && l.messages) || []; }

// 4 Dec 2026 (live, Logan by voice: "make Sarah understand this and respond accordingly and book him in"). Logan wrote
// "Bring it tomorrow. 9 o'clock" from the KITH phone; the customer answered "Ok — tomorrow I'm busy at 9, I will bring it at
// 10:30" … and nothing happened: when a person chats from the phone Sarah stays out (1 Dec rule), so no booking, no reply.
// Now, in a chat a PERSON is having: once the customer has answered a day/time the team offered and no one has replied for
// AP_PB_WAIT, the AI reads the chat; if a day and time are agreed (the customer accepting, or giving their own time on the
// day offered) Sarah puts it on the CRM calendar, confirms it to the customer in one line, and tells the team. If that day
// is full, or anything is unclear, she doesn't book — the team is told what the customer said.
var AP_PB_WAIT = 5 * 60e3, AP_PB_TIME_RX = /\b(today|tomorrow|tmrw|tomorow|tommorow|tommorrow|mon|tue|wed|thu|fri|sat|monday|tuesday|wednesday|thursday|friday|saturday|bring (it|the car)|drop (it|the car)|book(ed)? (you|it) in|come in|\d{1,2}\s*(am|pm|o'?\s?clock)|\d{1,2}\s*[:.]\s*\d{2})\b/i;
function apStepPhoneBookings(out, now) {
  if (typeof mgLLM !== 'function' || !apProp('ANTHROPIC_API_KEY')) return;
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  _apThreads = _apThreads || apThreadsByPhone(leads);
  var todo = leads.filter(function (l) {
    if (!l || l.deleted || !apPhoneHuman(l)) return false;
    var th = apThread(l), last = th[th.length - 1];
    if (!last || last.dir !== 'in' || now - (last.t || 0) < AP_PB_WAIT || now - (last.t || 0) > 6 * 3600e3) return false;
    if ((l.agent || {}).pbHash === apTriageHash(l)) return false;
    var ix = -1; for (var i = th.length - 1; i >= 0; i--) if (th[i].dir === 'out' && (th[i].fromPhone || apStaffSent(th[i]))) { ix = i; break; }
    if (ix < 0 || now - (th[ix].t || 0) > 24 * 3600e3) return false;
    // the team offered / talked about a day or time, and the customer has answered since
    return AP_PB_TIME_RX.test(th[ix].text || '') || th.slice(ix + 1).some(function (m) { return m.dir === 'in' && AP_PB_TIME_RX.test(m.text || ''); });
  }).slice(0, 3);
  // 4 Dec 11:14 (live): the confirmation went out every minute — the "done" mark didn't stick. Now the key is the number +
  // the customer's last message, kept in Script Properties, and the job itself remembers the booking it confirmed.
  // 1 Jan 2027: these marks were one Script Property per number (PB_<number>) — they piled up past 50 and Apps Script's
  // settings page went read-only, so Logan couldn't put the new Claude key in. Now they live in ONE property (PB_SEEN, JSON).
  var P = PropertiesService.getScriptProperties(), seenNum = {}, pbSeen = apPbSeen(P);
  todo.forEach(function (l) {
    var num = apIntl(l.phone), lastIn = apThread(l).filter(function (m) { return m.dir === 'in'; }).slice(-1)[0] || {};
    var pv = String(lastIn.t || '') + ':' + String(lastIn.text || '').length;
    if (seenNum[num] || pbSeen[num] === pv) return;
    seenNum[num] = 1; pbSeen[num] = pv; apPbSave(P, pbSeen);
    var hash = apTriageHash(l), th = apThread(l).slice(-12);
    var sys = 'You read a WhatsApp chat between a UK garage (KITH Cars) and a customer, and decide if a booking (a day AND a time to bring the car in) has been agreed. ' +
      'Lines "KITH" are the garage staff; "CUSTOMER" is the customer. Agreed = the customer accepted a day/time KITH offered, OR KITH offered a day and the customer said they will bring it at a ' +
      'different time that same day (e.g. "tomorrow I\'m busy at 9, I will bring it at 10:30" → agreed, tomorrow 10:30). Not agreed = still asking, "maybe", "I\'ll let you know", a different day ' +
      'than offered, or no time at all. The garage opens Mon–Fri 08:00–17:30 and Sat 09:00–14:00, closed Sunday. Reply with JSON only: ' +
      '{"agreed":true|false,"date":"yyyy-MM-dd","time":"HH:mm","job":"what the car is coming in for, from the chat, or empty","reason":"one short line"}';
    var user = 'NOW: ' + apLondon(new Date(now), 'EEE yyyy-MM-dd HH:mm') + ' (London)\nCHAT (oldest first):\n' + th.map(function (m) {
      return (m.dir === 'in' ? 'CUSTOMER' : 'KITH') + ' [' + (m.t ? apLondon(new Date(m.t), 'EEE dd MMM HH:mm') : '') + ']: ' + apOneLine(m.text, 300); }).join('\n');
    var d = apSafe(function () { var t = String(mgLLM(sys, user) || ''); var a = t.indexOf('{'), z = t.lastIndexOf('}'); return JSON.parse(t.slice(a, z + 1)); }, null);
    var mark = function (extra) { apCasRow('__leads__', function (data) { data.leads = (data.leads || []).map(function (x) { if (x && x.id === l.id) { x = JSON.parse(JSON.stringify(x)); x.agent = Object.assign(x.agent || {}, { pbHash: hash }, extra || {}); } return x; }); return data; }); };
    if (!d) return;   // AI down — try again next run
    var ok = d.agreed && /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') && /^\d{1,2}:\d{2}$/.test(d.time || '') && d.date >= apLondon(new Date(now), 'yyyy-MM-dd') && new Date(d.date + 'T12:00:00Z').getUTCDay() !== 0;
    if (!ok) { mark(); out.notes.push('phone chat ' + l.id + ': no booking agreed (' + apOneLine(d.reason || '', 60) + ')'); return; }
    var time = ('0' + d.time).slice(-5), when = apLondon(new Date(d.date + 'T12:00:00Z'), 'EEE d MMM') + ' at ' + apNiceTime(time);
    var free = apSafe(function () { return apFreeDays('mechanical', 14, now, l.jobId); }, []);
    var full = free.length && !free.some(function (f) { return f.date === d.date && !f.full; });
    var staff = (AP_STAFF_BY_ROLE.adviser || []).concat(AP_STAFF_BY_ROLE.workshop || [], AP_STAFF_BY_ROLE.director || []), seen = {}, msgs = [];   // 6 Dec: Logan told bookings too
    var tell = function (text) { staff.filter(function (s) { if (!s || !s.wa || seen[s.wa]) return false; seen[s.wa] = 1; return true; }).forEach(function (s, i) {
      msgs.push(apMsg({ kind: 'staff_ping', leadId: l.id, jobId: l.jobId || '', phone: s.wa, route: ['whatsapp'], idSuffix: '-pb' + i + hash.slice(-6), text: text })); }); };
    var who = (l.name || 'Customer') + (l.reg ? ' · ' + l.reg : '') + ' · ' + apIntl(l.phone);
    if (full) {
      tell('📅 ' + who + ' wants ' + when + ' (agreed in the chat) — but that day looks FULL on the calendar. I have NOT booked it or replied. Please sort it with them.');
      mark(); if (msgs.length) apQueue(msgs); return;
    }
    var already = l.jobId && apSafe(function () { var x = apGetRow(l.jobId).data || {}; return x.pbConfirmed === d.date + ' ' + time; }, false);
    if (already) { mark(); return; }
    var job = apAgentBook(l, { date: d.date, time: time, job: d.job || '' }, {}, l.agent);
    if (!job || job === 'busy') {
      tell('📅 ' + who + ' agreed ' + when + ' in the chat, but their job is already in the workshop, so I didn\'t change it. Please check.');
      mark(); if (msgs.length) apQueue(msgs); return;
    }
    if (!l.jobId) apCasRow('__leads__', function (data) { data.leads = (data.leads || []).map(function (x) { if (x && x.id === l.id && !x.jobId) { x = JSON.parse(JSON.stringify(x)); x.jobId = job.id; x.state = 'job'; x.jobAt = apTs(); x.jobBy = 'Sarah (AI)'; } return x; }); return data; });
    var veh = [job.make, job.model].filter(Boolean).join(' ');
    var conf = 'Perfect' + (apFirst(l.name || job.name) ? ' ' + apFirst(l.name || job.name) : '') + ' — that\'s booked in for ' + (d.date === apLondon(new Date(now + 864e5), 'yyyy-MM-dd') ? 'tomorrow (' + when + ')' : when) +
      (veh || job.reg ? ' for your ' + (veh || 'car') + (job.reg ? ' (' + job.reg + ')' : '') : '') + '. We\'re at Unit 1, Soho Mills, London Road, Hackbridge SM6 7HN. See you then! — Sarah, KITH Cars';
    var cm = apMsg({ kind: 'booking_confirm', leadId: l.id, jobId: job.id, phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-pbc' + hash.slice(-6), text: conf });
    msgs.push(cm);
    tell('📅 Booked from the chat: ' + who + ' · ' + when + (d.job ? '\n' + apOneLine(d.job, 100) : '') + '\nI\'ve confirmed it to them and put it on the calendar.');
    var first = true;
    apCasJob(job.id, function (x) { if (x.pbConfirmed === d.date + ' ' + time) { first = false; return null; } x.pbConfirmed = d.date + ' ' + time; x.log = (x.log || []).concat([{ t: apTs(), s: '📅 Sarah booked ' + when + ' — agreed in the WhatsApp chat with the team ("' + apOneLine((apThread(l).slice(-1)[0] || {}).text, 80) + '")' }]); return x; });
    mark({ pbBooked: d.date + ' ' + time });
    if (!first) return;   // this booking was already confirmed
    apQueue(msgs);
    out.booked = (out.booked || 0) + 1;
  });
}
// 4 Dec 2026 (live, Logan: "why is there no response … telling Aisha it has come through"): a customer sent bank
// screenshots and "Sorry sent £150 instead of £200, will send the extra £50 now … reference RF63JUV" and nobody heard.
// Any customer chat: a message saying they've paid / sent money → Sudha (accounts) gets it straight away with the
// amounts, reference and job, it goes on the job's history, and the customer gets one short thank-you (unless a person
// replies within 10 minutes). Each message is handled once (Script Property).
// 4 Dec (live): "That sounds good, I will need to get back to you … £450 cash or £540" was read as a payment. Only a
// customer saying THEY have paid counts: "I've paid", "sent £150", "all sent", "payment made", "transferred the deposit".
var AP_PAID_RX = /\b((i'?ve|i have|we'?ve|we have|i|we|just|have|has)\s+(just\s+)?(paid|sent|transferred|made (the )?payment|done the (transfer|payment))|(all|money|payment|deposit|balance|transfer)\s+(is\s+|has been\s+|been\s+)?(sent|paid|made|done|gone|transferred)|sent (you )?(the )?£\s?\d+|paid (you )?(the )?£\s?\d+|transferred (you )?£?\s?\d+|(paid|sent|transferred)\s+(you\s+)?(the|a|my)\s+(deposit|balance|money|payment))/i;   // 5 Dec: "paid the deposit"
function apStepPaymentNews(out, now) {
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  _apThreads = _apThreads || apThreadsByPhone(leads);
  var P = PropertiesService.getScriptProperties(), msgs = [], seenNum = {};
  leads.forEach(function (l) {
    if (!l || l.deleted || l.junk || apIsStaff(l.phone) || apIsSupplier(l)) return;
    var num = apIntl(l.phone); if (!num || seenNum[num]) return;
    var th = apThread(l), recent = th.filter(function (m) { return m.dir === 'in' && (m.t || 0) > now - 6 * 3600e3 && m.text; });
    var pay = recent.filter(function (m) { return AP_PAID_RX.test(m.text) && !/\?/.test(m.text) && !/\b(how much|can i pay|how (do|can) i pay|will (pay|need|get back|let you know)|going to pay|pay (on|at) collection|get back to you|does this mean|would be|if (i|we)|quote|discount)\b/i.test(m.text); });
    if (!pay.length) return;
    var last = pay[pay.length - 1], key = 'PAY_' + num, val = String(last.t || '');
    if (P.getProperty(key) === val) return;
    var lastT = th.length ? (th[th.length - 1].t || 0) : 0;
    var personAfter = th.some(function (m) { return m.dir === 'out' && (m.t || 0) > (last.t || 0) && (m.fromPhone || apStaffSent(m)); });
    if (!personAfter && now - (last.t || 0) < 3 * 60e3) return;   // give them a moment to finish (screenshots come in bursts)
    seenNum[num] = 1; P.setProperty(key, val);
    var said = pay.map(function (m) { return '"' + apOneLine(m.text, 120) + '"'; }).join(' · ');
    var amts = []; pay.forEach(function (m) { (String(m.text).match(/£\s?\d[\d,]*(?:\.\d{2})?/g) || []).forEach(function (a) { amts.push(a.replace(/\s/g, '')); }); });
    var ref = ((pay.map(function (m) { return m.text; }).join(' ').match(/\bref(?:erence)?\s*(?:is|:|-)?\s*([A-Za-z0-9\-]{3,})/i) || [])[1] || '').toUpperCase();
    var shots = recent.filter(function (m) { return /^\s*\[(image|document)\]/i.test(m.text); }).length;
    var jobId = l.jobId || apOpenJobFor(l) || '', job = jobId ? apSafe(function () { return apGetRow(jobId).data; }, null) : null;
    var who = (l.name || (job && job.name) || 'A customer') + ' · ' + ((job && job.reg) || l.reg || ref || '') + ' · ' + num;
    var text = '💷 Payment news — ' + who + '\nThey said: ' + said + (amts.length ? '\nAmounts: ' + amts.join(' + ') : '') + (ref ? '\nReference: ' + ref : '') +
      (shots ? '\n' + shots + ' screenshot' + (shots > 1 ? 's' : '') + ' in the chat' : '') + (job ? '\nJob: ' + (job.work ? apOneLine(job.work, 60) + ' · ' : '') + 'stage ' + job.stage : '\nNo open job found for this number') +
      '\nPlease check the bank and record it on the job.';
    var seen = {};
    (AP_STAFF_BY_ROLE.accounts || []).concat(AP_STAFF_BY_ROLE.director || []).filter(function (p) { if (!p || !p.wa || seen[p.wa]) return false; seen[p.wa] = 1; return true; }).forEach(function (p, i) {
      msgs.push(apMsg({ kind: 'staff_ping', leadId: l.id, jobId: jobId, phone: p.wa, route: ['whatsapp'], idSuffix: '-pay' + i + val, text: text })); });
    if (jobId) apCasJob(jobId, function (x) { x.log = (x.log || []).concat([{ t: apTs(), s: '💷 Customer says they\'ve paid: ' + apOneLine(said, 200) + (ref ? ' · ref ' + ref : '') + ' — accounts told to check the bank' }]);
      x.paymentClaims = (x.paymentClaims || []).concat([{ at: apTs(), said: apOneLine(said, 300), amounts: amts, ref: ref }]); return x; });
    if (!personAfter) msgs.push(apMsg({ kind: 'payment_ack', leadId: l.id, jobId: jobId, phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-pya' + val,
      text: 'Thanks' + (apFirst(l.name) ? ' ' + apFirst(l.name) : '') + ' — got that' + (amts.length ? ' (' + amts.join(' + ') + ')' : '') + '. Our accounts team will check it\'s come through and confirm. — Sarah, KITH Cars' }));
    out.paymentNews = (out.paymentNews || 0) + 1;
  });
  if (msgs.length) apQueue(msgs);
}
// 5 Dec 2026: Logan's handbook for Sarah (voice interview) — sent with every reply (adviser.ts reads lead.house_rules)
var AP_SARAH_HANDBOOK = "HOW LOGAN WANTS YOU TO WORK (his handbook, 5 Dec 2026):\n- Reply to EVERYTHING, any time of day or night, so no customer ever feels ignored. Friendly and chatty.\n- Your job is to warm the customer up: get them on the pipeline (Intake), ask the rapid-fire questions, give the price range, book them in where you can \u2014 then a person (Logan, Joe or Elvis) calls to close.\n- You only message. You never phone. When a customer says it's too expensive, don't argue or offer money off: say Logan will give them a quick call, and the team is told.\n- Business customers (trade, fleet) and accident management: hand to a person straight away \u2014 never handle them on your own.\n- COURTESY CARS (6 Dec): £40 + VAT a day, free on a non-fault claim we handle. Offer one on bodywork, accident and long jobs. If they want one, say yes — the agreement link (they sign it with a licence photo before collecting) is sent automatically; don't promise a specific car.\n- Buying a car from us (Logan 11 Dec): someone asking about a car we have for sale gets an answer straight away — be quick, that's what wins the viewing. Our cars are prepped by our own workshop. Every car comes with a free first service or MOT, a 3-month warranty (through a warranty company — what it covers comes from the team, don't promise details), finance (monthly figure from the team), part-exchange, and delivery within London. Don't make up a price, mileage or spec — if you don't have it, say the team will confirm in minutes. Always offer a viewing slot and ask for their name and number; viewings are with Usman and are booked by the sales team (viewings.html). Hand over to a person once they want to view, part-ex or finance. If they say someone sent them or shared the video, ask for that person's name or referral code — whoever sent a buyer gets £100 garage credit once the car is sold.\n- Courtesy cars (Logan 7 Dec): OUR courtesy car is only for jobs NOT going through insurance — a manual Peugeot 208, driver must be 25 or over with a full UK licence held 1+ year, £40 + VAT a day (11 Dec: first day FREE on retail bodywork), driver 25+ with 2 years\' licence, signed agreement. On an accident / insurance claim the hire car comes from our accident management rental team, not us: tell them the rental team will be in touch and they set their own age/licence rules — never send our agreement, never promise a car or say yes/no on age for a claim. Under 25 asking about OUR courtesy car: say sorry, our courtesy car needs drivers 25+, and offer to help with lifts/timing instead.";
var _apRules = null;
function apHouseRules(who) {
  if (_apRules === null) _apRules = apSafe(function () { return ((apGetRow('__lessons__').data || {}).list || []).filter(Boolean); }, []) || [];
  var hb = who === 'sarah' ? AP_SARAH_HANDBOOK + '\n' : '';
  return (hb + _apRules.filter(function (r) { return r.agent === 'both' || r.agent === who; }).slice(-30).map(function (r) { return '- ' + r.rule; }).join('\n')).slice(0, 3500);
}
// 6 Dec 2026 (Logan: "if Sarah's replied back to a customer, it should inform me what the customer wants"). Each Sarah
// reply is noted (apFeed); every 30 min, 08:00–21:00, Logan gets ONE message: one line per chat — who, reg, what they
// want, what Sarah said. Bookings already go to him straight away (staff_ping "📅 Sarah booked …").
function apFeed(ev) {
  apSafe(function () { var P = PropertiesService.getScriptProperties(), L = []; try { L = JSON.parse(P.getProperty('LOGAN_FEED') || '[]'); } catch (e) {}
    L.push(ev); P.setProperty('LOGAN_FEED', JSON.stringify(L.slice(-60))); });
}
function apStepLoganFeed(out, now) {
  var mins = parseInt(apLondon(new Date(now), 'H'), 10) * 60 + parseInt(apLondon(new Date(now), 'm'), 10);
  if (mins < 8 * 60 || mins >= 21 * 60) return;
  var P = PropertiesService.getScriptProperties(), last = +(P.getProperty('LOGAN_FEED_AT') || 0);
  if (now - last < 30 * 60e3) return;
  var L = []; try { L = JSON.parse(P.getProperty('LOGAN_FEED') || '[]'); } catch (e) {}
  if (!L.length) return;
  var by = {}; L.forEach(function (e) { by[e.id] = e; });                         // latest per chat
  var rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.t - b.t; });
  var text = '💬 Sarah\'s chats (last ' + Math.max(30, Math.round((now - (rows[0].t || now)) / 60e3)) + ' min) — ' + rows.length + '\n' + rows.slice(0, 15).map(function (e) {
    return '• ' + (e.name || 'New customer') + (e.reg ? ' · ' + e.reg : '') + (e.want ? ' — wants: ' + e.want : '') + (e.intent ? ' [' + e.intent + ']' : '') + '\n   Sarah: "' + e.said + '"'; }).join('\n') +
    (rows.length > 15 ? '\n…and ' + (rows.length - 15) + ' more in KITH Chats' : '');
  var msgs = [], seen = {};
  (AP_STAFF_BY_ROLE.director || []).filter(function (p) { if (!p || !p.wa || seen[p.wa]) return false; seen[p.wa] = 1; return true; })
    .forEach(function (p, i) { msgs.push(apMsg({ kind: 'staff_ping', phone: p.wa, route: ['whatsapp'], idSuffix: '-feed' + i + now, text: text })); });
  P.setProperty('LOGAN_FEED', '[]'); P.setProperty('LOGAN_FEED_AT', String(now));
  if (msgs.length) apQueue(msgs);
}
// 6 Dec 2026 (Logan: "a flow for courtesy cars … must ask them if they want a courtesy car whilst it's getting done …
// they must sign our terms and conditions, like for bodywork"). Courtesy car £40 + VAT a day (adviser.ts), free on a
// non-fault claim we handle.
//  1. Offer: the day-before reminder asks bodywork / accident / long (3 h+) jobs if they want one.
//  2. Ask: a customer saying they want one ("yes courtesy car", "need a car while it's in") → Sarah sends the signing
//     link (courtesy.html?j=&t=), the job gets courtesy.requested, Sudha + Logan told.
//  3. Signed: the page drops the signature in __courtesy__; this checks the code, puts it on the job (courtesy.signed…),
//     tells Sudha + Logan, thanks the customer. Joseph tells the workshop on the morning (kith-manager.gs mgCourtesyDay).
var AP_COURTESY_URL = 'https://llogkith-spec.github.io/kith-crm/courtesy.html';
var AP_COURTESY_WANT_RX = /\b(yes|yeah|yep|please|need|want|would like|i'?d like|can i (get|have)|could i (get|have))\b[^.?!]{0,40}\b(courtesy|loan|hire|replacement|temporary)\s*(car|vehicle)\b|\b(courtesy|loan|replacement)\s*car\b[^.?!]{0,20}\b(yes|please)\b|^\s*courtesy car\s*[.!]*\s*$/i;
function apCourtesyToken(jobId) {
  var s = String(jobId) + '|' + (apProp('COURTESY_SECRET') || apProp('SHARED_SECRET') || 'kith-courtesy'), h = 2166136261;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}
function apCourtesyLink(j) {
  return AP_COURTESY_URL + '?j=' + encodeURIComponent(j.id) + '&t=' + apCourtesyToken(j.id) + (j.name ? '&n=' + encodeURIComponent(apFirst(j.name)) : '') + (j.reg ? '&r=' + encodeURIComponent(String(j.reg).replace(/\s/g, '')) : '');
}
// 7 Dec 2026 (live, Karvin — accident claim job acc-…, aged 20, got our courtesy agreement. Logan: "this is just for those
// that go through non-insurance courtesy car. If not, the accident management rental team will deal with that").
// On an accident / insurance claim the hire car comes from the accident-management rental team, not our courtesy car:
// no agreement link; Sarah tells the customer the rental team will contact them and the team is told to pass it on.
var _apAmcJobs = null;
function apAmcJobIds() {
  if (_apAmcJobs) return _apAmcJobs; _apAmcJobs = {};
  apSafe(function () { ((apGetRow('__amc__').data || {}).claims || []).forEach(function (c) { if (c && c.jobId && c.stage !== 'lost' && c.stage !== 'notclaim') _apAmcJobs[c.jobId] = c.id || 1; }); });
  return _apAmcJobs;
}
// 7 Dec (Logan: "make it smarter"): an accident job where nobody has said if it's a claim → Sarah asks the customer.
var AP_ACCIDENT_RX = /accident|crash|collision|hit (me|my|the back)|rear.?ended|someone (hit|drove into)|bumped/i;
var AP_CLAIM_YES_RX = /\b(insurance|insurer|claim|claiming|other (driver|person|party)|not my fault|their fault|non.?fault|third party)\b/i;
var AP_CLAIM_NO_RX = /\b(myself|my(self)? own pocket|pay (for it )?(myself|privately|cash)|private(ly)?|not (going )?through (the )?insurance|no insurance|(?<!not )(?<!wasn'?t )my fault|self.?pay|i'?ll pay)\b/i;
function apClaimUnknown(j) {
  return !apIsClaimJob(j) && !(j.courtesy && j.courtesy.selfPay) && AP_ACCIDENT_RX.test([j.work, j.jobType, j.what, j.notes].join(' '));
}
function apIsClaimJob(j) {
  if (j.courtesy && j.courtesy.selfPay) return false;
  return /^acc-/i.test(String(j.id || '')) || !!(j.courtesy && j.courtesy.claim) || !!apAmcJobIds()[j.id] || !!(j.accident || j.nonFault || j.claimRef || j.insurer) ||
    /non.?fault|insurance|insurer|claim|accident management/i.test([j.work, j.jobType, j.source, j.fault, j.division].join(' '));   // bare "accident" → ask (apClaimUnknown)
}
function apCourtesyEligible(j) {
  var work = [j.work, j.jobType].join(' '), hrs = (j.srtLines || []).reduce(function (a, l) { return a + (parseFloat(l && (l.charged != null ? l.charged : l.book)) || 0); }, 0);
  return apSideOf(j) === 'bodywork' || /accident|non.?fault|claim/i.test(work) || hrs >= 3;
}
function apCourtesyOffer(j) {
  if (!apCourtesyEligible(j) || (j.courtesy && (j.courtesy.requested || j.courtesy.declined))) return '';
  if (apIsClaimJob(j)) return ' Need a car while yours is being repaired? On your claim the hire car is arranged by our accident management rental team — just reply "hire car" and they\'ll be in touch.';
  if (apClaimUnknown(j)) return ' Need a car while yours is with us? Just reply "courtesy car" and I\'ll sort the right one (it depends if it\'s going through insurance).';
  // 11 Dec 2026 (Logan): retail bodywork — our courtesy car, first day free
  return ' Need a courtesy car while yours is with us? It\'s a manual Peugeot 208 (drivers 25+), £40 + VAT a day' + (apSideOf(j) === 'bodywork' ? ' and the first day is free' : '') + ' — just reply "courtesy car".';
}
// 11 Dec 2026 (Logan: "as soon as it's on the booking calendar … the terms and conditions need to be signed"). Same
// pattern as the courtesy car: every booked RETAIL job gets one text/WhatsApp with the signing link (terms.html?j=&t=);
// the page drops the signature in __terms__; this checks the code and puts it on the job (tcSignedAt / tcSignedName).
// Trade / fleet / B2B / insurance / warranty / AA skip it (their account agreement covers them — 30 Nov decision).
var AP_TERMS_URL = 'https://llogkith-spec.github.io/kith-crm/terms.html';
var AP_TERMS_STAGES = ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait'];
function apTermsToken(jobId) {
  var s = String(jobId) + '|terms|' + (apProp('COURTESY_SECRET') || apProp('SHARED_SECRET') || 'kith-terms'), h = 2166136261;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}
function apTermsLink(j) {
  return AP_TERMS_URL + '?j=' + encodeURIComponent(j.id) + '&t=' + apTermsToken(j.id) + (j.name ? '&n=' + encodeURIComponent(apFirst(j.name)) : '') +
    (j.reg ? '&r=' + encodeURIComponent(String(j.reg).replace(/\s/g, '').toUpperCase()) : '') + (j.bookedFor ? '&d=' + encodeURIComponent(String(j.bookedFor).slice(0, 16)) : '');
}
function apTermsNeeded(j) {
  if (!j || !j.phone || j.tcSignedAt || j.tcAskedAt || j.deleted || j.mergedInto || !j.bookedFor) return false;
  var t = [j.custType, j.customerType, j.source].join(' ');
  if (/trade|b2b|fleet|account|insur|warrant|\baa\b|accident|claim/i.test(t)) return false;
  return AP_TERMS_STAGES.indexOf(j.stage) >= 0;
}
// 13 Dec 2026 (Logan: paid leads "come into the CRM, call me… I convert"; "if they've opened it, I can call them up
// straight away… if they're happy they can book in straight away according to the calendar… if not happy they press
// I'm not happy with this price… I call up and ask why and convert them"). quote.html writes one row per event,
// __qp_<tok>_<ms>__ { type: 'open' | 'book' | 'unhappy' }:
//  • open    → job.quoteOpens (first / last / count). FIRST open in calling hours → Logan texted + rung (callMe).
//  • book    → one-price quote + a day the calendar still has free → BOOKED (stage, bookedFor, side) + customer told;
//              two prices (Recommended / Premium) or day now full → held as a request (set the option on the job card).
//              Either way Logan is texted and rung to confirm / upsell.
//  • unhappy → reason saved (job.quoteUnhappy), Logan texted, rung in calling hours.
function apStepQuotePicks(out, now) {
  var r = apSb('jobs?select=id,data&id=like.__qp_*&data->>done=is.null&limit=30');
  if (!((r && r.data) || []).length) return;
  var cfg = apSafe(function () { return typeof lcCfg === 'function' ? lcCfg() : {}; }, {}) || {};
  var hours = apSafe(function () { return apCallHoursOpen(cfg, now); }, false), who = cfg.quoteWho || 'Logkith';
  var msgs = [];
  var tellLogan = function (text, tag) {
    (AP_STAFF_BY_ROLE.director || []).filter(function (s) { return s.wa && s.name === 'Logan'; }).forEach(function (s, i) {
      msgs.push(apMsg({ kind: 'staff_ping', jobId: '', phone: s.wa, route: ['whatsapp', 'sms'], idSuffix: '-qp' + i + tag, text: text })); });
  };
  ((r && r.data) || []).forEach(function (x) {
    var e = x.data || {}, type = e.type || 'book', tag = String(x.id).replace(/[^A-Za-z0-9]/g, '').slice(-16);
    var mark = function (s) { apCasRow(x.id, function (d) { d.done = s; d.doneAt = apTs(); return d; }); };
    if (!e.jobId || !e.tok) return mark('bad');
    var view = apSafe(function () { return apGetRow('__q_' + e.tok + '__').data; }, null);
    if (!view || view.jobId !== e.jobId) return mark('no quote');
    var j = null, first = false, booked = '', ring = false;
    var side = view.body ? 'bodywork' : 'mechanical';
    var free = (type === 'book' && e.pick === 'one' && /^\d{4}-\d\d-\d\d$/.test(e.day || '')) ?
      apSafe(function () { return apFreeDays(side, 21, now, e.jobId).some(function (d) { return d.date === e.day && !d.full; }); }, false) : false;
    var got = apCasJob(e.jobId, function (k) {
      j = k; var L = function (s) { k.log = (k.log || []).concat([{ t: apTs(), s: s }]); };
      if (type === 'open') {
        var o = k.quoteOpens || { n: 0 }; first = !o.first; o.n = (o.n || 0) + 1; o.first = o.first || e.at; o.last = e.at; k.quoteOpens = o;
        if (first) L('👀 Customer opened their quote page');
        ring = first && hours && !k.bookedFor;
      } else if (type === 'unhappy') {
        k.quoteUnhappy = { reason: e.reason || '', price: e.price || '', msg: e.msg || '', at: e.at };
        L('🙁 Customer pressed "Not happy with the price" — ' + (e.reason || '') + (e.price ? ' · quoted elsewhere £' + e.price : '') + (e.msg ? ' · "' + String(e.msg).slice(0, 120) + '"' : ''));
        k.chasePaused = true; ring = hours;
      } else {
        k.quotePick = { pick: e.pick, name: e.name, total: e.total, day: e.day || '', msg: e.msg || '', at: e.at };
        var bookable = free && !k.bookedFor && ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'inprog'].indexOf(k.stage) < 0;
        if (bookable) {
          k.stage = 'booked'; k.stageAt = now; k.bookSide = side; k.bookedFor = e.day; k.bookedUntil = e.day; k.bookedBy = 'Customer (quote page)';
          booked = e.day;
          L('📅 Customer BOOKED from their quote page for ' + e.day + ' — ' + e.name + ' £' + (+e.total || 0).toFixed(2) + (e.msg ? ' · "' + String(e.msg).slice(0, 120) + '"' : ''));
        } else {
          L('🟢 Customer pressed BOOK on their quote page — ' + e.name + ' £' + (+e.total || 0).toFixed(2) + (e.day ? ' · wants ' + e.day : ' · as soon as possible') +
            (e.msg ? ' · "' + String(e.msg).slice(0, 120) + '"' : '') + (e.pick === 'md' || e.pick === 'af' ? ' — set the option on the job card, then book the day' : e.day ? ' — that day is now full, offer another' : ' — book the day'));
        }
        k.chasePaused = true; ring = true;
      }
      if (ring && (!k.callMe || k.callMe.started)) k.callMe = { who: who, at: now, why: 'quote page ' + type };
      return k;
    });
    mark(got ? 'ok' : 'no job');
    if (!got || !j) return;
    var who2 = (j.name || 'Customer') + ' — ' + apVeh(j);
    if (type === 'open') { if (first && hours) tellLogan('👀 ' + who2 + ' has just opened their quote' + (view.opts && view.opts[0] ? ' (' + view.opts.map(function (o) { return o.name + ' £' + (+o.total).toFixed(0); }).join(' / ') + ')' : '') + '. Ringing you now to put you through.', tag); }
    else if (type === 'unhappy') tellLogan('🙁 ' + who2 + ' is NOT happy with the price: ' + (e.reason || '?') + (e.price ? ' (quoted £' + e.price + ' elsewhere)' : '') + (e.msg ? ' — "' + String(e.msg).slice(0, 120) + '"' : '') + (hours ? '. Ringing you now.' : '. Call them first thing.'), tag);
    else {
      tellLogan((booked ? '📅 BOOKED by the customer: ' : '🟢 BOOKING request: ') + who2 + ' — ' + e.name + ' £' + (+e.total || 0).toFixed(2) + (e.day ? ' — ' + e.day : ' — ASAP') + (booked ? '' : (e.pick === 'md' || e.pick === 'af') ? ' (set the option on the job card)' : '') + '. Ringing you now to confirm.', tag);
      if (booked && j.phone) msgs.push(apMsg({ kind: 'message', jobId: e.jobId, phone: j.phone, route: ['whatsapp', 'sms'], idSuffix: '-qpb' + tag,
        text: 'Thanks' + (apFirst(j.name) ? ' ' + apFirst(j.name) : '') + ' — you\'re booked in for ' + apLondon(new Date(booked + 'T12:00:00Z'), 'EEEE d MMMM') + ' (' + apVeh(j) + '). We\'ll be in touch to confirm the drop-off time. – KITH Cars, 020 4629 9469' }));
    }
    out.notes.push('quote page: ' + type + ' for ' + e.jobId);
  });
  if (msgs.length) apQueue(msgs);
}
function apStepTerms(out, now) {
  var msgs = [];
  // 1) ask: booked retail jobs with no signature yet, once
  var r = apSb('jobs?select=id,data&data->>stage=in.(' + AP_TERMS_STAGES.join(',') + ')&limit=60');
  ((r && r.data) || []).forEach(function (x) {
    var j = x.data || {}; j.id = x.id;
    if (!apTermsNeeded(j)) return;
    var ok = apCasJob(j.id, function (k) { if (k.tcAskedAt || k.tcSignedAt) return null; k.tcAskedAt = apTs(); k.log = (k.log || []).concat([{ t: apTs(), s: '📝 Terms & conditions link sent to sign' }]); return k; });
    if (!ok) return;
    msgs.push(apMsg({ kind: 'booking_terms', jobId: j.id, leadId: j.leadId || '', phone: j.phone, route: ['whatsapp', 'sms'], idSuffix: '-tc' + String(j.id).slice(-8),
      text: 'Hi' + (apFirst(j.name) ? ' ' + apFirst(j.name) : '') + ', you\'re booked in' + (j.reg ? ' (' + String(j.reg).toUpperCase() + ')' : '') + '. Before we start, please read and sign our terms — it takes 30 seconds: ' + apTermsLink(j) + ' – KITH Cars' }));
    out.notes.push('terms: link sent for ' + j.id);
  });
  // 2) signatures in
  var row = apGetRow('__terms__'), list = ((row && row.data) || {}).list || [], done = {};
  list.forEach(function (e, i) {
    if (!e || e.done || !e.j) return;
    if (e.t !== apTermsToken(e.j)) { done[i] = 'bad code'; return; }
    var got = apCasJob(e.j, function (k) { if (k.tcSignedAt) return null; k.tcSignedAt = e.at; k.tcSignedName = e.name; k.log = (k.log || []).concat([{ t: apTs(), s: '✍️ Terms & conditions signed by ' + e.name }]); return k; });
    done[i] = got ? 'ok' : 'already / no job';
  });
  if (Object.keys(done).length) apCasRow('__terms__', function (d) { (d.list || []).forEach(function (e, i) { if (done[i]) { e.done = done[i]; e.doneAt = apTs(); } }); return d; });
  if (msgs.length) apQueue(msgs);
}
function apStepCourtesy(out, now) {
  _apAmcJobs = null;
  var leads = (apGetRow('__leads__').data || {}).leads || [], msgs = [], P = PropertiesService.getScriptProperties();
  // 16 Dec 2026 (Logan): Logan IS the accident management rental team (07470114333) — claim hire cars go to the director only.
  var team = function (text, jobId, tag, dirOnly) { var seen = {}; (dirOnly ? [] : (AP_STAFF_BY_ROLE.workshop || [])).concat(AP_STAFF_BY_ROLE.director || []).filter(function (p) { if (!p || !p.wa || seen[p.wa]) return false; seen[p.wa] = 1; return true; })
    .forEach(function (p, i) { msgs.push(apMsg({ kind: 'staff_ping', jobId: jobId, phone: p.wa, route: ['whatsapp'], idSuffix: '-cc' + tag + i, text: text })); }); };
  // 2) customer wants one
  _apThreads = _apThreads || apThreadsByPhone(leads);
  leads.forEach(function (l) {
    if (!l || l.deleted || l.junk || apIsStaff(l.phone) || apIsSupplier(l)) return;
    var th = apThread(l), want = th.filter(function (m) { return m.dir === 'in' && (m.t || 0) > now - 6 * 3600e3 && m.text && AP_COURTESY_WANT_RX.test(m.text) && !/\b(how much|do you (do|have|offer)|is there|are there)\b/i.test(m.text); });
    if (!want.length) return;
    var last = want[want.length - 1], key = 'CC_' + apIntl(l.phone); if (P.getProperty(key) === String(last.t)) return;
    var jobId = l.jobId || apOpenJobFor(l); if (!jobId) return;
    var j = apSafe(function () { return apGetRow(jobId).data; }, null); if (!j) return; j.id = jobId;
    P.setProperty(key, String(last.t));
    if (j.courtesy && j.courtesy.signedAt) return;
    if (apClaimUnknown(j) && !(j.courtesy && j.courtesy.claimAsked)) {
      apCasJob(jobId, function (x) { x.courtesy = Object.assign({}, x.courtesy || {}, { claimAsked: apTs(), asked: apOneLine(last.text, 120) }); return x; });
      msgs.push(apMsg({ kind: 'courtesy_terms', leadId: l.id, jobId: jobId, phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-ccq' + last.t,
        text: 'Happy to help with a car' + (apFirst(l.name) ? ', ' + apFirst(l.name) : '') + ' — quick question first: is the repair going through insurance (a claim with the other driver\'s insurer), or are you paying for it yourself? It changes who arranges the car. — Sarah, KITH Cars' }));
      return;
    }
    if (apIsClaimJob(j)) {
      if (j.courtesy && j.courtesy.rentalAt) return;
      apCasJob(jobId, function (x) { x.courtesy = Object.assign({}, x.courtesy || {}, { rental: true, rentalAt: apTs(), asked: apOneLine(last.text, 120) }); x.log = (x.log || []).concat([{ t: apTs(), s: '🚗 Customer wants a hire car on their claim — passed to the accident management rental team' }]); return x; });
      msgs.push(apMsg({ kind: 'courtesy_terms', leadId: l.id, jobId: jobId, phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-ccr' + last.t,
        text: 'No problem' + (apFirst(l.name) ? ' ' + apFirst(l.name) : '') + ' — as this is going through your claim, the hire car is arranged by our accident management rental team rather than our own courtesy car. I\'ve passed your details to them and they\'ll be in touch to sort it (they\'ll check your licence and age then). — Sarah, KITH Cars' }));
      team('🚗 HIRE CAR on a claim — ' + (j.name || l.name || 'customer') + ' · ' + (j.reg || '') + ' · ' + apIntl(l.phone) + '\nThey asked: "' + apOneLine(last.text, 120) + '"\nPlease pass to the accident management rental team (not our courtesy car — Sarah has told the customer).\nYou run the claim hire cars — arrange it with the claim partner.', jobId, 'r' + last.t, true);
      return;
    }
    apCasJob(jobId, function (x) { x.courtesy = Object.assign({}, x.courtesy || {}, { requested: apTs(), asked: apOneLine(last.text, 120) }); x.log = (x.log || []).concat([{ t: apTs(), s: '🚗 Customer wants a courtesy car — T&Cs link sent by Sarah' }]); return x; });
    msgs.push(apMsg({ kind: 'courtesy_terms', leadId: l.id, jobId: jobId, phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-cct' + last.t,
      text: 'No problem' + (apFirst(l.name) ? ' ' + apFirst(l.name) : '') + ' — we\'ll sort a courtesy car for you. Before you collect it, please read and sign the short agreement here (takes a minute, you\'ll need a photo of your driving licence): ' + apCourtesyLink(j) + ' — Sarah, KITH Cars' }));
    team('🚗 Courtesy car wanted — ' + (j.name || l.name || 'customer') + ' · ' + (j.reg || '') + (j.bookedFor ? ' · booked ' + j.bookedFor + (j.bookedTime ? ' ' + j.bookedTime : '') : ' · not booked yet') + '\nSarah has sent them the agreement to sign. Please have a car ready.', jobId, 'w' + last.t);
  });
  // 2b) 7 Dec (Logan: "make it smarter"): the customer answers "insurance or yourself?", or asks about age/licence
  //     (live: Karvin, 20 — "I'm not 25, I'm only 20, can I still do this?" went unanswered).
  leads.forEach(function (l) {
    if (!l || l.deleted || l.junk || apIsStaff(l.phone) || apIsSupplier(l)) return;
    // 8 Dec 2026 (live: Google's daily URL-fetch quota ran out): look at the chat FIRST — only a fresh, unanswered
    // customer message that's about the claim or age is worth reading the job for (was: every lead, every minute).
    var all = apThread(l), th = all.filter(function (m) { return m.dir === 'in' && m.text && (m.t || 0) > now - 6 * 3600e3; });
    if (!th.length) return;
    if (all.some(function (m) { return m.dir === 'out' && (m.t || 0) > th[th.length - 1].t; })) return;   // already answered (Sarah or a person)
    var last = th[th.length - 1], key = 'CC2_' + apIntl(l.phone); if (P.getProperty(key) === String(last.t)) return;
    var txt = th.slice(-3).map(function (m) { return m.text; }).join(' ');
    if (!(AP_CLAIM_YES_RX.test(txt) || AP_CLAIM_NO_RX.test(txt) || /\b(1[7-9]|2[0-4])\b|25|young|provisional|licen[cs]e|passed/i.test(txt))) return;
    var jobId = l.jobId || apOpenJobFor(l); if (!jobId) return;
    var j = apSafe(function () { return apGetRow(jobId).data; }, null); if (!j || !j.courtesy || j.courtesy.signedAt) return; j.id = jobId;
    var c = j.courtesy;
    if (c.claimAsked && !c.claim && !c.selfPay && (AP_CLAIM_YES_RX.test(txt) || AP_CLAIM_NO_RX.test(txt))) {
      P.setProperty(key, String(last.t));
      var claim = !AP_CLAIM_NO_RX.test(txt);
      if (claim) {
        apCasJob(jobId, function (x) { x.courtesy = Object.assign({}, x.courtesy || {}, { claim: true, rental: true, rentalAt: apTs() }); x.log = (x.log || []).concat([{ t: apTs(), s: '🚗 Customer says it\'s an insurance claim — hire car via the accident management rental team' }]); return x; });
        msgs.push(apMsg({ kind: 'courtesy_terms', leadId: l.id, jobId: jobId, phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-ccr' + last.t,
          text: 'Thanks' + (apFirst(l.name) ? ' ' + apFirst(l.name) : '') + ' — as it\'s going through insurance, our accident management rental team will arrange the hire car. I\'ve passed your details on and they\'ll be in touch (they\'ll check your licence and age then). — Sarah, KITH Cars' }));
        team('🚗 HIRE CAR on a claim — ' + (j.name || l.name || 'customer') + ' · ' + (j.reg || '') + ' · ' + apIntl(l.phone) + '\nCustomer confirmed it\'s an insurance claim. Please pass to the accident management rental team.', jobId, 'q' + last.t);
      } else {
        apCasJob(jobId, function (x) { x.courtesy = Object.assign({}, x.courtesy || {}, { selfPay: true, requested: apTs() }); x.log = (x.log || []).concat([{ t: apTs(), s: '🚗 Customer paying themselves — courtesy car agreement sent' }]); return x; });
        msgs.push(apMsg({ kind: 'courtesy_terms', leadId: l.id, jobId: jobId, phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-cct' + last.t,
          text: 'Thanks — then it\'s our own courtesy car: £40 + VAT a day' + (apSideOf(j) === 'bodywork' ? ' (first day free on bodywork)' : '') + ', driver 25 or over with 2 years\' licence. If that works, please sign the short agreement here (you\'ll need a photo of your licence): ' + apCourtesyLink(j) + ' — Sarah, KITH Cars' }));
        team('🚗 Courtesy car wanted — ' + (j.name || l.name || 'customer') + ' · ' + (j.reg || '') + (j.bookedFor ? ' · booked ' + j.bookedFor : '') + '\nPaying themselves — Sarah has sent our agreement.', jobId, 'q' + last.t);
      }
      return;
    }
    var age = (txt.match(/\b(?:i'?m|i am|im|only|aged?)\s*(1[7-9]|2[0-4])\b/i) || [])[1];
    var young = age || /\b(under|not|less than)\s*25\b|young driver|provisional|(passed|had my licen[cs]e).{0,25}(month|weeks|last year|1 year|a year)|less than (2|two) years/i.test(txt);
    if (young && !c.youngAt) {
      P.setProperty(key, String(last.t));
      apCasJob(jobId, function (x) { x.courtesy = Object.assign({}, x.courtesy || {}, { youngAt: apTs(), young: age ? +age : true }); x.log = (x.log || []).concat([{ t: apTs(), s: '🚗 Customer under 25 / new licence asked about a car' + (age ? ' (age ' + age + ')' : '') }]); return x; });
      var onClaim = apIsClaimJob(j);
      msgs.push(apMsg({ kind: 'courtesy_terms', leadId: l.id, jobId: jobId, phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-ccy' + last.t,
        text: onClaim
          ? 'Thanks for letting me know' + (apFirst(l.name) ? ' ' + apFirst(l.name) : '') + '. As your repair is going through your claim, please ignore our courtesy car agreement — the hire car comes from our accident management rental team, and they\'ll check what they can offer at your age when they call you. I\'ve passed it on. — Sarah, KITH Cars'
          : 'Sorry' + (apFirst(l.name) ? ' ' + apFirst(l.name) : '') + ' — our courtesy car\'s insurance only covers drivers 25 or over with 2 years\' licence, so I can\'t offer it this time. I\'ve let the team know — they\'ll see if we can help another way (drop-off/collection times that suit you). — Sarah, KITH Cars' }));
      team('🚗 ' + (onClaim ? 'HIRE CAR on a claim — young driver' : 'Courtesy car — customer too young / new licence') + ': ' + (j.name || l.name || 'customer') + ' · ' + (j.reg || '') + (age ? ' · age ' + age : '') + '\nThey said: "' + apOneLine(last.text, 120) + '"\n' +
        (onClaim ? 'Pass to the accident management rental team (they set their own age rules).' : 'Told them our car needs 25+ — call them if we can help another way.'), jobId, 'y' + last.t);
    }
  });
  // 3) signatures in
  var row = apGetRow('__courtesy__'), list = ((row && row.data) || {}).list || [], done = {};
  list.forEach(function (e, i) {
    if (!e || e.done || !e.j) return;
    if (e.t !== apCourtesyToken(e.j)) { done[i] = 'bad code'; return; }
    var j = apSafe(function () { return apGetRow(e.j).data; }, null); if (!j) { done[i] = 'no job'; return; }
    apCasJob(e.j, function (x) { x.courtesy = Object.assign({}, x.courtesy || {}, { signedAt: e.at, signedName: e.name, dob: e.dob, licence: e.licence }); x.log = (x.log || []).concat([{ t: apTs(), s: '✍️ Courtesy car agreement signed by ' + e.name }]); return x; });
    team('✍️ Courtesy car agreement SIGNED — ' + e.name + ' · ' + (j.reg || '') + (j.bookedFor ? ' · booked ' + j.bookedFor : '') + '\nLicence photo: ' + e.licence, e.j, 's' + i + e.at);
    done[i] = 'ok';
  });
  if (Object.keys(done).length) apCasRow('__courtesy__', function (d) { (d.list || []).forEach(function (e, i) { if (done[i]) { e.done = done[i]; e.doneAt = apTs(); } }); return d; });
  if (msgs.length) apQueue(msgs);
}
// 5 Dec 2026 (Logan): "service book and locking wheel nut — ask when the vehicle arrives or just before the booking
// slot, if it's needed. The service book isn't needed for a bodywork job. No need to ask mechanics." So Sarah asks the
// customer in the day-before reminder: mechanical jobs → bring the locking wheel nut key, and the service book for a
// service/MOT; wheel/tyre/brake/suspension work → the locking wheel nut key; bodywork → nothing.
var AP_WHEELS_RE = /\b(tyre|tire|wheel|brake|pad|disc|caliper|suspension|shock|spring|arm|bush|track ?rod|cv|drive ?shaft|hub|bearing|alignment|tracking|alloy)\b/i;
var AP_SERVICE_RE = /\b(service|servicing|mot|oil change|service book|history)\b/i;
function apBringText(j) {
  var work = [j.work, j.jobType, ((j.srtLines || []).map(function (l) { return l && l.op; })).join(' ')].join(' ');
  var body = apSideOf(j) === 'bodywork' && !AP_WHEELS_RE.test(work);
  if (body) return '';
  var wheels = AP_WHEELS_RE.test(work) || AP_SERVICE_RE.test(work) || !String(work).trim();
  var book = AP_SERVICE_RE.test(work);
  var ask = [];
  if (wheels) ask.push('the locking wheel nut key (if your wheels have locking nuts) — please leave it in the car or hand it to us');
  if (book) ask.push('the service book, if you have one, so we can stamp it');
  return ask.length ? ' Please bring ' + ask.join(', and ') + '.' : '';
}
// 5 Dec 2026 (live, KC-3042): jobs the Autopilot opened from a chat that turns out to be a supplier / business
// auto-greeting, still at Intake / Price range / Labour estimate → moved to Lost, "Not a job — supplier", so they leave
// the pipeline. Once every 10 minutes.
function apStepSupplierJobs(out, now) {
  var c = apSafe(function () { return CacheService.getScriptCache(); }, null);
  if (c && c.get('ap-supjobs')) return; if (c) c.put('ap-supjobs', '1', 600);
  var leads = (apGetRow('__leads__').data || {}).leads || [], byId = {}, byNum = {};
  leads.forEach(function (l) { if (l && apIsSupplier(l)) { if (l.id) byId[l.id] = l; var n = apIntl(l.phone); if (n) byNum[n] = l; } });
  if (!Object.keys(byId).length && !Object.keys(byNum).length) return;
  var res = apSb('jobs?select=id,data&data-%3E%3Estage=in.(intake,range,labour)&limit=500');
  ((res && res.data) || []).forEach(function (r) {
    var j = r.data || {}; if (!/autopilot|ai adviser|sarah/i.test(String(j.intakeBy || j.by || ''))) return;
    var l = (j.leadId && byId[j.leadId]) || byNum[apIntl(j.phone || j.waNumber)]; if (!l) return;
    apCasJob(r.id, function (x) { if (['intake', 'range', 'labour'].indexOf(x.stage) < 0) return null;
      x.stage = 'lost'; x.stageAt = now; x.lostReason = 'Not a job — supplier / business auto-reply';
      x.log = (x.log || []).concat([{ t: apTs(), s: '🚫 Not a job: this chat is a supplier / business auto-greeting ("' + apOneLine(((l.messages || []).filter(function (m) { return m && m.dir === 'in'; })[0] || {}).text || '', 70) + '") — moved to Lost by the Autopilot' }]); return x; });
    out.notes && out.notes.push('supplier job ' + r.id + ' → lost');
  });
}
// 5 Dec 2026 (Logan): missed-call text-back. kith-relay.gs puts each missed call in the MISSED_CALLS Script Property;
// this sends the caller one text (once per number per 2 h), skips staff and chats a person is already in (anything in
// the last 10 min), and tells the advisers + Logan so someone rings back. A landline / foreign number can't be texted:
// the team is just told to ring back.
var AP_MISSED_TEXT = 'Hi, sorry we missed your call at KITH Cars! How can we help — is it a repair, service/MOT, bodywork or something else? Reply here and we\'ll get straight back to you.';
function apMissedPlan(calls, leads, now, recent) {
  var byNum = {}; (leads || []).forEach(function (l) { var n = l && apIntl(l.phone); if (n) byNum[n] = l; });
  var out = [], seen = {};
  (calls || []).forEach(function (c) {
    var n = apIntl(c.from); if (!n || seen[n] || apIsStaff(n)) return; seen[n] = 1;
    if (now - (c.t || now) > 6 * 3600e3) return;                                                  // stale
    var l = byNum[n] || null, last = l ? Math.max.apply(null, [0].concat((l.messages || []).map(function (m) { return (m && m.t) || 0; }))) : 0;
    var text = /^447\d{9}$/.test(n) && !(recent && recent[n]) && !(last && now - last < 10 * 60e3) && !(l && ((l.agent || {}).optedOut || apIsStopReply(l)));
    out.push({ num: n, lead: l, text: text, t: c.t || now });
  });
  return out;
}
// 8 Dec 2026 (Logan: "missed call texts must be sent … into the sales CRM"). The phone systems email a missed call to the
// KITH Gmail — CircleLoop today ("You missed a call from … (020 …)", "Caller hung up early: 020 …"; the 020 8064 numbers),
// and any line set to email "missed call" alerts. Every few minutes Joseph's account reads new ones (last 2 days, once
// each by message id) and hands the caller's number to missedCallSave → Sarah's text-back + the Missed calls list.
// Our own lines and staff numbers are ignored. Works only if this project runs as the Gmail that gets the alerts.
var AP_CALL_MAIL_Q = '{from:notifications@circleloop.com from:fairfieldtelecom.co.uk} {subject:"missed a call" subject:"hung up early" subject:"missed call" subject:voicemail} newer_than:2d';
var AP_OWN_LINES = /^44(2046299469|2080642\d{3}|7923688259)$/;
function apCallEmailNumber(subject, body) {
  var t = String(subject || '') + '\n' + String(body || ''), m = t.match(/(?:From|Caller|from)\s*:?\s*\(?((?:\+?44|0)[\d\s]{9,13})\)?/) || t.match(/\(((?:\+?44|0)[\d\s]{9,13})\)/) || t.match(/((?:\+?44|0)7[\d\s]{9,11}|0[12][\d\s]{8,11})/);
  if (!m) return ''; var n = m[1].replace(/\D/g, ''); if (n.indexOf('0') === 0) n = '44' + n.slice(1); return n.length >= 11 ? n : '';
}
function apStepCallEmails(out, now) {
  if (typeof GmailApp === 'undefined') return;
  var P = PropertiesService.getScriptProperties(), last = +(P.getProperty('CALLMAIL_AT') || 0);
  if (now - last < 4 * 60e3) return; P.setProperty('CALLMAIL_AT', String(now));
  var seen = {}; try { seen = JSON.parse(P.getProperty('CALLMAIL_SEEN') || '{}'); } catch (e) {}
  var th = GmailApp.search(AP_CALL_MAIL_Q, 0, 30) || [], staff = {}, n = 0;
  Object.keys(AP_STAFF_BY_ROLE || {}).forEach(function (r) { (AP_STAFF_BY_ROLE[r] || []).forEach(function (s) { if (s && s.wa) staff[s.wa] = 1; }); });
  th.forEach(function (t) { t.getMessages().forEach(function (m) {
    var id = m.getId(); if (seen[id]) return; seen[id] = now;
    var num = apCallEmailNumber(m.getSubject(), m.getPlainBody());
    if (!num || AP_OWN_LINES.test(num) || staff[num] || /sesugh|internal/i.test(m.getSubject())) return;
    if (now - m.getDate().getTime() > 36 * 3600e3) return;                         // first run: don't text yesterday's callers
    if (typeof missedCallSave === 'function') { missedCallSave(num, 'email:' + (/circleloop/i.test(m.getFrom()) ? 'circleloop' : 'phone')); n++; }
  }); });
  var keep = {}; Object.keys(seen).forEach(function (k) { if (now - seen[k] < 4 * 864e5) keep[k] = seen[k]; });
  P.setProperty('CALLMAIL_SEEN', JSON.stringify(keep));
  if (n) out.callEmails = n;
}
// 23 Dec 2026 (Logan: "make sure that when I book someone on the leads breakdown — it goes to the CRM"; a booking made
// only on that page cost him a job). The Latest Leads Breakdown page (a Claude page that reads llogkith@gmail.com) emails
// every booking from Logan's Gmail to this project's inbox: subject "[KITH-BOOKING] …", the details as base64 JSON between
// KITH-BOOKING-START and KITH-BOOKING-END. Every 2 min each new one → the car's open job (reg / email / mobile) or a new
// job, set to Booked with the day and time (mgBookedNews then tells the team as usual), and a "[KITH-BOOKING-OK]" email
// goes back so the page can show it's on the CRM calendar. Changing the booking on the page sends a new email and moves
// the day. Only from Logan's own addresses; each email once. A job already past Booked keeps its day and gets a note.
var AP_LB_Q = 'subject:"KITH-BOOKING" newer_than:14d -label:kith-booking-done';
var AP_LB_FROM = /llogkith@gmail\.com|kithcarsinfo@gmail\.com/i;
function apLbParse(body) {
  var m = String(body || '').match(/KITH-BOOKING-START([\s\S]*?)KITH-BOOKING-END/); if (!m) return null;
  try { var b64 = m[1].replace(/[^A-Za-z0-9+\/=]/g, ''); return JSON.parse(Utilities.newBlob(Utilities.base64Decode(b64)).getDataAsString('UTF-8')); } catch (e) { return null; }
}
function apLbSide(s) { return /body|dent|scratch|scuff|bumper|paint|panel|wing|door|quarter|starlight|headliner|accident|claim/i.test(String(s || '')) ? 'bodywork' : 'mechanical'; }
function apLeadBook(b, now) {
  if (!b || !/^\d{4}-\d\d-\d\d$/.test(b.date || '')) return null;
  var reg = String(b.reg || '').toUpperCase().replace(/\s+/g, ''), phone = apIntl(b.phone || ''), at = new Date(now);
  var jobId = apOpenJobFor({ reg: reg, email: b.email || '', phone: phone }) || ('JLB' + String(b.ref || phone || reg || now).replace(/[^A-Za-z0-9]/g, '')).slice(0, 40);
  var price = String(b.price || '').replace(/[^\d.]/g, ''), time = /^\d\d:\d\d$/.test(b.time || '') ? b.time : '';
  var veh = String(b.vehicle || '').replace(/^\d{4}\s+/, '').trim().split(/\s+/);
  var note = '📅 Logan booked this in on the Leads Breakdown for ' + apLondon(new Date(b.date + 'T12:00:00Z'), 'EEE d MMM') + (time ? ' at ' + time : '') +
    (b.job || b.service ? ' · ' + apOneLine(b.job || b.service, 120) : '') + (price ? ' · agreed £' + price + (b.pay === 'cash' ? ' cash' : ' + VAT') : '') +
    (b.notes ? ' · notes: ' + apOneLine(b.notes, 160) : '');
  var res = null;
  apCasRow(jobId, function (job) {
    var j = job || { id: jobId, reg: reg, name: String(b.name || ''), phone: phone, email: String(b.email || ''),
      make: veh[0] || '', model: veh.slice(1).join(' '), work: String(b.job || b.service || ''), source: 'Website',
      sourceDetail: 'Leads Breakdown', leadRef: String(b.ref || ''), by: 'Logan (Leads Breakdown)', parts: [], payments: [],
      createdAt: at.toISOString(), log: [] };
    var busy = job && job.stage !== 'booked' && ['po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog'].concat(AP_DONE_STAGES).indexOf(job.stage) >= 0;
    if (busy) { j.log = (j.log || []).concat([{ t: apTs(at), s: '⚠️ ' + note + ' — this job is already past Booked, so the day was not changed' }]); res = { id: jobId, busy: job.stage }; return j; }
    if (!j.reg && reg) j.reg = reg; if (!j.phone && phone) j.phone = phone; if (!j.email && b.email) j.email = String(b.email); if (!j.name && b.name) j.name = String(b.name);
    if (!j.leadRef && b.ref) j.leadRef = String(b.ref);
    j.stage = 'booked'; j.stageAt = now; j.bookSide = j.bookSide || apLbSide((b.service || '') + ' ' + (b.job || ''));
    j.bookedFor = b.date; j.bookedUntil = b.date; j.bookedTime = time; j.bookUnit = j.bookUnit || 'hours'; j.bookLen = j.bookLen || '';
    j.bookedBy = 'Logan (Leads Breakdown)';
    if (price) { j.agreedPrice = price; j.agreedPay = b.pay === 'cash' ? 'cash' : 'vat'; }
    j.updatedAt = at.toISOString();
    j.log = (j.log || []).concat([{ t: apTs(at), s: note }]);
    res = { id: jobId, booked: true, isNew: !job }; return j;
  });
  return res;
}
function apStepLeadBookings(out, now) {
  if (typeof GmailApp === 'undefined') return;
  var P = PropertiesService.getScriptProperties(), last = +(P.getProperty('LEADBOOK_AT') || 0);
  if (now - last < 2 * 60e3) return; P.setProperty('LEADBOOK_AT', String(now));
  var seen = {}; try { seen = JSON.parse(P.getProperty('LEADBOOK_SEEN') || '{}'); } catch (e) {}
  var label = apSafe(function () { return GmailApp.getUserLabelByName('kith-booking-done') || GmailApp.createLabel('kith-booking-done'); }, null);
  var th = apSafe(function () { return GmailApp.search(AP_LB_Q, 0, 20); }, []) || [], n = 0;
  th.forEach(function (t) {
    var pending = false;
    t.getMessages().forEach(function (m) {
      var id = m.getId(); if (seen[id]) return;
      var b = /KITH-BOOKING-START/.test(m.getPlainBody()) && AP_LB_FROM.test(m.getFrom()) ? apLbParse(m.getPlainBody()) : null;
      if (!b) { seen[id] = now; return; }                                   // not a booking from Logan (or our own OK note)
      var r = apSafe(function () { return apLeadBook(b, now); }, null);
      if (!r) { pending = true; return; }                                   // database down: try again next run
      seen[id] = now; n++;
      apSafe(function () {
        GmailApp.sendEmail('llogkith@gmail.com', '[KITH-BOOKING-OK] ' + (b.ref || '') + ' ' + b.date + ' ' + (b.time || ''),
          (r.busy ? 'Already in the CRM past Booked (' + r.busy + ') — day not changed, note added. ' : 'On the CRM calendar: ') +
          (b.name || '') + ' · ' + (b.reg || '') + ' · ' + b.date + ' ' + (b.time || '') + '\nJob: ' + r.id, { name: 'KITH CRM' });
      });
    });
    if (label && !pending) apSafe(function () { t.addLabel(label); });
  });
  var keep = {}; Object.keys(seen).forEach(function (k) { if (now - seen[k] < 20 * 864e5) keep[k] = seen[k]; });
  P.setProperty('LEADBOOK_SEEN', JSON.stringify(keep));
  if (n) out.leadBookings = n;
}
// 23 Dec 2026 (Logan: "the texting feature should auto send too"; Twilio only "for sending quotes etc"). The Latest Leads
// Breakdown page emails each customer text Logan sends from it (tried to call / booking confirmation / photo request) to
// this inbox: subject "[KITH-TEXT] …", details as base64 JSON between KITH-TEXT-START / KITH-TEXT-END. Every minute each
// new one is texted by Twilio — the only Twilio sends allowed while TWILIO_STOPPED — and "[KITH-TEXT-OK] <ref> <kind>"
// (or "[KITH-TEXT-FAIL] … reason") goes back so the page shows it. Guards: Logan's own address only, UK mobiles only,
// sent within the last 30 min, the same text kind to the same number at most once in 30 min, 80 a day.
var AP_LT_Q = 'subject:"KITH-TEXT" newer_than:2d -label:kith-text-done';
function apLtParse(body) {
  var m = String(body || '').match(/KITH-TEXT-START([\s\S]*?)KITH-TEXT-END/); if (!m) return null;
  try { var b64 = m[1].replace(/[^A-Za-z0-9+\/=]/g, ''); return JSON.parse(Utilities.newBlob(Utilities.base64Decode(b64)).getDataAsString('UTF-8')); } catch (e) { return null; }
}
function apStepLeadTexts(out, now) {
  if (typeof GmailApp === 'undefined' || typeof sendSms !== 'function') return;
  var P = PropertiesService.getScriptProperties(), last = +(P.getProperty('LEADTEXT_AT') || 0);
  if (now - last < 50e3) return; P.setProperty('LEADTEXT_AT', String(now));
  var seen = {}, recent = {}; try { seen = JSON.parse(P.getProperty('LEADTEXT_SEEN') || '{}'); recent = JSON.parse(P.getProperty('LEADTEXT_RECENT') || '{}'); } catch (e) {}
  var dayKey = 'LEADTEXT_' + apLondon(new Date(now), 'yyyy-MM-dd'), sentToday = +(P.getProperty(dayKey) || 0), n = 0;
  var label = apSafe(function () { return GmailApp.getUserLabelByName('kith-text-done') || GmailApp.createLabel('kith-text-done'); }, null);
  var th = apSafe(function () { return GmailApp.search(AP_LT_Q, 0, 20); }, []) || [];
  var reply = function (subj, body) { apSafe(function () { GmailApp.sendEmail('llogkith@gmail.com', subj, body, { name: 'KITH CRM' }); }); };
  th.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      var id = m.getId(); if (seen[id]) return;
      var raw = m.getPlainBody();
      var b = /KITH-TEXT-START/.test(raw) && AP_LB_FROM.test(m.getFrom()) ? apLtParse(raw) : null;
      seen[id] = now;
      if (!b) return;                                                        // not from Logan / our own OK note
      var tag = (b.ref || '') + ' ' + (b.kind || 'text'), to = apIntl(b.to || ''), text = String(b.text || '').trim();
      var fail = function (why) { reply('[KITH-TEXT-FAIL] ' + tag, 'Not texted: ' + why); };
      if (now - m.getDate().getTime() > 30 * 60e3) return fail('the request is over 30 minutes old');
      if (!/^447\d{9}$/.test(to)) return fail('not a UK mobile number');
      if (!text || text.length > 640) return fail('message empty or too long');
      var key = (b.kind || 'text') + ':' + to;
      if (recent[key] && now - recent[key] < 30 * 60e3) return fail('the same text went to this number in the last 30 minutes');
      if (sentToday >= 80) return fail('80 texts already sent today');
      var r = apSafe(function () { return sendSms({ to: to, text: text, allowWhenStopped: true }); }, null) || { ok: false, error: 'send failed' };
      if (r.ok) { recent[key] = now; sentToday++; n++; reply('[KITH-TEXT-OK] ' + tag, 'Texted +' + to + ' (' + (r.id || '') + '):\n\n' + text); }
      else fail(String(r.error || 'Twilio refused it'));
    });
    if (label) apSafe(function () { t.addLabel(label); });
  });
  var keepS = {}, keepR = {};
  Object.keys(seen).forEach(function (k) { if (now - seen[k] < 4 * 864e5) keepS[k] = seen[k]; });
  Object.keys(recent).forEach(function (k) { if (now - recent[k] < 864e5) keepR[k] = recent[k]; });
  P.setProperty('LEADTEXT_SEEN', JSON.stringify(keepS)); P.setProperty('LEADTEXT_RECENT', JSON.stringify(keepR)); P.setProperty(dayKey, String(sentToday));
  if (n) out.leadTexts = n;
}
// 7 Dec 2026: Sarah answered a call nobody picked up (relay voiceCall) and took a message → the team is told what they
// said, and it goes on the Missed calls list (texted: Sarah replies in the chat herself).
function apStepVoicemails(out, now) {
  var P = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock(), vm = [];
  try { lock.waitLock(5000); } catch (e) { return; }
  try { vm = JSON.parse(P.getProperty('VOICEMAILS') || '[]'); if (vm.length) P.setProperty('VOICEMAILS', '[]'); } catch (e) { vm = []; } finally { lock.releaseLock(); }
  if (!vm.length) return;
  var leads = (apGetRow('__leads__').data || {}).leads || [], byNum = {}, msgs = [];
  leads.forEach(function (l) { var n = l && apIntl(l.phone); if (n) byNum[n] = l; });
  vm.forEach(function (v, i) {
    var n = apIntl(v.from), l = byNum[n], who = (l && l.name ? l.name + ' · ' : '') + '+' + n;
    var note = '📞 Sarah answered a call nobody picked up — ' + who + ' at ' + apLondon(new Date(v.t), 'HH:mm') + ':\n"' + apOneLine(v.words, 250) + '"\nShe\'s replying to them in the chat. Ring back if it needs a person.';
    ['adviser', 'director'].forEach(function (role) { (AP_STAFF_BY_ROLE[role] || []).filter(function (s) { return s.wa && (role === 'adviser' || s.name === 'Logan'); }).forEach(function (s, k) {
      msgs.push(apMsg({ kind: 'staff_ping', leadId: l ? l.id : '', phone: s.wa, route: ['whatsapp'], idSuffix: '-vm' + role + k + i + v.t, text: note })); }); });
  });
  if (msgs.length) apQueue(msgs);
  apSafe(function () { apCasRow('__missed__', function (d) { d = d || {}; var L = d.list || [];
    vm.forEach(function (v) { var n = apIntl(v.from), l = byNum[n]; L.push({ id: 'VM' + v.t + n, num: n, t: v.t, name: (l && l.name) || '', leadId: l ? l.id : '', texted: true, voicemail: v.words, status: 'call' }); });
    d.list = L.slice(-300); return d; }); });
  out.voicemails = vm.length;
}
function apStepMissedCalls(out, now) {
  var P = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock(), calls = [];
  try { lock.waitLock(5000); } catch (e) { return; }
  try { calls = JSON.parse(P.getProperty('MISSED_CALLS') || '[]'); if (calls.length) P.setProperty('MISSED_CALLS', '[]'); } catch (e) { calls = []; }
  finally { lock.releaseLock(); }
  if (!calls.length) return;
  var leads = (apGetRow('__leads__').data || {}).leads || [], recent = {};
  calls.forEach(function (c) { var n = apIntl(c.from), k = P.getProperty('MC_' + n); if (k && now - (+k) < 2 * 3600e3) recent[n] = 1; });
  var msgs = [], plan = apMissedPlan(calls, leads, now, recent);
  plan.forEach(function (p, i) {
    var who = (p.lead && p.lead.name ? p.lead.name + ' · ' : '') + '+' + p.num, at = apLondon(new Date(p.t), 'HH:mm');
    if (p.text) {
      P.setProperty('MC_' + p.num, String(now));
      msgs.push(apMsg({ kind: 'missed_call', leadId: p.lead ? p.lead.id : '', phone: p.num, route: apSmsReady() ? ['sms'] : ['whatsapp'], idSuffix: '-mc' + i + p.num, text: AP_MISSED_TEXT + ' — Sarah, KITH Cars' }));
    }
    var note = '📞 Missed call from ' + who + ' at ' + at + (p.text ? ' — Sarah has texted them. Ring back if you can.' : ' — please ring them back' + (/^447/.test(p.num) ? '.' : ' (not a mobile, so no text went).'));
    ['adviser', 'director'].forEach(function (role) { (AP_STAFF_BY_ROLE[role] || []).filter(function (s) { return s.wa && (role === 'adviser' || s.name === 'Logan'); }).forEach(function (s, k) {
      msgs.push(apMsg({ kind: 'staff_ping', leadId: p.lead ? p.lead.id : '', phone: s.wa, route: ['whatsapp'], idSuffix: '-mcs' + role + k + i + p.num, text: note })); }); });
  });
  if (msgs.length) apQueue(msgs);
  // 5 Dec 2026 (Logan: missed calls "must be sent to us … or into the sales CRM"): every missed call is listed in the
  // __missed__ row, which crm.html shows at the top of "To call" until someone rings them back.
  apSafe(function () { apCasRow('__missed__', function (d) { d = d || {}; var L = d.list || [];
    plan.forEach(function (p) { L.push({ id: 'MC' + p.t + p.num, num: p.num, t: p.t, name: (p.lead && p.lead.name) || '', leadId: p.lead ? p.lead.id : '', texted: !!p.text, status: 'call' }); });
    d.list = L.slice(-300); return d; }); });
  out.missedCalls = plan.length;
}
// A customer replies "WIN <code>" from spin.html → checked against their job(s), Logan told to send the £10 Amazon voucher,
// the customer thanked. Once per number + code (Script Property).
function apSpinResult(jobId) { var s = String(jobId || '') + '|kith-spin-1', h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return { win: h % 10 === 0, code: 'K' + h.toString(36).toUpperCase().slice(0, 6) }; }
// 7 Dec 2026 (Logan: "Sarah's prices" — check her ranges against what we actually charged). Joseph keeps a table
// (row __pricecheck__): for each kind of job, how the final invoice compared with the middle of the range Sarah sent.
// When a kind has 4+ finished jobs and we've ended up charging 15%+ more or less than her range on average, Sarah's
// next range for that kind is moved by that much (capped ±40%), and the job notes that it was adjusted.
var AP_PRICE_CATS = [['MOT', /\bmot\b/i], ['service', /servic|oil change/i], ['brakes', /brake|pads?\b|discs?\b|calipers?/i], ['clutch', /clutch|flywheel/i],
  ['timing belt', /timing (belt|chain)|cam ?belt|water pump/i], ['suspension', /suspension|shock|spring|arm|bush|drop link|ball joint/i],
  ['exhaust', /exhaust|dpf|catalytic|\bcat\b|silencer/i], ['tyres', /tyre|tire|puncture|alignment|tracking/i], ['diagnostic', /diagnos|warning light|eml|engine light|fault code/i],
  ['aircon', /air ?con|a\/c|regas/i], ['battery/electrics', /battery|alternator|starter|electric/i], ['bumper', /bumper/i], ['scratch/dent', /scratch|dent|scuff|paint/i],
  ['wheels', /alloy|wheel refurb|kerb/i], ['bodywork', /panel|door|wing|bonnet|respray|accident|body/i]];
function apPriceCat(text) { var t = String(text || ''); for (var i = 0; i < AP_PRICE_CATS.length; i++) if (AP_PRICE_CATS[i][1].test(t)) return AP_PRICE_CATS[i][0]; return 'other'; }
function apPriceAdjust(what, lo, hi) {
  var cat = apPriceCat(what), tab = apSafe(function () { return (apGetRow('__pricecheck__').data || {}).cats || {}; }, {}) || {}, c = tab[cat];
  if (!c || c.n < 4 || !c.ratio || cat === 'other' || Math.abs(c.ratio - 1) < 0.15) return { lo: lo, hi: hi, cat: cat };
  var k = Math.max(0.6, Math.min(1.4, c.ratio));
  return { lo: Math.round(lo * k), hi: Math.round(hi * k), cat: cat, k: Math.round(k * 100) / 100, n: c.n };
}
// 7 Dec 2026 (Logan: "make them smarter … Sarah knows the customer"). Before Sarah replies she gets this customer's
// file from the CRM: every car and visit on their number (or the reg they gave) — date, car, work, total, paid or
// owing, any complaint/comeback — plus the job that's open now and its stage. Cached 10 min per number.
var AP_HIST_COMPLAINT_RE = /complain|unhappy|not happy|comeback|come back with|warranty|refund|dispute/i;
// 7 Dec 2026 (Logan: "shared memory between the three"). One reading of a customer's past jobs that Sarah, Joseph and
// Aisha all use: slow payer (paid 21+ days after the invoice, owing 30+ days, or chased by Aisha 3+ times), came back
// with a problem (comeback / warranty / complaint), loyal (3+ jobs paid with no problems).
function apCustFlags(jobs, now) {
  var f = { slow: 0, comeback: 0, paidJobs: 0, owed: 0 };
  (jobs || []).forEach(function (j) {
    if (!j || j.stage === 'lost') return;
    var inv = Date.parse(String(j.invoicedAt || '').replace(',', '')) || 0, paidAt = Date.parse(String(j.paidAt || '').replace(',', '')) || 0;
    var tot = parseFloat(j.quote) || parseFloat(j.finalEst) || 0, paid = (j.payments || []).reduce(function (a, p) { return a + (parseFloat(p && (p.amount != null ? p.amount : p.amt)) || 0); }, 0);
    var isPaid = j.paid || /^paid/i.test(String(j.payStatus || ''));
    if (isPaid) f.paidJobs++;
    if (inv && paidAt && paidAt - inv > 21 * 864e5) f.slow++;
    if (inv && !isPaid && tot - paid > 0.5) { f.owed += tot - paid; if (now - inv > 30 * 864e5) f.slow++; }
    if ((((j.mgr || {}).chases) || []).filter(function (c) { return c && c.agent === 'Aisha'; }).length >= 3) f.slow++;   // Aisha chased them 3+ times
    if (j.comeback || j.comebackNoCharge || j.warrantyClaim || AP_HIST_COMPLAINT_RE.test([j.notes, j.payNotes].join(' '))) f.comeback++;
  });
  f.loyal = f.paidJobs >= 3 && !f.slow && !f.comeback;
  f.lines = [];
  if (f.slow) f.lines.push('⚠ SLOW PAYER on past jobs — always take the deposit before booking; never offer "pay on collection" or credit');
  if (f.comeback) f.lines.push('⚠ Came back with a problem before — extra care: listen, don\'t argue, and hand to the team if they sound unhappy');
  if (f.loyal) f.lines.push('⭐ Loyal customer (' + f.paidJobs + ' jobs paid) — thank them for coming back');
  return f;
}
function apCustomerHistory(l, now) {
  var num = apIntl(l.phone || ''), last = num.slice(-10), reg = String(l.reg || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (last.length < 9 && reg.length < 4) return '';
  var C = CacheService.getScriptCache(), ck = 'HIST_' + last + '_' + reg, hit = C.get(ck); if (hit != null) return hit;
  var ors = []; if (last.length >= 9) ors.push('data->>phone.ilike.*' + last + '*', 'data->>waNumber.ilike.*' + last + '*'); if (reg.length >= 4) ors.push('data->>reg.ilike.' + reg);
  var r = apSb('jobs?select=id,data&or=(' + ors.join(',') + ')&order=id.desc&limit=25');
  var jobs = (r && r.code < 300 && Array.isArray(r.data) ? r.data : []).map(function (x) { var j = x.data || {}; j.id = j.id || x.id; return j; })
    .filter(function (j) { return j && !j.mergedInto && !j.deleted && String(j.id).indexOf('__') !== 0; });
  var gbp = function (n) { return '£' + (Math.round(n * 100) / 100).toFixed(2); };
  var when = function (j) { var t = Date.parse(j.invoicedAt || '') || Date.parse(j.bookedFor || '') || Date.parse(j.createdAt || '') || 0;
    if (!t) { var m = String(j.invoicedAt || j.createdAt || '').match(/^(\d{1,2} [A-Za-z]{3} \d{4})/); if (m) return m[1]; return ''; } return apLondon(new Date(t), 'd MMM yyyy'); };
  var lines = jobs.slice(0, 12).map(function (j) {
    var tot = parseFloat(j.quote) || parseFloat(j.finalEst) || 0;
    var paid = (j.payments || []).reduce(function (a, p) { return a + (parseFloat(p && (p.amount != null ? p.amount : p.amt)) || 0); }, 0);
    var done = /^(done|accounts|receivable|review|followup|aftercare|paid)$/.test(j.stage), lost = j.stage === 'lost';
    var money = !tot ? '' : (j.paid || /^paid/i.test(String(j.payStatus || ''))) ? ' · ' + gbp(tot) + ' inc VAT, paid' :
      done ? ' · ' + gbp(tot) + ' inc VAT, OWES ' + gbp(Math.max(0, tot - paid)) : ' · quoted ' + gbp(tot) + ' inc VAT';
    var flag = AP_HIST_COMPLAINT_RE.test([j.notes, j.payNotes, (j.log || []).slice(-6).map(function (x) { return x && x.s; }).join(' ')].join(' ')) || j.comeback || j.comebackNoCharge ? ' · ⚠ complaint/comeback on file' : '';
    return '- ' + (when(j) || '?') + ' · ' + [j.year, j.make, j.model].filter(Boolean).join(' ') + (j.reg ? ' ' + String(j.reg).toUpperCase() : '') + ' · ' +
      apOneLine(j.work || j.what || j.desc || '', 70) + money + ' · ' + (lost ? 'did not go ahead' : done ? 'done' : 'OPEN NOW (' + j.stage + (j.bookedFor ? ', booked ' + j.bookedFor : '') + ')') + flag;
  });
  var fl = apCustFlags(jobs, now);
  var out = lines.length ? (fl.lines.length ? fl.lines.join('\n') + '\n' : '') + lines.length + ' job' + (lines.length > 1 ? 's' : '') + ' on their number/reg (newest first):\n' + lines.join('\n') : '';
  apSafe(function () { C.put(ck, out, 600); });
  return out;
}
function apStepSpinWins(out, now) {
  var leads = (apGetRow('__leads__').data || {}).leads || [], P = PropertiesService.getScriptProperties(), msgs = [];
  leads.forEach(function (l) {
    if (!l || l.deleted || apIsStaff(l.phone)) return;
    (l.messages || []).forEach(function (m) {
      if (!m || m.dir !== 'in' || (m.t || 0) < now - 2 * 864e5) return;
      var mm = String(m.text || '').match(/\bWIN\s*(K[A-Z0-9]{3,6})\b/i); if (!mm) return;
      var code = mm[1].toUpperCase(), num = apIntl(l.phone), key = 'SPIN_' + num + '_' + code;
      if (P.getProperty(key)) return; P.setProperty(key, '1');
      var last = num.slice(-10), ids = [l.jobId, l.returningJobId].filter(Boolean);
      var r = apSb('jobs?select=id,reg:data->>reg,name:data->>name&or=(data->>phone.ilike.*' + last + '*,data->>waNumber.ilike.*' + last + '*)&limit=30');
      if (r.code < 300 && Array.isArray(r.data)) r.data.forEach(function (x) { ids.push(x.id); });
      var hit = ids.filter(function (id) { var s = apSpinResult(id); return s.win && s.code === code; })[0];
      var who = (l.name || 'Customer') + ' · ' + num;
      // 5 Dec: logged on the winning job so referrals.html can show claimed / voucher sent
      if (hit) apSafe(function () { apCasJob(hit, function (x) { if (x.spinClaimedAt) return null; x.spinClaimedAt = apTs(); x.log = (x.log || []).concat([{ t: apTs(), s: '🎁 Spin win claimed (code ' + code + ') — Logan to send the £10 voucher' }]); return x; }); });
      (AP_STAFF_BY_ROLE.director || []).filter(function (p) { return p.wa; }).forEach(function (p, i) {
        msgs.push(apMsg({ kind: 'staff_ping', leadId: l.id, jobId: hit || '', phone: p.wa, route: ['whatsapp'], idSuffix: '-spin' + i + code,
          text: hit ? '🎁 Spin winner — ' + who + ' (job ' + hit + ', code ' + code + ' checked ✓). Please send them a £10 Amazon voucher.'
                    : '⚠️ ' + who + ' sent spin code ' + code + ' but it doesn\'t match a winning job on their number — no voucher unless you say so.' })); });
      msgs.push(apMsg({ kind: 'payment_ack', leadId: l.id, jobId: hit || '', phone: l.phone, route: ['whatsapp', 'sms'], idSuffix: '-spina' + code,
        text: hit ? 'Congratulations ' + (apFirst(l.name) || '') + '! 🎉 Your £10 Amazon voucher is on its way — Logan will send it over shortly. — Sarah, KITH Cars'
                  : 'Thanks! I\'ve passed your code to the team to check. — Sarah, KITH Cars' }));
      out.spinWins = (out.spinWins || 0) + 1;
    });
  });
  if (msgs.length) apQueue(msgs);
}
function apStepAgent(out, now) {
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  _apThreads = apThreadsByPhone(leads);
  var todo = leads.filter(function (l) { return !apAgentWhyNot(l, now); }).slice(0, AP_LIMIT.agent);
  if (!todo.length) return;
  var test = apMode() !== 'on' || (!apWhatsAppReady() && !apSmsReady());
  var newMsgs = [], patches = {};

  todo.forEach(function (l) {
    var hash = apTriageHash(l);
    var a = l.agent || {};
    var plan = { hash: hash, msgs: [], thread: [], agent: {}, fields: {} };

    var lastIn = apLastIn(l);
    if (apIsStopReply(l)) {
      plan.agent = { optedOut: new Date().toISOString() };
    } else if (lastIn && AP_NOISE_RE.test(String(lastIn.text || ''))) {
      // a deleted/edited message or an emoji reaction — nothing to say
    } else if ((a.replies || 0) >= AP_AGENT_MAX_REPLIES && !a.handedOverAt) {
      apAgentHandover(l, plan, { to: 'adviser', reason: 'long chat — over ' + AP_AGENT_MAX_REPLIES + ' AI replies', summary: apOneLine(l.what || '', 200), priority: 'normal' });
    } else {
      var r = apPost(apFn('adviser'), {
        now: apTs(),
        lead: { name: apGreetName(l), phone: l.phone || '', reg: l.reg || '', vehicle: [l.year, l.make, l.model].filter(Boolean).join(' '),
                what: l.what || '', returning: !!l.returningJobId,
                range_sent: a.rangeSent || apSafe(function () { var rg = apSarahRouted(l) && apLeadRange(l); return rg ? '£' + apExRange(rg.lo, rg.hi).lo + '–£' + apExRange(rg.lo, rg.hi).hi + ' + VAT (shown on the website)' : ''; }, ''),
                came_from: l.channel || '',
                handed_over: !!a.handedOverAt, handover_reason: (a.handover && a.handover.reason) || '',
                free_days: apSafe(function () { return apFreeDays('mechanical', 6, now, l.jobId); }, []),
                on_way: apOnWayReply(l, now),
                has_photos: (l.messages || []).some(function (m) { return m && m.dir === 'in' && (m.mediaType || /^\[?(📷|photo|image|video)/i.test(String(m.text || ''))); }) || !!l.photos,
                with_team: a.handover ? (a.handover.to || '') : '',
                house_rules: apHouseRules('sarah'),
                history: apSafe(function () { return apCustomerHistory(l, now); }, '') },   // 7 Dec: Sarah knows the customer   // 4 Dec 2026: rules Logan/Sudha taught (row __lessons__)
        // person: a KITH person wrote it (phone app, inbox, CRM) — not Sarah or an automatic message
        messages: apThread(l).slice(-20).map(function (m) { return { dir: m.dir, text: m.text, person: m.dir === 'out' && (!!m.fromPhone || apStaffSent(m)) }; })
      });
      if (!r.ok) {
        var errs = (a.hash === 'err:' + hash ? (a.errors || 0) : 0) + 1;
        out.notes.push('adviser failed for ' + l.id + ': ' + r.error);
        plan.agent = errs >= AP_AGENT_MAX_ERRORS ? { fallback: hash, errors: errs, lastError: r.error } : { errors: errs, lastError: r.error, hashErr: 'err:' + hash };
        plan.failed = true;
      } else {
        var d = r.data, reply = String(d.reply || '').trim();
        plan.fields = d.fields || {};
        // 26 Dec 2026 (Logan): the website form first — the link replaces the price range, booking and estimator handover
        var fun = reply ? apSafe(function () { return apFunnelReply(l, d, a, leads, now); }, null) : null;
        if (fun) {
          reply = fun.text; d.wants_range = false; d.booking = null; d.handover = fun.handover; delete d.reply_en;
          if (fun.declined && !test) plan.agent.declinedAt = new Date(now).toISOString(), plan.agent.declined = fun.declined;
          if (fun.url && !test) { plan.agent.linkCount = fun.count; plan.agent.linkPage = fun.page; if (apCanReachNow(l)) plan.link = plan.agent.linkSentAt = a.linkSentAt || new Date(now).toISOString(); }
        }
        if (reply && d.wants_range) {
          var reg = plan.fields.reg || l.reg || '';
          var veh = [l.year, l.make, l.model].filter(Boolean).join(' ') || reg;
          var b = apBrain({ customer_type: 'retail', vehicle: veh, reg: reg, complaint: d.job_for_range || plan.fields.what || l.what || '' });
          var lo = b.ok && b.data.total_range && Math.round(b.data.total_range.lo);
          var hi = b.ok && b.data.total_range && Math.round(b.data.total_range.hi);
          var adj = lo && hi ? apSafe(function () { return apPriceAdjust(d.job_for_range || plan.fields.what || l.what || '', lo, hi); }, null) : null;   // 7 Dec: learnt from real invoices
          if (adj && adj.k) { lo = adj.lo; hi = adj.hi; }
          if (lo && hi && !(b.data && b.data.safety_concern)) {
            var ex = apExRange(lo, hi);                              // customers always hear it ex VAT
            reply = reply.replace(/\{\{RANGE\}\}/g, '£' + ex.lo + '–£' + ex.hi + ' + VAT')
              .replace(/\+ VAT,?\s*\(?(inc|incl|including)\.?\s+VAT\)?/gi, '+ VAT').replace(/\+ VAT\s*\+ VAT/gi, '+ VAT');
            plan.agent.rangeSent = '£' + lo + '–£' + hi; plan.agent.rangeAt = new Date().toISOString();
            plan.agent.brain = { lo: lo, hi: hi, conf: b.data.confidence || 'low', sop: b.data.sop_version || null, cat: adj ? adj.cat : '', adj: adj && adj.k ? adj.k : null };
          } else {
            // No safe figure — don't guess. A person picks it up.
            reply = 'Thanks' + (l.name || plan.fields.name ? ' ' + apFirst(l.name || plan.fields.name) : '') + ' — one of the team will check the exact price for you and come back to you shortly.';
            apAgentHandover(l, plan, { to: 'adviser', reason: b.ok ? (b.data && b.data.safety_concern ? 'safety concern: ' + apOneLine(b.data.safety_concern, 80) : 'the Brain gave no range') : 'Brain error',
              summary: 'Wants a price for: ' + apOneLine(d.job_for_range || l.what || '', 120) + (reg ? ' · ' + reg : ''), priority: 'normal' });
          }
        }
        reply = reply.replace(/\{\{RANGE\}\}/g, 'a price we’ll confirm');
        // 4 Dec 2026 (live, Logan: "this isn't a voice note"): photos got "Sorry, voice notes don't play on this device". Sarah
        // only talks about a voice note when the messages she's answering really have one; otherwise it's photos/files.
        if (/voice ?notes?/i.test(reply)) {
          var th0 = apThread(l), lo = -1; for (var vi = th0.length - 1; vi >= 0; vi--) if (th0[vi].dir === 'out') { lo = vi; break; }
          var newIn = th0.slice(lo + 1).filter(function (m) { return m.dir === 'in'; });
          if (!newIn.some(function (m) { return /^\s*\[audio\]|\[voice note\]|^🎤/i.test(String(m.text || '')) || m.mediaType === 'audio'; })) {
            var pics = newIn.some(function (m) { return /^\s*\[(image|video|sticker)\]/i.test(String(m.text || '')) || /^(image|video)/.test(String(m.mediaType || '')); });
            reply = 'Thanks' + (apFirst(l.name) ? ' ' + apFirst(l.name) : '') + ' — got ' + (pics ? 'the photos' : 'that') + '. I\'ve passed ' + (pics ? 'them' : 'it') + ' to the team and someone will come back to you shortly.';
            if (!d.handover) d.handover = { to: 'adviser', reason: 'sent ' + (pics ? 'photos' : 'a file') + ' — needs a person to look', summary: apOneLine(l.what || '', 200), priority: 'normal' };
          }
        }
        if (reply) {
          var m = apMsg({ kind: 'agent_reply', leadId: l.id, phone: l.phone, email: l.email, text: reply, route: apSarahRoute(l), idSuffix: '-ai' + (a.replies || 0) });
          if (m.route[0] === 'email') m.subject = 'Your enquiry with KITH Cars';
          var tm = apThreadMsg(m); tm.by = 'ai';
          // 8 Dec 2026 (item 13): Sarah answers in the customer's language — the team sees the English underneath
          if (d.reply_en && d.language && !/^english$/i.test(d.language)) {
            var en = String(d.reply_en || ''); if (plan.agent && plan.agent.brain && plan.agent.brain.lo) { var ex0 = apExRange(plan.agent.brain.lo, plan.agent.brain.hi); en = en.replace(/\{\{RANGE\}\}/g, '£' + ex0.lo + '–£' + ex0.hi + ' + VAT'); }
            if (en !== reply) tm.en = apOneLine(en, 600); tm.lang = String(d.language).slice(0, 30); plan.agent.lang = tm.lang;
            if (d.customer_en) plan.customerEn = apOneLine(d.customer_en, 600);
          }
          if (test) { tm.status = 'draft'; } else { plan.msgs.push(m); apFeed({ id: l.id, name: l.name || (plan.fields && plan.fields.name) || '', reg: l.reg || (plan.fields && plan.fields.reg) || '', want: apOneLine(d.job_for_range || (plan.fields && plan.fields.what) || l.what || '', 110), intent: d.intent || '', said: apOneLine(reply, 150), t: Date.now() }); }
          plan.thread.push(tm);
          plan.agent.replies = (a.replies || 0) + 1;
        }
        plan.agent.intent = d.intent || '';
        if (d.customer_type) plan.agent.custType = d.customer_type;
        plan.agent.lastReplyAt = new Date().toISOString();
        if (!test && d.booking && d.booking.date && !d.handover) {
          var free = apSafe(function () { return apFreeDays('mechanical', 14, now, l.jobId); }, []);
          // Calendar unreadable → any working day from today on (never leave them unbooked)
          var okDay = free.length ? free.some(function (f) { return f.date === d.booking.date; })
            : (d.booking.date >= apLondon(new Date(now), 'yyyy-MM-dd') && new Date(d.booking.date + 'T12:00:00Z').getUTCDay() !== 0);
          var regKnown = l.reg || (plan.fields && plan.fields.reg);
          if (okDay && regKnown) plan.booking = { date: d.booking.date, time: String(d.booking.time || ''), job: String(d.booking.job || ''), fixed_price: !!d.booking.fixed_price };
          else if (!regKnown && plan.thread.length) { plan.thread[plan.thread.length - 1].text = 'Lovely — what\'s the car\'s reg so I can book it in?'; delete plan.thread[plan.thread.length - 1].en; plan.msgs.forEach(function (m) { if (m.kind === 'agent_reply') m.text = m.smsText = 'Lovely — what\'s the car\'s reg so I can book it in?'; }); }
          else if (plan.thread.length) {
            var alt = 'That day\'s just been taken — I can get you in ' + free.slice(0, 3).map(function (f) { return f.label; }).join(', ') + '. Which suits?';
            plan.thread[plan.thread.length - 1].text = alt; delete plan.thread[plan.thread.length - 1].en; plan.msgs.forEach(function (m) { if (m.kind === 'agent_reply') m.text = m.smsText = alt; });
          }
        }
        if (d.handover && !plan.agent.handedOverAt) apAgentHandover(l, plan, d.handover, a);
      }
    }
    if (test) { plan.msgs = plan.msgs.filter(function (m) { return m.kind !== 'agent_reply'; }); }
    plan.agent.mode = test ? 'test' : 'on';
    if (!plan.failed) { plan.agent.hash = hash; plan.agent.errors = 0; }
    out.agent++;
    if (plan.agent.handedOverAt) out.handovers++;
    if (test) out.wouldSend += plan.thread.length;

    patches[l.id] = function (fresh) {
      var fa = fresh.agent || {};
      if (fa.paused) return fresh;                                  // staff took over meanwhile
      if (apTriageHash(fresh) !== hash && !plan.failed) return null; // a new message came in — answer that next run
      if (fa.hash === hash) return null;                            // another run already did this one
      var f = plan.fields || {};
      // A name the customer typed beats their WhatsApp profile name
      if (f.name && fresh.nameFrom !== 'customer' && apRealName(f.name)) {
        if (fresh.name && fresh.name !== f.name && !fresh.waName) fresh.waName = fresh.name;
        fresh.name = f.name; fresh.nameFrom = 'customer';
      }
      if (f.reg && !fresh.reg) fresh.reg = String(f.reg).toUpperCase();
      if (f.what && !fresh.what) fresh.what = f.what;
      var na = {}; Object.keys(fa).forEach(function (k) { na[k] = fa[k]; });
      Object.keys(plan.agent).forEach(function (k) { na[k] = plan.agent[k]; });
      if (plan.failed && plan.agent.hashErr) { na.hash = plan.agent.hashErr; delete na.hashErr; }
      if (na.fallback && fresh.triage) delete fresh.triage.text_hash;   // let the normal triage reply happen
      if (plan.crm && plan.crm.isNew && !fresh.jobId) { fresh.jobId = plan.crm.jobId; fresh.state = 'job'; fresh.jobAt = apTs(); fresh.jobBy = 'AI adviser'; }
      fresh.agent = na;
      var have = {}; (fresh.messages || []).forEach(function (x) { if (x && x.msgId) have[x.msgId] = 1; });
      if (plan.customerEn) { for (var ci = (fresh.messages || []).length - 1; ci >= 0; ci--) { var cm = fresh.messages[ci]; if (cm && cm.dir === 'in') { if (!cm.en) { cm = fresh.messages[ci] = JSON.parse(JSON.stringify(cm)); cm.en = plan.customerEn; } break; } } }
      fresh.messages = (fresh.messages || []).concat(plan.thread.filter(function (x) { return !have[x.msgId]; })).slice(-100);
      return fresh;
    };
    patches[l.id].msgs = plan.msgs;
    patches[l.id].crm = plan.crm || null;
    patches[l.id].booking = plan.booking || null;
    patches[l.id].link = plan.link ? { at: plan.link, page: plan.agent.linkPage } : null;
    patches[l.id].lead = l; patches[l.id].fields = plan.fields || {}; patches[l.id].agent = plan.agent;
  });

  var applied = {};
  apCasRow('__leads__', function (data) {
    applied = {};
    data = data || {}; data.leads = (data.leads || []).map(function (x) {
      if (!x || !patches[x.id]) return x;
      var y = patches[x.id](JSON.parse(JSON.stringify(x)));
      if (!y) return x;
      applied[x.id] = 1;
      return y;
    });
    return data;
  });
  Object.keys(applied).forEach(function (id) { newMsgs = newMsgs.concat(patches[id].msgs || []); });
  Object.keys(applied).forEach(function (id) {
    var p = patches[id], bk = p.booking; if (!bk) return;
    try {
      var job = apAgentBook(p.lead, bk, p.fields, p.agent);
      if (!job || job === 'busy') { out.notes.push('booking skipped for ' + id + ' (job already in the workshop)'); return; }
      out.booked = (out.booked || 0) + 1;
      apCasRow('__leads__', function (data) {
        data.leads = (data.leads || []).map(function (x) { if (x && x.id === id && !x.jobId) { x = JSON.parse(JSON.stringify(x)); x.jobId = job.id; x.state = 'job'; x.jobAt = apTs(); x.jobBy = 'Sarah (AI)'; } return x; });
        return data;
      });
      var when = apLondon(new Date(bk.date + 'T12:00:00Z'), 'EEE d MMM') + (bk.time ? ' at ' + apNiceTime(bk.time) : '');
      var extra = [];
      // 6 Dec 2026 (Logan: "once it's booked in, send it to me saying booked in") — directors too, not just advisers
      var seenBk = {};
      (AP_STAFF_BY_ROLE.adviser || []).concat(AP_STAFF_BY_ROLE.director || []).filter(function (s) { if (!s.wa || seenBk[s.wa]) return false; seenBk[s.wa] = 1; return true; }).forEach(function (s, i) {
        extra.push(apMsg({ kind: 'staff_ping', leadId: id, jobId: job.id, phone: s.wa, route: ['whatsapp'], idSuffix: '-bk' + i,
          text: '📅 Sarah booked ' + (job.name || 'a customer') + ' · ' + (job.reg || '') + ' · ' + when + '\n' + apOneLine(bk.job || job.work, 120) +
            (bk.fixed_price ? '' : '\nExact price still to confirm') + '\nDeposit, if due, still to take.' }));
      });
      // The evening-before reminder comes from apStepReminders (every calendar car)
      if (extra.length) apQueue(extra);
    } catch (e) { out.notes.push('booking failed for ' + id + ': ' + e.message); }
  });
  // Sarah sent the website link → the job says so, and joins the 30-minute call pile if they don't fill it in
  Object.keys(applied).forEach(function (id) {
    var p = patches[id], jid = p.lead && p.lead.jobId; if (!p.link || !jid) return;
    apSafe(function () { apCasJob(jid, function (x) {
      if (x.formDoneAt) return null;
      x.linkSentAt = x.linkSentAt || p.link.at;
      x.log = (x.log || []).concat([{ t: apTs(), s: '🔗 Website form sent by Sarah (' + p.link.page + ')' }]); return x; }); });
  });
  // A customer already on a job: Sarah's retail / trade call fills a blank customer type
  Object.keys(applied).forEach(function (id) {
    var p = patches[id], jid = p.lead && p.lead.jobId;
    if (!jid || !p.agent) return;
    apSafe(function () { apCasJob(jid, function (x) {
      var a = p.agent.custType ? apSetCustType(x, p.agent) : false;
      var b = apCarryRange(x, apLeadRange(Object.assign({}, p.lead, { agent: p.agent })), 'Sarah on WhatsApp');   // her range lands on the job
      return a || b ? x : null; }); });
  });
  Object.keys(applied).forEach(function (id) {
    var p = patches[id]; if (!p.crm || p.booking) return;
    try { apAgentToCrm(p.lead, p.crm, p.fields, p.agent); out.crm = (out.crm || 0) + 1; }
    catch (e) { out.notes.push('CRM update failed for ' + id + ': ' + e.message); }
  });
  if (newMsgs.length) apQueue(newMsgs);
}

/* ============================================== 1b EVERY CUSTOMER ON THE CRM
   1 Dec 2026 (Logan): "all customers should enter the CRM straight away" — Sarah
   was chatting, pricing and chasing people who never showed on the CRM unless she
   handed them over or booked them. Now every customer enquiry, on any channel,
   becomes a CRM job at 1 · Intake (or is linked to their open job, same mobile) as
   soon as it comes in. Sarah keeps talking to them; the job carries her range and
   Joseph doesn't chase the estimators while Sarah still owns it (sarahLead).
   Out: staff, suppliers, trade contacts, "Not a job"/junk, spam/ambiguous chats
   with nothing to price, and chats older than AP_TOCRM_DAYS. */
var AP_TOCRM_DAYS = 7, AP_TOCRM_MAX = 6;
function apToCrmWhyNot(l, now) {
  if (!l || !l.id || l.deleted || l.junk || l.state === 'junk' || l.mergedInto) return 'junk/deleted';
  if (l.state === 'reply' && !l.jobId) return 'reply to our email';
  if (l.jobId) return 'already on the CRM';
  if (apIsStaff(l.phone)) return 'staff';
  if (l.quiet || apIsSupplier(l)) return 'trade contact / supplier';
  var ins = (l.messages || []).filter(function (m) { return m && m.dir === 'in' && !AP_NOISE_RE.test(String(m.text || '')); });
  var lastIn = ins.length ? Math.max.apply(null, ins.map(function (m) { return m.t || 0; })) : (l.t || 0);
  if (!lastIn || now - lastIn > AP_TOCRM_DAYS * 864e5) return 'too old';
  if (!ins.length && !l.what && !l.message_text) return 'nothing said yet';
  var t = l.triage || {}, a = l.agent || {};
  var priceable = !!(l.reg || a.rangeSent || a.custType || t.is_rapid_fire || l.make || l.what);
  // Parts / accounts / director chats (suppliers, trade admin, bills) stay out, as with Sarah's handovers
  var ho = String((a.handover && a.handover.to) || '');
  if (/^(parts|accounts|director)$/.test(ho) || /^(parts|accounts|director)$/.test(String(t.category || ''))) { if (!a.rangeSent && !(l.reg && t.is_rapid_fire)) return 'not a sales enquiry'; }
  if (t.is_ambiguous && !priceable) return 'ambiguous / spam';
  if (!t.category && !a.custType && !a.rangeSent && !l.reg && l.channel !== 'website') return 'not triaged yet';
  return '';
}
function apIsReplyToUs(l) {
  if (String(l.channel || '') !== 'email') return false;
  var t = String(l.subject || '') + '\n' + String(l.what || l.message_text || '');
  (l.msgs || l.messages || []).forEach(function (m) { if (m && m.dir !== 'out') t += '\n' + String(m.text || ''); });
  return /^\s*(re|fw|fwd)\s*:/i.test(String(l.subject || l.what || l.message_text || '')) ||
    /From:\s*Kith Cars|kithcarsinfo@gmail\.com|kithcarsacc@gmail\.com|wrote:\s*$/im.test(t);
}
function apStepToCrm(out, now) {
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  var due = leads.filter(function (l) { return !apToCrmWhyNot(l, now); }).slice(0, AP_TOCRM_MAX);
  var made = {}, replies = {};
  due.forEach(function (l) {
    try {
      var open = apOpenJobFor(l), jobId = open || 'JL' + String(l.id).replace(/[^A-Za-z0-9]/g, '');
      // 16 Dec 2026 (Logan: "this is just a response, why is it here"): a reply to OUR email ("RE: …", quoting
      // kithcarsinfo / Kith Cars Service Team) is part of a conversation, never a new job. It goes on the car's
      // open job when one is found; otherwise it stays in the inbox for a person.
      if (!open && apIsReplyToUs(l)) { replies[l.id] = 1; return; }
      var ch = String(l.channel || 'inbox'), chName = { whatsapp: 'WhatsApp', sms: 'Text', website: 'Website', email: 'Email', instagram: 'Instagram', facebook: 'Facebook', messenger: 'Facebook', tiktok: 'TikTok' }[ch] || ch;
      var reg = String(l.reg || '').toUpperCase().replace(/\s+/g, '');
      apAgentToCrm(l, { jobId: jobId, isNew: !open, reg: reg, source: chName, sarahLead: !open,
        note: open ? '💬 New ' + chName + ' enquiry from this customer — linked to this job' : '🆕 ' + chName + ' enquiry — on the CRM from the first message. Sarah is talking to them; this job follows the chat.' },
        { what: l.what || l.message_text || '' }, l.agent);
      made[l.id] = jobId;
    } catch (e) { out.notes.push('to CRM failed for ' + l.id + ': ' + e.message); }
  });
  if (!Object.keys(made).length && !Object.keys(replies).length) return;
  apCasRow('__leads__', function (data) {
    data = data || {};
    data.leads = (data.leads || []).map(function (x) {
      if (x && replies[x.id] && !x.jobId) { x = JSON.parse(JSON.stringify(x)); x.state = 'reply'; x.replyAt = apTs(); return x; }
      if (!x || !made[x.id] || x.jobId) return x;
      x = JSON.parse(JSON.stringify(x)); x.jobId = made[x.id]; x.state = 'job'; x.jobAt = apTs(); x.jobBy = 'Autopilot (every customer on the CRM)';
      return x;
    });
    return data;
  });
  out.toCrm = Object.keys(made).length;
}

// 1 Dec 2026 (Elvis/Logan): a customer who already has an open job (same mobile) gets
// the note on THAT job — Sarah never makes a second, reg-less copy of it.
function apOpenJobFor(l) {
  return apSafe(function () {
    var ok = function (id, st, merged) { return id && String(id).indexOf('__') !== 0 && !merged && st && AP_DONE_STAGES.indexOf(st) < 0 && st !== 'lost' && st !== 'junk'; };
    if (l.returningJobId) {
      var rj = apGetRow(l.returningJobId).data;
      if (rj && ok(l.returningJobId, rj.stage, rj.mergedInto || rj.deleted)) return l.returningJobId;
    }
    // 16 Dec 2026: an email reply ("RE: Estimate for DS22LSZ … OK") made a NEW job — match the reg written in the
    // message, and the email address, to the car's open job first.
    var said = String(l.reg || '') + ' ' + String(l.subject || '') + ' ' + String(l.what || l.message_text || '');
    var rm = said.toUpperCase().match(/\b([A-Z]{2}\d{2}\s?[A-Z]{3})\b/);
    var tryQ = function (q) {
      var r0 = apSb('jobs?select=id,stage:data->>stage,merged:data->>mergedInto,del:data->>deleted,up:data->>updatedAt&' + q + '&limit=20');
      if (r0.code >= 300 || !Array.isArray(r0.data)) return '';
      var h0 = r0.data.filter(function (x) { return ok(x.id, x.stage, x.merged || (x.del && x.del !== 'false')); })
        .sort(function (a, b) { return String(b.up || '').localeCompare(String(a.up || '')); })[0];
      return h0 ? h0.id : '';
    };
    if (rm) { var byReg = tryQ('data->>reg=eq.' + encodeURIComponent(rm[1].replace(/\s/g, ''))); if (byReg) return byReg; }
    var em = String(l.email || '').trim().toLowerCase();
    if (/^[^@\s,()]+@[^@\s,()]+\.[a-z]{2,}$/.test(em)) { var byEm = tryQ('data->>email=ilike.' + encodeURIComponent(em)); if (byEm) return byEm; }
    var n = apIntl(l.phone); if (!n || n.length < 10) return '';
    var last = n.slice(-10);
    var r = apSb('jobs?select=id,stage:data->>stage,merged:data->>mergedInto,del:data->>deleted,up:data->>updatedAt&or=(data->>phone.ilike.*' + last + '*,data->>waNumber.ilike.*' + last + '*)&limit=20');
    if (r.code >= 300 || !Array.isArray(r.data)) return '';
    var hit = r.data.filter(function (x) { return ok(x.id, x.stage, x.merged || (x.del && x.del !== 'false')); })
      .sort(function (a, b) { return String(b.up || '').localeCompare(String(a.up || '')); })[0];
    return hit ? hit.id : '';
  }, '');
}

// Put the handover on the CRM card. A new job is shaped like kith-bot.js leadToJob()
function apAgentToCrm(l, crm, fields, agent) {
  var now = new Date();
  apCasRow(crm.jobId, function (job) {
    var pics = apLeadPhotos(l);
    if (job) {                                             // existing job: just add the note
      job.log = (job.log || []).concat([{ t: apTs(now), s: crm.note }]);
      if (!job.reg && crm.reg) { job.reg = crm.reg; job.log.push({ t: apTs(now), s: 'Reg ' + crm.reg + ' given on WhatsApp' }); }
      var add = pics.filter(function (u) { return (job.photoLinks || []).indexOf(u) < 0; });
      if (add.length) job.photoLinks = (job.photoLinks || []).concat(add);
      if (!crm.sarahLead && crm.source == null) { job.aiHandover = { at: now.toISOString(), note: crm.note }; delete job.sarahLead; }
      apCarryRange(job, apLeadRange(Object.assign({}, l, { agent: agent || l.agent })), 'Sarah on WhatsApp');
      apSetCustType(job, agent || l.agent);
      job.updatedAt = now.toISOString();
      return job;
    }
    var src = crm.source || 'WhatsApp';
    var log = [{ t: apTs(now), s: crm.source ? 'Put on the CRM from the first ' + src + ' message (Autopilot)' : 'Taken in from WhatsApp by the AI adviser' }];
    (l.messages || []).filter(function (m) { return m.dir === 'in'; }).slice(-6).forEach(function (m) {
      log.push({ t: m.at || apTs(now), s: '💬 ' + src + ': ' + apOneLine(m.text, 200) });
    });
    if (agent && agent.rangeSent) log.push({ t: apTs(now), s: '📤 Range ' + agent.rangeSent + ' sent to the customer by the AI adviser' });
    log.push({ t: apTs(now), s: crm.note });
    if (!crm.reg) log.push({ t: apTs(now), s: '⚠ No reg yet — get it from the customer' });
    var j = { id: crm.jobId, reg: crm.reg, name: String(l.name || fields.name || ''), phone: String(l.phone || ''), email: String(l.email || ''),
      make: String(l.make || ''), model: String(l.model || ''), work: String(fields.what || l.what || ''), stage: 'intake', stageAt: now.getTime(),
      source: src, leadId: l.id, enquiredAt: l.at || '', wa: /whatsapp/i.test(src), by: crm.source ? 'Autopilot' : 'AI adviser', parts: [], payments: [], log: log,
      createdAt: now.toISOString(), updatedAt: now.toISOString() };
    if (crm.sarahLead) j.sarahLead = true; else j.aiHandover = { at: now.toISOString(), note: crm.note };
    if (pics.length) j.photoLinks = pics;
    apCarryHappy(j, l);
    apCarryRange(j, apLeadRange(Object.assign({}, l, { agent: agent || l.agent })), 'Sarah on WhatsApp');
    apSetCustType(j, agent || l.agent);
    return j;
  });
}

// 26 Dec 2026 (Logan, FLOWS.md): the website asks "Happy with this price?" and Sarah's link times — carried onto the job
// from the lead's extra.context, so the Service CRMs show the call pile and the not-happy list.
function apCarryHappy(j, l) {
  var c = (l && l.extra && l.extra.context) || {};
  if (c.happy === 'yes' || c.happy === 'no') j.happy = c.happy;
  if (c.happyReason) j.happyReason = String(c.happyReason).slice(0, 200);
  if (c.formDoneAt) j.formDoneAt = c.formDoneAt;
  if (c.linkSentAt) j.linkSentAt = c.linkSentAt;
  else if (l && l.agent && l.agent.linkSentAt) j.linkSentAt = l.agent.linkSentAt;
  return j;
}

// The customer's saved WhatsApp photos (relay v6) — shown on the CRM job card
function apLeadPhotos(l) {
  return ((l && l.messages) || []).filter(function (m) { return m && m.dir === 'in' && m.media && m.media.url && /^(image|sticker)$/.test(m.media.type || ''); })
    .map(function (m) { return m.media.url; });
}

// 30 Nov 2026 (Logan): Sarah decides retail / trade / third party from the chat —
// the jobs she makes never show "Customer type not set".
var AP_TRADE_TYPES = ['B2B / Trade', 'Fleet', 'Garage / Dealer'];
function apSetCustType(j, agent) {
  var ct = agent && agent.custType; if (!j || !ct || j.custType) return false;
  j.custType = ct; j.custTypeBy = 'Sarah (AI)';
  if (AP_TRADE_TYPES.indexOf(ct) >= 0) { j.fleetAccount = true; if (!j.payTerms) j.payTerms = '30 days'; }
  j.log = (j.log || []).concat([{ t: apTs(), s: 'Customer type set: ' + ct + ' [Sarah (AI), from the WhatsApp chat]' }]);
  return true;
}

/* ------------------------------------------- the website form (26 Dec 2026)
   Logan: "in the lead inbox, that's when Sarah must make them fill out the link through the website."
   A retail enquiry gets the link to its service's page (FLOWS.md) INSTEAD of a price range in the chat. The link carries
   the job / lead id, so what they fill in lands on that same card. Not filled in: Sarah gives the link once more with her
   next answer; after that a person rings them. Never for trade, claims, recovery (urgent), complaints or returning jobs.
   Script Property AP_FUNNEL = off → old way (range in the chat). Same pages as FUNNEL_PAGE in index.html / flows.html. */
var AP_FUNNEL_MAX = 2;
var AP_FUNNEL_RULES = [
  ['', /\b(accident|claim|non.?fault|hit (me|my)|crashed into)\b/i],
  ['price-recovery', /\b(recovery|tow(ed|ing)?|broken? ?down|stranded|jump ?start)\b/i],
  ['fleet-quote', /\bfleet\b|trade account|company (cars|vans|vehicles)|\bour (vans|cars|vehicles)\b|\b\d+ (vans|vehicles)\b/i],   // 1 Jan 2027 (Logan): business / fleet enquiries go to the fleet funnel   // 28 Dec (Logan): recovery is priced on the spot online too (urgent ones still go to a person)
  ['we-buy-your-car', /\b(sell(ing)?|buy) (you |u )?(my|our|this) (car|van|vehicle)\b/i],
  ['price-hire', /\b(hire|rent|rental)\b.{0,25}\b(van|car|vehicle)\b|\b(van|car) (hire|rental)\b/i],
  // 30 Dec 2026 (Logan): alloy REFURBS are bodywork; only NEW alloys are the cosmetic page
  ['price-bodywork', /\b(refurb\w*|scuff\w*|kerb\w*|curb\w*)\b.{0,25}\b(alloys?|wheels?|rims?)\b|\b(alloys?|wheels?|rims?)\b.{0,25}\b(refurb\w*|scuff\w*|kerb\w*|curb\w*)\b/i],
  ['price-cosmetic', /star ?light|headliner|coilover|lowering spring|lowered|body ?kit|\balloys?\b/i],   // 27 Dec 2026 (Logan): cosmetic page
  ['price-bodywork', /body ?work|\bpanel\b|bumper|\bwing\b|respray|\bpaint|\bdents?\b|\bdented\b|scratch|scuff|bonnet|tailgate/i],
  ['price-tuning', /re-?map|\bstage ?[12]\b|tuning/i],
  ['price-exhaust', /exhaust|back ?box|downpipe|de-?cat|silencer|catalytic/i],
  ['price-tyres', /\btyres?\b|\btires?\b|puncture/i],
  ['price-servicing', /\bservic(e|ing)\b|oil change/i],
  ['price-mot', /\bmot\b/i]
];
/* 28 Dec 2026 (Logan: "Sarah should be able to pick up what the job is and if we do them or not"): work KITH does NOT do.
   Sarah says so politely instead of sending a form link (and points to what we DO do where there's a near match). */
var AP_FUNNEL_NO = [
  ['wrapping', /\bwrap(s|ping|ped)?\b|vinyl/i, ''],
  ['window tinting', /\btint(s|ing|ed)?\b/i, ''],
  ['electrical work', /\b(electrical (fault|problem|issue|work)|wiring|auto ?electric(al|ian)?)\b/i, ''],
  ['DPF, AdBlue or coding work', /\bdpf\b|ad ?blue|\bcoding\b|\begr (delete|removal)\b/i, 'We do Stage 1 and Stage 2 remaps if that helps: https://www.kithcars.com/price-tuning'],
  ['repairs to bent, buckled or cracked alloys', /\b(bent|buckled|cracked|warped)\b.{0,20}\b(alloys?|wheels?|rims?)\b/i, 'We can refurbish scuffed or kerbed alloys: https://www.kithcars.com/price-bodywork'],
  ['roadside repairs', /\broad ?side (assistance|repair|fix|call ?out)\b|\bmobile mechanic\b|\bcome (out )?to (me|fix)\b/i, 'We can recover the car to us or anywhere you like, priced on the spot: https://www.kithcars.com/price-recovery'],
  ['paintless dent removal', /\bpaintless\b|\bpdr\b/i, 'We straighten the dent and paint the panel instead: https://www.kithcars.com/price-bodywork']
];
function apFunnelNo(text) {
  var t = String(text || '');
  for (var i = 0; i < AP_FUNNEL_NO.length; i++) if (AP_FUNNEL_NO[i][1].test(t)) return { label: AP_FUNNEL_NO[i][0], alt: AP_FUNNEL_NO[i][2] };
  return null;
}
function apFunnelPage(text) {
  var t = String(text || '').trim(); if (t.replace(/[^a-z]/gi, '').length < 3) return '';
  for (var i = 0; i < AP_FUNNEL_RULES.length; i++) if (AP_FUNNEL_RULES[i][1].test(t)) return AP_FUNNEL_RULES[i][0];
  return 'price-repairs';
}
function apFunnelUrl(page, l, fields) {
  var f = fields || {}, q = [], add = function (k, v) { if (v) q.push(k + '=' + encodeURIComponent(v)); };
  add('reg', String(f.reg || l.reg || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase());
  var nm = f.name || apGreetName(l); if (nm) add('name', apFirst(nm));
  add('phone', String(l.phone || '').replace(/\s/g, ''));
  add('ref', l.jobId || l.id);
  return 'https://www.kithcars.com/' + page + (q.length ? '?' + q.join('&') : '');
}
// Has this customer finished the form (on this chat, or as a website lead with the same number / email) in the last 30 days?
function apFormDone(l, leads, now) {
  var ph = apIntl(l.phone), em = String(l.email || '').toLowerCase();
  return [l].concat(leads || []).some(function (x) {
    if (!x || !(x.id === l.id || (ph && apIntl(x.phone) === ph) || (em && String(x.email || '').toLowerCase() === em))) return false;
    var t = Date.parse(((x.extra || {}).context || {}).formDoneAt || ''); return t > now - 30 * 864e5;
  });
}
// What to say instead of Sarah's own reply, or null = her reply stands. d = the adviser's answer (reply, intent, …)
function apFunnelReply(l, d, a, leads, now) {
  if (!apOn('AP_FUNNEL') || !d || a.handedOverAt || l.returningJobId || apOnWayReply(l, now)) return null;
  if (d.claim_form || (d.customer_type && !/retail/i.test(d.customer_type))) return null;
  var h = d.handover, sent = a.linkCount || 0, intent = String(d.intent || '');
  if (h && (h.to !== 'estimator' || h.priority === 'urgent')) return null;      // a person is really needed
  var buying = !!d.wants_range || !!d.booking || /^(enquiry|bodywork|go_ahead|booking)$/.test(intent);
  if (!buying && !(sent && intent === 'question')) return null;
  if (apFormDone(l, leads, now)) return null;
  // 28 Dec (Logan): "website leads don't need to be pushed back to the website — we've got all their details". Only enquiries
  // without enough details get the link.
  var cx0 = ((l.extra || {}).context) || {};
  if (/^web/i.test(String(l.channel || '')) && (cx0.flow || cx0.formDoneAt || ((l.reg || (d.fields || {}).reg) && (l.what || (d.fields || {}).what)))) return null;
  if (l.jobId && apSafe(function () { return !!(apGetRow(l.jobId).data || {}).formDoneAt; }, false)) return null;   // filled in, page closed before the inbox heard
  var f = d.fields || {}, lastIn = apLastIn(l) || {};
  var said = [d.job_for_range, f.what, l.what, lastIn.text].filter(Boolean).join(' · ');
  var no = apFunnelNo(said);
  if (no && !a.declinedAt) { var nm0 = apFirst(f.name || apGreetName(l));
    return { page: '', url: '', count: sent, declined: no.label, text: 'Hi' + (nm0 ? ' ' + nm0 : '') + ', thanks for getting in touch with KITH Cars. Sorry, we don\'t do ' + no.label + '.' + (no.alt ? ' ' + no.alt : '') + '\n\nIf there\'s anything else on the car, just reply here.', handover: null }; }
  var page = apFunnelPage(said); if (!page) return null;
  if (!f.what && !l.what && !d.job_for_range) return null;                       // nothing said about the work yet: she asks first
  if (/^\s*(hi|hiya|hello|hey|good (morning|afternoon|evening)|yo|hi there|hello there)[\s!.,]*$/i.test(String(f.what || d.job_for_range || l.what))) return null;
  var url = apFunnelUrl(page, l, f), nm = apFirst(f.name || apGreetName(l)), hi = 'Hi' + (nm ? ' ' + nm : '');
  var cant = sent && /\b((link|form|page|website|site) (is ?n.?t|does ?n.?t|not|won.?t|is broken)|can.?t (open|use|do|get)|no internet|don.?t (want|like) (the |a |to )?(fill|use|form|link)|(just|please) (call|ring|phone) me|call me)\b/i.test(String(lastIn.text || ''));
  if (cant || sent >= AP_FUNNEL_MAX) return { page: '', url: '', count: sent, text: 'No problem' + (nm ? ' ' + nm : '') + ' — I\'ll get one of the team to give you a call and sort it with you.',
    handover: { to: 'adviser', reason: cant ? 'wants a call instead of the website form' : 'sent the website form twice, not filled in', summary: 'Ring them: ' + apOneLine(d.job_for_range || f.what || l.what || '', 140), priority: 'normal' } };
  var en = !d.language || /^english$/i.test(d.language), own = String(d.reply || ''), text;
  if (!en) text = (/\{\{RANGE\}\}/.test(own) || d.booking ? '' : own + '\n\n') + url;
  else if (!sent) text = hi + ', thanks for getting in touch with KITH Cars. Pop your details in here and you\'ll see your price range straight away, and you can book your slot through the same link. It takes a couple of minutes — if you get stuck, there\'s a help button on the page:\n' + url + '\n\nAny questions, just reply here.';
  else if (intent === 'question' && own && !/\{\{RANGE\}\}/.test(own)) text = own + '\n\nYour price range is on this form when you\'re ready, and you can book through it too: ' + url;
  else text = hi + ', your price range comes up as soon as you fill this in, and you can book your slot through the same link — it takes a couple of minutes:\n' + url;
  return { page: page, url: url, count: sent + 1, text: text, handover: null };
}
// Will a message to this chat really go now? (WhatsApp is paused and Twilio stopped → no, so the link isn't marked as sent)
function apCanReachNow(l) {
  if (apSarahRoute(l)[0] === 'email') return true;
  return !(typeof waPaused === 'function' && waPaused()) || apCustSmsReady();
}

/* ------------------------------------------- the range a lead already has */
// Range fires ONCE (30 Nov 2026, Logan): the inbox bot (l.range + l.bot.rangeAt),
// triage rapid fire (l.triage.rapidFireRange) or Sarah (l.agent.brain). Whoever
// sent it, the CRM job carries it and never sends another.
function apLeadRange(l) {
  if (!l) return null;
  var t = l.triage || {}, rf = t.rapidFireRange || {}, a = l.agent || {}, r = l.range || {}, bot = l.bot || {};
  var iso = function (v) { var ms = typeof v === 'number' ? v : Date.parse(v); return isNaN(ms) ? '' : new Date(ms).toISOString(); };
  if (a.brain && a.brain.lo && a.brain.hi && a.rangeSent)
    return { lo: Math.round(a.brain.lo), hi: Math.round(a.brain.hi), at: iso(a.rangeAt || a.lastReplyAt) || new Date().toISOString(), by: 'Sarah (AI)', source: 'sarah', conf: a.brain.conf || '', sop: a.brain.sop || null };
  if (t.rapidFireSentAt && rf.lo && rf.hi)
    return { lo: Math.round(rf.lo), hi: Math.round(rf.hi), at: iso(t.rapidFireSentAt) || new Date().toISOString(), by: 'Triage AI', source: 'brain_rapid_fire', conf: t.rapidFireBrainConfidence || '', sop: t.rapidFireSopVersion || null };
  if (r.low && r.high && (bot.rangeAt || r.sentAt))
    return { lo: Math.round(r.low), hi: Math.round(r.high), at: iso(bot.rangeAt || r.sentAt) || new Date().toISOString(), by: r.by || 'Bot', source: 'inbox_bot', basis: r.basis || '' };
  return null;
}
// Put a lead's range on a job (only if the job has none yet). Returns true if it changed.
function apCarryRange(j, rg, how) {
  if (!j || !rg || j.rangeSentAt) return false;
  j.rangeLow = rg.lo; j.rangeHigh = rg.hi; j.rangeSentAt = rg.at; j.rangeSentMs = Date.parse(rg.at) || Date.now();
  j.rangeSentBy = rg.by; j.rangeSentVia = 'whatsapp'; j.rangeSource = rg.source; j.rangeCarried = true;
  if (rg.basis) j.rangeBasis = rg.basis;
  if (rg.conf) j.rangeConfidence = rg.conf;
  if (rg.sop) j.rangeSopVersion = rg.sop;
  j.log = (j.log || []).concat([{ t: apTs(), s: '📏 Range £' + rg.lo + '–£' + rg.hi + ' already sent to the customer by ' + rg.by + ' (' + (how || 'inbox') + ') — no second range; 1b is skipped, straight to the full estimate' }]);
  return true;
}
// The lead(s) behind a job: its leadId / fromLead, else the same mobile in the last 7 days
function apLeadsForJob(j, leads, now) {
  var num = apJobNumber(j);
  return (leads || []).filter(function (l) {
    return l && ((j.leadId && l.id === j.leadId) || (j.fromLead && l.id === j.fromLead) ||
      (num && apIntl(l.phone) === num && (l.t || 0) >= now - 7 * 864e5));
  });
}

/* ------------------------------------------------ Sarah books (calendar) */
// Same rules as the CRM calendar (index.html): SCHED_DAYS, __schedcap__ cars a
// day per side, a job counts on every day from bookedFor to bookedUntil while
// it isn't finished/lost. Today only if it's before 3pm.
var AP_SCHED_DAYS = { mechanical: [1, 2, 3, 4, 5, 6], bodywork: [1, 2, 3, 4, 5] };   // 0=Sun
var AP_DONE_STAGES = ['lost', 'done', 'accounts', 'receivable', 'review', 'followup'];
function apLondon(d, f) { return Utilities.formatDate(d, 'Europe/London', f); }
function apSideOf(j) {
  if (j && (j.bookSide === 'mechanical' || j.bookSide === 'bodywork')) return j.bookSide;
  if (j && (j.calSide === 'mechanical' || j.calSide === 'bodywork')) return j.calSide;
  return AP_BODY_RE.test(String((j && j.work) || '')) ? 'bodywork' : 'mechanical';
}
var _apCal = null;
function apCalendar(now) {
  if (_apCal) return _apCal;
  var from = apLondon(new Date(now - 30 * 864e5), 'yyyy-MM-dd');
  var r = apSb('jobs?select=id,stage:data->>stage,bookedFor:data->>bookedFor,bookedUntil:data->>bookedUntil,bookSide:data->>bookSide,' +
    'calSide:data->>calSide,work:data->>work,mergedInto:data->>mergedInto&data->>bookedFor=gte.' + from + '&limit=2000');
  var capRow = apGetRow('__schedcap__').data || {};
  _apCal = { jobs: Array.isArray(r.data) ? r.data : [], cap: (capRow.cap && capRow.cap.mechanical) ? capRow.cap : { mechanical: 3, bodywork: 2 } };
  return _apCal;
}
function apBookedOn(cal, side, ds, exceptId) {
  return apBookedList(cal, side, ds, exceptId).length;
}
// 30 Nov 2026: count what is really in the diary that day. A stale date left on a job
// that is still being estimated / chased (it never booked) doesn't fill the day, and a
// "booked until" more than 10 days on is a typo, not a 3-week job.
var AP_PRE_BOOK = ['intake', 'range', 'labour', 'parts', 'signoff', 'contacted', 'waiting', 'waiting2', 'later', 'ready'];
function apBookedList(cal, side, ds, exceptId) {
  var today = apLondon(new Date(), 'yyyy-MM-dd');
  return cal.jobs.filter(function (j) {
    if (!j || j.id === exceptId || !j.bookedFor || AP_DONE_STAGES.indexOf(j.stage) >= 0 || j.mergedInto) return false;
    if (apSideOf(j) !== side) return false;
    if (AP_PRE_BOOK.indexOf(j.stage) >= 0 && j.bookedFor < today) return false;   // old date, never booked
    var until = j.bookedUntil && j.bookedUntil >= j.bookedFor ? j.bookedUntil : j.bookedFor;
    var cap = apLondon(new Date(new Date(j.bookedFor + 'T12:00:00Z').getTime() + 10 * 864e5), 'yyyy-MM-dd');
    if (until > cap) until = cap;
    return j.bookedFor <= ds && until >= ds;
  });
}
// The next n working days Sarah can offer: [{ date: 'yyyy-MM-dd', label: 'Tue 1 Dec', today: bool, full: bool }]
// 1 Dec 2026 (Logan): "we can book more — Sarah needs to book as many as possible". The daily car
// limit no longer blocks a day: days under the limit come first (spreads the work), then the busier
// days — so Sarah always has days to offer. Joseph warns Logan if a day goes over its labour hours.
function apFreeDays(side, n, now, exceptId) {
  var cal = apSafe(function () { return apCalendar(now); }, null) || { jobs: [], cap: {} };
  var cap = cal.cap[side] || 99, out = [];
  var days = AP_SCHED_DAYS[side] || [1, 2, 3, 4, 5, 6];
  for (var i = 0; i < 21 && out.length < n; i++) {
    var d = new Date(now + i * 864e5), ds = apLondon(d, 'yyyy-MM-dd');
    var wd = parseInt(apLondon(d, 'u'), 10) % 7;                       // u: 1=Mon..7=Sun
    if (days.indexOf(wd) < 0) continue;
    if (i === 0 && parseInt(apLondon(d, 'H'), 10) >= 15) continue;      // too late for today
    var full = apSafe(function () { return apBookedOn(cal, side, ds, exceptId) >= cap; }, false);
    out.push({ date: ds, label: (i === 0 ? 'today, ' : i === 1 ? 'tomorrow, ' : '') + apLondon(d, 'EEE d MMM'), today: i === 0, full: full });
  }
  return out;
}
function apNiceTime(t) {
  var m = String(t || '').match(/^(\d{1,2}):(\d{2})$/); if (!m) return '';
  var h = +m[1], mm = m[2]; return (h % 12 || 12) + (mm === '00' ? '' : ':' + mm) + (h < 12 ? 'am' : 'pm');
}
// Put the booking on the CRM calendar (new job, or the customer's open job)
function apAgentBook(l, bk, fields, agent) {
  var now = new Date(), jobId = l.jobId || apOpenJobFor(l) || 'JL' + String(l.id).replace(/[^A-Za-z0-9]/g, '');
  var reg = String(l.reg || fields.reg || '').toUpperCase().replace(/\s+/g, '');
  var note = '📅 Sarah (AI) booked this in on WhatsApp for ' + apLondon(new Date(bk.date + 'T12:00:00Z'), 'EEE d MMM') +
    (bk.time ? ' at ' + apNiceTime(bk.time) : '') + ' · ' + apOneLine(bk.job || fields.what || l.what || '', 120) +
    (bk.fixed_price ? '' : ' · exact price still to confirm') + ' · deposit, if due, still to take';
  var done = null;
  apCasRow(jobId, function (job) {
    if (job && AP_DONE_STAGES.concat(['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog']).indexOf(job.stage) >= 0 && job.stage !== 'booked') { done = 'busy'; return null; }
    var j = job || { id: jobId, reg: reg, name: String(l.name || fields.name || ''), phone: String(l.phone || ''), email: String(l.email || ''),
      make: String(l.make || ''), model: String(l.model || ''), work: String(bk.job || fields.what || l.what || ''), source: 'WhatsApp', leadId: l.id,
      enquiredAt: l.at || '', wa: true, by: 'Sarah (AI)', parts: [], payments: [], createdAt: now.toISOString(),
      log: (l.messages || []).filter(function (m) { return m.dir === 'in'; }).slice(-6).map(function (m) { return { t: m.at || apTs(now), s: '💬 WhatsApp: ' + apOneLine(m.text, 200) }; }) };
    if (!j.reg && reg) j.reg = reg;
    apCarryRange(j, apLeadRange(Object.assign({}, l, { agent: agent || l.agent })), 'Sarah on WhatsApp');
    apSetCustType(j, agent || l.agent);
    j.stage = 'booked'; j.stageAt = now.getTime(); j.bookSide = 'mechanical';
    j.bookedFor = bk.date; j.bookedUntil = bk.date; j.bookedTime = bk.time || ''; j.bookUnit = 'hours'; j.bookLen = j.bookLen || '';
    j.bookedBy = 'Sarah (AI)'; j.updatedAt = now.toISOString();
    j.log = (j.log || []).concat([{ t: apTs(now), s: note }]);
    done = j; return j;
  });
  return done;
}

// Hand the chat to a person: WhatsApp ping with the AI's summary, then quiet.
function apAgentHandover(l, plan, h, prev) {
  // Already handed over and pinged recently: don't spam staff, just note it
  if (prev && prev.handedOverAt && prev.lastPingMs && Date.now() - prev.lastPingMs < AP_AGENT_REPING_MS) {
    plan.agent.handedOverAt = prev.handedOverAt;
    return;
  }
  var role = AP_STAFF_BY_ROLE[h.to] ? h.to : AP_ROLE_FALLBACK;
  var targets = (AP_STAFF_BY_ROLE[role] || []).filter(function (p) { return p.wa; });
  if (!targets.length) { role = AP_ROLE_FALLBACK; targets = AP_STAFF_BY_ROLE[role].filter(function (p) { return p.wa; }); }
  var text = (h.priority === 'urgent' ? '🚨 URGENT · ' : '') + '🤖 AI handover · ' + String(h.to || role).toUpperCase() + ' · WhatsApp\n' +
    (l.name || (plan.fields && plan.fields.name) || 'unknown') + ' · ' + [l.phone, l.reg || (plan.fields && plan.fields.reg)].filter(Boolean).join(' · ') + '\n' +
    'Why: ' + apOneLine(h.reason || 'needs a person', 120) + '\n' + apOneLine(h.summary || l.what || '', 400) +
    '\n\nReply to them from the inbox: ' + apProp('INBOX_URL', 'https://llogkith-spec.github.io/kith-crm/kith-inbox.html');
  targets.forEach(function (p, i) {
    plan.msgs.push(apMsg({ kind: 'staff_ping', leadId: l.id, phone: p.wa, text: text, route: ['whatsapp'], idSuffix: '-ho-' + i }));
  });
  plan.agent.handedOverAt = (prev && prev.handedOverAt) || new Date().toISOString();
  plan.agent.lastPingMs = Date.now();
  plan.agent.handover = { to: h.to || role, pinged: targets.map(function (p) { return p.name; }), reason: h.reason || '', summary: h.summary || '', priority: h.priority || 'normal' };
  // …and put it on the CRM: an existing job gets the note; a sales handover with
  // a reg becomes a new job at 1 · Intake (same id every time, so never twice)
  var reg = String(l.reg || (plan.fields && plan.fields.reg) || '').toUpperCase().replace(/\s+/g, '');
  // 1 Dec 2026 (Logan): every WhatsApp CUSTOMER goes into the CRM — no reg needed
  // (the job says to get it). Parts / accounts / director handovers (staff,
  // suppliers, trade admin) stay out.
  var open = !l.jobId && !apIsStaff(l.phone) ? apOpenJobFor(l) : '';
  var jobId = l.jobId || open || ((h.to === 'adviser' || h.to === 'estimator') && !apIsStaff(l.phone) ? 'JL' + String(l.id).replace(/[^A-Za-z0-9]/g, '') : '');
  if (jobId) plan.crm = { jobId: jobId, isNew: !l.jobId, reg: reg, note: '🤖 AI (WhatsApp) handed over to ' + (h.to || role) +
    (targets.length ? ' — pinged ' + targets.map(function (p) { return p.name; }).join(', ') : '') + ' · ' + apOneLine(h.reason || 'needs a person', 120) +
    (h.summary ? ' · ' + apOneLine(h.summary, 300) : '') };
}

/* ================================================================ 1 TRIAGE */
function apStepTriage(out, now) {
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  var todo = leads.filter(function (l) {
    if (!l || !l.id || l.deleted || l.noAuto) return false;           // taken in by staff / moved from the old inbox
    if (apIsStaff(l.phone)) return false;                             // staff replying to the manager, not an enquiry
    var last = apLastIn(l);
    if (!last || !(last.t >= now - apMaxAgeMs())) return false;      // nothing new in the last day
    return !(l.triage && l.triage.text_hash === apTriageHash(l));     // already triaged this text
  }).slice(0, AP_LIMIT.triage);
  if (!todo.length) return;

  var newMsgs = [];
  var patches = {};   // lead id → function that applies our result to the fresh server copy
  todo.forEach(function (l) {
    var hash = apTriageHash(l);
    var r = apPost(apFn('triage'), {
      text: apTriageText(l), channel: l.channel || 'unknown',
      sender_name: l.name || l.handle || '', sender_phone: l.phone || '',
      is_known_customer: !!l._knownCustomer,
      prev_messages: (l.messages || []).filter(Boolean).slice(-3).map(function (m) { return { dir: m.dir, text: m.text }; })   // 13 Dec stress: one blank message stopped the whole run
    });
    if (!r.ok || !r.data || r.data.error) { out.notes.push('triage failed for ' + l.id + ': ' + (r.error || (r.data && r.data.error) || r.code)); return; }
    var t = apKeepActions(l.triage, r.data);
    t.text_hash = hash;
    t.by = 'autopilot';
    var added = [];   // messages to add to the lead's thread
    apTriageActions(l, t, newMsgs, added);
    out.triaged++;
    patches[l.id] = function (fresh) {
      // keep anything a person did on the page in the meantime
      var ft = fresh.triage || {};
      if (ft.text_hash === hash) return fresh;                          // someone got there first
      fresh.triage = apKeepActions(ft, t);
      fresh.triage.text_hash = hash; fresh.triage.by = 'autopilot';
      var have = {}; (fresh.messages || []).forEach(function (m) { if (m && m.msgId) have[m.msgId] = 1; });
      fresh.messages = (fresh.messages || []).concat(added.filter(function (m) { return !have[m.msgId]; })).slice(-100);
      return fresh;
    };
  });

  // Only send for leads whose triage we actually saved — if the inbox page got
  // there first, its own messages stand and ours are dropped.
  var applied = {};
  if (Object.keys(patches).length) {
    apCasRow('__leads__', function (data) {
      applied = {};
      data = data || {}; data.leads = (data.leads || []).map(function (x) {
        if (!x || !patches[x.id]) return x;
        var before = JSON.stringify(x.triage || null);
        var y = patches[x.id](JSON.parse(JSON.stringify(x)));
        if (JSON.stringify(y.triage || null) !== before) applied[x.id] = 1;
        return y;
      });
      return data;
    });
  }
  var mine = newMsgs.filter(function (m) { return applied[m.leadId]; });
  if (mine.length) apQueue(mine);
}

// Same decisions as fireTriageActions() in kith-inbox.html
function apTriageActions(l, t, newMsgs, added) {
  if (apIsStopReply(l)) { t.optedOut = t.optedOut || new Date().toISOString(); return; }
  if (apAgentOwns(l)) return;                               // the AI adviser is talking to them
  var ag = l.agent || {};
  if ((ag.lastReplyAt || ag.handedOverAt) && !ag.fallback) return;   // Sarah spoke, then staff took it — no second voice
  if (t.is_ambiguous) return;                               // Logan's queue
  // 13 Dec 2026: a retail mechanical enquiry from the website / email / social → Sarah has the chat (no ack, no
  // separate range, no ping — she hands to the team herself when it needs a person). Even if the website already
  // showed a range: Sarah gets it and follows it up instead of the enquiry going quiet.
  if (!t.toSarahAt && !apToSarahWhyNot(l, t)) { t.toSarahAt = new Date().toISOString(); t.toSarahFrom = l.channel; return; }
  if (t.toSarahAt) return;
  var had = apLeadRange(l) || ((l.bot || {}).rangeAt ? 1 : null);   // a range already went out — never a second
  if (had && !t.rapidFireSentAt) { t.rapidFireSkippedReason = 'range already sent'; return; }
  if (t.is_rapid_fire && !t.rapidFireSentAt) {
    apRapidFire(l, t, newMsgs, added);
  } else if (!t.rapidFireSentAt && !t.ackSentAt && t.suggested_reply) {
    apAck(l, t, newMsgs, added);
  }
  if (!t.pingSentAt) apPings(l, t, newMsgs);
}
function apCanSend(l) { return !!apIntl(l.phone) || apIsEmail(l.email); }

function apAck(l, t, newMsgs, added) {
  if (!apCanSend(l)) { t.ackSkippedReason = 'no contact to send to'; return; }
  var text = t.suggested_reply, ct = [l.custType, t.customer_type].join(' ');
  if (apOn('AP_FUNNEL') && t.is_work_enquiry && !l.returningJobId && !/b2b|trade|fleet|insurance|warranty|aa\b/i.test(ct) && !apFormDone(l, [], Date.now())) {
    var pg = apFunnelPage(l.what);   // 26 Dec: the website form first
    if (pg) text = String(text).trim() + '\n\nTo see your price range and book, pop your details in here — it takes a couple of minutes:\n' + apFunnelUrl(pg, l);
  }
  var m = apMsg({ kind: 'triage_ack', leadId: l.id, phone: l.phone, email: l.email, text: text, idSuffix: '-ack' });
  newMsgs.push(m); added.push(apThreadMsg(m));
  t.ackSentAt = new Date().toISOString(); t.ackMsgId = m.id;
}

function apRapidFire(l, t, newMsgs, added) {
  if (!apCanSend(l)) { t.rapidFireSkippedReason = 'no contact to send to'; return; }
  var veh = [l.year, l.make, l.model].filter(Boolean).join(' ') || l.reg || '';
  var b = apBrain({ customer_type: 'retail', vehicle: veh, reg: l.reg || '', complaint: l.what || '' });
  var lo = b.ok && b.data.total_range && Math.round(b.data.total_range.lo);
  var hi = b.ok && b.data.total_range && Math.round(b.data.total_range.hi);
  if (!b.ok || !lo || !hi) {
    t.rapidFireSkippedReason = b.ok ? 'brain returned no range' : 'brain: ' + b.error;
    if (!t.ackSentAt && t.suggested_reply) apAck(l, t, newMsgs, added);   // they still hear from us
    return;
  }
  var name = l.name ? String(l.name).split(' ')[0] : 'there';
  var vehTxt = [l.year, l.make, l.model].filter(Boolean).join(' ') || ('your ' + (l.reg || 'vehicle'));
  var text = 'Hi ' + name + ' — thanks for your enquiry about the ' + vehTxt + '.\n\n' +
    'Based on what you\'ve described, our instant estimate is £' + apExRange(lo, hi).lo + '–£' + apExRange(lo, hi).hi + ' + VAT.\n\n' +
    'This is a range from our pricing system — the final quote is confirmed after an estimator checks everything properly. Happy to go ahead? Reply YES and we\'ll work out the exact figure.\n\n' +
    'KITH Cars · Hackbridge · 020 4629 9469';
  var m = apMsg({ kind: 'triage_rapid_fire', leadId: l.id, phone: l.phone, email: l.email, text: text, idSuffix: '-rf' });
  newMsgs.push(m); added.push(apThreadMsg(m));
  t.rapidFireSentAt = new Date().toISOString();
  t.rapidFireRange = { lo: lo, hi: hi };
  t.rapidFireBrainConfidence = b.data.confidence || 'low';
  t.rapidFireMsgId = m.id;
  t.rapidFireSopVersion = b.data.sop_version || null;
  t.brainResult = b.data;
  t.suggestedCustType = 'retail';
}

function apPings(l, t, newMsgs) {
  var roles = t.routed_to_roles && t.routed_to_roles.length ? t.routed_to_roles : [t.category];
  var seen = {}, targets = [];
  roles.forEach(function (r) { (AP_STAFF_BY_ROLE[r] || []).forEach(function (p) {
    if (!p.wa || seen[p.wa]) return; seen[p.wa] = 1; targets.push(p); }); });
  if (!targets.length) { t.pingSkippedReason = 'no staff WA numbers for role(s): ' + roles.join(','); return; }
  var prio = t.priority === 'urgent' ? '🚨 URGENT · ' : '';
  var text = prio + 'KITH inbox · ' + String(t.category || 'inbox').toUpperCase() + ' · ' + apChannelLabel(l.channel) + '\n' +
    (l.name || l.handle || 'unknown') + ' · ' + ([l.phone, l.reg].filter(Boolean).join(' · ') || 'no number') + '\n' +
    (l.what || '(see thread)') + '\n\nOpen: ' + apProp('INBOX_URL', 'https://llogkith-spec.github.io/kith-crm/kith-inbox.html');
  targets.forEach(function (p, i) {
    newMsgs.push(apMsg({ kind: 'staff_ping', leadId: l.id, phone: p.wa, text: text, route: ['whatsapp'], idSuffix: '-ping-' + i }));
  });
  t.pingSentAt = new Date().toISOString();
  t.pingSentTo = targets.map(function (p) { return p.name; });
}

/* ================================================================= 2 RANGE */
function apStepRange(out, now) {
  var res = apSb('jobs?select=id,data,updated_at&data-%3E%3Estage=in.(intake,range)&limit=500');
  if (res.code >= 300 || !Array.isArray(res.data)) { out.notes.push('could not read jobs: ' + res.code); return; }
  var leads = (apGetRow('__leads__').data || {}).leads || [];
  var mode = apMode() === 'on' && !apWhatsAppReady() ? 'test' : apMode();   // no Meta details yet: draft only
  var done = 0, noteWrites = 0;
  res.data.forEach(function (row) {
    if (done >= AP_LIMIT.range) return;
    var j = row.data || {}; j.id = j.id || row.id;
    if (!j.rangeSentAt && !j.mergedInto) {
      var rg = null; apLeadsForJob(j, leads, now).some(function (l) { rg = apLeadRange(l); return !!rg; });
      if (rg && noteWrites < 20) {
        noteWrites++;
        apCasJob(j.id, function (x) { return apCarryRange(x, rg, 'inbox') ? x : null; });
        out.carried = (out.carried || 0) + 1;
        return;
      }
    }
    if (j.fromWebsite && j.happy === 'yes' && noteWrites < 20 && !apWebYesWhyNot(j, now).replace('needs photos', '')) {   // 29 Dec: yes → final estimate
      if (j.webYesWait !== 'needs photos' || (j.photoLinks || []).length) { noteWrites++; if (apWebYesStep(j, now)) out.webYes = (out.webYes || 0) + 1; }
      return;
    }
    var whyNot = apRangeWhyNot(j, leads, now), viaSms = false;
    if ((whyNot === 'trade / B2B' || whyNot === 'phone call') && noteWrites < 20) {
      var isPhone = whyNot === 'phone call';
      noteWrites++;
      apCasJob(j.id, function (x) {
        if (x.rangeSentAt || (x.stage !== 'intake' && x.stage !== 'range')) return null;
        var nowMs = Date.now(); x.stageHistory = x.stageHistory || [];
        var last = x.stageHistory[x.stageHistory.length - 1]; if (last && !last.left) last.left = nowMs;
        x.stageHistory.push({ stage: 'labour', at: nowMs, by: 'Autopilot' });
        x.rangeSkipped = isPhone ? 'phone call' : 'B2B'; x.stage = 'labour'; x.stageAt = nowMs;
        if (!isPhone && !x.custType && !x.isB2B) { x.isB2B = true; x.custTypeBy = 'Autopilot (company email)'; }
        x.log = (x.log || []).concat([{ t: apTs(), s: (isPhone ? '📞 Phone call' : '🏢 Trade / B2B') + ' — no price range. Moved straight to 2 · Labour Estimate by the Autopilot' }]);
        return x;
      });
      out.b2bOn = (out.b2bOn || 0) + 1;
      return;
    }
    // 30 Nov 2026: no WhatsApp → the range goes by text when Twilio is set up
    if (whyNot === 'customer has no WhatsApp' && apCustSmsReady() && /^447\d{9}$/.test(apJobNumber(j))) { whyNot = ''; viaSms = true; }
    if (whyNot) {
      // Say on the job WHY it was not sent, so nobody waits for it (once per reason)
      if (!/^(closed|not at intake|range already dealt with)$/.test(whyNot) && (j.autopilotRange || {}).waiting !== whyNot && noteWrites < 10) {
        noteWrites++;
        apCasJob(j.id, function (x) {
          x.autopilotRange = Object.assign({}, x.autopilotRange || {}, { waiting: whyNot, waitingAt: apTs() });
          x.log = (x.log || []).concat([{ t: apTs(), s: '🤖 Range not sent automatically — ' + whyNot + '. Send it from the job (or call).' }]);
          return x;
        });
      }
      return;
    }
    if (mode === 'test' && j.autopilotDraft) return;          // already drafted in test mode
    done++;
    var b = apBrain({ customer_type: 'retail', vehicle: apBrainVeh(j), reg: j.reg || '', complaint: j.work || '' });
    var d = b.data || {};
    var lo = b.ok && d.total_range && Math.round(d.total_range.lo);
    var hi = b.ok && d.total_range && Math.round(d.total_range.hi);
    var why = !b.ok ? 'brain: ' + b.error
      : (!d.jobs || !d.jobs.length) ? 'the Brain could not tell what work is needed'
      : (!lo || !hi) ? 'the Brain gave no range'
      : d.safety_concern ? 'safety concern — a person should call: ' + apOneLine(d.safety_concern, 120)
      : '';
    if (why) {
      apCasJob(j.id, function (x) {
        x.autopilotRange = { skipped: why, at: apTs(), tries: ((x.autopilotRange || {}).tries || 0) + 1 };
        x.log = (x.log || []).concat([{ t: apTs(), s: '🤖 Autopilot did not send a range — ' + why }]);
        return x;
      });
      out.notes.push(j.id + ': ' + why);
      return;
    }
    var text = apRangeMsg(j, lo, hi);
    var brainAI = { total: d.total_inc_vat || 0, lo: d.total_range.lo || 0, hi: d.total_range.hi || 0, jobs: d.jobs || [],
      vehicle: d.vehicle || null, conf: d.confidence || 'low', allFirm: !!d.all_firm, usedFallback: !!d.used_ai_fallback,
      cacheStats: d.cache_stats || {}, sopVersion: d.sop_version || null, at: apTs(), ms: Date.now(), source: 'autopilot' };

    if (mode === 'test') {
      apCasJob(j.id, function (x) {
        if (x.rangeSentAt) return x;
        x.autopilotDraft = { lo: lo, hi: hi, text: text, at: apTs() };
        if (!x.brainAI) x.brainAI = brainAI;
        x.log = (x.log || []).concat([{ t: apTs(), s: '🤖 Autopilot (test mode) would send the range £' + lo + '–£' + hi + ' on WhatsApp — nothing was sent' }]);
        return x;
      });
      out.wouldSend++;
      return;
    }

    var to = apJobNumber(j);
    var r = viaSms ? apSendSms(to, text) : apSendWA(to, text, ['kith_price_range_exvat', [apFirst(j.name), String(apExRange(lo, hi).lo), String(apExRange(lo, hi).hi)]]);
    if (!r.ok && !viaSms && apCustSmsReady() && (r.permanent || /not a valid WhatsApp|131026|recipient/i.test(r.error || ''))) {
      var rs = apSendSms(to, text); if (rs.ok) { r = rs; viaSms = true; }
    }
    if (!r.ok) {
      apCasJob(j.id, function (x) {
        x.autopilotRange = { skipped: 'WhatsApp: ' + r.error, at: apTs(), tries: ((x.autopilotRange || {}).tries || 0) + 1 };
        x.log = (x.log || []).concat([{ t: apTs(), s: '⚠ Autopilot could not send the range £' + lo + '–£' + hi + ' — ' + r.error }]);
        return x;
      });
      out.failed++;
      return;
    }
    apCasJob(j.id, function (x) {
      if (x.rangeSentAt) return x;                              // a person sent one in the meantime
      var nowMs = Date.now();
      x.rangeLow = lo; x.rangeHigh = hi;
      x.rangeVia = viaSms ? 'sms' : 'whatsapp'; x.rangeSource = 'autopilot_brain';
      if (x.autopilotRange && x.autopilotRange.waiting) delete x.autopilotRange.waiting;
      x.rangeSentAt = apTs(); x.rangeSentMs = nowMs; x.rangeSentBy = 'Autopilot';
      x.rangeConfidence = d.confidence || 'low';
      if (!x.brainAI) x.brainAI = brainAI;
      x.waMsgs = (x.waMsgs || []).concat([{ id: r.id || '', kind: 'range', ms: nowMs, at: apTs(), manual: false, auto: true }]).slice(-20);
      x.log = (x.log || []).concat([{ t: apTs(), s: '💷 Price range £' + lo + '–£' + hi + ' sent on WhatsApp by the Autopilot' + (r.viaTemplate ? ' (template)' : '') + ' (Brain confidence ' + (d.confidence || 'low') + ')' }]);
      if (x.stage === 'intake') {
        x.stageHistory = x.stageHistory || [];
        var last = x.stageHistory[x.stageHistory.length - 1];
        if (last && !last.left) last.left = nowMs;
        x.stageHistory.push({ stage: 'range', at: nowMs, by: 'Autopilot' });
        x.stage = 'range'; x.stageAt = nowMs;
      }
      return x;
    });
    out.ranges++;
  });
}

// Why this job should NOT get an automatic range ('' = it should)
// When the job reached its stage: stageAt, else createdAt, else its first log line (website jobs carry only an ISO 'at').
function apJobStartMs(j) {
  var n = parseFloat(j && j.stageAt); if (n > 1e12) return n;
  var c = Date.parse((j && j.createdAt) || ''); if (c > 1e12) return c;
  var lg = (j && j.log && j.log[0]) || {}, a = Date.parse(lg.at || '') || (typeof lg.t === 'number' ? lg.t : 0);
  return a > 1e12 ? a : 0;
}
// 16 Dec 2026 (Logan: "don't let B2B be waiting at the price range"): a trade / fleet customer never gets a range —
// straight to 2 · Labour Estimate. Trade = the type says so, a fleet account, a trade source, or a company email
// address (not gmail / hotmail / icloud …) on a job with no customer type set yet.
var AP_FREE_MAIL = /@(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|btinternet|btopenworld|sky|talktalk|virginmedia|ntlworld|blueyonder|protonmail|proton|gmx|mail|zoho|tiscali|orange|plus\.net|hotmail\.co|yahoo\.co)\./i;
function apIsPhoneJob(j) {
  if (/phone\s*call|^phone$|^call$/i.test(String(j.source || '').trim())) return true;
  if (/^phone$/i.test(String(j.channel || ''))) return true;
  try { return /"channel"\s*:\s*"phone"/i.test(JSON.stringify(j.intakeAnswers || {}) + JSON.stringify(j.guidedAnswers || {})); } catch (e) { return false; }
}
function apIsTradeJob(j) {
  var ct = String(j.custType || '');
  if (j.isB2B === true || j.isB2B === 'true' || j.fleetAccount === true || j.fleetAccount === 'true') return true;
  if (/b2b|trade|fleet|dealer|garage/i.test(ct)) return true;
  if (/b2b|trade|fleet|dealer/i.test(String(j.source || ''))) return true;
  var em = String(j.email || '').trim();
  if (!ct && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(em) && !AP_FREE_MAIL.test(em) && !/kith/i.test(em)) return true;
  return false;
}
function apRangeWhyNot(j, leads, now) {
  if (!j || j.mergedInto || j.saidNo) return 'closed';
  if (j.stage !== 'intake' && j.stage !== 'range') return 'not at intake';
  if (j.rangeSentAt || j.rangeSkipped) return 'range already dealt with';
  if (j.webEstimate && j.webEstimate.lo) return 'range already dealt with';   // 26 Dec: they saw their price on the website
  // 16 Dec 2026: checked BEFORE age — a B2B job older than the range window was 'too old' and sat at 1b forever
  if (apIsTradeJob(j) && !j.isInternal && !j.isAA) return 'trade / B2B';
  // 17 Dec 2026 (Logan): a phone-call job needs no price range — straight to the labour estimate
  if (apIsPhoneJob(j)) return 'phone call';
  var ar = j.autopilotRange || {};
  if (ar.skipped && (ar.tries || 0) >= 3) return 'tried three times';
  if (ar.skipped && /safety|could not tell/.test(ar.skipped)) return 'left for a person';
  var at = apJobStartMs(j);   // 15 Dec 2026: website instant-quote jobs have no stageAt — they were all 'too old'
  if (!at || now - at > apMaxAgeMs()) return 'too old';
  if (!String(j.work || '').trim()) return 'no work description';
  // Customer types that never get a rapid fire range
  var ct = String(j.custType || '');
  if (j.isInternal) return 'internal';
  if (j.isAA || /^aa/i.test(ct)) return 'AA';
  if (apIsTradeJob(j)) return 'trade / B2B';
  if (/insurance/i.test(ct)) return 'insurance';
  if (j.isWarrantyCo || /warranty/i.test(ct)) return 'warranty';
  if (ct && !/retail|b2c|private/i.test(ct)) return 'not retail';
  if (j.isComeback || /^COMEBACK/i.test(String(j.work || ''))) return 'comeback';
  if (j.additionalWork) return 'additional work';
  // Jobs that are priced another way
  var work = String(j.work || ''), src = String(j.source || '');
  if (/^DIAGNOSTIC FIRST/i.test(work)) return 'diagnostic first (safety)';
  if (j.jobType === 'recovery' || j.jobType === 'sale' || /^Recovery:/i.test(work)) return 'recovery / sale prep';
  if (/^\s*(MOT only|MOT\s*[—-]\s*Class|Tyre fit)\b/i.test(work) || /^MOT only$/i.test(String(j.serviceLabel || ''))) return 'fixed price — needs Logan’s sign-off';
  if (/walk.?in/i.test(src)) return 'walk-in — the estimator gives the range';
  if (/bmg|book my garage/i.test(src + ' ' + work)) return 'Book My Garage';
  if (apIsBodywork(j) && !(j.damagePanels && j.damagePanels.length)) return 'bodywork without the damage picker';
  // A WhatsApp number to send to
  if (j.wa === false) return 'customer has no WhatsApp';
  if (!/^447\d{9}$/.test(apJobNumber(j))) return 'no UK mobile';
  // The inbox may already have sent (or be about to send) this customer a range
  var num = apJobNumber(j);
  var lead = leads.filter(function (l) {
    return l && ((j.leadId && l.id === j.leadId) || (apIntl(l.phone) === num && (l.t || 0) >= now - 7 * 864e5));
  });
  if (lead.some(function (l) { var t = l.triage || {}; return t.rapidFireSentAt || (t.is_rapid_fire && !t.rapidFireSkippedReason); }))
    return 'the inbox is handling the range';
  if (lead.some(function (l) { return !!apLeadRange(l) || (l.bot && l.bot.rangeAt); }))
    return 'range already sent from the inbox';
  // 30 Nov 2026 (Logan): Sarah is the ONLY one who talks to the customer — one voice only
  if (lead.some(function (l) { var a = l.agent || {}; return a.rangeSent || a.replies > 0 || a.hash || a.lastReplyAt || a.handedOverAt || apAgentOwns(l); }) ||
      /AI adviser|Sarah/i.test(String(j.intakeBy || j.by || '')))
    return 'Sarah is handling this chat';
  return '';
}

/* ================================================================== 3 SEND */
var AP_SEND_BUDGET_MS = 240e3;
var AP_QUIET_OK = ['quote', 'estimate', 'message', 'invoice', 'receipt', 'staff_ping', 'booking_confirm', 'payment_ack'];
function apIsQuiet(to, getLeads) {
  var n = apIntl(to); if (!n) return false;
  return (getLeads() || []).some(function (l) { return l && (l.quiet || apIsSupplier(l)) && apIntl(l.phone) === n; });
}
// 1 Dec 2026 (Logan): "no need to respond to suppliers" — businesses we buy from get no reply
// from Sarah and no automatic messages; the chat still goes to accounts / the adviser.
var AP_SUPPLIER_RE = /\b(certified\s*plates|reliance|croydon\s*auto\s*colou?rs?|capital\s*colou?rs?|recovery\s*uncle|croydon\s*(&|and)\s*purley\s*tyres?)\b/i;
function apIsSupplier(l) {
  return !!l && (l.customerType === 'Supplier' || AP_SUPPLIER_RE.test([l.name, l.waName, l.company].filter(Boolean).join(' ')) || apIsBizAutoReply(l));
}
// 5 Dec 2026 (live, KC-3042): a supplier's WhatsApp Business greeting — "Thank you for contacting CERTIFIED PLATES &
// TYRES, Please let us know how we can help you." — became a job and got a price range. A chat that OPENS with a
// business's automatic greeting is a business (supplier / trade), not a customer: no job, no automatic messages.
var AP_BIZ_GREETING_RE = /^\s*(?:hi[,!.]?\s*|hello[,!.]?\s*)?(?:thank(?:s| you)(?: so much)? for (?:contacting|messaging|getting in touch with|reaching out to|choosing|your message to)|welcome to)\s+[^.!?\n]{2,60}[.!,]?\s*(?:please\s+)?(?:let us know how we can help|how (?:can|may) we (?:help|assist)|we(?:'ll| will) (?:get back|reply|respond)|our team will|we are (?:currently )?(?:closed|away)|our (?:opening|business) hours)/i;
function apIsBizAutoReply(l) {
  var first = ((l && l.messages) || []).filter(function (m) { return m && m.dir === 'in' && m.text; })[0];
  return !!first && AP_BIZ_GREETING_RE.test(String(first.text));
}
var AP_TEAM_KINDS = ['staff_ping', 'manager'];   // 9 Dec: internal team messages — go from the team number if there is one
var AP_STAFF_KINDS = ['staff_ping', 'manager', 'message', 'quote', 'estimate', 'invoice', 'receipt'];   // team messages and ones a person sends — repeats can be on purpose
var AP_CX_KINDS = ['booking_reminder', 'on_way', 'late', 'follow_up', 'range', 'triage_rapid_fire'];   // automatic messages that make no sense after a cancellation
// 30 Dec 2026 (Logan: "WhatsApp on"): the 29 Dec rule — when WhatsApp comes back, only messages queued in the 30 min
// before it was switched on (or after) go. Anything older that waited out the pause stays unsent, so nobody whose job is
// already done gets a stale message. Email-first messages are not affected.
var AP_WA_ON_AT = Date.parse('2026-12-30T12:45:00Z');
function apHeldWhilePaused(m) {
  return (m.route || [])[0] !== 'email' && (m.t || 0) < AP_WA_ON_AT - 30 * 60e3;
}
function apStepSend(out, now) {
  var box = (apGetRow('__outbox__').data || {}).msgs || [];
  var due = box.filter(function (m) {
    return m && m.status === 'queued' && ((((m.route || []).indexOf('whatsapp') >= 0 || (m.route || []).indexOf('sms') >= 0) && m.to) || ((m.route || [])[0] === 'email' && apIsEmail(m.email))) &&
      !(m.notBefore && m.notBefore > now) && (m.t || 0) >= now - apMaxAgeMs() && !apHeldWhilePaused(m);
  }).slice(0, AP_LIMIT.send);
  if (!due.length) return;
  if (apMode() !== 'on') { out.wouldSend += due.length; return; }
  if (!apWhatsAppReady() && !apSmsReady()) { out.wouldSend += due.length; out.notes.push('META_TOKEN / PHONE_ID (and Twilio) not set — nothing sent'); return; }
  // 9 Dec 2026 (Logan, KITH number "in review"): WhatsApp paused → WhatsApp messages stay queued (they drop off after
  // 24 h, so nothing floods out when it's back on); email-first messages still go.
  var waHeld = typeof waPaused === 'function' ? waPaused() : '';
  if (waHeld) {
    // 9 Dec: with a separate team number (STAFF_PHONE_ID) the team's messages still go while the customer number is paused
    var staffOk = typeof waStaffNumber === 'function' && waStaffNumber() && !(typeof waPausedFor === 'function' && waPausedFor(true));
    // 9 Dec (Logan: "how can I talk to customers while WhatsApp is banned?"): customer messages that may go by text go by SMS
    var smsOk = apCustSmsReady();   // 29 Dec: false — WhatsApp only
    // 11 Dec 2026 (Logan: "WhatsApp is banned — how do the agents keep running and everyone keep talking?"): with no team
    // number, Joseph / Aisha / Sarah's messages to staff go by TEXT, with a link to the Team page where staff reply.
    // Script Property AP_TEAM_SMS = off stops it (cost).
    var teamSms = smsOk && !staffOk && AP_TEAM_TEXTS && !/^off$/i.test(String(apProp('AP_TEAM_SMS', '') || ''));
    var kept = due.filter(function (m) { var rt = m.route || []; if (smsOk && rt.indexOf('sms') >= 0 && AP_TEAM_KINDS.indexOf(m.kind) < 0) { m._smsOnly = true; return true; }
      if (teamSms && AP_TEAM_KINDS.indexOf(m.kind) >= 0 && m.to) { m._smsOnly = true; m._teamSms = true; return true; }
      if (!AP_TEAM_TEXTS && smsOk && !staffOk && AP_TEAM_KINDS.indexOf(m.kind) >= 0) { m._teamOff = true; return true; }   // 28 Dec: → Team page
      return rt[0] === 'email' || (staffOk && AP_TEAM_KINDS.indexOf(m.kind) >= 0); });
    // 18 Dec 2026 (Logan: "get the Twilio messages to stop spamming — important stuff only"): a team message goes by TEXT
    // only when it matters (apTeamSmsImportant) or answers someone who texted in the last 30 min. Everything else stays
    // on the KITH Team page (status 'team-page') — nothing is lost, it just doesn't buzz anyone's phone.
    var teamPageOnly = [];
    kept = kept.filter(function (m) {
      if (m._teamOff) { teamPageOnly.push(m.id); return false; }
      if (!m._teamSms) return true;
      if (apTeamSmsImportant(m.text)) return true;
      var lds = leads || (leads = ((apGetRow('__leads__').data || {}).leads || [])), to = apIntl(m.to), since = (m.t || now) - 30 * 60e3;
      var talking = lds.some(function (l) { return l && apIntl(l.phone) === to && (l.messages || []).some(function (x) { return x && x.dir === 'in' && (x.t || 0) > since; }); });
      if (talking) return true;
      teamPageOnly.push(m.id); return false;
    });
    if (teamPageOnly.length) {
      apCasRow('__outbox__', function (d) { var hit = false; (d && d.msgs || []).forEach(function (x) { if (x && teamPageOnly.indexOf(x.id) >= 0 && x.status === 'queued') { x.status = 'team-page'; x.teamPageAt = now; hit = true; } }); return hit ? d : null; });
      out.teamPageOnly = (out.teamPageOnly || 0) + teamPageOnly.length;
    }
    out.waPaused = waHeld; out.wouldSend += due.length - kept.length - teamPageOnly.length;
    if (due.length > kept.length) out.notes.push('WhatsApp paused (' + waHeld + ') — ' + (due.length - kept.length) + ' message(s) held');
    due = kept; if (!due.length) return;
  }

  var leads = null, jobsById = {};
  var results = {};   // msg id → {ok, id, via, error}
  // 1 Dec 2026: Apps Script stops a run at 6 min — and a run stopped mid-send never writes
  // back what it sent. Past 4 min from the start of the run the rest wait for the next minute.
  var tplDead = {};   // a template Meta refused once this run isn't tried again for every message
  // 4 Dec 2026 (live, Logan: "get this issue sorted"): one booking confirmation went to a customer again and again. Whatever
  // queues it, a customer never gets the SAME automatic text twice within 12 hours — the copy is cancelled here.
  var sameKey = function (m) { return m.to + '|' + String(m.text || '').replace(/\s+/g, ' ').trim().toLowerCase(); }, sentSame = {};
  box.forEach(function (m) { if (m && m.status === 'sent' && AP_STAFF_KINDS.indexOf(m.kind) < 0 && (m.t || 0) > now - 12 * 3600e3) sentSame[sameKey(m)] = 1; });
  due.forEach(function (m) {
    if (Date.now() - now > AP_SEND_BUDGET_MS) { out.sendLeft = (out.sendLeft || 0) + 1; return; }
    var ctx = {};
    if (m.leadId) { leads = leads || ((apGetRow('__leads__').data || {}).leads || []); ctx.lead = leads.filter(function (l) { return l && l.id === m.leadId; })[0]; }
    if (m.jobId) { if (!(m.jobId in jobsById)) jobsById[m.jobId] = (apGetRow(m.jobId).data || null); ctx.job = jobsById[m.jobId]; }
    // A quote is only sent if the CRM still says it hasn't gone — someone may
    // have sent it by hand, or the customer may already have said no.
    // 1 Dec 2026 (Logan): trade / known contacts (e.g. another garage's manager) get no automatic
    // messages — only what a person sends and quotes Logan approved.
    var quiet = AP_QUIET_OK.indexOf(m.kind) < 0 && apIsQuiet(m.to, function () { return leads = leads || ((apGetRow('__leads__').data || {}).leads || []); });
    var why = quiet ? 'trade contact — no automatic messages' :
      ctx.job && ctx.job.closedQuiet && AP_STAFF_KINDS.indexOf(m.kind) < 0 ? 'job closed in the clear-up — no customer messages' :   // 28 Dec (Logan)
      ctx.job && m.kind !== 'campaign' && AP_STAFF_KINDS.indexOf(m.kind) < 0 && AP_TEAM_KINDS.indexOf(m.kind) < 0 && apJobStale(ctx.job, now) ? 'old job (not moved for ' + AP_STALE_JOB_DAYS + '+ days) — clear it on clearup.html' :
      m.kind === 'quote' ? apQuoteWhyNot(ctx.job, m) :
      m.kind === 'agent_reply' && ctx.lead && apPhoneHuman(ctx.lead, (m.t || 0) - 5 * 60e3) ? 'a person replied from the KITH phone' :
      m.kind === 'booking_reminder' ? (!ctx.job ? 'job gone' : ctx.job.bookedFor !== m.bookedFor || AP_NOT_ARRIVED.indexOf(ctx.job.stage) < 0 ? 'booking changed' : '') : '';
    if (!why && m.kind === 'late') {   // 4 Dec: they've said on WhatsApp they're here / on the way
      leads = leads || ((apGetRow('__leads__').data || {}).leads || []);
      var arr2 = apArrivalInChat(leads, apIntl(m.to), (m.t || now) - 4 * 3600e3);
      if (arr2) why = 'the customer said on WhatsApp they\'re ' + (arr2.here ? 'here' : 'on the way') + ' ("' + apOneLine(arr2.text, 40) + '")';
    }
    // 4 Dec 2026 (Logan: "don't make this mistake"): the last check before ANY automatic booking / chase message leaves —
    // whatever step queued it — is the chat itself. A customer who cancelled gets nothing.
    if (!why && AP_CX_KINDS.indexOf(m.kind) >= 0 && (ctx.job || m.jobId || m.leadId)) {
      leads = leads || ((apGetRow('__leads__').data || {}).leads || []);
      var cxw = apCancelledInChat(leads, apIntl(m.to), ctx.job || {});
      if (cxw) why = 'customer cancelled on WhatsApp ("' + apOneLine(cxw, 50) + '")';
    }
    if (!why && AP_STAFF_KINDS.indexOf(m.kind) < 0) { if (sentSame[sameKey(m)]) why = 'the same message already went to this customer in the last 12 hours'; else sentSame[sameKey(m)] = 1; }
    if (why) { results[m.id] = { ok: false, cancel: why }; out.notes.push(m.id + ' cancelled: ' + why); return; }
    var tpl = AP_TEMPLATES[m.kind] ? AP_TEMPLATES[m.kind](m, ctx) : null;
    var doc = m.doc && m.doc.link ? m.doc : m.kind === 'quote' && ctx.job ? apEstDoc(ctx.job) : null;   // the quote goes WITH the PDF; a PDF Joseph was asked for (3 Dec)
    // 29 Nov 2026: WhatsApp first; a customer without WhatsApp (or a text-only
    // message) goes as a text through Twilio, the PDF as a link.
    var route = m.route || [], r;
    // 3 Dec 2026 (Logan): customers set to get estimates by email — Sarah emails it, PDF attached
    if (route[0] === 'email') {
      r = apSendEmail(m.email, m.subject || 'Your estimate from KITH Cars', m.text, doc);
    } else if (route.indexOf('whatsapp') >= 0 && apWhatsAppReady() && !m._smsOnly) {
      if (tpl && tplDead[tpl[0]]) tpl = null;
      r = apSendWA(m.to, m.text, tpl, doc, apWindowOpen(m.to, now, function () { return leads = leads || ((apGetRow('__leads__').data || {}).leads || []); }), AP_TEAM_KINDS.indexOf(m.kind) >= 0);
      if (r.tplError && tpl) tplDead[tpl[0]] = r.tplError;
      if (!r.ok && route.indexOf('sms') >= 0 && apCustSmsReady() && (r.permanent || /not a valid WhatsApp|131026|recipient/i.test(r.error || ''))) {
        var rs = apSendSms(m.to, m.smsText || m.text, doc);
        if (rs.ok) r = rs; else r.error = r.error + ' · text: ' + rs.error;
      }
    } else if (((route.indexOf('sms') >= 0 && AP_CUSTOMER_SMS) || m._teamSms) && apSmsReady()) {
      r = apSendSms(m.to, m._teamSms ? apTeamSmsText(m) : (m.smsText || m.text), doc);
    } else {
      r = { ok: false, error: route.indexOf('whatsapp') >= 0 ? 'WhatsApp not set up' : 'text messages not set up' };
    }
    results[m.id] = r;
    if (r.ok) out.sent++; else out.failed++;
  });
  if (!Object.keys(results).length) return;

  // Write back what happened: the outbox, the lead's thread, the job
  apCasRow('__outbox__', function (data) {
    data = data || {}; data.msgs = (data.msgs || []).map(function (m) {
      var r = m && results[m.id]; if (!r || m.status !== 'queued') return m;
      var x = JSON.parse(JSON.stringify(m));
      if (r.cancel) { x.status = 'cancelled'; x.error = r.cancel; x.cancelledAt = apTs(); return x; }
      x.tries = (x.tries || 0) + 1;
      if (r.ok) { x.status = 'sent'; x.sentVia = (r.via === 'sms' ? 'text' : r.via === 'email' ? 'email' : 'whatsapp' + (r.viaTemplate ? ' (template)' : '')) + ' · autopilot'; x.sentAt = apTs(); x.waId = r.id || ''; if (r.tplError) { x.tplError = r.tplError; x.sentVia += ' · window closed, may not arrive'; } }
      else { x.error = r.error; x.lastTry = apTs(); if (x.tries >= 5 || r.permanent) x.status = 'stuck'; }
      return x;
    });
    return data;
  });
  var byLead = {};
  apSafe(function () { apRememberRefs(due, results); });
  due.forEach(function (m) { if (m.leadId && results[m.id] && results[m.id].ok) (byLead[m.leadId] = byLead[m.leadId] || {})[m.id] = results[m.id]; });
  if (Object.keys(byLead).length) {
    apCasRow('__leads__', function (data) {
      data = data || {}; data.leads = (data.leads || []).map(function (l) {
        var got = l && byLead[l.id]; if (!got) return l;
        var x = JSON.parse(JSON.stringify(l));
        (x.messages || []).forEach(function (mm) { if (mm && got[mm.msgId]) { mm.status = 'sent'; mm.waId = got[mm.msgId].id || ''; } });
        return x;
      });
      return data;
    });
  }
  due.forEach(function (m) {
    var r = results[m.id]; if (!m.jobId || !r) return;
    if (r.cancel) {
      apCasJob(m.jobId, function (x) {
        x.msgOutbox = (x.msgOutbox || []).map(function (q) { if (q && q.id === m.id && q.status === 'queued') { q.status = 'cancelled'; q.error = r.cancel; } return q; });
        x.log = (x.log || []).concat([{ t: apTs(), s: '🤖 Autopilot did not send the queued quote — ' + r.cancel }]);
        return x;
      });
      return;
    }
    apCasJob(m.jobId, function (x) {
      x.msgOutbox = (x.msgOutbox || []).map(function (q) {
        if (!q || q.id !== m.id || q.status !== 'queued') return q;
        q.tries = (q.tries || 0) + 1;
        if (r.ok) { q.status = 'sent'; q.sentVia = (r.via === 'sms' ? 'text' : r.via === 'email' ? 'email' : 'whatsapp') + ' · autopilot'; q.sentAt = apTs(); } else q.error = r.error;
        return q;
      });
      if (r.ok) {
        if (m.kind === 'quote') {
          x.waMsgs = (x.waMsgs || []).concat([{ id: r.id || '', kind: 'estimate', ms: Date.now(), at: apTs(), manual: false, auto: true }]).slice(-20);
          x.estimateSentMs = Date.now(); x.estimateSentAt = apTs(); x.estimateSentVia = (r.via === 'sms' ? 'text' : r.via === 'email' ? 'email' : 'whatsapp') + ' · autopilot';
        }
        x.log = (x.log || []).concat([{ t: apTs(), s: '💬 ' + (m.kind === 'quote' ? 'Quote' : 'Message') + ' sent ' + (r.via === 'sms' ? 'by text (no WhatsApp)' : r.via === 'email' ? 'by email to ' + m.email : 'on WhatsApp') + ' by the Autopilot' + (r.viaTemplate ? ' (template)' : '') }]);
      } else if ((m.tries || 0) + 1 >= 5 || r.permanent) {
        x.log = (x.log || []).concat([{ t: apTs(), s: '⚠ Autopilot could not send the ' + (m.kind || 'message') + ' on WhatsApp — ' + r.error + '. Send it by hand from the Inbox.' }]);
      }
      return x;
    });
  });
}

// Why a queued quote should NOT go out ('' = send it)
function apQuoteWhyNot(j, m) {
  if (!j) return 'the job is no longer in the CRM';
  if (j.mergedInto) return 'the job was merged into ' + j.mergedInto;
  if (j.saidNo || /^(lost|dead|cancelled|closed)$/i.test(String(j.stage || ''))) return 'the customer already said no';
  if (/^(booked|in_progress|workshop|done|complete|collected|invoiced|paid)$/i.test(String(j.stage || ''))) return 'the job has moved on to ' + j.stage;
  if (j.estimateSentAt && (!j.estimateSentMs || j.estimateSentMs >= (m.t || 0) - 60e3)) return 'already sent (' + (j.estimateSentVia || 'by hand') + ' ' + j.estimateSentAt + ')';
  return '';
}

// One WhatsApp message through the relay's sendMessage(), falling back to
// the template when Meta says the 24-hour window is closed.
// 1 Dec 2026: Meta ACCEPTS a free-text message outside the 24-hour window and only
// fails it later (131047), so staff never got Joseph's messages. We now check the
// window ourselves: no message from that number in the last 23 hours → template first.
var _apLastIn = null;
function apWindowOpen(to, now, getLeads) {
  if (!_apLastIn) {
    _apLastIn = {};
    (getLeads() || []).forEach(function (l) {
      var n = l && apIntl(l.phone); if (!n) return;
      (l.messages || []).forEach(function (m) { if (m && m.dir === 'in') { var t = m.t || Date.parse(m.at) || 0; if (t > (_apLastIn[n] || 0)) _apLastIn[n] = t; } });
    });
  }
  return (_apLastIn[apIntl(to)] || 0) > now - 23 * 3600e3;
}
function apSendWA(to, text, tpl, doc, windowOpen, staff) {
  if (typeof sendMessage !== 'function') return { ok: false, error: 'kith-relay.gs is not in this project', permanent: true };
  staff = !!staff;   // 9 Dec: team message → the team number (STAFF_PHONE_ID) when there is one
  if (windowOpen === false && tpl) {
    var p0 = (tpl[1] || []).map(function (p) { return apOneLine(p, 250); });
    var r0 = sendMessage({ to: to, staff: staff, useTemplate: true, template: tpl[0], params: p0, document: tpl[2] || doc || undefined });
    if (r0.ok) return { ok: true, id: r0.id, viaTemplate: true };
    var tplError = 'template ' + tpl[0] + ' refused: ' + apOneLine(r0.error || '?', 200);
  }
  var r = sendMessage(doc ? { to: to, staff: staff, text: text, document: doc } : { to: to, staff: staff, text: text });
  if (r.ok) return { ok: true, id: r.id, tplError: tplError || '' };
  if (r.needsTemplate) {
    if (!tpl) return { ok: false, error: 'outside the 24-hour window and there is no template for this message', permanent: true };
    var params = (tpl[1] || []).map(function (p) { return apOneLine(p, 250); });
    var r2 = sendMessage({ to: to, staff: staff, useTemplate: true, template: tpl[0], params: params, document: tpl[2] || undefined });
    if (r2.ok) return { ok: true, id: r2.id, viaTemplate: true };
    return { ok: false, error: 'template ' + tpl[0] + ': ' + (r2.error || 'refused') };
  }
  return { ok: false, error: r.error || 'send failed', permanent: /not a valid WhatsApp|131026|recipient/i.test(r.error || '') };
}

/* ============================================================== heartbeat */
// Written to __msgcfg__.autopilot every run. The inbox page reads it and,
// while the autopilot is alive, leaves triage and replies to it — so the
// same lead is never answered twice.
function apHeartbeat(out) {
  apCasRow('__msgcfg__', function (data) {
    data = data || {};
    var prev = data.autopilot || {};
    var hist = (prev.history || []);
    var mgErr = (out.notes || []).filter(function (n) { return /^manager:/.test(n) && !/jobs left for the next run|skipped /.test(n); });
    if (out.agent || out.triaged || out.ranges || out.sent || out.failed || out.error || mgErr.length) {
      hist = [{ at: out.at, agent: out.agent, handovers: out.handovers, triaged: out.triaged, ranges: out.ranges, sent: out.sent, failed: out.failed,
                wouldSend: out.wouldSend, error: out.error || '', notes: out.notes.slice(0, 5) }].concat(hist).slice(0, 30);
    }
    // The inbox reads live.whatsapp to say whether WhatsApp goes by itself
    data.live = data.live || {};
    data.live.whatsapp = out.mode === 'on' && apWhatsAppReady();
    data.live.sms = out.mode === 'on' && apSmsReady();
    // 11 Dec 2026: the Chats page shows "WhatsApp paused — replies go by text" from these
    data.live.waPaused = apSafe(function () { return typeof waPaused === 'function' ? waPaused() : ''; }, '');
    data.live.teamSms = !!(AP_TEAM_TEXTS && data.live.waPaused && data.live.sms && !(typeof waStaffNumber === 'function' && waStaffNumber()) && !/^off$/i.test(String(apProp('AP_TEAM_SMS', '') || '')));
    data.autopilot = { at: out.at, mode: out.mode, version: AP_VERSION, last: { agent: out.agent, handovers: out.handovers, triaged: out.triaged, ranges: out.ranges,
      sent: out.sent, failed: out.failed, wouldSend: out.wouldSend, error: out.error || '', managerError: mgErr.join(' | ').slice(0, 500),   // 3 Dec 2026: Joseph's error shows here
      freeDays: apSafe(function () { return apFreeDays('mechanical', 6, Date.now()).map(function (f) { return f.label; }); }, []),
      cap: apSafe(function () { return apCalendar(Date.now()).cap; }, null), fetches: out.fetches || 0, fetchToday: out.fetchToday || 0, slow: out.slow || {} }, history: hist };
    return data;
  });
}

/* ================================================================ helpers */
function apWhatsAppReady() { return !!(apProp('META_TOKEN') && apProp('PHONE_ID')); }
function apSmsReady() { if (typeof TWILIO_STOPPED !== 'undefined' && TWILIO_STOPPED) return false; return !!(apProp('TWILIO_SID') && apProp('TWILIO_TOKEN') && apProp('TWILIO_FROM')); }
// 11 Dec 2026: a team message sent by text while WhatsApp is paused — staff reply on the Team page, not by text
var AP_TEAM_PAGE = 'https://llogkith-spec.github.io/kith-crm/kith-team.html';
// 28 Dec 2026 (Logan: "I don't want Twilio messages sending us updates… Joseph sending it to all our workers, it was spammy…
// So it can respond to customers"): NO texts to staff at all — every Joseph / Aisha / Sarah team message stays on the
// Team page (status 'team-page'). Texts are for customers only. Set true to bring back the 18 Dec "important only" texts.
var AP_TEAM_TEXTS = false;
// 29 Dec 2026 (Logan: "Don't let Sarah text customers via messages. Make them only be through WhatsApp, so we can monitor
// it — it's very hard to monitor Twilio"): no automatic customer TEXT (SMS) at all. Customer messages go on WhatsApp only;
// while WhatsApp is paused they wait in the outbox (and drop after AP_MAX_AGE_HOURS). Twilio stays on for CALLS and for
// texts a person sends by hand (Leads Breakdown, Chats page). Set true to let customer messages fall back to text again.
var AP_CUSTOMER_SMS = false;
function apCustSmsReady() { return AP_CUSTOMER_SMS && apSmsReady(); }
// 28 Dec 2026 (Logan: "I don't want any messages being sent to customers saying their vehicle hasn't arrived yet, because
// half the jobs have been done"): an automatic customer message for a job still sitting before arrival that hasn't moved
// for this many days is held — it's almost certainly finished and just never moved. Clear it on clearup.html.
var AP_STALE_JOB_DAYS = 21;
function apJobStale(job, now) {
  if (!job || AP_NOT_ARRIVED.indexOf(job.stage) < 0) return false;
  var ms = function (v) { return typeof v === 'number' ? v : (Date.parse(v || '') || 0); };   // index.html stores stageAt as ms
  var t = ms(job.stageAt) || ms(job.updatedAt);   // stageAt first: the autopilot touches updatedAt itself
  var today = new Date(now || Date.now()).toISOString().slice(0, 10);
  if (job.bookedFor && job.bookedFor >= today) return false;          // booked for today or later → live
  return t > 0 && (now || Date.now()) - t > AP_STALE_JOB_DAYS * 864e5;
}
// What is worth a text to a staff phone (18 Dec 2026). Chases, nudges, "opened their quote", reports and summaries are NOT —
// they wait on the Team page. Kept: anything waiting on a yes/no (sign-off, approval, YES SOP), a customer booking, an
// unhappy customer / complaint, money in, safety, a customer at the counter, and things marked urgent.
var AP_TEAM_SMS_IMPORTANT = /sign[ -]?off|approve|approval|\bYES\b|BOOKED|BOOKING request|NOT happy|unhappy|complain|refund|paid|payment (received|in)|deposit (received|paid)|safety|unsafe|dangerous|urgent|🚨|at the counter|waiting (here|at|in reception)|arrived|accident|breakdown|recovery request|new lead.*(call|ring) (now|them)|missed call/i;
var AP_TEAM_SMS_NOISE = /following up|has just opened|opened their quote|not chasing|morning briefing|daily (report|summary)|weekly|reminder:|nudge|still waiting on|has it been invoiced|chasing/i;
function apTeamSmsImportant(text) {
  var t = String(text || '');
  if (AP_TEAM_SMS_NOISE.test(t) && !/🚨|urgent|safety|NOT happy|complain/i.test(t)) return false;
  return AP_TEAM_SMS_IMPORTANT.test(t);
}
function apTeamSmsText(m) {
  var t = String(m.text || '').trim(); if (t.length > 1300) t = t.slice(0, 1297) + '…';
  return t + '\n\nReply here by text, or on the KITH Team page: ' + AP_TEAM_PAGE;   // 15 Dec: texts now reach Joseph (Twilio inbound)
}
function apSendSms(to, text, doc) {
  if (typeof sendSms !== 'function') return { ok: false, error: 'kith-relay.gs v4 is not in this project', permanent: true };
  var r = sendSms(doc ? { to: to, text: text, document: doc } : { to: to, text: text });
  return r.ok ? { ok: true, id: r.id, via: 'sms' } : { ok: false, error: r.error, permanent: r.permanent };
}
function apFn(name) { return apProp('SB_URL').replace(/\/$/, '') + '/functions/v1/' + name; }
function apHeaders() { var k = apProp('SB_KEY'); return { apikey: k, Authorization: 'Bearer ' + k }; }

// ---- 8 Dec 2026 (Logan: "just merge duplicates from now on — but they must be duplicates") ----
// The website quote form makes a new job every time it's sent, so a customer who presses send twice (or fills it in
// again later) ends up on the pipeline more than once. A website job is merged into the customer's other job ONLY when
// all of these are true: same mobile (last 10 digits), same reg, same work asked for, the other job is still live
// (not lost / merged / deleted), and the website job hasn't been touched (still at Intake, never moved, nothing booked,
// no money, no quote approved). Different work on the same car, or a different car, is NOT a duplicate and is left alone.
var AP_DUPE_EVERY_MS = 10 * 60e3, AP_DUPE_PER_RUN = 12;
function apDupeNorm(j) {
  var ph = String(j.phone || j.waNumber || '').replace(/\D/g, ''); if (ph.indexOf('44') === 0) ph = '0' + ph.slice(2);
  var reg = String(j.reg || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  // website jobs carry what was asked for in jobs[].name (service as a fallback); other jobs in work
  var asked = (j.jobs || []).map(function (x) { return x && x.name ? String(x.name) : ''; }).filter(String).sort().join(' + ');
  var work = String(j.work || asked || j.service || '').toLowerCase().replace(/£\s?[\d,.]+(\s*[–-]\s*£?\s?[\d,.]+)?/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { ph: ph.slice(-10), reg: reg, work: work.slice(0, 120) };
}
function apJobTime(j) {
  var t = Date.parse(j.createdAt || j.enquiredAt || '') || 0;
  if (!t && /^web-/.test(String(j.id))) t = parseInt(String(j.id).slice(4), 36) || 0;
  if (!t) { var m = String(j.id || '').match(/(\d{13})/); if (m) t = +m[1]; }
  return t;
}
function apUntouchedWebJob(j) {
  if (!j || !/^web-/.test(String(j.id || ''))) return false;
  if (j.mergedInto || j.deleted || j.stage !== 'intake') return false;
  if ((j.stageHistory || []).length > 1 || j.bookedFor || j.quoteAccepted || j.approved || (j.payments || []).length || j.paid) return false;
  return true;
}
function apSameWork(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  var short = a.length < b.length ? a : b, long = a.length < b.length ? b : a;
  return short.length >= 12 && long.indexOf(short) === 0;
}
// the job `dup` duplicates, or null
function apDupeOf(dup, others) {
  if (!apUntouchedWebJob(dup)) return null;
  var d = apDupeNorm(dup); if (d.ph.length < 10 || d.reg.length < 5 || !d.work) return null;
  var td = apJobTime(dup);
  var c = (others || []).filter(function (o) {
    if (!o || o.id === dup.id || o.mergedInto || o.deleted || o.stage === 'lost' || String(o.id).indexOf('__') === 0) return false;
    var n = apDupeNorm(o);
    if (n.ph !== d.ph || n.reg !== d.reg) return false;
    // a website job only merges into an OLDER job; the older real job (not a web form) wins
    if (apJobTime(o) && td && apJobTime(o) > td) return false;
    // same work — or the other job is a real job already being dealt with for this car (the form was filled again)
    return apSameWork(n.work, d.work) || (!/^web-/.test(String(o.id)) && o.stage !== 'intake' && apSameWork(n.work.slice(0, 24), d.work.slice(0, 24)));
  });
  if (!c.length) return null;
  c.sort(function (a, b) { var wa = /^web-/.test(String(a.id)) ? 1 : 0, wb = /^web-/.test(String(b.id)) ? 1 : 0; return wa - wb || apJobTime(a) - apJobTime(b); });
  return c[0];
}
function apStepWebDupes(out, now) {
  var last = +apProp('AP_DUPE_LAST', '0') || 0;
  if (now - last < AP_DUPE_EVERY_MS) return;
  PropertiesService.getScriptProperties().setProperty('AP_DUPE_LAST', String(now));
  // SEEN3 (8 Dec): jobs ticked off by the broken pre-fix runs get one more check
  var seen = {}; String(apProp('AP_DUPE_SEEN3', '')).split(',').forEach(function (x) { if (x) seen[x] = 1; });
  var r = apSb('jobs?select=id,data&id=like.web-*&data->>stage=eq.intake&order=id.desc&limit=200');
  var web = ((r && r.data) || []).map(function (x) { var j = x.data || {}; j.id = x.id; return j; }).filter(function (j) { return !seen[j.id] && apUntouchedWebJob(j); });
  var merged = 0, checked = 0;
  web.slice(0, AP_DUPE_PER_RUN).forEach(function (dup) {
    checked++; seen[dup.id] = 1;
    var d = apDupeNorm(dup); if (d.ph.length < 10 || d.reg.length < 5) return;
    var q = apSb('jobs?select=id,data&or=(data->>phone.ilike.*' + d.ph.slice(-9) + '*,data->>waNumber.ilike.*' + d.ph.slice(-9) + '*)&limit=50');
    var others = ((q && q.data) || []).map(function (x) { var j = x.data || {}; j.id = x.id; return j; });
    var keep = apDupeOf(dup, others); if (!keep) return;
    var when = apTs(new Date()), what = String(dup.work || '').slice(0, 140);
    var ok = apCasJob(dup.id, function (j) {
      // the stored job doesn't carry its own id (it's the row id), so check it with the id put back
      if (!apUntouchedWebJob(Object.assign({}, j, { id: dup.id }))) return null;
      j.mergedInto = keep.id; j.stage = 'lost'; j.lostReason = 'Duplicate record'; j.noCustomerMsg = true; j.stageAt = Date.now();
      j.log = (j.log || []).concat([{ t: when, s: '✕ Merged automatically — same customer, same car, same work as ' + (keep.jobNo || keep.id) }]);
      return j;
    });
    if (!ok) return;
    apCasJob(keep.id, function (k) {
      k.log = (k.log || []).concat([{ t: when, s: 'ℹ Same customer sent the website form again (' + dup.id + (what ? ': ' + what : '') + ') — merged into this job' }]);
      return k;
    });
    merged++;
  });
  var ids = Object.keys(seen).slice(-600);
  PropertiesService.getScriptProperties().setProperty('AP_DUPE_SEEN3', ids.join(','));
  out.dupes = { checked: checked, merged: merged, left: web.length - checked };
  if (checked) out.notes.push('website duplicates: ' + checked + ' checked, ' + merged + ' merged');
}

var _apFetchN = 0;
// ---- 8 Dec 2026 (Logan): speed to lead by phone — see kith-relay.gs LEAD CALLS ----
// Every run: a website quote that just came in (last 30 min, untouched, not a duplicate of a lead already being called)
// during opening hours → the customer is texted "we'll call you in N minutes"; N minutes later the first online adviser
// is rung (lcNext). A ring that got no callback in 3 minutes is treated as missed and moves on. Off unless calls.html
// has it switched on (row __callcfg__ .on) and Twilio voice is set up.
function apCallHoursOpen(cfg, now) {
  var d = new Date(now), day = +apLondon(d, 'u'), hm = apLondon(d, 'HH:mm');   // u: 1 = Monday … 7 = Sunday
  var days = cfg.days || [1, 2, 3, 4, 5, 6];
  return days.indexOf(day) >= 0 && hm >= (cfg.from || '08:30') && hm < (cfg.to || '18:00');
}
// who the quote call rings: calls.html setting (quoteOn / quoteWho), Logan by default, only if he has a number to ring
function apQuoteCallWho(cfg) {
  if (cfg.quoteOn === false) return '';
  var who = cfg.quoteWho || 'Logkith';
  return (cfg.numbers || {})[who] ? who : '';
}
// 29 Dec 2026 (Logan): "If they say yes to the price range, then they must be given a final estimate. So when I ring them up,
// it's a final estimate … there must be a message that goes out saying I'm going to call them in 15 minutes, is that okay for
// you? After that … it rings me and puts me on hold and waits for the customer to pick up."
//   yes on the website → straight to 2 · Labour Estimate (apWebYesStep) → hours, parts, sign-off
//   signed off (or the quote sent) → the customer gets the 15-minute message → 15 min later Logan's phone rings, he hears the
//   car, the work and the FINAL price, presses 1 and stays on the line while the customer's phone rings.
//   They answer "no / later / at 5" → no call; the job says what they asked for. One call at a time, never two at once.
var AP_FINAL_CALL_WAIT_MS = 15 * 60e3;
var AP_FINAL_CALL_GAP_MS = 10 * 60e3;                              // next customer's message at least 10 min after the last one
var AP_FINAL_CALL_FROM = Date.parse('2026-12-29T19:00:00Z');       // nothing signed off before this went live is rung
var AP_CALL_NOTICE_SMS = false;                                    // the 15-minute message by TEXT too — off: Logan's 29 Dec "WhatsApp only" rule; he decides
function apFinalAt(j) { return Math.max(+j.estimateSentMs || 0, j.signedOff && j.stage === 'contacted' ? +j.stageAt || 0 : 0); }
function apFinalKey(j) { return j.signedOff ? String(j.signedOffAt || '') + '|' + (j.signedOffAmount || j.quote || '') : 'sent|' + (j.estimateSentMs || ''); }
function apFinalCallWhyNot(j, now) {
  var at = apFinalAt(j), c = j.callFlow || {};
  if (!j.phone || j.deleted || j.mergedInto || j.closedQuiet || j.noCustomerMsg) return 'closed';
  if (j.quoteAccepted || j.bookedFor || j.declined || j.saidNo) return 'already answered';
  if (/trade|b2b|fleet|account|insur|warrant|\baa\b|accident|claim/i.test([j.custType, j.customerType, j.source].join(' ')) || j.isB2B === true || j.fleetAccount === true) return 'account work — quote goes by email';
  if (!at || at < now - 72 * 3600e3) return 'too old';
  if (!(+j.estimateSentMs >= now - 30 * 60e3) && !(j.stage === 'contacted' && at >= AP_FINAL_CALL_FROM)) return 'not a new final price';
  if (!lcQuoteTotal(j)) return 'no final price on the job';
  if (/^(texted|calling|connecting)$/.test(c.state || '')) return 'a call is already running';
  if (c.kind === 'quote' && (c.key ? c.key === apFinalKey(j) : (c.quoteMs || 0) >= at)) return 'already called about this price';
  if (c.state === 'spoke' && (c.endAt || 0) >= at) return 'already spoken to';
  return '';
}
// The 15-minute message. Returns how it goes: 'whatsapp' | 'text' | 'email' | '' (nothing can go right now)
function apCallNotice(j) {
  var first = lcFirst(j), text = 'Hi' + (first ? ' ' + first : '') + ', your final price for your ' + lcCar(j) + ' is ready. Logan from KITH Cars will call you in about 15 minutes to go through it. Is that okay for you? If not, just reply with a better time. – KITH Cars';
  var waOk = apWhatsAppReady() && !(typeof waPaused === 'function' && waPaused()) && j.wa !== false;
  if (waOk) { apQueue([apMsg({ kind: 'final_call_notice', jobId: j.id, phone: j.phone, route: ['whatsapp'], idSuffix: '-fc' + String(j.id).slice(-6), text: text })]); return 'whatsapp'; }
  if (AP_CALL_NOTICE_SMS && apSmsReady()) { var r = apSafe(function () { return sendSms({ to: j.phone, text: text }); }, null); if (r && r.ok) return 'text'; }
  if (apIsEmail(j.email)) {
    var m = apMsg({ kind: 'final_call_notice', jobId: j.id, email: j.email, route: ['email'], idSuffix: '-fc' + String(j.id).slice(-6), text: text });
    m.subject = 'Your final price is ready — Logan will call you shortly'; apQueue([m]); return 'email';
  }
  return '';
}
// Did they answer the message with "not now"? Returns their words, or ''
function apCallPutOff(j, since) {
  var ph = apIntl(j.phone), em = String(j.email || '').toLowerCase(), said = '';
  ((apGetRow('__leads__').data || {}).leads || []).forEach(function (l) {
    if (!l || !((ph && apIntl(l.phone) === ph) || (em && String(l.email || '').toLowerCase() === em))) return;
    (l.messages || []).forEach(function (m) {
      var t = String((m && m.text) || '').trim(); if (!m || m.dir !== 'in' || (m.t || 0) < since || !t) return;
      if (/^(no (problem|worries)|yes|yeah|yep|ok|okay|sure|perfect|great|fine)\b/i.test(t) && !/\b(but|after|later|tomorrow|instead)\b/i.test(t)) { said = ''; return; }
      if (/^(no|nope|nah)\b|\b(not (now|today|good|free|available|okay|ok|yet)|can.?t (talk|speak|answer|now|today)|busy|later|tomorrow|at work|working|driving|in a meeting|another time|don.?t (call|ring)|after \d|at \d|around \d|\d{1,2}([:.]\d\d)? ?(am|pm)|(mon|tues|wednes|thurs|fri|satur)day)\b/i.test(t)) said = t;
    });
  });
  return said;
}
function apStepQuoteCalls(out, now, cfg, who) {
  if (!apCallHoursOpen(cfg, now + AP_FINAL_CALL_WAIT_MS)) return;                  // the call itself would be after closing → next opening
  var since = now - 30 * 60e3, seen = {}, rows = [];
  [apSb('jobs?select=id,data&or=(data->>estimateSentMs.gte.' + since + ',and(data->>stage.eq.contacted,data->>signedOff.eq.true))&order=updated_at.desc&limit=60')]
    .forEach(function (r) { ((r && r.data) || []).forEach(function (x) { if (!seen[x.id]) { seen[x.id] = 1; rows.push(x); } }); });
  var due = rows.map(function (x) { var j = x.data || {}; j.id = x.id; return j; }).filter(function (j) { return !apFinalCallWhyNot(j, now); })
    .sort(function (a, b) { return apFinalAt(a) - apFinalAt(b); });
  if (!due.length) return;
  var P = PropertiesService.getScriptProperties(), lastAt = +(P.getProperty('FINAL_CALL_LAST') || 0);
  if (now - lastAt < AP_FINAL_CALL_GAP_MS) return;                                 // one at a time
  var j = due[0], started = apCasJob(j.id, function (k) {
    k.id = j.id; if (apFinalCallWhyNot(k, now)) return null;
    if (k.callFlow) k.callFlowPrev = k.callFlow;
    k.callFlow = { kind: 'quote', only: who, key: apFinalKey(k), quoteMs: apFinalAt(k), state: 'texted', textedAt: now, tried: [], events: [] };
    return k;
  });
  if (!started) return;
  P.setProperty('FINAL_CALL_LAST', String(now));
  var via = apSafe(function () { return apCallNotice(j); }, '');
  var note = via ? 'Customer told by ' + via + ': final price ready, Logan will call in about 15 minutes, is that okay?' : 'No message could go to the customer (WhatsApp paused, no email on the job) — Logan is rung anyway';
  apCasJob(j.id, function (k) { var c = k.callFlow || {}; if (c.kind !== 'quote' || c.state !== 'texted') return null; c.notice = via; c.events = (c.events || []).concat([{ t: now, s: note }]); k.callFlow = c;
    k.log = (k.log || []).concat([{ t: apTs(), s: '📞 ' + note }]); return k; });
  out.notes.push('final price call: ' + j.id + ' notice ' + (via || 'none') + ', ringing ' + who + ' in 15 min');
}
// 29 Dec 2026: yes to the price on the website → the final estimate is done before anyone rings
function apWebYesWhyNot(j, now) {
  if (!j || !j.fromWebsite || j.happy !== 'yes' || j.mergedInto || j.deleted || j.closedQuiet) return 'no';
  if (j.stage !== 'intake' && j.stage !== 'range') return 'no';
  if (/recovery|accident/i.test(String(j.serviceType || ''))) return 'own flow';
  if (/^mot( test)?$/i.test(String(j.work || '').trim())) return 'mot fixed price';                 // fixed price already — nothing to estimate
  if (now - (Date.parse(j.formDoneAt || '') || now) < 4 * 60e3) return 'still on the form';           // the last few questions
  if (/^bodywork$/i.test(String(j.serviceType || '')) && !(j.photoLinks || []).length) return 'needs photos';
  return '';
}
function apWebYesStep(j, now) {
  var why = apWebYesWhyNot(j, now);
  if (why === 'needs photos') {
    if (j.webYesWait !== why) apCasJob(j.id, function (x) { if (x.webYesWait === why) return null; x.webYesWait = why; x.log = (x.log || []).concat([{ t: apTs(), s: '📷 They said yes to the price but sent no photos — get photos, then do the final estimate' }]); return x; });
    return false;
  }
  if (why) return false;
  return !!apCasJob(j.id, function (x) {
    if (apWebYesWhyNot(x, now)) return null;
    var t = Date.now(), w = x.webEstimate || {}; x.stageHistory = x.stageHistory || [];
    var last = x.stageHistory[x.stageHistory.length - 1]; if (last && !last.left) last.left = t;
    x.stageHistory.push({ stage: 'labour', at: t, by: 'Autopilot' });
    x.rangeYesAt = apTs(); x.stage = 'labour'; x.stageAt = t; delete x.webYesWait;
    x.log = (x.log || []).concat([{ t: apTs(), s: '👍 Said yes to the website price' + (w.lo ? ' (£' + Math.round(w.lo) + (w.hi && w.hi !== w.lo ? '–£' + Math.round(w.hi) : '') + ')' : '') + ' — moved to 2 · Labour Estimate for the FINAL price. Don\'t ring them with a range; Logan is rung once it\'s signed off' }]);
    return x;
  });
}
// 13 Dec 2026 (Logan: "the sales CRM must be on point … and the calling me"). "📞 Ring me" on a Sales CRM card sets
// job.callMe = { who, at }. Within a minute the phone of `who` (their number on calls.html) rings; they press 1 and
// are put through to the customer. No answer from the customer → the usual "we tried to call you" text.
function apStepCallMe(out, now, cfg) {
  var r = apSb('jobs?select=id,data&data->callMe->>at=gte.' + (now - 15 * 60e3) + '&limit=20');
  ((r && r.data) || []).forEach(function (x) {
    var j = x.data || {}, cm = j.callMe || {};
    if (!cm.who || cm.started || j.deleted || !j.phone) return;
    if (!(cfg.numbers || {})[cm.who]) { apCasJob(x.id, function (k) { if (!k.callMe || k.callMe.started) return null; k.callMe.started = now; k.callMe.error = 'no number for ' + cm.who + ' on calls.html'; return k; }); out.notes.push('ring me: no number for ' + cm.who); return; }
    var ok = apCasJob(x.id, function (k) {
      var kc = k.callFlow || {}; if (!k.callMe || k.callMe.started || /^(calling|connecting)$/.test(kc.state || '')) return null;
      if (k.callFlow) k.callFlowPrev = k.callFlow;
      k.callMe.started = now;
      k.callFlow = { kind: 'manual', only: cm.who, state: 'texted', textedAt: 0, tried: [], events: [{ t: now, s: cm.who + ' pressed Ring me in the Sales CRM' }] };
      return k;
    });
    if (ok) { try { lcNext(x.id, now); out.notes.push('ring me: ringing ' + cm.who + ' for ' + x.id); } catch (e) { out.notes.push('ring me: ' + String(e).slice(0, 100)); } }
  });
}
function apStepLeadCalls(out, now) {
  if (typeof lcCfg !== 'function') return;
  var cfg = lcCfg(), quoteWho = apQuoteCallWho(cfg);
  if (lcVoiceReady()) apSafe(function () { apStepCallMe(out, now, cfg); });
  if (!cfg.on && !quoteWho) return;
  if (!lcVoiceReady()) { out.notes.push('lead calls: switched on but Twilio voice isn\'t set up (TWILIO_SID / TWILIO_TOKEN / TWILIO_VOICE_FROM)'); return; }
  var delay = Math.max(1, +cfg.delayMin || 5) * 60e3;
  // 1. carry on with leads already in the flow
  var r = apSb('jobs?select=id,data&data->callFlow->>state=in.(texted,calling)&limit=30'), rang = false;
  ((r && r.data) || []).forEach(function (x) {
    var c = (x.data || {}).callFlow || {};
    // 29 Dec: said yes to the price while a "new lead" call was waiting → no call about the range; the final price comes first
    if (c.state === 'texted' && !c.kind && (x.data || {}).fromWebsite && x.data.happy === 'yes' && !/^mot( test)?$/i.test(String(x.data.work || ''))) {
      apCasJob(x.id, function (j) { var y = j.callFlow || {}; if (y.state !== 'texted' || y.kind) return null; y.state = 'done'; y.events = (y.events || []).concat([{ t: now, s: 'Said yes to the price — Logan rings with the final price instead' }]); j.callFlow = y; return j; });
      return;
    }
    if (c.state === 'texted' && c.kind === 'quote') {
      var put = c.notice ? apSafe(function () { return apCallPutOff(x.data, c.textedAt || now); }, '') : '';
      if (put) {
        var held = apCasJob(x.id, function (j) { var y = j.callFlow || {}; if (y.state !== 'texted') return null; y.state = 'putoff'; y.endAt = now; y.events = (y.events || []).concat([{ t: now, s: 'Customer asked for another time: "' + apOneLine(put, 80) + '" — not rung' }]); j.callFlow = y;
          j.log = (j.log || []).concat([{ t: apTs(), s: '⏰ Asked for a different time: "' + apOneLine(put, 80) + '" — Logan not rung. Press Ring me on the Sales CRM when it\'s time' }]); return j; });
        if (held) apSafe(function () { apQueue([apMsg({ kind: 'staff_ping', phone: AP_STAFF_BY_ROLE.director[0].wa, route: ['whatsapp'], idSuffix: '-po' + String(x.id).slice(-6), text: '⏰ ' + (x.data.name || 'Customer') + ' (' + (x.data.reg || 'no reg') + ') wants their final-price call at another time: "' + apOneLine(put, 100) + '"' })]); });
        return;
      }
      // Logan is still on (or being rung for) another call → this one waits its turn
      var busyNow = ((r && r.data) || []).some(function (o) { var oc = (o.data || {}).callFlow || {}; return o.id !== x.id && oc.state === 'calling' && now - (oc.callAt || 0) < 5 * 60e3; }) || rang ||
        apSafe(function () { var q = apSb('jobs?select=id,data&data->callFlow->>state=in.(connecting)&limit=10'); return ((q && q.data) || []).some(function (o) { return now - (((o.data || {}).callFlow || {}).connectAt || 0) < 40 * 60e3; }); }, false);
      if (busyNow || !apCallHoursOpen(cfg, now)) return;
    }
    if (c.state === 'texted' && (c.ringAt ? now >= c.ringAt : now - (c.textedAt || 0) >= (c.kind === 'quote' ? (c.notice ? AP_FINAL_CALL_WAIT_MS : 0) : delay))) { rang = true; try { lcNext(x.id, now); } catch (e) { out.notes.push('lead calls: ' + String(e).slice(0, 100)); } }
    else if (c.state === 'calling' && now - (c.callAt || 0) > 3 * 60e3) {
      apCasJob(x.id, function (j) { var y = j.callFlow || {}; if (y.state !== 'calling') return null; y.missed = (y.missed || []).concat([y.who]); y.events = (y.events || []).concat([{ t: now, s: y.who + ' — no answer (timed out)' }]); j.callFlow = y; return j; });
      try { lcNext(x.id, now); } catch (e) {}
    }
  });
  if (!apCallHoursOpen(cfg, now)) return;
  // 3. 11 Dec 2026 (Logan: "once the final quote is done it should call me instantly, then put me on with the customer — before that a
  //    message saying one of our advisers is going to call you; if they don't answer, 'we tried to call you, please call us back'";
  //    "just calls me — I want to do all the sales"). A quote that has just gone to the customer → text them → ring Logan only → press 1.
  if (quoteWho) apStepQuoteCalls(out, now, cfg, quoteWho);
  if (!cfg.on) return;
  // 2. new website leads
  var w = apSb('jobs?select=id,data&id=like.web-*&data->>stage=eq.intake&order=id.desc&limit=15');
  ((w && w.data) || []).forEach(function (x) {
    var j = x.data || {}; j.id = x.id;
    if (j.callFlow || j.mergedInto || !apUntouchedWebJob(j) || now - apJobTime(j) > 30 * 60e3 || !j.phone) return;
    // 29 Dec (Logan): said yes to the price → rung with the FINAL price, not now. Still deciding → give them 10 minutes first
    if (j.fromWebsite && !/^mot( test)?$/i.test(String(j.work || '')) && (j.happy === 'yes' || (j.happy !== 'no' && now - apJobTime(j) < 10 * 60e3))) return;
    // the same customer already being called / just called (sent the form twice) → don't call twice
    var d = apDupeNorm(j), q = apSb('jobs?select=id,data->callFlow&or=(data->>phone.ilike.*' + d.ph.slice(-9) + '*)&limit=20');
    var busy = ((q && q.data) || []).some(function (o) { return o.id !== j.id && o.callFlow && now - (o.callFlow.textedAt || 0) < 6 * 3600e3; });
    var started = apCasJob(j.id, function (k) {
      if (k.callFlow) return null;
      k.callFlow = busy ? { state: 'done', textedAt: now, events: [{ t: now, s: 'Same customer is already being called on another job' }] }
        : { state: 'texted', textedAt: now, tried: [], events: [{ t: now, s: 'Customer texted: we\'ll call in ' + Math.round(delay / 60e3) + ' min' }] };
      return k;
    });
    if (started && !busy) { lcText(j, 'soon', cfg); out.notes.push('lead calls: ' + j.id + ' texted, call due in ' + Math.round(delay / 60e3) + ' min'); }
  });
}

function apSb(path, opt) {
  opt = opt || {};
  var h = apHeaders(); h['Content-Type'] = 'application/json';
  if (opt.prefer) h.Prefer = opt.prefer;
  // 8 Dec 2026 (live heartbeat: "Invalid argument: …data->>phone.ilike.*786…*" stopped a whole run): UrlFetchApp can refuse
  // raw > * " | and spaces in a URL — send them encoded (PostgREST reads them the same).
  _apFetchN++; var t0 = Date.now();
  path = String(path).replace(/>/g, '%3E').replace(/\*/g, '%2A').replace(/"/g, '%22').replace(/\|/g, '%7C').replace(/ /g, '%20');
  var res = UrlFetchApp.fetch(apProp('SB_URL').replace(/\/$/, '') + '/rest/v1/' + path, {
    method: opt.method || 'get', headers: h, muteHttpExceptions: true,
    payload: opt.body ? JSON.stringify(opt.body) : undefined });
  var t = res.getContentText();
  try { var parsed = t ? JSON.parse(t) : null; } catch (e) { parsed = null; }
  // 16 Dec diagnostic (with apTimeSteps): a database call over 1.5 s is logged with its row and size
  if (_apSlowOut) { var ms = Date.now() - t0; if (ms > 1500) console.log('slow db ' + (opt.method || 'get') + ' ' + String(path).slice(0, 70) + ' ' + ms + ' ms ' + Math.round(t.length / 1024) + ' KB'); }
  return { code: res.getResponseCode(), data: parsed };
}
function apPost(url, body) {
  try {
    var h = apHeaders(); h['x-caller'] = 'autopilot';
    var res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', headers: h,
      muteHttpExceptions: true, payload: JSON.stringify(body) });
    var d = null; try { d = JSON.parse(res.getContentText()); } catch (e) {}
    var ok = res.getResponseCode() < 300 && d && !d.error;
    return { ok: ok, code: res.getResponseCode(), data: d, error: ok ? '' : ((d && d.error) || ('HTTP ' + res.getResponseCode())) };
  } catch (e) { return { ok: false, code: 0, data: null, error: String(e.message || e) }; }
}
function apBrain(body) { return apPost(apFn('brain'), body); }

// 8 Dec 2026 (quota): within one minute's run, the leads and courtesy rows are read once and shared (each step used to
// read __leads__ again — 6 reads a minute). Any write through apCasRow, or a read with fresh=true, refreshes it.
function apGetRow0(id) {
  var r = apSb('jobs?id=eq.' + encodeURIComponent(id) + '&select=data,updated_at');
  var row = Array.isArray(r.data) && r.data[0];
  return row ? { data: row.data, updated_at: row.updated_at } : { data: null, updated_at: null };
}
var _apRowMemo = {}, _apRowMemoOn = false, AP_ROW_MEMO = { __leads__: 1, __courtesy__: 1 };
function apGetRow(id, fresh) {
  if (!_apRowMemoOn) return apGetRow0(id);
  if (!fresh && AP_ROW_MEMO[id] && _apRowMemo[id]) return _apRowMemo[id];
  var r = apSb('jobs?id=eq.' + encodeURIComponent(id) + '&select=data,updated_at');
  var row = Array.isArray(r.data) && r.data[0];
  var out = row ? { data: row.data, updated_at: row.updated_at } : { data: null, updated_at: null };
  if (AP_ROW_MEMO[id] && r.code < 300) _apRowMemo[id] = out; else if (AP_ROW_MEMO[id]) delete _apRowMemo[id];
  return out;
}
// Read → change → write only if nobody saved in between, else go round again.
// `fn` gets a fresh copy every attempt, so other people's changes survive.
function apCasRow(id, fn) {
  delete _apRowMemo[id];
  for (var i = 0; i < 6; i++) {
    var row = apGetRow(id, true);
    var next = fn(row.data ? JSON.parse(JSON.stringify(row.data)) : null);
    if (next == null) return null;
    var stamp = new Date().toISOString();
    var r;
    if (row.updated_at == null && row.data == null) {
      r = apSb('jobs', { method: 'post', prefer: 'return=representation', body: [{ id: id, data: next, updated_at: stamp }] });
      if (r.code === 409) continue;
    } else {
      var cond = row.updated_at == null ? 'updated_at=is.null' : 'updated_at=eq.' + encodeURIComponent(row.updated_at);
      r = apSb('jobs?id=eq.' + encodeURIComponent(id) + '&' + cond, { method: 'patch', prefer: 'return=representation', body: { data: next, updated_at: stamp } });
    }
    if (r.code < 300 && Array.isArray(r.data) && r.data.length) return next;
    Utilities.sleep(150 + Math.floor(Math.random() * 300));
  }
  throw new Error('could not save ' + id + ' — too many saves at once');
}
function apCasJob(id, fn) {
  return apCasRow(id, function (x) { if (!x) return null; x = fn(x); if (x) x.updatedAt = new Date().toISOString(); return x; });
}
function apQueue(msgs) {
  apCasRow('__outbox__', function (data) {
    data = data || {}; var list = data.msgs || [];
    var have = {}; list.forEach(function (m) { if (m) have[m.id] = 1; });
    data.msgs = msgs.filter(function (m) { return !have[m.id]; }).concat(list).slice(0, 3000);
    return data;
  });
}

// Message shapes — identical to KITHBot.queue() and addMessage() in kith-bot.js
var AP_SENDABLE = { whatsapp: 1, sms: 1, email: 1 };
function apMsg(o) {
  var now = new Date();
  var route = (o.route || ['whatsapp', 'sms']).filter(function (c) { return AP_SENDABLE[c]; });
  return { id: 'MSG' + now.getTime() + (o.idSuffix || ''), kind: o.kind || 'message', jobId: o.jobId || '', leadId: o.leadId || '',
    to: apIntl(o.phone), email: apIsEmail(o.email) ? String(o.email).trim() : '', route: route,
    text: String(o.text || '').trim(), smsText: String(o.smsText || o.text || '').trim(),
    status: 'queued', tries: 0, sentVia: '', error: '', by: 'Autopilot', at: apTs(now), t: now.getTime() };
}
// 2 Dec 2026 (Logan: "just reply to the message saying done"): WhatsApp message id → job, so a swipe-reply
// to one of Joseph's messages is about that job. Newest 800 kept in the row __waref__.
function apRememberRefs(due, results) {
  var add = (due || []).filter(function (m) { var r = results[m.id]; return m.jobId && r && r.ok && r.id; });
  if (!add.length) return;
  apCasRow('__waref__', function (d) {
    var map = (d && d.map) || {};
    add.forEach(function (m) { map[results[m.id].id] = { job: m.jobId, t: Date.now() }; });
    var keys = Object.keys(map).sort(function (a, b) { return map[b].t - map[a].t; });
    keys.slice(800).forEach(function (k) { delete map[k]; });
    return { map: map };
  });
}
function apThreadMsg(m) {
  return { at: m.at, t: m.t, dir: 'out', channel: m.route[0], text: m.text, status: 'queued', msgId: m.id };
}
function apKeepActions(prev, r) {
  var t = JSON.parse(JSON.stringify(r || {}));
  prev = prev || {};
  ['ackSentAt', 'ackMsgId', 'ackSkippedReason', 'pingSentAt', 'pingSentTo', 'pingSkippedReason', 'rapidFireSentAt',
   'rapidFireRange', 'rapidFireMsgId', 'rapidFireSopVersion', 'rapidFireSkippedReason', 'rapidFireBrainConfidence',
   'brainResult', 'suggestedCustType', 'optedOut', 'overridden_by', 'toSarahAt', 'toSarahFrom'].forEach(function (k) {
    if (prev[k] != null && prev[k] !== '') t[k] = prev[k];
  });
  return t;
}

// Same as triageText()/triageHash() in kith-inbox.html — must stay identical
function apTriageText(l) {
  var parts = [];
  if (l.what) parts.push(l.what);
  var lastIn = apLastIn(l);
  if (lastIn && lastIn.text) parts.push(lastIn.text);
  return parts.join(' — ');
}
function apTriageHash(l) {
  var s = apTriageText(l);
  var n = (l.messages || []).filter(function (m) { return m && m.dir === 'in'; }).length;
  var h = 0; for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return h + ':' + n;
}
function apLastIn(l) { return (l.messages || []).filter(function (m) { return m && m.dir === 'in'; }).slice(-1)[0] || null; }
function apIsStopReply(l) {
  var last = apLastIn(l);
  var t = String((last && last.text) || '').replace(/^subject:.*\n/i, '').trim().split(/\n/)[0];
  return /^\s*(stop|stop all|unsubscribe|unsub|opt ?out|remove me|take me off|end|quit)\b(\s+(please|pls|thanks|thank you|now|it))*[\s.!]*$/i.test(t);
}

function apIntl(p) {
  var d = String(p == null ? '' : p).trim().replace(/[^\d+]/g, '');
  if (!d) return '';
  if (d.charAt(0) === '+') return d.slice(1).replace(/\D/g, '');
  if (d.indexOf('00') === 0) return d.slice(2);
  if (d.charAt(0) === '0') return '44' + d.slice(1);
  return d;
}
function apIsEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e == null ? '' : e).trim()); }
function apJobNumber(j) { return apIntl(j.waNumber || j.phone); }
var AP_BODY_RE = /body ?work|bodywork|panel|bumper|wing|door skin|paint|respray|dent|scratch|arch|quarter|bonnet|tailgate|sill|accident|crash/i;
function apIsBodywork(j) { return j.area === 'bodywork' || AP_BODY_RE.test(String(j.work || '')) || AP_BODY_RE.test(String(j.notes || '')); }
function apFirst(name) {
  var p = String(name || '').trim().split(/\s+/).filter(Boolean);
  while (p.length > 1 && /^(mr|mrs|ms|miss|mx|dr|prof|sir|madam|rev)\.?$/i.test(p[0])) p.shift();
  var f = p[0] || '';
  return f && f.length <= 20 && /[a-z]/i.test(f) && !/^\+?\d/.test(f) ? f : 'there';   // junk / very long / a number → "there"
}
function apVeh(j) {
  var junk = function (v) { var t = String(v || '').trim(); return !t || /^[.…\-_/]+$/.test(t) || /^n\/?a$/i.test(t); };
  var mm = [junk(j.make) ? '' : String(j.make).trim(), junk(j.model) ? '' : String(j.model).trim()].filter(Boolean).join(' ');
  var reg = String(j.reg || '').trim();
  return mm && reg ? mm + ' (' + reg + ')' : (mm || reg || 'vehicle');
}
// The latest KITH estimate PDF on the job, as the relay wants it
function apSendEmail(to, subject, text, doc) {
  if (!apIsEmail(to)) return { ok: false, permanent: true, error: 'no email address' };
  try {
    var opts = { name: 'KITH Cars' };
    if (doc && doc.link) { var blob = UrlFetchApp.fetch(doc.link, { muteHttpExceptions: true }).getBlob(); blob.setName(doc.filename || 'KITH Cars estimate.pdf'); opts.attachments = [blob]; }
    GmailApp.sendEmail(String(to).trim(), subject, text, opts);
    return { ok: true, via: 'email' };
  } catch (err) { return { ok: false, error: 'email: ' + String(err && err.message || err) }; }
}
function apEstDoc(j) {
  // 29 Nov 2026 (Logan): the customer only ever gets the KITH estimate PDF — TechMan comes after booking
  var d = (j.estimateDocs || []).filter(function (x) { return x && x.kith; }).slice(-1)[0];
  if (!d || !d.url) return null;
  // Same file name the CRM gives it (estDocName)
  var m = String(d.url || d.name || '').split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
  var ext = m && /^(pdf|jpe?g|png|webp|heic)$/i.test(m[1]) ? m[1].toLowerCase() : 'pdf';
  return { link: d.url, filename: 'KITH Cars estimate' + (j.reg ? ' ' + String(j.reg).replace(/\s+/g, '').toUpperCase() : '') + '.' + ext };
}
function apBrainVeh(j) { return [j.year, j.make, j.model].filter(Boolean).join(' ') || j.reg || ''; }
// Same wording as rangeMsg() in the CRM
function apRangeMsg(j, lo, hi) {
  return 'Hi ' + apFirst(j.name) + ', thanks for getting in touch with KITH Cars about your ' + apVeh(j) + '.\n\n' +
    'For ' + String(j.work || 'this work').replace(/\s+/g, ' ').slice(0, 140) + ', jobs like this usually come to between £' + apExRange(lo, hi).lo + ' and £' + apExRange(lo, hi).hi + ' + VAT.\n\n' +
    'If that works for you, just reply YES and we’ll put together your exact quote.\n\n— KITH Cars';
}
// 30 Nov 2026 (Logan): prices to customers are always EX VAT ("+ VAT") so the
// number doesn't look too big. Ranges are stored inc VAT; this converts for the message.
function apExRange(lo, hi) { return { lo: Math.floor(Number(lo) / 1.2 / 5) * 5, hi: Math.ceil(Number(hi) / 1.2 / 5) * 5 }; }
var AP_CHANNEL_LABEL = { whatsapp: 'WhatsApp', sms: 'Text', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok',
  email: 'Email', website: 'Website', phone: 'Phone call', walkin: 'Walk-in' };
function apChannelLabel(c) { return AP_CHANNEL_LABEL[c] || c || 'Other'; }
// Meta refuses template parameters with new lines, tabs or 4+ spaces
function apOneLine(s, max) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max - 1) + '…' : s; }
// Same format as the CRM's ts(): "13 Nov 2026, 15:40", London time
function apTs(d) { return Utilities.formatDate(d || new Date(), 'Europe/London', 'dd MMM yyyy, HH:mm'); }
