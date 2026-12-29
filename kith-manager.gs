/* MANAGER · kith-manager.gs · Joseph v3.3 · goes in the "KITH whatsapp" project ==========================
   JOSEPH (manager) + AISHA (accounts)  ·  kith-manager.gs  ·  v3.2 (1 Dec 2026)
   =============================================================================
   KITH's two staff-facing AI agents. They run inside the autopilot, once a
   minute, in the SAME Apps Script project as kith-relay.gs and
   kith-autopilot.gs, and message staff one to one from Sarah's WhatsApp
   number. Neither talks to customers — when a customer needs a message they
   hand it to Sarah (her outbox). Everything goes through the CRM: they read
   it, ask the person who owns the step, and write the answer (and what they
   did about it) into the job log and the manager page (kith-manager.html).

   JOSEPH — workshop / garage manager
     WATCH      Every stage from Intake to Follow-up call, each with a time
                limit and an owner (the person named on the job first, then
                whoever has that role and is on shift).
     CHASE      Over time → asks the owner what's holding it up. No reply in
                20 min → asks once more. Still nothing → Logan's next report.
                Every answer is logged against the job: who, when, the reason.
     HANDOVER   Workshop and accounts questions go to Sudha 08:00–14:00, then
                Logan 14:00–20:00. After 20:00 they wait for the morning.
     ACT        Sudha (or Logan) saying "done" → Work Complete, and Sarah tells
                the customer it's ready. "In" → Check-In. "Not here" → Sarah
                asks the customer if they're still coming.
     SIGN-OFF   A job reaching sign-off → Logan gets the whole job on WhatsApp
                (work, labour hours, parts at cost, total, range given).
                YES <reg> approves it and Sarah sends the quote. NO <reg> and a
                note sends it back to the estimator with the note.
     SUBCONTRACTORS  SOs with no date → asks Sudha to book the subcontractor in
                and put the date on. Booked ones → reminds Sudha the day before
                and checks it happened.
     DAILY      Asks Sudha at 08:10, 12:00 and 13:45: any cars in that aren't on
                the CRM? (13:45: is everything on before you go?)
     LEADS      New enquiry unanswered 5 min → on-shift adviser. Customer on a
                live job unanswered 60 min → the adviser. Still waiting → report.
     ASK HIM    Logan can WhatsApp "Joseph, AB12CDE" (or "Joseph, the Golf",
                "Joseph, status") and gets the whole picture back.
     REPORTS    Logan at 10:00, 13:00 and 17:00.

   AISHA — accounts manager (chases Sudha on accounts, not the workshop)
     Jobs in Accounts (not invoiced in a day) and Receivable (unpaid at 7, 14
     days; 30+ on Logan's report). Return orders: 3 days after the part went
     back, asks if the refund is in the bank or the credit is on the account —
     "credit"/"refund" marks it received. A morning list of suppliers to pay.
     Logan can ask "Aisha, what do we owe?" / "Aisha, who owes us?" /
     "Aisha, returns".

   v3 (30 Nov 2026, Logan's answers to the 100 questions)
     Sign-off shows parts sell, markup, margin, range warning, safety words
     and photo links; reminders every 30 min until answered. "labour 2 hours"
     or "total £400" → Joseph changes it and sends it back for YES. A YES
     with no estimate PDF is held and the estimator asked; it goes the moment
     the PDF is on. Safety items, parts arriving after the booking, overdue
     parts and a day over 24 labour hours → Logan straight away. POs with no
     ETA → parts asked at once. In progress is checked when its labour hours
     are up. Through Sarah: no-show at +30 min then a new slot, progress every
     3 h, collection reminders with £20/day parking after 1 day, daily payment
     reminders (retail). 19:30 report and end-of-day check with Logan, Monday
     scorecards, complaints flagged.

   Replies: start with "Joseph" or "Aisha" to pick who you're answering. With
   no name, the reply goes to whichever of them messaged you last.

   MODES — Script property MANAGER (both agents)
     off   does nothing
     test  (default) works everything out, lists it on the manager page and the
           job logs as "test — not sent", sends NOTHING and changes nothing
     on    for real (AUTOPILOT must be on too)
   ============================================================================= */

var MG_VERSION = '3.3';
var MG_AGENTS = { Joseph: '\n— Joseph, KITH Manager', Aisha: '\n— Aisha, KITH Accounts', Sarah: '\n— Sarah, KITH Cars' };

function mgMode() {
  var m = String(apProp('MANAGER', 'test')).toLowerCase().trim();
  return m === 'on' || m === 'off' ? m : 'test';
}

/* ---------------------------------------------------------------- defaults */
// The roster saved on the manager page (__manager__.staff) replaces this.
// days: 0 = Sunday … 6 = Saturday. Times are in the person's own time zone.
// alwaysFor: roles they cover at any hour (Logan: sign-offs and reports).
var MG_STAFF_DEFAULT = [                                    // numbers 30 Nov 2026 (Logan); answers to the 100 questions
  { name: 'Logan', wa: '447470114333', roles: ['director', 'estimator', 'workshop', 'accounts'], days: [0, 1, 2, 3, 4, 5, 6], start: '14:00', end: '20:00', tz: 'Europe/London', alwaysFor: ['director'], coverFrom: '08:00' },
  { name: 'Sudha', wa: '447514422991', roles: ['workshop', 'accounts'], days: [1, 2, 3, 4, 5], start: '08:00', end: '14:00', tz: 'Europe/London' },
  { name: 'Elvis', wa: '254791757606', roles: ['estimator', 'parts', 'adviser'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00', tz: 'Europe/London' },
  { name: 'Paul',  wa: '2347069265766', roles: ['estimator', 'parts', 'adviser'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00', tz: 'Europe/London' },
  { name: 'Ali',   wa: '2348126024190', roles: ['adviser'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00', tz: 'Europe/London' }
];

var MG_SETTINGS_DEFAULT = {
  kpiMonday: '08:30',         // 13 Dec: Monday time for the Mechanical numbers to Logan ('' = no message; the daily __kpi__ row still updates)
  chaseAgainMin: 20,          // no reply → ask once more after this
  escalateMin: 20,            // still no reply → Logan's report
  leadPingMin: 5,             // new enquiry waiting → ping the adviser
  jobReplyMin: 60,            // customer on a live job waiting → ping the adviser
  leadEscalateMin: 15,        // on top of the ping time: still waiting → Logan's report
  reports: ['10:00', '13:00', '17:00', '19:30'],
  daily: ['08:10', '12:00', '13:45'],
  loganCheck: '19:30',        // "is everything on the CRM?" to Logan before he finishes
  signoffEveryMin: 30,        // sign-off reminders until Logan answers
  noShowMin: 30,              // Sarah messages a no-show this long after their time
  progressEveryH: 3,          // Sarah's progress updates while the car is in
  collectGraceDays: 1,        // then parking applies
  parkingPerDay: 20,          // (old — 11 Dec: now per hour, below)
  parkingPerHour: 5,          // 11 Dec 2026 (Logan): £5 an hour, from 24 h after the customer was told it's ready
  customerMsgs: true,         // Sarah's automatic customer messages (progress, payment, collection, no-show, car ready)
  customerMsgsFrom: '2026-12-01T15:15:00Z',   // 1 Dec 2026 (Logan): only jobs that reached their stage after this —
                              // the CRM is full of old finished jobs. No-shows always go (they're today's bookings).
  capacityHours: 24,          // mechanical labour hours a day
  scorecard: '09:00',         // Monday scorecards
  cashForecast: '09:40',
  payList: true,   // 14 Dec: Aisha asks 'have these been paid?' as one numbered list (false = one job at a time)
  tillCount: '17:15',
  billsDigest: '09:50',       // 10 Dec: Monday — bills & pay due in the next 2 weeks ('' = off)
  vatPack: true,              // 10 Dec: VAT pack checklist to Sudha after each quarter (false = off)         // 10 Dec: Aisha asks Sudha for the end-of-day till count ('' = off)
  aishaAsks: 'Logan',         // 9 Dec: who Aisha asks her questions ('' = the accounts role)
  signoffReminders: false,    // 9 Dec: per-job sign-off reminders off — the 3×-a-day list carries them
  stuckRoll: ['09:15', '14:15'],   // 13 Dec: each person's stuck-jobs list ([] = off)
  marketing: '10:00',         // 8 Dec: Tue + Fri — marketing ideas from finished jobs ('' = off)      // 8 Dec: Monday — Aisha's 2-week cash forecast ('' = off)
  returnDays: 3,              // Aisha: refund / credit expected within this many days of a return
  payList: '09:00',           // Aisha: suppliers-to-pay list
  instant: false,             // true: no-reply escalations also WhatsApp Logan straight away
  autoSendLimit: 300,         // 1 Dec 2026 (Logan): retail mechanical quotes up to this (£ inc VAT) go out without his
                              // sign-off — Joseph approves them himself. 0 = off. Bodywork, trade/insurance/warranty,
                              // out-of-range, unpriced parts, thin margin or a job Logan sent back still come to him.
  autoSendMinMarginPct: 20    // auto-send only if the margin ex VAT is at least this %
};

// Every stage: owner role, minutes before asking, what to ask. `who` = field
// naming the person on the job; `again` = own chase-again minutes; `agent` =
// who asks (Joseph by default); `check(j)` false = nothing missing, skip.
var MG_STAGE_RULES = {
  intake:    { role: 'estimator', min: 60,  who: 'assignedEstimator', check: function (j) { return !(j.sarahLead && !j.aiHandover); }, ask: 'it has been in Intake over an hour and isn\'t priced yet. What\'s holding it up?' },
  range:     { role: 'estimator', min: 60,  who: 'assignedEstimator', ask: 'it still needs its price range. What\'s holding it up?' },
  labour:    { role: 'estimator', min: 60,  who: 'assignedEstimator', ask: 'the labour estimate isn\'t done after an hour. What\'s holding it up?' },
  parts:     { role: 'parts',     min: 60,  who: 'partsBy',           ask: 'the parts aren\'t priced after an hour. What\'s holding it up?' },
  signoff:   { role: 'director',  min: 1,   again: 30, noEscalate: true, signoff: true },
  contacted: { role: 'adviser',   min: 30,  ask: 'the quote was approved but hasn\'t gone to the customer. Can you check why and send it?', check: function (j) { return !j.estimateSentAt; } },
  waiting:   { role: 'adviser',   min: 1440, ask: 'the customer hasn\'t answered the quote in a day. Has someone called them? What did they say?' },
  waiting2:  { role: 'adviser',   min: 1440, ask: 'day 2 with no answer on the quote. Has the customer been called? Should it go to Still interested or Lost?' },
  ready:     { role: 'adviser',   min: 1440, ask: 'the deposit and T&Cs are still outstanding after a day. What\'s the latest?' },
  booked:    { role: 'workshop',  min: 60,  ask: 'is the car in? Reply IN if it\'s here, or NOT HERE and Sarah will ask the customer.', booked: true },
  po:        { role: 'parts',     min: 60,  who: 'partsBy', ask: 'the POs still need raising. Can you raise them, or tell me what\'s holding it up?' },
  raised:    { role: 'parts',     min: 1440, who: 'partsBy', ask: 'the POs were raised a day ago. Have the parts arrived? What\'s the ETA?' },
  so:        { role: 'parts',     min: 120, who: 'partsBy', ask: 'the subcontractor order still needs raising. Which subcontractor, and when?' },
  soraised:  { role: 'workshop',  min: 1440, ask: 'the subcontractor work was ordered a day ago. Is it booked in and has it been done?' },
  checkin:   { role: 'workshop',  min: 30,  ask: 'check-in isn\'t done on the CRM (check-in sheet and damage photos). Can you do it now?' },
  authwait:  { role: 'adviser',   min: 60,  ask: 'we\'re waiting on the customer to authorise extra work. Has anyone got an answer?' },
  inprog:    { role: 'workshop',  min: 240, dyn: function (j) { var h = mgJobHours(j); return h ? Math.max(60, Math.round(h * 60)) : 0; }, ask: 'how is it going? Reply DONE when it\'s finished, or tell me what\'s holding it up.' },
  done:      { role: 'workshop',  min: 60,  ask: 'it\'s marked Work Complete. Are the job sheet, the invoice with the mileage and the photos on the CRM? Has it been collected?' },
  accounts:  { role: 'accounts',  min: 240, agent: 'Aisha', ask: 'the job is finished and should be invoiced today. Has it been invoiced? Reply INVOICED, or tell me what\'s holding it up.' },
  receivable:{ role: 'accounts',  min: 1440, agent: 'Aisha', check: function (j) { return !aiPayListOn(MG_R) && aiPayChaseDue(j); },   // 14 Dec: one list instead (aiPayList)
    ask: function (j) { return aiPayQuestion(j); } },
  review:    { role: 'adviser',   min: 1440, check: function (j) { return !j.reviewSentAt; }, ask: 'have the review and referral links gone to the customer?' },
  followup:  { role: 'adviser',   min: 2880, ask: 'has the follow-up call been done? What did the customer say?' }
};
var MG_ALL_STAGES = ['intake', 'range', 'labour', 'parts', 'signoff', 'contacted', 'waiting', 'waiting2', 'ready', 'later',
  'booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog', 'done', 'accounts', 'receivable', 'review', 'followup'];
var MG_DEPTS = [
  ['Sales 1', ['intake', 'range', 'labour', 'parts', 'signoff']],
  ['Sales 2', ['contacted', 'waiting', 'waiting2', 'ready', 'later']],
  ['Operations', ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog', 'done']],
  ['Accounts', ['accounts', 'receivable']],
  ['Aftercare', ['review', 'followup']]
];
var MG_STAGE_NAME = { intake: 'Intake', range: 'Price range', labour: 'Labour estimate', parts: 'Parts estimate', signoff: 'Sign-off',
  contacted: 'Quote sent', waiting: 'Awaiting day 1', waiting2: 'Awaiting day 2', ready: 'Deposit & T&Cs', later: 'Still interested',
  booked: 'Booked', po: 'POs to raise', raised: 'POs raised', so: 'SOs to raise', soraised: 'SOs raised', checkin: 'Vehicle check-in',
  authwait: 'Awaiting authority', inprog: 'In progress', done: 'Work complete', accounts: 'Accounts', receivable: 'Receivable',
  review: 'Review / referral', followup: 'Follow-up call', lost: 'Lost (duplicate / not going ahead)' };   // 3 Dec 2026 (Logan: same powers as Claude): Logan / Sudha can have a job marked Lost
var MG_DONE_RE = /\b(done|finished|complete|completed|ready (for|to) (collect|collection|go))\b/i;
var MG_IN_RE = /^\s*(in|it'?s in|here|arrived|yes|yep|yeah|it'?s here|dropped off|on site)\b/i;
var MG_NOTIN_RE = /\b(not here|not in|no show|hasn'?t (come|arrived|turned up)|not (arrived|turned up)|no)\b/i;
var MG_LIMIT = { msgs: 25, perPersonRun: 2, perPersonHour: 8 };
// 30 Nov 2026 stress test: switching on with a full board would have sent Ali ~50
// chases and Logan ~18 sign-offs in the first minute. Each person now gets at most
// 2 new messages a minute and 8 an hour; the rest wait their turn (oldest first).
var MG_PAGE = 1000;                   // Supabase's max rows per request

/* ------------------------------------------------------------------ roster */
// 8 Dec 2026: the pipeline's mechanics list (__mechanics__) had never been saved, so tomorrow's plan had nobody to give
// cars to. Fall back to the workshop app's sign-in list: active kith_staff with a mechanic role (Usman, Janaka, …).
function mgMechanics() {
  var C = CacheService.getScriptCache(), hit = C.get('MG_MECHS'); if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var out = mgMechanics0(); apSafe(function () { C.put('MG_MECHS', JSON.stringify(out), 3600); }); return out;
}
function mgMechanics0() {
  var m = (apGetRow('__mechanics__').data || {}).mechanics || [];
  if (m.length) return m;
  var r = apSb('kith_staff?select=name,role,active&limit=200');
  return (r && r.code < 300 && Array.isArray(r.data) ? r.data : []).filter(function (x) { return x && x.name && x.active !== false && /mech|tech/i.test(String(x.role || '')); }).map(function (x) { return x.name; });
}
function mgStaff(cfg) {
  var list = cfg && Array.isArray(cfg.staff) && cfg.staff.length ? cfg.staff : MG_STAFF_DEFAULT;
  return list.filter(function (p) { return p && p.name && !p.left; }).map(function (p) {
    var x = JSON.parse(JSON.stringify(p)); x.wa = apIntl(x.wa);
    if (!x.wa) {                                         // a blank number on the page falls back to the one in the code
      var d = MG_STAFF_DEFAULT.filter(function (q) { return q.name.toLowerCase() === String(x.name).toLowerCase(); })[0];
      if (d && d.wa) x.wa = apIntl(d.wa);
    } x.roles = x.roles || []; x.alwaysFor = x.alwaysFor || [];
    // 1 Dec 2026 (Logan): remote staff are only chased while they're actually logged into the CRM
    if (x.crmOnline == null) x.crmOnline = !!x.wa && x.wa.indexOf('44') !== 0;
    return x;
  });
}
function mgrStaffNumbers() {
  var c = apSafe(function () { return CacheService.getScriptCache().get('mg-staff-nums'); }, null);
  if (c) return c.split(',').filter(Boolean);
  return MG_STAFF_DEFAULT.map(function (p) { return apIntl(p.wa); }).filter(Boolean);
}
function mgLogan(staff) { return staff.filter(function (p) { return p.roles.indexOf('director') >= 0; })[0] || null; }
function mgHas(p, role) { return !!p && p.roles.indexOf(role) >= 0; }
var MG_SEEN = null, MG_ONLINE_MIN = 30, MG_BUDGET_MS = 150e3, MG_ONE_MIN = 20;
// Who has had the CRM open recently (rows __seen__<name>, written by the CRM every 2 min)
function mgLoadSeen() {
  var r = apSb('jobs?select=id,data&id=like.__seen__*&limit=100');
  MG_SEEN = {};
  if (r.code < 300 && Array.isArray(r.data)) r.data.forEach(function (x) { var d = x.data || {}; if (d.name) MG_SEEN[String(d.name).toLowerCase()] = Number(d.ms) || Date.parse(d.at) || 0; });
  return MG_SEEN;
}
function mgOnline(p, now) {
  if (!p || !p.crmOnline || !MG_SEEN || !Object.keys(MG_SEEN).length) return true;   // no presence data yet → don't block
  var seen = MG_SEEN[String(p.crmName || p.name).toLowerCase()] || 0;
  return now - seen <= MG_ONLINE_MIN * 60e3;
}
function mgOnShift(p, now, role) {
  if (!p) return false;
  if (!mgOnline(p, now)) return false;
  if (p.always || (role && p.alwaysFor.indexOf(role) >= 0)) return true;
  if (p.off && p.off.indexOf(apLondon(new Date(now), 'yyyy-MM-dd')) >= 0) return false;
  var tz = p.tz || 'Europe/London', d = new Date(now);
  var dow = parseInt(Utilities.formatDate(d, tz, 'u'), 10) % 7;
  if ((p.days || [1, 2, 3, 4, 5]).indexOf(dow) < 0) return false;
  var mins = parseInt(Utilities.formatDate(d, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(d, tz, 'm'), 10);
  return mins >= mgMins(p.start || '08:00') && mins < mgMins(p.end || '17:00');
}
// coverFrom: steps in from this time (to their normal end) when nobody else with the role is on shift
function mgCovers(p, now) {
  if (!p || !p.coverFrom) return false;
  var x = JSON.parse(JSON.stringify(p)); x.start = p.coverFrom; x.alwaysFor = [];
  return mgOnShift(x, now, null);
}
function mgHash(t) { var h = 0, x = String(t || ''); for (var i = 0; i < x.length; i++) h = (h * 31 + x.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + x.length; }
function mgMins(hm) { var m = String(hm || '').match(/^(\d{1,2}):(\d{2})/); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : 0; }
function mgOwners(j, rule, staff) {
  var named = rule.who ? j[rule.who] : '';
  var withRole = staff.filter(function (p) { return mgHas(p, rule.role); });
  var first = named ? withRole.filter(function (p) { return p.name.toLowerCase() === String(named).trim().toLowerCase(); }) : [];
  return first.concat(withRole.filter(function (p) { return first.indexOf(p) < 0; }));
}
function mgPick(owners, now, role) {
  var on = owners.filter(function (p) { return mgOnShift(p, now, role); });
  if (!on.length) on = owners.filter(function (p) { return mgCovers(p, now); });   // e.g. Logan mornings when Sudha's off
  return on.filter(function (p) { return p.wa; })[0] || on[0] || null;
}
function mgPickRole(R, role, notName) {
  return mgPick(R.staff.filter(function (p) { return mgHas(p, role) && p.name !== notName; }), R.now, role);
}

/* -------------------------------------------------------------- the step */
function mgrStep(out, now, fast) {
  var mode = mgMode();
  if (mode === 'off') return;
  AP_TEMPLATES.manager = function (m) { return ['kith_staff_alert', [apOneLine(m.text, 200)]]; };
  AP_TEMPLATES.noshow = function (m, ctx) { var j = ctx.job || {}; return ['kith_booking_today', [apFirst(j.name || ''), m.bookedTime ? apNiceTime(m.bookedTime) : 'today']]; };
  AP_TEMPLATES.car_ready = function () { return null; };
  var live = mode === 'on';
  // 1 Dec 2026 (stress test): if reading Joseph's own memory fails (network blip), skip this minute —
  // running with a blank memory resent alerts and answers.
  var cr = apSb('jobs?id=eq.__manager__&select=data,updated_at');
  if (cr.code >= 300 || !Array.isArray(cr.data)) { out.notes.push('manager: could not read his state (' + cr.code + ') — skipped this minute'); return; }
  var cfg = (cr.data[0] && cr.data[0].data) || {};
  var S = {}; Object.keys(MG_SETTINGS_DEFAULT).forEach(function (k) { S[k] = cfg.settings && cfg.settings[k] != null ? cfg.settings[k] : MG_SETTINGS_DEFAULT[k]; });
  var limits = (cfg.settings && cfg.settings.limits) || {};
  var staff = mgStaff(cfg);
  apSafe(function () { mgLoadSeen(); });
  apSafe(function () { CacheService.getScriptCache().put('mg-staff-nums', staff.map(function (p) { return p.wa; }).filter(Boolean).join(','), 21600); });

  var leads = (apGetRow('__leads__').data || {}).leads || [];
  // Supabase returns at most 1000 rows a request, so read the live jobs in pages
  var rows = [];
  for (var off = 0; off < 10000; off += MG_PAGE) {
    var res = apSb('jobs?select=id,data&data-%3E%3Estage=in.(' + MG_ALL_STAGES.join(',') + ')&order=id&limit=' + MG_PAGE + '&offset=' + off);
    if (res.code >= 300 || !Array.isArray(res.data)) { out.notes.push('manager: could not read jobs ' + res.code); return; }
    rows = rows.concat(res.data);
    if (res.data.length < MG_PAGE) break;
  }
  var jobs = rows.map(function (r) { var j = r.data || {}; j.id = j.id || r.id; return j; })
    .filter(function (j) { return j && !j.mergedInto && !j.deleted && String(j.id).indexOf('__') !== 0 && !/^acc-/.test(String(j.id)); });   // 14 Dec: accident claims are chased on their own board (mgBoards), not as pipeline jobs

  var R = { msgs: [], acts: [], escal: [], jobLog: {}, now: now, live: live, key: live ? 'mgr' : 'mgrTest', staff: staff, logan: mgLogan(staff), S: S,
            pending: mgCopy(cfg.pending, []), leadPings: mgCopy(cfg.leadPings, {}), daily: mgCopy(cfg.daily, {}), items: mgCopy(cfg.items, {}),
            chatPings: mgCopy(cfg.chatPings, {}), lastAsk: mgCopy(cfg.lastAsk, {}), openAsk: mgCopy(cfg.openAsk, {}), lastAsk0: mgCopy(cfg.lastAsk, {}), handled: mgCopy(cfg.handled, {}), jobsById: {}, jobs: jobs,
            leads: leads,
            sentLog: mgCopy(cfg.sentLog, {}), sentRun: {}, held: 0,
            pos: apSafe(function () { return (apGetRow('__pos__').data || {}).pos || []; }, []),
            jobNos: apSafe(function () { return (apGetRow('__jobnos__').data || {}).map || {}; }, {}),
            subs: apSafe(function () { return (apGetRow('__subs__').data || {}).subs || []; }, []),
            mechanics: apSafe(function () { return mgMechanics(); }, []) };
  R.cfg = cfg; mgTasks(R, cfg);   // tasks people gave Joseph (3 Dec)
  // 1 Dec 2026 (stress test): if the last run queued messages but couldn't save Joseph's state,
  // this run would redo the same work and send it all again — skip exactly what it already sent.
  R.skipKeys = {}; R.sentKeys = [];
  apSafe(function () { var u = JSON.parse(CacheService.getScriptCache().get('mg-unsaved') || '[]'); u.forEach(function (k) { R.skipKeys[k] = 1; }); });
  R.inbox = mgInbound(leads, cfg.lastAsk || {}, apSafe(function () { return (apGetRow('__waref__').data || {}).map || {}; }, {}));
  // 1 Dec 2026 (stress test): a reply already taken as the answer to one chase stays used in later
  // runs — before, the same "done" could answer a different job's chase every run (and send a receipt each time).
  R.usedMsgs = mgCopy(cfg.usedMsgs, {});
  R.which = mgCopy(cfg.which, {});
  Object.keys(R.usedMsgs).forEach(function (k) { if (R.usedMsgs[k] < now - 3 * 864e5) delete R.usedMsgs[k]; });
  ['Joseph', 'Aisha'].forEach(function (a) { Object.keys(R.inbox[a]).forEach(function (wa) {
    R.inbox[a][wa].forEach(function (x) { if (R.usedMsgs[wa + ':' + x.t]) x.used = true; });
  }); });
  MG_R = R;
  R.leadsByPhone = {}; leads.forEach(function (l) { var n = l && apIntl(l.phone); if (n) R.leadsByPhone[n] = l; });
  jobs.forEach(function (j) { R.jobsById[j.id] = j; });
  // R.sayNow: answers, warnings and reports — never held. R.say: chases and pings — capped per person.
  R.fast = !!fast;
  R.sayNow = function (p, text, j, agent, kind) { return R.say(p, text, j, agent, kind, true); };
  R.say = function (p, text, j, agent, kind, now_) {
    agent = agent || 'Joseph';
    if (!p || !p.wa || R.msgs.length >= MG_LIMIT.msgs) return false;
    var sk = p.wa + ':' + (j ? j.id : '') + ':' + mgHash(text);
    if (R.skipKeys[sk]) return true;                     // already sent by the run whose save failed
    if (now_) {
      R.msgs.push(live ? apMsg({ kind: kind || 'manager', jobId: j ? j.id : '', phone: p.wa, route: ['whatsapp'], idSuffix: '-mg' + R.msgs.length + (j ? j.id : ''), text: text + MG_AGENTS[agent] }) : null);
      if (live) R.sentKeys.push(sk);
      R.lastAsk[p.wa] = { agent: agent, t: now };
      return true;
    }
    // only real (live) messages count towards the cap — test-mode runs used it up on 1 Dec
    var hour = (R.sentLog[p.wa] || []).filter(function (t) { return t > now - 3600e3; });
    if (!live) hour = [];
    if ((R.sentRun[p.wa] || 0) >= MG_LIMIT.perPersonRun || hour.length >= MG_LIMIT.perPersonHour) { R.held++; return false; }
    // 1 Dec 2026 (Logan): one job at a time per person, like a conversation — the next
    // question only goes once they've answered the last one (or after MG_ONE_MIN minutes).
    var oa = R.openAsk[p.wa];
    var chase = !!R.chasing;
    if (chase && live && oa && now - oa.t < MG_ONE_MIN * 60e3 && !mgRepliedSince(R, p.wa, oa.t)) { R.held++; return false; }
    R.sentRun[p.wa] = (R.sentRun[p.wa] || 0) + 1;
    if (live && chase) R.openAsk[p.wa] = { t: now, jobId: j ? j.id : '', agent: agent };
    if (live) R.sentLog[p.wa] = hour.concat([now]);
    R.msgs.push(live ? apMsg({ kind: kind || 'manager', jobId: j ? j.id : '', phone: p.wa, route: ['whatsapp'], idSuffix: '-mg' + R.msgs.length + (j ? j.id : ''), text: text + MG_AGENTS[agent] }) : null);
    if (live) R.sentKeys.push(sk);
    R.lastAsk[p.wa] = { agent: agent, t: now };
    return true;
  };

  if (typeof mgSop === 'function') apSafe(function () { mgSop(R); });
  apSafe(function () { alStep(R, leads, cfg, live); });
  apSafe(function () { mgUndoStep(R, jobs, live); });   // 0e. "undo" — puts back Joseph's last invoice / estimate change (2 Dec 2026)
  apSafe(function () { mgCallStep(R, leads, cfg, live); });     // 0f. Sarah followed up, no reply → Elvis calls them (Logan 3 Dec)
  apSafe(function () { mgClaimAlertStep(R, rows, live); });    // 0j. a new accident claim form → Logan told at once (Logan 14 Dec)
  apSafe(function () { mgServiceStep(R, live); });             // 0j. each new lead → its service pipeline (AI, Logan 14 Dec)
  apSafe(function () { mgEmailStep(R, live); });               // 0i. every inbox email sorted and given to someone (Logan 14 Dec)
  apSafe(function () { mgTaskStep(R, cfg, live); });            // 0h. tasks people gave Joseph: chase the owner, report back (Logan 3 Dec)
  apSafe(function () { mgGarageStep(R, jobs, cfg, live); });    // 0g. car already in the workshop, job stuck in estimating / sign-off → Sudha (Logan 3 Dec)
  apSafe(function () { ciStep(R, jobs, cfg, live); });   // 0d. Logan tells Joseph which old check-in cars are really still here
  apSafe(function () { mgInvoiceServer(R, jobs, live); });   // 0c-i. WhatsApp invoice changes Joseph can make himself — no CRM page needed
  apSafe(function () { mgInvoiceNews(R, jobs, live); });   // 0c. invoice changes the CRM made for Logan/Sudha → tell them   // 0b. customer chats that need Logan → his WhatsApp; his reply → Sarah words it and sends it   // 0. Logan's SOP changes (kith-sop-joseph.gs) — before sign-offs, so "YES SOP" never approves a quote
  ['Joseph', 'Aisha'].forEach(function (ag) { Object.keys(R.inbox[ag]).forEach(function (wa) { R.inbox[ag][wa].forEach(function (m) { if (/\b(sop|rate ?card|price ?list)\b/i.test(m.text) && R.logan && wa === R.logan.wa) m.used = true; }); }); });   // SOP messages never answer a sign-off
  mgAnswers(R);                                         // 1. YES / NO to sign-offs and "is it done?"
  // 1 Dec 2026: Apps Script stops a run at 6 min. Past 2½ min Joseph leaves the rest of the jobs
  // for the next minute, so the run still finishes, sends, and writes its heartbeat.
  var t0 = Date.now(), skipped = 0; R.t0 = t0;
  // 1 Dec 2026 (Logan): "Joseph and Aisha must answer within a minute, like Sarah". A WhatsApp from a
  // staff number runs a FAST pass straight from the relay: answers, YES/NO, Sarah-asks-Logan — no job sweep.
  if (!fast) jobs.slice().sort(function (a, b) { return mgStageSince(a) - mgStageSince(b); }).forEach(function (j) {   // 2. every stage, longest stuck first
    var rule = MG_STAGE_RULES[j.stage]; if (!rule) return;
    if (Date.now() - t0 > MG_BUDGET_MS) { skipped++; return; }
    var dyn = rule.dyn ? rule.dyn(j) : 0;                 // e.g. In progress: checked when its labour hours are up
    // 1 Dec 2026 (stress test): one job with bad data (e.g. booked time "25:99") must never stop Joseph for everyone
    try { mgJob(R, j, rule, (dyn || parseFloat(limits[j.stage]) || rule.min) * 60e3); }
    catch (e) { out.notes.push('manager: skipped ' + (j.reg || j.id) + ' — ' + String(e && e.message || e).slice(0, 80)); }
  });
  if (skipped) out.notes.push('manager: ' + skipped + ' jobs left for the next run (time)');
  var late = function () { return Date.now() - t0 > MG_BUDGET_MS + 60e3; };
  if (!fast) {
  if (!late()) mgPdfWaiters(R);                                      // 2b. approved quotes waiting for their PDF
  mgSafety(R);                                          // 2c. safety items → Logan straight away
  mgPoChecks(R);                                        // 2d. POs: ETA missing, parts late
  apSafe(function () { mgQcStep(R); });                 // 2d3. 8 Dec: held 'car ready' messages go once the quality check passes
  apSafe(function () { mgSupplierChase(R); });         // 2d2. 8 Dec: overdue parts → Joseph emails the supplier
  mgCapacity(R);                                        // 2e. day over its labour hours
  mgNoShows(R, leads);                                  // 2f. Sarah: no-show, then a new slot
  mgProgress(R);                                        // 2g. Sarah: progress updates
  mgCollection(R);                                      // 2h. Sarah: collect your car / parking
  apSafe(function () { aiPayList(R); });               // 14 Dec: one numbered 'have these been paid?' list (10:00 + 15:00)
  aiPayReminders(R);                                    // 2i. Sarah (for Aisha): payment reminders, after Sudha's check (12:00)
  apSafe(function () { bfStep(R); });                   // 2j00. 27 Dec: live bank feed (Metro + Revolut) — off until BANKSYNC_KEY is set
  apSafe(function () { aiBankWhy(R); });                // 2j0. Aisha: money out on the bank statement with no reason → asks Sudha why (5 Dec)
  apSafe(function () { aiCashForecast(R); });
  apSafe(function () { aiTillCount(R); });
  apSafe(function () { aiBillsStep(R); });
  apSafe(function () { aiChaseCall(R); });              // 11 Dec: Sudha rings 5 h after Aisha's payment text
  apSafe(function () { aiCarFinance(R); });             // 10 Dec: BCA finance — 90 days to pay each car back              // 10 Dec: regular bills + pay days — reminders before they're due              // 10 Dec: Sudha's end-of-day till count → the cash book
  apSafe(function () { aiVatPack(R); });                // 10 Dec: after each VAT quarter, Sudha gets the pack for Ramesh          // 8 Dec: Monday 09:40 — next 2 weeks' money in vs out (item 19)
  apSafe(function () { aiMonthEnd(R); });               // 7 Dec: 1st of the month 09:30 — last month's P&L, VAT, wages, supplier credits
  apSafe(function () { aiBankMatch(R); });
  apSafe(function () { aiClaimCheck(R); });             // 8 Dec: "I've paid" claims closed within 24 h — accounts asked, then Logan              // 7 Dec: Aisha matches money in on the bank to the jobs it pays; 17:30 what doesn't add up
  apSafe(function () { aiMoneySummary(R); });           // 2j. Aisha: daily money summary to Logan + Sudha (18:00, 5 Dec)
  apSafe(function () { mgScopeStep(R); });              // 2i3. Sarah: once booked, the work list + price breakdown + what's NOT included → customer confirms (Logan 4 Dec)
  mgReviewAsk(R);                                       // 2i2.
  apSafe(function () { mgBadReviews(R); });             // 11 Dec: 1–3 star Google review → Logan at once
  apSafe(function () { mgReviewPush(R); });
  apSafe(function () { mgB2B(R); });
  apSafe(function () { aiInvoiceAsk(R); });             // 29 Dec: Friday 14:00 — suppliers + subcontractors asked for the invoices we're missing
  apSafe(function () { aiInvoiceMail(R); });
  apSafe(function () { mgStuckRoll(R, jobs, limits); });   // 13 Dec: 09:15 + 14:15 — each person's list of jobs not moving in their section
  apSafe(function () { mgBoards(R); });                // 13 Dec: Joseph chases every other board too (claims, recovery, rentals, viewings, cars for sale)
  apSafe(function () { mgKpi(R); });                   // 13 Dec: Mechanical numbers → row __kpi__ daily (Command Centre), Logan on Mondays
  apSafe(function () { mgMarketing(R); });              // 8 Dec: Tue + Fri 10:00 — post ideas from real jobs + where leads came from (item 21)           // 8 Dec: supplier invoices in the inbox → matched to POs (item 18)
  apSafe(function () { mgHcOffer(R); });                // 8 Dec: health check finds red/amber → upsells + Sarah tells the customer
  apSafe(function () { mgSetupCheck(R); });
  apSafe(function () { mgSignoffDigest(R); });          // 8 Dec: long-waiting sign-offs in one list, 3× a day             // 8 Dec: what's still not set up — to Logan, at most every 3 days                    // 7 Dec: fleet & dealer email sequences (b2b.html), replies → Logan            // 7 Dec: past happy customers who were never asked + one reminder
  apSafe(function () { mgSpinAsk(R); });
  apSafe(function () { mgReferralCredits(R); });
  if (R.live) apSafe(function () { mgSeedDirectory(); });   // 5 Dec: Logan — add subcontractor "Ahmed MOTs" (once)
  apSafe(function () { mgLifecycle(R); });
  apSafe(function () { mgXmas(R); });                    // 2i5b. Christmas "we miss you" to past customers, in daily batches (5 Dec)
  apSafe(function () { mgBookedNews(R); });
  apSafe(function () { mgCourtesyDay(R); });
  apSafe(function () { mgPriceCheck(R); });
  apSafe(function () { mgTeamLessons(R); });
  apSafe(function () { mgProblems(R); });
  apSafe(function () { mgPlanTomorrow(R); });           // 7 Dec: 17:00 — tomorrow's cars to mechanics, parts check, each mechanic gets their list                // 7 Dec: Joseph spots patterns — mechanic behind, people ignoring chases, late suppliers, bottlenecks, tomorrow's diary             // 7 Dec: where the team stepped in after Sarah → rules for Logan to OK              // 7 Dec: Sarah's ranges vs what we actually charged — table daily, report Mondays
  apSafe(function () { mgDepositStep(R); });              // 6 Dec: booked + deposit due → Sarah sends a card link, chases, then tells the team             // 6 Dec: courtesy car — day before: unsigned → link again; on the day: workshop told
  apSafe(function () { mgArrivalAsk(R); });              // 2i7b. car checked in → workshop asked for mileage + arrival photos (5 Dec)
  apSafe(function () { mgVoiceBrief(R); });              // 2i7c. morning voice briefing to Logan (5 Dec)
  apSafe(function () { mgUpsellYes(R); });               // 2i8. customer said yes to an upsell in the Sales CRM → workshop + estimator told (5 Dec)              // 2i7. booked → Sudha + parts told what's coming in (5 Dec)               // 2i6. MOT / service reminders + 6-month win-back, once a day (5 Dec)         // 2i5. referral: friend paid → referrer gets £20 credit (5 Dec)                // 2i4. spin-the-wheel thank-you, separate from the review (5 Dec) Sarah: Google review + referral code the day after it's paid
  aiWarranty(R);                                        // 2j. Aisha: warranty claims → paid → customer refunded
  mgSubs(R);                                            // 3. subcontractor bookings
  aiReturns(R);                                         // 4. Aisha: return orders
  aiPayList(R);                                         // 5. Aisha: suppliers to pay
  mgLeads(R, leads);                                    // 6. customers waiting
  apSafe(function () { mgQuoteRescue(R, leads); });
  apSafe(function () { mgPhotoQuote(R, leads); });
  apSafe(function () { mgRegLookup(R, leads); });       // 6a4. 8 Dec: reg in the chat → DVLA lookup; MOT due → Sarah offers it (items 24/25)      // 6a3. 8 Dec: customer photos → damage read by panel for the estimator (item 23)     // 6a2. 8 Dec: price push-back → Logan/estimator can BEAT it
  apSafe(function () { mgReschedule(R, leads); });      // 6a. 8 Dec: customer asks to move their booking → team gets MOVE <reg>
  mgChats(R, leads);                                    // 6b. every "Needs you" chat → Logan
  mgDaily(R);                                           // 7. Sudha's three checks
  }
  mgQuestions(R, cfg);                                  // 8. staff asking / telling Joseph / Aisha
  if (!fast) mgWhichRemind(R);                          // 8b. "which job?" not answered in 2 h → one reminder
  if (!fast) {
  mgReports(R, cfg, jobs, limits);                      // 9. Logan's reports
  mgWarn(R, cfg);                                       // 10. warn anyone who keeps ignoring messages
  mgScorecard(R, cfg);                                  // 11. Monday scorecards
  }

  apSafe(function () { mgEveSend(R); });                // 8 Dec: Logan's 17:00–18:00 messages go as one evening report
  var real = R.msgs.filter(Boolean);
  if (real.length) apQueue(real);
  var uc = apSafe(function () { return CacheService.getScriptCache(); }, null);
  if (uc && R.sentKeys.length) apSafe(function () { uc.put('mg-unsaved', JSON.stringify(R.sentKeys.concat(Object.keys(R.skipKeys)).slice(-300)), 1800); });
  if (R.poWrites && R.poWrites.length && live) apCasRow('__pos__', function (d) {
    d = d || {}; d.pos = (d.pos || []).map(function (p) { R.poWrites.forEach(function (w) { if (p && p.id === w.id) w.fn(p); }); return p; }); return d;
  });
  apCasRow('__manager__', function (data) {
    data = data || {};
    data.activity = R.acts.slice().reverse().concat(data.activity || []).slice(0, 1200);
    data.sentLog = R.sentLog;
    data.pending = R.pending; data.leadPings = R.leadPings; data.daily = R.daily; data.items = R.items; data.lastAsk = R.lastAsk; data.openAsk = R.openAsk; if (R.askLogan) data.askLogan = R.askLogan; if (R.ciTidy) data.ciTidy = R.ciTidy; if (R.callAsk) data.callAsk = R.callAsk; if (R.inGarage) data.inGarage = R.inGarage; if (R.tasks) data.tasks = R.tasks; Object.keys(R.handled).forEach(function (k) { if (k.indexOf('nonum:') === 0 && R.handled[k] < now - 2 * 864e5) delete R.handled[k]; }); data.handled = R.handled; data.chatPings = R.chatPings; if (R.relay) data.relay = R.relay; if (R.usedMsgs) data.usedMsgs = R.usedMsgs; if (R.which) data.which = R.which; data.warned = R.warned || data.warned || {};
    if (R.reportKey) { data.reportsSent = data.reportsSent || {}; data.reportsSent[R.reportKey] = R.reportAt; mgTrimKeys(data.reportsSent, 40); }
    if (R.escal.length) data.escalations = R.escal.concat(data.escalations || []).slice(0, 300);
    if (R.reportKey) data.escalations = (data.escalations || []).map(function (e) { if (!e.reportedAt) e.reportedAt = R.reportAt; return e; });
    data.heartbeat = { at: new Date(now).toISOString(), mode: mode, version: MG_VERSION, messages: real.length, events: R.acts.length, held: R.held, secs: Math.round((Date.now() - t0) / 1000), skippedJobs: skipped, fast: !!fast };
    return data;
  });
  if (uc) apSafe(function () { uc.remove('mg-unsaved'); });   // saved — nothing to skip next run
  out.manager = { mode: mode, messages: real.length, events: R.acts.length };
}

// 7 Dec 2026 (Logan: "Joseph's chasing smarter — fewer, sharper chases; learn who answers when; stop chasing things
// that are already moving"). (1) mgMoving: before the first chase, if a person worked on the job since it got there
// (a log line from the pipeline / workshop app / accounts — not an agent) or, while we wait on a customer, the customer
// has messaged since, Joseph waits from that moment instead (at most twice per stage). (2) mgResp: every chase and
// answer is counted per person (last 14 days) → owners who answer more get asked first, and someone who answers under
// 30% of 10+ chases isn't asked twice — the second chase goes to the next person. Monday's 12:30 problem check shows it.
var MG_AGENT_LOG_RE = /joseph|aisha|sarah|autopilot|\(ai\)|🧭|💷|🤖|ai brain|stripe|webhook|new whatsapp enquiry|linked to this job|intake form|came in from|^⚡|^⚠/i;
function mgMoving(R, j, since) {
  var best = 0, who = '';
  (j.log || []).slice(-15).forEach(function (l) { var t = l && mgParseTs(l.t); if (t && t > since && t <= R.now && !MG_AGENT_LOG_RE.test(String(l.s || '') + ' ' + (l.by || '')) && !/^→|moved to|stage/i.test(String(l.s || ''))) { if (t > best) { best = t; who = l.by || 'someone'; } } });
  if (['waiting', 'waiting2', 'authwait', 'ready'].indexOf(j.stage) >= 0) {
    var l = apSafe(function () { return (R.leadsByPhone || {})[apIntl(j.waNumber || j.phone || '')]; }, null);
    ((l && l.messages) || []).forEach(function (m) { if (m && m.dir === 'in' && (m.t || 0) > since && m.t > best) { best = m.t; who = 'the customer (messaged)'; } });
  }
  if (!best || R.now - best > 3 * 3600e3) return 0;                      // 8 Dec (live): only work in the last 3 h counts
  var r = new Number(best); r.who = who; return r;
}
function mgResp(R, name, t, mins) {
  if (!name) return; var all = R.items.resp = R.items.resp || {}, L = all[name] = all[name] || [], cut = R.now - 14 * 864e5;
  if (mins == null) L.push([t, -1, R.chaseStyle || '', parseInt(apLondon(new Date(t), 'H'), 10)]); else { for (var i = L.length - 1; i >= 0; i--) if (L[i][0] === t || (L[i][1] < 0 && Math.abs(L[i][0] - t) < 120e3)) { L[i][1] = mins; break; } }
  all[name] = L.filter(function (x) { return x[0] >= cut; }).slice(-200);
}
// 8 Dec 2026 (Logan: "more" — item 6, Joseph learns which chases work). Every chase records its wording style
// ('full' = the long message with the job lines, 'short' = one line) and the hour it went. Per person, over 14 days:
//  • wording — once each style has 4+ chases, Joseph uses the one they answer more (1 in 5 still tries the other);
//    before that he alternates.
//  • timing — a FIRST ask is held (up to 2 h) when this person almost never answers at this hour (under 30%, 4+
//    asks) but usually answers in the next 2 hours (60%+, 4+ asks). Reminders and anything urgent are never held.
function mgChaseStats(R, name) {
  var L = ((R.items.resp || {})[name] || []).filter(function (x) { return R.now - x[0] > 3 * 3600e3 || x[1] >= 0; });
  var by = function (f) { var o = {}; L.forEach(function (x) { var k = f(x); if (k == null || k === '') return; var b = o[k] = o[k] || { n: 0, a: 0 }; b.n++; if (x[1] >= 0) b.a++; }); return o; };
  return { style: by(function (x) { return x[2]; }), hour: by(function (x) { return x[3]; }) };
}
function mgChaseStyle(R, name, seed) {
  var s = mgChaseStats(R, name).style, f = s.full || { n: 0, a: 0 }, sh = s.short || { n: 0, a: 0 };
  if (f.n < 4 || sh.n < 4) return f.n <= sh.n ? 'full' : 'short';
  var best = f.a / f.n >= sh.a / sh.n ? 'full' : 'short';
  var hsh = 0; String(seed || '').split('').forEach(function (ch) { hsh = (hsh * 31 + ch.charCodeAt(0)) % 9973; });
  return hsh % 5 === 4 ? (best === 'full' ? 'short' : 'full') : best;   // 1 in 5 jobs still try the other
}
function mgChaseHold(R, j, who) {
  var h = mgChaseStats(R, who.name).hour, now = parseInt(apLondon(new Date(R.now), 'H'), 10), rate = function (b) { return b && b.n >= 4 ? b.a / b.n : null; };
  var here = rate(h[now]); if (here == null || here >= 0.3) return false;
  var later = [now + 1, now + 2].map(function (k) { return rate(h[k]); }).filter(function (r) { return r != null && r >= 0.6; });
  if (!later.length) return false;
  var k = 'chold:' + j.id + ':' + j.stage + ':' + who.name, since = R.items[k] || (R.items[k] = R.now);
  return R.now - since < 2 * 3600e3;
}
function mgChaseLearnText(R) {
  return R.staff.filter(function (p) { return p.wa && !mgHas(p, 'director'); }).map(function (p) {
    var st = mgChaseStats(R, p.name), f = st.style.full, sh = st.style.short, bits = [];
    if (f && sh && f.n >= 4 && sh.n >= 4) { var fr = f.a / f.n, sr = sh.a / sh.n; if (Math.abs(fr - sr) >= 0.15) bits.push((sr > fr ? 'short messages' : 'full messages') + ' (' + Math.round(Math.max(fr, sr) * 100) + '% vs ' + Math.round(Math.min(fr, sr) * 100) + '%)'); }
    var hs = Object.keys(st.hour).filter(function (k) { return st.hour[k].n >= 4; }).map(function (k) { return { h: +k, r: st.hour[k].a / st.hour[k].n }; }).sort(function (a, b) { return b.r - a.r; });
    if (hs.length >= 2 && hs[0].r - hs[hs.length - 1].r >= 0.3) bits.push('best around ' + hs[0].h + ':00, worst around ' + hs[hs.length - 1].h + ':00');
    return bits.length ? '• ' + p.name + ': ' + bits.join('; ') : '';
  }).filter(Boolean).join('\n');
}
function mgRespRate(R, name) {
  var L = ((R.items.resp || {})[name] || []).filter(function (x) { return R.now - x[0] > 3 * 3600e3 || x[1] >= 0; });
  if (!L.length) return null; var ans = L.filter(function (x) { return x[1] >= 0; });
  return { n: L.length, rate: ans.length / L.length, mins: ans.length ? Math.round(ans.reduce(function (a, x) { return a + x[1]; }, 0) / ans.length) : null };
}
function mgByReply(R, owners) {
  return owners.map(function (p, i) { var r = mgRespRate(R, p.name); return { p: p, i: i, s: r && r.n >= 5 ? r.rate : 0.7 }; })
    .sort(function (a, b) { return (b.s - a.s) || (a.i - b.i); }).map(function (x) { return x.p; });
}

/* ------------------------------------------------- the chase, for one job */
function mgJob(R, j, rule, limit) {
  var now = R.now, agent = rule.agent || 'Joseph', st = j[R.key] || {}, logFrom = (R.jobLog[j.id] || []).length;
  if (st.stage !== j.stage || st.stageAt !== (j.stageAt || 0)) st = { stage: j.stage, stageAt: j.stageAt || 0, round: 0, chases: [] };
  if (rule.check && !rule.check(j)) return;
  var anchor = Math.max(mgStageSince(j), st.anchor || 0);
  if (rule.booked) { var due = mgBookedDue(j, now); if (!due) return; anchor = Math.max(due, st.anchor || 0); }
  if (!anchor) return;
  var cur = st.chases.filter(function (c) { return c.round === st.round; });
  var last = cur[cur.length - 1];
  var changed = false, patch = null;

  if (last && !last.repliedAt && last.wa && !rule.signoff) {
    var rep = mgReplyAfter(R, agent, last.wa, last.t, mgReg(j));
    if (rep) {
      last.repliedAt = rep.t; last.reply = apOneLine(rep.text, 300); mgResp(R, last.name, last.t, Math.max(0, Math.round((rep.t - last.t) / 60e3)));
      st.round++; st.anchor = rep.t; changed = true;
      mgAct(R, 'reply', j, last.name, last.name + ' replied to ' + agent + ': "' + apOneLine(rep.text, 160) + '"', null, null, agent);
      patch = mgOnReply(R, j, rule, last, rep);
      var by = R.staff.filter(function (p) { return p.name === last.name; })[0];
      if (patch && patch.receipt && by) {                         // 5 Dec: Aisha's payment answers — say what was recorded, ask what's missing
        if (R.live || true) R.sayNow(by, patch.receipt + (patch.ask ? '\n' + patch.ask : ''), j, agent);
        if (patch.ask && by.wa) st.chases.push({ round: st.round, n: 1, name: by.name, wa: by.wa, t: R.now + 1, at: apTs(new Date(R.now)), agent: agent, followUp: true });
        by = null;                                               // no second "Got it" receipt
      }
      // 1 Dec 2026 (Logan): "why isn't Joseph replying" — every answer gets a one-line receipt saying which job it went on
      // stress test: a reply picked up later (e.g. overnight) is logged on the job but gets no 3am receipt
      if (by && R.live && R.now - rep.t <= 30 * 60e3) R.sayNow(by, '👍 Got it — ' + mgVehLine(j) + (j.name ? ' · ' + j.name : '') + ': "' + apOneLine(rep.text, 120) + '" is on the job.' +
        '\nIf that was about a different car, send it again with the reg.', j, agent);
    }
  }
  if (!changed && !rule.signoff) {
    var touch = !cur.length && now - anchor >= limit ? mgMoving(R, j, anchor) : 0;      // 7 Dec: someone's already on it → wait
    if (touch && (st.waited || 0) < 2) { st.anchor = touch; st.waited = (st.waited || 0) + 1; changed = true; mgAct(R, 'note', j, 'Joseph', mgT(R) + 'Not chasing — ' + touch.who + ' worked on it ' + Math.round((now - touch) / 60e3) + ' min ago'); }
    else if (!cur.length && now - anchor >= limit) {
      var who = mgAishaTo(R, rule) || mgPick(mgByReply(R, mgOwners(j, rule, R.staff)), now, rule.role);
      if (who) changed = mgChase(R, j, st, who, 1, rule);
      else if (!st.noOneAt) { st.noOneAt = now; changed = true; }
    } else if (cur.length === 1 && now - last.t >= (rule.again || R.S.chaseAgainMin) * 60e3) {
      var same = R.staff.filter(function (p) { return p.name === last.name; })[0];
      var slow = same && mgRespRate(R, same.name), alt = slow && slow.n >= 10 && slow.rate < 0.3 && mgPick(mgByReply(R, mgOwners(j, rule, R.staff).filter(function (p) { return p.name !== last.name; })), now, rule.role);
      if (same && mgAishaTo(R, rule) === same) changed = mgChase(R, j, st, same, 2, rule);   // 9 Dec: Aisha's questions stay with Logan
      else if (alt) changed = mgChase(R, j, st, alt, 2, rule);                                 // 7 Dec: they rarely answer → ask someone else
      else if (same && mgOnShift(same, now, rule.role)) changed = mgChase(R, j, st, same, 2, rule);
      else {                                                         // their shift ended — whoever's on now (Sudha → Logan)
        var next = mgPick(mgOwners(j, rule, R.staff).filter(function (p) { return p.name !== last.name; }), now, rule.role);
        if (next) changed = mgChase(R, j, st, next, 2, rule);
      }
    } else if (cur.length >= 2 && now - last.t >= R.S.escalateMin * 60e3 && st.escalatedRound !== st.round && !rule.noEscalate) {
      st.escalatedRound = st.round; changed = true;
      var e = { t: now, at: apTs(new Date(now)), jobId: j.id, reg: mgReg(j), stage: j.stage, name: last.name, agent: agent,
        text: mgReg(j) + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' — ' + cur.map(function (c) { return c.name + ' ' + c.at.slice(-5); }).join(', ') + ', no reply' };
      R.escal.push(e);
      mgAct(R, 'escalate', j, 'Logan', 'No reply from ' + last.name + ' after two chases — on Logan\'s report', null, null, agent);
      if (R.S.instant && R.logan) R.say(R.logan, '🔴 ' + e.text, j, agent);
    }
  }
  if (!changed && rule.signoff && !j.approvedAwaitingPdf && !R.items['quotefail:' + j.id] && now - anchor >= limit && !mgAutoSendWhyNot(R, j)) {
    R.pending = R.pending.filter(function (q) { return !(q.jobId === j.id && q.type === 'signoff' && !q.answer); });
    mgSendQuote(R, j, 'Joseph (auto, under £' + mgAutoLimit(R) + ')', 'auto-approved under the limit');
    mgAct(R, 'approve', j, 'Joseph', 'Auto-approved (retail mechanical, £' + (parseFloat(j.quote) || parseFloat(j.finalEst) || 0).toFixed(2) + ' ≤ £' + mgAutoLimit(R) + ') — no sign-off needed');
    return;
  }
  // 1 Dec 2026 (stress test): one waiting sign-off used to message Logan every 30 min all night (48 a day).
  // Now: 8am–8pm only, and reminders space out — 30 min, 1 h, 2 h, then every 4 h. Reports still list them.
  var soHour = parseInt(apLondon(new Date(now), 'H'), 10), soDay = soHour >= 8 && soHour < 20;
  var soGap = Math.min(240, (parseFloat(R.S.signoffEveryMin) || 30) * Math.pow(2, Math.max(0, cur.length - 1))) * 60e3;
  // 2 Dec 2026 (live): Elvis hit "not signed off" in the CRM and had to screenshot it to Logan. Now the CRM's
  // "Ask Logan now" puts j.signoffAsk on the job → Joseph sends the sign-off straight away (7am–10pm), saying who's waiting.
  var sAsk = j.signoffAsk;
  if (!changed && rule.signoff && R.logan && sAsk && sAsk.t > (st.askDone || 0) && soHour >= 7 && soHour < 22 && !j.approvedAwaitingPdf) {
    if (mgSignoffPack(R, j, st, cur.length + 1, sAsk) !== false) { st.askDone = sAsk.t; changed = true; }
  }
  if (!changed && rule.signoff && R.logan && soDay) {
    if (!cur.length && !j.approvedAwaitingPdf && now - anchor >= limit) { changed = mgSignoffPack(R, j, st, 1) !== false; }
    // 9 Dec 2026 (live: ~40 "Still waiting for your sign-off" messages to Logan in a day): no per-job reminders at all
    // now — one message per job, then it's in the sign-off list (08:30 / 13:00 / 17:30) until he answers.
    else if (R.S.signoffReminders === true && cur.length >= 1 && cur.length < 3 && !j.approvedAwaitingPdf && !(R.pending.some(function (q) { return q.jobId === j.id && q.type === 'signoff' && q.answer; })) &&
             now - last.t >= soGap) { changed = mgSignoffPack(R, j, st, cur.length + 1) !== false; }
    // 8 Dec 2026 (live: 13 separate "still waiting for your sign-off" messages to Logan in a day): after 3 messages for
    // one job, it stops being chased on its own and goes in the sign-off digest instead (mgSignoffDigest, 3× a day).
  }
  if (!changed) return;
  var key = R.key, lines = (R.jobLog[j.id] || []).slice(logFrom);
  var saved = apCasJob(j.id, function (x) {
    if (x.stage !== j.stage) return null;
    x[key] = st;
    if (patch && R.live) patch(x);
    x.log = (x.log || []).concat(lines.map(function (s) { return { t: apTs(), s: s }; }));
    return x;
  });
  if (saved) { R.jobsById[j.id] = saved; if (patch && R.live && patch.after) patch.after(saved); }
  j[key] = st;
}

function mgChase(R, j, st, who, n, rule) {
  var agent = rule.agent || 'Joseph';
  var ask = typeof rule.ask === 'function' ? rule.ask(j) : rule.ask;
  if (['checkin', 'inprog'].indexOf(j.stage) >= 0) ask += j.mechanic ? ' (' + j.mechanic + ' is on it.)' : ' Also, which mechanic is on it?';
  var what = mgWhat(j);
  if (who.wa && n === 1 && !rule.urgent && apSafe(function () { return mgChaseHold(R, j, who); }, false)) return false;   // 8 Dec: better hour coming
  var style = who.wa ? apSafe(function () { return mgChaseStyle(R, who.name, j.id + ':' + j.stage + ':' + n); }, 'full') : 'full';
  var text = style === 'short'
    ? (agent === 'Aisha' ? '💷 ' : '🧭 ') + (n === 1 ? 'Hi ' + who.name : who.name + ', again') + ' — ' + mgReg(j) + (what ? ' (' + apOneLine(what, 50) + ')' : '') + ': ' + ask
    : (n === 1 ? (agent === 'Aisha' ? '💷 Hi ' : '🧭 Hi ') + who.name + ', ' : (agent === 'Aisha' ? '💷 ' : '🧭 ') + who.name + ', following up: ') + mgVehLine(j) + ' — ' + ask +
    (what || j.name ? '\n\nJob: ' + [j.name, what].filter(Boolean).join(' · ') : '');
  st.chases.push({ round: st.round, n: n, name: who.name, wa: who.wa || '', t: R.now, at: apTs(new Date(R.now)), noNumber: !who.wa, agent: agent });
  if (!who.wa) { mgAct(R, 'no-number', j, who.name, 'Could not ask ' + who.name + ' — no WhatsApp number on the manager page', null, null, agent); return true; }
  R.chasing = true; var said = R.say(who, text, j, agent); R.chasing = false;
  if (!said) { st.chases.pop(); return false; }
  R.chaseStyle = style; mgResp(R, who.name, R.now, null); R.chaseStyle = '';
  if (st.chases.length) st.chases[st.chases.length - 1].style = style;
  mgAct(R, n === 1 ? 'chase' : 'chase2', j, who.name, mgT(R) + (n === 1 ? 'Asked ' : 'Asked again ') + who.name + ' (' + (MG_STAGE_NAME[j.stage] || j.stage) + '): ' + apOneLine(ask, 90), null, null, agent);
  return true;
}

// What a reply means for the job. Returns a patch for the job, or null.
function mgOnReply(R, j, rule, chase, rep) {
  var main = mgOnReply0(R, j, rule, chase, rep), mech = mgMechFromReply(R, j, rep.text, chase.name);
  if (!mech) return main;
  if (!main) return mech;
  var both = function (x) { mech(x); main(x); }; both.after = main.after; return both;
}
// "Ahmad's on it" → sets the job's mechanic (names from the CRM's mechanic list)
function mgMechFromReply(R, j, text, by) {
  if (j.mechanic || !R.mechanics.length || ['booked', 'checkin', 'inprog', 'authwait'].indexOf(j.stage) < 0) return null;
  var t = ' ' + String(text || '').toLowerCase() + ' ';
  var m = R.mechanics.filter(function (n) { return n && new RegExp('[^a-z]' + String(n).toLowerCase().replace(/[^a-z0-9 ]/g, '') + '[^a-z]').test(t); })[0];
  if (!m) return null;
  mgAct(R, 'note', j, by, by + ' says ' + m + ' is on it — set as the mechanic');
  return function (x) { if (!x.mechanic) { x.mechanic = m; x.mechanicSetBy = by + ' (WhatsApp, via Joseph)'; } };
}
function mgOnReply0(R, j, rule, chase, rep) {
  var who = R.staff.filter(function (p) { return p.name === chase.name; })[0];
  if (who && R.items['arr:' + j.id] && /storage\/v1\/object\/public\/|\b\d{1,3}(,\d{3})+\s*miles|\b\d{4,6}\s*miles/i.test(rep.text || '') && mgArrivalPhotos(R, who, String(rep.text) + ' [job ' + j.id + ']')) return null;   // 5 Dec: arrival photos / mileage
  var reg = mgReg(j), text = String(rep.text || '').replace(new RegExp(reg.split('').join('\\s*'), 'i'), '').replace(/^[\s,.:-]+/, '');   // "BK1 in" → "in"
  var trusted = mgHas(who, 'workshop') || mgHas(who, 'director');          // Sudha's (or Logan's) word is enough
  if (MG_DONE_RE.test(text) && ['inprog', 'checkin', 'authwait'].indexOf(j.stage) >= 0) {
    if (trusted) return mgMoveTo(R, j, 'done', chase.name + ' said done ("' + apOneLine(text, 60) + '")', function (x) { x.doneConfirmedBy = chase.name; x.doneConfirmedAt = apTs(); });
    mgAskConfirm(R, j, chase.name, text);
    return null;
  }
  if (rule.booked) {
    if (MG_IN_RE.test(text)) return mgMoveTo(R, j, 'checkin', chase.name + ' says the car is in ("' + apOneLine(text, 60) + '")', function (x) { x.arrivedAt = apTs(); });
    if (MG_NOTIN_RE.test(text)) { mgNoShow(R, j, chase.name); return null; }
  }
  if (j.stage === 'done' && /\b(collected|picked up|gone|left)\b/i.test(text)) {
    mgAct(R, 'note', j, chase.name, chase.name + ' says the car has been collected');
    return function (x) { x.collectedAt = x.collectedAt || apTs(); x.collectedNotedBy = chase.name; };
  }
  // 5 Dec 2026 (Logan): "I want to reply to the question 'has this customer paid?' … cash, bank transfer, not paid, partially
  // paid, payment plan … we must record it." Aisha reads the answer, records it on the job and asks what's missing.
  if (j.stage === 'receivable' || (j.stage === 'accounts' && /\b(paid|cash|card|transfer|plan|part)\b/i.test(text))) {
    if (trusted || mgHas(who, 'accounts')) { var pa = aiPayAnswer(R, j, text, chase.name); if (pa) return pa; }
  }
  if (j.stage === 'accounts' && /\binvoiced\b/i.test(text)) {
    mgAct(R, 'note', j, chase.name, chase.name + ' says it has been invoiced', null, null, 'Aisha');
    return function (x) { x.invoicedNotedAt = apTs(); x.invoicedNotedBy = chase.name; };
  }
  return null;                                                    // the reason is logged; the step stays where it is
}
function mgMoveTo(R, j, to, why, extra) {
  mgAct(R, 'move', j, '', mgT(R) + why + ' — moved from ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' to ' + (MG_STAGE_NAME[to] || to) + (to === 'done' ? '. Sarah tells the customer it\'s ready.' : ''));
  var p = function (x) {
    var t = Date.now();
    x.stageHistory = x.stageHistory || []; var l = x.stageHistory[x.stageHistory.length - 1]; if (l && !l.left) l.left = t;
    x.stageHistory.push({ stage: to, at: t, by: 'Joseph (AI manager) — ' + apOneLine(why, 80) });
    x.stage = to; x.stageAt = t;
    if (to === 'lost') { x.noCustomerMsg = true; x.lostReason = x.lostReason || apOneLine(why, 120); }   // never chased or messaged again
    if (extra) extra(x);
  };
  if (to === 'done') p.after = function (x) { mgCarReady(R, x); };
  return p;
}
// Sarah tells the customer their car is ready (she owns customer messages)
// Old jobs (stage reached before customerMsgsFrom) get no automatic customer messages
// 1 Dec 2026 (Logan): STJ (St Joseph's Travel) is Logan's own company — Sarah never chases its bills
var MG_OWN_CO_RE = /\bstj\b|st\.?\s*joseph'?s|\bmrs\.?\s*nava\b/i;
function mgOwnCompany(j) { return MG_OWN_CO_RE.test([j && j.name, j && j.custType, j && j.account, j && j.company].filter(Boolean).join(' ')); }
function mgCustomerOk(R, j, kind) {
  if (!R.S.customerMsgs) return false;
  if (kind === 'payrem' && mgOwnCompany(j)) return false;
  if (j && j.noCustomerMsg && kind !== 'payrem') return false;   // check-in tidy: old cars Logan said had gone — no 'ready' / collection / review messages
  if (kind === 'noshow' || kind === 'rebook' || MG_LIFE_KINDS.indexOf(kind) >= 0) return true;   // reminders are about OLD jobs on purpose
  var from = Date.parse(R.S.customerMsgsFrom || '') || 0;
  return !from || mgStageSince(j) >= from;
}
// 8 Dec 2026 (Logan: "more" — item 16, quality gate). Before Sarah tells a customer their car is ready, the job must
// have: the mileage out, a job sheet, photos, and — if a health check was started — the health check finished. Anything
// missing → the "ready" message is held and the workshop is told exactly what's missing; it goes by itself the minute
// they're added (checked every pass). "QC <reg> OK" sends it anyway. After 90 min still missing, Logan hears too.
// Setting qcGate: false turns it off.
function mgQcMissing(j) {
  var miss = [], mil = String(j.mileageOut || j.mileage || (j.checkIn && j.checkIn.mileage) || (j.healthCheck && j.healthCheck.mileage) || '').replace(/[^0-9]/g, '');
  if (!mil) miss.push('mileage');
  if (!((j.jobSheets || []).length || j.jobSheet || j.jobSheetOffice)) miss.push('job sheet');
  if (!String(j.photos || '').trim() && !(j.photoLinks || []).length && !((j.checkIn || {}).photos || []).length && !(j.donePhotos || []).length) miss.push('photos');
  if (j.healthCheck && j.healthCheck.items && Object.keys(j.healthCheck.items).length && j.healthCheck.status !== 'sent') miss.push('health check (started, not finished)');
  // 11 Dec 2026 (Logan: "as soon as the paint work is done it must be cleaned … there must be a quality check")
  if (apSideOf(j) === 'bodywork' && !(j.bodyQc && j.bodyQc.ok)) miss.push('clean + quality check (tap Finish in the workshop app)');
  return miss;
}
function mgQcHold(R, j, miss) {
  var k = 'qc:' + j.id, st = R.items[k];
  if (st && st.miss === miss.join(',')) return;
  R.items[k] = { t: (st && st.t) || R.now, miss: miss.join(','), told: R.now, reminded: st && st.reminded };
  var text = '🔍 Quality check — ' + mgVehLine(j) + ' is Work Complete, but before Sarah tells the customer it\'s ready, it\'s missing: ' + miss.join(', ') + '.\nAdd ' + (miss.length > 1 ? 'them' : 'it') + ' on the pipeline and the ready message goes by itself, or reply QC ' + mgReg(j) + ' OK to send it now.';
  var seen = {};
  R.staff.filter(function (p) { return p.wa && mgHas(p, 'workshop') && !seen[p.wa] && (seen[p.wa] = 1); }).forEach(function (p) { R.sayNow(p, text, j, 'Joseph'); });
  mgAct(R, 'note', j, 'workshop', mgT(R) + 'Ready message held — missing ' + miss.join(', '), null, text, 'Joseph');
}
function mgQcStep(R) {
  Object.keys(R.items).filter(function (k) { return k.indexOf('qc:') === 0; }).forEach(function (k) {
    var st = R.items[k], j = R.jobsById[k.slice(3)];
    if (!j || j.stage !== 'done' || j.readyMsgSent || st.sent) { if (R.now - (st.t || 0) > 7 * 864e5 || (j && j.readyMsgSent)) delete R.items[k]; return; }
    var miss = mgQcMissing(j);
    if (!miss.length || j.qcOk) { st.sent = R.now; mgCarReady(R, j); mgAct(R, 'note', j, 'Sarah', mgT(R) + 'Quality check passed — ready message sent', null, null, 'Joseph'); return; }
    if (miss.join(',') !== st.miss) return mgQcHold(R, j, miss);
    if (!st.reminded && R.now - st.t > 90 * 60e3 && R.logan && R.logan.wa) { st.reminded = R.now;
      R.sayNow(R.logan, '🔍 ' + mgVehLine(j) + ' has been finished ' + mgAge(R.now - st.t) + ' but the customer hasn\'t been told — still missing ' + miss.join(', ') + '. Reply QC ' + mgReg(j) + ' OK to send the ready message anyway.', j, 'Joseph'); }
  });
}
function mgQcCommand(R, p, text) {
  if (!p || !(mgHas(p, 'director') || mgHas(p, 'workshop'))) return false;
  var m = String(text || '').trim().match(/^qc\s+([A-Za-z0-9 ]{3,10}?)\s+(ok|okay|send|go)\b/i); if (!m) return false;
  var reg = m[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
  var j = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (x) { return mgReg(x) === reg && x.stage === 'done'; })[0];
  if (!j) { R.sayNow(p, '🔍 QC ' + reg + ': no Work Complete job with that reg.', null, 'Joseph'); return true; }
  j.qcOk = p.name;
  if (R.live) apCasJob(j.id, function (x) { x.qcOk = p.name; x.log = (x.log || []).concat([{ t: apTs(), s: '🔍 ' + p.name + ' OK\'d the quality check on WhatsApp (missing: ' + mgQcMissing(x).join(', ') + ')' }]); return x; });
  if (j.readyMsgSent) { R.sayNow(p, '🔍 ' + reg + ': the customer was already told it\'s ready.', j, 'Joseph'); return true; }
  mgCarReady(R, j); var st = R.items['qc:' + j.id]; if (st) st.sent = R.now;
  R.sayNow(p, '✅ ' + mgVehLine(j) + ' — Sarah is telling the customer it\'s ready.', j, 'Joseph');
  return true;
}
// 8 Dec 2026 (Logan: "more" — item 21, marketing agent). Tuesday and Friday 10:00 Joseph sends Logan a marketing pack:
// (1) where the last 7 days' enquiries came from vs the week before, and how many became bookings; (2) up to 3 ready-to-post
// captions for Instagram / Facebook / Google, each built on a REAL job finished in the last 10 days that has photos
// (photo links included) — never a customer's name, reg or price; (3) reviews asked for this week. Captions come from the
// Claude API (ANTHROPIC_API_KEY); without it, plain templates. Logan posts them himself.
function mgMktPhotos(j) {
  var out = String(j.photos || '').split(/[\s,]+/).filter(function (u) { return /^https?:\/\//.test(u); }).concat(mgPhotoLinks(j));
  (j.photoLinks || []).forEach(function (u) { var x = typeof u === 'string' ? u : u && u.url; if (x && /^https?:/.test(x)) out.push(x); });
  ((j.checkIn || {}).photos || []).forEach(function (u) { var x = typeof u === 'string' ? u : u && u.url; if (x && /^https?:/.test(x)) out.push(x); });
  return out.filter(function (u, i, a) { return a.indexOf(u) === i; });
}
function mgMarketing(R) {
  var at = R.S.marketing == null ? '10:00' : R.S.marketing, dow = apLondon(new Date(R.now), 'u'), mins = mgLondonMins(R.now), today = apLondon(new Date(R.now), 'yyyy-MM-dd');
  if (!at || (dow !== '2' && dow !== '5') || mins < mgMins(at) || mins >= mgMins(at) + 120 || R.items['mkt:' + today] || !R.logan || !R.logan.wa) return;
  R.items['mkt:' + today] = R.now;
  var D = 864e5, src = function (l) { var s = String(l.source || l.channel || 'other').toLowerCase(); return /web|site|form/.test(s) ? 'website' : /whats/.test(s) ? 'WhatsApp' : /call|phone/.test(s) ? 'phone' : /google|gbp|maps/.test(s) ? 'Google' : /fb|facebook|insta|meta|ig/.test(s) ? 'Facebook/Instagram' : /email/.test(s) ? 'email' : s.slice(0, 15); };
  var leads = (R.leads || []).filter(function (l) { return l && !l.deleted && !l.junk && l.t; }), wk = {}, prev = {}, booked = 0, n = 0;
  leads.forEach(function (l) { var age = R.now - l.t; if (age < 7 * D) { n++; wk[src(l)] = (wk[src(l)] || 0) + 1; if (l.jobId && ['booked', 'po', 'raised', 'checkin', 'inprog', 'done', 'accounts', 'receivable', 'review', 'followup'].indexOf((R.jobsById[l.jobId] || {}).stage) >= 0) booked++; } else if (age < 14 * D) prev[src(l)] = (prev[src(l)] || 0) + 1; });
  var srcLine = Object.keys(wk).sort(function (a, b) { return wk[b] - wk[a]; }).map(function (k) { var d = wk[k] - (prev[k] || 0); return k + ' ' + wk[k] + (d ? ' (' + (d > 0 ? '+' : '') + d + ')' : ''); }).join(' · ');
  var jobs = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) {
    var t = mgParseTs(j.paidAt) || mgParseTs(j.readyMsgSent) || (['done', 'accounts', 'receivable', 'review', 'followup'].indexOf(j.stage) >= 0 ? mgStageSince(j) : 0);
    return t && R.now - t < 10 * D && mgMktPhotos(j).length && !mgOwnCompany(j) && !R.items['mktjob:' + j.id];
  }).sort(function (a, b) { return mgMktPhotos(b).length - mgMktPhotos(a).length; }).slice(0, 3);
  var posts = [];
  if (jobs.length) {
    var facts = jobs.map(function (j, i) { return (i + 1) + '. ' + [j.make, j.model, j.year].filter(Boolean).join(' ') + ' — ' + apOneLine(mgWhat(j) || j.work || '', 120) + (/body|paint|panel|bumper|dent|scratch/i.test(String(j.work || '') + (j.area || '')) ? ' (bodywork)' : ' (mechanical)'); }).join('\n');
    var out = apSafe(function () { return mgLLM('You write short social posts for KITH Cars, an independent garage and bodyshop in Hackbridge, South London (mechanical repairs, servicing, MOT, bodywork, accident repair). Warm, plain UK English, confident, no hype words like "amazing". Each post: 2–3 sentences about the real job, one line on why locals choose KITH (honest prices, 40% under main dealer on bodywork labour, any insurer), a call to action to WhatsApp us or book at kithcars.com, then 3–5 local hashtags (#Hackbridge #Sutton #Wallington #Carshalton #Croydon etc.). NEVER mention a customer name, number plate or price. Return ONLY a JSON array of strings, one post per job, same order.', 'Jobs finished this week:\n' + facts); }, null);
    var arr = null; apSafe(function () { var t = String(out || ''), a = t.indexOf('['), z = t.lastIndexOf(']'); arr = a >= 0 ? JSON.parse(t.slice(a, z + 1)) : null; });
    jobs.forEach(function (j, i) { R.items['mktjob:' + j.id] = R.now;
      var veh = [j.make, j.model].filter(Boolean).join(' ') || 'this car', what = apOneLine(mgWhat(j) || j.work || 'a repair', 80).toLowerCase();
      posts.push({ text: (arr && arr[i]) || ('Another one done at KITH Cars, Hackbridge — ' + what + ' on a ' + veh + '. Honest prices, proper work, and we keep you posted on WhatsApp the whole way. Need yours looked at? WhatsApp us or book at kithcars.com 🔧\n#Hackbridge #Sutton #Wallington #Carshalton #CarRepair'), photos: mgMktPhotos(j).slice(0, 4) }); });
  }
  var reviews = R.jobs.filter(function (j) { return mgParseTs(j.reviewSentAt) > R.now - 7 * D; }).length;
  var text = '📣 Marketing — ' + apLondon(new Date(R.now), 'EEE d MMM') + '\n\nEnquiries last 7 days: ' + n + (srcLine ? ' — ' + srcLine : '') + ' (change vs the week before in brackets). Booked so far: ' + booked + '.' +
    '\nGoogle reviews asked for this week: ' + reviews + '.' +
    (posts.length ? '\n\nReady to post (photos from the job — pick the best before/after):' + posts.map(function (p, i) { return '\n\n' + (i + 1) + ') ' + p.text + '\n📷 ' + p.photos.join('\n📷 '); }).join('') : '\n\nNo finished jobs with photos this week — ask the workshop for before/after photos on the next few; they make the best posts.');
  R.sayNow(R.logan, text, null, 'Joseph');
  mgAct(R, 'note', null, 'Logan', mgT(R) + 'Marketing pack sent (' + posts.length + ' post ideas)', null, text, 'Joseph');
}
/* ------------------------------------------------------------------------------------------------------------------
   13 Dec 2026 (Logan, Command Centre "Mechanical · Acquire"): the four Mechanical numbers, worked out from the pipeline
   once a day and saved in row __kpi__ (the Command Centre reads it), and sent to Logan every Monday morning.
   • Leads a week (target 30) — new mechanical enquiries in the last 7 days: inbox chats (website, WhatsApp, email,
     social…) plus walk-in / phone jobs that never came through the inbox; one per customer (mobile, else reg).
   • Range → yes (40%) — of the mechanical leads in the last 28 days that were sent a price range, how many said yes
     (range accepted on the job, or went on to book).
   • Lead → booked (35%) — of the mechanical leads in the last 28 days, how many are booked or further on.
   • Average job value (£250) — mechanical jobs PAID in the last 28 days, average bill ex VAT.
   28 days for the rates so people who book a week later still count; trade, own company, staff and junk left out.
------------------------------------------------------------------------------------------------------------------ */
var MG_KPI_TARGETS = { leads: 30, rangeYes: 40, booked: 35, avgJob: 250 };
var MG_KPI_BOOKED = ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog', 'done', 'accounts', 'receivable', 'review', 'followup'];
function mgKpiMech(R, nowMs) {
  var now = nowMs || R.now, D = 864e5, out = { at: new Date(now).toISOString() };
  var jobs = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; });
  var mechJob = function (j) { return j && !apIsBodywork(j) && !mgOwnCompany(j) && !/^acc-/.test(String(j.id || '')) && j.jobType !== 'recovery' && j.jobType !== 'sale' && !j.isInternal; };
  var jobT = function (j) { return mgParseTs(j.createdAt) || ((j.stageHistory || [])[0] || {}).at || 0; };
  var paidT = function (j) { return (j.paid || /^paid/i.test(String(j.payStatus || ''))) ? mgParseTs(j.paidAt) : 0; };
  var booked = function (j) { return !!j && (MG_KPI_BOOKED.indexOf(j.stage) >= 0 || !!paidT(j)); };
  var key = function (phone, reg) { var n = apIntl(phone); return n ? 'p' + n : (reg ? 'r' + String(reg).toUpperCase().replace(/\s+/g, '') : ''); };
  var units = {};
  var add = function (k, t, u) { if (!k || !t) return; var x = units[k] || (units[k] = { t: t, job: null, range: false }); if (t < x.t) x.t = t; if (u.job && (!x.job || booked(u.job))) x.job = u.job; if (u.range) x.range = true; };
  (R.leads || []).forEach(function (l) {
    if (!l || l.deleted || l.junk || l.quiet || (l.noAuto && !l.jobId) || apIsStaff(l.phone) || apIsSupplier(l)) return;
    var t0 = ((l.messages || []).filter(function (m) { return m && m.dir === 'in' && m.t; })[0] || {}).t || l.t || 0;
    if (!t0 || now - t0 > 28 * D) return;
    var tr = l.triage || {}, a = l.agent || {}, j = l.jobId ? R.jobsById[l.jobId] : null;
    if (/b2b|trade|fleet|supplier/i.test(String(a.custType || ''))) return;
    var mech = j ? mechJob(j) : (tr.is_mechanical && !tr.is_bodywork) || (!!a.rangeSent && !AP_BODY_RE.test(String(l.what || '')));
    if (!mech || (!j && !tr.is_work_enquiry && !a.rangeSent && !tr.toSarahAt)) return;
    add(key(l.phone, l.reg), t0, { job: j, range: !!(apLeadRange(l) || a.rangeSent || (j && j.rangeSentAt)) });
  });
  jobs.forEach(function (j) {
    var t = jobT(j); if (!t || now - t > 28 * D || !mechJob(j) || !mgRetail(j) || j.additionalWork || j.splitFrom) return;
    add(key(j.waNumber || j.phone, j.reg), t, { job: j, range: !!j.rangeSentAt });
  });
  var U = Object.keys(units).map(function (k) { return units[k]; });
  var wk = U.filter(function (u) { return now - u.t <= 7 * D; });
  var ranged = U.filter(function (u) { return u.range || (u.job && u.job.rangeSentAt); });
  var yes = ranged.filter(function (u) { return u.job && (u.job.rangeYesAt || u.job.customerYesAt || booked(u.job)); });
  var bk = U.filter(function (u) { return booked(u.job); });
  var paid0 = jobs.filter(function (j) { var p = paidT(j); return p && now - p <= 28 * D && mechJob(j) && aiTotal(j) > 0; });
  // a bill over £20,000 on a mechanical job is a typo (stress test: one £1m slip made the average £139,405) — left out, and said so
  var paid = paid0.filter(function (j) { return aiTotal(j) <= 20000; });
  out.paidOdd = paid0.length - paid.length;
  var pct = function (a, b) { return b ? Math.round(a / b * 100) : null; };
  out.leads = wk.length;
  out.leads28 = U.length; out.ranged = ranged.length; out.yes = yes.length; out.rangeYes = pct(yes.length, ranged.length);
  out.bookedN = bk.length; out.booked = pct(bk.length, U.length);
  out.paidN = paid.length; out.avgJob = paid.length ? Math.round(paid.reduce(function (a, j) { return a + aiTotal(j); }, 0) / paid.length / 1.2) : null;
  return out;
}
function mgKpiLine(k, prev) {
  var T = MG_KPI_TARGETS, mark = function (v, tg) { return v == null ? '⚪' : v >= tg ? '🟢' : '🔴'; };
  var ch = function (v, p) { return prev && p != null && v != null && v !== p ? ' (' + (v > p ? '+' : '') + (v - p) + ')' : ''; };
  return mark(k.leads, T.leads) + ' Leads this week: ' + k.leads + ' (target ' + T.leads + ')' + ch(k.leads, prev && prev.leads) +
    '\n' + mark(k.rangeYes, T.rangeYes) + ' Range → yes: ' + (k.rangeYes == null ? '—' : k.rangeYes + '%') + ' — ' + k.yes + ' of ' + k.ranged + ' (target ' + T.rangeYes + '%)' +
    '\n' + mark(k.booked, T.booked) + ' Lead → booked: ' + (k.booked == null ? '—' : k.booked + '%') + ' — ' + k.bookedN + ' of ' + k.leads28 + ' (target ' + T.booked + '%)' +
    '\n' + mark(k.avgJob, T.avgJob) + ' Average job: ' + (k.avgJob == null ? '—' : '£' + k.avgJob + ' ex VAT') + ' — ' + k.paidN + ' paid jobs (target £' + T.avgJob + ' ex VAT)' + (k.paidOdd ? ' — ' + k.paidOdd + ' bill' + (k.paidOdd > 1 ? 's' : '') + ' over £20k left out (typo?)' : '');
}
function mgKpi(R) {
  var day = apLondon(new Date(R.now), 'yyyy-MM-dd'), mins = mgLondonMins(R.now);
  if (R.S.kpi === false || mins < 6 * 60) return;
  if (!R.items['kpi:' + day]) {
    R.items['kpi:' + day] = R.now;
    var k = mgKpiMech(R);
    if (R.live) apCasRow('__kpi__', function (d) {
      d = d || {}; var m = d.mech || {}; var hist = (m.hist || []).filter(function (h) { return h && h.day !== day; });
      hist.push({ day: day, leads: k.leads, rangeYes: k.rangeYes, booked: k.booked, avgJob: k.avgJob });
      d.mech = Object.assign({}, k, { day: day, targets: MG_KPI_TARGETS, hist: hist.slice(-120) }); return d;
    });
    R.kpiToday = k;
  }
  // Monday (kpiMonday, default 08:30, for 2 h): the four numbers to Logan, with the change since last Monday
  var at = R.S.kpiMonday;
  if (!at || apLondon(new Date(R.now), 'u') !== '1' || mins < mgMins(at) || mins >= mgMins(at) + 120 || R.items['kpimsg:' + day] || !R.logan || !R.logan.wa) return;
  R.items['kpimsg:' + day] = R.now;
  var cur = R.kpiToday || mgKpiMech(R), row = apSafe(function () { return (apGetRow('__kpi__').data || {}).mech || {}; }, {});
  var lastWk = apLondon(new Date(R.now - 7 * 864e5), 'yyyy-MM-dd'), prev = (row.hist || []).filter(function (h) { return h.day === lastWk; })[0] || null;
  var text = '📊 Mechanical — this week\n\n' + mgKpiLine(cur, prev) + '\n\n(Leads = last 7 days. The rates count the last 4 weeks so late bookers count. Bracket = change since last Monday.)';
  R.sayNow(R.logan, text, null, 'Joseph');
  mgAct(R, 'note', null, 'Logan', mgT(R) + 'Mechanical numbers sent', null, text, 'Joseph');
}
function mgCarReady(R, j) {
  if (!mgCustomerOk(R, j, 'car_ready')) return;
  var num = apJobNumber(j); if (!num || j.readyMsgSent) return;
  if (R.S.qcGate !== false && !j.qcOk) { var qcMiss = mgQcMissing(j); if (qcMiss.length) { mgQcHold(R, j, qcMiss); return; } }   // 8 Dec: quality check first
  // 7 Dec 2026 (Logan: "Sarah takes payment … so collection doesn't wait on someone"): retail customer with money still
  // to pay → the ready message carries the balance and a card link (Stripe, same as deposits). Not for fleet/trade/claims.
  var bal = aiBalance(j), link = null, pay = '';
  if (bal >= 1 && mgRetail(j) && !mgOwnCompany(j) && !j.fleetAccount && !apIsClaimJob(j) && !/warranty/i.test([j.work, j.jobType].join(' '))) {
    link = apSafe(function () { return makePayLink({ amount: bal, jobId: j.id, kind: 'balance', reg: j.reg, jobNo: mgKc(R, j) }); }, null);
    pay = link && link.ok ? ' The balance is £' + bal.toFixed(2) + ' — you can pay by card now so you\'re in and out: ' + link.url + ' (or pay when you collect).' : ' The balance to pay on collection is £' + bal.toFixed(2) + '.';
  }
  R.msgs.push(apMsg({ kind: 'car_ready', jobId: j.id, leadId: j.leadId || '', phone: num, route: ['whatsapp', 'sms'], idSuffix: '-rdy' + j.id,
    text: 'Hi ' + apFirst(j.name) + ', good news — your ' + apVeh(j) + ' is ready to collect.' + pay + ' — Sarah, KITH Cars' }));
  apCasJob(j.id, function (x) { x.readyMsgSent = apTs(); if (link && link.ok) x.payLinks = (x.payLinks || []).concat([{ kind: 'balance', url: link.url, amount: bal, at: apTs(), by: 'Sarah' }]);
    x.log = (x.log || []).concat([{ t: apTs(), s: '📲 Sarah told the customer the car is ready' + (link && link.ok ? ' and sent a card link for £' + bal.toFixed(2) : '') + ' (Joseph asked her)' }]); return x; });
}
function mgNoShow(R, j, who) {
  if (!mgCustomerOk(R, j, 'noshow')) { mgAct(R, 'note', j, who, who + ' says the car isn\'t here (customer messages are off, so Sarah didn\'t message them)'); return; }
  var num = apJobNumber(j);
  if (!num) { mgAct(R, 'note', j, who, who + ' says the car isn\'t here — no customer number on the job, so Sarah can\'t ask them'); return; }
  var hm = apOnWayTime(j, j.bookedFor || apLondon(new Date(R.now), 'yyyy-MM-dd'));
  if (R.live) {
    var m = apMsg({ kind: 'noshow', jobId: j.id, leadId: j.leadId || '', phone: num, route: ['whatsapp', 'sms'], idSuffix: '-ns' + j.id,
      text: 'Hi ' + apFirst(j.name) + ', we had your ' + apVeh(j) + ' booked in with us at ' + apNiceTime(hm) + ' today and haven\'t seen you yet — are you still coming in? Just reply and let us know. — Sarah, KITH Cars' });
    m.bookedTime = hm; R.msgs.push(m);
  }
  mgAct(R, 'noshow', j, who, mgT(R) + who + ' says the car isn\'t here — Sarah asked the customer if they\'re still coming');
}

/* -------------------------------------- "is it done?" and sign-off packs */
function mgAskConfirm(R, j, who, said) {
  if (R.pending.some(function (q) { return q.jobId === j.id && q.type === 'done' && !q.answer; })) return;
  var boss = mgPickRole(R, 'workshop', who) || R.logan, reg = mgReg(j);
  var text = '🧭 Is this job done?\n' + mgVehLine(j) + ' · ' + apOneLine(j.work || '', 80) + '\n' + who + ' says: "' + apOneLine(said, 120) + '"\n\nReply YES or NO.';
  var sent = boss && boss.wa ? R.say(boss, text, j) : false;
  R.pending.push({ type: 'done', jobId: j.id, reg: reg, to: boss ? boss.name : '', wa: boss ? boss.wa : '', t: R.now, at: apTs(new Date(R.now)), who: who, said: apOneLine(said, 200), unsent: !sent });
  mgAct(R, 'ask', j, boss ? boss.name : 'Logan', mgT(R) + 'Asked ' + (boss ? boss.name : 'Logan') + ' "is this job done?" after ' + who + ' said: "' + apOneLine(said, 80) + '"');
}
// 8 Dec 2026: "LOST AB12CDE CD34EFG [reason]" from Logan → those quotes waiting at sign-off / quote stages go to Lost
// (never chased or messaged again). Only jobs not yet booked; a reg with two such jobs needs the KC number.
var MG_LOST_FROM = ['intake', 'range', 'labour', 'parts', 'signoff', 'contacted', 'waiting', 'waiting2', 'later'];
// 8 Dec 2026 (Logan: "more" — item 12, reschedules). A booked customer who WhatsApps to move their booking ("can I
// come Thursday instead?") → the advisers + workshop get one message with the new day and how full it is, and reply
// MOVE <reg> (or MOVE <reg> <day>) — Joseph moves the booking on the job and Sarah confirms the new day to the customer.
// Cancellations stay with apHeldForCancel (no reminder, team told). Nothing is moved without a person's MOVE.
var MG_RESCH_RE = /\b(move|moving|change|reschedul\w*|re-?book|swap|push (it |this )?back|bring (it |this )?forward|different day|another day|instead|postpone)\b/i;
var MG_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function mgParseDay(text, now) {
  var t = ' ' + String(text || '').toLowerCase() + ' ', today = apLondon(new Date(now), 'yyyy-MM-dd'), d0 = new Date(today + 'T12:00:00Z');
  var add = function (n) { return new Date(d0.getTime() + n * 864e5).toISOString().slice(0, 10); };
  if (/\btomorrow\b|\btmrw\b|\btmr\b/.test(t)) return add(1);
  if (/\btoday\b/.test(t)) return today;
  for (var i = 0; i < 7; i++) { var rx = new RegExp('\\b(next )?' + MG_DAYS[i].slice(0, 3) + '(' + MG_DAYS[i].slice(3) + ')?\\b'); var m = t.match(rx);
    if (m) { var diff = (i - d0.getUTCDay() + 7) % 7 || 7; return add(diff); } }
  var dm = t.match(/\b(\d{1,2})\/(\d{1,2})\b/); if (dm) { var y = +today.slice(0, 4), mo = +dm[2], dd = +dm[1]; if (mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31) { var c = new Date(Date.UTC(y, mo - 1, dd, 12)); if (c.getTime() < d0.getTime() - 864e5) c = new Date(Date.UTC(y + 1, mo - 1, dd, 12)); return c.toISOString().slice(0, 10); } }
  var th = t.match(/\b(?:the )?(\d{1,2})(?:st|nd|rd|th)\b/); if (th) { var n = +th[1]; if (n >= 1 && n <= 31) { var c2 = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), n, 12)); if (c2.getTime() < d0.getTime()) c2 = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, n, 12)); return c2.toISOString().slice(0, 10); } }
  return null;
}
function mgDayName(d) { return d ? apLondon(new Date(d + 'T12:00:00Z'), 'EEE d MMM') : ''; }
function mgReschedule(R, leads) {
  var mins = mgLondonMins(R.now); if (mins < 7 * 60 || mins >= 21 * 60) return;
  var BOOKED = ['booked', 'po', 'raised', 'so', 'soraised'];
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id] || j0; if (!j.bookedFor || BOOKED.indexOf(j.stage) < 0) return;
    var ls = apLeadsForJob(j, leads, R.now); if (!ls.length) return;
    var since = Math.max(mgStageSince(j) || 0, R.now - 2 * 864e5, (R.items['resch:' + j.id] || {}).t || 0);
    var hit = null;
    ls.forEach(function (l) { (l.messages || []).forEach(function (m) { if (m && m.dir === 'in' && (m.t || 0) > since && MG_RESCH_RE.test(m.text || '') && !AP_CANCEL_IN.test(m.text || '')) {
      var d = mgParseDay(m.text, m.t || R.now); if (d && d !== j.bookedFor && (!hit || m.t > hit.t)) hit = { t: m.t, text: m.text, day: d }; } }); });
    if (!hit) return;
    R.items['resch:' + j.id] = { t: hit.t, day: hit.day, from: j.bookedFor, at: R.now };
    var dh = mgDayHours(R), cap = parseFloat(R.S.capacityHours) || 24, full = dh[hit.day] || 0, h = mgJobHours(j);
    var text = '📅 ' + (j.name || 'Customer') + ' (' + mgVehLine(j) + ') wants to move from ' + mgDayName(j.bookedFor) + ' to ' + mgDayName(hit.day) + ': "' + apOneLine(hit.text, 100) + '"\n' +
      'That day: ' + Math.round(full * 10) / 10 + '/' + cap + ' h booked' + (h ? ' (this job ' + Math.round(h * 10) / 10 + ' h)' : '') + (full + h > cap ? ' ⚠️ would be over' : '') + '.\n' +
      'Reply MOVE ' + mgReg(j) + ' to move it (Sarah tells them), or MOVE ' + mgReg(j) + ' <day> for another day.';
    var seen = {};
    R.staff.filter(function (p) { return p.wa && (mgHas(p, 'adviser') || mgHas(p, 'workshop')) && !seen[p.wa] && (seen[p.wa] = 1); }).forEach(function (p) { R.sayNow(p, text, j, 'Joseph'); });
    mgAct(R, 'note', j, 'team', mgT(R) + 'Customer asked to move the booking to ' + mgDayName(hit.day) + ' — team asked', null, text, 'Joseph');
  });
}
function mgMoveCommand(R, p, text) {
  if (!p || !(mgHas(p, 'director') || mgHas(p, 'adviser') || mgHas(p, 'workshop'))) return false;
  var m = String(text || '').trim().match(/^move\s+([A-Za-z0-9 ]{3,10}?)(?:\s+(?:to\s+)?(.+))?$/i); if (!m) return false;
  var reg = m[1].toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!/^(?=.*\d)(?=.*[A-Z])[A-Z0-9]{3,8}$/.test(reg)) return false;
  var js = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) { return mgReg(j) === reg && j.bookedFor && ['booked', 'po', 'raised', 'so', 'soraised', 'checkin'].indexOf(j.stage) >= 0; });
  if (!js.length) return false;                                          // not a booking — "move X to accounts" is a stage move
  if (js.length > 1) { R.sayNow(p, '📅 MOVE ' + reg + ': ' + js.length + ' booked jobs with that reg — change it on the pipeline.', null, 'Joseph'); return true; }
  var j = js[0], asked = R.items['resch:' + j.id] || {}, day = m[2] ? mgParseDay(m[2], R.now) : asked.day;
  if (m[2] && !day) return false;                                       // "move AB12 to accounts" etc.
  if (!day) { R.sayNow(p, '📅 MOVE ' + reg + ': which day? e.g. "MOVE ' + reg + ' Thursday" or "MOVE ' + reg + ' 12/12".', null, 'Joseph'); return true; }
  var from = j.bookedFor;
  if (R.live) apCasJob(j.id, function (x) { x.bookedFor = day; delete x.reminderSent; delete x.remindedFor; x.log = (x.log || []).concat([{ t: apTs(), s: '📅 Booking moved ' + mgDayName(from) + ' → ' + mgDayName(day) + ' by ' + p.name + ' (MOVE on WhatsApp)' }]); return x; });
  j.bookedFor = day; asked.done = R.now; asked.day = day; R.items['resch:' + j.id] = asked;
  var sent = mgCustomer(R, j, 'rebook', 'Hi ' + apFirst(j.name) + ', all sorted — your ' + apVeh(j) + ' is now booked in for ' + mgDayName(day) + (j.bookedTime ? ' at ' + j.bookedTime : '') + '. See you then! — Sarah, KITH Cars', 'booking moved to ' + mgDayName(day));
  R.sayNow(p, '✅ ' + mgVehLine(j) + ' moved to ' + mgDayName(day) + '. ' + (sent ? 'Sarah has told the customer.' : 'Please tell the customer (Sarah couldn\'t message them).'), j, 'Joseph');
  mgAct(R, 'move', j, p.name, mgT(R) + 'Booking moved to ' + mgDayName(day) + ' by ' + p.name, null, null, 'Joseph');
  return true;
}
// 8 Dec 2026 (Logan: "more" — item 14, quote rescue). A customer we gave a price to pushes back on it ("bit much",
// "found it cheaper", "can you do any better?") → Logan + the estimator get it at once with what we quoted, and reply
// BEAT <reg or code> £<amount> → Sarah offers that figure (+ VAT, as all our prices to customers) and asks to book.
// Nothing is offered without a person's BEAT. Once per message; 7am–9pm.
var MG_PRICE_PUSH_RE = /\b(too (expensive|dear|much|pricey)|(a )?(bit|little|lot) (much|steep|pricey|expensive|high)|found (it |one |someone |somewhere )?cheaper|cheaper (elsewhere|somewhere|quote|price)|(got|have|had) (a )?cheaper|another garage (said|quoted|is|can)|out of (my )?budget|over (my )?budget|can'?t afford|any (discount|deal)|can you do (it )?(any |a bit )?(cheaper|better|less)|best (you can do|price)|price ?match|beat (that|it|this|their))\b/i;
function mgLeadCode(l) { var r = String(l.reg || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return r.length >= 3 ? r : 'Q' + apIntl(l.phone).slice(-4); }
// 8 Dec 2026 (Logan: "more" — item 23, photo quotes). A customer sends photos of damage on WhatsApp → once they stop
// sending (3 min), Joseph has the Claude API look at them (up to 3) and sends the estimators a panel-by-panel read:
// what's damaged, likely repair (repair + paint / replace / polish / alloy refurb), anything that needs a closer look,
// and the one question to ask the customer. Saved on the job's log if there is a job. A head start for the estimator —
// never sent to the customer, never a price. At most 12 a day.
// 8 Dec 2026 (Logan: "more" — items 24/25, reg lookup + free MOT check). When a customer's chat has a reg, Joseph looks
// it up (the website's DVLA endpoint, same as the CRM) and saves make / model / year / colour / MOT expiry on the chat.
// If the MOT has run out or runs out within 30 days, and the chat is live (customer wrote in the last 24 h) and isn't
// already about an MOT, Sarah adds one line: when it runs out and that we can do it while the car's in. Once per chat.
var MG_VEH_API = 'https://www.kithcars.com/api/vehicle';
function mgVehLookup(reg) {
  var res = UrlFetchApp.fetch(MG_VEH_API, { method: 'post', contentType: 'text/plain', payload: JSON.stringify({ reg: reg }), muteHttpExceptions: true });
  if (typeof _apFetchN !== 'undefined') _apFetchN++;
  if (res.getResponseCode() >= 300) return { err: res.getResponseCode() };
  var d = JSON.parse(res.getContentText() || '{}'); return d && d.vehicle ? d.vehicle : { err: 'not_found' };
}
function mgRegLookup(R, leads) {
  var mins = mgLondonMins(R.now); if (mins < 7 * 60 || mins >= 21 * 60) return;
  var staffNums = R.staff.map(function (p) { return p.wa; }).filter(Boolean), found = {}, n = 0;
  (leads || []).forEach(function (l) {
    if (n >= 4 || !l || l.deleted || l.junk || l.vehicle || staffNums.indexOf(apIntl(l.phone)) >= 0) return;
    var reg = String(l.reg || (l.agent && l.agent.fields && l.agent.fields.reg) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^(?=.*\d)(?=.*[A-Z])[A-Z0-9]{5,8}$/.test(reg) || R.items['veh:' + reg] || (l.t || 0) < R.now - 14 * 864e5) return;
    R.items['veh:' + reg] = R.now; n++;
    var v = apSafe(function () { return mgVehLookup(reg); }, { err: 'fetch' }); if (!v || v.err) return;
    found[l.id] = { reg: reg, make: v.make || '', model: v.model || '', year: v.yearOfManufacture || '', colour: v.colour || '', fuel: v.fuelType || '', motStatus: v.motStatus || '', motExpiry: v.motExpiryDate || '', at: apTs() };
  });
  var ids = Object.keys(found); if (!ids.length) return;
  var tell = [];
  if (R.live) apCasRow('__leads__', function (data) {
    data = data || {}; tell = [];
    data.leads = (data.leads || []).map(function (l) {
      var v = l && found[l.id]; if (!v || l.vehicle) return l;
      l = JSON.parse(JSON.stringify(l)); l.vehicle = v;
      if (!l.make && v.make) l.make = v.make.charAt(0) + v.make.slice(1).toLowerCase(); if (!l.model && v.model) l.model = v.model; if (!l.year && v.year) l.year = String(v.year);
      var exp = Date.parse(String(v.motExpiry) + 'T12:00:00Z'), days = isNaN(exp) ? null : Math.floor((exp - R.now) / 864e5);
      var lastIn = (l.messages || []).filter(function (m) { return m && m.dir === 'in'; }).slice(-1)[0];
      var aboutMot = /\bmot\b/i.test([l.what, (l.messages || []).slice(-8).map(function (m) { return m && m.text; }).join(' ')].join(' '));
      if (days != null && days <= 30 && days >= -365 && lastIn && R.now - (lastIn.t || 0) < 24 * 3600e3 && !aboutMot && !(l.agent || {}).motTold && !apIsSupplier(l)) {
        l.agent = l.agent || {}; l.agent.motTold = R.now; tell.push({ l: l, days: days, exp: v.motExpiry });
      }
      return l;
    });
    return data;
  });
  tell.forEach(function (x) {
    var l = x.l, when = apLondon(new Date(Date.parse(x.exp + 'T12:00:00Z')), 'EEE d MMM'), veh = [l.make, l.model].filter(Boolean).join(' ') || 'your car';
    var text = x.days < 0 ? 'Just so you know — the MOT on ' + veh + ' ran out on ' + when + ', so it can\'t legally be driven except to a booked MOT. We can do the MOT while it\'s with us — want me to add it?'
      : 'Quick heads-up — the MOT on ' + veh + ' runs out on ' + when + '. We can do it while the car\'s in with us and save you a trip — want me to add it?';
    var m = apMsg({ kind: 'mot_check', leadId: l.id, jobId: l.jobId || '', phone: l.phone, route: ['whatsapp'], idSuffix: '-motchk' + String(l.id).replace(/\W/g, ''), text: text });
    R.msgs.push(m);
    mgAct(R, 'customer', null, 'Sarah', mgT(R) + 'Sarah told ' + (l.name || 'a customer') + ' their MOT ' + (x.days < 0 ? 'has run out' : 'runs out ' + when), null, text, 'Sarah');
  });
}
function mgPhotoQuote(R, leads) {
  var mins = mgLondonMins(R.now), today = apLondon(new Date(R.now), 'yyyy-MM-dd'); if (mins < 7 * 60 || mins >= 21 * 60) return;
  var used = R.items['pqday:' + today] || 0; if (used >= 12 || !apProp('ANTHROPIC_API_KEY')) return;
  var staffNums = R.staff.map(function (p) { return p.wa; }).filter(Boolean), done = 0;
  (leads || []).forEach(function (l) {
    if (done >= 2 || used >= 12 || !l || l.deleted || l.junk || staffNums.indexOf(apIntl(l.phone)) >= 0 || apIsSupplier(l)) return;
    var ph = (l.messages || []).filter(function (m) { return m && m.dir === 'in' && m.media && m.media.url && /^image$/.test(m.media.type || '') && (m.t || 0) > R.now - 2 * 3600e3; });
    if (!ph.length) return;
    var lastT = ph[ph.length - 1].t || 0, k = 'pq:' + l.id;
    if (R.now - lastT < 3 * 60e3 || (R.items[k] && R.items[k].t >= lastT)) return;
    R.items[k] = { t: lastT, at: R.now }; used++; done++; R.items['pqday:' + today] = used;
    var urls = ph.slice(-3).map(function (m) { return m.media.url; }), said = (l.messages || []).filter(function (m) { return m && m.dir === 'in' && m.text && !/^\s*\[/.test(m.text); }).slice(-3).map(function (m) { return apOneLine(m.text, 140); }).join(' / ');
    var out = apSafe(function () { return mgLLM('You help a UK garage estimator (KITH Cars: bodywork, accident repair, mechanical). Look at the customer\'s photos and return ONLY JSON: {"summary": "one line", "panels": [{"panel": "e.g. rear bumper, nearside front wing, offside rear alloy", "damage": "scuff / dent / crack / scratch through to primer / kerbed", "likely": "polish | repair + paint | replace + paint | alloy refurb | check underneath"}], "closer_look": "anything hidden that could add cost, or \\"\\"", "ask": "the ONE question to ask the customer next"}. Nearside = passenger (left) side in the UK. KITH does not do paintless dent removal (dents are straightened and painted) and does not repair bent or cracked alloys (only scuffed/kerbed ones are refurbished). Never give a price.',
      'Customer: ' + (l.name || '?') + ' · car: ' + ([l.year, l.make, l.model].filter(Boolean).join(' ') || l.reg || 'not said') + '\nThey said: ' + (said || '(nothing yet)') + '\nPhotos:\n' + urls.join('\n')); }, null);
    var r = null; apSafe(function () { var t = String(out || ''), a = t.indexOf('{'), z = t.lastIndexOf('}'); r = a >= 0 ? JSON.parse(t.slice(a, z + 1)) : null; });
    if (!r || !r.summary) return;
    var text = '📸 Photo read — ' + (l.name || 'customer') + ' · ' + ([l.make, l.model].filter(Boolean).join(' ') || l.reg || 'car not given') + ' (' + ph.length + ' photo' + (ph.length > 1 ? 's' : '') + ')\n' + apOneLine(r.summary, 160) +
      ((r.panels || []).length ? '\n' + r.panels.slice(0, 8).map(function (x) { return '• ' + apOneLine(x.panel, 40) + ': ' + apOneLine(x.damage, 60) + ' → ' + apOneLine(x.likely, 40); }).join('\n') : '') +
      (r.closer_look ? '\n⚠️ ' + apOneLine(r.closer_look, 140) : '') + (r.ask ? '\nAsk them: ' + apOneLine(r.ask, 140) : '') + '\n(AI read of the photos — check them yourself before pricing.)';
    var seen = {};
    R.staff.filter(function (p) { return p.wa && mgHas(p, 'estimator') && !seen[p.wa] && (seen[p.wa] = 1); }).slice(0, 3).forEach(function (p) { R.sayNow(p, text, null, 'Joseph'); });
    if (l.jobId && R.live) apCasJob(l.jobId, function (x) { x.photoRead = { at: apTs(), summary: r.summary, panels: r.panels || [], ask: r.ask || '' }; x.log = (x.log || []).concat([{ t: apTs(), s: '📸 AI read of the customer\'s photos: ' + apOneLine(r.summary, 160) }]); return x; });
    mgAct(R, 'note', null, l.name || 'customer', mgT(R) + 'Photo read sent to the estimators: ' + apOneLine(r.summary, 100), null, text, 'Joseph');
  });
}
function mgQuoteRescue(R, leads) {
  var mins = mgLondonMins(R.now); if (mins < 7 * 60 || mins >= 21 * 60) return;
  var staffNums = R.staff.map(function (p) { return p.wa; }).filter(Boolean);
  (leads || []).forEach(function (l) {
    if (!l || l.deleted || l.junk || !l.phone || staffNums.indexOf(apIntl(l.phone)) >= 0) return;
    var a = l.agent || {}, msgs = (l.messages || []).filter(Boolean);
    var priced = a.rangeSent || msgs.some(function (m) { return m.dir === 'out' && /£\s?\d/.test(m.text || ''); }); if (!priced) return;
    var hit = msgs.filter(function (m) { return m.dir === 'in' && (m.t || 0) > R.now - 864e5 && MG_PRICE_PUSH_RE.test(m.text || ''); }).slice(-1)[0];
    if (!hit || R.items['qr:' + l.id + ':' + hit.t]) return;
    R.items['qr:' + l.id + ':' + hit.t] = R.now;
    var code = mgLeadCode(l), said = a.rangeSent || ((msgs.filter(function (m) { return m.dir === 'out' && /£\s?\d/.test(m.text || ''); }).slice(-1)[0] || {}).text || '').match(/£[\d,.]+(?:\s*[–-]\s*£[\d,.]+)?(?:\s*\+\s*VAT)?/);
    R.items['qrcode:' + code] = { leadId: l.id, t: R.now };
    var veh = [l.make, l.model].filter(Boolean).join(' ') || (l.reg ? String(l.reg).toUpperCase() : 'their car');
    var text = '💬 Price push-back: ' + (l.name || 'customer') + ' · ' + veh + (l.what ? ' · ' + apOneLine(l.what, 50) : '') + (said ? ' · we said ' + (Array.isArray(said) ? said[0] : said) + (a.rangeSent ? ' (inc VAT; they heard it + VAT)' : '') : '') +
      '\n"' + apOneLine(hit.text, 140) + '"\nReply BEAT ' + code + ' £<amount> and Sarah offers that (+ VAT) and asks to book. Or leave it and Sarah carries on as normal.';
    var seen = {};
    [R.logan].concat(R.staff.filter(function (p) { return mgHas(p, 'estimator'); })).forEach(function (p) { if (p && p.wa && !seen[p.wa]) { seen[p.wa] = 1; R.sayNow(p, text, null, 'Joseph'); } });
    mgAct(R, 'note', null, l.name || 'customer', mgT(R) + 'Price push-back from ' + (l.name || 'a customer') + ' — Logan/estimator can BEAT ' + code, null, text, 'Joseph');
  });
}
function mgBeatCommand(R, p, text) {
  if (!p || !(mgHas(p, 'director') || mgHas(p, 'estimator'))) return false;
  var m = String(text || '').trim().match(/^beat\s+([A-Za-z0-9 ]{3,10}?)\s+£?\s?(\d+(?:\.\d\d)?)\s*$/i); if (!m) return false;
  var code = m[1].toUpperCase().replace(/[^A-Z0-9]/g, ''), amt = parseFloat(m[2]), rec = R.items['qrcode:' + code];
  var l = rec && (R.leads || []).filter(function (x) { return x && x.id === rec.leadId; })[0];
  if (!rec || !l) { R.sayNow(p, '💬 BEAT ' + code + ': I can\'t find a price push-back with that code from the last few days.', null, 'Joseph'); return true; }
  if (rec.offered) { R.sayNow(p, '💬 BEAT ' + code + ': already offered £' + rec.offered + ' + VAT by ' + rec.by + '.', null, 'Joseph'); return true; }
  var num = apIntl(l.phone), veh = [l.make, l.model].filter(Boolean).join(' ') || 'your car';
  var msg = 'Hi ' + (apFirst(l.name) || 'there') + ', I\'ve had a word with the team — we can do ' + (l.what ? apOneLine(l.what, 60).toLowerCase() + ' on ' : '') + 'your ' + veh + ' for £' + (amt % 1 ? amt.toFixed(2) : amt) + ' + VAT. Shall I get you booked in? — Sarah, KITH Cars';
  if (R.live) R.msgs.push(apMsg({ kind: 'quote_rescue', leadId: l.id, jobId: l.jobId || '', phone: num, route: ['whatsapp', 'sms'], idSuffix: '-qr' + String(l.id).replace(/\W/g, '') + Math.round(amt), text: msg }));
  rec.offered = amt; rec.by = p.name; rec.at = R.now; R.items['qrcode:' + code] = rec;
  R.sayNow(p, '✅ Sarah has offered ' + (l.name || 'them') + ' £' + amt + ' + VAT and asked to book.', null, 'Joseph');
  mgAct(R, 'customer', null, 'Sarah', mgT(R) + 'Sarah offered £' + amt + ' + VAT to rescue the quote (' + p.name + ' said BEAT ' + code + ')', null, msg, 'Sarah');
  return true;
}
function mgLostCommand(R, p, text) {
  if (!p || !(p === R.logan || mgHas(p, 'director'))) return false;
  var m = String(text || '').trim().match(/^(?:lost|drop|bin)\b[\s:,-]+([\s\S]+)$/i); if (!m) return false;
  var words = m[1].toUpperCase().split(/[\s,;]+/).filter(Boolean), regs = [], reason = [];
  words.forEach(function (w) { var r = w.replace(/[^A-Z0-9]/g, ''); if (/^(?=.*\d)(?=.*[A-Z])[A-Z0-9]{3,8}$/.test(r) && !reason.length) regs.push(r); else reason.push(w); });
  if (!regs.length) return false;
  var done = [], miss = [];
  regs.forEach(function (r) {
    var js = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) { return mgReg(j) === r && MG_LOST_FROM.indexOf(j.stage) >= 0; });
    if (js.length !== 1) { miss.push(r + (js.length ? ' (' + js.length + ' jobs — use the pipeline)' : ' (not waiting)')); return; }
    var j = js[0], why = 'Logan: lost' + (reason.length ? ' — ' + reason.join(' ').toLowerCase() : ' (old quote)'), mv = mgMoveTo(R, j, 'lost', why);
    if (R.live) apCasJob(j.id, function (x) { if (MG_LOST_FROM.indexOf(x.stage) < 0) return null; mv(x); x.log = (x.log || []).concat([{ t: apTs(), s: '✕ Lost — ' + why + ' (WhatsApp to Joseph)' }]); return x; });
    else j.stage = 'lost';
    R.pending = R.pending.filter(function (q) { return q.jobId !== j.id || q.answer; });
    done.push(r);
  });
  R.sayNow(p, (done.length ? '✕ Moved to Lost: ' + done.join(', ') + '.' : '') + (miss.length ? (done.length ? '\n' : '') + 'Not moved: ' + miss.join(', ') + '.' : ''), null, 'Joseph');
  return true;
}
function mgSignoffDigest(R) {
  if (!R.logan || !R.logan.wa || apLondon(new Date(R.now), 'u') === '7') return;
  var mins = mgLondonMins(R.now), day = apLondon(new Date(R.now), 'yyyy-MM-dd');
  var slot = ['08:30', '13:00', '17:30'].filter(function (t) { var m = mgMins(t); return mins >= m && mins < m + 90; })[0];
  if (!slot || R.items['sodig:' + day + slot]) return;
  R.items['sodig:' + day + slot] = R.now;
  var list = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) {
    if (!MG_STAGE_RULES[j.stage] || !MG_STAGE_RULES[j.stage].signoff || j.approvedAwaitingPdf) return false;
    var st = j[R.key] || {}, mine = (st.chases || []).filter(function (c) { return c && c.round === st.round && c.name === R.logan.name; });
    return mine.length >= 3 || (mine.length >= 1 && R.now - mine[0].t >= 2 * 3600e3); });   // 9 Dec: sent once, 2 h+ ago → on the list
  if (!list.length) return;
  list.sort(function (a, b) { return mgStageSince(a) - mgStageSince(b); });
  list.slice(0, 15).forEach(function (j) { if (!R.pending.some(function (q) { return q.jobId === j.id && q.type === 'signoff' && !q.answer; }))
    R.pending.push({ type: 'signoff', jobId: j.id, reg: mgReg(j), to: R.logan.name, wa: R.logan.wa, t: R.now - 1, at: apTs(new Date(R.now)) }); });
  var soText = '🧭 ' + list.length + ' quote' + (list.length > 1 ? 's' : '') + ' still waiting for your sign-off (one list instead of a message each):\n' +
    list.slice(0, 15).map(function (j) { var q = parseFloat(j.quote) || parseFloat(j.finalEst) || 0; return '• ' + (mgKc(R, j) || '') + ' ' + mgVehLine(j) + (q ? ' · £' + q.toFixed(2) : '') + ' · ' + mgAge(R.now - mgStageSince(j)); }).join('\n') +
    '\nReply YES + reg to approve (e.g. "YES ' + mgReg(list[0]) + '"), NO + reg + what to change, or LOST + regs to drop old ones (e.g. "LOST ' + list.slice(0, 2).map(mgReg).join(' ') + '"). Or do it in the pipeline.';
  if (!mgEve(R, soText)) R.say(R.logan, soText, null);
}
function mgSignoffPack(R, j, st, n, ask) {
  var reg = mgReg(j), L = [];
  if (ask) L.push('⚡ ' + (ask.by || 'Someone') + ' is waiting on this sign-off' + (ask.why ? ' — ' + apOneLine(ask.why, 120) : '') + '.');
  L.push(n === 1 ? '🧭 Sign-off: ' + mgVehLine(j) : '🧭 Still waiting for your sign-off (' + mgAge(R.now - mgStageSince(j)) + '): ' + mgVehLine(j));
  if (n === 1 || ask) L = L.concat(mgJobLines(j, true));
  if (n === 1) apSafe(function () { mgLabourCheckTell(R, j); });   // 5 Dec: estimator told what looks off, same time
  L.push('', 'Reply YES to approve — Sarah sends the quote. Or NO and what to change — it goes back to the estimator.');
  if (n > 1 && !ask) L[0] = L[0] + (n > 2 ? ' — reminder ' + (n - 1) : '');
  var sent = R.logan.wa ? R.say(R.logan, L.join('\n'), j) : false;
  if (R.logan.wa && !sent) return false;                       // held by the per-person cap — next minute
  st.chases.push({ round: st.round, n: n, name: R.logan.name, wa: R.logan.wa || '', t: R.now, at: apTs(new Date(R.now)), noNumber: !R.logan.wa });
  if (n === 1) R.pending = R.pending.filter(function (q) { return !(q.jobId === j.id && q.type === 'signoff' && !q.answer); })
    .concat([{ type: 'signoff', jobId: j.id, reg: reg, to: R.logan.name, wa: R.logan.wa, t: R.now, at: apTs(new Date(R.now)), unsent: !sent }]);
  mgAct(R, n === 1 ? 'signoff' : 'chase2', j, R.logan.name, mgT(R) + (sent ? (ask ? 'Sent Logan the sign-off now — ' + (ask.by || 'someone') + ' is waiting on it' : n === 1 ? 'Sent Logan the job to sign off' : 'Reminded Logan about the sign-off') : 'Wanted to send Logan the sign-off — no WhatsApp number for Logan'));
}
// 5 Dec 2026 (Logan's handbook: "double-check labour estimates before they reach Logan's sign-off: hours right, nothing
// missing, nothing charged twice"). Plain checks on the job's labour lines and parts — shown on the sign-off and sent
// to whoever priced it, so they can fix it before Logan says yes.
var MG_OVERLAPS = [[/timing|cam ?belt/, /water ?pump/, 'water pump with the timing belt'], [/clutch/, /flywheel|dmf/, 'flywheel with the clutch'],
  [/head ?gasket/, /timing|cam ?belt/, 'timing belt with the head gasket'], [/front.*disc|disc.*front/, /front.*pad|pad.*front/, 'front pads with front discs'],
  [/rear.*disc|disc.*rear/, /rear.*pad|pad.*rear/, 'rear pads with rear discs'], [/gearbox|transmission/, /clutch/, 'clutch with the gearbox out']];
var MG_PART_WORDS = ['pad', 'disc', 'clutch', 'belt', 'pump', 'spring', 'shock', 'arm', 'link', 'bearing', 'filter', 'plug', 'coil', 'injector', 'sensor', 'thermostat', 'radiator', 'alternator', 'starter', 'battery', 'exhaust', 'catalytic', 'dpf', 'egr', 'turbo', 'tyre', 'wiper', 'bulb', 'mirror', 'cv', 'driveshaft', 'boot', 'hose', 'gasket'];
function mgLabourCheck(j) {
  var W = [], lines = (j.srtLines || []).filter(function (l) { return l && l.op; }), seen = {};
  var hrs = function (l) { return parseFloat(l.charged != null ? l.charged : l.book) || 0; };
  lines.forEach(function (l) {
    var k = String(l.op).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), book = parseFloat(l.book) || 0, ch = parseFloat(l.charged);
    if (seen[k]) W.push('"' + l.op + '" is on twice'); seen[k] = 1;
    if (!l.fixed && !hrs(l)) W.push('"' + l.op + '" has no hours');
    if (!l.fixed && book && !isNaN(ch) && ch < book - 0.05) W.push('"' + l.op + '" charged ' + ch + ' h, book time ' + book + ' h');
    if (!l.fixed && book && !isNaN(ch) && ch > book * 1.5 + 0.25) W.push('"' + l.op + '" charged ' + ch + ' h vs book ' + book + ' h');
  });
  var ops = lines.map(function (l) { return String(l.op).toLowerCase(); });
  MG_OVERLAPS.forEach(function (o) {
    var a = lines.filter(function (l) { return o[0].test(String(l.op).toLowerCase()); }), b = lines.filter(function (l) { return o[1].test(String(l.op).toLowerCase()) && !o[0].test(String(l.op).toLowerCase()); });
    if (a.length && b.length && b.some(function (l) { return hrs(l) >= 0.5; })) W.push(o[2] + ': both charged in full — check the overlap');
  });
  if (lines.length) {
    (j.parts || []).filter(function (p) { return p && p.name && !p.maybe; }).forEach(function (p) {
      var n = String(p.name).toLowerCase(), w = MG_PART_WORDS.filter(function (x) { return n.indexOf(x) >= 0; })[0];
      if (w && !ops.some(function (o) { return o.indexOf(w) >= 0; }) && !/oil|fluid|screen ?wash|consumable|sundr/i.test(n)) W.push(p.name + ' is on the parts but no labour to fit it');
    });
  } else if ((j.parts || []).some(function (p) { return p && p.name && !p.maybe; }) && !parseFloat(j.labourCost)) W.push('parts but no labour at all');
  return W.filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 6);
}
function mgLabourCheckTell(R, j) {
  var W = mgLabourCheck(j); if (!W.length || R.items['lchk:' + j.id]) return;
  var est = j.assignedEstimator ? R.staff.filter(function (p) { return p.name === j.assignedEstimator; })[0] : null;
  if (!est) est = mgPickRole(R, 'estimator');
  R.items['lchk:' + j.id] = { t: R.now, to: est && est.name };
  if (est && est.wa) R.sayNow(est, '🔍 ' + est.name + ', before Logan signs off ' + mgVehLine(j) + ' — please check:\n• ' + W.join('\n• ') + '\nFix it on the job if it\'s wrong; if it\'s right, ignore this.', j, 'Joseph');
  mgAct(R, 'note', j, est ? est.name : 'Logan', mgT(R) + 'Labour check: ' + W.join('; '));
}

// The job in a few lines: work, labour, parts at cost, total, range, who priced it
function mgJobLines(j, pricing) {
  var L = [];
  L.push('Customer: ' + (j.name || '?') + (j.custType ? ' · ' + j.custType : ''));
  if (j.work) L.push('Work: ' + apOneLine(j.work, 200));
  if (pricing) {
    var srt = (j.srtLines || []).filter(Boolean);
    if (srt.length) L.push('Labour: ' + srt.map(function (l) { return l.op + (l.fixed ? ' £' + (parseFloat(l.labour) || 0).toFixed(2) : ' ' + (parseFloat(l.charged != null ? l.charged : l.book) || 0) + ' h'); }).join(', ') +
      (j.labourCost ? ' = £' + (parseFloat(j.labourCost) || 0).toFixed(2) : ''));
    else if (j.labourCost) L.push('Labour: £' + (parseFloat(j.labourCost) || 0).toFixed(2) + (j.labourDesc ? ' (' + apOneLine(j.labourDesc, 80) + ')' : ''));
    var parts = (j.parts || []).filter(function (p) { return p && p.name; });
    if (parts.length) L.push('Parts (cost to us): ' + parts.map(function (p) {
      var c = parseFloat(p.price) || parseFloat(p.price1) || parseFloat(p.price2) || parseFloat(p.price3) || 0, q = parseFloat(p.qty) || 1;
      return p.name + (q > 1 ? ' ×' + q : '') + (c ? ' £' + (c * q).toFixed(2) : ' (no price)') + (p.maybe ? ' (maybe)' : '');
    }).join(', '));
  }
  var amt = parseFloat(j.quote) || parseFloat(j.finalEst) || 0;
  L.push('Total: ' + (amt ? '£' + amt.toFixed(2) + (j.vatExempt ? '' : ' inc VAT') : 'not set'));
  if (pricing && amt) {                                   // what we make on it
    var m = mgMargin(j);
    if (m) L.push('Parts sell £' + m.partsSell.toFixed(2) + (m.markup != null ? ' (markup ' + Math.round(m.markup) + '%)' : '') + ' · Margin £' + m.margin.toFixed(2) + ' ex VAT (' + Math.round(m.marginPct) + '%)');
  }
  if (pricing && j.rangeLow && j.rangeHigh) {
    var out = amt && (amt < parseFloat(j.rangeLow) || amt > parseFloat(j.rangeHigh));
    L.push('Range we gave: £' + j.rangeLow + '–£' + j.rangeHigh + (out ? ' ⚠️ total is outside the range' : ''));
  }
  if (pricing) { var lc = mgLabourCheck(j); if (lc.length) L.push('🔍 Joseph\'s labour check: ' + lc.join(' · ')); }
  if (pricing && j.assignedEstimator) L.push('Priced by: ' + j.assignedEstimator);
  if (pricing && mgSafetyWords(j)) L.push('⚠️ Safety: ' + mgSafetyWords(j));
  var links = mgPhotoLinks(j);
  if (links.length) L.push('Photos (' + links.length + '): ' + links.slice(0, 4).join(' ') + (links.length > 4 ? ' …' : ''));
  if (pricing && j.finalNotes) L.push('Notes: ' + apOneLine(j.finalNotes, 160));
  L.push('Open it: ' + apProp('CRM_URL', 'https://llogkith-spec.github.io/kith-crm/') + 'index.html?job=' + encodeURIComponent(j.id));
  return L;
}

// YES / NO answers. Matched by reg, or the only open question for that person.
// 2 Dec 2026: a used reply is kept in R.usedMsgs so it's never read again next run — a YES for one job used to
// approve the next sign-off still waiting (the "only one waiting" shortcut) a minute later.
function mgAnswers(R) {
  var open = R.pending.filter(function (q) { return !q.answer && q.wa; });
  var byNum = {}; open.forEach(function (q) { (byNum[q.wa] = byNum[q.wa] || []).push(q); });
  Object.keys(byNum).forEach(function (wa) {
    (R.inbox.Joseph[wa] || []).forEach(function (m) {
      if (m.used) return;
      // 2 Dec 2026 (Logan): "YES AB12CDE add wiper blades it costs 12" — make the change on the estimate FIRST,
      // then approve the NEW total (Sarah never sends the old price). "NO AB12CDE …" / no YES → change it, ask again.
      var ea = String(m.text || '').trim().match(/^(?:(yes|y|yep|yeah|ok|approve|approved|no|n|nope)\b[\s,.:-]*)?([\s\S]*)$/i) || [];   // 3 Dec 2026 (live): a message with line breaks didn't match '.' → null → Joseph crashed every run
      var eso = byNum[wa].filter(function (q) { return q.type === 'signoff' && !q.answer && q.t < m.t; });
      var eq = null, erest = String(ea[2] || '');
      var eqs = [];
      eso.forEach(function (x) { var r = x.reg.replace(/\s+/g, '').toUpperCase(); if (r && erest.replace(/\s+/g, '').toUpperCase().indexOf(r) === 0) { eqs.push(x); if (!eq) { eq = x; erest = erest.replace(new RegExp('^' + r.split('').join('\\s*'), 'i'), '').replace(/^[\s,.:-]+/, ''); } } });
      var ekc = String(m.text).match(/\bKC\s*[-–#]?\s*(\d{2,6})\b/i);
      if (eqs.length > 1 && ekc) { eq = eqs.filter(function (x) { return R.jobsById[x.jobId] && mgKc(R, R.jobsById[x.jobId]) === 'KC-' + ekc[1]; })[0] || eq; erest = erest.replace(/\bKC\s*[-–#]?\s*\d{2,6}\b[\s,:\-—]*/i, '').trim(); }
      else if (eqs.length > 1 && erest && mgIjParse(R.jobsById[eq.jobId] || {}, erest).acts.length) {
        m.used = true; R.usedMsgs[wa + ':' + m.t] = R.now;
        var ewho = R.staff.filter(function (x) { return x.wa === wa; })[0];
        mgAskWhich(R, ewho, { kind: 'estimate', text: erest, said: m.text, yes: !!ea[1] && !/^(no|n|nope)$/i.test(ea[1]) }, eqs.map(function (x) { return R.jobsById[x.jobId]; }).filter(Boolean));
        return;
      }
      if (!eq && eso.length === 1 && ea[1]) eq = eso[0];
      var ej = eq && R.jobsById[eq.jobId];
      if (ej && erest) {
        var EP = mgIjParse(ej, erest);
        if (EP.acts.length && !EP.crm.length) {
          m.used = true; R.usedMsgs[wa + ':' + m.t] = R.now;
          var yesE = !!ea[1] && !/^(no|n|nope)$/i.test(ea[1]);
          mgEstimateEdit(R, ej, EP, eq, eq.to || 'Logan', m.text, yesE);
          return;
        }
      }
      // "labour 2 hours" / "total £250" (optionally after NO and the reg) → Joseph edits it himself
      var edit = mgParseEdit(String(m.text || '').replace(/^(no|n|nope)\b[\s,.:-]*/i, ''));
      if (edit) {
        var so = byNum[wa].filter(function (q) { return q.type === 'signoff' && !q.answer && q.t < m.t; });
        var hit = so.filter(function (q) { return String(m.text).replace(/\s+/g, '').toUpperCase().indexOf(q.reg) >= 0; })[0] || (so.length === 1 ? so[0] : null);
        if (hit && R.jobsById[hit.jobId]) { m.used = true; R.usedMsgs[wa + ':' + m.t] = R.now; mgEditQuote(R, R.jobsById[hit.jobId], edit, hit, m.text); return; }
      }
      var a = String(m.text || '').trim().match(/^(yes|y|yep|yeah|ok|approve|approved|done|no|n|nope|not yet)\b[\s,.:-]*(.*)$/i);
      if (!a) return;
      var yes = !/^(no|n|nope|not yet)$/i.test(a[1]);
      var rest = String(a[2] || '').trim();
      var mine = byNum[wa].filter(function (q) { return !q.answer && q.t < m.t; });
      var q = null, note = rest;
      var qs = [];
      mine.forEach(function (x) {
        var r = x.reg.replace(/\s+/g, '').toUpperCase(), flat = rest.replace(/\s+/g, '').toUpperCase();
        if (r && flat.indexOf(r) === 0) { qs.push(x); if (!q) { q = x; note = rest.replace(new RegExp('^' + r.split('').join('\\s*'), 'i'), '').replace(/^[\s,.:-]+/, ''); } }
      });
      // one reg, two jobs waiting (e.g. bodywork + a valet): never guess
      if (qs.length > 1) {
        var kc = String(m.text).match(/\bKC\s*[-–#]?\s*(\d{2,6})\b/i);
        var byKc = kc ? qs.filter(function (x) { return R.jobsById[x.jobId] && mgKc(R, R.jobsById[x.jobId]) === 'KC-' + kc[1]; })[0] : null;
        if (byKc) { q = byKc; note = note.replace(/\bKC\s*[-–#]?\s*\d{2,6}\b[\s,:\-—]*/i, '').trim(); }
        else {
          m.used = true; R.usedMsgs[wa + ':' + m.t] = R.now;
          var awho = R.staff.filter(function (x) { return x.wa === wa; })[0];
          mgAskWhich(R, awho, { kind: 'answer', type: qs[0].type, yes: yes, note: note, said: m.text, by: qs[0].to || 'Logan' }, qs.map(function (x) { return R.jobsById[x.jobId]; }).filter(Boolean));
          return;
        }
      }
      if (!q && mine.length === 1) q = mine[0];
      // 3 Dec 2026 (Logan: "I just want to say yes or no"): several waiting, a bare YES / NO → the one Joseph asked LAST
      if (!q && mine.length > 1 && !rest) { var lastS = mgSentTo(R, wa).slice(-1)[0];
        if (lastS && lastS.jobId) q = mine.filter(function (x) { return x.jobId === lastS.jobId; }).sort(function (a, b) { return b.t - a.t; })[0] || null; }
      if (!q) return;
      m.used = true; R.usedMsgs[wa + ':' + m.t] = R.now;
      q.answer = yes ? 'yes' : 'no'; q.answeredAt = m.t; q.note = apOneLine(note, 300);
      var j = R.jobsById[q.jobId]; if (!j) return;
      var by = q.to || 'Logan';
      if (q.type === 'signoff') mgSignoffAnswer(R, j, yes, note, by, m.text);
      else mgDoneAnswer(R, j, yes, by, m.text, q);
    });
  });
  R.pending = R.pending.filter(function (q) { return !q.answer || R.now - (q.answeredAt || 0) < 7 * 864e5; });
}
// 2 Dec 2026: the customer only gets an estimate PDF that shows the CURRENT total. The CRM stores the total on
// each PDF it makes; after Joseph changes the estimate the old PDF no longer matches, so it counts as missing
// (approved quotes wait for the new PDF and the estimator is asked) — Sarah never sends the old price.
function mgFreshEstDoc(j) {
  var d = apEstDoc(j); if (!d) return null;
  var last = (j.estimateDocs || []).filter(function (x) { return x && x.kith; }).slice(-1)[0] || {};
  var q = parseFloat(j.quote) || 0, t = parseFloat(last.total);
  if (!isNaN(t) && q > 0 && Math.abs(t - q) > 0.01) return null;
  if (j.estChangedAt && mgParseTs(last.at) && mgParseTs(last.at) < Math.floor(j.estChangedAt / 60e3) * 60e3) return null;
  return d;
}
// Change the estimate on a job waiting for sign-off; then approve the new total (yes) or ask again.
function mgEstimateEdit(R, j, P, q, by, said, yes) {
  var who = R.staff.filter(function (p) { return p.name === by; })[0] || R.logan;
  var res = mgIjApply(j, P, R, {});
  if (!res || res.why) {
    if (who) R.sayNow(who, '🧭 ' + mgVehLine(j) + ': I couldn\'t make that change — ' + (res ? res.why : 'not understood') + '. Nothing approved; the estimate is still £' + (parseFloat(j.quote) || 0).toFixed(2) + '. Change it in the CRM, then reply YES ' + mgReg(j) + '.', j);
    mgAct(R, 'note', j, by, by + ' asked for an estimate change on sign-off — not made: ' + (res ? res.why : 'not understood'));
    return;
  }
  var done = P.own.map(function (a) { return a.label; }).concat(P.acts.map(function (a) { return a.label; })).concat(res.extra || []);
  if (!R.live) { mgAct(R, 'edit', j, by, '(test) ' + by + ' changed the estimate: ' + done.join(' · ') + (yes ? ' — then approve' : '')); return; }
  var saved = apSafe(function () { return apCasJob(j.id, function (x) {
    if (x.stage !== 'signoff') return null;
    var y = mgIjApply(x, P, R, {}); if (!y || y.why) return null;
    y = y.job;
    y.estChangedAt = Date.now();
    y.log = (y.log || []).concat([{ t: apTs(), s: '🧭 Joseph changed the estimate for ' + by + ' (WhatsApp): ' + done.join(' · ') + ' · total £' + res.before.toFixed(2) + ' → £' + res.after.toFixed(2) }]);
    return y;
  }); }, null);
  if (!saved) { if (who) R.sayNow(who, '🧭 ' + mgVehLine(j) + ' had moved on from sign-off, so I didn\'t change it.', j); return; }
  R.jobsById[j.id] = saved;
  var lines = '🧭 ' + mgVehLine(j) + ' — estimate changed:\n' + done.map(function (x) { return '• ' + x; }).join('\n') + '\nTotal £' + res.before.toFixed(2) + ' → £' + res.after.toFixed(2) + ' inc VAT (£' + (res.after / 1.2).toFixed(2) + ' ex VAT)';
  if (yes) {
    q.answer = 'yes'; q.answeredAt = R.now; q.note = apOneLine(said, 300);
    if (who) R.sayNow(who, lines + '\n\n✅ Approved at £' + res.after.toFixed(2) + ' — Sarah sends it once the estimate PDF shows the new total.', saved);
    mgAct(R, 'approve', saved, by, by + ' approved after a change: £' + res.before.toFixed(2) + ' → £' + res.after.toFixed(2));
    mgSendQuote(R, saved, by, said);
  } else {
    if (who) R.sayNow(who, lines + '\n\nReply YES to approve £' + res.after.toFixed(2) + ', or send another change.', saved);
    mgAct(R, 'edit', saved, by, by + ' changed the estimate: £' + res.before.toFixed(2) + ' → £' + res.after.toFixed(2));
  }
}
function mgDoneAnswer(R, j, yes, by, said, q) {
  if (!yes) {
    mgAct(R, 'notdone', j, by, by + ' said not done yet ("' + apOneLine(said, 60) + '")');
    if (R.live) apCasJob(j.id, function (x) { x.log = (x.log || []).concat([{ t: apTs(), s: '🧭 Joseph: ' + by + ' said the job is NOT done yet ("' + apOneLine(said, 60) + '")' }]); return x; });
    return;
  }
  if (!R.live) { mgAct(R, 'done', j, by, '(test) ' + by + ' said YES — would move to Work Complete'); return; }
  var p = mgMoveTo(R, j, 'done', by + ' confirmed done after ' + q.who + ' said "' + apOneLine(q.said, 60) + '"', function (x) { x.doneConfirmedBy = by; x.doneConfirmedAt = apTs(); });
  var saved = apCasJob(j.id, function (x) {
    if (x.stage === 'done' || AP_DONE_STAGES.indexOf(x.stage) >= 0) return null;
    p(x); x.log = (x.log || []).concat([{ t: apTs(), s: '✅ Joseph: ' + by + ' confirmed on WhatsApp the job is done ("' + apOneLine(said, 60) + '") — moved to Work Complete' }]);
    return x;
  });
  if (saved) mgCarReady(R, saved);
}
function mgSignoffAnswer(R, j, yes, note, by, said) {
  if (j.stage !== 'signoff') { mgAct(R, 'note', j, by, by + ' answered the sign-off, but the job had already moved to ' + (MG_STAGE_NAME[j.stage] || j.stage)); return; }
  if (!R.live) { mgAct(R, yes ? 'approve' : 'reject', j, by, '(test) ' + by + (yes ? ' approved — Sarah would send the quote' : ' said NO — would go back to the estimator: "' + apOneLine(note, 80) + '"')); return; }
  mgTellAsker(R, j, yes, by, note || said);
  if (yes) return mgSendQuote(R, j, by, said);
  apCasJob(j.id, function (x) {
    if (x.stage !== 'signoff') return null;
    var t = Date.now();
    x.stageHistory = x.stageHistory || []; var l = x.stageHistory[x.stageHistory.length - 1]; if (l && !l.left) l.left = t;
    x.stageHistory.push({ stage: 'labour', at: t, by: by + ' sent it back on WhatsApp (Joseph)' });
    x.stage = 'labour'; x.stageAt = t; x.signOffNote = apOneLine(note || said, 300);
    x.log = (x.log || []).concat([{ t: apTs(), s: '↩ ' + by + ' sent the estimate back on WhatsApp: "' + apOneLine(note || said, 160) + '" — back to the estimator (Joseph)' }]);
    return x;
  });
  var est = R.staff.filter(function (p) { return j.assignedEstimator && p.name.toLowerCase() === String(j.assignedEstimator).toLowerCase(); })[0] || mgPickRole(R, 'estimator', by);
  if (est && est.wa && est.name !== by) R.sayNow(est, '🧭 ' + est.name + ', ' + by + ' sent ' + mgVehLine(j) + ' back: "' + apOneLine(note || said, 200) + '". Please redo it and put it back to sign-off.', j);
  mgAct(R, 'reject', j, by, by + ' said NO — back to ' + (est ? est.name : 'the estimator') + ': "' + apOneLine(note || said, 80) + '"');
}
// The person who pressed "Ask Logan now" in the CRM hears the answer straight away
function mgTellAsker(R, j, yes, by, note) {
  var ask = j.signoffAsk; if (!ask || !ask.by || String(ask.by).toLowerCase() === String(by || '').toLowerCase()) return;
  var p = R.staff.filter(function (x) { return x.wa && String(x.name).toLowerCase() === String(ask.by).toLowerCase(); })[0]; if (!p) return;
  R.sayNow(p, yes ? '✅ ' + by + ' signed off ' + mgVehLine(j) + '. Sarah sends the customer the quote — once they approve it, you can move it on.'
                  : '↩ ' + by + ' didn\'t sign off ' + mgVehLine(j) + ': "' + apOneLine(note || '', 160) + '". It\'s gone back to the estimator.', j);
}
// Approved: Sarah sends the quote — but only with the estimate PDF. No PDF → hold it and ask the estimator.
// 3 Dec 2026 (Logan): "Sarah should email the estimates" to email customers. Same rule as the CRM's sendPref():
// named companies, the job's "send the estimate by", or an email and no mobile.
var MG_EMAIL_COMPANIES = /wallington/i;
function mgSendByEmail(j) {
  var who = [j.name, j.company, j.judgement && j.judgement.company_name].filter(Boolean).join(' ');
  if (/\bstj\b|st\.? ?joseph/i.test(who)) return false;
  if (MG_EMAIL_COMPANIES.test(who)) return true;
  var v = String(j.sendEstimateBy || '').toLowerCase();
  if (/mail/.test(v)) return true;
  if (/whats|\bwa\b|text|sms/.test(v)) return false;
  // 11 Dec 2026 (Logan: "after my sign-off, retail is a phone call; B2B and insurance work must be sent by email")
  if (mgIsAccountJob(j) && apIsEmail(j.email)) return true;
  return !apJobNumber(j) && apIsEmail(j.email);
}
function mgIsAccountJob(j) { return /trade|b2b|fleet|account|insur|warrant/i.test([j.custType, j.customerType, j.source].join(' ')); }
// The customer quote page (quote.html) for a quote Joseph sends: a token on the job + a tidy copy in __q_<tok>__.
// The CRM writes a fuller copy (parts list, free calendar days) the next time the job is saved there.
function mgQuotePage(R, j, amt) {
  var tok = j.quoteTok;
  if (!tok) { var a = 'abcdefghjkmnpqrstuvwxyz23456789'; tok = ''; for (var i = 0; i < 14; i++) tok += a.charAt(Math.floor(Math.random() * a.length)); }
  if (!R.live) return '';
  if (!j.quoteTok && !apCasJob(j.id, function (x) { if (x.quoteTok) { tok = x.quoteTok; return null; } x.quoteTok = tok; return x; }) && !tok) return '';
  j.quoteTok = tok;
  var body = /body|bumper|dent|scratch|panel|paint|respray|scuff/i.test(String(j.work || '')) && !/service|brake|clutch|engine/i.test(String(j.work || ''));
  apCasRow('__q_' + tok + '__', function (d) {
    if (d && d.jobId) return null;
    return { v: 1, jobId: j.id, first: apFirst(j.name) || '', veh: mgVeh(j), reg: mgReg(j), work: apOneLine(j.work || '', 400), body: body, trade: !!mgIsAccountJob(j),
      vatExempt: !!j.vatExempt, opts: [{ key: 'one', name: 'Your quote', sub: '', total: amt, best: true }], lines: [], note: '',
      guarantee: body ? '12 months on our bodywork' : '3 months on our workmanship', courtesy: body && !mgIsAccountJob(j), sentAt: apTs(), validDays: 14, slots: [] };
  });
  return 'https://llogkith-spec.github.io/kith-crm/quote.html?q=' + tok;
}
function mgSendQuote(R, j, by, said) {
  {
    var amt = parseFloat(j.quote) || parseFloat(j.finalEst) || 0, num = apJobNumber(j);
    var byEmail = mgSendByEmail(j), mail = apIsEmail(j.email) ? String(j.email).trim() : '';
    if (!amt || (byEmail ? !mail : !num)) {
      var why = !amt ? 'there is no total on the job' : byEmail ? 'this customer gets estimates by email but there is no email on the job' : 'there is no mobile number on the job';
      mgAct(R, 'note', j, by, by + ' approved, but ' + why + ' — approve it in the CRM');
      // stress test: once per job — the auto-approve path used to retry (and tell Logan) every minute
      mgAlert(R, 'quotefail:' + j.id, '🧭 Couldn\'t send the quote for ' + mgReg(j) + ': ' + why + '. Approve it in the CRM instead.', j);
      return;
    }
    if (!mgFreshEstDoc(j)) {
      if (!j.approvedAwaitingPdf) {
        var held = apCasJob(j.id, function (x) {
          if (x.stage !== 'signoff') return null;
          x.approvedAwaitingPdf = { by: by, at: apTs(), said: apOneLine(said, 80), amt: amt };
          x.log = (x.log || []).concat([{ t: apTs(), s: '✓ ' + by + ' approved £' + amt.toFixed(2) + ' on WhatsApp — Joseph is holding the quote until the estimate PDF is made' }]);
          return x;
        });
        if (held) R.jobsById[j.id] = held;
        var est = R.staff.filter(function (p) { return j.assignedEstimator && p.name.toLowerCase() === String(j.assignedEstimator).toLowerCase(); })[0] || mgPickRole(R, 'estimator', by);
        if (est && est.wa && est.name !== by) R.sayNow(est, '🧭 ' + est.name + ', ' + by + ' approved ' + mgVehLine(j) + ' at £' + amt.toFixed(2) + ', but there\'s no estimate PDF on the job. Please make it now — Sarah sends the quote as soon as it\'s there.', j);
        mgAct(R, 'approve', j, by, by + ' approved £' + amt.toFixed(2) + ' — holding the quote until the estimate PDF is made' + (est ? ' (asked ' + est.name + ')' : ''));
      }
      return;
    }
    // 13 Dec 2026: Joseph's quotes carry the quote page link too (one-price jobs; two-price jobs go from the CRM)
    var qLink = j.twoPrice ? '' : apSafe(function () { return mgQuotePage(R, j, amt); }, '') || '';
    var msg = byEmail ? apMsg({ kind: 'quote', jobId: j.id, leadId: j.leadId || '', email: mail, route: ['email'], idSuffix: '-q' + j.id,
      text: 'Hi ' + apFirst(j.name) + ',\n\nPlease find attached your estimate from KITH Cars for ' + mgVeh(j) + '.\n' + (j.work ? '\n' + String(j.work).trim() + '\n' : '') +
        '\nTotal: £' + (amt / 1.2).toFixed(2) + ' + VAT (£' + amt.toFixed(2) + ' inc VAT).\n' + (qLink ? '\nSee your quote and book online: ' + qLink + '\n' : '') + '\nReply to this email to go ahead or with any questions, or call us on 020 4629 9469.\n\nKind regards,\nSarah\nKITH Cars' })
      : apMsg({ kind: 'quote', jobId: j.id, leadId: j.leadId || '', phone: num, route: ['whatsapp', 'sms'], idSuffix: '-q' + j.id,
      text: 'Hi ' + apFirst(j.name) + ', your quote from KITH Cars is ready.\n\n' + mgVeh(j) + '\n' + (j.work ? String(j.work).trim() + '\n' : '') +
        '\nTotal: £' + (amt / 1.2).toFixed(2) + ' + VAT.\n\n' + (qLink ? 'See your quote and book here: ' + qLink + '\n\n' : '') + 'Happy to go ahead? Reply YES and we\'ll get you booked in. Any questions, just ask.\n\n— KITH Cars',
      smsText: 'KITH Cars: your quote for ' + mgVeh(j) + ' is £' + (amt / 1.2).toFixed(2) + ' + VAT' + (j.work ? ' (' + apOneLine(j.work, 60) + ')' : '') + '.' + (qLink ? ' See it and book: ' + qLink : ' Reply YES to book in, or call us on 020 4629 9469.') });
    if (byEmail) msg.subject = 'Your estimate from KITH Cars — ' + mgReg(j);
    var saved = apCasJob(j.id, function (x) {
      if (x.stage !== 'signoff') return null;
      var t = Date.now();
      x.signedOff = true; x.signedOffAt = apTs(); x.signedOffBy = by + ' (WhatsApp, via Joseph)'; x.signedOffAmount = amt; x.signOffNote = ''; delete x.approvedAwaitingPdf;
      x.stageHistory = x.stageHistory || []; var l = x.stageHistory[x.stageHistory.length - 1]; if (l && !l.left) l.left = t;
      x.stageHistory.push({ stage: 'contacted', at: t, by: by + ' approved on WhatsApp (Joseph)' });
      x.stage = 'contacted'; x.stageAt = t; x.quoteSentVia = byEmail ? 'email' : 'auto';
      x.msgOutbox = (x.msgOutbox || []).concat([{ id: msg.id, kind: 'quote', jobId: x.id, status: 'queued', at: msg.at, by: 'Joseph' }]);
      x.log = (x.log || []).concat([{ t: apTs(), s: '✓ Approved at £' + amt.toFixed(2) + ' by ' + by + ' on WhatsApp ("' + apOneLine(said, 40) + '") — Joseph handed the quote to Sarah to send' }]);
      return x;
    });
    if (saved) { R.msgs.push(msg); R.jobsById[j.id] = saved; mgAct(R, 'approve', j, by, by + ' approved £' + amt.toFixed(2) + ' — Sarah is sending the quote with the estimate PDF'); }
    return;
  }
}
/* --------------------------------------------------------- subcontractors */
// SO with no date → Sudha books it. Booked → reminder the day before, then
// "did it happen?" the day after.
function mgSubs(R) {
  var now = R.now, today = apLondon(new Date(now), 'yyyy-MM-dd'), tomorrow = apLondon(new Date(now + 864e5), 'yyyy-MM-dd');
  R.subs.forEach(function (s) {
    if (!s || !s.id || /cancel|done|complete|paid/i.test(s.status || '')) return;
    var j = s.jobId ? R.jobsById[s.jobId] : null;
    if (s.jobId && !j) return;                                         // job finished or gone
    var key = 'sub:' + s.id, st = R.items[key] || {}, label = (s.contractor || 'Subcontractor') + ' · ' + (s.reg || (j ? mgReg(j) : '')) + (s.work ? ' · ' + apOneLine(s.work, 60) : '');
    var ask = null, step = '';
    if (!s.date && (!st.book || now - st.book > 864e5)) { step = 'book'; ask = 'please book ' + (s.contractor || 'the subcontractor') + ' in for ' + (s.reg || 'this job') + (s.work ? ' (' + apOneLine(s.work, 80) + ')' : '') + ' and put the date on the SO in the CRM. What date and time?'; }
    else if (s.date === tomorrow && st.remind !== s.date) { step = 'remind'; ask = 'reminder: ' + label + ' is booked for tomorrow (' + s.date + '). Is it confirmed with them?'; }
    else if (s.date && s.date < today && st.check !== s.date) { step = 'check'; ask = label + ' was booked for ' + s.date + '. Did it happen? Reply DONE, or tell me the new date.'; }
    if (!ask) {
      if (st.wa && st.t && !st.repliedAt) {                         // waiting on Sudha's answer
        var rep = mgReplyAfter(R, 'Joseph', st.wa, st.t);
        if (rep) { st.repliedAt = rep.t; st.reply = apOneLine(rep.text, 200); R.items[key] = st;
          mgAct(R, 'reply', j, st.to, st.to + ' replied about ' + label + ': "' + apOneLine(rep.text, 120) + '"'); }
      }
      return;
    }
    var p = mgPickRole(R, 'workshop'); if (!p) return;
    var ok = R.say(p, '🔧 ' + p.name + ', ' + ask, j);
    st[step] = step === 'book' ? now : s.date; st.t = now; st.wa = p.wa; st.to = p.name; st.repliedAt = 0; R.items[key] = st;
    mgAct(R, 'sub', j, p.name, mgT(R) + (ok ? 'Asked ' : 'Could not ask (no number) ') + p.name + ' — ' + (step === 'book' ? 'book ' : step === 'remind' ? 'tomorrow: ' : 'did it happen: ') + label);
  });
}

/* ----------------------------------------------------- Aisha: returns */
// A return should be refunded or credited within a few days. Asks the
// on-shift accounts person; "credit"/"refund"/"received" marks it done.
function aiReturns(R) {
  var now = R.now, days = (parseFloat(R.S.returnDays) || 3) * 864e5;
  R.pos.forEach(function (po) {
    if (!po || !po.id || po.creditReceived || (po.status !== 'Return Requested' && po.status !== 'Returned')) return;
    var since = mgParseTs(po.returnAt) || mgParseTs(po.createdAt); if (!since || now - since < days) return;
    var key = 'ro:' + po.id, st = R.items[key] || {};
    var j = po.jobId ? R.jobsById[po.jobId] : null;
    var its = (po.items || []).filter(Boolean), back = its.filter(function (i) { return i.returned; });
    var amt = (back.length ? back : its).reduce(function (a, i) { return a + (parseFloat(i.price) || 0) * (parseInt(i.qty, 10) || 1); }, 0);
    var label = 'Return ' + (po.num || po.id) + ' to ' + (po.supplier || '?') + (amt ? ' (£' + amt.toFixed(2) + ')' : '') + (j ? ' for ' + mgReg(j) : '');
    var n = 1;
    if (st.t && !st.repliedAt) {
      var rep = st.wa ? mgReplyAfter(R, 'Aisha', st.wa, st.t) : null;
      if (rep) {
        st.repliedAt = rep.t; st.reply = apOneLine(rep.text, 200); R.items[key] = st;
        mgAct(R, 'reply', j, st.to, st.to + ' replied to Aisha about ' + label + ': "' + apOneLine(rep.text, 120) + '"', null, null, 'Aisha');
        if (/\b(credit|credited|refund|refunded|received|in the bank|paid back)\b/i.test(rep.text) && !/\bnot\b|\bno\b/i.test(rep.text)) {
          var how = /refund|bank|paid back/i.test(rep.text) ? 'refund in the bank' : 'credit on the account';
          st.done = true;
          mgAct(R, 'credit', j, st.to, mgT(R) + label + ' — ' + how + ', marked received', null, null, 'Aisha');
          if (R.live) (R.poWrites = R.poWrites || []).push({ id: po.id, fn: function (x) {
            x.creditReceived = true; x.creditAmount = parseFloat(x.creditAmount) || amt; x.status = 'Returned'; x.creditHow = how;
            x.statusLog = (x.statusLog || []).concat([apTs() + ' ✓ ' + how + ' — ' + st.to + ' told Aisha on WhatsApp ("' + apOneLine(rep.text, 60) + '")']);
          } });
        }
        return;
      }
      if (st.n === 1 && now - st.t >= R.S.chaseAgainMin * 60e3) n = 2;
      else {
        if (st.n >= 2 && now - st.t >= R.S.escalateMin * 60e3 && !st.escalated) {
          st.escalated = now; R.items[key] = st;
          R.escal.push({ t: now, at: apTs(new Date(now)), name: st.to, agent: 'Aisha', text: label + ' — ' + mgAge(now - since) + ' since it went back, ' + st.to + ' not answered' });
          mgAct(R, 'escalate', j, 'Logan', label + ' — no answer from ' + st.to + ', on Logan\'s report', null, null, 'Aisha');
        }
        return;
      }
    } else if (st.done || (st.repliedAt && now < st.repliedAt + 864e5)) return;     // "not yet" → ask again tomorrow
    var p = mgPickRole(R, 'accounts'); if (!p) return;
    var ok = R.say(p, '💷 ' + (n === 2 ? p.name + ', following up: ' : 'Hi ' + p.name + ', ') + label + ' went back ' + mgAge(now - since) + ' ago. Has the refund come into the bank, or is the credit on our account with ' + (po.supplier || 'them') + '? Reply CREDIT, REFUND or NOT YET.', j, 'Aisha');
    st = { t: now, wa: p.wa, to: p.name, n: n, escalated: n === 2 ? 0 : st.escalated };
    R.items[key] = st;
    mgAct(R, n === 1 ? 'chase' : 'chase2', j, p.name, mgT(R) + (ok ? 'Asked ' : 'Could not ask (no number) ') + p.name + ' about ' + label, null, null, 'Aisha');
  });
}
// The morning list of suppliers waiting to be paid
function aiPayList(R) {
  var now = R.now, today = apLondon(new Date(now), 'yyyy-MM-dd');
  var mins = parseInt(apLondon(new Date(now), 'H'), 10) * 60 + parseInt(apLondon(new Date(now), 'm'), 10), at = mgMins(R.S.payList || '09:00');
  if (R.items['paylist:' + today] || mins < at || mins >= at + 120) return;
  var due = aiToPay(R); if (!due.list.length) { R.items['paylist:' + today] = { none: true }; return; }
  var p = mgPickRole(R, 'accounts'); if (!p) return;
  var text = '💷 Morning ' + p.name + ' — suppliers waiting to be paid (' + due.list.length + ', £' + due.total.toFixed(2) + '):\n' +
    due.list.slice(0, 15).map(function (x) { return '• ' + (x.urgent ? '🔴 ' : '') + x.supplier + ' £' + x.amt.toFixed(2) + ' (' + x.num + (x.reg ? ', ' + x.reg : '') + ')'; }).join('\n') +
    (due.list.length > 15 ? '\n…and ' + (due.list.length - 15) + ' more in Accounts' : '') + '\nMark each one paid in the Accounts app when it\'s done.';
  var ok = R.say(p, text, null, 'Aisha');
  R.items['paylist:' + today] = { t: now, to: p.name };
  mgAct(R, 'paylist', null, p.name, mgT(R) + (ok ? 'Sent ' : 'Could not send ') + p.name + ' the suppliers-to-pay list (' + due.list.length + ', £' + due.total.toFixed(2) + ')', null, text, 'Aisha');
}
function aiToPay(R) {
  var list = R.pos.filter(function (po) { return po && po.pay && po.pay.state === 'to-pay' && !po.paid && po.status !== 'Cancelled'; }).map(function (po) {
    var amt = (po.invoices || []).reduce(function (a, i) { return a + (parseFloat(i.gross) || 0); }, 0) ||
      (po.items || []).reduce(function (a, i) { return a + (parseFloat(i.price) || 0) * (parseInt(i.qty, 10) || 1); }, 0) * 1.2;
    var j = po.jobId ? R.jobsById[po.jobId] : null;
    return { supplier: po.supplier || '?', amt: amt, num: po.num || po.id, reg: j ? mgReg(j) : '', urgent: !!(po.pay && po.pay.urgent) };
  }).sort(function (a, b) { return (b.urgent - a.urgent) || (b.amt - a.amt); });
  return { list: list, total: list.reduce(function (a, x) { return a + x.amt; }, 0) };
}

/* ------------------------------------------------------------------ leads */
function mgLeads(R, leads) {
  var now = R.now, staffNums = R.staff.map(function (p) { return p.wa; }).filter(Boolean);
  leads.forEach(function (l) {
    if (!l || !l.id || l.deleted || l.junk || l.closed || l.status === 'done') return;
    if (staffNums.indexOf(apIntl(l.phone)) >= 0) return;
    var msgs = (l.messages || []).filter(Boolean), lastIn = null, i;
    for (i = msgs.length - 1; i >= 0; i--) { if (msgs[i].dir === 'in') { lastIn = msgs[i]; break; } }
    if (!lastIn || !lastIn.t || now - lastIn.t > 24 * 3600e3) return;
    if (msgs.slice(i + 1).some(function (m) { return m.dir === 'out' && m.status !== 'draft' && m.status !== 'failed'; })) return;
    var pingAfter = (l.jobId ? R.S.jobReplyMin : R.S.leadPingMin) * 60e3;
    var wait = now - lastIn.t, lp = R.leadPings[l.id];
    if (lp && lp.inT !== lastIn.t) lp = null;
    var who = l.name || l.handle || l.phone || 'a customer';
    if (!lp && wait >= pingAfter) {
      var p = mgPickRole(R, 'adviser');
      if (!p) return;                                    // out of hours: Sarah holds the fort
      var ok = p.wa ? R.say(p, '🧭 ' + p.name + ', ' + who + ' (' + apChannelLabel(l.channel) + (l.jobId ? ', live job' : '') + ') has been waiting ' +
        Math.round(wait / 60e3) + ' min for a reply: "' + apOneLine(lastIn.text, 120) + '"\nPlease answer them in the Lead Inbox.') : false;
      R.leadPings[l.id] = { inT: lastIn.t, at: now, to: p.name, after: pingAfter };
      mgAct(R, 'lead', null, p.name, mgT(R) + (ok ? 'Pinged ' : 'Could not ping (no number) ') + p.name + ' — ' + who + ' waiting ' + Math.round(wait / 60e3) + ' min for a reply', l.id);
    } else if (lp && !lp.escalated && wait >= (lp.after || pingAfter) + R.S.leadEscalateMin * 60e3) {
      lp.escalated = now;
      R.escal.push({ t: now, at: apTs(new Date(now)), leadId: l.id, name: lp.to, text: who + ' (' + apChannelLabel(l.channel) + ') — no reply after ' + Math.round(wait / 60e3) + ' min, ' + lp.to + ' pinged' });
      mgAct(R, 'escalate', null, 'Logan', 'Customer ' + who + ' still unanswered after ' + Math.round(wait / 60e3) + ' min — on Logan\'s report', l.id);
    }
  });
  Object.keys(R.leadPings).forEach(function (k) { if (now - R.leadPings[k].at > 3 * 864e5) delete R.leadPings[k]; });
}

/* ------------------------------------------- KITH Chats "Needs you" → Logan */
// The same test as kith-chats.html: a customer is waiting and Sarah has handed
// over, a person took the chat over, it isn't WhatsApp, or 5 min have passed.
// Logan gets each one once per customer message, with a link straight to the chat.
var MG_CLOSER = /^(thanks?|thank you|thankyou|thanx|thx|ty|cheers|ta|ok|okay|k|kk|cool|great|perfect|lovely|nice|brilliant|sound|noted|appreciated|bless|ace|safe|👍|🙏|👌|❤️)([\s!.,]+(thanks?|you|so much|very much|mate|bro|boss|sir|👍|🙏))*[\s!.]*$/i;
function mgChats(R, leads) {
  if (!R.logan || !R.logan.wa) return;
  var now = R.now, staffNums = R.staff.map(function (p) { return p.wa; }).filter(Boolean), sent = 0;
  leads.forEach(function (l) {
    if (!l || !l.id || l.deleted || l.junk || l.closed) return;
    if (staffNums.indexOf(apIntl(l.phone)) >= 0) return;
    var a = l.agent || {};
    if (a.optedOut) return;
    if (typeof alNeeds === 'function' && alNeeds(l, now, staffNums)) return;   // "📨 #N" (Sarah asks Logan) handles these, one at a time
    var msgs = (l.messages || []).filter(function (m) { return m && m.text; });
    var last = msgs[msgs.length - 1];
    if (!last || last.dir !== 'in' || !last.t) return;
    var wait = now - last.t;
    if (wait > 3 * 864e5 || MG_CLOSER.test(String(last.text).trim())) return;
    var why = a.handedOverAt ? 'Sarah handed it over' + (a.handover && a.handover.reason ? ': ' + apOneLine(a.handover.reason, 80) : '')
      : a.paused ? 'a person took it over' : l.channel !== 'whatsapp' ? 'Sarah can\'t reply on ' + apChannelLabel(l.channel)
      : wait > 5 * 60e3 ? 'no reply for ' + mgAge(wait) : '';
    if (!why) return;
    if ((R.chatPings[l.id] || {}).t === last.t) return;                   // already told about this message
    if (sent >= 6) return;                                                // a burst waits for the next minute
    var who = l.name && /[a-z]/i.test(l.name) ? l.name : (l.phone || l.handle || 'A customer');
    var complaint = /complain|unhappy|not happy|angry|disgust|terrible|rubbish|refund|ripped off|worse than|1 star|one star|review/i.test(String(last.text) + ' ' + ((a.handover && a.handover.reason) || ''));
    var ok = R.say(R.logan, (complaint ? '🚨 COMPLAINT · ' : '') + '💬 Needs you: ' + who + ' (' + apChannelLabel(l.channel) + (l.jobId ? ', live job' + (function (jj) { return jj ? ' ' + mgReg(jj) + (mgKc(R, jj) ? ' · ' + mgKc(R, jj) : '') : ''; })(R.jobsById[l.jobId]) : '') + ') — ' + why + ', waiting ' + mgAge(wait) + '.\n"' +
      apOneLine(last.text, 200) + '"\nOpen the chat: ' + apProp('CRM_URL', 'https://llogkith-spec.github.io/kith-crm/') + 'kith-chats.html?chat=' + encodeURIComponent(l.id), R.jobsById[l.jobId] || null);
    if (!ok) return;
    sent++;
    R.chatPings[l.id] = { t: last.t, at: now };
    mgAct(R, 'chat', null, 'Logan', mgT(R) + 'Told Logan: ' + who + ' needs a reply (' + why + ')', l.id);
  });
  Object.keys(R.chatPings).forEach(function (k) { if (now - R.chatPings[k].at > 7 * 864e5) delete R.chatPings[k]; });
}

/* -------------------------------------------------- Sudha's daily checks */
function mgDaily(R) {
  var now = R.now, today = apLondon(new Date(now), 'yyyy-MM-dd');
  var mins = parseInt(apLondon(new Date(now), 'H'), 10) * 60 + parseInt(apLondon(new Date(now), 'm'), 10);
  Object.keys(R.daily).forEach(function (k) {
    var d = R.daily[k]; if (d.repliedAt || !d.wa) return;
    var rep = mgReplyAfter(R, 'Joseph', d.wa, d.t);
    if (rep) { d.repliedAt = rep.t; d.reply = apOneLine(rep.text, 300); mgAct(R, 'reply', null, d.to, d.to + ' answered the ' + d.slot + ' check: "' + apOneLine(rep.text, 160) + '"'); }
  });
  var times = R.S.daily || [], lastSlot = times[times.length - 1];
  times.forEach(function (hm) {
    var key = today + ' ' + hm, m = mgMins(hm);
    if (R.daily[key] || mins < m || mins >= m + 60) return;
    var p = mgPick(R.staff.filter(function (x) { return mgHas(x, 'workshop') && !mgHas(x, 'director'); }), now, 'workshop');
    if (!p) return;
    var text = hm === lastSlot
      ? '🧭 Before you go, ' + p.name + ': is everything from today on the CRM? Any car in the workshop that isn\'t on it, any job finished but not marked, any payment taken but not recorded? Reply with anything missing, or ALL ON.'
      : '🧭 ' + (m >= 11 * 60 ? 'Midday' : 'Morning') + ' check, ' + p.name + ': any cars in that aren\'t on the CRM yet? Reply with the reg(s), or NONE.';
    var ok = R.say(p, text, null);
    R.daily[key] = { t: now, at: apTs(new Date(now)), slot: hm, to: p.name, wa: p.wa || '' };
    mgAct(R, 'daily', null, p.name, mgT(R) + (ok ? 'Sent ' : 'Could not send (no number) ') + p.name + ' the ' + hm + ' check');
  });
  // Logan before he finishes (every day)
  var lc = R.S.loganCheck, lk = today + ' logan ' + lc;
  if (lc && R.logan && !R.daily[lk] && mins >= mgMins(lc) && mins < mgMins(lc) + 60) {
    var ok2 = R.say(R.logan, '🧭 Before you finish, Logan: is everything from this afternoon on the CRM? Any car in that isn\'t on it, any job finished but not marked, any payment taken but not recorded? Reply with anything missing, or ALL ON.', null);
    R.daily[lk] = { t: now, at: apTs(new Date(now)), slot: lc, to: R.logan.name, wa: R.logan.wa || '' };
    mgAct(R, 'daily', null, R.logan.name, mgT(R) + (ok2 ? 'Sent ' : 'Could not send ') + 'Logan the ' + lc + ' check');
  }
  mgTrimKeys(R.daily, 40);
}

/* ------------------------------------------- staff asking / telling Joseph / Aisha */
// "Joseph, AB12CDE" · "Joseph, status" · "Aisha, what do we owe?"  → an answer
// "Joseph, K6YTN parts arrived, ready for the ramp" · "Aisha, amend invoice for K6YTN to £450 + VAT" → a note on the job
// 1 Dec 2026 (Logan): Sudha (and any staff on the manager page) can message them, not just Logan.
var MG_ASK_RE = /\?\s*$|^(what|whats|what's|where|who|whose|how|when|why|which|is|are|has|have|can|could|did|does|do|any|status|report|summary|update|owe|owed|returns?)\b/i;
// 2 Dec 2026 (Logan): "AB12CDE total 450 inc vat" from Logan / Sudha is an invoice change — no "Joseph," needed,
// answered in the same pass (the fast pass too). → { j, rest } or null
// 3 Dec 2026 (live, Logan: "I need Joseph to understand simple questions like this"): "KC-1922 has this been updated" was
// read as a change and got "couldn't make this change". A question about a job (and no change in it) gets a straight answer:
// was the last change done, what's on the job now, and the total inc and ex VAT.
// 3 Dec 2026 (Logan: "if I ask for the PDF can you send it via Joseph"): "KC-1893 send me the pdf" → the job's latest PDF
// (invoice from Done on, estimate before) comes back on WhatsApp as a document. The CRM makes PDFs, so if the job has changed
// since the last one was made, Joseph says so and sends the link to press Make PDF.
function mgIsPdfAsk(j, t) {
  t = String(t || ''); if (!/\b(?:pdf|invoice|estimate|copy)\b/i.test(t)) return false;
  if (!/\bpdf\b/i.test(t) && !/\b(?:send|give|get|need|want|can i (?:have|get)|forward)\b/i.test(t)) return false;
  var P = apSafe(function () { return mgIjParse(j, t.replace(/\b(?:the\s+)?(?:invoice|estimate)\s+pdf\b|\bpdf\b/gi, ' ')); }, null);
  return !P || (!P.own.length && !P.acts.length);
}
function mgPdfFor(j) {
  var inv = MG_INV_STAGES.indexOf(j.stage) >= 0 || j.stage === 'paid';
  var list = inv ? (j.invoiceDocs || []) : (j.estimateDocs || []).filter(function (d) { return d && d.kith; });
  var d = list.filter(function (x) { return x && x.url; }).slice(-1)[0];
  var reg = j.reg ? ' ' + String(j.reg).replace(/\s+/g, '').toUpperCase() : '';
  if (!d) return { inv: inv, none: true };
  var tot = parseFloat(j.quote) || 0, dt = parseFloat(d.total);
  var stale = (isFinite(dt) && dt > 0 && Math.abs(dt - tot) > 0.01) || (j.ijUndo && j.ijUndo.at && d.at && Date.parse(String(d.at).replace(',', '')) < j.ijUndo.at);
  return { inv: inv, stale: !!stale, at: d.at || '', total: isFinite(dt) && dt > 0 ? dt : tot,
    doc: { link: d.url, filename: inv ? 'KITH Cars invoice ' + (d.no || mgInvNoOf(j)) + reg + '.pdf' : 'KITH Cars estimate' + reg + '.pdf' } };
}
function mgPdfReply(R, p, j) {
  var f = mgPdfFor(j), what = f.inv ? 'invoice' : 'estimate', link = MG_CRM_URL + encodeURIComponent(j.id);
  if (f.none) return R.sayNow(p, '📄 ' + mgVehLine(j) + ' — there\'s no ' + what + ' PDF yet. Open it, press Make PDF, then ask me again and I\'ll send it: ' + link, null, 'Joseph');
  if (f.stale) return R.sayNow(p, '📄 ' + mgVehLine(j) + ' — the ' + what + ' has changed since the last PDF (now £' + (parseFloat(j.quote) || 0).toFixed(2) + ' inc VAT), so that PDF is out of date. Open it, press Make PDF, then ask me again: ' + link, null, 'Joseph');
  var ok = R.sayNow(p, '📄 ' + mgVehLine(j) + ' — ' + what + ' PDF' + (f.at ? ' (made ' + f.at + ')' : '') + ', £' + f.total.toFixed(2) + ' inc VAT (£' + (f.total / 1.2).toFixed(2) + ' ex VAT)', null, 'Joseph');
  var m = R.msgs[R.msgs.length - 1]; if (ok && m && typeof m === 'object') m.doc = f.doc;
  return ok;
}
function mgIsJobQ(j, t) {
  t = String(t || '').trim(); if (!t) return false;
  var q = /\?\s*$/.test(t) || /^(?:has|have|is|are|was|were|did|does|do|what|whats|what'?[’]?s|when|why|how|where|which|who|any|so|ok)\b/i.test(t) || /\b(?:updated|amended|changed|done|sorted|fixed)\s*(?:yet|now)?\s*\??$/i.test(t) && /^(?:has|have|is|was|did|it|this|that)\b/i.test(t);
  if (!q) return false;
  var P = apSafe(function () { return mgIjParse(j, t); }, null);
  return !P || (!P.own.length && !P.acts.length);
}
function mgJobAnswer(j, q) {
  var notes = (j.accountsNotes || []).filter(function (n) { return n && !mgIsJobQ(j, String(n.text || '').replace(/\s*\[job [^\]]*\]/gi, '')); }), last = notes[notes.length - 1], out = [];
  var head = '🧾 ' + mgVehLine(j) + ' — ' + (MG_STAGE_NAME[j.stage] || j.stage || 'on the board');
  if (!last) out.push('No changes have been asked for on this job from WhatsApp.');
  else if (!last.done && !last.autoAt) out.push('Your last change ("' + apOneLine(last.text || last.said, 70) + '") is still being done — I\'ll message you when it\'s in.');
  else {
    var r = last.result || {}, done = (r.done || []).filter(function (x) { return !/^ℹ️/.test(x); }), miss = (r.miss || []);
    if (done.length) out.push('Yes — updated ' + (last.autoAt || last.at || '') + (last.by ? ' (' + last.by + ' asked)' : '') + ':\n' + done.map(function (x) { return '• ' + x; }).join('\n'));
    if (r.why) out.push('Not changed: ' + r.why);
    if (miss.length) out.push('Not done: ' + miss.map(function (x) { return '"' + apOneLine(x, 60) + '"'; }).join(', ') + ' — I couldn\'t read ' + (miss.length > 1 ? 'those' : 'that') + '.');
    if (!done.length && !r.why && !miss.length) out.push('Your last message ("' + apOneLine(last.text || last.said, 70) + '") didn\'t change anything.');
  }
  var lab = (j.srtLines || []).filter(Boolean).map(function (l) { return l.op; }).filter(Boolean);
  out.push('On the job now — parts: ' + ((j.parts || []).map(function (x) { return x && (x.name || x.desc); }).filter(Boolean).join(', ') || 'none') + ' · labour: ' + (lab.join(', ') || 'none'));
  var tot = parseFloat(j.quote);
  if (tot > 0) out.push('Total £' + tot.toFixed(2) + ' inc VAT (£' + (tot / 1.2).toFixed(2) + ' ex VAT)');
  return head + '\n' + out.join('\n');
}
var MG_NEWJOB_RX = /\b(new job|new booking|another job|open (a )?(new )?job|create (a )?(new )?job|make (a )?(new )?job|new card)\b/i;
function mgNewJobReg(t) {
  var flat = String(t || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ');
  var m = flat.match(/\b([A-Z]{2}\s?\d{2}\s?[A-Z]{3})\b/) || flat.match(/\b([A-Z]{1,3}\s?\d{1,4}\s?[A-Z]{0,3})\b(?=.*\bNEW\b)/);
  return m ? m[1].replace(/\s+/g, '') : '';
}
// 15 Dec 2026 (Logan texted Joseph "Ab12cde / Sam 07700900123. / Oil and filter and brake fluid replacement":
// "it should go into the inbox and get things sorted, and the estimate sent out so I can chase up"). A message with a
// reg + a UK mobile + the work is a NEW job card — no "new job" words needed. Name = the words that aren't the reg,
// the number or the work (the line with the number, or the words between reg and number).
// 15 Dec 2026: a reg that already has a live job never gets a second one from a job card (the YR20KVE double)
function mgRegLive(R, reg) {
  return (R.jobs || []).some(function (j) { return mgReg(j) === reg && !j.mergedInto && !j.deleted && ['lost', 'done', 'followup', 'accounts', 'receivable', 'review'].indexOf(j.stage) < 0; });
}
function mgJobCard(text) {
  var t = String(text || '').replace(/\[job [^\]]*\]/g, '').trim(); if (!t) return null;
  var reg = (t.toUpperCase().replace(/[^A-Z0-9 \n]/g, ' ').match(/\b([A-Z]{2}\s?\d{2}\s?[A-Z]{3})\b/) || [])[1]; if (!reg) return null;
  var pm = t.match(/(?:\+?44\s?7|\b07)\d{3}\s?\d{3}\s?\d{3}\b/); if (!pm) return null;
  var phone = pm[0].replace(/\D/g, '').replace(/^447/, '07').replace(/^44/, '0');
  var regRx = new RegExp(reg.replace(/\s/g, '').split('').join('\\s*'), 'i');
  var lines = t.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean), name = '', work = [];
  if (lines.length > 1) {
    lines.forEach(function (l) {
      var rest = l.replace(regRx, ' ').replace(pm[0], ' ').replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, '').replace(/\s{2,}/g, ' ');
      if (!rest) return;
      if (!name && (l.indexOf(pm[0]) >= 0 || (/^[A-Za-z][A-Za-z .'-]{0,30}$/.test(rest) && rest.split(/\s+/).length <= 3 && !/\b(oil|filter|brake|service|mot|tyre|clutch|fluid|repair|replace|check|diag|noise|light)/i.test(rest)))) name = rest;
      else work.push(rest);
    });
  } else {
    var after = t.replace(regRx, '\u0001').split(pm[0]);
    var before = after[0].replace('\u0001', ' ').replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, ''), aft = (after[1] || '').replace('\u0001', ' ').replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, '');
    if (before.split(/\s+/).length <= 3) { name = before; work = [aft]; } else { work = [before, aft]; }
  }
  name = name.replace(/\b(mr|mrs|ms|miss)\.?\s*/i, function (m0) { return m0; }).replace(/[.,]+$/, '').trim();
  var w = work.join('. ').replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, '').replace(/\s{2,}/g, ' ');
  if (!w || w.split(/\s+/).length < 2) return null;
  return { reg: reg.replace(/\s/g, ''), phone: phone, name: name ? name.charAt(0).toUpperCase() + name.slice(1) : '', work: w.charAt(0).toUpperCase() + w.slice(1) };
}
// Make the new job: customer + car copied from that reg's latest job, the work from the message, a KC number straight away.
function mgNewJob(R, p, reg, text, card) {
  var all = (R.jobs || []).concat([]).filter(function (j) { return mgReg(j) === reg; }).sort(function (a, b) { return (b.stageAt || 0) - (a.stageAt || 0); });
  var prev = all[0] || null;
  var work = String(text || '').replace(/\bjoseph\b[,:]?/ig, ' ').replace(new RegExp(reg.split('').join('\\s*'), 'ig'), ' ')
    .replace(MG_NEWJOB_RX, ' ').replace(/\b(it'?s|has|car|van)?\s*(come in|came in|arrived|here now|is here|on site|in the garage|dropped off)\b/ig, ' ')
    .replace(/\b(needs to|needs|need to|need|please|pls|for|it)\b/ig, ' ').replace(/\badd\s*blue\b/ig, 'AdBlue').replace(/\bdpf\b/ig, 'DPF')
    .replace(/\s+([.,])/g, '$1').replace(/^[\s.,:-]+|[\s.,:-]+$/g, '').replace(/\s{2,}/g, ' ');
  work = work ? work.charAt(0).toUpperCase() + work.slice(1) : 'New job — work to confirm';
  if (card && card.work) work = card.work;
  var here = /\b(come in|came in|arrived|here now|is here|on site|in the garage|dropped off|in today)\b/i.test(text);
  var now = new Date(R.now), A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = '';
  for (var i = 0; i < 5; i++) r += A[Math.floor(Math.random() * 32)];
  var id = 'J' + apLondon(now, 'yyMMdd') + r;
  var copy = ['name', 'phone', 'email', 'waNumber', 'make', 'model', 'year', 'vehicle', 'engine', 'fuel', 'vin', 'colour', 'custType', 'account', 'company', 'address', 'postcode'];
  var j = { id: id, reg: reg, work: work, stage: 'intake', stageAt: R.now, createdAt: now.toISOString(), source: 'Joseph (WhatsApp)', by: p.name,
    parts: [], payments: [], log: [{ t: apTs(now), s: '🆕 New job made by Joseph — ' + p.name + ' on WhatsApp: "' + apOneLine(text, 160) + '"' + (prev ? ' · customer and car copied from ' + (mgKc(R, prev) || prev.id) : '') }] };
  if (prev) copy.forEach(function (k) { if (prev[k] != null && prev[k] !== '') j[k] = prev[k]; });
  if (card) { if (card.name) j.name = card.name; if (card.phone) { j.phone = card.phone; if (prev && prev.phone !== card.phone) { delete j.waNumber; } } j.source = 'Joseph (' + p.name + ' sent the job card)'; }
  if (prev) j.linkedJobId = prev.id;
  if (here) { j.arrivedAt = apTs(now); j.onSiteConfirmedAt = apTs(now); j.log.push({ t: apTs(now), s: '📍 ' + p.name + ' says the car is here' }); }
  var kc = '';
  if (R.live) {
    var made = apCasRow(id, function (x) { return x ? null : j; });
    if (!made) return R.sayNow(p, '🧭 I couldn\'t make the new job for ' + reg + ' just now — please try again in a minute.', null, 'Joseph');
    apSafe(function () { apCasRow('__jobnos__', function (d) { d = d || {}; var map = d.map || {}; if (map[id]) { kc = 'KC-' + map[id]; return null; }
      var next = Math.max(1000, d.next || 1000); Object.keys(map).forEach(function (k) { if (+map[k] > next) next = +map[k]; });
      map[id] = ++next; kc = 'KC-' + next; R.jobNos[id] = next; return { map: map, next: next }; }); });
  }
  R.jobs.push(j); R.jobsById[id] = j;
  mgAct(R, 'note', j, p.name, mgT(R) + 'New job ' + (kc || id) + ' · ' + reg + ' made for ' + p.name + ': ' + apOneLine(work, 80));
  return R.sayNow(p, '🆕 ' + (kc || id) + ' · ' + reg + (j.make ? ' ' + [j.make, j.model].filter(Boolean).join(' ') : '') + (j.name ? ' · ' + j.name : '') + ' — new job made at 1 · Intake' +
    '\nWork: ' + work + (card ? '\nCustomer: ' + [j.name, j.phone].filter(Boolean).join(' · ') + '\nNext: the estimator prices it, the quote goes to the customer by text, and I chase it.' : prev ? '\nCustomer and car copied from ' + (mgKc(R, prev) || prev.id) + '.' : '\nNo earlier job for this reg — add the customer\'s name and number on the job.') +
    (here ? '\nMarked as here, so it\'ll be pushed to get priced.' : '') + '\nTo add to it: "' + (kc || id) + ' add …". Open it: ' + MG_CRM_URL + encodeURIComponent(id), j, 'Joseph');
}
function mgInvMsg(R, p, text) {
  if (!p || (MG_IJ_TRUSTED.indexOf(String(p.name || '').toLowerCase()) < 0 && p !== R.logan)) return null;
  // 4 Dec 2026 (live, Logan: "BW19 OFU new job. Needs DPF solution and AdBlue solution" → "BW19OFU has 7 open jobs — which one?").
  // "new job" means a NEW job — never one of the car's old ones.
  if (MG_NEWJOB_RX.test(String(text || ''))) { var nr = mgNewJobReg(text); if (nr) return { newJob: true, reg: nr, rest: String(text) }; }
  if (!/\bKC\s*[-–#]?\s*\d{3,6}\b/i.test(String(text || ''))) { var jc = mgJobCard(text); if (jc && !mgRegLive(R, jc.reg)) return { newJob: true, reg: jc.reg, rest: String(text), card: jc }; }   // 15 Dec: reg + mobile + work = new job
  var kc = mgKcJobs(R, text);
  // 3 Dec 2026 (live): "KC-1963 remove …" got no answer at all — the job wasn't on the live board (paid / closed / lost)
  if (!kc.length) { var kn = (String(text || '').match(/\bKC\s*[-–#]?\s*(\d{3,6})\b/i) || [])[1];
    if (kn) { var kid = Object.keys(R.jobNos || {}).filter(function (id) { return String(R.jobNos[id]) === kn; })[0];
      // 3 Dec 2026 (Logan: "get this changed — I need it amended"): closed jobs (invoiced / paid / done) are amended too.
      // They aren't on the live board, so the job is read on its own.
      R._closed = R._closed || {};
      if (kid && !(kid in R._closed)) R._closed[kid] = apSafe(function () { var d = apGetRow(kid).data; if (d) d.id = d.id || kid; return d; }, null);
      if (kid && R._closed[kid]) kc = [R._closed[kid]];
      else return { closed: 'KC-' + kn, id: kid || '' }; } }
  if (kc.length === 1) {
    var kr = String(text || '').replace(/\bKC\s*[-–#]?\s*\d{3,6}\b|\bJ\d{5,7}\b/gi, ' ').replace(new RegExp('\\b' + (mgReg(kc[0]) || '#').split('').join('\\s*') + '\\b', 'i'), ' ').replace(/\s+/g, ' ').trim();
    // the job is NAMED by its KC number: always take it, so even a change Joseph can't read gets a "couldn't — why" reply
    if (kr && mgIsPdfAsk(kc[0], kr)) return { j: kc[0], rest: kr, pdf: true };
    if (kr && mgIsJobQ(kc[0], kr)) return { j: kc[0], rest: kr, ask: true };
    return kr ? { j: kc[0], rest: kr } : null;
  }
  var t = String(text || '').trim(), m = t.match(/^([A-Za-z0-9]{2,4})\s?([A-Za-z0-9]{2,4})?\b[\s,:\-—]*(.*)$/);
  if (!m) return null;
  var cands = [String(m[1] + (m[2] || '')).toUpperCase(), String(m[1]).toUpperCase()];
  for (var k = 0; k < cands.length; k++) {
    var reg = cands[k]; if (reg.length < 4) continue;
    var pk = mgPickReg(R, reg, t);
    if (!pk.job && !pk.many) continue;
    if (pk.many) { var acc = pk.many.filter(function (x) { return x.stage === 'accounts'; }); if (acc.length === 1) pk = { job: acc[0] }; }   // the invoice in accounts, if only one is (#357)
    var rest = k === 0 ? m[3] : t.slice(m[1].length).replace(/^[\s,:\-—]+/, '');
    rest = rest.replace(/\bKC\s*[-–#]?\s*\d{2,6}\b[\s,:\-—]*/i, '').trim();
    var P = mgIjParse(pk.job || pk.many[0], rest);
    if (P.own.length || P.acts.length) return pk.job ? { j: pk.job, rest: rest } : { many: pk.many, rest: rest };
  }
  var nm = mgNameJobs(R, t);                                   // 2 Dec 2026: the customer's name instead of a reg
  if (nm.length) {
    if (nm.length > 1) { var nacc = nm.filter(function (x) { return x.stage === 'accounts'; }); if (nacc.length === 1) nm = nacc; }
    var nrest = mgNameStrip(R, nm[0], t), NP = mgIjParse(nm[0], nrest);
    if (NP.own.length || NP.acts.length) return nm.length === 1 ? { j: nm[0], rest: nrest } : { many: nm, rest: nrest };
  }
  // 3 Dec 2026 (Logan: "I need it to understand a human being who is working and rushing"): a follow-up with no job number —
  // "this is wrong, add the oil filter at 12" — is about the job Joseph's last receipt/answer was about (last 20 min).
  var fj = mgLastJobFor(R, p);
  if (fj && /\b(?:add|remove|take (?:it )?off|price|cost|labou?r|hours?|markup|ex vat|inc vat|wrong|change|amend|put|should be|instead|not|isn'?t|part|line|qty|quantity|litres?)\b|£\s?\d/i.test(t) && t.split(/\s+/).length >= 3) {
    if (mgIsPdfAsk(fj, t)) return { j: fj, rest: t, pdf: true };
    if (mgIsJobQ(fj, t)) return { j: fj, rest: t, ask: true };
    return { j: fj, rest: t };
  }
  return null;
}
function mgLastJobFor(R, p) {
  if (!p || !p.wa) return null;
  var last = mgSentTo(R, p.wa).filter(function (m) { return m.jobId && /^\s*(?:🧾|📄)/.test(m.text || '') && (m.t || 0) > R.now - 20 * 60e3; }).slice(-1)[0];
  if (!last) return null;
  var j = (R.jobsById || {})[last.jobId];
  if (!j) { R._closed = R._closed || {}; if (!(last.jobId in R._closed)) R._closed[last.jobId] = apSafe(function () { var d = apGetRow(last.jobId).data; if (d) d.id = d.id || last.jobId; return d; }, null); j = R._closed[last.jobId]; }
  return j || null;
}
// Apply waiting invoice notes on these jobs now and tell the person (instead of on the next minute run)
function mgInvoiceNow(R, ids) {
  var seen = {};
  (ids || []).forEach(function (id) {
    if (!id || seen[id]) return; seen[id] = 1;
    var fresh = apSafe(function () { return apGetRow(id).data; }, null); if (!fresh) return;
    fresh.id = fresh.id || id;
    apSafe(function () { mgInvoiceServer(R, [fresh], R.live); });
    apSafe(function () { mgInvoiceNews(R, [fresh], R.live); });
  });
}
function mgQuestions(R, cfg) {
  R.brainCalls = 0; R.relay = mgCopy(cfg.relay, {});
  Object.keys(R.relay).forEach(function (k) { if (R.relay[k].t < R.now - 24 * 3600e3) delete R.relay[k]; });
  (R.staff || []).forEach(function (p) {
    if (!p || !p.wa) return;
    ['Joseph', 'Aisha'].forEach(function (agent) {
      var hk = agent + ':' + p.wa, seen = R.handled[hk] || 0, fk = 'free:' + hk;
      // 1 Dec 2026 (Logan): talk like a real manager — answer anything sent to him, not only "Joseph, …".
      // Messages without his name count only if he's the one they last spoke to and nothing else used them.
      if (R.handled[fk] == null) R.handled[fk] = R.now;           // first run: don't answer the backlog
      var la = R.lastAsk[p.wa] || {}, mine = (la.agent || 'Joseph') === agent;
      var rel = R.relay[p.wa];
      var batch = (R.inbox[agent][p.wa] || []).filter(function (m) {
        if (m.t < R.now - 6 * 3600e3) return false;
        var mk = p.wa + ':' + m.t;   // the same message can sit in both Joseph's and Aisha's inbox — handle it once
        if (!m.used && !R.usedMsgs[mk] && m.t > seen && mgInvMsg(R, p, m.text)) return true;   // Joseph or Aisha — whoever they last spoke to
        if (!m.used && !R.usedMsgs[mk] && m.t > seen && R.which[p.wa] && m.t > R.which[p.wa].t && /^\s*(?:no\.?|number|job)?\s*\d{1,2}\s*[.)]?\s*$|\bKC\s*[-–#]?\s*\d{2,6}\b/i.test(m.text)) return true;   // "AB12CDE total 450" — Logan / Sudha
        // an answer to something asked for Logan still goes back to him, even if it also closed a chase
        if (m.used) return !!(rel && m.t > rel.t && m.t > Math.max(seen, R.handled[fk]));
        if (m.named) return m.t > seen;
        return !R.fast && mine && m.t > Math.max(seen, R.handled[fk]);   // fast pass: only messages that name Joseph/Aisha
      });
      if (!batch.length) return;
      batch.forEach(function (m) { R.handled[hk] = Math.max(R.handled[hk] || 0, m.t); R.handled[fk] = Math.max(R.handled[fk], m.t); });
      // 5 Dec: an answer to Aisha's bank question ("no idea", "fuel") — before the yes/no filter below
      batch = batch.filter(function (m) { if (mgArrivalPhotos(R, p, m.text) || aiBankAnswer(R, p, m.text)) { m.used = true; R.usedMsgs[p.wa + ':' + m.t] = R.now; return false; } return true; });
      if (!batch.length) return;
      batch = batch.filter(function (m) { return !/^(yes|y|yep|yeah|ok|approve|approved|done|no|n|nope|not yet)\b/i.test(m.text) || m.text.split(/\s+/).length > 6; });
      if (!batch.length) return;
      // their answer to "which job?" → the held request is done on that job
      if (R.which[p.wa]) batch = batch.filter(function (m) { return !mgWhichAnswer(R, p, m); });
      if (!batch.length) return;
      // house rules: "rule: …", "rules", "delete rule 3" (4 Dec 2026)
      batch.forEach(function (m) { apSafe(function () { mgUpsellFromText(R, p, m.text); }); });   // 5 Dec: "also needs …" → upsell for the Sales CRM (message still handled below)
      batch = batch.filter(function (m) { if (aiTillReply(R, p, m) || aiPayListReply(R, p, m) || mgInvDateCommand(R, p, m.text) || mgXmasCommand(R, p, m.text) || mgLostCommand(R, p, m.text) || mgMoveCommand(R, p, m.text) || aiFileCommand(R, p, m.text) || mgQcCommand(R, p, m.text) || mgBeatCommand(R, p, m.text) || aiMonthCommand(R, p, m.text) || aiBankCommand(R, p, m.text) || aiLinkCommand(R, p, m.text) || mgPaidCommand(R, p, m.text) || mgRuleCommand(R, p, m.text)) { m.used = true; R.usedMsgs[p.wa + ':' + m.t] = R.now; return false; } return true; });
      if (!batch.length) return;
      // invoice changes: straight to the invoice editor, answered in this pass — no AI round trip
      var inv = batch.filter(function (m) { return mgInvMsg(R, p, m.text); });
      if (inv.length) {
        var ids = [];
        inv.forEach(function (m) {
          var hit = mgInvMsg(R, p, m.text);
          m.used = true; R.usedMsgs[p.wa + ':' + m.t] = R.now;
          if (hit.closed) { R.sayNow(p, '🧾 ' + hit.closed + (hit.id ? ' is closed (paid, finished or lost), so I can\'t change it from WhatsApp. Open it in the CRM to change it: ' + MG_CRM_URL + encodeURIComponent(hit.id) : ' — I can\'t find that job number. Check the number, or send the reg instead.'), null, 'Joseph'); return; }
          if (hit.many) { mgAskWhich(R, p, { kind: 'invoice', text: hit.rest, said: m.text }, hit.many); return; }
          if (hit.newJob) { mgNewJob(R, p, hit.reg, m.text, hit.card); return; }
          if (hit.pdf) { mgPdfReply(R, p, hit.j); mgAct(R, 'answer', hit.j, p.name, mgT(R) + 'Joseph sent ' + p.name + ' the PDF: "' + apOneLine(m.text, 60) + '"'); return; }
          if (hit.ask) { R.sayNow(p, mgJobAnswer(hit.j, hit.rest), null, 'Joseph'); mgAct(R, 'answer', hit.j, p.name, mgT(R) + 'Joseph answered ' + p.name + ': "' + apOneLine(m.text, 60) + '"'); return; }
          if (R.live) apSafe(function () { apCasJob(hit.j.id, function (x) {
            if (!mgNoteNew(x, m.text) || !mgNoteNew(x, hit.rest)) return null;
            x.accountsNotes = (x.accountsNotes || []).concat([{ at: apTs(), t: Date.now(), by: p.name, text: String(hit.rest).slice(0, 500), said: String(m.text).slice(0, 500), done: false, via: 'whatsapp-reg' }]);
            return x; }); });
          ids.push(hit.j.id);
          mgAct(R, 'invoice', hit.j, p.name, mgT(R) + p.name + ' asked for an invoice change: "' + apOneLine(m.text, 80) + '"');
        });
        if (R.live) mgInvoiceNow(R, ids);
        batch = batch.filter(function (m) { return inv.indexOf(m) < 0; });
        if (!batch.length) return;
      }
      var text = batch.map(function (m) { return m.text; }).join('\n');
      var b = mgBrain(R, cfg, p, agent, text);
      var reply;
      if (b) reply = mgBrainDo(R, p, agent, text, b);
      else {
        var named = batch.filter(function (m) { return m.named; });       // no AI: the old rules, named messages only
        if (!named.length) return;
        text = named.map(function (m) { return m.text; }).join(' ');
        reply = mgIsAsk(R, text) ? (agent === 'Aisha' ? aiAnswer(R, text) : mgAnswer(R, cfg, text)) : mgNote(R, p, agent, text);
      }
      if (!reply) return;
      R.sayNow(p, reply, null, agent);
      // 2 Dec 2026 (live): Sudha got the same reply 3 times (16:42, 16:46, 16:56) — a message Joseph has answered is
      // marked used at once, so no later run (or the other agent's inbox) answers it again
      batch.forEach(function (m) { m.used = true; R.usedMsgs[p.wa + ':' + m.t] = R.now; });
      mgAct(R, 'answer', null, p.name, mgT(R) + agent + ' answered ' + p.name + ': "' + apOneLine(text, 60) + '"', null, reply, agent);
    });
  });
  // invoice notes made while answering (AI notes / plain notes) → changed and reported in this same pass
  if (R.live && R.invTouched && R.invTouched.length) mgInvoiceNow(R, R.invTouched.splice(0));
}

/* ------------------------------------------- Joseph & Aisha's brain (Claude) */
// Script property ANTHROPIC_API_KEY (the same key Sarah uses). No key or an error → the old rules.
var MG_BRAIN_MAX = 4;   // AI replies per minute run
// 3 Dec 2026 (Logan: "voice notes + photos"): a photo staff send on WhatsApp is saved by the relay and its link sits in the
// message text — the AI now LOOKS at it (an invoice, a job sheet, a part, damage), up to 3 per message.
function mgWithImages(user) {
  var t = String(user || ''), urls = [];
  (t.match(/https:\/\/[^\s"']+\/storage\/v1\/object\/public\/[^\s"']+\.(?:jpe?g|png|webp|gif)\b/gi) || []).forEach(function (u) { if (urls.indexOf(u) < 0 && urls.length < 3) urls.push(u); });
  if (!urls.length) return t;
  return urls.map(function (u) { return { type: 'image', source: { type: 'url', url: u } }; }).concat([{ type: 'text', text: t + '\n\n(The photo' + (urls.length > 1 ? 's' : '') + ' above ' + (urls.length > 1 ? 'are' : 'is') + ' what they sent — read it: invoice lines, part names, prices, regs.)' }]);
}
function mgLLM(system, user) {
  var key = apProp('ANTHROPIC_API_KEY'); if (!key) return null;
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: apProp('JOSEPH_MODEL', 'claude-sonnet-4-6'), max_tokens: 900, system: system, messages: [{ role: 'user', content: mgWithImages(user) }] }) });
  if (res.getResponseCode() >= 300) throw new Error('Anthropic ' + res.getResponseCode() + ' ' + String(res.getContentText()).slice(0, 200));
  return (JSON.parse(res.getContentText()).content || []).map(function (c) { return c.text || ''; }).join('');
}
function mgBrain(R, cfg, p, agent, text) {
  if (R.brainCalls >= MG_BRAIN_MAX || (R.t0 && Date.now() - R.t0 > MG_BUDGET_MS + 90e3)) return null;
  R.brainCalls++;
  try {
    var out = mgLLM(mgBrainSystem(R, agent), mgBrainContext(R, cfg, p, agent, text));
    if (!out) return null;
    var t = out.replace(/```json/gi, '').replace(/```/g, ''), a = t.indexOf('{'), z = t.lastIndexOf('}');
    var b = JSON.parse(t.slice(a, z + 1));
    return b && typeof b.reply === 'string' && b.reply.trim() ? b : null;
  } catch (e) { mgAct(R, 'error', null, p.name, agent + ' AI reply failed — used the simple reply: ' + apOneLine(e && e.message, 120), null, null, agent); return null; }
}
// The last messages Joseph / Aisha sent this number (last 48 h), from the outbox
function mgSentTo(R, wa) {
  if (!R._sentBox) R._sentBox = apSafe(function () { return ((apGetRow('__outbox__').data || {}).msgs || []); }, []);
  return R._sentBox.filter(function (m) { return m && m.to === wa && (m.kind === 'manager' || m.kind === 'staff_ping') && (m.t || 0) > R.now - 48 * 3600e3 && m.status !== 'cancelled'; })
    .sort(function (a, b) { return a.t - b.t; }).slice(-8);
}
// 5 Dec 2026: Logan's handbooks, from a voice interview — how he wants each AI to work (also in HANDBOOK.md)
var MG_HANDBOOK = { joseph: "HOW LOGAN WANTS YOU TO WORK (his handbook, 5 Dec 2026):\n- A perfect day: every customer kept informed; work booked in; everyone ordering parts; every car that comes in is correct; customers told when their job is done; upsells spotted.\n- A car is \"correct\" on arrival when: it's the right car for the booking, mileage + photos are taken, keys are logged, and the job matches exactly what sales agreed with the customer.\n- Nothing gets booked in before it has been priced and signed off. Make sure everyone knows their part on the pipeline. Keep the pipeline updated yourself.\n- Upsells: ANYTHING the mechanic says the car needs gets upsold \u2014 flag it so it goes to the CRM for Logan / Joe / Elvis to call the customer.\n- Double-check labour estimates before they reach Logan's sign-off: hours right, nothing missing, nothing charged twice.\n- Chase staff very hard: chase every hour; after 2 chases with no answer tell Logan who is ignoring you and on which job.\n- Sudha and Logan keep you updated on the garage. Once a job is booked into the pipeline, tell the team what's coming in and what the job is.\n- Words: the job board is \"the pipeline\" (Sales pipeline + Workshop pipeline). \"The CRM\" is Logan's sales-and-conversion list for calls (Logan, Joe, Elvis).\n- Calls are made by Logan, Joe or Elvis \u2014 you and Sarah do the messaging.",
  aisha: "HOW LOGAN WANTS YOU TO WORK (his handbook, 5 Dec 2026):\n- Remind Logan about payments; keep track of ALL money in and ALL money out; make sure everything invoiced actually gets paid; keep the accounts side moving.\n- Marking a job paid: ask Sudha first, then check the bank statement (Metro Bank + Revolut) that the money really arrived \u2014 then mark it paid.\n- Unpaid invoices: a FRIENDLY reminder to the customer \u2014 but only after you've checked with Sudha and the bank that it really isn't paid. Never chase anyone who has paid. Retail: same day if not paid on the day. Trade accounts: every two weeks.\n- Money out: remind Logan which suppliers to pay and when; chase supplier credits for parts sent back.\n- Every day: a summary for Logan \u2014 money in, money out, who still owes us." };
// 10 Dec 2026 (Logan, answering Aisha's set-up questions): the standing facts of KITH's accounts. Aisha uses these in
// every answer; add to it as Logan answers more.
var AI_FACTS = 'KITH ACCOUNTS FACTS (Logan, 10 Dec 2026):\n' +
  '- One company for everything: Kith Cars Ltd (company 15013598). Banks: Metro Bank and Revolut. Plan (10 Dec): two Metro accounts — one for money coming IN, one for money going OUT — and Revolut to be closed soon. Moves between KITH\'s own accounts are transfers, not income or costs. No business loans besides the ramp lease. Bodywork: a £20 booking fee holds the slot; a bigger deposit (50%) only when parts are ordered. Bodywork deposits are NON-REFUNDABLE (Logan 10 Dec) — paint and parts are ordered for the car — but kept as CREDIT towards the customer\'s next job (note it on their record); mechanical deposits move with the booking. Customer deposits go into Metro if they pay by card / transfer, or the till if they pay cash — a cash deposit must be put on the job (Sudha lists them in the till count — Aisha then puts each one on its job as a CASH payment), or the job will look unpaid. Every cash payment must be recorded as cash.\n' +
  '- Year end 31 July. Accounts to 31 Jul 2026 due at Companies House by 30 Apr 2027.\n' +
  '- VAT: quarters end January, April, July, October. Return due 1 month + 7 days after the quarter ends (e.g. Nov–Jan → 7 March).\n' +
  '- Accountant: Ramesh & Co, Tooting (info@rameshandco.co.uk). Each quarter they need the till/sales report, all invoices and the bank statements for the period.\n' +
  '- Cash: customer cash stays in the till; Sudha counts the till at the end of each day. Some payments are made in cash from the till — every cash in and out must be written down (cash sales count for VAT; Ramesh needs a record of each cash payment).\n' +
  '- Weekly cash pay goes out on Fridays, from the till.\n' +
  '- Pay days: monthly payroll for a month is paid on the 15th of the next month (November pay on 15 December); split payroll/self-employed staff get their payroll part within the first 10 days of the month; some self-employed staff are paid weekly in cash.\n' +
  '- Regular bills (Logan): rent is QUARTERLY — he wants to put a third aside every month; monthly: insurances, software, waste/bins, landline, Wi-Fi, electricity, water, business rates, ramp lease, card machine. They are often paid late — remind before they are due and keep them in the cash forecast.\n' +
  '- Card payments go through Paymentsave (the card machine): takings land in the bank a few days later, less the card fees (a monthly bill). Customers can spread the cost with Payment Assist: it pays KITH the job (less its fee), so a Payment Assist job is paid when their payment arrives, not by the customer.\n' +
  '- Sudha sends Ramesh the paperwork each VAT quarter; Aisha prepares the pack and reminds her.\n' +
  '- Customer credit accounts (Logan 11 Dec): only TWO — St Joseph\'s Travel (STJ) and Wellington Cars — both 14 days to pay. Everyone else pays on collection. Accident claims: Qdos pays within 24 hours of our invoice and keeps an 8% cut — chase Qdos if it hasn\'t landed in 2 days.\n' +
  '- Parts: Sudha pays suppliers by card on the day. NAPA is a credit account — paid monthly on their statement. BCA (car auctions): if BCA finance is approved, cars bought on it must be paid back within 90 days — track every one.\n' +
  '- Logan\'s biggest worry: where cash is coming IN from and going OUT to. Every job must go through the CRM.\n' +
  '- Suppliers: almost everything is paid by card on the day. Paint suppliers Capital Car Colours and Croydon Auto Colours (CAC) are lenient — paid when we can, so they can carry a balance; keep track of what we owe them. NAPA was a credit account — not sure it still is; ask before assuming credit.\n';
// 10 Dec 2026: facts that must NOT go in this public repo (who is on payroll / self-employed, anything about staff pay)
// live in the private database row __aifacts__ ({ lines: ['…', …] }) and are added to Aisha's knowledge at run time.
function aiPrivateFacts() {
  var d = apSafe(function () { return apGetRow('__aifacts__').data || {}; }, {}) || {};
  var L = (d.lines || []).filter(function (x) { return typeof x === 'string' && x.trim(); });
  return L.length ? 'PRIVATE ACCOUNTS FACTS (from Logan — never repeat to customers):\n- ' + L.join('\n- ') + '\n' : '';
}
function mgBrainSystem(R, agent) {
  var me = agent === 'Aisha'
    ? 'You are Aisha, the accounts manager at KITH Cars Group (garage + bodyshop, Hackbridge, South London). You look after invoices, payments in and out, supplier bills, returns/refunds and warranty claims. You chase Sudha (on-site accounts) for anything needed.'
    : 'You are Joseph, the workshop manager at KITH Cars Group (garage + bodyshop, Hackbridge, South London). You run the workshop through the CRM: every job, who has it, what is stuck, parts/POs, bookings, sign-offs. The owner is Logan; Sudha runs the floor 08:00–14:00 Mon–Fri. Staff: ' + (R.staff || []).map(function (s) { return s.name + (s.role ? ' (' + s.role + ')' : ''); }).join(', ') + '.';
  me += '\n\n' + (agent === 'Aisha' ? MG_HANDBOOK.aisha : MG_HANDBOOK.joseph);
  if (agent === 'Aisha') me += '\n\n' + AI_FACTS + aiPrivateFacts();
  if (agent === 'Aisha') me += '\n\nYOU KNOW THE ACCOUNTS (Logan 7 Dec: "she needs to know everything accounts"): the ACCOUNTS BOOK in the data is live. Answer any money question from it — takings, who owes what and for how long, VAT, deposits, suppliers, parts spend, bank in/out, unexplained payments — with the actual figures and a one-line working ("£4,320 in this week: £2,900 bank, £1,420 card"). Add up from the lines when the question is narrower (one customer, one supplier, one day). Never guess a number that is not in the book; say what is missing and who can give it.';
  return me + '\n\n' +
    'Staff text fast on phones and by voice: expect typos, missing words, no punctuation, poor grammar and English as a second language ("remoev brake grese", "car is reach", "gx66 in", "custmer say ok"). Work out what they MEAN from the words and the CRM, never correct their English, and only if it is truly unclear ask ONE short question. A reg with one character off (O/0, I/1, a letter missed) means the open car it is closest to — say which reg you used.\n' +
    'Every £ figure you write says whether it is inc VAT or ex VAT (e.g. "£95.60 inc VAT", "£15.00 ex VAT") — never a bare £ amount (Logan).\n' +
    'A part price they give is ALWAYS the cost — the standard markup is added automatically. Never ask which markup to use.\n' +
    'If they ask for an invoice, estimate or job change but do not say WHICH job (no reg, KC number, invoice number or customer name), never guess and never put it on a job: ask "Which job? Send the KC number or the reg — e.g. KC-1922 bulb to 15." If they say several invoices need changing, ask them to send each change as its own message starting with the KC number.\n' +
    'When they answer one of your numbered lists ("1 in progress", "2 not interested", "3 booking Friday"), the number is that line of your last list: act on that job (note, move or invoice change) and confirm each one by reg.\n' +
    'You are chatting on WhatsApp with a member of the team. Sound like a real, sharp UK workshop manager texting: short, natural, direct, friendly, no corporate waffle, no "As an AI", no long menus. ' +
    'First work out what they actually want or what the real issue is, then deal with it. Use their name now and then, not every message. Plain text; a short list only when listing several jobs. Normally 1–6 lines.\n\n' +
    'Facts: use ONLY the CRM data you are given. Never invent a job, price, date, ETA or reply. If the data does not say, say so plainly and offer to find out — and do it by adding a message to the right staff member.\n' +
    'What you can do (in the JSON): reply; put notes on jobs (when someone tells you news about a job — parts arrived, customer called, price agreed); message staff (to chase someone, ask a question, or pass an answer back to Logan when you asked on his behalf).\n' +
    'Sudha has the SAME rights as Logan to move jobs, change invoices and estimates, and undo your last change — never tell Sudha "only Logan can". Only sign-offs (YES/NO on a quote) are Logan\'s alone.\n' +
    'Moving jobs (ONLY when Logan or Sudha tells you to, e.g. "move AB12CDE to accounts", "K6YTN is booked in", "put it in progress"): add it to "moves" with the stage key — ' + Object.keys(MG_STAGE_NAME).map(function (k) { return k + '=' + MG_STAGE_NAME[k]; }).join(', ') + '. Say in your reply what you moved. If anyone else asks, tell them to ask Sudha or Logan.\n' +
    'What you cannot do: approve quotes, message customers (Sarah does customers — offer to have it put on the job for her), or pay anyone. For sign-offs Logan replies "YES <reg>" or "NO <reg> + what to change"; for "is it done?" Sudha or Logan replies "YES <reg>". Say that if relevant.\n' +
    'If a staff member is answering something you asked them for Logan, thank them, note it on the job, and send Logan the answer.\n' +
    'If their message refers back to something you or Aisha sent them ("make this clearer", "what does each one involve", "which ones?"), answer about THOSE jobs: reg, car, customer and the work on each, from the CRM data. Never ask "which job?" when the jobs are in what you sent.\n' +
    'Invoice changes (Sudha / Logan: "amend the invoice for AB12CDE — remove the wipers", "total should be 450 inc VAT", "invoice number 1234", "mileage 84210", "PO 4471"): put the change as a note on that job (notes array, with the reg). Write the note text in correct spelling as one of these, one change per line: "remove <part or job>", "<part> to <£ cost>", "<labour line> labour to <£ ex VAT>", "<labour line> <N> hours", "add part <name> £<cost>", "add <N>h <job>", "add <job>", "total <£> inc VAT", "mileage <N>", "invoice number to <X>", "PO <X>", "undo". The CRM then makes the change itself within a minute and you WhatsApp them what changed and the new total so they can double-check, press Make PDF and send it. Reply like: "On it — I\'ll message you as soon as AB12CDE\'s invoice is changed." Never say it is already changed, and never say it is only a note.\n' +
    'If someone sounds annoyed or something is going wrong (customer complaint, safety, car damaged, money missing), take it seriously and tell Logan straight away.\n\n' +
    'People often name the CUSTOMER instead of the reg ("Tariq\'s job is done", "mrs okafor"). Find that customer in the jobs above and use that job\'s reg and KC number. If the customer has more than one live job, ask which (numbered KC list) — never guess.\n' +
    'Job numbers: every job has a KC number (KC-1674 — what the CRM card shows) and an id (J400001). When a reg has more than one live job, always put "job":"KC-…" in notes, moves and messages. If the person did not say which job and it is not obvious, do NOT guess and do NOT act: ask, listing them numbered as "KC-… · work · stage · £total". When they answer with a number or a KC number, do what they first asked on that job.\n' +
    'TASKS — you are everyone\'s personal workshop manager. When Logan, Sudha or anyone tells you to get something done ("get the brake parts ordered for KC-1997", "make sure Elvis calls Mr Patel tomorrow", "remind me at 4 to chase the insurer", "Paul needs to price KC-2217 today") add it to "tasks". ' +
    'Send it to the RIGHT person: the one they name; if they name nobody, pick by role from STAFF — parts ordering/returns → parts; pricing, labour times, estimates → estimator; calling or messaging a customer about a booking or quote → service adviser (Elvis); the workshop floor, cars in/out, mechanics, payments taken on site → Sudha; sign-offs and money decisions → Logan. "Remind me…" = to the person you are talking to. ' +
    'Write the task as a clear instruction the owner can act on without asking (what, which car — KC number + reg —, by when). due = when it must be done by, as "yyyy-MM-dd HH:mm" London time, or empty. You chase the owner until it is done and tell the person who asked. ' +
    'When the owner says a task is done ("T12 done", "done", "ordered", "called him — booked Friday"), put its id in "done" with what they said; pass their news on as a note on the job too. Never make a task for something you can do yourself right now (a note, a move, an invoice change).\n' +
    'Reply with JSON only:\n{"reply":"your WhatsApp reply to this person","notes":[{"reg":"AB12CDE","job":"KC-1674 or empty","text":"what to note on the job"}],"moves":[{"reg":"AB12CDE","job":"KC-1674 or empty","to":"accounts"}],"messages":[{"to":"Staff name","reg":"AB12CDE or empty","text":"what to send them","forLogan":true}],"tasks":[{"to":"Staff name","reg":"AB12CDE or empty","job":"KC-… or empty","text":"the instruction","due":"yyyy-MM-dd HH:mm or empty"}],"done":[{"id":"T12","said":"what they said"}],"lessons":[{"agent":"both","rule":"…"}]}\n' +
    'LEARNING: when Logan or Sudha corrects you or Sarah ("that\'s wrong", "don\'t do that", "why did you…", "from now on", "always", "never", "remember") work out the general rule behind it and add it to "lessons" as ' +
    '{"agent":"joseph"|"sarah"|"both","rule":"one clear sentence a new member of staff could follow"}. Say in your reply that you\'ve saved it. Never save a rule from anyone else.\n' +
    'notes, messages, tasks and done may be empty arrays. Only message people in the staff list. Never message the person you are replying to.';
}
// ── HOUSE RULES (Logan 4 Dec 2026: "let's get the AI agents smarter" → learn from corrections) ──────────────────────
// Every time Logan or Sudha corrects Joseph or Sarah, or says "from now on / always / never / remember / rule: …",
// it's saved as a house rule (row __lessons__) and both AIs follow it from then on: Joseph's brain, Joseph's invoice
// reader, and Sarah's replies to customers. "rules" lists them; "delete rule 3" removes one.
function mgRules(R) { if (!R._rules) R._rules = apSafe(function () { return ((apGetRow('__lessons__').data || {}).list || []).filter(Boolean); }, []) || []; return R._rules; }
function mgRulesFor(R, who) { return mgRules(R).filter(function (r) { return r.agent === 'both' || r.agent === who; }); }
function mgRulesText(R, who) { return mgRulesFor(R, who).slice(-40).map(function (r, i) { return '- ' + r.rule; }).join('\n'); }
function mgCanTeach(R, p) { return p && (p === R.logan || mgHas(p, 'director') || mgHas(p, 'workshop')); }
function mgSaveRule(R, p, agent, rule) {
  rule = apOneLine(String(rule || '').replace(/^\s*(rule|lesson|remember)\s*[:\-]\s*/i, ''), 300); if (rule.length < 6) return null;
  agent = /^(joseph|sarah|both)$/.test(agent) ? agent : 'both';
  var saved = null;
  if (R.live) apCasRow('__lessons__', function (d) { d = d || {}; var list = (d.list || []).filter(Boolean);
    if (list.some(function (x) { return mgNoteNorm(x.rule) === mgNoteNorm(rule); })) return null;
    saved = { id: (d.n || list.length) + 1, t: apTs(), by: p.name, agent: agent, rule: rule }; list.push(saved); return { n: saved.id, list: list.slice(-80) }; });
  else saved = { id: mgRules(R).length + 1, by: p.name, agent: agent, rule: rule };
  if (saved) { R._rules = mgRules(R).concat([saved]); mgAct(R, 'note', null, p.name, mgT(R) + '📌 Rule saved (' + agent + '): ' + apOneLine(rule, 80)); }
  return saved;
}
// "rule: …" / "rules" / "delete rule 3" — straight away, no AI needed
function mgRuleCommand(R, p, text) {
  if (!mgCanTeach(R, p)) return false;
  var t = String(text || '').trim(), m;
  if (/^(list\s+)?(house\s+)?rules\??$|^what are (the|your) rules\??$/i.test(t)) {
    var list = mgRules(R);
    R.sayNow(p, list.length ? '📌 House rules (Joseph + Sarah follow these):\n' + list.slice(-30).map(function (r) { return r.id + '. ' + (r.agent !== 'both' ? '[' + r.agent + '] ' : '') + r.rule; }).join('\n') + '\nRemove one: "delete rule 3"' : '📌 No house rules yet. Send "rule: …" or just correct me and I\'ll save it.', null, 'Joseph');
    return true;
  }
  if ((m = t.match(/^(delete|remove|drop|forget)\s+rule\s+#?(\d+)\b/i))) {
    var id = +m[2], gone = null;
    if (R.live) apCasRow('__lessons__', function (d) { d = d || {}; var list = (d.list || []).filter(function (x) { if (x && x.id === id) { gone = x; return false; } return !!x; }); return gone ? { n: d.n, list: list } : null; });
    R._rules = null;
    R.sayNow(p, gone ? '🗑️ Rule ' + id + ' removed: ' + apOneLine(gone.rule, 120) : 'There\'s no rule ' + id + ' — send "rules" to see them.', null, 'Joseph');
    return true;
  }
  if ((m = t.match(/^\s*learn\s+((?:\d+[\s,&and]*)+)$/i)) && (p === R.logan || mgHas(p, 'director'))) {   // 7 Dec: OK the rules Joseph suggested
    var tk = Object.keys(R.items).filter(function (k) { return /^teach:/.test(k); }).sort().slice(-1)[0], tl = tk ? (R.items[tk].rules || []) : [];
    var nums = (m[1].match(/\d+/g) || []).map(Number), saved = [];
    nums.forEach(function (n) { var x = tl[n - 1]; if (x) { var sv2 = mgSaveRule(R, p, x.agent || 'sarah', x.rule); if (sv2) saved.push(sv2.id + '. ' + sv2.rule); } });
    R.sayNow(p, saved.length ? '📌 Saved — Sarah and Joseph follow these from now on:\n' + saved.join('\n') : 'I couldn\'t find those — the suggestions may have expired. Send "rules" to see what\'s saved.', null, 'Joseph');
    return true;
  }
  if ((m = t.match(/^(?:rule|lesson|house rule)\s*[:\-]\s*(.{6,})$/i))) {
    var who = /\bsarah\b/i.test(m[1]) && !/\bjoseph\b/i.test(m[1]) ? 'sarah' : /\bjoseph\b/i.test(m[1]) && !/\bsarah\b/i.test(m[1]) ? 'joseph' : 'both';
    var sv = mgSaveRule(R, p, who, m[1]);
    R.sayNow(p, sv ? '📌 Rule ' + sv.id + ' saved — ' + (who === 'both' ? 'Joseph and Sarah' : who.charAt(0).toUpperCase() + who.slice(1)) + ' will follow it: ' + sv.rule : '📌 Already a rule.', null, 'Joseph');
    return true;
  }
  return false;
}
function mgBrainContext(R, cfg, p, agent, text) {
  var lim = (cfg.settings && cfg.settings.limits) || {}, now = R.now, L = [];
  L.push('NOW: ' + apLondon(new Date(now), 'EEE yyyy-MM-dd HH:mm') + ' (London)');
  L.push('YOU ARE TALKING TO: ' + p.name + (p.role ? ' — ' + p.role : '') + (p === R.logan || p.name === (R.logan || {}).name ? ' (the owner/director)' : ''));
  L.push('STAFF: ' + (R.staff || []).map(function (s) { return s.name + (s.role ? ' (' + s.role + ')' : '') + (s.wa ? '' : ' [no WhatsApp]'); }).join(' · '));
  var lead = R.leadsByPhone[p.wa], hist = ((lead && lead.messages) || []).filter(function (m) { return m && m.text; }).slice(-14);
  if (hist.length) L.push('\nRECENT WHATSAPP WITH ' + p.name.toUpperCase() + ' (oldest first; "out" = you/Sarah\'s number):\n' + hist.map(function (m) {
    return (m.dir === 'in' ? p.name : 'us') + ' [' + (m.t ? apLondon(new Date(m.t), 'dd MMM HH:mm') : '') + ']: ' + apOneLine(m.text, 300); }).join('\n'));
  // 1 Dec 2026 (Logan): "make this clearer" / "what does each involve" are replies to what WE sent —
  // so the brain sees its own recent messages to this person and the jobs in them.
  var sent = mgSentTo(R, p.wa);
  if (sent.length) L.push('\nWHAT JOSEPH / AISHA SENT ' + p.name.toUpperCase() + ' RECENTLY (oldest first) — their new message is often a reply to these:\n' + sent.map(function (m) {
    return '[' + apLondon(new Date(m.t), 'dd MMM HH:mm') + '] ' + (/^\s*💷|Aisha/.test(m.text) ? 'Aisha' : 'Joseph') + ': ' + apOneLine(m.text, 400); }).join('\n'));
  var rel = R.relay[p.wa];
  if (rel) L.push('\nYOU ASKED ' + p.name.toUpperCase() + ' THIS FOR ' + rel.for.toUpperCase() + ' (' + mgAge(now - rel.t) + ' ago)' + (rel.reg ? ' about ' + rel.reg : '') + ': "' + rel.q + '"');
  // jobs the message is about
  var flat = text.replace(/[^a-z0-9]/gi, '').toUpperCase(), words = text.toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 3; });
  var about = mgKcJobs(R, text);
  if (!about.length) about = R.jobs.filter(function (j) { var r = mgReg(j); return r.length >= 4 && flat.indexOf(r) >= 0; });
  if (!about.length) text.toUpperCase().replace(/[A-Z0-9]{2,4}\s?[A-Z0-9]{2,4}/g, function (t) { if (!about.length) about = mgJobsForReg(R, t); return t; });   // reg typos
  if (!about.length && rel && rel.reg) about = R.jobs.filter(function (j) { return mgReg(j) === rel.reg; });
  if (!about.length) about = mgNameJobs(R, text).slice(0, 9);          // 2 Dec 2026: by the customer's name
  if (!about.length && sent.length) {                                  // a reply to our last messages → those jobs
    var sentFlat = sent.slice(-4).map(function (m) { return m.text; }).join(' ').replace(/[^a-z0-9]/gi, '').toUpperCase();
    about = R.jobs.filter(function (j) { var r = mgReg(j); return r.length >= 4 && sentFlat.indexOf(r) >= 0; });
  }
  if (!about.length) about = R.jobs.filter(function (j) {
    return [j.make, j.model, j.name].some(function (f) { f = String(f || '').toLowerCase(); return f.length >= 3 && words.some(function (w) { return f.split(/\s+/).indexOf(w) >= 0; }); });
  }).slice(0, 4);
  if (about.length) L.push('\nJOBS THEIR MESSAGE SEEMS TO BE ABOUT:\n' + about.slice(0, 6).map(function (j) { return mgJobStatus(R, j); }).join('\n\n'));
  var w = mgWaiting(R), st = mgStuck(R, lim);
  L.push('\nWAITING FOR LOGAN: ' + w.signoff.length + ' sign-offs' + (w.signoff.length ? ' (' + w.signoff.slice(0, 10).map(mgReg).join(', ') + ')' : '') + ' · ' + w.done.length + ' "is it done?"' + (w.done.length ? ' (' + w.done.slice(0, 10).map(function (q) { return q.reg; }).join(', ') + ')' : ''));
  L.push('OVER TIME (' + st.length + '): ' + st.slice(0, 15).map(function (j) {
    var rule = MG_STAGE_RULES[j.stage], o = rule ? mgOwners(j, rule, R.staff)[0] : null;
    return mgReg(j) + ' ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' ' + mgAge(now - mgStageSince(j)) + (o ? ' (' + o.name + ')' : ''); }).join('; '));
  var td = apLondon(new Date(now), 'yyyy-MM-dd'), dh = mgDayHours(R);
  L.push('TODAY: ' + R.jobs.filter(function (j) { return j.bookedFor === td; }).length + ' booked · ' + (Math.round((dh[td] || 0) * 10) / 10) + '/' + (parseFloat(R.S.capacityHours) || 24) + ' labour hours');
  var counts = {}; R.jobs.forEach(function (j) { var n = MG_STAGE_NAME[j.stage] || j.stage; counts[n] = (counts[n] || 0) + 1; });
  L.push('JOBS BY STAGE: ' + Object.keys(counts).map(function (k) { return k + ' ' + counts[k]; }).join(' · '));
  if (agent === 'Aisha') L.push('\n' + (apSafe(function () { return aiBook(R); }, null) || ('ACCOUNTS NOW:\n' + apOneLine(aiAnswer(R, 'what do we owe'), 1500) + '\n' + apOneLine(aiAnswer(R, 'who owes us'), 1500))));
  L.push('\nALL LIVE JOBS (reg · car · customer · stage · time in stage · mechanic · latest):');
  R.jobs.slice().sort(function (a, b) { return mgStageSince(b) - mgStageSince(a); }).slice(0, 160).forEach(function (j) {
    var c = ((j[R.key] || {}).chases || []).slice(-1)[0], lg = (j.log || []).slice(-1)[0];
    L.push(mgReg(j) + ' · ' + (mgKc(R, j) || j.id) + ' · ' + ([j.make, j.model].filter(Boolean).join(' ') || '-') + ' · ' + (j.name || '-') + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' · ' +
      (mgStageSince(j) ? mgAge(now - mgStageSince(j)) : '?') + (j.mechanic ? ' · ' + j.mechanic : '') +
      (c && c.reply ? ' · ' + c.name + ' said "' + apOneLine(c.reply, 60) + '"' : lg && lg.s ? ' · ' + apOneLine(lg.s, 60) : ''));
  });
  L.push('\nTHEIR NEW MESSAGE:\n' + text);
  apSafe(function () { var hr = mgRulesText(R, 'joseph'); if (hr) L.push('\nHOUSE RULES FROM LOGAN (always follow — they override your own habits):\n' + hr); });
  apSafe(function () { var tl = mgTaskLines(R, cfg); if (tl) L.push('\nOPEN TASKS (things people asked you to get done — you chase them):\n' + tl); });
  return L.join('\n');
}
/* ------------------- one reg, several open jobs → Joseph ASKS which (2 Dec 2026, Logan) */
// Seen live: a reg had a bodywork job and a valet. Joseph never guesses — he lists them and holds the request;
// "1" / "2" / the job number → he does it on that job. A job number (KC-1674) in the first message skips the question.
function mgJobsForReg(R, reg) {
  reg = String(reg || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(); if (reg.length < 4) return [];
  var live = function (x) { return x.stage !== 'lost' && !x.mergedInto; };
  var hit = (R.jobs || []).filter(function (x) { var r = mgReg(x); return r && r !== 'JOB' && r === reg && live(x); });
  // 2 Dec 2026 (Logan): "they must understand typos" — a reg one slip off (O/0, I/1, a letter missed, doubled or swapped)
  // finds the car, but only when exactly ONE open car is that close. Never for a word (a reg has letters and digits).
  if (!hit.length && reg.length >= 5 && reg.length <= 8 && /[A-Z]/.test(reg) && /\d/.test(reg)) {
    var sh = function (r) { return r.replace(/O/g, '0').replace(/I/g, '1'); }, near = {};
    (R.jobs || []).forEach(function (x) { var r = mgReg(x); if (!r || r === 'JOB' || r.length < 5 || !live(x)) return;
      if (sh(r) === sh(reg) || mgEd(r, reg) <= 1) (near[r] = near[r] || []).push(x); });
    var regs = Object.keys(near); if (regs.length === 1) hit = near[regs[0]];
  }
  return hit.map(function (x) { return R.jobsById[x.id] || x; });
}
// Edit distance with swapped neighbours counting as one slip ("remoev" → "remove")
function mgEd(a, b) {
  a = String(a); b = String(b); if (Math.abs(a.length - b.length) > 2) return 9;
  var d = [], i, k;
  for (i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (k = 0; k <= b.length; k++) d[0][k] = k;
  for (i = 1; i <= a.length; i++) for (k = 1; k <= b.length; k++) {
    var c = a[i - 1] === b[k - 1] ? 0 : 1;
    d[i][k] = Math.min(d[i - 1][k] + 1, d[i][k - 1] + 1, d[i - 1][k - 1] + c);
    if (i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1]) d[i][k] = Math.min(d[i][k], d[i - 2][k - 2] + 1);
  }
  return d[a.length][b.length];
}
// 2 Dec 2026 (Logan): Sudha texts fast — "remoev the brake grese", "milage 84210", "invoce number …". Each misspelt word
// is put right against Joseph's own words and THIS job's line and part names, only when one word is clearly meant.
var MG_WORDS = ('remove delete take off drop add part parts labour labor hours hour change amend price pricing cost invoice number mileage miles ' +
  'should make please estimate undo discount total line lines fixed rate order terms update correct wrong replace instead ' +
  'with without from also then this that there their the and for job jobs car vehicle sell selling supply fitted fitting fit ' +
  'brake brakes pads discs disc grease oil filter service diagnostic diagnostics wiper wipers blades bulb bulbs tyre tyres battery clutch ' +
  'timing belt alignment exhaust suspension coil spring springs gearbox engine solution cleaning valve sensor').split(' ');
var MG_KEEP = ('paid said sent done gone came come told call called phoned rang ready today here back left right rear front side near over ' +
  'wait want wants need needs have been will were what when where which while just also okay fine sure much many more less some same ' +
  'same give gave took make made like live last next week days hour time mind find kind good bad cash card bank owes owed booked arrived ' +
  'customer customers owner wife husband son daughter collect collected picked dropped keys key mot pass passed fail failed advisory').split(' ');
// "remoev" ~ "remove": the same letters with two neighbours swapped
function mgSwapOnly(a, b) { if (a.length !== b.length) return false; var d = []; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) d.push(i);
  return d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]; }
function mgFixWords(j, text) {
  var voc = {}; MG_WORDS.forEach(function (w) { voc[w] = 1; voc[w + 's'] = 1; });
  [].concat(mgSrt(j).map(function (l) { return l.op; }), (j.parts || []).map(function (p) { return p && (p.name || p.desc); }))
    .join(' ').toLowerCase().split(/[^a-z]+/).forEach(function (w) { if (w.length >= 3) { voc[w] = 1; voc[w + 's'] = 1; } });
  // real words people use that sit one letter off a job word ("paid" ~ "pair", "said" ~ "sand") are never touched
  MG_KEEP.forEach(function (w) { voc[w] = 1; });
  var list = Object.keys(voc).filter(function (w) { return MG_KEEP.indexOf(w) < 0; });
  return String(text || '').replace(/\btake of\b/gi, 'take off').replace(/[A-Za-z]{4,}/g, function (w) {
    var lw = w.toLowerCase(); if (voc[lw]) return w;
    var max = lw.length >= 9 ? 2 : 1, best = null, bd = 9, tie = false;
    list.forEach(function (v) { if (Math.abs(v.length - lw.length) > max) return;
      // a short word with one letter swapped for another is too often a different real word — only longer ones
      if (v.length === lw.length && lw.length < 6 && !mgSwapOnly(lw, v)) return;
      var e = mgEd(lw, v);
      if (e < bd) { bd = e; best = v; tie = false; } else if (e === bd && v !== best && v + 's' !== best && best + 's' !== v) tie = true; });
    return best && bd <= max && !tie ? best : w;
  });
}
// → { job } (one, or named by its KC number) · { many: [jobs] } · {} (none)
// 2 Dec 2026 (Logan): "Joseph must understand everything we text" — a customer's NAME finds their job(s) the same
// way a reg or KC number does: "<name> job is done", "mrs <name> add part bulb £4". Whole words only; one name with
// several live jobs → Joseph asks which. Staff names and everyday words that are also names never count.
var MG_NAME_STOP = ('mr mrs ms miss dr the and car cars van ltd limited travel travels garage motors services company uk ' +
  'joseph aisha sarah sudha logan elvis paul ali harith joel kith will mark bill grant rose may june april august frank hope joy ' +
  'faith sunny young long short white black brown green bell hall wood king cook page park rich ward west north best done sent ' +
  'back work here gone chase part parts total labour mileage invoice quote job jobs please thanks today').split(' ');
function mgNameToks(name) {
  return String(name || '').toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z ]+/g, ' ').split(/\s+/).filter(function (w) { return w.length >= 3 && MG_NAME_STOP.indexOf(w) < 0; });
}
function mgNameJobs(R, text) {
  var words = ' ' + String(text || '').toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  var full = [], part = [];
  (R.jobs || []).forEach(function (j) {
    if (!j || j.stage === 'lost' || j.stage === 'archived') return;
    var toks = mgNameToks(j.name); if (!toks.length) return;
    var hit = toks.filter(function (w) { return words.indexOf(' ' + w + ' ') >= 0; });
    if (hit.length === toks.length) full.push(j);
    else if (hit.some(function (w) { return w.length >= 4; })) part.push(j);
  });
  return full.length ? full : part;
}
function mgNameStrip(R, j, text) {
  var t = ' ' + String(text || '') + ' ';
  ['mr', 'mrs', 'ms', 'miss', 'dr'].concat(mgNameToks(j.name)).forEach(function (w) { t = t.replace(new RegExp('\\b' + w + '\\b[\\s,:\\-—\']*s?\\b', 'ig'), ' '); });
  return t.replace(/\s+/g, ' ').trim();
}
function mgPickReg(R, reg, text) {
  var list = mgJobsForReg(R, reg); if (!list.length) return {};
  var kc = String(text || '').match(/\bKC\s*[-–#]?\s*(\d{2,6})\b/i);
  if (kc) { var hit = list.filter(function (j) { return mgKc(R, j) === 'KC-' + kc[1] || j.id === kc[0]; })[0]; if (hit) return { job: hit }; }
  return list.length === 1 ? { job: list[0] } : { many: list };
}
function mgJobDesc(j) {
  var w = String(j.work || j.what || '').trim() || mgSrt(j).map(function (l) { return l.op; }).filter(Boolean).join(', ') || String(j.labourDesc || '').split('\n')[0];
  return apOneLine(w || 'job', 50);
}
function mgWhichList(R, list) {
  return list.slice(0, 9).map(function (j, i) {
    var q = parseFloat(j.quote) || parseFloat(j.finalEst) || 0;
    return (i + 1) + ') ' + (mgKc(R, j) || mgReg(j)) + ' ' + mgJobDesc(j) + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage) + (q ? ' · £' + q.toFixed(2) : '');
  }).join('\n');
}
function mgAskWhich(R, p, req, list) {
  if (!p || !p.wa) return;
  req.t = R.now; req.ids = list.slice(0, 9).map(function (j) { return j.id; }); req.reg = mgReg(list[0]); req.by = p.name;
  R.which[p.wa] = req;
  R.sayNow(p, '🧭 ' + req.reg + ' has ' + list.length + ' open jobs — which one?\n' + mgWhichList(R, list) + '\n\nReply 1' + (list.length > 1 ? ', 2' : '') + ' or the job number and I\'ll do it on that one.', null);
  mgAct(R, 'ask', null, p.name, mgT(R) + 'Asked ' + p.name + ' which ' + req.reg + ' job ("' + apOneLine(req.said || req.text || '', 60) + '")');
}
// Their answer → do the held request on that job. true when the message was the answer.
function mgWhichAnswer(R, p, m) {
  var w = R.which[p.wa]; if (!w || m.t <= w.t) return false;
  var t = String(m.text || '').trim(), n = t.match(/^(?:no\.?|number|job)?\s*(\d{1,2})\s*[.)]?\s*$/i), kc = t.match(/\bKC\s*[-–#]?\s*(\d{2,6})\b/i);
  var jobs = w.ids.map(function (id) { return R.jobsById[id]; }).filter(Boolean), j = null;
  if (n && +n[1] >= 1 && +n[1] <= w.ids.length) j = R.jobsById[w.ids[+n[1] - 1]];
  else if (kc) j = jobs.filter(function (x) { return mgKc(R, x) === 'KC-' + kc[1]; })[0];
  if (!j) return false;
  delete R.which[p.wa];
  m.used = true; R.usedMsgs[p.wa + ':' + m.t] = R.now;
  mgAct(R, 'note', j, p.name, p.name + ' chose ' + (mgKc(R, j) || mgReg(j)) + ' for: "' + apOneLine(w.said || w.text || '', 60) + '"');
  if (w.kind === 'invoice') {
    if (R.live) apSafe(function () { apCasJob(j.id, function (x) { x.accountsNotes = (x.accountsNotes || []).concat([{ at: apTs(), by: p.name, text: String(w.text).slice(0, 500), said: String(w.said || '').slice(0, 500), done: false, via: 'whatsapp-which' }]); return x; }); });
    if (R.live) mgInvoiceNow(R, [j.id]);
  } else if (w.kind === 'estimate') {
    var q = R.pending.filter(function (x) { return x.type === 'signoff' && !x.answer && x.jobId === j.id; })[0];
    var EP = mgIjParse(j, w.text);
    if (q && EP.acts.length) mgEstimateEdit(R, j, EP, q, p.name, w.said, !!w.yes);
    else { if (R.live) apSafe(function () { apCasJob(j.id, function (x) { x.accountsNotes = (x.accountsNotes || []).concat([{ at: apTs(), by: p.name, text: String(w.text).slice(0, 500), said: String(w.said || '').slice(0, 500), done: false, via: 'whatsapp-which' }]); return x; }); }); if (R.live) mgInvoiceNow(R, [j.id]); }
  } else if (w.kind === 'answer') {
    var q2 = R.pending.filter(function (x) { return x.type === w.type && !x.answer && x.jobId === j.id; })[0];
    if (!q2) { R.sayNow(p, '🧭 ' + (mgKc(R, j) || mgReg(j)) + ' isn\'t waiting for that any more.', j); return true; }
    q2.answer = w.yes ? 'yes' : 'no'; q2.answeredAt = R.now; q2.note = apOneLine(w.note || '', 300);
    if (q2.type === 'signoff') mgSignoffAnswer(R, j, w.yes, w.note || '', w.by, w.said); else mgDoneAnswer(R, j, w.yes, w.by, w.said, q2);
  } else if (w.kind === 'move') {
    if (j.stage !== w.to) mgDoMove(R, p, j, w.to);
    R.sayNow(p, '🧭 Done — ' + (mgKc(R, j) || mgReg(j)) + ' is now at ' + (MG_STAGE_NAME[w.to] || w.to) + '.', j);
  } else {
    mgDoNote(R, p, w.agent || 'Joseph', j, w.text, w.said);
    R.sayNow(p, '🧭 Got it — on ' + (mgKc(R, j) || mgReg(j)) + ' (' + mgJobDesc(j) + ').', j);
  }
  return true;
}
// Still no answer after 2 h → one reminder; after 24 h it's dropped
function mgWhichRemind(R) {
  Object.keys(R.which).forEach(function (wa) {
    var w = R.which[wa], p = R.staff.filter(function (x) { return x.wa === wa; })[0];
    if (!w || !p || R.now - w.t > 24 * 3600e3) { delete R.which[wa]; return; }
    if (!w.reminded && R.now - w.t >= 2 * 3600e3) {
      w.reminded = R.now;
      var list = w.ids.map(function (id) { return R.jobsById[id]; }).filter(Boolean);
      if (list.length) R.sayNow(p, '🧭 Still need to know which ' + w.reg + ' job for "' + apOneLine(w.said || w.text || '', 60) + '":\n' + mgWhichList(R, list) + '\n\nReply 1, 2 or the job number.', null);
    }
  });
}
// 3 Dec 2026 (live, KC-1893): one WhatsApp became two invoice notes (two receipts). The same words on the same job within
// 15 minutes are saved once.
function mgNoteNew(x, text) {
  var k = function (t) { return String(t || '').replace(/\s*\[job [^\]]*\]/gi, '').toLowerCase().replace(/[^a-z0-9£.]+/g, ' ').trim(); }, kt = k(text), now = Date.now();
  return !kt || !(x.accountsNotes || []).some(function (n) { return n && n.t && now - n.t < 15 * 60e3 && (k(n.said) === kt || k(n.text) === kt); });
}
function mgDoNote(R, p, agent, j, noteText, said) {
  var icon = agent === 'Aisha' ? '💷 ' : '🧭 ';
  var line = icon + p.name + ' → ' + agent + ': ' + apOneLine(noteText, 300);
  var money = agent === 'Aisha' || /invoice|amend|credit|refund|discount|£|paid|payment|deposit|total|labour rate|remove|add part/i.test(noteText + ' ' + (said || ''));
  if (R.live) apSafe(function () { apCasJob(j.id, function (x) {
    x.log = (x.log || []).concat([{ t: apTs(), s: line }]);
    if (money && mgNoteNew(x, said || noteText) && mgNoteNew(x, noteText)) x.accountsNotes = (x.accountsNotes || []).concat([{ at: apTs(), t: Date.now(), by: p.name, text: String(noteText).slice(0, 500), said: String(said || '').slice(0, 500), done: false }]);
    return x; }); });
  if (money) (R.invTouched = R.invTouched || []).push(j.id);
  mgAct(R, 'note', j, p.name, mgT(R) + agent + ' noted: "' + apOneLine(noteText, 80) + '"', null, null, agent);
}
function mgDoMove(R, p, j, to) {
  var fn = mgMoveTo(R, j, to, p.name + ' asked on WhatsApp');
  if (R.live) apSafe(function () {
    var saved = apCasJob(j.id, function (x) { fn(x); x.log = (x.log || []).concat([{ t: apTs(), s: '🧭 Joseph moved this to ' + MG_STAGE_NAME[to] + ' — ' + p.name + ' asked on WhatsApp' }]); return x; });
    if (saved && fn.after) fn.after(saved);
  });
}
function mgBrainDo(R, p, agent, text, b) {
  var icon = agent === 'Aisha' ? '💷 ' : '🧭 ', byName = {};
  (R.staff || []).forEach(function (s) { byName[String(s.name).toLowerCase()] = s; });
  (b.notes || []).slice(0, 3).forEach(function (n) {
    if (!n || !n.text) return;
    var j = mgPickJob(R, n);   // its "job" (KC-…) first, then the reg (#357)
    if (!j) {
      var pk = mgPickReg(R, String(n.reg || '').replace(/\s+/g, '').toUpperCase(), n.text + ' ' + text);
      if (!pk.job && !pk.many) { var nn = mgNameJobs(R, text); pk = nn.length === 1 ? { job: nn[0] } : nn.length ? { many: nn } : pk; }
      if (pk.many) { mgAskWhich(R, p, { kind: 'note', agent: agent, text: n.text, said: text }, pk.many); return; }
      j = pk.job;
    }
    if (j) mgDoNote(R, p, agent, j, n.text, text);
  });
  // 1 Dec 2026 (Logan): Joseph moves jobs on the CRM when Logan or Sudha tells him to
  var canMove = p === R.logan || mgHas(p, 'director') || mgHas(p, 'workshop');
  (b.moves || []).slice(0, 5).forEach(function (mv) {
    var to = String(mv && mv.to || '').toLowerCase().trim();
    if (!canMove || !MG_STAGE_NAME[to]) return;
    var j = mgPickJob(R, mv);
    if (!j) {
      var pk = mgPickReg(R, String(mv && mv.reg || '').replace(/\s+/g, '').toUpperCase(), text);
      if (!pk.job && !pk.many) { var mn = mgNameJobs(R, text); pk = mn.length === 1 ? { job: mn[0] } : mn.length ? { many: mn } : pk; }
      if (pk.many) { mgAskWhich(R, p, { kind: 'move', to: to, said: text }, pk.many); return; }
      j = pk.job;
    }
    if (j && to !== j.stage) mgDoMove(R, p, j, to);
  });
  if (R.relay[p.wa]) delete R.relay[p.wa];
  (b.messages || []).slice(0, 3).forEach(function (m) {
    var to = m && byName[String(m.to || '').toLowerCase()];
    if (!to || !to.wa || to.wa === p.wa || !m.text) return;
    var reg = String(m.reg || '').replace(/\s+/g, '').toUpperCase(), j = reg || m.job ? mgPickJob(R, m) : null;
    if (R.sayNow(to, icon + m.text, j, agent)) {
      if (m.forLogan !== false && to !== R.logan) R.relay[to.wa] = { for: p.name, wa: p.wa, reg: reg, q: apOneLine(m.text, 200), t: R.now };
      mgAct(R, 'ask', j, to.name, mgT(R) + agent + ' messaged ' + to.name + ' for ' + p.name + ': "' + apOneLine(m.text, 80) + '"', null, m.text, agent);
    }
  });
  apSafe(function () { mgTaskDo(R, p, text, b, byName); });
  if (mgCanTeach(R, p)) (b.lessons || []).slice(0, 3).forEach(function (x) { if (x && x.rule) mgSaveRule(R, p, x.agent, x.rule); });
  var rep = String(b.reply).trim();
  if (rep.length > 1500) rep = rep.slice(0, 1480).replace(/\s+\S*$/, '') + ' …';   // WhatsApp-sized
  return icon + rep;
}
// ── TASKS (Logan 3 Dec 2026: "a personal workshop manager that I / Sudha / anyone can tell what to get done") ─────────
// Anyone tells Joseph something that needs doing; the AI makes a task for the right person (by name, or by role). Joseph
// sends it to them, chases at the due time and then every 3 h in working hours (08–20, not Sunday), tells the person who
// asked when it's done, and flags it to them if it's still open after 3 chases. "Remind me…" = a reminder to yourself.
// State: __manager__.tasks = { n, list: [{ id, by, byWa, to, toWa, text, jobId, due, next, chases, at, status, doneAt, said }] }
var MG_TASK_GAP = 3 * 3600e3, MG_TASK_MAX_CHASE = 6;
function mgTasks(R, cfg) { if (!R.tasks) { R.tasks = mgCopy((cfg || {}).tasks, { n: 0, list: [] }); R.tasks.list = R.tasks.list || []; } return R.tasks; }
function mgTaskHours(R) { var d = new Date(R.now), h = parseInt(apLondon(d, 'H'), 10), wd = parseInt(apLondon(d, 'u'), 10); return wd !== 7 && h >= 8 && h < 20; }
function mgTaskDue(R, s) {
  var m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/); if (!m) return 0;
  var guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  var off = parseInt(apLondon(new Date(guess), 'H'), 10) - (+m[4]); if (off > 12) off -= 24; if (off < -12) off += 24;   // London summer time
  return guess - off * 3600e3;
}
function mgTaskLines(R, cfg) {
  var T = mgTasks(R, cfg);
  return T.list.filter(function (t) { return t.status === 'open'; }).slice(-25).map(function (t) {
    var j = t.jobId ? R.jobsById[t.jobId] : null;
    return t.id + ' · for ' + t.by + ' → ' + t.to + ' · ' + apOneLine(t.text, 140) + (j ? ' · ' + mgVehLine(j) : '') +
      (t.due ? ' · due ' + apLondon(new Date(t.due), 'EEE dd MMM HH:mm') : '') + (t.chases ? ' · chased ' + t.chases + 'x' : '');
  }).join('\n');
}
function mgTaskDo(R, p, said, b, byName) {
  var T = mgTasks(R, R.cfg), made = [];
  (b.tasks || []).slice(0, 5).forEach(function (k) {
    if (!k || !k.text) return;
    var to = byName[String(k.to || '').toLowerCase()] || (/^(me|myself)$/i.test(k.to || '') ? p : null);
    if (!to) return;
    if (T.list.some(function (t) { return t.status === 'open' && t.to === to.name && mgNoteNorm(t.text) === mgNoteNorm(k.text); })) return;   // said twice
    var j = (k.job || k.reg) ? mgPickJob(R, k) : null, due = mgTaskDue(R, k.due), self = to.wa === p.wa;
    var t = { id: 'T' + (++T.n), by: p.name, byWa: p.wa, to: to.name, toWa: to.wa, text: String(k.text).slice(0, 400), jobId: j ? j.id : '',
      due: due || 0, at: R.now, chases: 0, status: 'open', said: String(said || '').slice(0, 300) };
    if (self) t.next = due || R.now + 3600e3;
    else {
      var sent = R.sayNow(to, '📋 ' + t.id + ' from ' + p.name + ': ' + t.text + (j ? '\n' + mgVehLine(j) : '') + (due ? '\nBy ' + apLondon(new Date(due), 'EEE dd MMM HH:mm') : '') +
        '\nReply "' + t.id + ' done" when it\'s done — or tell me what\'s holding it up.', j, 'Joseph');
      if (!sent) { T.n--; return; }
      t.next = due ? Math.max(due, R.now + 3600e3) : R.now + MG_TASK_GAP;
    }
    T.list.push(t); made.push(t);
    if (j && R.live) apSafe(function () { apCasJob(j.id, function (x) { x.log = (x.log || []).concat([{ t: apTs(), s: '📋 ' + t.id + ' ' + p.name + ' → ' + to.name + ': ' + apOneLine(t.text, 200) }]); return x; }); });
    mgAct(R, 'task', j, to.name, mgT(R) + t.id + ' for ' + p.name + ' → ' + to.name + ': "' + apOneLine(t.text, 80) + '"', null, t.text, 'Joseph');
  });
  // done: what the AI found, plus "T12 done" said plainly
  var ids = (b.done || []).map(function (d) { return { id: String(d && (d.id || d) || '').toUpperCase(), said: d && d.said }; });
  String(said || '').replace(/\bT\s?(\d{1,4})\b(?=[^.?!]{0,40}\b(?:done|sorted|complete[d]?|finished|ordered|called|booked|fixed)\b)/gi, function (_, n) { ids.push({ id: 'T' + n, said: said }); return _; });
  ids.forEach(function (d) {
    var t = T.list.filter(function (x) { return x.id === d.id && x.status === 'open'; })[0];
    if (!t || (t.toWa !== p.wa && t.byWa !== p.wa && p !== R.logan && !mgHas(p, 'workshop'))) return;
    t.status = 'done'; t.doneAt = R.now; t.doneBy = p.name; t.doneSaid = String(d.said || said || '').slice(0, 300);
    var by = (R.staff || []).filter(function (q) { return q.wa === t.byWa; })[0], j = t.jobId ? R.jobsById[t.jobId] : null;
    if (by && by.wa !== p.wa) R.sayNow(by, '✅ ' + t.id + ' done — ' + p.name + ': "' + apOneLine(t.doneSaid, 200) + '"\n(' + apOneLine(t.text, 140) + ')' + (j ? '\n' + mgVehLine(j) : ''), j, 'Joseph');
    if (j && R.live) apSafe(function () { apCasJob(j.id, function (x) { x.log = (x.log || []).concat([{ t: apTs(), s: '✅ ' + t.id + ' done by ' + p.name + ': ' + apOneLine(t.doneSaid, 200) }]); return x; }); });
    mgAct(R, 'task', j, p.name, mgT(R) + t.id + ' done by ' + p.name, null, t.doneSaid, 'Joseph');
  });
  return made;
}
function mgNoteNorm(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
function mgTaskStep(R, cfg, live) {
  var T = mgTasks(R, cfg);
  T.list = T.list.filter(function (t) { return t.status === 'open' || (t.doneAt || t.at) > R.now - 14 * 864e5; });   // keep 2 weeks of history
  if (!mgTaskHours(R)) return;
  apSafe(function () { mgTaskDigest(R, T); });
  T.list.forEach(function (t) {
    if (t.status !== 'open' || R.now < (t.next || 0)) return;
    var to = (R.staff || []).filter(function (q) { return q.wa === t.toWa; })[0], by = (R.staff || []).filter(function (q) { return q.wa === t.byWa; })[0];
    var j = t.jobId ? R.jobsById[t.jobId] : null;
    if (!to) { t.status = 'dropped'; return; }
    if (t.toWa === t.byWa) {   // a reminder to yourself — once, then it's done
      if (R.sayNow(to, '⏰ Reminder (' + t.id + '): ' + t.text + (j ? '\n' + mgVehLine(j) : ''), j, 'Joseph')) { t.status = 'done'; t.doneAt = R.now; t.doneSaid = 'reminded'; }
      return;
    }
    t.chases = (t.chases || 0) + 1;
    R.sayNow(to, '⏰ ' + t.id + ' still open (from ' + t.by + '): ' + t.text + (j ? '\n' + mgVehLine(j) : '') + '\nDone yet? Reply "' + t.id + ' done", or tell me what\'s holding it up.', j, 'Joseph');
    t.next = R.now + MG_TASK_GAP;
    if (by && t.chases === 3) R.sayNow(by, '🟠 ' + t.id + ' isn\'t done yet — I\'ve chased ' + t.to + ' 3 times: ' + apOneLine(t.text, 160) + (j ? '\n' + mgVehLine(j) : ''), j, 'Joseph');
    if (t.chases >= MG_TASK_MAX_CHASE) { t.status = 'stale'; if (by) R.sayNow(by, '🔴 ' + t.id + ' — ' + t.to + ' hasn\'t answered after ' + t.chases + ' chases, I\'ve stopped chasing: ' + apOneLine(t.text, 160), j, 'Joseph'); }
  });
}
// 13 Dec 2026 (Logan: "tell Joseph what things to do and it automatically tells the right person… tracking and recording
// of what I've been telling people… remind me at the end of the day or midday what jobs I've told people, and I can follow
// it up"). At 12:30 and 18:30 (Mon–Sat) everyone who gave Joseph tasks gets their list: what's done today (and who said
// what), what's still open (who has it, how long, how many chases). Once per slot per person; nothing to say → nothing sent.
function mgTaskDigest(R, T) {
  var d = new Date(R.now), mins = parseInt(apLondon(d, 'H'), 10) * 60 + parseInt(apLondon(d, 'm'), 10), day = apLondon(d, 'yyyy-MM-dd');
  var slot = mins >= 18 * 60 + 30 ? 'eve' : mins >= 12 * 60 + 30 ? 'mid' : ''; if (!slot) return;
  T.digest = T.digest || {}; var key = day + ':' + slot; if (T.digest.key === key) return;
  T.digest = { key: key };
  var start = R.now - mins * 60e3;   // midnight London
  var byAsker = {};
  T.list.forEach(function (t) {
    if (!t || t.toWa === t.byWa) return;                                      // reminders to yourself aren't "told people"
    var open = t.status === 'open' || t.status === 'stale', doneToday = t.status === 'done' && (t.doneAt || 0) >= start;
    if (!open && !doneToday) return;
    (byAsker[t.byWa] = byAsker[t.byWa] || { open: [], done: [] })[open ? 'open' : 'done'].push(t);
  });
  Object.keys(byAsker).forEach(function (wa) {
    var p = (R.staff || []).filter(function (q) { return q.wa === wa; })[0]; if (!p) return;
    var g = byAsker[wa], line = function (t) { var j = t.jobId ? R.jobsById[t.jobId] : null; return t.id + ' ' + t.to + ': ' + apOneLine(t.text, 90) + (j ? ' (' + mgReg(j) + ')' : ''); };
    var txt = '📋 ' + (slot === 'mid' ? 'Midday' : 'End of day') + ' — what you\'ve told people (' + g.open.length + ' open, ' + g.done.length + ' done today)' +
      (g.open.length ? '\n\n⏳ Still open:\n' + g.open.slice(0, 20).map(function (t) { return '• ' + line(t) + ' · ' + mgAge(R.now - t.at) + (t.chases ? ' · chased ' + t.chases + 'x' : '') + (t.status === 'stale' ? ' · ' + t.to + ' not answering' : ''); }).join('\n') : '') +
      (g.done.length ? '\n\n✅ Done today:\n' + g.done.slice(0, 20).map(function (t) { return '• ' + line(t) + (t.doneSaid && t.doneSaid !== 'reminded' ? ' — "' + apOneLine(t.doneSaid, 60) + '"' : ''); }).join('\n') : '') +
      (g.open.length ? '\n\nReply "T12 done" to close one, or tell me who to chase.' : '');
    R.sayNow(p, txt, null, 'Joseph');
  });
}
// ── 14 Dec 2026 (Logan: "an agent for emails to allocate communication… I need all emails to show on this dashboard and who
// they're assigned to"). Every 5 minutes Joseph reads the KITH inbox (kithcarsinfo@gmail.com): each new email is sorted
// (customer / money / parts & suppliers / insurance & claims / recruitment / reviews / other), given to the right person,
// and that person is told (not for customer emails — those are Sarah's and the advisers' already — or junk). Saved in
// __emails__ (last 400) for agents.html → 📧 Emails. An email counts as answered once the last message in it is ours.
var MG_EMAIL_CATS = {
  customer: { label: 'Customer', role: 'adviser', ping: false },
  money:    { label: 'Money & accounts', role: 'accounts', ping: false },   // supplier invoices already reach Accounts (aiInv…)
  parts:    { label: 'Parts & suppliers', role: 'parts', ping: true },
  claims:   { label: 'Insurance & claims', role: 'director', ping: true },
  hiring:   { label: 'Recruitment', role: 'director', ping: true },
  reviews:  { label: 'Reviews', role: 'director', ping: true },
  other:    { label: 'Other / no action', role: '', ping: false }
};
// ── 14 Dec 2026 (Logan: "will this form come to me… get this sorted"). Every new accident claim form (acc-… job: the
// at-fault form or the website non-fault form) → Logan gets a text straight away with the key details and the board link.
// At-fault ones are emailed too (the website already emails the non-fault ones). Said once: claimAlertAt on the claim.
// Only claims from the last day — older ones (before this went live) are left alone.
var MG_CLAIM_ALERT_HOURS = 24;
var MG_AMC_URL = 'https://llogkith-spec.github.io/kith-crm/amc.html';
function mgClaimAlertStep(R, rows, live) {
  if (!R.logan) return;
  (rows || []).forEach(function (r) {
    var j = (r && r.data) || {}, id = String(j.id || (r && r.id) || '');
    if (!/^acc-/.test(id) || j.claimAlertAt || j.deleted || j.mergedInto) return;
    var c = j.accidentClaim || {}, a = c.answers || {};
    var at = Date.parse(c.submittedAt || j.createdAt || j.enquiredAt || '') || 0;
    if (!at || R.now - at > MG_CLAIM_ALERT_HOURS * 3600e3) return;
    var af = c.type === 'at-fault' || /^acc-af-/.test(id);
    var who = [j.name || a.ownName, j.reg || a.reg, j.phone || a.ownTel].filter(Boolean).join(' · ');
    var what = apOneLine(a.desc || a.dmgDesc || j.work || '', 140);
    var text = '🚨 NEW ACCIDENT CLAIM — ' + (af ? 'AT FAULT (their own insurer' + (a.insurer ? ': ' + a.insurer : '') + ')' : 'NON-FAULT') +
      '\n' + (who || 'no name given') + (what ? '\n' + what : '') +
      (c.photosMissing && c.photosMissing.length ? '\n📷 No photos of: ' + c.photosMissing.join(', ') + ' — ask them' : '') + '\nOpen it: ' + MG_AMC_URL;
    j.id = id;
    if (!R.sayNow(R.logan, text, j, 'Joseph') || !live) return;
    if (af) apSafe(function () { mgClaimEmail(R, j, c, a, text); });
    apCasJob(id, function (x) {
      x.claimAlertAt = new Date(R.now).toISOString();
      x.log = (x.log || []).concat([{ t: apTs(), s: '🚨 Logan told about the new claim' + (af ? ' (text + email)' : ' (text)') }]);
      return x;
    });
  });
}
function mgClaimEmail(R, j, c, a, text) {
  if (typeof MailApp === 'undefined') return;
  var to = (R.logan && R.logan.email) || apProp('CLAIM_EMAIL') ||
    apSafe(function () { return Session.getEffectiveUser().getEmail(); }, '');
  if (!to) return;
  var photos = c.photos || {}, lines = Object.keys(a).map(function (k) { return k + ': ' + String(a[k]).slice(0, 500); });
  var pics = Object.keys(photos).map(function (k) { return k + ': ' + photos[k]; }).concat((c.damage || []).map(function (u, i) { return 'damage ' + (i + 1) + ': ' + u; }));
  MailApp.sendEmail(to, 'NEW ACCIDENT CLAIM (AT FAULT) — ' + [j.reg || a.reg, j.name || a.ownName].filter(Boolean).join(' · '),
    text + '\n\n— Their answers —\n' + lines.join('\n') + (pics.length ? '\n\n— Photos —\n' + pics.join('\n') : '') + '\n\nClaim ref: ' + String(j.id).toUpperCase());
}

// 14 Dec (Logan: "must show all emails, attached etc"): the attachments of every message in the thread — name, type,
// size and which message — so the Emails tab lists them. The files themselves stay in Gmail (not copied anywhere).
function mgEmailAtts(msgs) {
  var out = [];
  msgs.forEach(function (m, i) {
    (apSafe(function () { return m.getAttachments({ includeInlineImages: false }) || []; }, []) || []).forEach(function (b) {
      out.push({ m: i, name: String(b.getName() || 'file').slice(0, 120), type: String(b.getContentType() || ''), size: b.getSize ? b.getSize() : 0 });
    });
  });
  return out.slice(0, 30);
}
function mgEmailRule(from, subject, body) {
  var t = (from + ' ' + subject + ' ' + String(body || '').slice(0, 600)).toLowerCase();
  if (/no-?reply|newsletter|unsubscribe|mailer-daemon|notifications?@/.test(String(from).toLowerCase()) && !/invoice|statement|claim|review/.test(t)) return 'other';
  if (/\b(cv|curriculum vitae|vacancy|job application|applying for|indeed|reed\.co|totaljobs)\b/.test(t)) return 'hiring';
  if (/\b(claim|insurer|insurance|liability|qdos|kindertons|accident|engineer'?s report|total loss|write.?off)\b/.test(t)) return 'claims';
  if (/\b(invoice|statement|remittance|receipt|payment|paid|direct debit|hmrc|vat return|bank|overdue|credit note)\b/.test(t)) return 'money';
  if (/\b(gsf|euro ?car ?parts|part ?panel|panel direct|sva|pearly|tyres? order|parts order|delivery|despatch|dispatch|back ?order)\b/.test(t)) return 'parts';
  if (/\b(review|rated you)\b/.test(t) && /google|trustpilot/.test(t)) return 'reviews';
  if (/\b(quote|booking|book in|service|mot|repair|my car|my van|bodywork|dent|scratch|bumper|brakes?|clutch|estimate|price|how much)\b/.test(t)) return 'customer';
  return '';
}
function mgEmailWho(R, cat) {
  var c = MG_EMAIL_CATS[cat] || MG_EMAIL_CATS.other, staff = R.staff || [];
  if (cat === 'customer') return 'Sarah + advisers';
  if (!c.role) return '';
  if (c.role === 'director') return R.logan ? R.logan.name : 'Logan';
  var p = staff.filter(function (s) { return mgHas(s, c.role) && (!R.logan || s.wa !== R.logan.wa); })[0];
  return p ? p.name : (R.logan ? R.logan.name : 'Logan');
}
// ── 14 Dec 2026 (Logan: "there must be an agent to decipher where and which job pipeline it will go in — also all the
// leads must go through the unified inbox"). Joseph reads each new lead in the KITH Inbox (__leads__, last 14 days, not yet
// sorted) and decides its service pipeline with the AI: mech / body / tyres / sub (MOT, tuning, alignment, DPF, AdBlue) /
// amc (accident claim) / recovery / rentals / dealer (buying a car) / other (not a work enquiry). Saved on the lead as
// service + serviceWhy; the Chats page groups by it and the job made from the chat goes in that pipeline.
// The routing SOP Joseph sorts with (Logan 15 Dec: "super concise, super precise — all SOPs must be in here"). Built from
// adviser.ts (what we do / don't do), the service-line split and Logan's profile rules. Logan's house rules are added on top.
var MG_ROUTE_SOP = [
  'You route new enquiries for KITH Cars (Hackbridge, SM6) to ONE service pipeline. Be exact. Never guess past the words.',
  'PIPELINES:',
  'mech = servicing (oil, interim, full, major), brakes, clutch, cambelt/timing belt, turbo, engine swap, suspension (shocks, springs, arms, bushes, drop links, ball joints), wheel bearings, alternator, battery, engine noise/running faults.',
  'exhaust = standard exhaust parts: flexi, back box, silencer, cat, downpipe, blowing/loud exhaust, tail pipe (own pipeline).',
  'body = dents, scratches, scuffs, bumpers, panels, paint/respray, cracked bumper or light, kerbed/scuffed alloy refurb, private (non-claim) accident repair.',
  'tyres = tyres, punctures, balancing (tyres from Croydon Pearly Tyres).',
  'sub = MOT, remap/tuning, wheel alignment/tracking, DPF, AdBlue (all subcontracted).',
  'amc = accident claim: not my fault, third party, insurer, claim, hire car after an accident, at-fault claim on own insurance.',
  'recovery = breakdown, tow, stuck at the roadside, won\'t start where they are (subcontracted).',
  'rentals = wants to hire a van or car from us.',
  'dealer = wants to buy one of our cars, viewing, part-exchange, selling us their car.',
  'other = not a customer job: supplier, invoice/payment, job seeker, spam, staff, wrong number, chat.',
  'RULES:',
  '1. Accident + claim/insurer/third party → amc, even if they ask about paint. Accident and paying privately → body.',
  '2. "Won\'t start" at our garage or they can bring it → mech; stranded/needs collecting → recovery.',
  '3. MOT with repairs → sub (the MOT is booked first). Service + MOT → mech.',
  '4. Several jobs → the first or main one they want.',
  '5. Only greeting/price with no job → sure "low", best guess from any detail, else mech.',
  '6. Work we DON\'T do → still route it, and put the item in notDone: diagnostics/warning lights, electrical faults, gearbox rebuilds, JLR timing chains, air con re-gas, valeting/ceramic, wraps/tints/PPF, paintless dent removal or SMART repair, bent/buckled/cracked alloys, custom exhaust (straight pipe, deletes, welding), customer-supplied parts, high-voltage hybrid/EV work.',
  'OUTPUT: JSON only, one per enquiry: [{"i":0,"service":"body","why":"rear bumper scuff","sure":"high","notDone":""}]',
  'why = max 5 words, the customer\'s job in plain words. sure = "high" or "low".'
].join('\n');
// 16 Dec 2026 (Logan): who calls a new lead first. Elvis: mechanical, bodywork, exhaust, MOT, tyres (and tuning etc).
// Logan: car sales, accident management, rentals (and recovery, which he subcontracts).
var MG_SVC_OWNER = { mech: 'elvis', body: 'elvis', exhaust: 'elvis', tyres: 'elvis', sub: 'elvis', dealer: 'logan', amc: 'logan', rentals: 'logan', recovery: 'logan' };
var MG_SERVICES = { mech: 'Mechanical & servicing', body: 'Bodywork', tyres: 'Tyres', sub: 'MOT, tuning, alignment, DPF, AdBlue',
  exhaust: 'Exhaust', amc: 'Accident management', recovery: 'Recovery', rentals: 'Rentals', dealer: 'Car sales', other: 'Not a work enquiry' };
function mgServiceStep(R, live) {
  if (!live) return;
  var P = PropertiesService.getScriptProperties();
  if (R.now - (parseInt(P.getProperty('MG_SVC_AT') || '0', 10) || 0) < 3 * 60e3) return;
  P.setProperty('MG_SVC_AT', String(R.now));
  var leads = (apSafe(function () { return apGetRow('__leads__').data; }, null) || {}).leads || [];
  var staffNums = {}; (R.staff || []).forEach(function (s) { if (s.wa) staffNums[String(s.wa).replace(/\D/g, '')] = 1; });
  var todo = leads.filter(function (l) {
    if (!l || l.deleted || l.service || l.state === 'junk' || l.staff || l.jobId) return false;
    if (staffNums[String(l.phone || '').replace(/\D/g, '')]) return false;      // the team texting Joseph isn't a lead
    var last = (l.messages || []).slice(-1)[0] || {}; var t = last.t || l.t || 0;
    return t > R.now - 14 * 864e5 && (l.messages || []).some(function (m) { return m && m.dir === 'in' && m.text; });
  }).slice(0, 10);
  if (!todo.length) return;
  var out = apSafe(function () {
    var rules = apSafe(function () { return apHouseRules('joseph'); }, '') || '';
    return mgLLM(MG_ROUTE_SOP + (rules ? '\nLOGAN\'S HOUSE RULES (follow):\n' + rules + '\n' : ''),
      todo.map(function (l, i) {
        var ins = (l.messages || []).filter(function (m) { return m && m.dir === 'in' && m.text; }).slice(0, 4).map(function (m) { return String(m.text).slice(0, 300); });
        return i + '. ' + (l.what ? 'Form: ' + String(l.what).slice(0, 200) + '\n' : '') + 'Customer said: ' + ins.join(' / ');
      }).join('\n\n'));
  }, null);
  if (!out) return;
  var s = String(out), arr = apSafe(function () { return JSON.parse(s.slice(s.indexOf('['), s.lastIndexOf(']') + 1)); }, []) || [];
  var set = {};
  arr.forEach(function (a) { var l = todo[a && a.i]; if (l && MG_SERVICES[a.service]) set[l.id] = { service: a.service, why: String(a.why || '').split(/\s+/).slice(0, 6).join(' ').slice(0, 50),
    sure: a.sure === 'low' ? 'low' : 'high', notDone: a.notDone ? String(a.notDone).slice(0, 60) : '' }; });
  if (!Object.keys(set).length) return;
  apCasRow('__leads__', function (d) {
    d = d || {}; (d.leads || []).forEach(function (l) { var x = l && set[l.id]; if (x && !l.service) { var o = mgSvcOwner(R, x.service); x.who = o; x.lead = l; l.owner = o ? (o === R.logan ? 'Logan' : o.name) : undefined; l.service = x.service; l.serviceWhy = x.why; l.serviceSure = x.sure; l.notDone = x.notDone || undefined; l.serviceAt = R.now; } });
    return d;
  });
  Object.keys(set).forEach(function (id) { var x = set[id], l = x.lead; if (!x.who || !l) return;
    R.sayNow(x.who, '🧭 New lead for you — ' + MG_SERVICES[x.service] + '\n' + (l.name || 'New customer') + (l.phone ? ' · ' + l.phone : '') + (l.email ? ' · ' + l.email : '') +
      '\nWants: ' + x.why + (x.notDone ? '\n⛔ We don\'t do: ' + x.notDone : '') + (x.sure === 'low' ? '\n❓ Not sure of the service — check when you call.' : '') +
      '\nCall them now, then take their details in the KITH Inbox.', null, 'Joseph'); });
  Object.keys(set).forEach(function (id) { mgAct(R, 'service', null, '-', 'Lead ' + id + ' → ' + MG_SERVICES[set[id].service] + ' (' + set[id].why + ')', null, null, 'Joseph'); });
}
// 16 Dec (Logan: "we have more emails … get these all sorted"): the accounts inbox and Logan's personal Gmail forward
// everything into kithcarsinfo. Each email is tagged with the inbox it was sent to, and a reply from ANY of the three
// counts as ours (answered).
var MG_KITH_EMAILS = /kithcarsinfo@gmail\.com|kithcarsacc@gmail\.com|llogkith@gmail\.com/i;
function mgEmailOurs(from, me) { var f = String(from || '').toLowerCase(); return (me && f.indexOf(me) >= 0) || MG_KITH_EMAILS.test(f); }
function mgEmailBox(m) {
  var h = [apSafe(function () { return m.getHeader('X-Forwarded-For'); }, ''), apSafe(function () { return m.getHeader('Delivered-To'); }, ''),
    apSafe(function () { return m.getTo(); }, ''), apSafe(function () { return m.getCc(); }, '')].join(' ').toLowerCase();
  return /kithcarsacc@/.test(h) ? 'accounts' : /llogkith@/.test(h) ? 'logan' : 'info';
}
function mgSvcOwner(R, svc) { var k = MG_SVC_OWNER[svc]; if (!k) return null; return k === 'logan' ? (R.logan || null) : mgByName(R, k, 'adviser'); }
function mgEmailStep(R, live) {
  if (typeof GmailApp === 'undefined' || !GmailApp || !GmailApp.search || !live) return;
  var row = apSafe(function () { return apGetRow('__emails__').data; }, null) || {};
  if (row.scanAt && R.now - row.scanAt < 5 * 60e3) return;
  var me = String(apSafe(function () { return Session.getEffectiveUser().getEmail(); }, '') || 'kithcarsinfo@gmail.com').toLowerCase();
  // 14 Dec (Logan: "this must show all emails, attached etc"): every inbox email (Promotions / Social too), last 7 days
  var threads = apSafe(function () { return GmailApp.search('in:inbox newer_than:7d', 0, 60); }, []) || [];
  var saves = [];
  var known = {}; (row.list || []).forEach(function (e) { known[e.id] = e; });
  // 16 Dec (live: Joseph's runs hit Google's 6-minute limit once Logan's Gmail forwarded everything — the page then thought
  // the autopilot was down and started replying itself): a conversation is only OPENED when it's new or has a new
  // message (its message count changed); threads we started are remembered (row.ours); at most 45 s and 25 new a run.
  var t0 = Date.now(), MG_EMAIL_BUDGET = 45e3, ourT = row.ours || {}, ourKeep = {};
  var fresh = [], seen = {};
  threads.forEach(function (th) {
    if (Date.now() - t0 > MG_EMAIL_BUDGET || fresh.length >= 25) return;
    var id = th.getId(), k = known[id], cnt = apSafe(function () { return th.getMessageCount(); }, 0) || 0;
    if (cnt && k && k.n === cnt) return;                                   // nothing new in it
    if (cnt && !k && ourT[id] === cnt) { ourKeep[id] = cnt; return; }       // ours, still no reply
    var msgs = th.getMessages(); if (!msgs || !msgs.length) return;
    var last = msgs[msgs.length - 1], ours = mgEmailOurs(last.getFrom(), me);
    seen[id] = { answered: ours, lastAt: last.getDate().getTime(), n: msgs.length };
    if (k) { if (k.savedN !== msgs.length) saves.push({ id: id, msgs: msgs, prev: k }); return; }
    var inMsg = msgs.filter(function (m) { return !mgEmailOurs(m.getFrom(), me); })[0];
    if (!inMsg) { ourKeep[id] = msgs.length; return; }                      // we started it and nobody's answered
    saves.push({ id: id, msgs: msgs, prev: null });
    var body = String(inMsg.getPlainBody() || '');
    fresh.push({ id: id, from: String(inMsg.getFrom() || '').slice(0, 120), subject: String(inMsg.getSubject() || '(no subject)').slice(0, 160),
      snippet: apOneLine(body.replace(/^>.*$/gm, ''), 240), at: inMsg.getDate().getTime(), body: body.slice(0, 800), box: mgEmailBox(inMsg) });
  });
  // sort: the rules first, then the AI for anything the rules can't place (one call for up to 15)
  var unsure = [];
  fresh.forEach(function (e) { e.cat = mgEmailRule(e.from, e.subject, e.body); if (!e.cat) unsure.push(e); });
  if (unsure.length) apSafe(function () {
    var out = mgLLM('You sort emails for KITH Cars, a garage and bodyshop in Hackbridge, London. For each email give one category: customer (a customer or business asking about work on a vehicle), money (invoices, payments, bank, tax), parts (suppliers, orders, deliveries), claims (insurers, accident claims, engineers), hiring (job applications), reviews, other (marketing, spam, nothing to do). Reply ONLY with JSON: [{"i":0,"cat":"...","why":"5-10 words"}]',
      unsure.slice(0, 15).map(function (e, i) { return i + '. From: ' + e.from + '\nSubject: ' + e.subject + '\n' + e.body.slice(0, 500); }).join('\n\n---\n\n'));
    var s = String(out || '[]'), arr = JSON.parse(s.slice(s.indexOf('['), s.lastIndexOf(']') + 1) || '[]');
    arr.forEach(function (a) { var e = unsure[a.i]; if (e && MG_EMAIL_CATS[a.cat]) { e.cat = a.cat; e.why = String(a.why || '').slice(0, 80); } });
  });
  fresh.forEach(function (e) {
    if (!MG_EMAIL_CATS[e.cat]) e.cat = 'other';
    e.to = mgEmailWho(R, e.cat); e.status = 'new'; e.sortedAt = R.now;
    // 14 Dec 2026 (Logan: "all the leads must go through the unified inbox"): a customer email becomes a lead in the KITH Inbox
    if (e.cat === 'customer') apSafe(function () {
      var m = String(e.from).match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/), addr = m ? m[2] : String(e.from).trim(), nm = m ? m[1].trim() : '';
      var r = UrlFetchApp.fetch(apFn('inbox-ingest'), { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: apHeaders(),
        payload: JSON.stringify({ channel: 'email', sender_email: addr, sender_name: nm, message_text: (e.subject ? e.subject + '\n' : '') + String(e.body || '').slice(0, 1500),
          received_at: new Date(e.at).toISOString(), source_detail: 'KITH inbox email' }) });
      e.inbox = r.getResponseCode() < 300 ? 'added' : 'failed ' + r.getResponseCode();
    });
    delete e.body;
    var c = MG_EMAIL_CATS[e.cat], p = (R.staff || []).filter(function (s) { return s.name === e.to; })[0];
    if (c.ping && p) {
      R.sayNow(p, '📧 Email for you (' + c.label + ')\nFrom: ' + e.from + '\n"' + e.subject + '"\n' + apOneLine(e.snippet, 200) +
        '\n\nIt\'s in the KITH inbox (kithcarsinfo@gmail.com). Please deal with it — or tell me who should have it.', null, 'Joseph');
      e.pinged = R.now;
    }
    mgAct(R, 'email', null, e.to || '-', 'Email from ' + apOneLine(e.from, 60) + ' "' + apOneLine(e.subject, 70) + '" → ' + c.label + (e.to ? ' → ' + e.to : ''), null, null, 'Joseph');
  });
  var saved = {};
  saves.forEach(function (sv) { if (Date.now() - t0 > MG_EMAIL_BUDGET + 15e3) return; saved[sv.id] = { atts: apSafe(function () { return mgEmailAtts(sv.msgs); }, []) || [], n: sv.msgs.length }; });
  apCasRow('__emails__', function (d) {
    d = d || {}; var list = fresh.concat(d.list || []);
    list.forEach(function (e) { var s = seen[e.id]; if (s) { e.lastAt = s.lastAt; e.n = s.n; if (s.answered && e.status !== 'answered') { e.status = 'answered'; e.answeredAt = R.now; } }
      var sv = saved[e.id]; if (sv) { e.atts = sv.atts; e.savedN = sv.n; } });
    d.list = list.slice(0, 600); d.scanAt = R.now; d.ours = ourKeep; return d;
  });
}
// A question, or just a reg / a couple of words ("Joseph, the Golf") → answer. Anything longer is a note.
function mgIsAsk(R, t) {
  t = String(t || '').trim();
  if (MG_ASK_RE.test(t)) return true;
  return t.split(/\s+/).filter(Boolean).length <= 3;
}
// A note or instruction: put it on the job's history so everyone sees it in the CRM, and confirm.
function mgNote(R, p, agent, text) {
  var flat = String(text).replace(/[^a-z0-9]/gi, '').toUpperCase();
  var hits = R.jobs.filter(function (j) { var r = mgReg(j); return r && r !== 'JOB' && r.length >= 4 && flat.indexOf(r) >= 0; });
  if (!hits.length) return (agent === 'Aisha' ? '💷 ' : '🧭 ') + 'Got it, ' + p.name + ' — which job is that for? Send it again with the reg so I can put it on the job.';
  if (hits.length > 1) return (agent === 'Aisha' ? '💷 ' : '🧭 ') + 'That names ' + hits.length + ' jobs (' + hits.slice(0, 4).map(mgReg).join(', ') + '). Send one note per reg please.';
  var j = hits[0], line = (agent === 'Aisha' ? '💷 ' : '🧭 ') + p.name + ' → ' + agent + ': ' + apOneLine(text, 300);
  var money = agent === 'Aisha' || /invoice|amend|credit|refund|discount|£|paid|payment|deposit/i.test(text);
  if (R.live) apSafe(function () {
    apCasJob(j.id, function (x) {
      x.log = (x.log || []).concat([{ t: apTs(), s: line }]);
      if (money && mgNoteNew(x, text)) x.accountsNotes = (x.accountsNotes || []).concat([{ at: apTs(), t: Date.now(), by: p.name, text: String(text).slice(0, 500), done: false }]);
      return x;
    });
  });
  if (money) (R.invTouched = R.invTouched || []).push(j.id);
  mgAct(R, 'note', j, p.name, mgT(R) + p.name + ' told ' + agent + ': "' + apOneLine(text, 80) + '"', null, null, agent);
  return (agent === 'Aisha' ? '💷 ' : '🧭 ') + 'Noted on ' + mgVehLine(j) + (j.name ? ' (' + j.name + ')' : '') +  ' — it\'s on the job history in the CRM.' + '\nNow at: ' + (MG_STAGE_NAME[j.stage] || j.stage) + '.' +
    (money ? '\nThe invoice change is waiting on the job — open it and tap "Use this" under 🧭 Ask Joseph to change the invoice: ' + apProp('CRM_URL', 'https://llogkith-spec.github.io/kith-crm/') + 'index.html?job=' + encodeURIComponent(j.id) : '');
}
function mgAnswer(R, cfg, q) {
  var t = String(q || '').trim(), lim = (cfg.settings && cfg.settings.limits) || {};
  var menu = 'You can ask me:\n• a reg (e.g. AB12CDE) or "the Golf" — everything on that job\n• "status" — the whole workshop now\n• "waiting" — what needs your YES\n• "stuck" — jobs over their time and who has them\n• "today" — today\'s bookings and labour hours\n• "Aisha, what do we owe?" / "Aisha, who owes us?" — money';
  if (/^(hi|hello|hey|hiya|yo|morning|afternoon|evening|good (morning|afternoon|evening)|you there\??|test|joseph)\W*$/i.test(t)) {
    var w = mgWaiting(R), st = mgStuck(R, lim);
    return '🧭 Hi ' + (R.logan ? R.logan.name : '') + ' — I\'m on it.\n' + w.signoff.length + ' to sign off · ' + w.done.length + ' "is it done?" · ' + st.length + ' jobs over time.\n\n' + menu;
  }
  if (/^(help|\?|what can you do\??|menu|commands?|options)\W*$/i.test(t)) return '🧭 ' + menu;
  if (/^(status|report|summary|update|how are we|what'?s (going on|happening)\??)\W*$/i.test(t)) return mgReportText(R, cfg, R.jobs, lim, 'now');
  if (/^(waiting|sign ?offs?|to sign|approvals?|what needs me|my list)\W*$/i.test(t)) {
    var w2 = mgWaiting(R);
    if (!w2.signoff.length && !w2.done.length) return '🧭 Nothing waiting for you right now.';
    return '🧭 Waiting for you:' + (w2.signoff.length ? '\n\nSign off (reply YES <reg> or NO <reg> + what to change):\n' + w2.signoff.slice(0, 15).map(function (j) {
      return '• ' + mgVehLine(j) + ' · £' + ((parseFloat(j.quote) || parseFloat(j.finalEst) || 0).toFixed(2)) + ' · ' + mgAge(R.now - mgStageSince(j)); }).join('\n') : '') +
      (w2.done.length ? '\n\nIs it done? (reply YES <reg> / NO <reg>):\n' + w2.done.slice(0, 10).map(function (q2) { return '• ' + q2.reg + ' — ' + q2.who + ' said "' + apOneLine(q2.said, 50) + '"'; }).join('\n') : '');
  }
  if (/^(stuck|late|over ?time|behind|who'?s late|problems?)\W*$/i.test(t)) {
    var s2 = mgStuck(R, lim);
    if (!s2.length) return '🧭 Nothing is over its time right now.';
    return '🧭 Over time (' + s2.length + '):\n' + s2.slice(0, 15).map(function (j) {
      var rule = MG_STAGE_RULES[j.stage], o = rule ? mgOwners(j, rule, R.staff)[0] : null, c = ((j[R.key] || {}).chases || []).slice(-1)[0];
      return '• ' + mgReg(j) + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' · ' + mgAge(R.now - mgStageSince(j)) + (o ? ' · ' + o.name : '') + (c && c.reply ? ' — "' + apOneLine(c.reply, 50) + '"' : c ? ' — chased, no reply' : '');
    }).join('\n');
  }
  if (/^(today|bookings?|booked( today)?|diary|who'?s in( today)?)\W*$/i.test(t)) {
    var td = apLondon(new Date(R.now), 'yyyy-MM-dd'), bk = R.jobs.filter(function (j) { return j.bookedFor === td; }), dh = mgDayHours(R);
    return '🧭 Today (' + td + '): ' + bk.length + ' booked · ' + (Math.round((dh[td] || 0) * 10) / 10) + '/' + (parseFloat(R.S.capacityHours) || 24) + ' labour hours' +
      (bk.length ? '\n' + bk.slice(0, 20).map(function (j) { return '• ' + (j.bookedTime || '--:--') + ' ' + mgVehLine(j) + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage) + (j.mechanic ? ' · ' + j.mechanic : ''); }).join('\n') : '');
  }
  var flat = t.replace(/[^a-z0-9]/gi, '').toUpperCase();
  var hits = R.jobs.filter(function (j) { var r = mgReg(j); return r.length >= 4 && flat.indexOf(r) >= 0; });
  if (!hits.length) {
    var words = t.toLowerCase().split(/[^a-z0-9]+/).filter(function (w3) { return w3.length >= 3 && !/^(the|what|whats|with|happening|about|how|is|going|status|job|car|update|joseph|please|can|you|tell|me|on|for)$/.test(w3); });
    hits = R.jobs.filter(function (j) {
      var hay = [j.make, j.model, j.name, j.reg].join(' ').toLowerCase();
      return words.length && words.every(function (w3) { return hay.indexOf(w3) >= 0; });
    });
  }
  if (!hits.length) return '🧭 I\'m not sure what you mean by "' + apOneLine(t, 40) + '".\n\n' + menu;
  if (hits.length > 1) return '🧭 A few jobs match "' + apOneLine(t, 40) + '":\n' + hits.slice(0, 8).map(function (j) { return '• ' + mgVehLine(j) + ' · ' + (j.name || '') + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage); }).join('\n') + '\nSend me the reg.';
  return mgJobStatus(R, hits[0]);
}
function mgWaiting(R) {
  return { signoff: R.jobs.filter(function (j) { return j.stage === 'signoff'; }).sort(function (a, b) { return mgStageSince(a) - mgStageSince(b); }),
           done: R.pending.filter(function (q) { return q.type === 'done' && !q.answer; }) };
}
function mgStuck(R, lim) {
  return R.jobs.filter(function (j) {
    var rule = MG_STAGE_RULES[j.stage]; if (!rule || rule.signoff || (rule.check && !rule.check(j))) return false;
    var since = rule.booked ? mgBookedDue(j, R.now) : mgStageSince(j), dyn = rule.dyn ? rule.dyn(j) : 0;
    return since && R.now - since >= (dyn || parseFloat(lim[j.stage]) || rule.min) * 60e3;
  }).sort(function (a, b) { return mgStageSince(a) - mgStageSince(b); });
}
// Everything about one job: stage, owner, last answer, booking, POs, SOs, money
function mgJobStatus(R, j) {
  var L = ['🧭 ' + mgVehLine(j) + ' · job ' + (mgKc(R, j) ? mgKc(R, j) + ' (id ' + j.id + ')' : j.id) + (j.work ? ' · ' + apOneLine(j.work, 60) : ''), 'Stage: ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' for ' + mgAge(R.now - mgStageSince(j))];
  var rule = MG_STAGE_RULES[j.stage];
  if (rule && rule.role) { var o = mgOwners(j, rule, R.staff)[0]; if (o) L.push('Whose step: ' + o.name); }
  var st = j[R.key] || {}, chases = st.chases || [], lc = chases[chases.length - 1];
  if (lc) L.push('Last chased: ' + lc.name + ' ' + lc.at + (lc.reply ? ' — "' + apOneLine(lc.reply, 100) + '"' : ' — no reply yet'));
  L = L.concat(mgJobLines(j, false).filter(function (x) { return !/^Open it/.test(x); }));
  if (j.bookedFor) L.push('Booked: ' + j.bookedFor + (j.bookedTime ? ' ' + j.bookedTime : ''));
  if (j.mechanic) L.push('Mechanic: ' + j.mechanic);
  var pos = R.pos.filter(function (p) { return p && p.jobId === j.id && p.status !== 'Cancelled'; });
  pos.forEach(function (p) {
    L.push('PO ' + (p.num || p.id) + ': ' + (p.supplier || '?') + ' · ' + (p.status || '') + (p.eta ? ' · ETA ' + p.eta : '') +
      ((p.items || []).length ? ' · ' + p.items.map(function (i) { return (i.qty > 1 ? i.qty + '× ' : '') + (i.name || ''); }).filter(Boolean).slice(0, 4).join(', ') : ''));
  });
  R.subs.filter(function (s) { return s && s.jobId === j.id && !/cancel/i.test(s.status || ''); }).forEach(function (s) {
    L.push('SO: ' + (s.contractor || '?') + ' · ' + (s.work ? apOneLine(s.work, 50) + ' · ' : '') + (s.date ? s.date : 'NO DATE') + ' · ' + (s.status || ''));
  });
  if (!pos.length && ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'inprog'].indexOf(j.stage) >= 0) L.push('POs: none raised');
  if (j.depositPaid || j.depositAmount) L.push('Deposit: ' + (j.depositPaid ? 'paid' : 'not paid') + (j.depositAmount ? ' £' + j.depositAmount : ''));
  L.push('Open it: ' + apProp('CRM_URL', 'https://llogkith-spec.github.io/kith-crm/') + 'index.html?job=' + encodeURIComponent(j.id));
  return L.join('\n');
}
// 7 Dec 2026 (Logan: "Aisha — I need her to know everything accounts tomorrow"). Her AI gets the whole book every
// time Logan or Sudha messages her: money in (today / week / month / last month / year, by method), invoiced with VAT,
// every customer who owes us with age and status, payment plans and promises, deposits held, supplier bills to pay and
// parts spend, supplier credit terms, returns and credits, and the bank (in/out, biggest payees, every line with no
// reason yet). She answers ANY accounts question from it and shows her working; if a figure isn't in the book she says so.
var AI_BOOK_AT = { stages: ['done', 'accounts', 'receivable', 'review', 'followup', 'aftercare', 'paid'] };
function aiPastJobs(R) {
  if (R._pastJobs) return R._pastJobs;
  var map = {}; R.jobs.forEach(function (j0) { var j = R.jobsById[j0.id] || j0; map[j.id] = j; });
  apSafe(function () {
    var q = encodeURIComponent('(data->>payStatus.eq.Paid,data->>stage.in.(' + AI_BOOK_AT.stages.join(',') + '))');
    for (var off = 0; off < 6000; off += MG_PAGE) {
      var res = apSb('jobs?select=id,data&or=' + q + '&order=id&limit=' + MG_PAGE + '&offset=' + off);
      if (!res || res.code >= 300 || !Array.isArray(res.data)) break;
      res.data.forEach(function (r) { var j = r.data || {}; j.id = j.id || r.id; if (!map[j.id]) map[j.id] = j; });
      if (res.data.length < MG_PAGE) break;
    }
  });
  R._pastJobs = Object.keys(map).map(function (k) { return map[k]; })
    .filter(function (j) { return j && !j.mergedInto && !j.deleted && !j.isInternal && String(j.id).indexOf('__') !== 0 && !mgOwnCompany(j); });
  return R._pastJobs;
}
function aiVatOf(j, gross) { return (j.vatExempt || j.noVat) ? 0 : Math.round(gross / 6 * 100) / 100; }
function aiBook(R) {
  var now = R.now, gbp = function (n) { return '£' + (Math.round(n * 100) / 100).toFixed(2); };
  var day = function (ms) { return ms ? apLondon(new Date(ms), 'yyyy-MM-dd') : ''; };
  var today = day(now), dow = parseInt(apLondon(new Date(now), 'u'), 10);
  var wk = day(now - (dow - 1) * 864e5), lwk = day(now - (dow + 6) * 864e5), mon = today.slice(0, 7) + '-01', yr = today.slice(0, 4) + '-01-01';
  var lm = (function () { var y = +today.slice(0, 4), m = +today.slice(5, 7) - 1; if (!m) { y--; m = 12; } return y + '-' + ('0' + m).slice(-2) + '-01'; })();
  var P = [{ k: 'today', from: today, to: '9999' }, { k: 'this week (from Mon ' + wk.slice(5) + ')', from: wk, to: '9999' }, { k: 'last week', from: lwk, to: wk },
    { k: 'this month', from: mon, to: '9999' }, { k: 'last month', from: lm, to: mon }, { k: 'this year', from: yr, to: '9999' }];
  var jobs = aiPastJobs(R), L = ['ACCOUNTS BOOK (live from the CRM, the purchase orders and the bank tab — your source for every money answer):'];
  // money in
  var ins = [];
  jobs.forEach(function (j) {
    var ps = (j.payments || []).filter(function (p) { return aiPayAmt(p) && aiPayTime(p); });
    if (ps.length) ps.forEach(function (p) { ins.push({ d: day(aiPayTime(p)), amt: aiPayAmt(p), m: String(p.method || j.payMethod || 'not said').toLowerCase(), j: j, dep: /deposit/i.test(p.ref || p.kind || '') }); });
    else if ((j.paid || /^paid/i.test(String(j.payStatus || ''))) && mgParseTs(j.paidAt)) ins.push({ d: day(mgParseTs(j.paidAt)), amt: aiTotal(j), m: String(j.payMethod || 'not said').toLowerCase(), j: j });
  });
  L.push('\nMONEY IN (payments recorded on jobs; inc VAT):');
  P.forEach(function (p) {
    var x = ins.filter(function (i) { return i.d >= p.from && i.d < p.to; }), by = {};
    x.forEach(function (i) { by[i.m] = (by[i.m] || 0) + i.amt; });
    L.push('• ' + p.k + ': ' + gbp(x.reduce(function (a, i) { return a + i.amt; }, 0)) + ' from ' + x.length + ' payment' + (x.length === 1 ? '' : 's') +
      (x.length ? ' (' + Object.keys(by).map(function (k) { return k + ' ' + gbp(by[k]); }).join(', ') + ')' : ''));
  });
  var recentIn = ins.filter(function (i) { return i.d >= lwk; }).sort(function (a, b) { return b.d.localeCompare(a.d); }).slice(0, 25);
  if (recentIn.length) L.push('Payments since last Monday: ' + recentIn.map(function (i) { return i.d.slice(5) + ' ' + mgVehLine(i.j) + ' ' + gbp(i.amt) + ' ' + i.m + (i.dep ? ' (deposit)' : ''); }).join('; '));
  // invoiced
  L.push('\nINVOICED (jobs invoiced in the period; gross inc VAT · VAT at 20% unless the job is VAT-exempt):');
  P.forEach(function (p) {
    var x = jobs.filter(function (j) { var d = day(mgParseTs(j.invoicedAt)); return d && d >= p.from && d < p.to; });
    var g = x.reduce(function (a, j) { return a + aiTotal(j); }, 0), v = x.reduce(function (a, j) { return a + aiVatOf(j, aiTotal(j)); }, 0);
    L.push('• ' + p.k + ': ' + x.length + ' invoices, ' + gbp(g) + ' inc VAT = ' + gbp(g - v) + ' net + ' + gbp(v) + ' VAT');
  });
  // owed to us
  var owed = jobs.filter(function (j) { return (j.stage === 'receivable' || j.stage === 'accounts' || j.invoicedAt) && !j.paid && !/^paid/i.test(String(j.payStatus || '')) && j.stage !== 'lost' && aiBalance(j) > 0.5; })
    .map(function (j) { return { j: j, bal: aiPaidSoFar(j) ? aiBalance(j) : aiTotal(j), d: Math.floor((now - (mgParseTs(j.invoicedAt) || mgStageSince(j) || now)) / 864e5) }; })
    .sort(function (a, b) { return b.d - a.d; });
  var aged = { '0-7': 0, '8-30': 0, '31-60': 0, '60+': 0 };
  owed.forEach(function (o) { aged[o.d <= 7 ? '0-7' : o.d <= 30 ? '8-30' : o.d <= 60 ? '31-60' : '60+'] += o.bal; });
  L.push('\nCUSTOMERS WHO OWE US: ' + owed.length + ', ' + gbp(owed.reduce(function (a, o) { return a + o.bal; }, 0)) + ' inc VAT · by age (days since invoice): ' +
    Object.keys(aged).map(function (k) { return k + ' ' + gbp(aged[k]); }).join(', '));
  owed.slice(0, 40).forEach(function (o) { var j = o.j;
    L.push('• ' + (mgKc(R, j) || j.id) + ' ' + mgVehLine(j) + ' · ' + (j.name || '-') + (mgRetail(j) ? '' : ' (trade)') + ' · owes ' + gbp(o.bal) + ' of ' + gbp(aiTotal(j)) + ' · ' + o.d + 'd' +
      (j.payStatus ? ' · ' + j.payStatus : '') + (j.payPromise ? ' · promised ' + j.payPromise : '') + (j.payPlan ? ' · plan ' + apOneLine(typeof j.payPlan === 'string' ? j.payPlan : JSON.stringify(j.payPlan), 60) : '') +
      (j.payNotes ? ' · ' + apOneLine(j.payNotes, 60) : '') + ((j.paymentClaims || []).length ? ' · customer says paid' : '') + (j.invoiceNo || j.invNo ? ' · inv ' + (j.invoiceNo || j.invNo) : '')); });
  if (owed.length > 40) L.push('…and ' + (owed.length - 40) + ' more');
  // deposits held
  var held = jobs.concat(R.jobs).filter(function (j, i, a) { return a.indexOf(j) === i && j.depositConfirmed && MG_INV_STAGES.indexOf(j.stage) < 0 && j.stage !== 'lost' && !j.invoicedAt; });
  if (held.length) L.push('\nDEPOSITS HELD on jobs not invoiced yet (they come off the final bill): ' + held.length + ', ' + gbp(held.reduce(function (a, j) { return a + aiPaidSoFar(j); }, 0)) + ' — ' +
    held.slice(0, 15).map(function (j) { return mgVehLine(j) + ' ' + gbp(aiPaidSoFar(j)); }).join('; '));
  // suppliers
  var sup = apSafe(function () { return aiToPay(R); }, { list: [], total: 0 });
  L.push('\nSUPPLIER BILLS MARKED TO PAY: ' + sup.list.length + ', ' + gbp(sup.total) + (sup.list.length ? ' — ' + sup.list.slice(0, 20).map(function (x) { return (x.urgent ? 'URGENT ' : '') + x.supplier + ' ' + gbp(x.amt) + ' (' + x.num + (x.reg ? ' ' + x.reg : '') + ')'; }).join('; ') : ''));
  var poAmt = function (po) { return (po.invoices || []).reduce(function (a, i) { return a + (parseFloat(i.gross) || 0); }, 0) || (po.items || []).reduce(function (a, i) { return a + (parseFloat(i.price) || 0) * (parseInt(i.qty, 10) || 1); }, 0) * 1.2; };
  var poDay = function (po) { return day(mgParseTs(po.createdAt) || mgParseTs(po.orderedAt) || 0); };
  [P[3], P[4]].forEach(function (p) {
    var x = (R.pos || []).filter(function (po) { var d = poDay(po); return po && po.status !== 'Cancelled' && d && d >= p.from && d < p.to; }), by = {};
    x.forEach(function (po) { var k = po.supplier || '?'; by[k] = (by[k] || 0) + poAmt(po); });
    L.push('Parts bought ' + p.k + ' (POs, inc VAT): ' + gbp(x.reduce(function (a, po) { return a + poAmt(po); }, 0)) + ' on ' + x.length + ' POs' +
      (x.length ? ' — ' + Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).slice(0, 8).map(function (k) { return k + ' ' + gbp(by[k]); }).join(', ') : ''));
  });
  apSafe(function () {
    var res = apSb('kith_bank_tx?select=id,data&id=like.SUPACCT-*'), acc = (res && Array.isArray(res.data) ? res.data : []).map(function (r) { return r.data; }).filter(function (d) { return d && d.name; });
    if (acc.length) L.push('Supplier credit terms: ' + acc.map(function (a) { return a.name + (a.terms ? ' ' + a.terms : '') + (a.days ? ' ' + a.days + ' days' : '') + (a.limit ? ' limit £' + a.limit : ''); }).join('; '));
  });
  var ro = (R.pos || []).filter(function (p) { return p && !p.creditReceived && (p.status === 'Return Requested' || p.status === 'Returned'); });
  if (ro.length) L.push('Returns waiting for a refund/credit: ' + ro.length + ' — ' + ro.slice(0, 10).map(function (p) { return (p.supplier || '?') + ' ' + (p.num || p.id) + ' ' + gbp(poAmt(p)); }).join('; '));
  // bank
  var tx = apSafe(function () { return aiBankTx(R); }, []) || [];
  if (tx.length) {
    var last = tx.map(function (t) { return String(t.date || ''); }).sort().slice(-1)[0];
    L.push('\nBANK (statements uploaded to the accounts app; latest line ' + (last || '?') + '):');
    [P[3], P[4]].forEach(function (p) {
      var x = tx.filter(function (t) { var d = String(t.date || ''); return d >= p.from && d < p.to; }), inn = 0, out = 0, by = {};
      x.forEach(function (t) { var a = parseFloat(t.amount) || 0; if (t.dir === 'in') inn += a; else { out += a; var k = t.payee || t.desc || '?'; by[k] = (by[k] || 0) + a; } });
      L.push('• ' + p.k + ': in ' + gbp(inn) + ', out ' + gbp(out) + (out ? ' — biggest out: ' + Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).slice(0, 10).map(function (k) { return k + ' ' + gbp(by[k]); }).join(', ') : ''));
    });
    var un = apSafe(function () { return aiBankUnexplained(tx, now); }, []) || [];
    L.push('Money out with no reason yet (' + un.length + ', ' + gbp(un.reduce(function (a, t) { return a + (parseFloat(t.amount) || 0); }, 0)) + '): ' + un.slice(0, 15).map(aiBankLine).join('; '));
    L.push('Last 40 bank lines: ' + tx.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 40).map(function (t) {
      return String(t.date).slice(5) + ' ' + (t.dir === 'in' ? '+' : '-') + gbp(parseFloat(t.amount) || 0) + ' ' + apOneLine(t.payee || t.desc || '', 30) + (t.acct ? ' [' + t.acct + ']' : '') + (t.why ? ' — why: ' + apOneLine(t.why, 50) : ''); }).join('; '));
  } else L.push('\nBANK: no statements uploaded yet (Logan/Sudha upload them in the accounts app → Bank tab) — so you can\'t see bank balances, wages, rent or other money out yet. Say so if asked.');
  L.push('\nNot in the book: payroll/wages detail, the VAT return as filed, cash in the till. If asked, say what you can see and who to ask (Sudha).');
  return L.join('\n');
}
function aiAnswer(R, q) {
  var t = String(q || '').toLowerCase();
  if (/\b(owe|pay|suppliers?|bills?)\b/.test(t) && !/owe us|owed|owes/.test(t)) {
    var due = aiToPay(R);
    return due.list.length ? '💷 We owe ' + due.list.length + ' supplier PO' + (due.list.length > 1 ? 's' : '') + ' £' + due.total.toFixed(2) + ':\n' +
      due.list.slice(0, 15).map(function (x) { return '• ' + (x.urgent ? '🔴 ' : '') + x.supplier + ' £' + x.amt.toFixed(2) + ' (' + x.num + ')'; }).join('\n') : '💷 No supplier POs are marked to pay right now.';
  }
  if (/owe us|owed|owes|debtors?|unpaid|outstanding|receivable/.test(t)) {
    var rec = R.jobs.filter(function (j) { return j.stage === 'receivable' || j.stage === 'accounts'; });
    var tot = rec.reduce(function (a, j) { return a + (parseFloat(j.quote) || parseFloat(j.finalEst) || 0); }, 0);
    return rec.length ? '💷 ' + rec.length + ' job' + (rec.length > 1 ? 's' : '') + ' not paid yet, about £' + tot.toFixed(2) + ':\n' +
      rec.sort(function (a, b) { return mgStageSince(a) - mgStageSince(b); }).slice(0, 15).map(function (j) { return '• ' + mgReg(j) + ' · ' + (j.name || '') + ' · £' + (parseFloat(j.quote) || 0).toFixed(2) + ' · ' + mgAge(R.now - mgStageSince(j)) + ' in ' + (MG_STAGE_NAME[j.stage] || j.stage); }).join('\n')
      : '💷 Nothing outstanding — every finished job is paid.';
  }
  if (/return|credit|refund/.test(t)) {
    var ro = R.pos.filter(function (p) { return p && !p.creditReceived && (p.status === 'Return Requested' || p.status === 'Returned'); });
    return ro.length ? '💷 ' + ro.length + ' return' + (ro.length > 1 ? 's' : '') + ' waiting for a refund or credit:\n' + ro.slice(0, 15).map(function (p) {
      var since = mgParseTs(p.returnAt) || mgParseTs(p.createdAt); return '• ' + (p.supplier || '?') + ' · ' + (p.num || p.id) + (since ? ' · ' + mgAge(R.now - since) + ' ago' : ''); }).join('\n') : '💷 No returns waiting for credit.';
  }
  // 7 Dec: without the AI, still answer from the accounts book — the section the question is about
  var bk = /vat|invoiced|sales|turnover/.test(t) ? 'INVOICED' : /took|taken|takings|came in|money in|received|cash|card|bank transfer/.test(t) ? 'MONEY IN' : /bank|statement|went out|money out/.test(t) ? 'BANK' : /deposit/.test(t) ? 'DEPOSITS' : /parts|spend|spent/.test(t) ? 'Parts bought' : '';
  if (bk) { var book = apSafe(function () { return aiBook(R); }, ''), sec = String(book || '').split('\n\n').filter(function (x) { return x.indexOf(bk) >= 0; })[0];
    if (sec) return '💷 ' + sec.replace(/ \(.*?your source for every money answer\):/, ':'); }
  if (/forecast|payroll|hours|wages/.test(t)) return '💷 I can\'t work that out yet — I don\'t have the bank, payroll or VAT figures. That\'s next on my list. For now I can tell you what we owe suppliers, who owes us, and returns waiting for credit.';
  return '💷 Ask me "what do we owe?", "who owes us?" or "returns".';
}

/* ------------------------------------------- repeat no-replies get a warning */
// Every 3rd time someone is escalated for not replying in a week, Joseph tells them himself.
function mgWarn(R, cfg) {
  if (!R.escal.length) return;
  var week = R.now - 7 * 864e5, all = (cfg.escalations || []).concat(R.escal).filter(function (e) { return e && e.t >= week && e.name && e.name !== 'Logan'; });
  R.warned = mgCopy(cfg.warned, {});
  var names = {}; R.escal.forEach(function (e) { if (e.name && e.name !== 'Logan') names[e.name] = 1; });
  Object.keys(names).forEach(function (name) {
    var n = all.filter(function (e) { return e.name === name; }).length;
    var w = R.warned[name] || {}; if (w.t && w.t < week) w = {};
    if (n < 3 || n < (w.at || 0) + 3) return;
    var p = R.staff.filter(function (x) { return x.name === name; })[0];
    if (p && !mgOnShift(p, R.now)) return;              // warn them when they're working, not at night
    var ok = p ? R.sayNow(p, '⚠️ ' + name + ', you\'ve missed ' + n + ' of my messages this week without replying. Logan can see this on his reports. Please answer within 20 minutes.', null) : false;
    R.warned[name] = { at: n, t: R.now };
    mgAct(R, 'warning', null, name, mgT(R) + (ok ? 'Warned ' : 'Wanted to warn ') + name + ': ' + n + ' messages ignored this week (Logan can see this)');
  });
}

/* ---------------------------------------------------------------- reports */
// 8 Dec 2026 (Logan: "more" — item 9, one evening report). Between 16:45 and 18:30 Joseph's report, tomorrow's plan,
// the sign-off list and Aisha's money summary to Logan are held and sent as ONE "Evening report" once the money summary
// is in (18:00) — or at 18:30 at the latest. Anything urgent (complaints, disputes, no-reply escalations) still goes at once.
// Settings → eveningOne: false turns it off. Other people still get their own copies straight away.
function mgEve(R, text, who) {
  if (R.S.eveningOne === false || !R.logan || !R.logan.wa || !text) return false;
  var m = mgLondonMins(R.now), day = apLondon(new Date(R.now), 'yyyy-MM-dd');
  if (m < 16 * 60 + 45 || m >= 18 * 60 + 30) return false;
  var b = R.items['eve:' + day] || (R.items['eve:' + day] = { parts: [] });
  if (b.sentAt) return false;
  b.parts.push({ who: who || 'Joseph', text: text, t: R.now });
  return true;
}
function mgEveSend(R) {
  if (!R.logan || !R.logan.wa) return;
  var day = apLondon(new Date(R.now), 'yyyy-MM-dd'), b = R.items['eve:' + day], m = mgLondonMins(R.now);
  if (!b || b.sentAt || !(b.parts || []).length) return;
  if (m < 18 * 60 || (!R.items['money:' + day] && m < 18 * 60 + 30)) return;
  var head = '🌆 Evening report — ' + apLondon(new Date(R.now), 'EEE d MMM') + ' (' + b.parts.length + ' in one)', chunks = [head], sep = '\n\n━━━━━━━━\n\n';
  b.parts.forEach(function (p) { var last = chunks.length - 1; if ((chunks[last] + sep + p.text).length > 3800 && chunks[last] !== head) chunks.push(p.text); else chunks[last] += sep + p.text; });
  chunks.forEach(function (c) { R.sayNow(R.logan, c, null, 'Joseph'); });
  b.sentAt = R.now; b.n = b.parts.length; b.parts = [];
  mgAct(R, 'note', null, 'Logan', mgT(R) + 'Evening report sent (' + b.n + ' messages in one)', null, chunks.join('\n\n'), 'Joseph');
}
function mgReports(R, cfg, jobs, limits) {
  var now = R.now, today = apLondon(new Date(now), 'yyyy-MM-dd');
  var mins = parseInt(apLondon(new Date(now), 'H'), 10) * 60 + parseInt(apLondon(new Date(now), 'm'), 10);
  var sent = cfg.reportsSent || {};
  var slot = (R.S.reports || []).filter(function (hm) { var m = mgMins(hm); return mins >= m && mins < m + 120 && !sent[today + ' ' + hm]; })[0];
  if (!slot) return;
  R.reportKey = today + ' ' + slot; R.reportAt = apTs(new Date(now));
  var text = mgReportText(R, cfg, jobs, limits, slot);
  var ok = R.logan && R.logan.wa ? ((slot !== 'now' && mgEve(R, text)) || R.sayNow(R.logan, text, null)) : false;
  mgAct(R, 'report', null, 'Logan', (ok ? '' : '(not sent) ') + slot + ' report', null, text);
}
function mgReportText(R, cfg, jobs, limits, slot) {
  var now = R.now, L = ['🧭 Joseph · ' + (slot === 'now' ? 'right now' : slot + ' report')];
  L.push(MG_DEPTS.map(function (d) { return d[0] + ' ' + jobs.filter(function (j) { return d[1].indexOf(j.stage) >= 0; }).length; }).join(' · '));
  var signoff = jobs.filter(function (j) { return j.stage === 'signoff'; });
  var asks = R.pending.filter(function (q) { return !q.answer && q.type === 'done'; });
  if (signoff.length || asks.length) L.push('', '⏳ Waiting for you: ' + [signoff.length ? signoff.length + ' to sign off (' + signoff.slice(0, 6).map(mgReg).join(', ') + ')' : '',
    asks.length ? asks.length + ' "is it done?"' : ''].filter(Boolean).join(', '));
  var esc = (cfg.escalations || []).filter(function (e) { return !e.reportedAt; }).concat(R.escal);
  if (esc.length) { L.push('', '🔴 No reply (' + esc.length + '):'); esc.slice(0, 10).forEach(function (e) { L.push('• ' + e.text); }); }
  var stuck = jobs.filter(function (j) {
    var rule = MG_STAGE_RULES[j.stage]; if (!rule || rule.signoff || (rule.check && !rule.check(j))) return false;
    var since = rule.booked ? mgBookedDue(j, now) : mgStageSince(j);
    return since && now - since >= (parseFloat(limits[j.stage]) || rule.min) * 60e3;
  }).sort(function (a, b) { return mgStageSince(a) - mgStageSince(b); });
  if (stuck.length) {
    L.push('', '🐢 Over time (' + stuck.length + '):');
    stuck.slice(0, 12).forEach(function (j) {
      var st = j[R.key] || {}, r = (st.chases || []).filter(function (c) { return c.reply; }).slice(-1)[0];
      L.push('• ' + mgReg(j) + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' · ' + mgAge(now - (MG_STAGE_RULES[j.stage].booked ? mgBookedDue(j, now) : mgStageSince(j))) +
        (r ? ' — ' + r.name + ': "' + apOneLine(r.reply, 60) + '"' : ''));
    });
    if (stuck.length > 12) L.push('…and ' + (stuck.length - 12) + ' more on the manager page');
  }
  var over = jobs.filter(function (j) { var h = mgJobHours(j); return j.stage === 'inprog' && h && now - mgStageSince(j) > h * 3600e3 * 1.25; });
  if (over.length) {
    L.push('', '⏱ Over quoted labour (' + over.length + '):');
    over.slice(0, 8).forEach(function (j) { L.push('• ' + mgReg(j) + ' · ' + (j.mechanic || 'no mechanic set') + ' · ' + mgAge(now - mgStageSince(j)) + ' in, ' + mgJobHours(j) + ' h quoted'); });
  }
  var dh = mgDayHours(R), td = apLondon(new Date(now), 'yyyy-MM-dd'), tm = apLondon(new Date(now + 864e5), 'yyyy-MM-dd'), cap = parseFloat(R.S.capacityHours) || 24;
  L.push('', '📅 Booked labour: today ' + Math.round((dh[td] || 0) * 10) / 10 + '/' + cap + ' h · tomorrow ' + Math.round((dh[tm] || 0) * 10) / 10 + '/' + cap + ' h');
  var wty = jobs.filter(function (j) { var w = R.items['wty:' + j.id]; return aiWarrantyJob(j) && w && w.step !== 'closed'; });
  if (wty.length) L.push('💷 Warranty claims open: ' + wty.map(function (j) { var w = R.items['wty:' + j.id]; return mgReg(j) + ' (' + ({ claim: 'not sent', chase: 'waiting for payment', refund: 'refund the customer' })[w.step] + ')'; }).slice(0, 8).join(', '));
  var due = aiToPay(R), ro = R.pos.filter(function (p) { return p && !p.creditReceived && (p.status === 'Return Requested' || p.status === 'Returned'); });
  if (due.list.length || ro.length) L.push('', '💷 Aisha: ' + [due.list.length ? due.list.length + ' supplier POs to pay (£' + due.total.toFixed(2) + ')' : '', ro.length ? ro.length + ' returns waiting for credit' : ''].filter(Boolean).join(' · '));
  if (slot !== 'now') {
    var since = mgLastReportT(cfg);
    var acts = (cfg.activity || []).filter(function (a) { return a.t > since; }).concat(R.acts);
    var n = function (ks) { return acts.filter(function (a) { return ks.indexOf(a.kind) >= 0; }).length; };
    apSafe(function () { var op = ((R.tasks || {}).list || []).filter(function (t) { return t.status === 'open'; });
      if (op.length) L.push('', '📋 Tasks open (' + op.length + '):\n' + op.slice(0, 8).map(function (t) { return '• ' + t.id + ' ' + t.to + ': ' + apOneLine(t.text, 70) + (t.chases ? ' (chased ' + t.chases + 'x)' : ''); }).join('\n')); });
    L.push('', '✅ Since last report: ' + n(['chase', 'chase2']) + ' chases · ' + n(['reply']) + ' replies · ' + n(['move']) + ' moved on · ' + n(['approve']) + ' approved · ' + n(['lead']) + ' lead pings');
  }
  var noNum = R.staff.filter(function (p) { return !p.wa; }).map(function (p) { return p.name; });
  if (noNum.length) L.push('⚠ No WhatsApp number for: ' + noNum.join(', '));
  if (!R.live) L.push('', '(TEST mode — nothing has been sent to staff)');
  return L.join('\n');
}
function mgLastReportT(cfg) { var a = (cfg.activity || []).filter(function (x) { return x.kind === 'report'; }); return a.length ? a[0].t : 0; }


/* =====================================================================
   v3 (30 Nov 2026) — from Logan's answers to the 100 questions
   ===================================================================== */

// Charged labour hours on the job (fixed-price lines don't count)
function mgJobHours(j) {
  return (j.srtLines || []).filter(function (l) { return l && !l.fixed; }).reduce(function (a, l) { return a + (parseFloat(l.charged != null ? l.charged : l.book) || 0); }, 0);
}
function mgPartsCost(j) {
  return (j.parts || []).filter(function (p) { return p && p.name && !p.maybe; }).reduce(function (a, p) {
    return a + (parseFloat(p.price) || parseFloat(p.price1) || parseFloat(p.price2) || parseFloat(p.price3) || 0) * (parseFloat(p.qty) || 1); }, 0);
}
// Parts sell = total ex VAT − labour; markup on parts; margin = total ex VAT − parts cost
/* ---------- sign-off: auto-send small retail mechanical quotes ---------- */
function mgAutoLimit(R) { return parseFloat(R.S.autoSendLimit) || 0; }
// '' = Joseph may approve it himself; otherwise the reason it still needs Logan
function mgAutoSendWhyNot(R, j) {
  var lim = mgAutoLimit(R), amt = parseFloat(j.quote) || parseFloat(j.finalEst) || 0;
  if (!lim) return 'auto-send off';
  if (!amt) return 'no total';
  if (!apJobNumber(j)) return 'no mobile';
  if (amt > lim) return 'over £' + lim;
  if (!mgRetail(j)) return 'not retail';
  if (aiWarrantyJob(j) || /insur/i.test(String(j.custType || ''))) return 'insurance/warranty';
  if (mgOwnCompany(j)) return 'own company';
  if (typeof apIsBodywork === 'function' && apIsBodywork(j)) return 'bodywork';
  if (j.signOffNote) return 'sent back before';
  if (R.now - mgStageSince(j) > 7 * 864e5) return 'older than 7 days';
  if (j.rangeLow && j.rangeHigh && (amt < parseFloat(j.rangeLow) || amt > parseFloat(j.rangeHigh))) return 'outside the range';
  if ((j.parts || []).some(function (p) { return p && p.name && !p.maybe && !(parseFloat(p.price) || parseFloat(p.price1) || parseFloat(p.price2) || parseFloat(p.price3)); })) return 'a part has no price';
  var m = mgMargin(j); if (!m || m.marginPct < (parseFloat(R.S.autoSendMinMarginPct) || 0)) return 'margin under ' + (R.S.autoSendMinMarginPct || 0) + '%';
  return '';
}
function mgMargin(j) {
  var amt = parseFloat(j.quote) || parseFloat(j.finalEst) || 0; if (!amt) return null;
  var ex = j.vatExempt ? amt : amt / 1.2, labour = parseFloat(j.labourCost) || 0, cost = mgPartsCost(j);
  var sell = Math.max(0, ex - labour);
  return { partsSell: sell, markup: cost ? (sell / cost - 1) * 100 : null, margin: ex - cost, marginPct: ex ? (ex - cost) / ex * 100 : 0 };
}
var MG_SAFETY_RE = /\b(brakes?|brake pads?|pads|discs?|calipers?|tyres?|tires?|steering|track rod|ball joints?|airbags?|srs|suspension|wishbones?|seat ?belts?|abs)\b/ig;
function mgSafetyWords(j) {
  var txt = [j.work, j.fault, (j.parts || []).map(function (p) { return p && p.name; }).join(' '), (j.srtLines || []).map(function (l) { return l && l.op; }).join(' ')].join(' ');
  var seen = {}; (txt.match(MG_SAFETY_RE) || []).forEach(function (w) { seen[w.toLowerCase().replace(/s$/, '')] = 1; });
  return Object.keys(seen).slice(0, 5).join(', ');
}
function mgPhotoLinks(j) {
  return [].concat(j.photoLinks || [], j.damagePhotoLinks || []).map(function (x) { return typeof x === 'string' ? x : (x && (x.url || x.link)) || ''; })
    .filter(function (u) { return /^https?:\/\//.test(u); });
}
function mgRetail(j) {
  var t = String(j.custType || (j.judgement && j.judgement.customer_type) || 'retail').toLowerCase();
  return /retail|private/.test(t) || !t;
}
// Garage hours for customer messages: Mon–Sat 08:00–18:00 UK
function mgOpen(now) {
  var d = new Date(now), dow = parseInt(apLondon(d, 'u'), 10) % 7, m = parseInt(apLondon(d, 'H'), 10) * 60 + parseInt(apLondon(d, 'm'), 10);
  return dow >= 1 && dow <= 6 && m >= 8 * 60 && m < 18 * 60;
}
function mgNiceDate(t) {
  var d = apLondon(new Date(t), 'yyyy-MM-dd').split('-'), dt = new Date(Date.UTC(+d[0], +d[1] - 1, +d[2]));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()] + ' ' + (+d[2]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d[1] - 1];
}
function mgLondonMins(now) { var d = new Date(now); return parseInt(apLondon(d, 'H'), 10) * 60 + parseInt(apLondon(d, 'm'), 10); }
// A message from Sarah to the customer (Joseph never talks to customers himself)
function mgCustomer(R, j, kind, text, why) {
  if (!mgCustomerOk(R, j, kind)) return false;          // off, or an old job
  var num = apJobNumber(j);
  if (!num) {
    // once a day per job and message — not every minute (1 Dec 2026: 490 repeats in a morning)
    var nk = 'nonum:' + j.id + ':' + kind + ':' + apLondon(new Date(R.now), 'yyyy-MM-dd');
    if (!R.handled[nk]) { R.handled[nk] = R.now; mgAct(R, 'note', j, '', 'Wanted Sarah to message the customer (' + why + ') — no mobile number on the job. Add the number to the job and it goes next time.'); }
    return false;
  }
  if (R.live) R.msgs.push(apMsg({ kind: kind, jobId: j.id, leadId: j.leadId || '', phone: num, route: ['whatsapp', 'sms'], idSuffix: '-' + kind + R.msgs.length + j.id, text: /— Sarah, KITH Cars\s*$/.test(text) ? text : text + '\n— Sarah, KITH Cars' }));   // 8 Dec: never signed twice
  mgAct(R, 'customer', j, 'Sarah', mgT(R) + 'Sarah messaged the customer: ' + why);
  if (R.live) apCasJob(j.id, function (x) { x.log = (x.log || []).concat([{ t: apTs(), s: '📲 Sarah messaged the customer (Joseph asked): ' + why }]); return x; });
  return true;
}
// Instant WhatsApp to Logan, once per key
function mgAlert(R, key, text, j) {
  if (R.items[key] || !R.logan) return false;
  R.items[key] = { t: R.now };
  var ok = R.logan.wa ? R.say(R.logan, text, j) : false;
  mgAct(R, 'alert', j, 'Logan', mgT(R) + (ok ? 'Alerted Logan: ' : 'Wanted to alert Logan (no number): ') + apOneLine(text.replace(/^\S+\s/, ''), 120));
  return ok;
}


/* ---------- Aisha: warranty claims ----------
   The customer pays us in full; we claim from their warranty company and refund
   the customer once it pays. Aisha walks each claim through with whoever does
   accounts (Sudha, then Logan after 14:00):
     1 claim   — company, claim ref, amount: has it been sent?   (reply SENT / details)
     2 chase   — every 3 days: has <company> paid?               (reply PAID)
     3 refund  — refund the customer £X                          (reply REFUNDED)            */
function aiWarrantyJob(j) {
  var jd = j.judgement || {};
  return /warranty/i.test(String(j.custType || '')) || !!j.warrantyCompany || !!jd.warranty_company || /warranty/i.test(String(jd.customer_type || ''));
}
function aiWarranty(R) {
  var now = R.now;
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id];
    if (!j || !aiWarrantyJob(j) || ['done', 'accounts', 'receivable', 'review', 'followup'].indexOf(j.stage) < 0) return;
    var k = 'wty:' + j.id, st = R.items[k] || { step: 'claim' };
    if (st.step === 'closed') return;
    var jd = j.judgement || {}, co = j.warrantyCompany || jd.warranty_company || 'the warranty company';
    var ref = j.warrantyClaimRef || jd.warranty_claim_ref || '', amt = parseFloat(j.warrantyAmount || jd.warranty_authorised_total) || parseFloat(j.quote) || 0;
    var lbl = mgVehLine(j) + ' (' + co + (ref ? ', claim ' + ref : '') + (amt ? ', £' + amt.toFixed(2) : '') + ')';
    // an answer to the last question?
    if (st.t && st.wa && !st.repliedAt) {
      var rep = mgReplyAfter(R, 'Aisha', st.wa, st.t, mgReg(j));
      if (rep) {
        var txt = String(rep.text);
        st.repliedAt = rep.t; st.reply = apOneLine(txt, 200);
        mgAct(R, 'reply', j, st.to, st.to + ' replied to Aisha about the warranty claim: "' + apOneLine(txt, 120) + '"', null, null, 'Aisha');
        var note = null;
        if (st.step === 'claim' && /\b(sent|submitted|claimed|done|emailed|yes)\b/i.test(txt)) { st.step = 'chase'; st.since = rep.t; note = 'warranty claim sent'; }
        else if (st.step === 'chase' && /\b(paid|received|in the bank|yes)\b/i.test(txt) && !/\bnot\b/i.test(txt)) { st.step = 'refund'; note = co + ' has paid'; }
        else if (st.step === 'refund' && /\b(refunded|done|paid back|sent|yes)\b/i.test(txt) && !/\bnot\b/i.test(txt)) { st.step = 'closed'; note = 'customer refunded — claim closed'; }
        if (note) {
          mgAct(R, 'note', j, st.to, 'Warranty: ' + note, null, null, 'Aisha');
          if (R.live) apCasJob(j.id, function (x) {
            x.warrantyClaim = x.warrantyClaim || {}; x.warrantyClaim[st.step] = apTs(); x.warrantyClaim.last = apOneLine(txt, 120);
            x.log = (x.log || []).concat([{ t: apTs(), s: '💷 Aisha: warranty — ' + note + ' (' + st.to + ': "' + apOneLine(txt, 60) + '")' }]);
            return x;
          });
          st.t = 0; st.n = 0;                                  // next question: payment in 3 days, refund straight away
          st.waitUntil = st.step === 'chase' ? rep.t + 3 * 864e5 : 0;
        }
        R.items[k] = st;
        return;
      }
      if (now - st.t < (st.n === 1 ? R.S.chaseAgainMin * 60e3 : 3 * 864e5)) return;   // one follow-up after 20 min, then every 3 days
    }
    if (st.repliedAt && st.t && now - st.repliedAt < 3 * 864e5) return;         // they answered "not yet": ask again in 3 days
    if (st.waitUntil && now < st.waitUntil) return;
    var p = mgPickRole(R, 'accounts'); if (!p) return;
    var ask = st.step === 'claim' ? 'warranty job ' + lbl + ' is finished. Has the claim been sent to ' + co + '? Reply SENT, or send me the claim ref and amount if they\'re missing.'
      : st.step === 'chase' ? 'has ' + co + ' paid the warranty claim for ' + lbl + ' yet? Reply PAID, or tell me the latest.'
      : co + ' has paid for ' + lbl + '. Please refund the customer' + (j.name ? ' (' + j.name + ')' : '') + (amt ? ' £' + amt.toFixed(2) : '') + ' and reply REFUNDED.';
    var n = st.t && !st.repliedAt ? 2 : 1;
    var ok = R.say(p, '💷 ' + (n === 2 ? p.name + ', following up: ' : 'Hi ' + p.name + ', ') + ask, j, 'Aisha');
    R.items[k] = { step: st.step, since: st.since || now, t: now, wa: p.wa, to: p.name, n: n, lastAsk: now };
    mgAct(R, n === 1 ? 'chase' : 'chase2', j, p.name, mgT(R) + (ok ? 'Asked ' : 'Could not ask ') + p.name + ' — warranty ' + st.step + ': ' + lbl, null, null, 'Aisha');
  });
}

/* ---------- sign-off: simple edits by message ---------- */
// "labour 2 hours" / "labour to 1.5h" / "total £250" / "make it 250"
function mgParseEdit(t) {
  t = String(t || '').trim();
  var m = t.match(/\blabou?r\b\D{0,12}?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)?\b/i);
  if (m) return { labour: parseFloat(m[1]) };
  m = t.match(/\b(?:total|make it|price|charge)\b\D{0,10}?£?\s*(\d+(?:\.\d{1,2})?)\b/i);
  if (m) return { total: parseFloat(m[1]) };
  return null;
}
function mgEditQuote(R, j, edit, q, said) {
  var by = q.to || 'Logan', old = parseFloat(j.quote) || parseFloat(j.finalEst) || 0, vat = j.vatExempt ? 1 : 1.2, desc = '';
  var hrs = mgJobHours(j), labour = parseFloat(j.labourCost) || 0;
  if (edit.labour != null) {
    if (!hrs || !labour) { mgAct(R, 'note', j, by, by + ' asked for labour ' + edit.labour + ' h, but the job has no hourly labour lines — sent back to the estimator');
      return mgSignoffAnswer(R, j, false, said, by, said); }
    var rate = labour / hrs, newLabour = Math.round(rate * edit.labour * 100) / 100;
    var newTotal = Math.round((old + (newLabour - labour) * vat) * 100) / 100;
    desc = 'labour ' + hrs + ' h → ' + edit.labour + ' h (£' + labour.toFixed(2) + ' → £' + newLabour.toFixed(2) + '), total £' + old.toFixed(2) + ' → £' + newTotal.toFixed(2);
    edit.newTotal = newTotal; edit.newLabour = newLabour; edit.factor = edit.labour / hrs;
  } else {
    edit.newTotal = Math.round(edit.total * 100) / 100;
    desc = 'total £' + old.toFixed(2) + ' → £' + edit.newTotal.toFixed(2);
  }
  // 1 Dec 2026 (stress test): a typo by WhatsApp ("price £0", "labour 9999 hours") never reaches the quote
  var silly = !(edit.newTotal > 0) || (edit.labour != null && (edit.labour < 0.1 || edit.labour > 40)) ||
              edit.newTotal < 20 || edit.newTotal > 25000 || (old > 0 && (edit.newTotal < old * 0.2 || edit.newTotal > old * 5));
  if (silly) {
    var who = R.staff.filter(function (p) { return p.name === by; })[0] || R.logan;
    if (who) R.sayNow(who, '🧭 ' + mgVehLine(j) + ': "' + apOneLine(said, 80) + '" would make it ' + desc + ' — that looks wrong, so I haven\'t changed it. If it\'s right, change it in the CRM.', j);
    mgAct(R, 'note', j, by, by + ' asked for ' + desc + ' — refused as a likely typo');
    return;
  }
  if (!R.live) { mgAct(R, 'edit', j, by, '(test) ' + by + ' asked for ' + desc + ' — would change it and send it back for YES'); return; }
  var saved = apCasJob(j.id, function (x) {
    if (x.stage !== 'signoff') return null;
    if (edit.newLabour != null) {
      x.srtLines = (x.srtLines || []).map(function (l) { if (!l || l.fixed) return l; var c = parseFloat(l.charged != null ? l.charged : l.book) || 0; l.charged = Math.round(c * edit.factor * 100) / 100; return l; });
      x.labourCost = edit.newLabour;
    }
    x.quote = edit.newTotal; if (x.finalEst != null) x.finalEst = edit.newTotal;
    x.estimateDocs = (x.estimateDocs || []).map(function (d) { if (d && d.kith) d.stale = true; return d; });   // the PDF shows the old price
    x.log = (x.log || []).concat([{ t: apTs(), s: '✏️ ' + by + ' changed it on WhatsApp ("' + apOneLine(said, 60) + '"): ' + desc + ' — Joseph made the change' }]);
    return x;
  });
  if (!saved) return;
  R.jobsById[j.id] = saved;
  q.t = R.now;                                            // still open: the new figures need a YES
  var L = ['🧭 Changed ' + mgVehLine(saved) + ': ' + desc].concat(mgJobLines(saved, true));
  L.push('', 'Reply YES to approve and send it, or tell me another change.');
  R.say(R.logan, L.join('\n'), saved);
  mgAct(R, 'edit', saved, by, by + ' changed it: ' + desc + ' — sent back for YES');
}
// Approved but waiting for the estimate PDF → send the moment it's on the job
function mgPdfWaiters(R) {
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || j.stage !== 'signoff' || !j.approvedAwaitingPdf) return;
    var w = j.approvedAwaitingPdf;
    if (mgFreshEstDoc(j)) return mgSendQuote(R, j, w.by, w.said);
    var k = 'pdfwait:' + j.id, it = R.items[k] || {};
    if (!it.t) { R.items[k] = { t: R.now }; return; }
    if (R.now - it.t >= 60 * 60e3 && !it.told) {             // still no PDF after an hour → Logan
      it.told = R.now; R.items[k] = it;
      mgAlert(R, 'pdflate:' + j.id, '🧭 ' + mgVehLine(j) + ' was approved an hour ago but still has no estimate PDF, so the quote hasn\'t gone.', j);
    }
  });
}
// Safety work on a job being priced → Logan straight away (once per job)
function mgSafety(R) {
  R.jobs.forEach(function (j) {
    if (['intake', 'range', 'labour', 'parts', 'signoff', 'inprog', 'authwait'].indexOf(j.stage) < 0) return;
    if (R.now - mgStageSince(j) > 864e5) return;                  // new and recent jobs only — no flood when it first goes live
    var w = mgSafetyWords(j); if (!w) return;
    mgAlert(R, 'safety:' + j.id, '⚠️ Safety item on ' + mgVehLine(j) + ': ' + w + '\n' + apOneLine(j.work || '', 140) + '\n' + (MG_STAGE_NAME[j.stage] || j.stage) + ' · ' + (j.name || ''), j);
  });
}
// POs: no ETA → ask parts now; ETA after the booking, or overdue → Logan straight away
// 8 Dec 2026 (Logan: "more" — item 15, supplier chasing). Parts overdue (ETA passed, not arrived) or due tomorrow for a
// car booked tomorrow and not marked dispatched → Joseph emails the supplier from the garage's Google account (if the
// shared supplier list has their email), asking for an update, and tells the parts person + logs it on the job. Replies
// land in that inbox. Weekdays 09:00–16:00, at most once a day per PO and twice per PO in total. Suppliers with no email:
// the parts person is asked to ring them (phone from the list). Setting supplierChase: false turns it off.
// 8 Dec 2026 (Logan: "more" — item 18, supplier invoices). Every hour (weekdays 8–6) Aisha looks in the garage inbox for
// supplier invoice emails from the last 3 days (subject/body says invoice, has an attachment). She works out the supplier
// (sender vs the shared supplier list), the total and any PO number in the email, matches an open PO, and asks accounts:
// "FILE <n>" puts the invoice on that PO (total + link to the email) and marks it Accounts to pay; "FILE <n> <PO>" for
// a different PO; "SKIP <n>" ignores it. Nothing changes without FILE. Each email is looked at once.
var AI_INV_Q = 'newer_than:3d has:attachment (invoice OR invoices OR "tax invoice" OR "credit note" OR statement OR "your documents") -label:kith-inv-seen';
// 10 Dec 2026 (Logan: "I've made all the big suppliers send me their invoices at the end of each week / month … it needs to
// understand each email that comes through is an invoice"): any email with an attachment from a supplier on the list
// counts too, and a statement / batch email (several invoices in one PDF, or several PDFs) is read invoice by invoice.
var AI_ACCOUNTS_EMAIL = 'kithcarsacc@gmail.com';
function aiInvQuery(dir) {
  var doms = []; (dir || []).forEach(function (x) { var d = String(x.email || '').toLowerCase().split('@')[1]; if (d && !/gmail|hotmail|outlook|yahoo|icloud|btinternet/.test(d) && doms.indexOf(d) < 0) doms.push(d); });
  // 10 Dec (Logan): the accounts inbox kithcarsacc@gmail.com is where invoices come in — anything with an attachment sent
  // to it (it auto-forwards to the scripts' inbox; the To: stays the accounts address) counts as an invoice email
  var acc = 'to:' + AI_ACCOUNTS_EMAIL;
  return AI_INV_Q.replace(') -label', ' OR ' + acc + (doms.length ? ' OR from:(' + doms.slice(0, 40).join(' OR ') + ')' : '') + ') -label');
}
var AI_INV_BATCH_RE = /statement|weekly|monthly|invoices\b|documents|copy invoices|batch/i;
// Claude reads the PDFs and lists every invoice / credit note in them. Script property ANTHROPIC_API_KEY.
function aiReadInvoicePdfs(pdfs) {
  var key = apProp('ANTHROPIC_API_KEY'); if (!key || !pdfs.length) return null;
  var content = pdfs.map(function (b) { return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: Utilities.base64Encode(b.getBytes()) } }; });
  content.push({ type: 'text', text: 'These are supplier documents sent to KITH Cars (a garage). List EVERY separate invoice and credit note in them. Return ONLY JSON: {"supplier":"","invoices":[{"no":"","date":"YYYY-MM-DD","ref":"our order / PO / reference if shown","reg":"vehicle reg if shown","net":0.00,"vat":0.00,"total":0.00,"credit":false}]}. total = the invoice total INCLUDING VAT, in pounds; net and vat only if they are printed, otherwise null. A statement line with no separate invoice still counts. Never invent anything.' });
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, payload: JSON.stringify({ model: apProp('JOSEPH_MODEL', 'claude-sonnet-4-6'), max_tokens: 4000, temperature: 0, messages: [{ role: 'user', content: content }] }) });
  if (res.getResponseCode() >= 300) throw new Error('Anthropic ' + res.getResponseCode());
  var t = (JSON.parse(res.getContentText()).content || []).map(function (c) { return c.text || ''; }).join('');
  var a = t.indexOf('{'), z = t.lastIndexOf('}'); return JSON.parse(t.slice(a, z + 1));
}
function aiInvCheck(po, no, amt) {
  var nn = function (v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); };
  var have = (po.invoices || []).filter(function (v) { return no && nn(v.no) && nn(v.no) === nn(no); })[0];
  if (have) { var g = Math.abs(parseFloat(have.gross) || 0);
    return amt && g && Math.abs(g - amt) > 0.5 ? '⚠ Invoice ' + no + ' was scanned on this PO at £' + g.toFixed(2) + ' but the emailed copy says £' + amt.toFixed(2) + ' — check it.'
      : '✓ Same as the invoice already scanned on this PO' + (g ? ' (£' + g.toFixed(2) + ')' : '') + ' — already on this PO, nothing to file.'; }
  var est = (po.items || []).reduce(function (a, i) { return a + (parseFloat(i.price) || 0) * (parseInt(i.qty, 10) || 1); }, 0) * 1.2;
  if (!amt) return 'No total found on the email.';
  if (!est) return 'The PO has no prices to check against.';
  var d = amt - est; return Math.abs(d) <= 1 ? '✓ £' + amt.toFixed(2) + ' matches the PO (£' + est.toFixed(2) + ' inc VAT).'
    : '⚠ £' + amt.toFixed(2) + ' vs the PO\'s £' + est.toFixed(2) + ' inc VAT — £' + Math.abs(d).toFixed(2) + (d > 0 ? ' MORE' : ' less') + ' than ordered. Check before paying.';
}
function aiMatchPo(R, openPos, sup, inv) {
  var norm = function (x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var ref = norm(inv.ref), reg = norm(inv.reg);
  var mine = openPos.filter(function (p) { var a = norm(p.supplier), b = norm(sup); return !b || (a && (a.indexOf(b.slice(0, 5)) === 0 || b.indexOf(a.slice(0, 5)) === 0)); });
  var po = ref ? mine.filter(function (p) { var n = norm(p.num); return n.length >= 3 && ref.indexOf(n) >= 0; })[0] : null;
  if (!po && reg.length >= 5) po = mine.filter(function (p) { var j = p.jobId ? R.jobsById[p.jobId] : null; return j && norm(j.reg) === reg; })[0];
  if (!po && inv.total) { var near = mine.filter(function (p) { var est = (p.items || []).reduce(function (a, i) { return a + (parseFloat(i.price) || 0) * (parseInt(i.qty, 10) || 1); }, 0) * 1.2; return est && Math.abs(est - inv.total) / inv.total < 0.05; }); if (near.length === 1) po = near[0]; }
  return po || null;
}
function aiInvAmount(t) {
  var m = String(t || '').match(/(?:total(?:\s+due)?|amount\s+(?:due|payable)|balance\s+due|invoice\s+total|grand\s+total)[^£\d]{0,20}£?\s?(\d{1,3}(?:,\d{3})*(?:\.\d\d))/i);
  return m ? parseFloat(m[1].replace(/,/g, '')) : null;
}
// 29 Dec 2026 (Logan: "a reminder to all our suppliers — it's the end of the week, please can you send us all the PDFs of
// the invoices, so it can quickly come onto here and cross-check all the POs and SOs"). Friday 14:00–17:00, one email to each
// supplier / subcontractor we've ordered from in the last 30 days where an order still has NO invoice: it lists those orders
// and asks for the PDFs to the accounts inbox, which aiInvoiceMail reads. Nobody is emailed if everything is in, never twice
// in a week. No email on the supplier list → Logan gets the names. Setting invoiceAsk: false turns it off.
function aiDirAll(R) {
  return R._dirAll || (R._dirAll = (apSafe(function () { return (apGetRow('__directory__').data || {}).DIRECTORY || []; }, []) || []).filter(function (x) { return x && x.name && x.active !== false; }));
}
function aiNorm(x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function aiSameName(a, b) { a = aiNorm(a); b = aiNorm(b); return a.length >= 3 && b.length >= 3 && (a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0); }
function aiMissingInvoices(R) {
  var by = {}, cut = R.now - 30 * 864e5, add = function (name, line) { var k = aiNorm(name); if (!k) return; (by[k] = by[k] || { name: String(name).trim(), lines: [] }).lines.push(line); };
  var regOf = function (id, reg) { var j = id ? R.jobsById[id] : null; return reg || (j ? mgReg(j) : ''); };
  (R.pos || []).forEach(function (p) { if (!p || !p.id || /cancel|return/i.test(p.status || '') || (p.invoices || []).length || mgParseTs(p.createdAt) < cut) return;
    var r = regOf(p.jobId, ''); add(p.supplier, 'PO ' + (p.num || p.id) + (r ? ' · ' + r : '')); });
  (R.subs || []).forEach(function (s) { if (!s || !s.id || /cancel/i.test(s.status || '') || (s.invoices || []).length || Math.max(mgParseTs(s.createdAt), mgParseTs(s.date)) < cut) return;
    var r = regOf(s.jobId, s.reg); add(s.contractor, 'Order ' + (s.num || s.id) + (r ? ' · ' + r : '') + (s.work ? ' · ' + apOneLine(s.work, 50) : '')); });
  return Object.keys(by).map(function (k) { return by[k]; });
}
function aiInvoiceAsk(R) {
  if (R.S.invoiceAsk === false) return;
  var mins = mgLondonMins(R.now), day = apLondon(new Date(R.now), 'yyyy-MM-dd'), key = 'invask:' + day;
  if (apLondon(new Date(R.now), 'u') !== '5' || mins < 14 * 60 || mins >= 17 * 60 || R.items[key]) return;
  R.items[key] = R.now;
  var dir = aiDirAll(R), sent = [], none = [], failed = [], used = {};
  aiMissingInvoices(R).forEach(function (x) {
    var d = dir.filter(function (e) { return /@/.test(e.email || '') && aiSameName(e.name, x.name); })[0];
    if (!d) { none.push(x.name + ' (' + x.lines.length + ')'); return; }
    var to = String(d.email).trim(); if (used[to.toLowerCase()]) return; used[to.toLowerCase()] = 1;
    var ok = !R.live || !!apSafe(function () {
      MailApp.sendEmail(to, 'Invoices for this week please' + (d.account ? ' · account ' + d.account : '') + ' · KITH Cars',
        'Hi,\n\nWe\'re closing our books for the week. Please could you send us the PDF invoices for these orders, so we can check them and get them paid?\n\n' +
        x.lines.slice(0, 40).map(function (l) { return '• ' + l; }).join('\n') + '\n\nIf there are any other invoices or credit notes for us, please send those too. Reply to this email or send them to ' + AI_ACCOUNTS_EMAIL + '.\n\nIf you\'ve already sent them, thank you, and please ignore this.\n\nThanks,\nAisha, Accounts\nKITH Cars, Unit 1, Soho Mills, London Road, Hackbridge, SM6 7HN',
        { name: 'KITH Cars Accounts', replyTo: AI_ACCOUNTS_EMAIL }); return true; }, false);
    (ok ? sent : failed).push(x.name + ' (' + x.lines.length + ')');
  });
  if (!sent.length && !none.length && !failed.length) return;
  var text = '📨 Weekly invoice reminder:' + (sent.length ? '\n✓ Asked: ' + sent.join(', ') : '') + (failed.length ? '\n⚠ Email didn\'t go: ' + failed.join(', ') : '') +
    (none.length ? '\n❗ No email saved, so not asked: ' + none.join(', ') + '. Add their email on the supplier list.' : '') + '\n(The number is how many orders have no invoice yet.)';
  if (R.logan) R.sayNow(R.logan, text, null, 'Aisha');
  mgAct(R, 'note', null, 'accounts', mgT(R) + 'Asked ' + sent.length + ' suppliers for missing invoices', null, text, 'Aisha');
}
// Subcontractor invoices: the SO it belongs to, by order number, the car's reg, or the only open one at that price.
function aiSoGross(s) { var c = parseFloat(s.cost) || 0; return s.vatBasis === 'inc' || s.vatBasis === 'none' ? c : c * 1.2; }
function aiMatchSo(R, sup, inv) {
  var mine = (R.subs || []).filter(function (s) { return s && s.id && !/cancel/i.test(s.status || '') && aiSameName(s.contractor, sup); });
  if (!mine.length) return null;
  var ref = aiNorm(inv.ref), reg = aiNorm(inv.reg), open = mine.filter(function (s) { return !(s.invoices || []).length; });
  var hit = ref ? mine.filter(function (s) { var n = aiNorm(s.num); return n.length >= 3 && ref.indexOf(n) >= 0; }) : [];
  if (hit.length === 1) return hit[0];
  if (reg.length >= 5) { hit = open.filter(function (s) { var j = s.jobId ? R.jobsById[s.jobId] : null; return aiNorm(s.reg || (j ? mgReg(j) : '')) === reg; }); if (hit.length === 1) return hit[0]; }
  hit = inv.total ? open.filter(function (s) { var g = aiSoGross(s); return g && Math.abs(g - inv.total) < 0.5; }) : [];
  return hit.length === 1 ? hit[0] : null;
}
function aiSoCheck(s, amt) {
  var g = aiSoGross(s); if (!amt || !g) return ''; var d = amt - g;
  return Math.abs(d) <= 1 ? '✓ £' + amt.toFixed(2) + ' matches the SO.' : '⚠ £' + amt.toFixed(2) + ' vs the SO\'s £' + g.toFixed(2) + ' — £' + Math.abs(d).toFixed(2) + (d > 0 ? ' MORE' : ' less') + ' than agreed. Check before paying.';
}
// FILE also puts the invoice in Bills & Expenses (so the VAT and the reports have it), once per supplier + invoice number.
// Only when the net and VAT were printed and add up; otherwise Sudha is told to scan it. Returns 'added' | 'there' | 'scan'.
function aiBillFrom(rec, supplier, link, now) {
  var r2 = function (n) { return Math.round(n * 100) / 100; };
  if (!rec.no || !rec.amt || rec.net == null || rec.vat == null || Math.abs(r2(+rec.net + +rec.vat) - rec.amt) > 0.02) return 'scan';
  var id = 'INV-EM-' + aiNorm(supplier).slice(0, 24) + '-' + aiNorm(rec.no), have = apSb('kith_invs?select=id,data&data->>num=eq.' + encodeURIComponent(rec.no));
  if (!have || have.code >= 300 || !Array.isArray(have.data)) return 'scan';
  if (have.data.some(function (x) { return x.id === id || aiSameName((x.data || {}).supplier, supplier); })) return 'there';
  var bill = { id: id, num: rec.no, supplier: supplier, type: 'Supplier Invoice', cat: link.so ? 'Subcontractor' : /paint|colou?r/i.test(supplier) ? 'Paint & materials' : /tyre/i.test(supplier) ? 'Tyres' : 'Parts', date: rec.date || apLondon(new Date(rec.t), 'yyyy-MM-dd'), due: '',
    net: r2(+rec.net).toFixed(2), vat: r2(+rec.vat).toFixed(2), matchedPO: link.po || null, matchedSO: link.so || null, matchConf: 'high', source: 'email', emailLink: 'https://mail.google.com/mail/u/0/#all/' + rec.threadId, status: 'unpaid', createdAt: apTs(new Date(now)), createdBy: 'Aisha (email)' };
  var w = apSb('kith_invs', { method: 'post', prefer: 'resolution=ignore-duplicates,return=minimal', body: [{ id: id, data: bill, updated_at: new Date().toISOString() }] });
  return w && w.code < 300 ? 'added' : 'scan';
}
var AI_BILL_SAY = { added: ' In Bills & Expenses too.', there: ' It was already in Bills & Expenses.', scan: ' ⚠ Not added to Bills & Expenses (I couldn\'t read the VAT for certain) — please scan it there.' };
function aiInvoiceMail(R) {
  if (typeof GmailApp === 'undefined') return;
  var dow = apLondon(new Date(R.now), 'u'), mins = mgLondonMins(R.now), hr = apLondon(new Date(R.now), 'yyyy-MM-dd H');
  if (dow === '7' || mins < 8 * 60 || mins >= 18 * 60 || R.items['invmail:' + hr]) return;
  R.items['invmail:' + hr] = R.now;
  var seen = R.items.invSeen = R.items.invSeen || {}, q = R.items.invQ = R.items.invQ || [];
  Object.keys(seen).forEach(function (k) { if (R.now - seen[k] > 10 * 864e5) delete seen[k]; });
  var dir = aiDirAll(R), norm = aiNorm;                                                // 29 Dec: subcontractors too
  var openPos = R.pos.filter(function (po) { return po && po.id && !(po.pay && /to-pay|paid/.test(po.pay.state || '')) && !po.paid && po.status !== 'Cancelled'; });
  var label = apSafe(function () { return GmailApp.getUserLabelByName('kith-inv-seen') || GmailApp.createLabel('kith-inv-seen'); }, null);
  var threads = apSafe(function () { return GmailApp.search(aiInvQuery(dir), 0, 20); }, []) || [], found = [], batches = [];
  threads.forEach(function (th) {
    th.getMessages().forEach(function (m) {
      var id = m.getId(); if (seen[id] || R.now - m.getDate().getTime() > 3 * 864e5) return; seen[id] = R.now;
      var from = m.getFrom(), subj = m.getSubject(), body = String(m.getPlainBody() || '').slice(0, 6000), dom = (from.match(/@([\w.-]+)/) || [])[1] || '';
      if (/kithcars|llogkith/i.test(dom)) return;                                       // our own invoices going out
      var sup = dir.filter(function (x) { var e = String(x.email || '').toLowerCase(); return (e && dom && e.split('@')[1] === dom.toLowerCase()) || (norm(x.name).length >= 4 && norm(from + ' ' + subj).indexOf(norm(x.name)) >= 0); })[0];
      var pdfs = apSafe(function () { return (m.getAttachments ? m.getAttachments() : []).filter(function (a) { return /pdf/i.test(a.getContentType()) && a.getSize() < 8e6; }); }, []) || [];
      if (pdfs.length > 1 || (pdfs.length && AI_INV_BATCH_RE.test(subj + ' ' + body.slice(0, 400)))) {
        var read = apSafe(function () { return aiReadInvoicePdfs(pdfs.slice(0, 5)); }, null);
        var invs = read && Array.isArray(read.invoices) ? read.invoices.filter(function (x) { return x && (x.no || x.total); }).slice(0, 80) : [];
        if (invs.length > 1 || (invs.length === 1 && pdfs.length > 1)) {
          var supName = sup ? sup.name : (read.supplier || from.replace(/<.*>/, '').trim()).slice(0, 40), g = (R.items.invG = (R.items.invG || 0) + 1), recs = [];
          invs.forEach(function (iv) {
            var po2 = aiMatchPo(R, openPos, supName, iv), n2 = (R.items.invN = (R.items.invN || 0) + 1);
            var r2 = { n: n2, g: g, msgId: id, threadId: th.getId(), from: supName, subj: 'Invoice ' + apOneLine(iv.no || '?', 30) + (iv.date ? ' (' + iv.date + ')' : ''), amt: Number(iv.total) || null, sup: supName, poId: po2 ? po2.id : '', t: R.now, credit: !!iv.credit || Number(iv.total) < 0, reg: iv.reg || '', ref: iv.ref || '', no: iv.no || '', date: iv.date || '', net: iv.net, vat: iv.vat };
            if (!po2) { var so2 = aiMatchSo(R, supName, iv); if (so2) { r2.soId = so2.id; r2.check = aiSoCheck(so2, Math.abs(r2.amt || 0)); } }
            if (r2.amt && r2.amt < 0) r2.amt = -r2.amt;
            q.push(r2); recs.push(r2);
          });
          batches.push({ g: g, sup: supName, subj: apOneLine(subj, 80), recs: recs });
          return;
        }
      }
      // 10 Dec (Logan: GSF emails each invoice — "Invoice from GSF Invoice: 2131658031 Order Number: GX66ODV" — cross-check it
      // against the PO raised section): the PDF is read, the order number (often the car's reg) finds the PO, and the total is
      // checked against what's on the PO (a scanned invoice with the same number, or the PO's own lines).
      if (!sup) sup = dir.filter(function (x) { var w = norm(String(x.name).split(/\s+/)[0]); return w.length >= 3 && new RegExp('\\b' + w + '\\b', 'i').test(subj); })[0];
      var one = null;
      if (pdfs.length === 1) { var rd = apSafe(function () { return aiReadInvoicePdfs(pdfs); }, null); one = rd && Array.isArray(rd.invoices) && rd.invoices.length === 1 ? rd.invoices[0] : null; }
      var subjOrder = (subj.match(/order\s*(?:number|no\.?)\s*:?\s*([A-Z0-9-]{3,20})/i) || [])[1] || '', subjInv = (subj.match(/invoice\s*(?:number|no\.?)?\s*:\s*([A-Z0-9-]{3,20})/i) || [])[1] || '';
      var amt = aiInvAmount(subj + '\n' + body) || (one && Number(one.total) ? Math.abs(Number(one.total)) : null), text = subj + ' ' + body;
      var invNo = (one && one.no) || subjInv, refX = [subjOrder, one && one.ref].filter(Boolean).join(' '), regX = (one && one.reg) || (/^[A-Z]{2}\d{2}[A-Z]{3}$/i.test(subjOrder) ? subjOrder : '');
      var po = openPos.filter(function (p) { var n = String(p.num || '').trim(); return n.length >= 3 && new RegExp('\\b' + n.replace(/[^\w-]/g, '') + '\\b', 'i').test(text); })[0];
      if (!po && sup) { var cands = openPos.filter(function (p) { var a = norm(p.supplier), b = norm(sup.name); return a && b && (a.indexOf(b) === 0 || b.indexOf(a) === 0); });
        if (amt) { var near = cands.filter(function (p) { var est = (p.items || []).reduce(function (a, i) { return a + (parseFloat(i.price) || 0) * (parseInt(i.qty, 10) || 1); }, 0) * 1.2; return est && Math.abs(est - amt) / amt < 0.1; }); if (near.length === 1) po = near[0]; }
        else if (cands.length === 1) po = cands[0]; }
      if (refX || regX) { var pm = aiMatchPo(R, R.pos.filter(function (x) { return x && x.id && x.status !== 'Cancelled'; }), sup ? sup.name : '', { ref: refX, reg: regX, total: amt }); if (pm && (!po || pm.id !== po.id)) po = pm; }
      var n = (R.items.invN = (R.items.invN || 0) + 1);
      var rec = { n: n, msgId: id, threadId: th.getId(), from: from.replace(/<.*>/, '').trim().slice(0, 60), subj: apOneLine(subj, 80), amt: amt, sup: sup ? sup.name : '', poId: po ? po.id : '', t: R.now, credit: /credit note/i.test(subj) || !!(one && one.credit), no: invNo, check: po ? aiInvCheck(po, invNo, amt) : '', date: (one && one.date) || '', net: one ? one.net : null, vat: one ? one.vat : null };
      if (!po && sup) { var so = aiMatchSo(R, sup.name, { ref: text + ' ' + refX, reg: regX, total: amt }); if (so) { rec.soId = so.id; rec.check = aiSoCheck(so, amt); } }
      q.push(rec); found.push(rec);
    });
    if (label) apSafe(function () { th.addLabel(label); });
  });
  R.items.invQ = q.filter(function (x) { return R.now - x.t < 21 * 864e5 && !x.done; }).slice(-300);
  var toWho = function () { var seenP = {}; return [aiBankPerson(R), R.logan].concat(R.staff.filter(function (p) { return mgHas(p, 'accounts'); })).filter(function (p) { return p && p.wa && !seenP[p.wa] && (seenP[p.wa] = 1); }).slice(0, 2); };
  batches.forEach(function (b) {
    var tot = b.recs.reduce(function (a, x) { return a + (x.credit ? -1 : 1) * (x.amt || 0); }, 0), hit = b.recs.filter(function (x) { return x.poId || x.soId; }), miss = b.recs.filter(function (x) { return !x.poId && !x.soId; });
    var line = function (x) { var po = R.pos.filter(function (p) { return p.id === x.poId; })[0], so = x.soId ? R.subs.filter(function (q2) { return q2.id === x.soId; })[0] : null; if (so) return '#' + x.n + ' ' + x.subj.replace(/^Invoice /, '') + (x.amt ? ' £' + x.amt.toFixed(2) : '') + ' → SO ' + (so.num || so.id) + (/^⚠/.test(x.check || '') ? ' ' + x.check : ''); return '#' + x.n + ' ' + (x.credit ? 'CREDIT ' : '') + x.subj.replace(/^Invoice /, '') + (x.amt ? ' £' + x.amt.toFixed(2) : '') + (x.reg ? ' ' + x.reg : '') + (po ? ' → PO ' + (po.num || po.id) : x.ref ? ' (ref ' + x.ref + ')' : ''); };
    var text = '📄 ' + b.sup + ' — "' + b.subj + '": ' + b.recs.length + ' invoices, £' + tot.toFixed(2) + ' in total.\n' +
      (hit.length ? '\n✓ ' + hit.length + ' matched to ' + (hit.some(function (x) { return x.soId; }) ? 'POs / SOs' : 'POs') + ':\n' + hit.slice(0, 25).map(line).join('\n') + (hit.length > 25 ? '\n…and ' + (hit.length - 25) + ' more' : '') + '\nReply FILE ALL ' + b.g + ' to put them all on their POs (Accounts to pay).' : '') +
      (miss.length ? '\n\n? ' + miss.length + ' with no PO:\n' + miss.slice(0, 25).map(line).join('\n') + '\nFILE <n> <PO number> for each, or SKIP <n>.' : '');
    toWho().forEach(function (p) { R.sayNow(p, text, null, 'Aisha'); });
    mgAct(R, 'note', null, 'accounts', mgT(R) + 'Aisha read a ' + b.sup + ' batch: ' + b.recs.length + ' invoices', null, text, 'Aisha');
  });
  if (!found.length) return;
  var lines = found.map(function (x) { var po = x.poId ? R.pos.filter(function (p) { return p.id === x.poId; })[0] : null, j = po && po.jobId ? R.jobsById[po.jobId] : null;
    return '#' + x.n + ' ' + (x.credit ? 'CREDIT NOTE ' : '') + (x.sup || x.from) + (x.amt ? ' £' + x.amt.toFixed(2) : ' (no total found)') + ' — "' + x.subj + '"' +
      (x.soId ? '\n   → SO ' + ((R.subs.filter(function (q2) { return q2.id === x.soId; })[0] || {}).num || x.soId) + (x.check ? '\n   ' + x.check : '') + '\n   FILE ' + x.n + ' to put it on that SO.' : po ? '\n   → PO ' + (po.num || po.id) + (j ? ' for ' + mgVehLine(j) : '') + (x.check ? '\n   ' + x.check : '') + (/already on this PO/.test(x.check) ? '' : '\n   FILE ' + x.n + ' to put it on that PO.') : '\n   → no PO matched. FILE ' + x.n + ' <PO number>, or SKIP ' + x.n + '.'); });
  var text = '📄 Supplier ' + (found.length > 1 ? 'invoices' : 'invoice') + ' in the inbox:\n' + lines.join('\n') + '\nFiling marks the PO "Accounts to pay" with the invoice total.';
  toWho().forEach(function (p) { R.sayNow(p, text, null, 'Aisha'); });
  mgAct(R, 'note', null, 'accounts', mgT(R) + 'Aisha found ' + found.length + ' supplier invoice email' + (found.length > 1 ? 's' : ''), null, text, 'Aisha');
}
function aiFileCommand(R, p, text) {
  if (!p || !(mgHas(p, 'director') || mgHas(p, 'accounts') || mgHas(p, 'parts'))) return false;
  var all = String(text || '').trim().match(/^file\s+all\s+#?(\d{1,4})\s*$/i);
  if (all) {
    var grp = (R.items.invQ || []).filter(function (x) { return x.g === +all[1] && !x.done && (x.poId || x.soId); });
    if (!grp.length) { R.sayNow(p, '📄 Nothing matched left to file in batch ' + all[1] + '.', null, 'Aisha'); return true; }
    grp.forEach(function (x) { aiFileCommand(R, Object.assign({}, p, { _quiet: true }), 'FILE ' + x.n); });
    var left = (R.items.invQ || []).filter(function (x) { return x.g === +all[1] && !x.done; }).length;
    var scan = grp.filter(function (x) { return x.bill === 'scan' && !x.credit; }).length;
    R.sayNow(p, '✅ ' + grp.length + ' invoices filed on their ' + (grp.some(function (x) { return x.soId; }) ? 'POs / SOs' : 'POs') + ' — now "Accounts to pay".' + (scan ? ' ⚠ ' + scan + ' not added to Bills & Expenses (VAT not certain) — please scan them there.' : '') + (left ? ' ' + left + ' still need a PO (FILE <n> <PO>).' : ''), null, 'Aisha');
    return true;
  }
  var m = String(text || '').trim().match(/^(file|skip)\s+#?(\d{1,4})(?:\s+(?:po\s*)?([A-Za-z0-9-]{2,20}))?\s*$/i); if (!m) return false;
  var rec = (R.items.invQ || []).filter(function (x) { return x.n === +m[2]; })[0];
  if (!rec) { R.sayNow(p, '📄 I don\'t have invoice #' + m[2] + ' waiting.', null, 'Aisha'); return true; }
  if (/skip/i.test(m[1])) { rec.done = 'skipped by ' + p.name; R.sayNow(p, '📄 #' + rec.n + ' skipped.', null, 'Aisha'); return true; }
  // 29 Dec: a subcontractor's invoice goes on the SO
  var so = m[3] ? R.subs.filter(function (x) { return x && (String(x.num || '').toUpperCase() === m[3].toUpperCase() || String(x.id).toUpperCase() === m[3].toUpperCase()); })[0] : rec.soId ? R.subs.filter(function (x) { return x && x.id === rec.soId; })[0] : null;
  if (so) {
    var si = { no: rec.no || '', gross: rec.credit ? -(rec.amt || 0) : (rec.amt || 0), from: rec.from, subj: rec.subj, at: apTs(new Date(R.now)), by: p.name + ' (via Aisha)', link: 'https://mail.google.com/mail/u/0/#all/' + rec.threadId, email: true };
    if (R.live) { apCasRow('__subs__', function (d) { d = d || {}; d.subs = (d.subs || []).map(function (x) { if (x && x.id === so.id) x.invoices = (x.invoices || []).concat([si]); return x; }); return d; });
      if (!rec.credit) rec.bill = apSafe(function () { return aiBillFrom(rec, so.contractor || rec.sup || rec.from, { so: so.num || so.id }, R.now); }, 'scan'); }
    so.invoices = (so.invoices || []).concat([si]); rec.done = 'filed on SO ' + (so.num || so.id) + ' by ' + p.name;
    if (!p._quiet) R.sayNow(p, '✅ #' + rec.n + (rec.amt ? ' £' + rec.amt.toFixed(2) : '') + ' filed on SO ' + (so.num || so.id) + '.' + (AI_BILL_SAY[rec.bill] || ''), null, 'Aisha');
    mgAct(R, 'note', null, p.name, mgT(R) + 'Subcontractor invoice #' + rec.n + ' filed on SO ' + (so.num || so.id), null, null, 'Aisha');
    return true;
  }
  var po = m[3] ? R.pos.filter(function (x) { return x && (String(x.num || '').toUpperCase() === m[3].toUpperCase() || String(x.id).toUpperCase() === m[3].toUpperCase()); })[0] : R.pos.filter(function (x) { return x && x.id === rec.poId; })[0];
  if (!po) { R.sayNow(p, '📄 #' + rec.n + ': ' + (m[3] ? 'no PO ' + m[3] + '.' : 'which PO? Reply FILE ' + rec.n + ' <PO number>.'), null, 'Aisha'); return true; }
  var inv = { no: rec.no || '', gross: rec.credit ? -(rec.amt || 0) : (rec.amt || 0), from: rec.from, subj: rec.subj, at: apTs(new Date(R.now)), by: p.name + ' (via Aisha)', link: 'https://mail.google.com/mail/u/0/#all/' + rec.threadId, email: true };
  if (R.live) apCasRow('__pos__', function (d) { d = d || {}; d.pos = (d.pos || []).map(function (x) { if (!x || x.id !== po.id) return x;
    x.invoices = (x.invoices || []).concat([inv]); if (!rec.credit) x.pay = Object.assign({}, x.pay || {}, { state: x.pay && x.pay.state === 'paid' ? 'paid' : 'to-pay', at: apTs(), by: p.name });
    if (rec.credit) x.creditReceived = x.creditReceived || apTs(); return x; }); return d; });
  if (R.live && !rec.credit) rec.bill = apSafe(function () { return aiBillFrom(rec, po.supplier || rec.sup || rec.from, { po: po.num || po.id }, R.now); }, 'scan');
  rec.done = 'filed on ' + (po.num || po.id) + ' by ' + p.name; po.invoices = (po.invoices || []).concat([inv]);
  if (!p._quiet) R.sayNow(p, '✅ #' + rec.n + (rec.amt ? ' £' + rec.amt.toFixed(2) : '') + ' filed on PO ' + (po.num || po.id) + (rec.credit ? ' as a credit.' : ' — now "Accounts to pay".' + (AI_BILL_SAY[rec.bill] || '')), null, 'Aisha');
  mgAct(R, 'note', null, p.name, mgT(R) + 'Supplier invoice #' + rec.n + ' filed on PO ' + (po.num || po.id), null, null, 'Aisha');
  return true;
}
function mgSupplierDir(R) {
  if (R._dir) return R._dir;
  var d = apSafe(function () { return (apGetRow('__directory__').data || {}).DIRECTORY || []; }, []) || [];
  R._dir = d.filter(function (x) { return x && x.name && x.active !== false && (x.type === 'supplier' || x.type === 'both'); });
  return R._dir;
}
function mgSupplierChase(R) {
  if (R.S.supplierChase === false) return;
  var dow = apLondon(new Date(R.now), 'u'), mins = mgLondonMins(R.now); if (dow === '6' || dow === '7' || mins < 9 * 60 || mins >= 16 * 60) return;
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), tomorrow = apLondon(new Date(R.now + 864e5), 'yyyy-MM-dd');
  var due = R.pos.filter(function (po) {
    if (!po || !po.id || !po.jobId || !po.eta || /cancel|arriv|receiv|deliver|fitted|return|collected|dispatch/i.test(po.status || '') || po.received || po.arrivedAt) return false;
    var j = R.jobsById[po.jobId]; if (!j || ['booked', 'po', 'raised', 'checkin', 'inprog'].indexOf(j.stage) < 0) return false;
    var eta = String(po.eta).slice(0, 10), st = R.items['supch:' + po.id] || { n: 0 };
    if (st.n >= 2 || st.day === today) return false;
    return eta < today || (eta === today && mins >= 14 * 60) || (eta >= tomorrow && j.bookedFor && j.bookedFor <= tomorrow);
  });
  if (!due.length) return;
  var dir = mgSupplierDir(R), norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  due.slice(0, 5).forEach(function (po) {
    var j = R.jobsById[po.jobId], sup = dir.filter(function (x) { var a = norm(x.name), b = norm(po.supplier); return a && b && (a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0); })[0] || {};
    var eta = String(po.eta).slice(0, 10), st = R.items['supch:' + po.id] || { n: 0 }, lbl = 'PO ' + (po.num || po.id) + ' (' + (po.supplier || '?') + ') for ' + mgVehLine(j);
    var items = (po.items || po.lines || po.parts || []).map(function (x) { return x && (x.name || x.desc || x.part || x.partNo) ? [x.qty ? x.qty + ' ×' : '', x.name || x.desc || x.part, x.partNo ? '(' + x.partNo + ')' : ''].filter(Boolean).join(' ') : ''; }).filter(Boolean);
    var email = /@/.test(sup.email || '') ? String(sup.email).trim() : '', sent = false;
    if (email && R.live) sent = !!apSafe(function () {
      MailApp.sendEmail(email, 'Order update please — ' + (po.num ? 'PO ' + po.num + ' · ' : '') + (sup.account ? 'account ' + sup.account + ' · ' : '') + 'KITH Cars',
        'Hi,\n\nCould you give us an update on our order' + (po.num ? ' ' + po.num : '') + (po.orderRef ? ' (your ref ' + po.orderRef + ')' : '') + '? ' +
        (eta < today ? 'It was due on ' + eta + ' and hasn\'t arrived yet.' : 'It\'s due ' + eta + ' and the car it\'s for is booked in ' + (j.bookedFor === today ? 'today' : 'tomorrow') + '.') +
        (items.length ? '\n\n' + items.slice(0, 10).join('\n') : '') + '\n\nA reply with the delivery date (or tracking) is all we need.\n\nThanks,\nJoseph — KITH Cars\nUnit 1, Soho Mills, London Road, Hackbridge, SM6 7HN', { name: 'KITH Cars' });
      return true; }, false);
    else if (email) sent = true;                                  // test mode
    R.items['supch:' + po.id] = { n: st.n + 1, day: today, t: R.now, email: sent ? email : '' };
    var p = mgPick(R.staff.filter(function (x) { return mgHas(x, 'parts') && (!j.partsBy || x.name.toLowerCase() === String(j.partsBy).toLowerCase()); }), R.now, 'parts') || mgPickRole(R, 'parts');
    if (p) R.say(p, '🧭 ' + p.name + ', ' + lbl + (eta < today ? ' was due ' + eta + ' and isn\'t in.' : ' is due ' + eta + ' and the car is booked ' + j.bookedFor + '.') +
      (sent ? ' I\'ve emailed ' + (po.supplier || 'the supplier') + ' for an update — put the new ETA on the PO when they reply.' : ' ' + (po.supplier || 'The supplier') + ' has no email on the supplier list' + (sup.phone ? ' — please ring them on ' + sup.phone : ' — please ring them') + ' and put the new ETA on the PO.'), j);
    mgAct(R, 'chase', j, po.supplier || 'supplier', mgT(R) + (sent ? 'Emailed ' + (po.supplier || 'the supplier') + ' to chase ' : 'Asked parts to ring the supplier about ') + lbl, null, null, 'Joseph');
    if (R.live) apCasJob(j.id, function (x) { x.log = (x.log || []).concat([{ t: apTs(), s: '📦 ' + (sent ? 'Joseph emailed ' + (po.supplier || 'the supplier') + ' (' + email + ')' : 'Parts asked to ring ' + (po.supplier || 'the supplier')) + ' to chase ' + (po.num ? 'PO ' + po.num : 'the parts') + ' (ETA ' + eta + ')' }]); return x; });
  });
}
function mgPoChecks(R) {
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd');
  R.pos.forEach(function (po) {
    if (!po || !po.id || !po.jobId || /cancel|arriv|receiv|deliver|fitted|return|collected/i.test(po.status || '') || po.received || po.arrivedAt) return;
    var j = R.jobsById[po.jobId]; if (!j || ['booked', 'po', 'raised', 'checkin', 'inprog'].indexOf(j.stage) < 0) return;
    var lbl = 'PO ' + (po.num || po.id) + ' (' + (po.supplier || '?') + ') for ' + mgVehLine(j);
    if (!po.eta) {
      var k = 'eta:' + po.id; if (R.items[k]) return;
      var p = mgPick(R.staff.filter(function (x) { return mgHas(x, 'parts') && (!j.partsBy || x.name.toLowerCase() === String(j.partsBy).toLowerCase()); }), R.now, 'parts') || mgPickRole(R, 'parts');
      if (!p) return;
      var ok = R.say(p, '🧭 ' + p.name + ', ' + lbl + ' has no ETA. When are the parts arriving? Please put the ETA on the PO.', j);
      R.items[k] = { t: R.now, to: p.name };
      mgAct(R, 'chase', j, p.name, mgT(R) + (ok ? 'Asked ' : 'Could not ask ') + p.name + ' for the ETA on ' + lbl);
      return;
    }
    var eta = String(po.eta).slice(0, 10), booked = j.bookedFor || '';
    if (booked && eta > booked) mgAlert(R, 'late:' + po.id + ':' + eta, '🔴 Parts late: ' + lbl + ' — ETA ' + eta + ', but the car is booked for ' + booked + '. The booking needs moving or the parts chasing.', j);
    else if (eta < today) mgAlert(R, 'late:' + po.id + ':' + eta, '🔴 Parts overdue: ' + lbl + ' — ETA was ' + eta + ' and they haven\'t been booked in.' + (booked ? ' Car booked for ' + booked + '.' : ''), j);
  });
}
// Booked mechanical labour per day against capacity (24 h)
function mgDayHours(R) {
  var by = {};
  R.jobs.forEach(function (j) {
    if (!j.bookedFor || ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait'].indexOf(j.stage) < 0) return;
    if (/body/i.test(String(j.jobType || j.type || j.division || ''))) return;          // bodywork has its own diary
    by[j.bookedFor] = (by[j.bookedFor] || 0) + mgJobHours(j);
  });
  return by;
}
function mgCapacity(R) {
  var cap = parseFloat(R.S.capacityHours) || 24, today = apLondon(new Date(R.now), 'yyyy-MM-dd'), by = mgDayHours(R);
  Object.keys(by).forEach(function (d) {
    if (d < today || by[d] <= cap) return;
    mgAlert(R, 'cap:' + d + ':' + Math.round(by[d]), '📅 ' + d + ' is over capacity: ' + Math.round(by[d] * 10) / 10 + ' labour hours booked (limit ' + cap + ' h). Move something, or tell Sarah not to book more that day.');
  });
}
// No-show: Sarah asks 30 min after their time; no answer in 2 h → she offers a new slot
function mgNoShows(R) {
  var now = R.now, today = apLondon(new Date(now), 'yyyy-MM-dd');
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || j.stage !== 'booked' || j.bookedFor !== today || j.arrivedAt) return;
    var due = mgBookedDue(j, now); if (!due) return;
    var k = 'ns:' + j.id + ':' + today, it = R.items[k] || {};
    if (!it.t && now - due >= (parseFloat(R.S.noShowMin) || 30) * 60e3) {
      var hm = apOnWayTime(j, today);
      if (mgCustomer(R, j, 'noshow', 'Hi ' + apFirst(j.name) + ', we had your ' + apVeh(j) + ' booked in with us at ' + apNiceTime(hm) + ' today and haven\'t seen you yet. Are you still coming in? Just reply and let us know.', 'no-show at ' + hm)) {
        R.items[k] = { t: now };
      }
      return;
    }
    if (it.t && !it.offered && now - it.t >= 2 * 3600e3) {
      var l = R.leadsByPhone[apJobNumber(j)], answered = l && (l.messages || []).some(function (m) { return m && m.dir === 'in' && m.t > it.t; });
      it.offered = now; R.items[k] = it;
      if (!answered) mgCustomer(R, j, 'rebook', 'Hi ' + apFirst(j.name) + ', no problem if today didn\'t work out. Would you like to rebook your ' + apVeh(j) + '? Reply with a day that suits you and we\'ll get you booked in.', 'no answer to the no-show message — offered a new slot');
    }
  });
}
// While the car is in: an update every 3 h (and at least one on a shorter job), garage hours only
function mgProgress(R) {
  if (!mgOpen(R.now)) return;
  var every = (parseFloat(R.S.progressEveryH) || 3) * 3600e3;
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || j.stage !== 'inprog') return;
    var since = mgStageSince(j); if (!since) return;
    var k = 'pu:' + j.id + ':' + since, it = R.items[k] || { n: 0 };
    var hrs = mgJobHours(j), first = Math.min(every, hrs ? hrs * 3600e3 / 2 : every);
    var dueAt = it.n ? it.t + every : since + first;
    if (R.now < dueAt) return;
    if (mgCustomer(R, j, 'progress', 'Hi ' + apFirst(j.name) + ', a quick update on your ' + apVeh(j) + ': the work is under way. We\'ll message you as soon as it\'s ready to collect.', 'progress update ' + (it.n + 1))) {
      R.items[k] = { n: it.n + 1, t: R.now };
    }
  });
}
// Ready but not collected: reminder after the grace day, then a daily reminder with parking
function mgCollection(R) {
  if (!mgOpen(R.now) || mgLondonMins(R.now) < 10 * 60) return;
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), grace = (parseFloat(R.S.collectGraceDays) || 1) * 864e5, fee = parseFloat(R.S.parkingPerHour) || 5;
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || ['done', 'accounts', 'receivable'].indexOf(j.stage) < 0 || j.collectedAt || !j.readyMsgSent) return;
    var ready = mgParseTs(j.readyMsgSent); if (!ready || R.now - ready < grace) return;
    var k = 'col:' + j.id + ':' + today; if (R.items[k]) return;
    // 11 Dec 2026 (Logan): storage £5 an hour, from 24 hours after the customer was told — every started hour counts
    var from = mgNiceDate(ready + grace) + ' ' + apLondon(new Date(ready + grace), 'HH:mm'), hrs = Math.ceil((R.now - ready - grace) / 3600e3), owed = hrs * fee;
    var txt = 'Hi ' + apFirst(j.name) + ', your ' + apVeh(j) + ' is ready and waiting for you. Please collect it as soon as you can. Storage of £' + fee + ' an hour applies from ' + from +
      (hrs >= 1 ? ' (£' + owed + ' so far)' : '') + '. Reply if you need to arrange a time.';
    if (mgCustomer(R, j, 'collect', txt, 'collection reminder' + (hrs >= 1 ? ', £' + owed + ' storage so far' : ''))) { R.items[k] = { t: R.now };
      if (R.live && hrs >= 1) apCasJob(j.id, function (x) { x.storageOwed = owed; x.storageFrom = ready + grace; return x; }); }
  });
}
// ── Payment answers (5 Dec 2026) ─────────────────────────────────────────────────────────────────────────────
// Recorded on the job: payStatus Paid | Part paid | Payment plan | Not paid | Disputed, payMethod, payments[] {amt,
// method, at, by}, payBalance, payPromise (yyyy-MM-dd they said they'd pay by), payPlan (what was agreed), payNotes[].
var AI_METHODS = [[/\bcash\b/i, 'Cash'], [/\b(card|sumup|terminal|debit|credit card|amex|visa)\b/i, 'Card'], [/\b(bank|transfer|bacs|bt|revolut|metro|faster payment)\b/i, 'Bank transfer'],
  [/\b(link|stripe|online|paypal)\b/i, 'Payment link'], [/\bfinance\b/i, 'Finance'], [/\bcheque\b/i, 'Cheque'], [/\b(insurer|insurance)\b/i, 'Insurer']];
function aiMethod(t) { for (var i = 0; i < AI_METHODS.length; i++) if (AI_METHODS[i][0].test(t)) return AI_METHODS[i][1]; return ''; }
function aiTotal(j) { return parseFloat(j.quote) || parseFloat(j.finalEst) || 0; }
// 7 Dec 2026: the CRM and the Stripe webhook save a payment as {amount}, Aisha saved {amt} — so the CRM showed her
// payments as £0. Aisha now writes both and every total reads either.
function aiPayAmt(p) { return p ? (parseFloat(p.amount != null ? p.amount : p.amt) || 0) : 0; }
function aiPayTime(p) { return p ? (p.ts || mgParseTs(p.at)) : 0; }
function aiPaidSoFar(j) { return (j.payments || []).reduce(function (a, p) { return a + aiPayAmt(p); }, 0); }
function aiBalance(j) { var t = aiTotal(j); return t ? Math.max(0, Math.round((t - aiPaidSoFar(j)) * 100) / 100) : 0; }
function aiPayQuestion(j) {
  if (j.payAsk === 'method' && /^paid/i.test(j.payStatus || '')) return 'paid — how did they pay: cash, card, bank transfer or link?';
  var bal = aiBalance(j), tot = aiTotal(j), pre = aiPaidSoFar(j) ? ' (£' + aiPaidSoFar(j).toFixed(2) + ' paid so far, £' + bal.toFixed(2) + ' left)' : tot ? ' (£' + tot.toFixed(2) + ')' : '';
  if (/plan/i.test(j.payStatus || '')) return 'payment plan check' + pre + ' — is it on track? Reply e.g. "£100 came in cash", "missed this week" or "all paid".';
  return 'has the customer paid' + pre + '? Just reply:\n• paid — cash / card / bank transfer / link\n• part paid £… (and when the rest is due)\n• payment plan (how much, how often)\n• not paid (and when they say they\'ll pay)';
}
function aiPayChaseDue(j) {
  if (j.payAsk === 'method' && /^paid/i.test(j.payStatus || '')) return true;          // still need how they paid
  if (/disputed/i.test(j.payStatus || '')) return false;                                   // Logan's dealing with it
  var today = apLondon(new Date((MG_R && MG_R.now) || Date.now()), 'yyyy-MM-dd');
  if (j.payPromise && j.payPromise > today) return false;                                  // they said they'd pay on a later day
  return true;
}
function aiWhen(t, now) {
  var D = 864e5, s = String(t).toLowerCase(), dow = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  var ymd = function (ms) { return apLondon(new Date(ms), 'yyyy-MM-dd'); };
  if (/\btoday|tonight|later\b/.test(s)) return ymd(now);
  if (/\btomorrow|tmrw|tmr\b/.test(s)) return ymd(now + D);
  if (/\bnext week\b/.test(s)) return ymd(now + 7 * D);
  if (/\b(end of (the )?month|month end)\b/.test(s)) { var d = new Date(now); return ymd(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)); }
  if (/\b(payday|pay day)\b/.test(s)) return ymd(now + 7 * D);
  for (var i = 0; i < 7; i++) { if (new RegExp('\\b' + dow[i].slice(0, 3) + '(' + dow[i].slice(3) + ')?\\b').test(s)) {
    var cur = parseInt(apLondon(new Date(now), 'u'), 10) % 7, add = (i - cur + 7) % 7 || 7; return ymd(now + add * D); } }
  var m = s.match(/\b(\d{1,2})(st|nd|rd|th)\b|\bon the (\d{1,2})\b|\b(\d{1,2})\/(\d{1,2})\b/);
  if (m) { var dd = parseInt(m[1] || m[3] || m[4], 10), base = new Date(now), mo = m[5] ? parseInt(m[5], 10) - 1 : base.getUTCMonth(), y = base.getUTCFullYear();
    var ms = Date.UTC(y, mo, dd, 12); if (ms < now - D) ms = m[5] ? Date.UTC(y + 1, mo, dd, 12) : Date.UTC(y, mo + 1, dd, 12); return ymd(ms); }
  return '';
}
function aiMoney(t) {
  var m = String(t).match(/£\s*(\d{1,6}(?:\.\d{1,2})?)|\b(\d{1,6}(?:\.\d{1,2})?)\s*(?:quid|pounds?|gbp)\b|\b(?:paid|part paid|gave|sent|deposit(?: of)?|transferred|came in|in)\s+(\d{1,6}(?:\.\d{1,2})?)\b/i);
  return m ? parseFloat(m[1] || m[2] || m[3]) : 0;
}
// Returns a patch (with .receipt and maybe .ask) or null if it isn't a payment answer.
function aiPayAnswer(R, j, text, by) {
  var t = String(text || '').trim(), s = t.toLowerCase(), now = R.now, at = apTs(new Date(now)), asked = j.payAsk || '';
  var method = aiMethod(s), amt = aiMoney(s), when = aiWhen(s, now), tot = aiTotal(j), bal = aiBalance(j);
  var gbp = function (n) { return '£' + (Math.round(n * 100) / 100).toFixed(2); };
  var kind = '', short = s.split(/\s+/).length <= 6;
  if (short && asked === 'method' && method && !/\b(not|part|plan|half)\b/.test(s)) kind = 'method';
  else if (short && asked === 'when' && when && !/\b(paid|plan)\b/.test(s)) kind = 'when';
  else if (asked === 'part' && amt && !/\b(plan)\b/.test(s)) kind = 'part';
  if (kind) {}
  else if (/\b(disput\w*|complain\w*|not happy|unhappy|won'?t pay|refus\w*|arguing|chargeback)\b/.test(s)) kind = 'dispute';
  else if (/\b(payment plan|plan|instal+ments?|monthly|weekly|every (week|month|fortnight)|split (it|the|into))\b/.test(s)) kind = 'plan';
  else if (/\b(not (yet )?paid|not yet|hasn'?t paid|haven'?t paid|unpaid|nothing (yet|in)|no payment|no money|not received|chasing)\b|^(no|nope|nah)\b/.test(s)) kind = amt ? 'part' : 'not';
  else if (/\b(part(ly|ial(ly)?)?[ -]?paid|part payment|half|deposit|some of it|balance|the rest|rest (on|by|next|tomorrow|friday|monday))\b/.test(s) || (amt && tot && amt < bal - 0.5 && /\b(paid|in|gave|sent|transferred|came)\b/.test(s))) kind = 'part';
  else if (/\b(paid|yes|yeah|yep|yh|cleared|settled|in the bank|received|money'?s in|all done|sorted)\b/.test(s) || (method && /\b(paid|by|via|on)\b/.test(s))) kind = 'paid';
  else if (asked === 'method' && method) kind = 'method';
  else if (asked === 'when' && when) kind = 'when';
  else if (asked === 'part' && amt) kind = 'part';
  else if (asked === 'plan' && (amt || when)) kind = 'plan';
  if (!kind) return null;
  if (kind === 'part' && amt && tot && amt >= bal - 0.5) kind = 'paid';                     // "paid £250" on a £250 job is paid
  var P = { ask: '', receipt: '', set: {} }, pay = null, note = by + ': "' + apOneLine(t, 140) + '"';
  if (kind === 'paid' || kind === 'method') {
    var a = kind === 'method' ? 0 : (amt || bal || tot);
    if (kind === 'paid' && a) pay = { amt: a, amount: a, method: method, at: at, ts: R.now, by: by };
    if (kind === 'method') { P.set.payMethodFix = method; }
    if (kind === 'method' && /part paid/i.test(j.payStatus || '')) {
      P.receipt = '💷 Recorded: ' + method.toLowerCase() + '.'; if (!j.payPromise) { P.ask = 'When is the rest due?'; P.set.payAsk = 'when'; } else P.set.payAsk = '';
      kind = 'methodpart';
    } else { P.set.payStatus = 'Paid'; P.set.paid = true; if (method) P.set.payMethod = method; }
    if (kind !== 'methodpart') P.receipt = '💷 Recorded: ' + mgVehLine(j) + ' — paid' + (a ? ' ' + gbp(a) : '') + (method ? ' by ' + method.toLowerCase() : '') + (method || j.payMethod ? '. Moved to Review — no more reminders.' : '. No more reminders.');
    if (kind === 'methodpart') {}
    else if (!method && !j.payMethod) { P.ask = 'How did they pay — cash, card, bank transfer or link?'; P.set.payAsk = 'method'; } else P.set.payAsk = '';
  } else if (kind === 'part') {
    if (!amt) { P.ask = 'How much came in' + (method ? '' : ' (cash, card or bank?)') + ', and when is the rest due?'; P.set.payAsk = 'part'; P.receipt = '💷 Noted part payment on ' + mgVehLine(j) + '.'; P.set.payStatus = 'Part paid'; }
    else {
      pay = { amt: amt, method: method, at: at, by: by }; var left = Math.max(0, bal - amt);
      P.set.payStatus = 'Part paid'; if (when) P.set.payPromise = when;
      P.receipt = '💷 Recorded: ' + gbp(amt) + (method ? ' by ' + method.toLowerCase() : '') + ' on ' + mgVehLine(j) + (tot ? ' — ' + gbp(left) + ' left' : '') + (when ? ', rest due ' + apLondon(new Date(Date.parse(when + 'T12:00:00Z')), 'EEE d MMM') : '') + '.';
      if (!method) { P.ask = 'Was that cash, card or bank transfer?'; P.set.payAsk = 'method'; }
      else if (!when) { P.ask = 'When is the rest due?'; P.set.payAsk = 'when'; } else P.set.payAsk = '';
    }
  } else if (kind === 'plan') {
    P.set.payStatus = 'Payment plan'; P.set.payPlan = apOneLine(t, 200); if (when) P.set.payPromise = when;
    if (amt && /\b(came in|paid|received|in)\b/.test(s) && asked !== 'plan') pay = { amt: amt, method: method, at: at, by: by };
    P.receipt = '💷 Recorded a payment plan on ' + mgVehLine(j) + ': "' + apOneLine(t, 100) + '". Sarah won\'t send reminders; I\'ll check with you weekly.';
    if (!amt || !(/\b(week|month|fortnight|friday|monday|tuesday|wednesday|thursday|saturday|sunday|daily|each|every)\b/.test(s) || when)) { P.ask = 'How much each time, how often, and when is the first payment?'; P.set.payAsk = 'plan'; } else P.set.payAsk = '';
  } else if (kind === 'when' && /part paid/i.test(j.payStatus || '')) {
    P.set.payPromise = when; P.set.payAsk = '';
    P.receipt = '💷 Recorded: the rest on ' + mgVehLine(j) + (tot ? ' (' + gbp(bal) + ')' : '') + ' is due ' + apLondon(new Date(Date.parse(when + 'T12:00:00Z')), 'EEE d MMM') + '. No reminders till then.';
  } else if (kind === 'not' || kind === 'when') {
    P.set.payStatus = 'Not paid'; if (when) P.set.payPromise = when;
    P.receipt = '💷 Recorded: ' + mgVehLine(j) + ' not paid yet' + (when ? ' — they say by ' + apLondon(new Date(Date.parse(when + 'T12:00:00Z')), 'EEE d MMM') + '. No reminders till then.' : '. Sarah will send a friendly reminder.');
    if (!when && kind === 'not') { P.ask = 'Did they say when they\'ll pay?'; P.set.payAsk = 'when'; } else P.set.payAsk = '';
  } else if (kind === 'dispute') {
    P.set.payStatus = 'Disputed'; P.set.payAsk = '';
    P.receipt = '💷 Recorded: ' + mgVehLine(j) + ' — payment disputed. Reminders stopped and Logan told.';
    if (R.logan && R.logan.wa && R.logan.name !== by) R.sayNow(R.logan, '⚠️ Payment disputed on ' + mgVehLine(j) + ' (' + (j.name || 'customer') + (tot ? ', ' + gbp(tot) : '') + ') — ' + note, j, 'Aisha');
  }
  var fullyPaid = P.set.payStatus === 'Paid' || (pay && tot && aiPaidSoFar(j) + pay.amt >= tot - 0.5);
  var holdMove = P.set.payAsk === 'method';                                   // keep it in Receivable until we know how they paid
  if (fullyPaid) { P.set.payStatus = 'Paid'; P.set.paid = true; }
  mgAct(R, 'note', j, by, mgT(R) + 'Payment: ' + P.receipt.replace(/^💷 /, ''), null, null, 'Aisha');
  var apply = function (x) {
    Object.keys(P.set).forEach(function (k) { if (k !== 'payMethodFix') x[k] = P.set[k]; });
    if (P.set.payMethodFix) { x.payMethod = P.set.payMethodFix; var lp = (x.payments || []).slice(-1)[0]; if (lp && !lp.method) lp.method = P.set.payMethodFix; }
    if (pay) x.payments = (x.payments || []).concat([pay]);
    x.payStatusAt = now; x.payNotes = (x.payNotes || []).concat([{ at: at, by: by, s: apOneLine(t, 200) }]).slice(-20);
    if (fullyPaid) { x.paidAt = x.paidAt || at; x.payBalance = 0; if (!holdMove && ['accounts', 'receivable', 'done'].indexOf(x.stage) >= 0) { x.stage = 'review'; x.stageAt = now; } }
    else if (aiTotal(x)) x.payBalance = aiBalance(x);
  };
  // keep this run's view in step (reminders / summary later in the same run)
  var st0 = j.stage, sa0 = j.stageAt; apply(j); j.stage = st0; j.stageAt = sa0;   // in-run view; mgJob saves only if the stage is unchanged
  var fn = function (x) { apply(x); }; fn.receipt = P.receipt; fn.ask = P.ask;
  return fn;
}

// 14 Dec 2026 (Logan, screenshot of Aisha asking "has the customer paid?" one job at a time: "how am I supposed to
// message each message individually"). Aisha now asks about unpaid jobs as ONE numbered list (10:00 and 15:00), and
// takes one reply for all of them: "1 cash, 2 card, 3 not paid friday, 4 part £50 cash" — or "all paid card".
// The one-job-at-a-time "has the customer paid?" chase is off while this is on (setting payList: false turns it back).
var AI_PAYLIST_AT = ['10:00', '15:00'], AI_PAYLIST_MAX = 15;
function aiPayListOn(R) { return !!(R && R.S && R.S.payList !== false); }
function aiPayListPerson(R) { return mgAishaTo(R, { agent: 'Aisha' }) || aiBankPerson(R); }
function aiPayList(R) {
  if (!aiPayListOn(R) || !mgOpen(R.now)) return;
  var mins = mgLondonMins(R.now), slot = null;
  AI_PAYLIST_AT.forEach(function (t) { var m = mgMins(t); if (mins >= m && mins < m + 120) slot = t; });
  if (!slot) return;
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), key = 'paylist:' + today + ' ' + slot;
  if (R.items[key]) return;
  var to = aiPayListPerson(R); if (!to || !to.wa) return;
  var js = [];
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id] || j0;
    if (j.stage !== 'receivable' || mgOwnCompany(j)) return;
    if ((j.paid || /^paid/i.test(String(j.payStatus || ''))) && j.payAsk !== 'method') return;
    if (/disputed/i.test(j.payStatus || '') || !aiPayChaseDue(j)) return;
    js.push(j);
  });
  R.items[key] = { t: R.now, n: js.length };
  if (!js.length) return;
  js.sort(function (a, b) { return (mgStageSince(b) || 0) - (mgStageSince(a) || 0); });   // newest first
  var show = js.slice(0, AI_PAYLIST_MAX);
  var lines = show.map(function (j, i) {
    var bal = aiBalance(j), tot = aiTotal(j), amt = aiPaidSoFar(j) ? bal : tot;
    var extra = j.payAsk === 'method' ? ' — paid, but how? (cash/card/bank)' : /part paid/i.test(j.payStatus || '') ? ' — part paid, £' + bal.toFixed(2) + ' left' : /plan/i.test(j.payStatus || '') ? ' — on a payment plan, on track?' : '';
    return (i + 1) + ') ' + [mgKc(R, j), mgReg(j)].filter(Boolean).join(' ') + ' · ' + apOneLine(j.name || 'customer', 25) + (amt ? ' · £' + amt.toFixed(2) : '') + extra;
  });
  var text = '💷 ' + to.name + ', have these been paid? Answer them all in ONE message, one line each:\n' +
    '1 cash\n2 card\n3 not paid friday\n4 part £50 cash\n(or "all paid card"). Skip any you don\'t know.\n\n' + lines.join('\n') +
    (js.length > show.length ? '\n\n…and ' + (js.length - show.length) + ' more next time.' : '');
  if (R.sayNow(to, text, null, 'Aisha')) {
    R.items.payList = { t: R.now, to: to.name, day: today, ids: show.map(function (j) { return j.id; }) };
    var dk = 'paylist:' + today; var d = R.items[dk] || { t: R.now, ids: [] };
    d.ids = d.ids.concat(R.items.payList.ids); d.t = d.t || R.now; R.items[dk] = d;
    mgAct(R, 'ask', null, to.name, mgT(R) + 'Payment check list to ' + to.name + ': ' + show.length + ' jobs', null, text, 'Aisha');
  }
}
// Reads "1 cash, 2 card, 3 not paid friday" / "1 2 3 card" / "all paid cash" against the last list sent to this person.
function aiPayListParse(text, n) {
  var t = String(text || '').trim(); if (!t) return [];
  var all = t.match(/^\s*all\b\s*(.*)$/i);
  if (all) { var a = all[1].trim() || 'paid'; var out = []; for (var i = 1; i <= n; i++) out.push({ i: i, a: a }); return out; }
  var s = t.replace(/(?<![\d&+]|\band)\s+(?=(\d{1,2})\s*[).:-]?\s+[a-z£])/gi, function (m0, num) { return +num >= 1 && +num <= n ? '\n' : m0; });
  var res = [];
  s.split(/[\n,;]+/).forEach(function (seg) {
    var m = seg.match(/^\s*((?:\d{1,2}\s*(?:[).:-]|&|and|\+)?\s*)+)(.*)$/i); if (!m) return;
    var nums = (m[1].match(/\d{1,2}/g) || []).map(Number).filter(function (x) { return x >= 1 && x <= n; }), a = m[2].trim();
    if (!a || !nums.length) return;
    nums.forEach(function (x) { res.push({ i: x, a: a }); });
  });
  return res;
}
function aiPayListReply(R, p, m) {
  var L = R.items.payList; if (!L || !p || !m || !m.text || String(L.to).toLowerCase() !== String(p.name).toLowerCase()) return false;
  if ((m.t || R.now) < L.t || R.now - L.t > 30 * 3600e3) return false;
  var got = aiPayListParse(m.text, L.ids.length); if (!got.length) return false;
  var done = [], asks = [], skipped = [];
  got.forEach(function (g) {
    var id = L.ids[g.i - 1], j = id && (R.jobsById[id] || R.jobs.filter(function (x) { return x.id === id; })[0]); if (!j) return;
    var a = /^(cash|card|bank|bank transfer|transfer|bacs|link|online|finance|cheque|stripe|revolut|metro|insurer)\b[\s.!]*$/i.test(g.a) ? 'paid ' + g.a : g.a;   // "2 card" = paid by card
    var pa = aiPayAnswer(R, j, a, p.name);
    if (!pa) { skipped.push(g.i); return; }
    if (R.live) apCasJob(j.id, function (x) { pa(x); return x; });
    done.push(g.i + ') ' + String(pa.receipt || '').replace(/^💷\s*(Recorded:?\s*)?/, ''));
    if (pa.ask) asks.push(g.i + ') ' + (mgReg(j) || mgKc(R, j)) + ': ' + pa.ask);
  });
  m.used = true;
  R.sayNow(p, (done.length ? '💷 Saved ' + done.length + ':\n' + done.join('\n') : '💷 I couldn\'t match that to the list.') +
    (skipped.length ? '\n\nDidn\'t understand: ' + skipped.join(', ') + ' — reply e.g. "' + skipped[0] + ' cash" or "' + skipped[0] + ' not paid".' : '') +
    (asks.length ? '\n\nStill need:\n' + asks.join('\n') + '\n(reply with the number again, e.g. "' + asks[0].split(')')[0] + ' card")' : ''), null, 'Aisha');
  mgAct(R, 'answer', null, p.name, mgT(R) + 'Payment list answered: ' + done.length + ' saved', null, m.text, 'Aisha');
  return true;
}

// 5 Dec 2026 (Logan's handbook: "friendly reminder only after checking with Sudha … same day if unpaid, trade every two
// weeks"). 10:00 Aisha sends Sudha the unpaid list ("any of these paid? reply 'KC-1234 paid'"); from 12:00 Sarah sends
// the friendly reminders to the ones still unpaid — retail daily from day 1, trade every 14 days. Nothing goes on a
// day Sudha wasn't asked; a customer who told Sarah they've paid in the last 3 days is left alone.
var AI_PAYREM_AT = '12:00';
function aiUnpaid(R) {
  var D = 864e5, out = [];
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || j.stage !== 'receivable' || j.paid || /^paid/i.test(String(j.payStatus || '')) || mgOwnCompany(j)) return;
    var since = mgStageSince(j); if (!since || R.now - since < D) return;
    var days = Math.floor((R.now - since) / D), retail = mgRetail(j);
    if (!retail && (days < 14 || days % 14)) return;                          // trade: every two weeks
    if (/plan|disputed/i.test(j.payStatus || '') || !aiPayChaseDue(j)) return;   // plan agreed / dispute / promised a later day
    var claim = (j.paymentClaims || []).slice(-1)[0];
    if (claim && R.now - mgParseTs(claim.at) < 3 * D) return;                 // they said they've paid — accounts were told
    out.push({ j: j, days: days, amt: aiPaidSoFar(j) ? aiBalance(j) : aiTotal(j), retail: retail });
  });
  return out;
}
// 8 Dec 2026 (Logan: "Aisha closes the loop"). A customer who says they've paid (job.paymentClaims, from Sarah) and
// isn't marked paid 24 hours later: Aisha asks the accounts person once — "is it in the bank?" (reply "KC-1234 paid bank"
// or "£120 is KC-1234"); still not paid after 72 hours → Logan is told, once. Bank matching (aiBankMatch) usually closes
// it first if the statement is uploaded. Mon–Sat 09:00–18:00, checked every 30 min.
function aiClaimCheck(R) {
  var mins = mgLondonMins(R.now); if (apLondon(new Date(R.now), 'u') === '7' || mins < 9 * 60 || mins >= 18 * 60) return;
  if (R.now - (R.items.claimChkAt || 0) < 30 * 60e3) return; R.items.claimChkAt = R.now;
  var acc = aiBankPerson(R) || R.staff.filter(function (p) { return mgHas(p, 'accounts') && p.wa && p !== R.logan; })[0];
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id] || j0, c = (j.paymentClaims || []).slice(-1)[0];
    if (!c || j.paid || /^paid/i.test(String(j.payStatus || '')) || aiBalance(j) < 0.5) return;
    var t = mgParseTs(c.at); if (!t) return;
    var k = 'claim:' + j.id + ':' + t, st = R.items[k] || {}, age = R.now - t;
    var line = (mgKc(R, j) || '') + ' ' + mgVehLine(j) + ' · ' + (j.name || '') + ' said on ' + apLondon(new Date(t), 'EEE d MMM HH:mm') + ' they\'d paid' + ((c.amounts || [])[0] ? ' £' + c.amounts[0] : '') + (c.ref ? ' (ref ' + c.ref + ')' : '') + ' — still owes £' + aiBalance(j).toFixed(2);
    if (!st.asked && age > 24 * 3600e3 && acc) {
      if (R.sayNow(acc, '💷 ' + acc.name + ', can you check the bank? ' + line + '.\nIf it\'s there reply "' + (mgKc(R, j) || mgReg(j)) + ' paid bank" (or "£' + aiBalance(j).toFixed(0) + ' is ' + (mgKc(R, j) || '') + '"). If it\'s not, reply "' + (mgKc(R, j) || mgReg(j)) + ' not paid".', j, 'Aisha')) { st.asked = R.now; R.items[k] = st; mgAct(R, 'ask', j, 'Aisha', mgT(R) + 'Asked ' + acc.name + ' to check the bank — customer said they paid 24 h ago'); }
    } else if (!st.logan && age > 72 * 3600e3 && R.logan) {
      if (R.sayNow(R.logan, '💷 Not in the books 3 days after the customer said they paid: ' + line + '. ' + (st.asked ? 'Asked ' + (acc ? acc.name : 'accounts') + ' to check the bank — no answer.' : 'No one in accounts to ask.') + ' Ring the customer for proof of payment?', j, 'Aisha')) { st.logan = R.now; R.items[k] = st; }
    }
  });
}
// 8 Dec 2026 (Logan: "more" — item 20, debt ladder). Retail reminders now climb a ladder instead of the same note every
// day: day 1 friendly → day 3 nudge with a card link → day 7 firmer → day 14 "final reminder" (Logan told) → day 30
// overdue notice (Logan asked how to proceed) → then every 14 days. Each rung once; a rung missed (no check with Sudha
// that day) goes the next day it can. Trade accounts stay every 2 weeks. Card link only for retail, when Stripe works.
var AI_LADDER = [1, 3, 7, 14, 30];
function aiLadderText(j, amt, rung, link) {
  var a = amt ? '£' + amt.toFixed(2) : 'the invoice', v = apVeh(j), n = apFirst(j.name), pay = link ? ' You can pay by card here: ' + link : ' Reply here and we\'ll send the payment details or a card link.';
  return [
    'Hi ' + n + ', a friendly reminder that ' + a + ' for the work on your ' + v + ' is still outstanding.' + pay + ' If you\'ve already paid, thank you — just let us know.',
    'Hi ' + n + ', just following up on ' + a + ' for your ' + v + ' — it\'s still showing as unpaid.' + pay + ' If there\'s a problem with the bill, reply and we\'ll sort it.',
    'Hi ' + n + ', ' + a + ' for the work on your ' + v + ' is now a week overdue. Please settle it today.' + pay + ' If you need to spread the cost, reply and we can agree a plan.',
    'Hi ' + n + ', this is a final reminder: ' + a + ' for your ' + v + ' is two weeks overdue.' + pay + ' If we don\'t hear from you in the next 7 days, the account will be passed to the director.',
    'Hi ' + n + ', ' + a + ' for the work on your ' + v + ' is now 30 days overdue and has been passed to our director. Please pay today or reply to agree a payment plan.' + pay,
    'Hi ' + n + ', ' + a + ' for your ' + v + ' is still overdue. Please pay or reply to agree a plan.' + pay
  ][Math.min(rung, 5)];
}
function aiPayReminders(R) {
  if (!mgOpen(R.now) || mgLondonMins(R.now) < mgMins(AI_PAYREM_AT)) return;
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), dayStart = apLondonMs(today, '00:00');
  aiUnpaid(R).forEach(function (x) {
    var j = x.j, k = 'pay:' + j.id + ':' + today; if (R.items[k]) return;
    var rk = 'payrung:' + j.id, last = R.items[rk] ? R.items[rk].rung : -1, rung = -1;
    if (x.retail) { AI_LADDER.forEach(function (d, i) { if (x.days >= d) rung = i; }); if (x.days >= 44) rung = 5 + Math.floor((x.days - 30) / 14) - 1;
      if (rung <= last) return; }
    // 5 Dec (Logan): only after checking with Sudha — she was asked "has the customer paid?" about THIS job today, and
    // either said not paid / part paid, or 2 hours went by without her saying it's paid
    var st = j[R.key] || {}, asks = (st.stage === 'receivable' ? st.chases || [] : []).filter(function (c) { return c.t >= dayStart && c.agent === 'Aisha'; });
    var saidNot = /^(not paid|part paid)$/i.test(j.payStatus || '') && (j.payStatusAt || 0) >= dayStart;
    var lst = R.items['paylist:' + today], listed = !!(lst && (lst.ids || []).indexOf(j.id) >= 0 && R.now - lst.t >= 2 * 3600e3);   // 14 Dec: asked on the list
    if (!saidNot && !listed && !(asks.length && R.now - asks[0].t >= 2 * 3600e3)) return;
    var chk = { to: (asks[0] && asks[0].name) || (listed && R.items.payList && R.items.payList.to) || 'accounts' };
    var link = null;
    if (x.retail && rung >= 1 && x.amt >= 1 && !apIsClaimJob(j)) { var pl = apSafe(function () { return makePayLink({ amount: x.amt, jobId: j.id, kind: 'balance', reg: j.reg, jobNo: mgKc(R, j) }); }, null); link = pl && pl.ok ? pl.url : null; }
    var text = x.retail ? aiLadderText(j, x.amt, Math.max(rung, 0), link)
      : 'Hi ' + apFirst(j.name) + ', a friendly reminder that ' + (x.amt ? '£' + x.amt.toFixed(2) : 'the invoice') + ' for the work on your ' + apVeh(j) + ' is still outstanding. Reply here and we\'ll send you the payment details — and if you\'ve already paid, thank you, just let us know.';
    if (mgCustomer(R, j, 'payrem', text, 'payment reminder' + (x.retail ? ' — step ' + (rung + 1) + ' (day ' + x.days + ')' : ' (trade — every 2 weeks)') + ' ' + (x.amt ? '£' + x.amt.toFixed(2) : ''))) {
      R.items[k] = { t: R.now }; if (x.retail) R.items[rk] = { rung: rung, t: R.now };
      R.items['chasecall:' + j.id] = { t: R.now, amt: x.amt };   // 11 Dec: Sudha rings ~5 h after the text
      mgAct(R, 'note', j, 'Aisha', 'Aisha had Sarah send a payment reminder' + (x.retail ? ' (step ' + (rung + 1) + ', day ' + x.days + ')' : '') + ' (checked with ' + (chk.to || 'accounts') + ' first)', null, null, 'Aisha');
      if (x.retail && (rung === 3 || rung === 4) && R.logan && R.logan.wa) R.sayNow(R.logan, (rung === 3 ? '💷 Final reminder sent: ' : '💷⚠️ 30 days unpaid: ') + mgVehLine(j) + ' (' + (j.name || 'customer') + ') owes ' + (x.amt ? '£' + x.amt.toFixed(2) : 'the invoice') + '.' +
        (rung === 4 ? ' What next? Ring them, agree a plan, or a formal letter before action (then small claims). Reply "' + mgReg(j) + ' paid" if it\'s in.' : ' If nothing in 7 days it comes back to you.'), j, 'Aisha');
    }
  });
}
// 11 Dec 2026 (Logan: "everyone chases — Aisha chases by text, and Sudha calls after the text, maybe after five hours").
// 5 hours after a payment reminder goes out, if the job still isn't paid, Sudha is asked (once) to ring the customer.
var AI_CHASE_CALL_MS = 5 * 3600e3;
function aiChaseCall(R) {
  if (!mgOpen(R.now)) return;
  var sudha = R.staff.filter(function (p) { return /^sudha\b/i.test(String(p.name || '')) && p.wa; })[0] || aiBankPerson(R);
  if (!sudha) return;
  Object.keys(R.items).forEach(function (k) {
    if (k.indexOf('chasecall:') !== 0) return;
    var it = R.items[k] || {}; if (it.done || R.now - (it.t || 0) < AI_CHASE_CALL_MS) return;
    var j = R.jobsById[k.slice(10)];
    if (!j || j.paid || /^paid/i.test(String(j.payStatus || '')) || aiBalance(j) < 0.5) { it.done = R.now; R.items[k] = it; return; }
    if (R.now - (it.t || 0) > 48 * 3600e3) { it.done = R.now; R.items[k] = it; return; }   // too old — the next reminder starts a new one
    var ph = j.phone || j.wa || '';
    if (R.sayNow(sudha, '📞 ' + sudha.name + ', please ring ' + (j.name || 'the customer') + (ph ? ' on ' + ph : '') + ' about ' + (it.amt ? '£' + (+it.amt).toFixed(2) : 'their bill') + ' for ' + mgVehLine(j) +
        ' — Aisha texted them 5 hours ago and it\'s still unpaid. If they pay, reply "' + (mgKc(R, j) || mgReg(j)) + ' paid".', j, 'Aisha')) {
      it.done = R.now; R.items[k] = it;
      mgAct(R, 'note', j, 'Aisha', 'Aisha asked ' + sudha.name + ' to ring the customer (5 h after the payment text)', null, null, 'Aisha');
    }
  });
}
// "KC-1234 paid" / "AB12CDE paid" / "paid KC-1234 £250 bank" from accounts, Logan or Sudha → the job is marked paid
// (payStatus Paid, paidAt, Review stage). Several at once: "KC-1234 KC-1250 paid".
// 11 Dec 2026 (Logan: "the mechanic presses complete → message to Sudha → Sudha sends a payment link or gets Aisha to").
// "AB12CDE link" / "KC-1234 link" / "send link AB12CDE" from Sudha, accounts or Logan → Aisha texts the customer a card
// link for the balance (they pay before the keys are handed over) and tells the sender.
function aiLinkCommand(R, p, text) {
  if (!p || !(p === R.logan || mgHas(p, 'director') || mgHas(p, 'accounts') || mgHas(p, 'workshop'))) return false;
  var t = String(text || '').trim();
  if (!/^(?:send (?:the )?(?:payment |pay |card )?link\b[\s\S]{0,40}|[\s\S]{0,40}\b(?:pay(?:ment)? )?link)\s*[.!]?$/i.test(t) || t.length > 60) return false;
  var jobs = mgKcJobs(R, t);
  if (!jobs.length) { var flat = t.toUpperCase().replace(/[^A-Z0-9]/g, '');
    R.jobs.forEach(function (j) { var r = mgReg(j); if (r && r.length >= 5 && flat.indexOf(r) >= 0 && ['paid', 'closed'].indexOf(j.stage) < 0) jobs.push(j); }); }
  if (!jobs.length) return false;
  jobs.slice(0, 3).forEach(function (j) {
    var bal = aiBalance(j);
    if (bal < 1) { R.sayNow(p, '💷 ' + mgVehLine(j) + ' — nothing to pay on it (balance £' + bal.toFixed(2) + ').', j, 'Aisha'); return; }
    var link = apSafe(function () { return makePayLink({ amount: bal, jobId: j.id, kind: 'balance', reg: j.reg, jobNo: mgKc(R, j) }); }, null);
    if (!link || !link.ok) { R.sayNow(p, '💷 Couldn\'t make a card link for ' + mgVehLine(j) + ' — take card payment on the machine when they collect (£' + bal.toFixed(2) + ').', j, 'Aisha'); return; }
    var sent = mgCustomer(R, j, 'paylink', 'Hi ' + apFirst(j.name) + ', your ' + apVeh(j) + ' is done. The balance is £' + bal.toFixed(2) + ' — you can pay by card here: ' + link.url + ' (we hand the keys over once it\'s paid). — KITH Cars', 'payment link (asked by ' + p.name + ')');
    if (R.live) apCasJob(j.id, function (x) { x.payLinks = (x.payLinks || []).concat([{ kind: 'balance', url: link.url, amount: bal, at: apTs(), by: 'Aisha (' + p.name + ')' }]); return x; });
    R.sayNow(p, '💷 ' + (sent ? 'Card link for £' + bal.toFixed(2) + ' sent to ' + (j.name || 'the customer') : 'Card link made but the customer message is off — send it yourself: ' + link.url) + ' · ' + mgVehLine(j), j, 'Aisha');
  });
  return true;
}
function mgPaidCommand(R, p, text) {
  if (!p || !(p === R.logan || mgHas(p, 'director') || mgHas(p, 'accounts') || mgHas(p, 'workshop'))) return false;
  var t = String(text || '').trim();
  if (!/^(?:paid\b[\s\S]{0,80}|[\s\S]{0,80}\b(?:paid|has paid|is paid|now paid)\s*(?:in full)?[.!✅👍 ]*(?:£?\d+(?:\.\d\d)?)?\s*(?:bank|cash|card|revolut|metro)?[.! ]*)$/i.test(t)) return false;
  if (/\b(not|isn'?t|hasn'?t|unpaid|still|has he|has she|have they|\?)/i.test(t)) return false;
  var jobs = mgKcJobs(R, t);
  if (!jobs.length) { var flat = ' ' + t.toUpperCase().replace(/[^A-Z0-9]+/g, ' ') + ' ', squash = t.toUpperCase().replace(/[^A-Z0-9]/g, '');
    R.jobs.forEach(function (j) { var r = mgReg(j); if (!r || r.length < 3 || ['accounts', 'receivable', 'done'].indexOf(j.stage) < 0) return;
      if (flat.indexOf(' ' + r + ' ') >= 0 || (r.length >= 6 && squash.indexOf(r) >= 0)) jobs.push(j); }); }
  jobs = jobs.filter(function (j) { return ['accounts', 'receivable', 'done', 'review', 'followup'].indexOf(j.stage) >= 0; });
  if (!jobs.length) return false;
  var how = (t.match(/\b(bank|cash|card|revolut|metro)\b/i) || [])[1] || '';
  jobs.forEach(function (j) {
    var already = j.paid || /^paid/i.test(String(j.payStatus || ''));
    if (R.live && !already) apCasJob(j.id, function (x) { if (x.paid || /^paid/i.test(String(x.payStatus || ''))) return null;
      x.payStatus = 'Paid'; x.paid = true; x.paidAt = x.paidAt || apTs(new Date(R.now)); if (how) x.payMethod = how;
      if (['accounts', 'receivable', 'done'].indexOf(x.stage) >= 0) { x.stage = 'review'; x.stageAt = Date.now(); }
      x.log = (x.log || []).concat([{ t: apTs(), s: '💷 Marked paid' + (how ? ' (' + how + ')' : '') + ' — ' + p.name + ' told Joseph' }]); return x; });
    j.paid = true; j.payStatus = 'Paid';
  });
  R.sayNow(p, '💷 Marked paid: ' + jobs.map(function (j) { return mgVehLine(j); }).join(', ') + '. No more reminders for ' + (jobs.length > 1 ? 'them' : 'it') + '.', null, 'Aisha');
  return true;
}
// 5 Dec 2026 (Logan: "comparing the statements … why is this money going out? What's the reason?"). The accounts
// app's Bank tab keeps the uploaded statement lines (kith_bank_tx). Every payment OUT that isn't matched to a bill /
// receipt and has no reason gets asked about — one at a time — to accounts (Sudha): "£250 went out on 3 Dec to EURO
// CAR PARTS — what was it for?". Her reply (swipe or plain) is saved on the line (why, whyBy, whyAt, kc) and shows in
// the Bank tab. No answer after 3 asks (4 h apart) → Logan told, next one. "Don't know" → Logan told.
// 27 Dec 2026 (Logan: "let's get this all done" — live bank feeds). Every 4 hours 07:00–21:00 the payments on the linked
// Metro / Revolut accounts are read from BankSync (read-only open banking; it can't move money) and added to the same
// kith_bank_tx lines the statement PDFs make, so the Bank tab, Aisha's matching, bills and forecast all just work.
//   • OFF until Script Property BANKSYNC_KEY is set (scope banks:read). The key never goes in this public repo.
//   • An account is only read once we know which one it is: its last 4 digits match an uploaded statement, or somebody
//     picks it in Accounts → Bank. So a personal account linked by mistake is never pulled in.
//   • Never counted twice: a payment already there from a PDF (same account, direction and amount, within 3 days) is
//     linked, not added. Existing lines are never overwritten. Pending payments wait until they clear.
//   • Any failed read stops that account before anything is saved, and the next run picks the same days up again.
// State: row __bankfeed__ { kind:'feed', at, accounts:{ id:{bank,name,no4,acct,ignore,from,to,at,added,err} }, claims:{ feedId:[rowId,date] } }
var BF = { url: 'https://api.banksync.io/v1', every: 4 * 3600e3, from: 7 * 60, to: 21 * 60, first: 60, overlap: 10, near: 3, pages: 20 };
function bfRows() {
  var out = [];
  for (var off = 0; off < 60000; off += 1000) {
    var r = apSb('kith_bank_tx?select=id,data&order=id.desc&limit=1000&offset=' + off);
    if (!r || r.code >= 300 || !Array.isArray(r.data)) throw new Error('could not read the bank lines');
    out = out.concat(r.data); if (r.data.length < 1000) return out;
  }
  throw new Error('too many bank lines');
}
function bfGet(path) {
  var res = UrlFetchApp.fetch(BF.url + path, { method: 'get', headers: { 'X-API-Key': apProp('BANKSYNC_KEY') }, muteHttpExceptions: true }), c = res.getResponseCode(), d = null;
  try { d = JSON.parse(res.getContentText()); } catch (e) {}
  if (c >= 300 || !d || d.success === false || !Array.isArray(d.data)) throw new Error(c === 401 || c === 403 ? 'BankSync refused the key' : 'bank feed error ' + c);
  return d;
}
function bfDays(a, b) { return Math.round(Math.abs(Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5); }
function bfShift(d, n) { return new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
function bfPayee(s) { return String(s || '').replace(/^\s*(outward faster payment|faster payment (?:out|in)|inward payment|standing order|direct debit|card payment(?: refund)?|bill payment|transfer (?:to|from)|to)\s+/i, '').trim(); }
// One BankSync payment → our line, or null if it isn't ready (pending, no amount, not sterling)
function bfLine(t, bank, acct, now) {
  var amt = parseFloat(t.amount) || 0, deb = Math.abs(parseFloat(t.debitAmount) || 0), cre = Math.abs(parseFloat(t.creditAmount) || 0);
  var dir = deb && !cre ? 'out' : cre && !deb ? 'in' : amt < 0 ? 'out' : 'in', val = Math.round(Math.abs(amt || deb || cre) * 100) / 100, date = String(t.date || '').slice(0, 10);
  if (t.pending || !t.id || !val || !/^\d{4}-\d{2}-\d{2}$/.test(date) || (t.currency && t.currency !== 'GBP')) return null;
  var desc = apOneLine(t.originalDescription || t.description || '', 200), ref = apOneLine(t.reference || '', 120);
  return { kind: 'tx', id: 'BTX-F-' + String(t.id).replace(/[^A-Za-z0-9_-]/g, ''), src: 'feed', fid: String(t.id), bank: bank, acct: acct, date: date, seq: 0, type: '', desc: desc, dir: dir, amount: val, fee: 0,
    payee: bfPayee(t.merchantName || t.description || desc) || desc, ref: ref, importedAt: apTs(new Date(now)), importedBy: 'Bank feed' };
}
// Which of these lines are new? Exact dates are paired first, then 1, 2 and 3 days apart; one stored line pairs once.
function bfNew(lines, rows, claims, acct, from) {
  var ids = {}, taken = {}, inFeed = {}, fresh = lines.filter(function (l) { inFeed[l.fid] = 1; return true; });
  rows.forEach(function (r) { ids[r.id] = 1; });
  Object.keys(claims).forEach(function (f) { taken[claims[f][0]] = 1; });
  fresh = fresh.filter(function (l) { if (ids[l.id] || claims[l.fid]) return false; ids[l.id] = 1; return true; });
  var pool = rows.map(function (r) { return r.data; }).filter(function (d) { return d && d.kind === 'tx' && d.acct === acct && !taken[d.id] &&
    (d.src === 'feed' ? !inFeed[d.fid] && d.date >= from : d.date >= bfShift(from, -BF.near)); });
  for (var gap = 0; gap <= BF.near; gap++) fresh = fresh.filter(function (l) {
    for (var i = 0; i < pool.length; i++) { var d = pool[i];
      if (d.dir === l.dir && Math.abs((parseFloat(d.amount) || 0) - l.amount) < 0.005 && bfDays(d.date, l.date) === gap) { claims[l.fid] = [d.id, l.date]; pool.splice(i, 1); return false; } }
    return true; });
  return fresh;
}
function bfPull(R, st, rows) {
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), stm = {}, total = 0, bad = [], pick = [];
  rows.forEach(function (r) { var d = r.data; if (d && d.kind === 'stmt' && d.acct) stm[d.acct] = { bank: d.bank, no4: String(d.acctNo || '').slice(-4) || (stm[d.acct] || {}).no4 || '' }; });
  bfGet('/banks').data.forEach(function (b) {
    var bank = /metro/i.test(b.name) ? 'Metro' : /revolut/i.test(b.name) ? 'Revolut' : String(b.name || 'Bank'), down = b.connectionStatus && b.connectionStatus.connected === false;
    if (down) bad.push(bank + ' needs reconnecting in BankSync');
    var list = down ? [] : apSafe(function () { return bfGet('/banks/' + encodeURIComponent(b.id) + '/accounts').data; }, null);
    if (!list) { bad.push(bank + ' could not be read'); return; }
    list.forEach(function (a) {
      if (a.currency && a.currency !== 'GBP') return;
      var c = st.accounts[a.id] = st.accounts[a.id] || {}; c.bank = bank; c.name = apOneLine(a.accountName || a.accountType || '', 40); c.no4 = String(a.accountNumber || '').replace(/\D/g, '').slice(-4);
      if (c.ignore) return;
      if (!c.acct && c.no4.length === 4) { var hit = Object.keys(stm).filter(function (k) { return stm[k].bank === bank && stm[k].no4 === c.no4; }); if (hit.length === 1) c.acct = hit[0]; }
      if (!c.acct) { pick.push(bank + (c.no4 ? ' ··' + c.no4 : '')); return; }
      try {
        var from = bfShift(c.to || today, c.to ? -BF.overlap : -BF.first), base = '/banks/' + encodeURIComponent(b.id) + '/accounts/' + encodeURIComponent(a.id) + '/transactions?from=' + from + '&to=' + today;
        var got = [], cur = '', more = true, part = false;
        for (var n = 0; more; n++) {
          if (n >= BF.pages) throw new Error('too many pages');
          var d = bfGet(base + (cur ? '&cursor=' + encodeURIComponent(cur) : '')), m = d.meta || {}; got = got.concat(d.data); part = part || !!m.partial;
          more = !!m.hasMore; if (more && (!m.cursor || m.cursor === cur)) throw new Error('the feed stopped part-way'); cur = m.cursor || '';
        }
        var lines = got.map(function (t) { return bfLine(t, bank, c.acct, R.now); }).filter(Boolean), claims = JSON.parse(JSON.stringify(st.claims)), fresh = bfNew(lines, rows, claims, c.acct, from);
        for (var i = 0; i < fresh.length; i += 200) {
          var w = apSb('kith_bank_tx', { method: 'post', prefer: 'resolution=ignore-duplicates,return=minimal', body: fresh.slice(i, i + 200).map(function (l) { return { id: l.id, data: l, updated_at: new Date().toISOString() }; }) });
          if (!w || w.code >= 300) throw new Error('could not save the bank lines');
        }
        fresh.forEach(function (l) { rows.push({ id: l.id, data: l }); });
        st.claims = claims; c.from = c.from || from; if (!part) c.to = today; c.at = R.now; c.added = fresh.length; c.err = part ? 'only part of the payments came through' : ''; total += fresh.length;
      } catch (e) { c.err = String(e.message || e).slice(0, 120); bad.push(c.acct + ': ' + c.err); }
    });
  });
  return { total: total, bad: bad, pick: pick };
}
function bfStep(R) {
  if (!R.live || !apProp('BANKSYNC_KEY')) return;
  var Pp = PropertiesService.getScriptProperties(), mins = mgLondonMins(R.now);
  if (mins < BF.from || mins > BF.to || R.now < +(Pp.getProperty('BF_NEXT') || 0)) return;
  Pp.setProperty('BF_NEXT', String(R.now + 3600e3));                                  // if this run dies, try again in an hour
  var st = { kind: 'feed', accounts: {}, claims: {} }, out;
  try {
    var rows = bfRows(), old = rows.filter(function (r) { return r.id === '__bankfeed__'; })[0];
    if (old && old.data) { st = JSON.parse(JSON.stringify(old.data)); st.accounts = st.accounts || {}; st.claims = st.claims || {}; }
    out = bfPull(R, st, rows); st.err = ''; Pp.setProperty('BF_NEXT', String(R.now + (out.bad.length ? 3600e3 : BF.every)));
  } catch (e) { st.err = String(e.message || e).slice(0, 120); out = { total: 0, bad: [st.err], pick: [] }; }
  var cut = bfShift(apLondon(new Date(R.now), 'yyyy-MM-dd'), -90); Object.keys(st.claims).forEach(function (f) { if (st.claims[f][1] < cut) delete st.claims[f]; });
  var nowRow = apSb('kith_bank_tx?select=id,data&id=eq.__bankfeed__'), now = nowRow && Array.isArray(nowRow.data) && nowRow.data[0] && nowRow.data[0].data;
  if (now && now.accounts) Object.keys(now.accounts).forEach(function (k) { var a = st.accounts[k], b = now.accounts[k]; if (!a) return; if (b.acct) a.acct = b.acct; a.ignore = !!b.ignore; });   // picked in the app meanwhile
  st.at = R.now;
  apSb('kith_bank_tx', { method: 'post', prefer: 'resolution=merge-duplicates,return=minimal', body: [{ id: '__bankfeed__', data: st, updated_at: new Date().toISOString() }] });
  if (out.total) R._bankTx = null;
  var say = out.bad.concat(out.pick.length ? ['choose which account this is in Accounts → Bank: ' + out.pick.join(', ')] : []);
  if (say.length && R.logan && R.now - +(Pp.getProperty('BF_SAID') || 0) > 864e5) { Pp.setProperty('BF_SAID', String(R.now)); R.sayNow(R.logan, '🏦 Bank feed: ' + say.join('; ') + '.', null, 'Aisha'); }
}
var AI_BANK = { from: '09:30', to: '18:30', days: 45, reAskMs: 4 * 3600e3, tries: 3 };
function aiBankTx(R) {
  if (R._bankTx) return R._bankTx;
  var rows = apSafe(function () { return bfRows(); }, null);   // 27 Dec: every page — the first 1,000 rows alone missed lines
  R._bankTx = rows ? rows.filter(function (r) { return r && r.data && /^[^_]/.test(r.id) && !/^(SUPACCT|SNOOZE)-/.test(r.id); })
    .map(function (r) { var t = r.data; t.id = t.id || r.id; return t; }) : [];
  return R._bankTx;
}
// 5 Dec (live): the first bank question went to Logan on a Saturday, and asked about a £5,000 move between KITH's own
// accounts. Questions go to accounts staff only (Sudha, not a director) and only on their shift; transfers to or from
// KITH itself are skipped; a reply that just says "check with Sudha" is passed on, never saved as the reason.
var AI_BANK_OWN_RE = /\bkith\b/i;
var AI_BANK_DELEGATE_RE = /^\W*(?:can you |could you |please |pls )?(?:check|ask|chase|confirm)(?: with| this with)? (?:sudha|her|accounts)\b|\b(?:ask|check with) (?:sudha|her)\b|^\W*sudha\W*$/i;
// 9 Dec 2026 (Logan: "and Aisha to ask me all questions"). Aisha's questions — has the customer paid, has it been
// invoiced, unexplained bank lines, suppliers to pay — go to Logan instead of Sudha. Setting aishaAsks: '' sends them
// back to whoever has the accounts role; or a name ('Sudha') to send them to that person.
function mgAishaTo(R, rule) {
  if (!rule || rule.agent !== 'Aisha') return null;
  var name = R.S.aishaAsks == null ? 'Logan' : String(R.S.aishaAsks || ''); if (!name) return null;
  var p = /^logan$/i.test(name) ? R.logan : R.staff.filter(function (x) { return String(x.name).toLowerCase() === name.toLowerCase(); })[0];
  return p && p.wa ? p : null;
}
function aiBankPerson(R) {
  var ask = mgAishaTo(R, { agent: 'Aisha' }); if (ask) return ask;   // 9 Dec: Aisha asks Logan
  var c = R.staff.filter(function (p) { return mgHas(p, 'accounts') && !mgHas(p, 'director') && p !== R.logan && p.wa; });
  return c.filter(function (p) { return mgOnShift(p, R.now, 'accounts'); })[0] || null;
}
function aiBankUnexplained(txs, now) {
  var cut = apLondon(new Date(now - AI_BANK.days * 864e5), 'yyyy-MM-dd');
  return txs.filter(function (t) { return t && t.dir === 'out' && (parseFloat(t.amount) || 0) >= 1 && !t.billId && !(t.why && !AI_BANK_DELEGATE_RE.test(t.why.replace(/^NOT KNOWN — /, ''))) && !t.confirmed && !AI_BANK_OWN_RE.test([t.payee, t.desc].join(' ')) && t.status !== 'matched' && !t.ignore && String(t.date || '') >= cut; })
    .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || (b.amount - a.amount); });
}
function aiBankLine(t) {
  var d = Date.parse(String(t.date) + 'T12:00:00Z');
  return '£' + (parseFloat(t.amount) || 0).toFixed(2) + ' went out' + (isNaN(d) ? '' : ' on ' + apLondon(new Date(d), 'EEE d MMM')) + ' to ' + (t.payee || t.desc || 'unknown') +
    (t.acct || t.ref ? ' (' + [t.acct, t.ref ? 'ref ' + t.ref : ''].filter(Boolean).join(', ') + ')' : '');
}
function aiBankWhy(R) {
  var mins = mgLondonMins(R.now); if (apLondon(new Date(R.now), 'u') === '7' || mins < mgMins(AI_BANK.from) || mins >= mgMins(AI_BANK.to)) return;
  var q = R.items.bankq;
  var justAnswered = q && q.done && R.now - (q.t || 0) < 15 * 60e3;
  if (!justAnswered && R.now - (R.items.bankWhyAt || 0) < 10 * 60e3) return; R.items.bankWhyAt = R.now;      // 8 Dec: every 10 min, not every run (quota)
  if (q && q.id && !q.done) {                                                         // the line no longer needs a reason (own transfer, matched, answered) / asked the wrong person
    var still = aiBankUnexplained(aiBankTx(R), R.now).some(function (t) { return t.id === q.id; });
    var okWho = R.staff.some(function (x) { return x.wa === q.wa && mgHas(x, 'accounts') && !mgHas(x, 'director') && x !== R.logan; });
    if (!still || !okWho) q.done = true;
  }
  if (q && q.id && !q.done) {
    if (R.now - q.t < AI_BANK.reAskMs) return;                                     // waiting for her answer
    var tx0 = aiBankTx(R).filter(function (t) { return t.id === q.id; })[0];
    if (!tx0 || tx0.why || tx0.billId || tx0.confirmed) { q.done = true; }
    else if ((q.tries || 1) >= AI_BANK.tries) {
      q.done = true; R.items['bankskip:' + q.id] = { t: R.now };
      if (R.logan) R.sayNow(R.logan, '💸 ' + (q.to || 'Accounts') + ' hasn\'t explained this after ' + AI_BANK.tries + ' asks: ' + aiBankLine(tx0) + '.', null, 'Aisha');
    } else {
      var p0 = R.staff.filter(function (s) { return s.wa === q.wa; })[0] || aiBankPerson(R); if (!p0) return;
      if (p0 && R.sayNow(p0, '💸 ' + p0.name + ', still need this one: ' + aiBankLine(tx0) + '. What was it for?', { id: 'BANK-' + q.id }, 'Aisha')) { q.t = R.now; q.tries = (q.tries || 1) + 1; }
      return;
    }
  }
  var list = aiBankUnexplained(aiBankTx(R), R.now).filter(function (t) { return !R.items['bankskip:' + t.id]; });
  if (!list.length) return;
  var p = aiBankPerson(R); if (!p) return;                                           // Sudha's not on shift — wait, don't ask Logan
  var t = list[0];
  var text = '💸 Bank check, ' + p.name + ': ' + aiBankLine(t) + '. What was it for?\nReply e.g. "brake parts KC-2041", "wages – Ahmad", "fuel", "rent", "personal"' + (list.length > 1 ? '\n(' + (list.length - 1) + ' more to go after this one)' : '');
  if (R.sayNow(p, text, { id: 'BANK-' + t.id }, 'Aisha')) {
    R.items.bankq = { id: t.id, t: R.now, wa: p.wa, to: p.name, tries: 1 };
    mgAct(R, 'note', null, p.name, mgT(R) + 'Aisha asked ' + p.name + ' why ' + aiBankLine(t), null, null, 'Aisha');
  }
}
// Sudha's reply: a swipe onto the question ("[job BANK-<id>]"), or a plain answer while a question is open.
function aiBankAnswer(R, p, text) {
  if (!p) return false;
  var t = String(text || ''), tag = t.match(/\[job BANK-([^\]]+)\]/), q = R.items.bankq, id = tag ? tag[1] : '';
  if (!id) {
    if (!q || q.done || q.wa !== p.wa || R.now - q.t > 12 * 3600e3) return false;
    if (/\[job [^\]]+\]/.test(t) || /\?\s*$/.test(t) || t.split(/\s+/).length > 20) return false;          // about a job / a question / a long message
    if (mgKcJobs(R, t).some(function (j) { return ['accounts', 'receivable'].indexOf(j.stage) >= 0; }) && /\b(paid|plan|part)\b/i.test(t)) return false;  // a payment answer
    id = q.id;
  }
  var why = apOneLine(t.replace(/\s*\[job [^\]]*\]/g, ''), 200).replace(/^(aisha[,:\s]+)/i, '');
  if (!why) return false;
  if (AI_BANK_DELEGATE_RE.test(why)) {                                                  // "can you check Sudha" — ask her, save nothing
    if (q && q.id === id) q.done = true;
    delete R.items['bankskip:' + id];
    var tx1 = aiBankTx(R).filter(function (x) { return x.id === id; })[0] || { id: id };
    var su = R.staff.filter(function (x) { return mgHas(x, 'accounts') && !mgHas(x, 'director') && x.wa; })[0];
    R.sayNow(p, '💸 OK — I\'ll ask ' + (su ? su.name : 'accounts') + ' about ' + aiBankLine(tx1) + (su && !mgOnShift(su, R.now, 'accounts') ? ' when she\'s next in.' : '.'), null, 'Aisha');
    if (q && q.id === id && p === R.logan) R.items.bankq = null;                         // next run asks Sudha (when she's on)
    return true;
  }
  var unsure = /\b(don'?t know|no idea|not sure|dunno|ask logan)\b/i.test(why);
  var kc = (why.match(/\bKC\s*[-–#]?\s*(\d{2,6})\b/i) || [])[1] || '';
  var res = apSb('kith_bank_tx?select=id,data&id=eq.' + encodeURIComponent(id)), row = res && Array.isArray(res.data) && res.data[0];
  var tx = row ? row.data : (aiBankTx(R).filter(function (x) { return x.id === id; })[0] || { id: id });
  if (R.live && row) {
    var d = JSON.parse(JSON.stringify(row.data)); d.why = unsure ? 'NOT KNOWN — ' + why : why; d.whyBy = p.name; d.whyAt = apTs(new Date(R.now)); if (kc) d.kc = 'KC-' + kc;
    apSb('kith_bank_tx?id=eq.' + encodeURIComponent(id), { method: 'patch', body: { data: d, updated_at: new Date().toISOString() } });
  }
  if (q && q.id === id) q.done = true;
  R.items['bankskip:' + id] = { t: R.now, why: why };
  R.sayNow(p, '💸 Noted: ' + aiBankLine(tx) + ' — "' + apOneLine(why, 100) + '". Thanks.', null, 'Aisha');
  if (unsure && R.logan && R.logan !== p) R.sayNow(R.logan, '💸⚠️ ' + p.name + ' doesn\'t know what this was: ' + aiBankLine(tx) + '.', null, 'Aisha');
  mgAct(R, 'note', null, p.name, mgT(R) + 'Bank: ' + aiBankLine(tx) + ' — ' + p.name + ' says "' + apOneLine(why, 100) + '"', null, null, 'Aisha');
  return true;
}
// 5 Dec 2026 (Logan's handbook: Aisha's summary "every day"): 18:00 Mon–Sat to Logan + Sudha — money in today,
// invoiced today, still owed (and the oldest), suppliers to pay, customers who say they've paid but aren't marked.
var AI_SUMMARY_AT = '18:00';
// 7 Dec 2026 (Logan: "make Aisha smarter — reads the bank statements herself, matches payments to invoices, flags
// anything that doesn't add up"). Hourly 08–20: every money-IN line on the bank (last 60 days, not matched yet) is scored
// against jobs that still owe us or have an unlinked payment: reg / KC number / surname in the bank reference, and the
// amount = what's owed, the full bill, a 50% deposit, or a payment already typed on the job. A clear winner (score ≥5,
// 2 ahead of the next, and the amount fits) is recorded: the payment goes on the job as "Bank transfer" (or the typed
// payment gets linked), the bank line gets the KC number. 17:30 Mon–Sat Sudha + Logan get the bank check: what was
// matched today, money in nobody can place, payments typed as bank transfer that aren't on the statement, customers who
// say they paid with nothing on the bank, and "maybe" matches to confirm.
// 7 Dec 2026 (Logan: "Aisha does month-end"). For a month: sales invoiced (gross / net / VAT out), costs from the
// accounts app's bills (kith_invs: net + VAT in; overheads become bills there each month), wages from the clock-ins
// (kith_shifts × the rates in Accounts → Wages), so a rough profit; VAT owed = out − in (month and quarter so far);
// parts returns still waiting for a credit (the parts person is asked to chase them). 1st of the month 09:30 to Logan +
// accounts, or any time: "month end" / "month end november".
var AI_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// 8 Dec 2026 (Logan: "more" — item 19, cash forecast). Monday 09:40 Aisha sends Logan (and accounts) the next two
// weeks: money we expect in (what customers owe now + the balance on work booked or in the workshop in the next 14
// days) against money going out (supplier POs marked to pay + two weeks' wages from last month's clock-ins + other money
// out at the bank's last-4-weeks rate, if statements are uploaded). Rough, and it says what it's missing.
// 10 Dec 2026 (Logan: Sudha counts the till at the end of the day; "sure" to Aisha asking her each evening). Mon–Sat
// at 17:15 Aisha asks Sudha for tonight's count: cash taken, cash paid out (who / what for), cash left. Her answer is
// saved in the private cash book row __cashbook__ ({ days: { 'YYYY-MM-DD': { text, at, by } } }) — the cash record
// Ramesh needs. No answer by 18:30 → asked once more. Setting tillCount: '' turns it off.
// 10 Dec 2026 (Logan: "recurring bills … we usually pay things late … Aisha can remind us, and we can forecast").
// Aisha learns the regular bills from the bank statements (money out to the same payee in 2+ different months over the
// last 6 months → monthly; ~every 3 months → quarterly), with the usual amount and day of the month. Every Monday she
// sends Logan what's due in the next 2 weeks and what looks overdue (usual date passed, no payment this cycle), the pay
// days (payroll on the 15th, the split-payroll part by the 10th) and the monthly rent saving (a third of the quarterly
// rent). The same bills go in the cash forecast. Statements must be uploaded for this to know anything.
var AI_BILL_SKIP_RE = /\bkith\b|hmrc|vat|paye|wages?|salary|payroll|transfer to|own account|loan repay|cash withdrawal|atm/i;
function aiPayeeKey(t) { return String(t.payee || t.name || t.desc || t.description || '').toLowerCase().replace(/\d{3,}|ref\b.*$|[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' '); }
function aiBills(R) {
  if (R._bills) return R._bills;
  var txs = (apSafe(function () { return aiBankTx(R); }, []) || []).filter(function (t) { return t && t.dir === 'out' && (parseFloat(t.amount) || 0) >= 5 && /^\d{4}-\d{2}-\d{2}/.test(String(t.date)); });
  var cut = apLondon(new Date(R.now - 190 * 864e5), 'yyyy-MM-dd'), g = {};
  txs.filter(function (t) { return String(t.date) >= cut; }).forEach(function (t) {
    var k = aiPayeeKey(t); if (!k || k.length < 3 || AI_BILL_SKIP_RE.test(k + ' ' + (t.why || ''))) return; (g[k] = g[k] || []).push(t); });
  var out = [];
  Object.keys(g).forEach(function (k) {
    var L = g[k].sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : 1; }), months = {};
    L.forEach(function (t) { months[String(t.date).slice(0, 7)] = 1; });
    var nm = Object.keys(months).length; if (nm < 2) return;
    var gaps = []; for (var i = 1; i < L.length; i++) gaps.push((Date.parse(L[i].date) - Date.parse(L[i - 1].date)) / 864e5);
    gaps.sort(function (a, b) { return a - b; }); var gap = gaps[Math.floor(gaps.length / 2)] || 30;
    var every = gap >= 75 ? 'quarterly' : gap >= 20 ? 'monthly' : gap >= 5 ? 'weekly' : null; if (!every) return;
    var amts = L.map(function (t) { return parseFloat(t.amount) || 0; }).sort(function (a, b) { return a - b; });
    var days = L.map(function (t) { return +String(t.date).slice(8, 10); }).sort(function (a, b) { return a - b; });
    var last = L[L.length - 1], lastMs = Date.parse(last.date + 'T12:00:00Z'), step = every === 'quarterly' ? 91 : every === 'weekly' ? 7 : 30.4;
    out.push({ key: k, name: String(last.payee || last.name || last.desc || k).slice(0, 40), every: every, amount: amts[Math.floor(amts.length / 2)], day: days[Math.floor(days.length / 2)],
      last: String(last.date).slice(0, 10), next: lastMs + step * 864e5, n: L.length, why: last.why || last.category || '' });
  });
  out.sort(function (a, b) { return a.next - b.next; });
  R._bills = out; return out;
}
function aiBillsStep(R) {
  var at = R.S.billsDigest == null ? '09:50' : R.S.billsDigest, today = apLondon(new Date(R.now), 'yyyy-MM-dd'), mins = mgLondonMins(R.now), dd = +today.slice(8, 10);
  if (!at || !R.logan || !R.logan.wa) return;
  // pay-day nudges (no names here — just the dates): the 8th for the split-payroll part, the 13th for monthly payroll
  [[8, 'paysplit', '💷 Pay reminder: the payroll part for split payroll / self-employed staff is due by the 10th.'],
   [13, 'paymonth', '💷 Pay reminder: last month\'s payroll is due on the 15th.']].forEach(function (x) {
    var k = x[1] + ':' + today.slice(0, 7); if (dd === x[0] && mins >= 9 * 60 && mins < 13 * 60 && !R.items[k]) { R.items[k] = R.now; R.say(R.logan, x[2], null); } });
  // weekly cash pay — Fridays (Logan 10 Dec: "probably Friday"): Sudha checks there's enough cash in the till by 10:00
  var wpd = R.S.weeklyPayDay == null ? '5' : String(R.S.weeklyPayDay);
  if (wpd && apLondon(new Date(R.now), 'u') === wpd && mins >= 10 * 60 && mins < 14 * 60 && !R.items['wkpay:' + today]) {
    R.items['wkpay:' + today] = R.now;
    var sp = R.staff.filter(function (x) { return x.wa && /^sudha$/i.test(x.name); })[0] || R.logan;
    R.sayNow(sp, '💷 Weekly cash pay is today — please check there\'s enough cash in the till, and put each payment (who, how much) in tonight\'s till count.', null, 'Aisha'); }
  // rent: a third set aside on the 1st
  var bills = aiBills(R), rent = bills.filter(function (b) { return b.every === 'quarterly' && /rent|landlord|estate|property/i.test(b.key + ' ' + b.why); })[0];
  if (dd === 1 && mins >= 9 * 60 && mins < 13 * 60 && !R.items['rentsave:' + today.slice(0, 7)]) { R.items['rentsave:' + today.slice(0, 7)] = R.now;
    R.say(R.logan, '💷 Rent saving: put ' + (rent ? '£' + Math.round(rent.amount / 3).toLocaleString('en-GB') + ' (a third of the quarterly £' + Math.round(rent.amount).toLocaleString('en-GB') + ')' : 'a third of the quarterly rent') + ' aside this month.' + (rent ? ' Next rent due about ' + apLondon(new Date(rent.next), 'd MMM') + '.' : ' (I can\'t see the rent in the bank statements yet — tell me the amount.)'), null); }
  // Monday digest
  if (apLondon(new Date(R.now), 'u') !== '1' || mins < mgMins(at) || mins >= mgMins(at) + 120 || R.items['bills:' + today]) return;
  R.items['bills:' + today] = R.now;
  var horizon = R.now + 14 * 864e5, txs = apSafe(function () { return aiBankTx(R); }, []) || [];
  var latest = txs.reduce(function (a, t) { return t && String(t.date) > a ? String(t.date) : a; }, '');
  var due = bills.filter(function (b) { return b.every !== 'weekly' && b.next <= horizon; });
  var late = due.filter(function (b) { return b.next < R.now - 3 * 864e5; }), soon = due.filter(function (b) { return late.indexOf(b) < 0; });
  var line = function (b) { return '• ' + b.name + ' — ~£' + Math.round(b.amount).toLocaleString('en-GB') + ' (' + b.every + ', usually around the ' + b.day + apOrd(b.day) + '; last paid ' + b.last + ')'; };
  var tot = due.reduce(function (a, b) { return a + b.amount; }, 0);
  var text = '💷 Bills — next 2 weeks' + (bills.length ? '' : '') + '\n' +
    (late.length ? '\nLooks overdue (usual date passed, no payment seen):\n' + late.map(line).join('\n') + '\n' : '') +
    (soon.length ? '\nDue soon:\n' + soon.map(line).join('\n') + '\n' : '') +
    (due.length ? '\nAbout £' + Math.round(tot).toLocaleString('en-GB') + ' in total.' : bills.length ? 'Nothing due in the next 2 weeks from what the bank shows.' : 'I can\'t see any regular bills yet — I learn them from the bank statements.') +
    '\nPay: payroll on the 15th; split-payroll part by the 10th.' + (rent ? '\nRent: ~£' + Math.round(rent.amount).toLocaleString('en-GB') + ' a quarter, next about ' + apLondon(new Date(rent.next), 'd MMM') + ' — £' + Math.round(rent.amount / 3).toLocaleString('en-GB') + ' a month aside.' : '') +
    (latest && latest < apLondon(new Date(R.now - 10 * 864e5), 'yyyy-MM-dd') ? '\n⚠️ Bank statements stop at ' + latest + ' — upload the latest so this is right (anything paid since then shows as overdue).' : '');
  R.say(R.logan, text, null);
  mgAct(R, 'note', null, 'Logan', mgT(R) + 'Aisha sent the bills for the next 2 weeks (' + due.length + ')', null, text, 'Aisha');
}
function apOrd(n) { n = +n; return (n % 100 >= 11 && n % 100 <= 13) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'; }
// A till count reply is caught before anything else reads it (it names regs, which other handlers would take as notes)
function aiTillReply(R, p, m) {
  if (!p || !/^sudha$/i.test(p.name) || !m || !m.text) return false;
  var day = apLondon(new Date(m.t || R.now), 'yyyy-MM-dd'), st = R.items['till:' + day];
  if (!st || st.got || (m.t || 0) < st.t) return false;
  if (!(/\b(in|taken|cash|till)\b[\s\S]*\d/i.test(m.text) && /\b(out|left|paid out|remaining|float)\b/i.test(m.text))) return false;
  m.used = true; st.got = m.t || R.now;
  if (R.live) apCasRow('__cashbook__', function (d) { d = d || {}; d.days = d.days || {}; d.days[day] = { text: apOneLine(m.text, 600), at: apTs(new Date(st.got)), by: p.name }; return d; });
  var put = []; apSafe(function () { put = aiTillPayments(R, m.text, st.got); });
  R.sayNow(p, '💷 Thanks ' + p.name + ' — today\'s till is in the cash book.' + (put.length ? '\nCash put on the jobs: ' + put.join(', ') + '.' : ''), null, 'Aisha');
  mgAct(R, 'answer', null, p.name, mgT(R) + 'Till count saved for ' + day + (put.length ? ' — cash on ' + put.join(', ') : ''), null, m.text, 'Aisha');
  return true;
}
function aiTillPayments(R, text, t) {
  var out = [], at = apTs(new Date(t || R.now)), re = /\b([A-Z]{2}\d{2}\s?[A-Z]{3}|KC\s*-?\s*\d{3,6})\b[^£\d]{0,25}£?\s?(\d{1,5}(?:\.\d\d)?)|£?\s?(\d{1,5}(?:\.\d\d)?)\s+(?:for|from)\s+([A-Z]{2}\d{2}\s?[A-Z]{3})\b/gi, m;
  var T = String(text || '').toUpperCase();
  while ((m = re.exec(T))) {
    var ref = (m[1] || m[4] || '').replace(/\s/g, ''), amt = parseFloat(m[2] || m[3]); if (!ref || !(amt > 0)) continue;
    var deposit = /DEPOSIT|DEP\b/.test(T.slice(Math.max(0, m.index - 5), re.lastIndex + 12));
    var js = /^KC/.test(ref) ? mgKcJobs(R, ref) : R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) { return mgReg(j) === ref && j.stage !== 'lost' && !(j.paid && !deposit); });
    if (js.length !== 1) continue;
    var j = js[0]; if ((j.payments || []).some(function (x) { return x && /cash/i.test(x.method || '') && Math.abs((parseFloat(x.amount || x.amt) || 0) - amt) < 0.01; })) continue;
    var pay = { amount: amt, amt: amt, method: 'cash', at: at, by: 'Sudha (till count)', deposit: deposit || undefined };
    if (R.live) apCasJob(j.id, function (x) { if ((x.payments || []).some(function (y) { return y && /cash/i.test(y.method || '') && Math.abs((parseFloat(y.amount || y.amt) || 0) - amt) < 0.01; })) return null;
      x.payments = (x.payments || []).concat([pay]); if (deposit) { x.depositConfirmed = x.depositConfirmed || at; x.depositMethod = 'cash'; } else x.payMethod = x.payMethod || 'Cash';
      if (aiTotal(x) && aiPaidSoFar(x) >= aiTotal(x) - 0.5) { x.payStatus = 'Paid'; x.paid = true; x.paidAt = x.paidAt || at; x.payBalance = 0; }
      x.log = (x.log || []).concat([{ t: apTs(), s: '💷 £' + amt.toFixed(2) + ' cash' + (deposit ? ' deposit' : '') + ' — from Sudha\'s till count (Aisha)' }]); return x; });
    j.payments = (j.payments || []).concat([pay]);
    out.push(mgReg(j) + ' £' + amt.toFixed(2) + (deposit ? ' deposit' : ''));
  }
  return out;
}
// 10 Dec 2026 (Logan: "credit with BCA … 90 days to pay … that needs to be tracked"). Cars in Accounts → Cars bought &
// sold with "days to pay back" set (e.g. 90) and no "paid off" date: Aisha tells Logan at 60, 75 and 85 days and on
// the due date, and the day a financed car is marked sold ("sold — pay BCA back now"). Once a day, 9–1.
function aiCarFinance(R) {
  var mins = mgLondonMins(R.now), today = apLondon(new Date(R.now), 'yyyy-MM-dd'); if (mins < 9 * 60 || mins >= 13 * 60 || R.items['carfin:' + today] || !R.logan || !R.logan.wa) return;
  R.items['carfin:' + today] = R.now;
  var res = apSb('kith_bank_tx?select=id,data&id=like.CAR-*'), cars = (res && res.code < 300 && Array.isArray(res.data) ? res.data : []).map(function (r) { return r.data; })
    .filter(function (c) { return c && c.kind === 'car' && (+c.financeDays > 0) && !c.financePaidOn && /^\d{4}-\d{2}-\d{2}/.test(String(c.boughtOn)); });
  var lines = [];
  cars.forEach(function (c) {
    var bought = Date.parse(String(c.boughtOn).slice(0, 10) + 'T12:00:00Z'), due = bought + c.financeDays * 864e5, left = Math.round((due - R.now) / 864e5), age = Math.round((R.now - bought) / 864e5);
    var amt = (+c.buyPrice || 0) + (+c.buyFees || 0), k = 'carfinT:' + c.id, told = R.items[k] || {};
    var name = [c.reg, c.makeModel].filter(Boolean).join(' · '), why = null;
    if (c.soldPrice > 0 && !told.sold) { told.sold = R.now; why = 'SOLD — pay the finance back now'; }
    else [[60, 't60'], [75, 't75'], [85, 't85'], [c.financeDays, 'tdue']].forEach(function (x) { if (!why && age >= x[0] && !told[x[1]]) { told[x[1]] = R.now; why = left <= 0 ? 'DUE TODAY / OVERDUE' : left + ' days left'; } });
    R.items[k] = told;
    if (why) lines.push('• ' + name + ' — ~£' + Math.round(amt).toLocaleString('en-GB') + ' (bought ' + String(c.boughtOn).slice(0, 10) + ', due ' + apLondon(new Date(due), 'd MMM') + '): ' + why);
  });
  if (!lines.length) return;
  R.sayNow(R.logan, '🚗💷 Car finance to pay back:\n' + lines.join('\n') + '\nWhen it\'s paid, put the date in "Finance paid off on" (Accounts → Cars bought & sold).', null, 'Aisha');
  mgAct(R, 'note', null, 'Logan', mgT(R) + 'Car finance reminder (' + lines.length + ')', null, lines.join('\n'), 'Aisha');
}
function aiTillCount(R) {
  var at = R.S.tillCount == null ? '17:15' : R.S.tillCount, dow = apLondon(new Date(R.now), 'u'); if (!at || dow === '7') return;
  var day = apLondon(new Date(R.now), 'yyyy-MM-dd'), mins = mgLondonMins(R.now), k = 'till:' + day, st = R.items[k];
  var p = R.staff.filter(function (x) { return x.wa && /^sudha$/i.test(x.name); })[0]; if (!p) return;
  if (st && !st.got) {
    var rep = mgReplyAfter(R, 'Aisha', p.wa, st.t) || mgReplyAfter(R, 'Joseph', p.wa, st.t);
    if (rep && /\d/.test(rep.text)) { rep.used = true; st.got = rep.t;
      if (R.live) apCasRow('__cashbook__', function (d) { d = d || {}; d.days = d.days || {}; d.days[day] = { text: apOneLine(rep.text, 600), at: apTs(new Date(rep.t)), by: p.name }; return d; });
      // 10 Dec (Logan: "if they pay cash, it must be noted down it was paid by cash"): each "REG amount" in the count is
      // put on that job as a CASH payment (once — skipped if a cash payment of that amount is already on it)
      var put = []; apSafe(function () { put = aiTillPayments(R, rep.text, rep.t); });
      R.sayNow(p, '💷 Thanks ' + p.name + ' — today\'s till is in the cash book.' + (put.length ? '\nCash put on the jobs: ' + put.join(', ') + '.' : ''), null, 'Aisha');
      mgAct(R, 'answer', null, p.name, mgT(R) + 'Till count saved for ' + day, null, rep.text, 'Aisha'); return; }
    if (!st.again && mins >= 18 * 60 + 30) { st.again = R.now; R.sayNow(p, '💷 ' + p.name + ', just the till count for today please — cash taken, cash paid out (who / what for) and what\'s left.', null, 'Aisha'); }
    return;
  }
  if (st || mins < mgMins(at) || mins >= mgMins(at) + 180) return;
  R.items[k] = { t: R.now };
  R.sayNow(p, '💷 Hi ' + p.name + ', end-of-day till count please:\n• cash taken today — and which reg each payment or deposit was for\n• cash paid out — to who and what for\n• cash left in the till\ne.g. "in 240 (AB12CDE deposit 100, XY34ZZZ 140), out 100 painting, 20 milk, left 320". It goes in the cash book for Ramesh.', null, 'Aisha');
  mgAct(R, 'ask', null, p.name, mgT(R) + 'Asked Sudha for the till count', null, null, 'Aisha');
}
// After each VAT quarter (quarters end Jan/Apr/Jul/Oct), on the 1st working day Aisha sends Sudha the pack Ramesh asks
// for: the quarter's sales and invoice totals from the system, plus the checklist (till/sales report, all invoices —
// sales and supplier bills — bank statements for every account, the cash book). Reminded on the 10th if not marked sent
// ("VAT SENT"). Due date for the return: 1 month + 7 days after the quarter ends.
function aiVatPack(R) {
  if (R.S.vatPack === false || R.S.vatPack === '') return;
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), mo = +today.slice(5, 7), yr = +today.slice(0, 4), dd = +today.slice(8, 10);
  var endMo = mo - 1 < 1 ? 12 : mo - 1, endYr = mo - 1 < 1 ? yr - 1 : yr;
  if (((endMo - (AI_VAT_STAGGER === 0 ? 3 : AI_VAT_STAGGER)) % 3 + 3) % 3 !== 0) return;     // last month wasn't a quarter end
  var dow = apLondon(new Date(R.now), 'u'), mins = mgLondonMins(R.now); if (dow === '6' || dow === '7' || mins < 9 * 60 || mins >= 17 * 60) return;
  var key = 'vatpack:' + endYr + '-' + ('0' + endMo).slice(-2), st = R.items[key];
  var p = R.staff.filter(function (x) { return x.wa && /^sudha$/i.test(x.name); })[0] || R.logan; if (!p || !p.wa) return;
  var months = [0, 1, 2].map(function (i) { var m = endMo - 2 + i, y = endYr; if (m < 1) { m += 12; y--; } return y + '-' + ('0' + m).slice(-2); });
  var nice = function (ym) { return apLondon(new Date(ym + '-15T12:00:00Z'), 'MMM yyyy'); };
  var dueD = new Date(Date.UTC(endYr, endMo, 0, 12) + 0); dueD = new Date(Date.UTC(dueD.getUTCFullYear(), dueD.getUTCMonth() + 2, 7, 12)); var due = apLondon(dueD, 'd MMM yyyy');   // quarter end + 1 month + 7 days
  if (!st) {
    var f = months.map(function (ym) { return apSafe(function () { return aiMonthFigures(R, ym); }, null); }).filter(Boolean);
    var sum = function (k) { return f.reduce(function (a, x) { return a + (parseFloat(x[k]) || 0); }, 0); };
    R.items[key] = { t: R.now, to: p.name };
    R.sayNow(p, '💷 ' + p.name + ', the VAT quarter ' + nice(months[0]) + ' – ' + nice(months[2]) + ' has ended. Ramesh needs the pack (return due ' + due + '):\n' +
      '• Till / sales report for the 3 months\n• All invoices — our sales invoices and supplier bills\n• Bank statements for the 3 months — Metro and Revolut\n• The cash book (till counts)\n' +
      (f.length ? '\nFrom the system: invoiced £' + Math.round(sum('gross')).toLocaleString('en-GB') + ' inc VAT, VAT on sales ~£' + Math.round(sum('vatOut')).toLocaleString('en-GB') + ', VAT on costs ~£' + Math.round(sum('vatIn')).toLocaleString('en-GB') + ' (estimate — Ramesh does the real return).\n' : '') +
      '\nEmail it to info@rameshandco.co.uk, then reply "VAT SENT".', null, 'Aisha');
    mgAct(R, 'ask', null, p.name, mgT(R) + 'VAT pack checklist sent for ' + nice(months[2]), null, null, 'Aisha');
    return;
  }
  if (!st.sent) { var rep = mgReplyAfter(R, 'Aisha', p.wa, st.t) || mgReplyAfter(R, 'Joseph', p.wa, st.t);
    if (rep && /vat\s*(pack\s*)?sent|sent.*(ramesh|vat)/i.test(rep.text)) { rep.used = true; st.sent = rep.t; R.sayNow(p, '✅ Thanks — VAT pack marked as sent to Ramesh.', null, 'Aisha'); return; }
    if (!st.again && dd >= 10) { st.again = R.now; R.sayNow(p, '💷 Reminder: has the VAT pack gone to Ramesh? The return is due ' + due + '. Reply "VAT SENT" once it has.', null, 'Aisha');
      if (R.logan && R.logan.wa && R.logan !== p) R.say(R.logan, '💷 VAT pack for the quarter to ' + nice(months[2]) + ' not marked as sent to Ramesh yet (return due ' + due + ').', null); } }
}
function aiCashForecast(R, force) {
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), mins = mgLondonMins(R.now);
  var at = R.S.cashForecast == null ? '09:40' : R.S.cashForecast;
  if (!force && (!at || apLondon(new Date(R.now), 'u') !== '1' || mins < mgMins(at) || mins >= mgMins(at) + 120 || R.items['cashfc:' + today])) return null;
  R.items['cashfc:' + today] = R.now;
  var end = apLondon(new Date(R.now + 14 * 864e5), 'yyyy-MM-dd'), jobs = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) { return !mgOwnCompany(j); });
  var gbp = function (n) { return '£' + Math.round(n).toLocaleString('en-GB'); }, notes = [];
  var owedJ = jobs.filter(function (j) { return ['accounts', 'receivable'].indexOf(j.stage) >= 0 && !j.paid && !/^paid/i.test(String(j.payStatus || '')); });
  var owed = owedJ.reduce(function (a, j) { return a + aiBalance(j); }, 0), old = owedJ.filter(function (j) { return R.now - (mgStageSince(j) || R.now) > 30 * 864e5; }).reduce(function (a, j) { return a + aiBalance(j); }, 0);
  var workJ = jobs.filter(function (j) { return ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog', 'done'].indexOf(j.stage) >= 0 && (!j.bookedFor || j.bookedFor <= end); });
  var work = workJ.reduce(function (a, j) { return a + aiBalance(j); }, 0), noPrice = workJ.filter(function (j) { return !aiTotal(j); }).length;
  var sup = apSafe(function () { return aiToPay(R); }, { list: [], total: 0 }) || { list: [], total: 0 };
  var lastM = apLondon(new Date(Date.parse(today.slice(0, 7) + '-01T12:00:00Z') - 5 * 864e5), 'yyyy-MM');
  var wf = apSafe(function () { return aiMonthFigures(R, lastM); }, null), wages = wf && wf.wages ? wf.wages * 14 / 30.4 : null;
  if (wages == null) notes.push('wages (no clock-ins/rates for last month)');
  var txs = apSafe(function () { return aiBankTx(R); }, []) || [], from = apLondon(new Date(R.now - 28 * 864e5), 'yyyy-MM-dd');
  var outs = txs.filter(function (t) { return t && t.dir === 'out' && String(t.date) >= from && !/wage|salary|payroll/i.test([t.why, t.payee, t.desc].join(' ')); });
  var latest = txs.reduce(function (a, t) { return t && String(t.date) > a ? String(t.date) : a; }, '');
  var other = outs.length && latest >= apLondon(new Date(R.now - 10 * 864e5), 'yyyy-MM-dd') ? outs.reduce(function (a, t) { return a + (parseFloat(t.amount) || 0); }, 0) / 2 : null;
  if (other == null) notes.push('other bills (bank statements ' + (latest ? 'stop at ' + latest : 'not uploaded') + ')');
  // 10 Dec: when the bank shows the regular bills, count those due in the next 2 weeks (instead of the rough "other money out")
  var billsDue = (apSafe(function () { return aiBills(R); }, []) || []).filter(function (b) { return b.every !== 'weekly' && b.next <= R.now + 14 * 864e5; });
  var billsT = billsDue.reduce(function (a, b) { return a + b.amount; }, 0); if (billsDue.length) other = null;
  var inT = owed + work, outT = sup.total + (wages || 0) + (other || 0) + billsT;
  var text = '📈 Cash — next 2 weeks (to ' + apLondon(new Date(R.now + 14 * 864e5), 'EEE d MMM') + ')\n' +
    'IN (expected): ' + gbp(inT) + '\n• Owed to us now: ' + gbp(owed) + ' on ' + owedJ.length + (old ? ' (' + gbp(old) + ' over 30 days — least likely)' : '') +
    '\n• Work booked / in the workshop: ' + gbp(work) + ' on ' + workJ.length + ' jobs' + (noPrice ? ' (' + noPrice + ' with no price yet)' : '') +
    '\nOUT (expected): ' + gbp(outT) + '\n• Suppliers marked to pay: ' + gbp(sup.total) + ' (' + sup.list.length + ')' +
    (wages != null ? '\n• Wages, 2 weeks: ~' + gbp(wages) : '') + (other != null ? '\n• Other money out (bank, last 4 weeks ÷ 2): ~' + gbp(other) : '') + (billsDue.length ? '\n• Regular bills due (' + billsDue.length + '): ~' + gbp(billsT) : '') +
    '\n\n' + (inT - outT >= 0 ? '✅ About ' + gbp(inT - outT) + ' ahead' : '⚠️ About ' + gbp(outT - inT) + ' short') + ' if customers pay on time.' +
    (old > (inT - outT) && old > 0 && inT - outT > 0 ? ' Most of that depends on old debts coming in.' : '') +
    (notes.length ? '\nNot counted: ' + notes.join('; ') + '.' : '');
  [R.logan].concat(R.staff.filter(function (p) { return mgHas(p, 'accounts'); })).filter(function (p, i, a) { return p && p.wa && a.indexOf(p) === i; })
    .forEach(function (p) { R.sayNow(p, text, null, 'Aisha'); });
  mgAct(R, 'note', null, 'Logan', mgT(R) + 'Aisha sent the 2-week cash forecast', null, text, 'Aisha');
  return text;
}
var AI_VAT_STAGGER = 1;   // VAT quarters end Jan/Apr/Jul/Oct (Logan 10 Dec) — keep in step with accounts.html VAT_STAGGER
function aiMonthFigures(R, ym) {
  var inM = function (d) { return String(d || '').slice(0, 7) === ym; }, gbpN = function (n) { return Math.round(n * 100) / 100; };
  var day = function (ts) { return ts ? apLondon(new Date(ts), 'yyyy-MM-dd') : ''; };
  var inv = aiPastJobs(R).filter(function (j) { return inM(day(mgParseTs(j.invoicedAt))); });
  var f = { ym: ym, n: inv.length, gross: 0, vatOut: 0, costNet: 0, vatIn: 0, bills: 0, sup: {}, wages: null, wageHours: 0, noRate: [] };
  inv.forEach(function (j) { var g = aiTotal(j); f.gross += g; f.vatOut += aiVatOf(j, g); });
  f.net = f.gross - f.vatOut;
  apSafe(function () {
    for (var off = 0; off < 5000; off += 1000) {
      var r = apSb('kith_invs?select=id,data&order=id&limit=1000&offset=' + off); if (!r || r.code >= 300 || !Array.isArray(r.data)) break;
      r.data.forEach(function (x) { var b = x.data || {}; if (b.type === 'Credit Note' || b.deleted) return; var d = b.date || String(b.createdAt || '').slice(0, 10);
        if (!/^\d{4}-\d\d/.test(d)) { var t = mgParseTs(b.createdAt); d = t ? day(t) : ''; } if (!inM(d)) return;
        var n = parseFloat(b.net) || 0, v = parseFloat(b.vat) || 0; f.costNet += n; f.vatIn += v; f.bills++; var k = b.supplier || '?'; f.sup[k] = (f.sup[k] || 0) + n + v; });
      if (r.data.length < 1000) break;
    }
  });
  apSafe(function () {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7), from = ym + '-01T00:00:00Z', to = (m === 12 ? (y + 1) + '-01' : y + '-' + ('0' + (m + 1)).slice(-2)) + '-01T00:00:00Z';
    var st = apSb('kith_staff?select=*'), sh = apSb('kith_shifts?select=staff_id,clock_in,clock_out&clock_in=gte.' + from + '&clock_in=lt.' + to + '&limit=5000');
    var rt = apSb('kith_bank_tx?select=id,data&id=like.RATE-*');
    if (!st || st.code >= 300 || !sh || sh.code >= 300) return;
    var rates = {}; ((rt && rt.data) || []).forEach(function (r) { rates[String(r.id).replace(/^RATE-/, '')] = r.data || {}; });
    var by = {}; (st.data || []).forEach(function (p) { var r = rates[p.id] || {}; by[p.id] = { name: p.name, rate: +r.rate || +p.hourly_rate || 0, dayRate: +r.dayRate || +p.day_rate || 0, payBy: r.payBy || p.pay_by || 'hour', mins: 0, days: {} }; });
    (sh.data || []).forEach(function (x) { var b = by[x.staff_id]; if (!b || !x.clock_out) return; b.mins += Math.max(0, (Date.parse(x.clock_out) - Date.parse(x.clock_in)) / 60e3); b.days[String(x.clock_in).slice(0, 10)] = 1; });
    f.wages = 0; Object.keys(by).forEach(function (k) { var b = by[k]; if (!b.mins) return; f.wageHours += b.mins / 60;
      var c = b.payBy === 'day' ? Object.keys(b.days).length * b.dayRate : b.mins / 60 * b.rate; f.wages += c; if (!c) f.noRate.push(b.name); });
  });
  f.profit = f.net - f.costNet - (f.wages || 0); f.vatDue = f.vatOut - f.vatIn;
  ['gross', 'vatOut', 'net', 'costNet', 'vatIn', 'profit', 'vatDue'].forEach(function (k) { f[k] = gbpN(f[k]); });
  return f;
}
function aiMonthText(R, ym) {
  var g = function (n) { return '£' + Math.round(n).toLocaleString('en-GB'); }, f = aiMonthFigures(R, ym);
  var name = AI_MONTHS[+ym.slice(5, 7) - 1]; name = name.charAt(0).toUpperCase() + name.slice(1) + ' ' + ym.slice(0, 4);
  // 10 Dec 2026 (Logan): VAT quarters end Jan / Apr / Jul / Oct (AI_VAT_STAGGER 1) — the months of this quarter so far
  var mo = +ym.slice(5, 7), yr = +ym.slice(0, 4), back = ((mo - (AI_VAT_STAGGER === 0 ? 3 : AI_VAT_STAGGER)) % 3 + 3) % 3, qMonths = [];
  for (var k = back; k >= 1; k--) { var mm = mo - k, yy = yr; if (mm < 1) { mm += 12; yy--; } qMonths.push(yy + '-' + ('0' + mm).slice(-2)); }
  qMonths.push(ym);
  var qv = qMonths.length > 1 ? qMonths.map(function (x) { return x === ym ? f : aiMonthFigures(R, x); }).reduce(function (a, x) { return a + x.vatDue; }, 0) : f.vatDue;
  var top = Object.keys(f.sup).sort(function (a, b) { return f.sup[b] - f.sup[a]; }).slice(0, 5);
  var L = ['📒 Month end — ' + name + ' (Aisha)',
    '• Sales invoiced: ' + f.n + ' jobs, ' + g(f.gross) + ' inc VAT = ' + g(f.net) + ' net + ' + g(f.vatOut) + ' VAT',
    '• Costs (bills in the accounts app): ' + f.bills + ' bills, ' + g(f.costNet) + ' net + ' + g(f.vatIn) + ' VAT' + (top.length ? ' — biggest: ' + top.map(function (k) { return k + ' ' + g(f.sup[k]); }).join(', ') : ''),
    '• Wages (clock-ins × rates): ' + (f.wages == null ? 'couldn\'t read the clock-ins' : g(f.wages) + ' for ' + Math.round(f.wageHours) + ' h' + (f.noRate.length ? ' — no rate set for ' + f.noRate.join(', ') : '')),
    '• Rough profit: ' + g(f.profit) + (f.net ? ' (' + Math.round(f.profit / f.net * 100) + '% of net sales)' : '') + ' — sales net − bills net − wages',
    '• VAT: ' + g(f.vatOut) + ' out − ' + g(f.vatIn) + ' in = ' + g(f.vatDue) + ' for the month' + (qMonths.length > 1 ? '; quarter so far ' + g(qv) : '') + ' (estimate — check against the return)'];
  var ro = (R.pos || []).filter(function (p) { return p && !p.creditReceived && (p.status === 'Return Requested' || p.status === 'Returned'); });
  if (ro.length) L.push('• Supplier credits still to come: ' + ro.length + ' — ' + ro.slice(0, 8).map(function (p) { return (p.supplier || '?') + ' ' + (p.num || p.id); }).join(', '));
  if (!f.bills) L.push('⚠ No bills for the month in the accounts app yet — costs and VAT in will be too low until they\'re added.');
  return { text: L.join('\n'), ro: ro, f: f };
}
function aiMonthEnd(R) {
  if (apLondon(new Date(R.now), 'd') !== '1') return;
  var mins = mgLondonMins(R.now), ym = apLondon(new Date(R.now - 2 * 864e5), 'yyyy-MM');
  if (mins < 9 * 60 + 30 || mins > 12 * 60 || R.items['monthend:' + ym]) return;
  R.items['monthend:' + ym] = R.now;
  var m = aiMonthText(R, ym);
  [R.logan].concat(R.staff.filter(function (p) { return mgHas(p, 'accounts') && !mgHas(p, 'director'); })).filter(function (p, i, a) { return p && p.wa && a.indexOf(p) === i; }).forEach(function (p) { R.sayNow(p, m.text, null, 'Aisha'); });
  if (m.ro.length) { var pp = mgPickRole(R, 'parts'); if (pp) R.sayNow(pp, '💷 Month end: ' + m.ro.length + ' parts return' + (m.ro.length > 1 ? 's are' : ' is') + ' still waiting for a credit — ' + m.ro.slice(0, 10).map(function (p) { return (p.supplier || '?') + ' ' + (p.num || p.id); }).join(', ') + '. Please chase each supplier and mark the credit received.', null, 'Aisha'); }
}
function aiMonthCommand(R, p, text) {
  if (!p || !(p === R.logan || mgHas(p, 'director') || mgHas(p, 'accounts'))) return false;
  var t = String(text || '').toLowerCase().trim(), m = t.match(/^(?:aisha[,:]?\s*)?(?:month[\s-]?end|p\s*&\s*l|profit and loss)(?:\s+(?:for\s+)?([a-z]+))?(?:\s+(\d{4}))?\W*$/);
  if (!m) return false;
  var ym = apLondon(new Date(R.now), 'yyyy-MM');
  if (m[1]) { var i = AI_MONTHS.map(function (x) { return x.slice(0, 3); }).indexOf(m[1].slice(0, 3)); if (i >= 0) { var y = m[2] || (i + 1 > +ym.slice(5, 7) ? +ym.slice(0, 4) - 1 : ym.slice(0, 4)); ym = y + '-' + ('0' + (i + 1)).slice(-2); } else if (m[1] !== 'this') ym = apLondon(new Date(R.now - 28 * 864e5), 'yyyy-MM'); }
  R.sayNow(p, aiMonthText(R, ym).text + (ym === apLondon(new Date(R.now), 'yyyy-MM') ? '\n(month so far)' : ''), null, 'Aisha');
  return true;
}
function aiBankScore(R, t, j) {
  var ref = String([t.payee, t.desc, t.ref].join(' ')).toUpperCase(), flat = ref.replace(/[^A-Z0-9]/g, '');
  var amt = Math.round((parseFloat(t.amount) || 0) * 100) / 100, sc = 0, why = [], amtFit = '';
  var reg = String(j.reg || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (reg.length >= 5 && flat.indexOf(reg) >= 0) { sc += 3; why.push('reg'); }
  var kc = String(mgKc(R, j) || '').replace(/\D/g, ''); if (kc.length >= 3 && new RegExp('(KC\\W*|INV\\W*|\\b)' + kc + '\\b').test(ref)) { sc += 3; why.push('job no'); }
  var nm = String(j.name || '').toUpperCase().split(/\s+/).filter(function (w) { return w.length >= 3; });
  if (nm.length > 1 && ref.indexOf(nm[nm.length - 1]) >= 0) { sc += 2; why.push('surname'); } else if (nm[0] && new RegExp('\\b' + nm[0] + '\\b').test(ref)) { sc += 1; why.push('name'); }
  var tot = aiTotal(j), bal = aiBalance(j), near = function (x) { return x && Math.abs(x - amt) < 0.02; };
  var typed = (j.payments || []).filter(function (p) { return p && !p.bankTx && Math.abs(aiPayAmt(p) - amt) < 0.5; })[0];
  if (typed) { sc += 3; amtFit = 'typed'; } else if (near(bal) && bal) { sc += 3; amtFit = 'balance'; } else if (near(tot)) { sc += 2; amtFit = 'total'; } else if (near(Math.round(tot * 50) / 100)) { sc += 2; amtFit = 'deposit'; }
  if (amtFit) why.push(amtFit === 'typed' ? 'amount = payment on the job' : 'amount = ' + amtFit);
  return { sc: sc, why: why, amtFit: amtFit, typed: typed };
}
function aiBankRecord(R, t, j, why, by) {
  var amt = Math.round((parseFloat(t.amount) || 0) * 100) / 100, kcNo = mgKc(R, j) || '';
  t.matchJob = j.id; if (!R.live) return;
  apCasJob(j.id, function (x) {
    x.payments = x.payments || [];
    var ty = x.payments.filter(function (p) { return p && !p.bankTx && Math.abs(aiPayAmt(p) - amt) < 0.5; })[0];
    if (ty) { ty.bankTx = t.id; ty.bankDate = t.date; if (!ty.method) ty.method = 'Bank transfer'; }
    else x.payments.push({ amt: amt, amount: amt, method: 'Bank transfer', at: apTs(new Date(Date.parse(t.date + 'T12:00:00Z') || R.now)), ts: Date.parse(t.date + 'T12:00:00Z') || R.now, by: by + ' (bank match)', bankTx: t.id });
    var tot = aiTotal(x), paid = aiPaidSoFar(x);
    if (tot && paid >= tot - 0.5) { x.payStatus = 'Paid'; x.payMethod = x.payMethod || 'Bank transfer'; x.payBalance = 0; if (!x.paidAt) x.paidAt = apTs(new Date(R.now)); }
    else if (paid > 0) { x.payStatus = 'Part paid'; x.payBalance = Math.round((tot - paid) * 100) / 100; }
    x.log = (x.log || []).concat([{ t: apTs(new Date(R.now)), s: '🏦 ' + by + ' matched £' + amt.toFixed(2) + ' on the bank (' + t.date + ', ' + apOneLine(t.payee || t.desc || '', 30) + ')' }]);
    return x; });
  var res = apSb('kith_bank_tx?select=id,data&id=eq.' + encodeURIComponent(t.id)), row = res && Array.isArray(res.data) && res.data[0];
  if (row) { var d = JSON.parse(JSON.stringify(row.data)); d.matchJob = j.id; d.kc = d.kc || kcNo; d.matchBy = by; d.matchAt = apTs(new Date(R.now)); d.matchWhy = why;
    apSb('kith_bank_tx?id=eq.' + encodeURIComponent(t.id), { method: 'patch', body: { data: d, updated_at: new Date().toISOString() } }); }
}
// "£120 is KC-1234" (Sudha / Logan) → that money-in line goes on that job.
function aiBankCommand(R, p, text) {
  if (!p || !(p === R.logan || mgHas(p, 'director') || mgHas(p, 'accounts'))) return false;
  var m = String(text || '').match(/£\s*([\d,]+(?:\.\d{1,2})?)\s*(?:is|=|was|for|from|→|->)\s*(?:job\s*)?(KC\W*\d{2,6})/i); if (!m) return false;
  var amt = parseFloat(m[1].replace(/,/g, '')), jobs = mgKcJobs(R, m[2]); if (!jobs.length) { R.sayNow(p, 'I can\'t find ' + m[2].toUpperCase() + '.', null, 'Aisha'); return true; }
  var j = R.jobsById[jobs[0].id] || jobs[0];
  var t = aiBankTx(R).filter(function (x) { return x.dir === 'in' && !x.matchJob && Math.abs((parseFloat(x.amount) || 0) - amt) < 0.02; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); })[0];
  if (!t) { R.sayNow(p, 'I can\'t see an unmatched £' + amt.toFixed(2) + ' coming in on the bank — has that statement been uploaded?', null, 'Aisha'); return true; }
  aiBankRecord(R, t, j, 'told by ' + p.name, p.name);
  R.sayNow(p, '🏦 Done — £' + amt.toFixed(2) + ' (' + t.date + ', ' + apOneLine(t.payee || t.desc || '', 30) + ') is on ' + (mgKc(R, j) || j.id) + ' ' + mgVehLine(j) + '. ' + (aiBalance(j) - amt > 0.5 ? '£' + (aiBalance(j) - amt).toFixed(2) + ' still to pay.' : 'Paid in full.'), null, 'Aisha');
  return true;
}
function aiBankMatch(R) {
  var mins = mgLondonMins(R.now), day = apLondon(new Date(R.now), 'yyyy-MM-dd'), hr = apLondon(new Date(R.now), 'yyyy-MM-dd HH');
  if (mins < 8 * 60 || mins > 20 * 60 || R.items['bankmatch:' + hr]) return;
  R.items['bankmatch:' + hr] = R.now;
  var tx = aiBankTx(R); if (!tx.length) return;
  var cut = apLondon(new Date(R.now - 60 * 864e5), 'yyyy-MM-dd');
  var jobs = aiPastJobs(R).filter(function (j) { return aiTotal(j) && (aiBalance(j) > 0.5 || (j.payments || []).some(function (p) { return p && !p.bankTx; })); });
  var ins = tx.filter(function (t) { return t && t.dir === 'in' && String(t.date) >= cut && !t.matchJob && !t.matchNo && (parseFloat(t.amount) || 0) >= 1 && !AI_BANK_OWN_RE.test([t.payee, t.desc].join(' ')); });
  var today = R.items['bankm:' + day] = R.items['bankm:' + day] || { done: [], maybe: [] }, used = {};
  ins.forEach(function (t) {
    var sc = jobs.map(function (j) { var s = aiBankScore(R, t, j); s.j = j; return s; }).filter(function (s) { return s.sc >= 3; }).sort(function (a, b) { return b.sc - a.sc; });
    if (!sc.length) return;
    var b = sc[0], second = sc[1] ? sc[1].sc : 0, amt = Math.round((parseFloat(t.amount) || 0) * 100) / 100;
    var line = '£' + amt.toFixed(2) + ' ' + String(t.date).slice(5) + ' from ' + apOneLine(t.payee || t.desc || '?', 30) + ' → ' + (mgKc(R, b.j) || b.j.id) + ' ' + mgVehLine(b.j) + ' (' + b.why.join(', ') + ')';
    if (b.sc >= 5 && b.sc - second >= 2 && b.amtFit && !used[b.j.id]) {
      used[b.j.id] = 1; today.done.push(line);
      aiBankRecord(R, t, b.j, b.why.join(', '), 'Aisha');
    } else if (today.maybe.indexOf(line) < 0) today.maybe.push(line + (sc[1] ? ' — or ' + (mgKc(R, sc[1].j) || sc[1].j.id) : ''));
  });
  // 17:30 bank check
  if (mins < 17 * 60 + 30 || R.items['bankcheck:' + day] || apLondon(new Date(R.now), 'u') === '7') return;
  R.items['bankcheck:' + day] = R.now;
  var lastDate = tx.map(function (t) { return String(t.date || ''); }).sort().slice(-1)[0] || '';
  var unplaced = tx.filter(function (t) { return t.dir === 'in' && !t.matchJob && !t.why && !t.matchNo && String(t.date) >= cut && (parseFloat(t.amount) || 0) >= 20 && R.now - Date.parse(t.date + 'T12:00:00Z') > 3 * 864e5 && !AI_BANK_OWN_RE.test([t.payee, t.desc].join(' ')); });
  var notOn = [];
  aiPastJobs(R).forEach(function (j) { (j.payments || []).forEach(function (p) {
    var d = apLondon(new Date(aiPayTime(p) || 0), 'yyyy-MM-dd');
    if (!p || p.bankTx || !/bank|transfer|bacs/i.test(p.method || '') || d < cut || !lastDate || d > apLondon(new Date(Date.parse(lastDate + 'T12:00:00Z') - 3 * 864e5), 'yyyy-MM-dd')) return;
    var a = aiPayAmt(p), hit = tx.some(function (t) { return t.dir === 'in' && Math.abs((parseFloat(t.amount) || 0) - a) < 0.5 && Math.abs(Date.parse(t.date + 'T12:00:00Z') - (aiPayTime(p) || 0)) < 6 * 864e5; });
    if (!hit) notOn.push((mgKc(R, j) || j.id) + ' ' + mgVehLine(j) + ' £' + a.toFixed(2) + ' on ' + d.slice(5)); }); });
  var says = aiPastJobs(R).filter(function (j) { var c = (j.paymentClaims || []).slice(-1)[0]; return c && aiBalance(j) > 0.5 && R.now - (mgParseTs(c.at) || c.t || R.now) > 3 * 864e5; });
  var parts = [];
  if (today.done.length) parts.push('✅ Matched today (' + today.done.length + '): ' + today.done.slice(0, 12).join('; '));
  if (today.maybe.length) parts.push('🤔 Maybe — please check: ' + today.maybe.slice(0, 8).join('; '));
  if (unplaced.length) parts.push('❓ Money IN I can\'t place (' + unplaced.length + ', £' + unplaced.reduce(function (a, t) { return a + (parseFloat(t.amount) || 0); }, 0).toFixed(2) + '): ' + unplaced.slice(0, 8).map(function (t) { return '£' + (+t.amount).toFixed(2) + ' ' + String(t.date).slice(5) + ' ' + apOneLine(t.payee || t.desc || '?', 30); }).join('; '));
  if (notOn.length) parts.push('⚠️ Typed as bank transfer but NOT on the statement: ' + notOn.slice(0, 8).join('; '));
  if (says.length) parts.push('⚠️ Customer says they paid, nothing on the bank after 3 days: ' + says.slice(0, 8).map(function (j) { return (mgKc(R, j) || j.id) + ' ' + mgVehLine(j) + ' owes £' + aiBalance(j).toFixed(2); }).join('; '));
  if (!parts.length) return;
  var text = '🏦 Bank check (statement up to ' + (lastDate ? lastDate.slice(5) : '?') + '):\n' + parts.join('\n') + '\nReply with a job number for any "can\'t place" line, e.g. "£120 is KC-1234".';
  [aiBankPerson(R), R.logan].filter(function (p, i, a) { return p && p.wa && a.indexOf(p) === i; }).forEach(function (p) { R.sayNow(p, text, null, 'Aisha'); });
}
function aiMoneySummary(R) {
  if (apLondon(new Date(R.now), 'u') === '7') return;            // Mon–Sat (after closing time is fine)
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), mins = mgLondonMins(R.now), at = mgMins(AI_SUMMARY_AT);
  if (R.items['money:' + today] || mins < at || mins >= at + 90) return;
  var isToday = function (v) { var t = mgParseTs(v); return t && apLondon(new Date(t), 'yyyy-MM-dd') === today; };
  var amt = function (j) { return parseFloat(j.quote) || parseFloat(j.finalEst) || 0; }, sum = function (l) { return l.reduce(function (a, j) { return a + amt(j); }, 0); };
  var jobs = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) { return !mgOwnCompany(j); });
  var paid = jobs.filter(function (j) { return (j.paid || /^paid/i.test(String(j.payStatus || ''))) && isToday(j.paidAt); });
  var inv = jobs.filter(function (j) { return isToday(j.invoicedAt); });
  var owed = jobs.filter(function (j) { return j.stage === 'receivable' && !j.paid && !/^paid/i.test(String(j.payStatus || '')); })
    .map(function (j) { return { j: j, d: Math.floor((R.now - (mgStageSince(j) || R.now)) / 864e5) }; }).sort(function (a, b) { return b.d - a.d; });
  // money in = payments recorded today (Aisha's answers) + jobs marked paid today with no payment lines
  var inToday = 0, inJobs = 0, meth = {};
  jobs.forEach(function (j) {
    var ps = (j.payments || []).filter(function (p) { return p && isToday(aiPayTime(p)); });
    if (ps.length) { inJobs++; ps.forEach(function (p) { inToday += aiPayAmt(p); var k = p.method || j.payMethod || 'not said'; meth[k] = (meth[k] || 0) + aiPayAmt(p); }); }
    else if (paid.indexOf(j) >= 0) { inJobs++; inToday += amt(j); var k2 = j.payMethod || 'not said'; meth[k2] = (meth[k2] || 0) + amt(j); }
  });
  var byMethod = Object.keys(meth).map(function (k) { return k.toLowerCase() + ' £' + meth[k].toFixed(0); }).join(', ');
  var plans = jobs.filter(function (j) { return /plan/i.test(j.payStatus || '') && !j.paid; });
  var claims = jobs.filter(function (j) { return (j.paymentClaims || []).length && !j.paid && !/^paid/i.test(String(j.payStatus || '')); });
  var sup = apSafe(function () { return aiToPay(R); }, { list: [], total: 0 });
  var gbp = function (n) { return '£' + n.toFixed(2); };
  var text = '💷 Money today (' + apLondon(new Date(R.now), 'EEE d MMM') + ')\n' +
    '• In: ' + gbp(inToday) + ' from ' + inJobs + ' job' + (inJobs === 1 ? '' : 's') + (byMethod ? ' (' + byMethod + ')' : '') + '\n' +
    '• Invoiced: ' + gbp(sum(inv)) + ' (' + inv.length + ')\n' +
    '• Still owed: ' + gbp(owed.reduce(function (a, x) { return a + (aiPaidSoFar(x.j) ? aiBalance(x.j) : amt(x.j)); }, 0)) + ' on ' + owed.length + (owed.length ? ' — oldest ' + mgVehLine(owed[0].j) + ', ' + owed[0].d + ' days' : '') + '\n' +
    '• Suppliers to pay: ' + gbp(sup.total) + ' (' + sup.list.length + ')' +
    (function () { var u = apSafe(function () { return aiBankUnexplained(aiBankTx(R), R.now); }, []) || []; return u.length ? '\n• Money out with no reason yet: ' + u.length + ' (£' + u.reduce(function (a, t) { return a + (parseFloat(t.amount) || 0); }, 0).toFixed(2) + ') — Aisha is asking' : ''; })() +
    (plans.length ? '\n• On payment plans: ' + plans.length + ' (' + plans.slice(0, 4).map(function (j) { return mgVehLine(j); }).join(', ') + ')' : '') +
    (claims.length ? '\n• Say they\'ve paid, not marked yet: ' + claims.slice(0, 6).map(function (j) { return mgVehLine(j); }).join(', ') + ' — check the bank and reply "<job> paid"' : '');
  var sent = 0;
  [R.logan].concat(R.staff.filter(function (p) { return mgHas(p, 'accounts'); })).filter(function (p, i, a) { return p && p.wa && a.indexOf(p) === i; })
    .forEach(function (p) { if (p === R.logan && mgEve(R, text, 'Aisha')) { sent++; return; } if (R.sayNow(p, text, null, 'Aisha')) sent++; });
  R.items['money:' + today] = { t: R.now, sent: sent };
  mgAct(R, 'note', null, 'Logan', mgT(R) + 'Aisha sent the daily money summary', null, text, 'Aisha');
}
// 1 Dec 2026 (Logan): the day after a job is paid, Sarah asks for a Google review and gives the
// customer their referral code — no adviser needed. Once per job, garage hours, never after a complaint.
var MG_REVIEW_URL = 'https://www.google.com/maps/place/KITH+Cars+Garage+%26+Bodyshop/@51.3793389,-0.1572743,17z/data=!4m8!3m7!1s0x487607eaf5ef8273:0x62f758e7463a651d!8m2!3d51.3793389!4d-0.1546994!9m1!1b1';
var MG_COMPLAINT_RE = /complain|unhappy|not happy|angry|disgust|terrible|rubbish|refund|ripped off|comeback|come back with|still (the same|not|making)|warranty claim/i;
// 4 Dec 2026 (Logan, by voice): "once a job is booked in … what jobs are getting done step by step, and the customer
// confirms it. They send loads of pictures and we confirm bumper, side door… things they don't confirm we say not
// confirmed, not part of the pricing … an estimate of how much it is, broken down."
// Once a priced job is booked, Sarah sends the customer ONE message: the numbered work list, the price broken down
// (labour + parts + VAT = total), what is NOT included (things they mentioned or sent photos of that aren't priced —
// the AI reads the chat), and asks them to reply YES. The estimate PDF goes with it when it's up to date.
// A YES is saved on the job (scopeConfirmedAt) and Sudha is told; any other reply goes to the advisers.
var MG_SCOPE_STAGES = ['booked', 'po', 'raised', 'so', 'soraised', 'ready'], MG_SCOPE_MAX = 3;
var MG_SCOPE_FROM = Date.parse('2026-12-04T12:30:00Z');   // only bookings made from now — no flood to customers already booked
var MG_SCOPE_YES = /^\s*(y|yes|yep|yeah|yh|ya|confirm(ed)?|ok(ay)?|that'?s (fine|right|correct|good|ok)|all (good|correct|fine)|agreed|perfect|correct|go ahead|happy with (that|it))\b/i;
function mgScopeItems(j) {
  var lab = (j.srtLines || []).filter(function (l) { return l && l.op; }).map(function (l) { return l.op; });
  var parts = (j.parts || []).filter(function (p) { return p && (p.name || p.desc) && !p.maybe; }).map(function (p) { var q = parseFloat(p.qty) || 1; return (p.name || p.desc) + (q > 1 && q === Math.round(q) ? ' ×' + q : ''); });
  if (!lab.length && j.work) lab = [apOneLine(j.work, 120)];
  return { lab: lab, parts: parts };
}
function mgScopeNotIncluded(R, j, items) {
  if (typeof mgLLM !== 'function' || !apProp('ANTHROPIC_API_KEY')) return null;
  var l = R.leadsByPhone[apJobNumber(j)], chat = ((l && l.messages) || []).filter(function (m) { return m && m.text; }).slice(-30)
    .map(function (m) { return (m.dir === 'in' ? 'CUSTOMER' : 'KITH') + ': ' + apOneLine(m.text, 300); }).join('\n');
  var ctx = [j.work && 'Job notes: ' + apOneLine(j.work, 300), j.fault && 'Fault: ' + apOneLine(j.fault, 200), j.damageNotes && 'Damage notes: ' + apOneLine(j.damageNotes, 300)].filter(Boolean).join('\n');
  if (!chat && !ctx) return [];
  var sys = 'A UK garage is about to confirm the work it has priced with a customer. From the chat and job notes, list ONLY the damage or jobs the customer mentioned, asked about or sent ' +
    'photos of that are NOT covered by the priced work list. Be specific and short ("rear bumper scuff", "nearside rear alloy", "wing mirror cover"). Never list something that is on the work list, ' +
    'even in other words. Nothing missing → empty list. Reply JSON only: {"not_included":["…"]}';
  var user = 'PRICED WORK LIST:\n- ' + items.lab.concat(items.parts).join('\n- ') + '\n\n' + ctx + (chat ? '\n\nCHAT (oldest first):\n' + chat : '');
  var d = apSafe(function () { var t = String(mgLLM(sys, user) || ''); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); }, null);
  return d && Array.isArray(d.not_included) ? d.not_included.map(function (x) { return apOneLine(x, 80); }).filter(Boolean).slice(0, 8) : null;
}
function mgScopeStep(R) {
  var h = parseInt(apLondon(new Date(R.now), 'H'), 10); if (h < 8 || h >= 20) return;
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), sent = 0;
  R.jobs.forEach(function (j) {
    if (MG_SCOPE_STAGES.indexOf(j.stage) < 0 && !j.scopeSentAt) return;
    // 1) replies to a work list already sent
    if (j.scopeSentAt && !j.scopeConfirmedAt && !j.scopeReplyAt) {
      var l = R.leadsByPhone[apJobNumber(j)], since = j.scopeSentT || 0;
      var rep = ((l && l.messages) || []).filter(function (m) { return m && m.dir === 'in' && (m.t || 0) > since && m.text; })[0];
      if (!rep) return;
      var yes = MG_SCOPE_YES.test(rep.text) && !/\b(but|except|not|don'?t|no)\b/i.test(rep.text);
      if (R.live) apCasJob(j.id, function (x) {
        if (yes) { x.scopeConfirmedAt = apTs(); x.scopeConfirmedSaid = apOneLine(rep.text, 200); } else { x.scopeReplyAt = apTs(); x.scopeReplySaid = apOneLine(rep.text, 300); }
        x.log = (x.log || []).concat([{ t: apTs(), s: yes ? '✅ Customer confirmed the work list on WhatsApp: "' + apOneLine(rep.text, 80) + '"' : '💬 Customer replied to the work list: "' + apOneLine(rep.text, 120) + '" — an adviser to check' }]); return x; });
      var to = yes ? [mgByName(R, 'sudha', 'workshop')] : (R.staff || []).filter(function (p) { return p.wa && (p.roles || []).indexOf('adviser') >= 0; });
      to.filter(Boolean).forEach(function (p) { R.say(p, (yes ? '✅ ' + mgVehLine(j) + ' · ' + (j.name || '') + ' confirmed the work list' : '💬 ' + mgVehLine(j) + ' · ' + (j.name || '') + ' replied to the work list: "' + apOneLine(rep.text, 200) + '" — please sort it with them') + (j.bookedFor ? ' (booked ' + j.bookedFor + ')' : ''), j, 'Joseph'); });
      return;
    }
    // 2) send the work list once a priced job is booked
    if (j.scopeSentAt || sent >= MG_SCOPE_MAX || MG_SCOPE_STAGES.indexOf(j.stage) < 0 || !j.bookedFor || j.bookedFor < today) return;
    var amt = parseFloat(j.quote) || parseFloat(j.finalEst) || 0, items = mgScopeItems(j);
    if (mgStageSince(j) < MG_SCOPE_FROM && !j.scopeAsk) return;
    if (!amt || !items.lab.length || !mgCustomerOk(R, j, 'scope') || !apJobNumber(j) || mgOwnCompany(j)) return;
    var ni = mgScopeNotIncluded(R, j, items); if (ni === null && typeof mgLLM === 'function' && apProp('ANTHROPIC_API_KEY')) return;   // AI down → next run
    ni = ni || [];
    var ex = j.vatExempt ? amt : amt / 1.2, labour = parseFloat(j.labourCost) || 0, m = mgMargin(j), parts = m ? m.partsSell : Math.max(0, ex - labour);
    var n = 0, lines = items.lab.map(function (x) { return (++n) + '. ' + x; });
    var txt = 'Hi ' + apFirst(j.name) + ', here\'s exactly what we\'re doing on your ' + apVeh(j) + (j.reg ? ' (' + String(j.reg).toUpperCase() + ')' : '') +
      ' on ' + apLondon(new Date(j.bookedFor + 'T12:00:00Z'), 'EEE d MMM') + (j.bookedTime ? ' at ' + apNiceTime(String(j.bookedTime).slice(0, 5)) : '') + ':\n' + lines.join('\n') +
      (items.parts.length ? '\nParts: ' + items.parts.join(', ') : '') +
      '\n\nPrice:' + (labour ? '\nLabour £' + labour.toFixed(2) : '') + (parts > 0.005 ? '\nParts £' + parts.toFixed(2) : '') +
      (j.vatExempt ? '' : '\nVAT £' + (amt - ex).toFixed(2)) + '\nTotal £' + amt.toFixed(2) + (j.vatExempt ? '' : ' inc VAT') +
      (ni.length ? '\n\nNOT included (not confirmed, not part of this price):\n' + ni.map(function (x) { return '• ' + x; }).join('\n') + '\nIf you want any of these done, tell us and we\'ll price it.'
        : '\n\nAnything not listed above isn\'t part of this price.') +
      '\n\nPlease reply YES to confirm, or tell us what to change.';
    if (!mgCustomer(R, j, 'scope', txt, 'work list + price breakdown to confirm' + (ni.length ? ' (' + ni.length + ' not included)' : ''))) return;
    var pdf = apSafe(function () { return mgPdfFor(j); }, null), last = R.msgs[R.msgs.length - 1];
    if (pdf && !pdf.none && !pdf.stale && !pdf.inv && last && typeof last === 'object') last.doc = pdf.doc;
    sent++;
    if (R.live) apCasJob(j.id, function (x) { if (x.scopeSentAt) return null; x.scopeSentAt = apTs(); x.scopeSentT = R.now; x.scopeItems = items.lab.concat(items.parts); x.scopeNotIncluded = ni; return x; });
    j.scopeSentAt = apTs();
  });
}
// 11 Dec 2026 (Logan): review + referral go out on the day, within the hour of the job being done (was the day after).
// Referral: £20 credit each, valid a year. Cross-sell voucher with it (retail): mechanical job → £50 off bodywork;
// bodywork job → £30 off an oil service; vouchers expire in 3 months. Code + expiry saved on the job (crossVoucher).
var MG_REVIEW_DELAY_MS = 3600e3;
function mgCrossVoucher(j, now) {
  if (!mgRetail(j) || apIsClaimJob(j)) return null;
  var body = apSideOf(j) === 'bodywork', exp = apLondon(new Date(now + 91 * 864e5), 'd MMMM yyyy');
  var code = (body ? 'OIL30-' : 'BODY50-') + String(j.reg || j.id || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-6);
  return { kind: body ? 'oil' : 'body', amount: body ? 30 : 50, code: code, expires: exp,
    text: body ? '£30 off an oil service' : '£50 off any bodywork' };
}
// 11 Dec 2026 (Logan: "bad review alert, instantaneous"). Every run, Joseph looks in the KITH inbox for Google's
// new-review emails from the last day; 1–3 stars → Logan told at once (each review once). Anything with no star count
// is skipped. Also: a customer whose reply to Sarah reads as a complaint is already flagged by the complaint check.
function mgBadReviews(R) {
  if (typeof GmailApp === 'undefined') return;
  if (R.now - (R.items.badRevAt || 0) < 4 * 60e3) return; R.items.badRevAt = R.now;
  var th = apSafe(function () { return GmailApp.search('from:(google.com) subject:review newer_than:1d', 0, 10); }, []) || [];
  th.forEach(function (t) {
    var m = t.getMessages(); m = m[m.length - 1]; var id = 'badrev:' + m.getId(); if (R.items[id]) return;
    var body = String(m.getPlainBody() || '').slice(0, 3000), subj = String(m.getSubject() || '');
    var stars = mgStarsOf(subj + '\n' + body); R.items[id] = { t: R.now, stars: stars };
    if (stars && stars <= 3 && R.logan) R.sayNow(R.logan, '⚠️⭐ Bad Google review — ' + stars + ' star' + (stars === 1 ? '' : 's') + '. ' + subj + '\n' + body.replace(/\s+/g, ' ').slice(0, 300) + '\nRing them today and reply to the review.', null, 'Joseph');
  });
}
function mgStarsOf(s) {
  var m = String(s).match(/\b([1-5])\s*(?:\/\s*5|out of 5|stars?|★)/i); if (m) return +m[1];
  var b = String(s).match(/★+/); return b ? Math.min(5, b[0].length) : 0;
}
function mgReviewAsk(R) {
  if (!mgOpen(R.now) || mgLondonMins(R.now) < 8 * 60 || mgLondonMins(R.now) >= 20 * 60) return;
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || j.reviewSentAt || R.items['rev:' + j.id]) return;
    if (['done', 'accounts', 'receivable', 'review', 'followup'].indexOf(j.stage) < 0) return;
    var paid = j.paid || /^paid/i.test(String(j.payStatus || ''));
    if (!paid && j.stage !== 'review') return;
    var paidAt = Date.parse(j.paidAt || '') || mgStageSince(j);
    if (!paidAt || R.now - paidAt < MG_REVIEW_DELAY_MS) return;     // 11 Dec: within the hour of the job being done
    if (mgOwnCompany(j) || aiWarrantyJob(j)) return;
    var said = [j.notes, j.signOffNote, (j.log || []).slice(-15).map(function (l) { return l && l.s; }).join(' ')].join(' ');
    if (MG_COMPLAINT_RE.test(said)) { R.items['rev:' + j.id] = { t: R.now, skipped: 'complaint' }; mgAct(R, 'note', j, 'Sarah', 'No review request — the job mentions a complaint or comeback'); return; }
    var ref = j.referralCode && mgRetail(j) ? '\n\nKnow someone who needs a garage or bodyshop? Give them your code ' + j.referralCode + ' — they get £20 off their first job, and you get £20 credit off your next one (valid for a year).' : '';
    var cv = j.crossVoucher || mgCrossVoucher(j, R.now);
    if (cv) ref += '\n\nAnd a thank-you from us: ' + cv.text + ' with code ' + cv.code + ' — valid until ' + cv.expires + '.';
    if (mgCustomer(R, j, 'review', 'Hi ' + apFirst(j.name) + ', thank you for choosing KITH Cars for your ' + apVeh(j) + '. If you\'re happy with the work, a quick Google review would really help us:\n' + MG_REVIEW_URL + ref, 'review request' + (ref ? ' + referral code' : ''))) {
      R.items['rev:' + j.id] = { t: R.now };
      if (R.live) apCasJob(j.id, function (x) { x.reviewSentAt = apTs(); x.reviewSentBy = 'Sarah (auto)'; if (cv && !x.crossVoucher) x.crossVoucher = { kind: cv.kind, amount: cv.amount, code: cv.code, expires: cv.expires, at: apTs() }; return x; });
    }
  });
}
// 7 Dec 2026 (Logan: "fleet outreach, dealer partnerships"). Prospects + emails live in __b2b__ (b2b.html). When it's
// switched ON: Mon–Fri 10:00–16:00, at most once an hour, Joseph first checks the KITH inbox for a reply from each
// prospect being emailed (GmailApp, the account that runs this project): a reply → Replied (or Stop if it says
// stop/unsubscribe/remove), sequence ends, Logan gets it on WhatsApp. Then: Email 2 four days after Email 1, Email 3 six
// days after Email 2, then "No reply"; and up to perDay New prospects get Email 1. Sent with the relay's sendEmail.
var MG_B2B_STOP_RE = /\b(stop|unsubscribe|remove me|not interested|no thanks|take me off)\b/i;
function mgB2BReply(email, since) {
  if (typeof GmailApp === 'undefined') return null;
  var th = GmailApp.search('from:' + email + ' after:' + Math.floor(since / 1000), 0, 3);
  if (!th || !th.length) return null;
  var ms = th[0].getMessages(), m = ms[ms.length - 1];
  return { text: String(m.getPlainBody() || '').split(/\n>|\nOn .{5,80} wrote:/)[0].replace(/\s+/g, ' ').trim().slice(0, 400), at: m.getDate().getTime() };
}
function mgB2BFill(t, p) { var f = String(p.contact || '').trim().split(/\s+/)[0] || 'there'; return String(t || '').replace(/\{first\}/g, f).replace(/\{company\}/g, p.company || 'your business'); }
function mgB2B(R) {
  var dow = apLondon(new Date(R.now), 'u'), mins = mgLondonMins(R.now), hr = apLondon(new Date(R.now), 'yyyy-MM-dd HH');
  if (dow === '6' || dow === '7' || mins < 10 * 60 || mins >= 16 * 60 || R.items['b2b:' + hr]) return;
  R.items['b2b:' + hr] = R.now;                                                     // 8 Dec: gate BEFORE reading (quota)
  var row = apGetRow('__b2b__'), D = row && row.data; if (!D || !D.on || !(D.prospects || []).length) return;
  var day = apLondon(new Date(R.now), 'yyyy-MM-dd'), sentToday = (D.prospects || []).filter(function (p) { return (p.sent || []).some(function (x) { return x.n === 1 && apLondon(new Date(x.at), 'yyyy-MM-dd') === day; }); }).length;
  var perDay = Math.max(1, Math.min(40, parseInt(D.perDay, 10) || 15)), T = D.templates || {}, todo = [], news = [];
  (D.prospects || []).forEach(function (p) {
    if (!p || !/@/.test(p.email || '')) return;
    if (p.status === 'emailed') {
      var first = (p.sent || [])[0], rep = first ? apSafe(function () { return mgB2BReply(p.email, first.at - 3600e3); }, null) : null;
      if (rep) { todo.push({ id: p.id, set: { status: MG_B2B_STOP_RE.test(rep.text) ? 'stop' : 'replied', reply: rep.text, replyAt: rep.at } }); news.push({ p: p, r: rep }); return; }
      var last = (p.sent || [])[p.sent.length - 1], n = (p.sent || []).length;
      if (n >= 3) { if (R.now - last.at > 7 * 864e5) todo.push({ id: p.id, set: { status: 'done' } }); return; }
      if (R.now - last.at >= (n === 1 ? 4 : 6) * 864e5) todo.push({ id: p.id, send: n + 1 });
    } else if (p.status === 'new' && sentToday < perDay) { sentToday++; todo.push({ id: p.id, send: 1 }); }
  });
  if (!todo.length) return;
  var results = {};
  todo.forEach(function (t) {
    if (!t.send) return; var p = D.prospects.filter(function (x) { return x.id === t.id; })[0], tpl = ((T[p.type === 'dealer' ? 'dealer' : 'fleet']) || [])[t.send - 1];
    if (!tpl || !tpl.b) return;
    var r = R.live ? apSafe(function () { return sendEmail({ to: p.email, subject: mgB2BFill(tpl.s, p), text: mgB2BFill(tpl.b, p), fromName: 'Logan — KITH Cars' }); }, { ok: false }) : { ok: true, dry: true };
    if (!R.live) (R.items.b2bOut = R.items.b2bOut || []).push({ to: p.email, n: t.send, subject: mgB2BFill(tpl.s, p) });
    results[t.id] = r && r.ok ? { n: t.send, at: R.now } : { fail: (r && r.error) || 'send failed' };
  });
  apCasRow('__b2b__', function (d) {
    (d.prospects || []).forEach(function (p) {
      todo.forEach(function (t) { if (t.id !== p.id) return;
        if (t.set) Object.keys(t.set).forEach(function (k) { p[k] = t.set[k]; });
        var r = results[t.id]; if (r && r.n) { p.sent = (p.sent || []).concat([{ n: r.n, at: r.at }]); p.status = 'emailed'; } else if (r && r.fail) p.lastError = r.fail; });
    });
    return d;
  });
  news.forEach(function (x) { if (R.logan) R.sayNow(R.logan, (MG_B2B_STOP_RE.test(x.r.text) ? '🛑 ' : '📨 ') + (x.p.type === 'dealer' ? 'Dealer' : 'Fleet') + ' prospect ' + x.p.company + (x.p.contact ? ' (' + x.p.contact + ')' : '') +
    ' replied to our email: "' + apOneLine(x.r.text, 250) + '"' + (MG_B2B_STOP_RE.test(x.r.text) ? '\nMarked Stop — no more emails.' : '\nReply from the KITH inbox, and set them to Meeting / Won on the Fleet & dealers page.'), null, 'Joseph'); });
}
// 8 Dec 2026 (Logan: "keep going" — get the setup sorted). 09:15 Mon–Sat, at most every 3 days and only if something's
// missing, Logan gets a short list of what still isn't set up and blocks features: card payments (STRIPE_KEY), voice
// (OPENAI_API_KEY), Sarah on the phone (TWILIO_SID/TOKEN), WhatsApp templates not approved, bank statements more than
// 10 days old, mechanics with no WhatsApp on the Manager staff list.
function mgSetupCheck(R) {
  var mins = mgLondonMins(R.now), dow = apLondon(new Date(R.now), 'u'), Pp = PropertiesService.getScriptProperties();
  if (R.now < Date.parse('2026-12-09T00:00:00Z')) return;
  if (dow === '7' || mins < 9 * 60 + 15 || mins > 11 * 60 || !R.logan || R.now - +(Pp.getProperty('MG_SETUP_AT') || 0) < 3 * 864e5 - 3600e3) return;
  var L = [], has = function (k) { return !!Pp.getProperty(k); };
  if (!has('STRIPE_KEY')) L.push('💳 Card payments are off — no STRIPE_KEY in Script Properties (deposit + pay-before-collection links)');
  if (!has('OPENAI_API_KEY')) L.push('🎙️ Voice is off — no OPENAI_API_KEY (voice notes, phone messages, morning briefing)');
  if (!has('TWILIO_SID') || !has('TWILIO_TOKEN')) L.push('📞 Sarah can\'t answer the phone yet — Twilio number + TWILIO_SID/TWILIO_TOKEN, then Fairfield forwarding on no answer');
  apSafe(function () { var t = JSON.parse(Pp.getProperty('TPL_STATUS') || '{}'), bad = Object.keys(t).filter(function (k) { return t[k] !== 'APPROVED'; });
    if (bad.length) L.push('📝 WhatsApp templates not approved yet: ' + bad.map(function (k) { return k.replace(/^kith_/, '') + ' (' + String(t[k]).toLowerCase() + ')'; }).join(', ')); });
  apSafe(function () { var tx = aiBankTx(R), last = tx.map(function (t) { return String(t.date || ''); }).sort().slice(-1)[0];
    if (!last || R.now - Date.parse(last + 'T12:00:00Z') > 10 * 864e5) L.push('🏦 Bank statements stop at ' + (last || 'nothing') + ' — upload the latest in the accounts app (Bank tab) so Aisha can match payments'); });
  var noWa = (R.mechanics || []).filter(function (m) { return !R.staff.some(function (p) { return p.wa && String(p.name).toLowerCase() === String(m).toLowerCase(); }); });
  if (noWa.length) L.push('🔧 No WhatsApp for ' + noWa.join(', ') + ' — add them on the Manager page staff list so they get tomorrow\'s list at 17:00');
  Pp.setProperty('MG_SETUP_AT', String(R.now));
  if (L.length) R.sayNow(R.logan, '🧰 Still to set up (I\'ll remind you every few days until it\'s done):\n' + L.map(function (x) { return '• ' + x; }).join('\n'), null, 'Joseph');
}
// 7 Dec 2026 (Logan: "review push"). Two things on top of the day-after ask (mgReviewAsk):
//  1. Past customers never asked: retail jobs paid in the last 6 months, no complaint/comeback, no review asked — up to
//     15 a day (11:00–17:00, Mon–Sat, oldest-safe first: most recent first), same message + their referral code.
//  2. One gentle reminder 4 days after the ask if the referrals page hasn't ticked "★ They left one" (reviewLeftAt).
// Outside the 24-hour window it needs the approved kith_review_request template.
var MG_REVIEW_PUSH_FROM = Date.parse('2026-12-08T00:00:00Z');
function mgReviewPush(R) {
  if (R.now < MG_REVIEW_PUSH_FROM || !mgOpen(R.now)) return;
  var mins = mgLondonMins(R.now), day = apLondon(new Date(R.now), 'yyyy-MM-dd');
  if (mins < 11 * 60 || mins >= 17 * 60) return;
  var hr = apLondon(new Date(R.now), 'HH'); if (R.items['revpushrun:' + day + hr]) return; R.items['revpushrun:' + day + hr] = R.now;   // 8 Dec: hourly (quota)
  var st = R.items['revpush:' + day] = R.items['revpush:' + day] || { n: 0, rem: 0 };
  var past = aiPastJobs(R), ok = function (j) {
    var said = [j.notes, j.signOffNote, j.payNotes, (j.log || []).slice(-15).map(function (l) { return l && l.s; }).join(' ')].join(' ');
    return mgRetail(j) && !mgOwnCompany(j) && !aiWarrantyJob(j) && !j.noCustomerMsg && !MG_COMPLAINT_RE.test(said) && !apSafe(function () { return apCustFlags(mgCustJobs(R, j).concat([j]), R.now).comeback; }, 0) && apJobNumber(j);
  };
  // reminders first (people we already asked)
  past.forEach(function (j) {
    if (st.rem >= 15 || !j.reviewSentAt || j.reviewLeftAt || j.reviewReminderAt || R.items['revrem:' + j.id]) return;
    var t = Date.parse(String(j.reviewSentAt).replace(',', '')) || 0; if (!t || R.now - t < 4 * 864e5 || R.now - t > 30 * 864e5 || !ok(j)) return;
    if (mgCustomer(R, j, 'review', 'Hi ' + apFirst(j.name) + ', sorry to bother you — if you have 30 seconds, a Google review about your ' + apVeh(j) + ' would mean a lot to a small local garage:\n' + MG_REVIEW_URL + '\nThank you! — Sarah, KITH Cars', 'review reminder')) {
      st.rem++; R.items['revrem:' + j.id] = R.now; if (R.live) apCasJob(j.id, function (x) { x.reviewReminderAt = apTs(); return x; });
    }
  });
  // never asked
  var cand = past.filter(function (j) { var pt = mgParseTs(j.paidAt) || mgParseTs(j.invoicedAt); return !j.reviewSentAt && !R.items['rev:' + j.id] && (j.paid || /^paid/i.test(String(j.payStatus || ''))) && pt && R.now - pt > 2 * 864e5 && R.now - pt < 183 * 864e5 && ok(j); })
    .sort(function (a, b) { return (mgParseTs(b.paidAt) || mgParseTs(b.invoicedAt)) - (mgParseTs(a.paidAt) || mgParseTs(a.invoicedAt)); });
  var seenNum = {};
  cand.forEach(function (j) {
    if (st.n >= 15) return; var num = apJobNumber(j); if (seenNum[num]) return; seenNum[num] = 1;
    var ref = j.referralCode ? '\n\nKnow someone who needs a garage or bodyshop? Give them your code ' + j.referralCode + ' — they get £20 off their first job, and you get £20 off your next one.' : '';
    if (mgCustomer(R, j, 'review', 'Hi ' + apFirst(j.name) + ', thank you again for choosing KITH Cars for your ' + apVeh(j) + '. If you were happy with the work, a quick Google review would really help us:\n' + MG_REVIEW_URL + ref + '\n— Sarah, KITH Cars', 'review (catch-up for past customers)')) {
      st.n++; R.items['rev:' + j.id] = { t: R.now, push: 1 };
      if (R.live) apCasJob(j.id, function (x) { x.reviewSentAt = apTs(); x.reviewSentBy = 'Sarah (review push)'; return x; });
    }
  });
}
// 5 Dec 2026 (Logan): spin-the-wheel thank-you. A SEPARATE message, 3 h after the review request (the prize is never tied
// to a review — Google rules + UK law). Retail jobs only, once. 1 in 10 wins a £10 Amazon voucher; the result is fixed by
// the job (spin.html has the same function). A "WIN <code>" reply goes to Logan to send the voucher.
var MG_SPIN_URL = 'https://llogkith-spec.github.io/kith-crm/spin.html';
function mgSpinResult(jobId) { var s = String(jobId || '') + '|kith-spin-1', h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return { win: h % 10 === 0, code: 'K' + h.toString(36).toUpperCase().slice(0, 6) }; }
function mgSpinAsk(R) {
  if (!mgOpen(R.now) || mgLondonMins(R.now) < 10 * 60 || mgLondonMins(R.now) >= 19 * 60) return;
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || j.spinSentAt || !j.reviewSentAt || R.items['spin:' + j.id]) return;
    var rs = Date.parse(String(j.reviewSentAt).replace(',', '')) || 0; if (rs && R.now - rs < 3 * 3600e3) return;
    if (!mgRetail(j) || mgOwnCompany(j)) return;
    if (mgCustomer(R, j, 'spin', 'Hi ' + apFirst(j.name) + ', one more thank-you from KITH Cars — have a free spin, 1 in 10 wins a £10 Amazon voucher 🎁\n' +
        MG_SPIN_URL + '?j=' + encodeURIComponent(j.id) + '&n=' + encodeURIComponent(apFirst(j.name) || ''), 'spin-the-wheel thank-you')) {
      R.items['spin:' + j.id] = { t: R.now };
      if (R.live) apCasJob(j.id, function (x) { x.spinSentAt = apTs(); x.spinWin = mgSpinResult(x.id).win; return x; });
    }
  });
}
// 5 Dec 2026 (Logan): "they get £20 and the friend also gets £20". When a friend's job that used a referral code is paid,
// the referrer gets £20 credit on their record (refCredit on their job), a thank-you message, and Logan is told. Once per job.
function mgReferralCredits(R) {
  if (!mgOpen(R.now) || mgLondonMins(R.now) < 10 * 60 || mgLondonMins(R.now) >= 19 * 60) return;
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || !j.discount || !j.discount.referrer || j.refCredited) return;
    var paid = j.paid || /^paid/i.test(String(j.payStatus || '')) || ['review', 'followup'].indexOf(j.stage) >= 0; if (!paid) return;
    var ref = R.jobsById[j.discount.referrer] || apSafe(function () { var d = apGetRow(j.discount.referrer).data; if (d) d.id = d.id || j.discount.referrer; return d; }, null);
    if (R.live) apCasJob(j.id, function (x) { if (x.refCredited) return null; x.refCredited = apTs(); return x; });
    j.refCredited = apTs();
    if (!ref) return;
    if (R.live) apCasJob(ref.id, function (x) { x.refCredit = (parseFloat(x.refCredit) || 0) + 20; x.refCredits = (x.refCredits || []).concat([{ at: apTs(), from: j.name || '', job: j.id, amount: 20 }]);
      x.log = (x.log || []).concat([{ t: apTs(), s: '🎁 £20 referral credit — ' + (j.name || 'a friend') + ' used their code and paid. Take £20 off their next job.' }]); return x; });
    mgCustomer(R, ref, 'referral', 'Hi ' + apFirst(ref.name) + ', ' + (apFirst(j.name) || 'your friend') + ' used your KITH Cars code — thank you! You\'ve got £20 off your next visit; just mention it when you book. — Sarah, KITH Cars', 'referral thank-you (£20 credit)');
    if (R.logan) R.say(R.logan, '🎁 Referral: ' + (j.name || '?') + ' (' + mgVehLine(j) + ') used ' + (ref.name || '?') + '\'s code and has paid — ' + (ref.name || 'they') + ' now has £20 off their next job.', ref, 'Joseph');
  });
}
// 5 Dec 2026 (Logan: "on the operations pipeline add subcontractor Ahmed MOTs") — added once to the shared
// supplier & subcontractor directory (row __directory__), so it's in the Subcontractor list on every device.
var MG_DIR_SEED = [{ id: 'd40', name: 'Ahmed MOTs', type: 'subcontractor', phone: '', email: '', account: '', notes: 'MOT testing station (Logan 5 Dec 2026)', cat: 'MOT', active: true }];
function mgSeedDirectory() {
  var Pp = PropertiesService.getScriptProperties(); if (Pp.getProperty('MG_DIR_SEED') === '1') return;
  var dd = new Date().toISOString().slice(0, 10); if (Pp.getProperty('MG_DIR_SEED_TRY') === dd) return; Pp.setProperty('MG_DIR_SEED_TRY', dd);   // 8 Dec: once a day (quota)
  var row = apGetRow('__directory__'); if (!row || !row.data || !Array.isArray(row.data.DIRECTORY)) return;   // the CRM hasn't saved one yet — its defaults include it
  apCasRow('__directory__', function (d) {
    if (!d || !Array.isArray(d.DIRECTORY)) return null;
    var add = MG_DIR_SEED.filter(function (x) { return !d.DIRECTORY.some(function (y) { return y && (y.id === x.id || String(y.name || '').toLowerCase() === x.name.toLowerCase()); }); });
    if (!add.length) return null; d.DIRECTORY = d.DIRECTORY.concat(add); return d;
  });
  Pp.setProperty('MG_DIR_SEED', '1');
}
// 5 Dec 2026 (Logan: "just all three" — MOT and service reminders, win-back). Once a day, 11:00–17:00 Mon–Sat, Sarah
// messages past customers from the jobs we did:
//   MOT      — 330–345 days after an MOT we did on that reg ("due around <date>")      once per job: motRemindedAt
//   service  — 335–350 days after a service we did on that reg                          once per job: serviceRemindedAt
//   win-back — last paid job on the number 180–240 days ago, nothing since              once per job: winbackAt
// Never: an open job or a booking on the number, trade / own company / warranty, a complaint on the job, an opted-out
// chat, staff, a car marked gone (noCustomerMsg). One message per number per day, at most MG_LIFE_CAP a day. If the
// Campaigns screen (kith-sales) has that automation switched on, it does it instead and this skips it.
var MG_LIFE_KINDS = ['mot_reminder', 'service_reminder', 'winback', 'xmas_winback', 'courtesy_terms'];
var MG_LIFE_CAP = 25;
var MG_WINBACK_OFFER = '£20 off your next job if you book in before the end of next month';
var MG_DONE_STAGES = ['done', 'accounts', 'receivable', 'review', 'followup', 'aftercare'];
function mgLifeT(j) { return Date.parse(String(j.paidAt || '').replace(',', '')) || (typeof j.completedAt === 'number' ? j.completedAt : Date.parse(j.completedAt || '')) || mgStageSince(j) || 0; }
function mgLifeKinds(j) {
  var t = [j.jobType, j.work, j.description, ((j.lines || j.items || []).map(function (x) { return x && (x.name || x.desc); })).join(' ')].join(' ').toLowerCase();
  return { mot: /\bm\.?o\.?t\b/.test(t) && !/mot (fail|retest) only/.test(t), service: /\b(full|interim|major|minor|annual|oil)?\s*servic(e|ing)\b/.test(t.replace(/service advis\w*/g, '')) };
}
function mgLifePlan(jobs, openNums, now, auto, optedOut) {
  var D = 864e5, byNum = {}, out = [];
  jobs.forEach(function (j) { var n = apJobNumber(j); if (n) (byNum[n] = byNum[n] || []).push(j); });
  Object.keys(byNum).forEach(function (n) {
    if (openNums[n] || optedOut[n] || apIsStaff(n)) return;
    var list = byNum[n].filter(function (j) { return !j.noCustomerMsg && mgRetail(j) && !mgOwnCompany(j) && !aiWarrantyJob(j) && !j.third; })
      .map(function (j) { return { j: j, t: mgLifeT(j), k: mgLifeKinds(j) }; }).filter(function (x) { return x.t; })
      .sort(function (a, b) { return b.t - a.t; });
    if (!list.length) return;
    var said = function (j) { return MG_COMPLAINT_RE.test([j.notes, j.signOffNote, (j.log || []).slice(-15).map(function (l) { return l && l.s; }).join(' ')].join(' ')); };
    if (said(list[0].j)) return;
    var newest = list[0].t, pick = null;
    ['mot', 'service'].forEach(function (k) {
      if (pick) return;
      if (k === 'mot' && auto.motDue && auto.motDue.on) return;
      if (k === 'service' && auto.serviceDue && auto.serviceDue.on) return;
      var seenReg = {};
      list.forEach(function (x) {
        if (pick || !x.k[k]) return; var reg = String(x.j.reg || '').toUpperCase().replace(/\s/g, ''); if (seenReg[reg]) return; seenReg[reg] = 1;   // the LAST one per car
        // 11 Dec 2026 (Logan: "MOT reminders two weeks before due") — from 14 days before (day 351), catch-up to 7 days before
        var age = (now - x.t) / D, lo = 351, hi = 358;
        if (age < lo || age > hi || x.j[k + 'RemindedAt']) return;
        if (list.some(function (y) { return y.t > x.t && y.k[k] && String(y.j.reg || '').toUpperCase().replace(/\s/g, '') === reg; })) return;
        pick = { kind: k === 'mot' ? 'mot_reminder' : 'service_reminder', j: x.j, due: x.t + 365 * D, num: n };
      });
    });
    if (!pick && !(auto.winBack && auto.winBack.on) && !(auto.lapsed && auto.lapsed.on)) {
      var age = (now - newest) / D;
      if (age >= 180 && age <= 240 && !list[0].j.winbackAt && !list.some(function (x) { return x.j.winbackAt && now - mgLifeT(x.j) < 400 * D; }))
        pick = { kind: 'winback', j: list[0].j, num: n };
    }
    if (pick) out.push(pick);
  });
  return out;
}
function mgLifeText(p) {
  var j = p.j, first = apFirst(j.name), veh = apVeh(j), reg = j.reg ? ' (' + String(j.reg).toUpperCase() + ')' : '';
  var due = p.due ? apLondon(new Date(p.due), 'd MMMM') : '';
  if (p.kind === 'mot_reminder') return 'Hi ' + first + ', just a heads-up — the MOT on your ' + veh + reg + ' is due around ' + due + '. Want me to book it in with us? Reply with a day that suits and I\'ll sort it.';
  if (p.kind === 'service_reminder') return 'Hi ' + first + ', it\'s nearly a year since we serviced your ' + veh + reg + ', so it\'s due again around ' + due + '. Want me to book it in? Reply with a day that suits.';
  return 'Hi ' + first + ', it\'s been a while since we saw your ' + veh + ' at KITH Cars — hope it\'s running well! If it needs anything (service, MOT, brakes, bodywork), just reply here. As a thank-you for coming back: ' + MG_WINBACK_OFFER + '.';
}
function mgLifecycle(R) {
  if (!R.S.customerMsgs || !mgOpen(R.now) || mgLondonMins(R.now) < 11 * 60 || mgLondonMins(R.now) >= 17 * 60) return;
  var Pp = PropertiesService.getScriptProperties(), day = apLondon(new Date(R.now), 'yyyy-MM-dd');
  if (Pp.getProperty('MG_LIFE_DAY') === day) return;
  if (R.live) Pp.setProperty('MG_LIFE_DAY', day);
  var auto = apSafe(function () { return (apGetRow('__salescfg__').data || {}).automations || {}; }, {});
  var rows = [], q = encodeURIComponent('(data->>payStatus.eq.Paid,data->>stage.in.(' + MG_DONE_STAGES.join(',') + '))');
  for (var off = 0; off < 20000; off += MG_PAGE) {
    var res = apSb('jobs?select=id,data&or=' + q + '&order=id&limit=' + MG_PAGE + '&offset=' + off);
    if (res.code >= 300 || !Array.isArray(res.data)) { mgAct(R, 'note', null, 'Sarah', 'Reminders: could not read past jobs (' + res.code + ')'); return; }
    rows = rows.concat(res.data); if (res.data.length < MG_PAGE) break;
  }
  var done = rows.map(function (r) { var j = r.data || {}; j.id = j.id || r.id; return j; }).filter(function (j) { return j && !j.mergedInto && !j.deleted && !j.isInternal && String(j.id).indexOf('__') !== 0; });
  var openNums = {}, optedOut = {};
  R.jobs.forEach(function (j) { if (MG_DONE_STAGES.indexOf(j.stage) < 0 && ['lost', 'later'].indexOf(j.stage) < 0) { var n = apJobNumber(j); if (n) openNums[n] = 1; } });
  Object.keys(R.leadsByPhone || {}).forEach(function (n) { var l = R.leadsByPhone[n], a = (l && l.agent) || {}; if (a.optedOut || (l.triage && l.triage.optedOut) || apIsStopReply(l)) optedOut[n] = 1; });
  apSafe(function () { var xs = (apGetRow(MG_XMAS.row).data || {}).sent || {}; Object.keys(xs).forEach(function (n) { if (R.now - xs[n] < 30 * 864e5) optedOut[n] = 1; }); });   // just had the Christmas message
  var plan = mgLifePlan(done, openNums, R.now, auto, optedOut).slice(0, MG_LIFE_CAP), sent = { mot_reminder: 0, service_reminder: 0, winback: 0 };
  var field = { mot_reminder: 'motRemindedAt', service_reminder: 'serviceRemindedAt', winback: 'winbackAt' };
  var why = { mot_reminder: 'MOT due reminder', service_reminder: 'service due reminder', winback: '6-month win-back (' + MG_WINBACK_OFFER + ')' };
  plan.forEach(function (p) {
    R.jobsById[p.j.id] = R.jobsById[p.j.id] || p.j;
    if (!mgCustomer(R, p.j, p.kind, mgLifeText(p), why[p.kind])) return;
    sent[p.kind]++;
    if (R.live) apCasJob(p.j.id, function (x) { if (x[field[p.kind]]) return null; x[field[p.kind]] = apTs(); return x; });
  });
  var n = sent.mot_reminder + sent.service_reminder + sent.winback;
  if (n && R.logan) R.say(R.logan, '📅 Sarah sent today\'s reminders: ' + sent.mot_reminder + ' MOT, ' + sent.service_reminder + ' service, ' + sent.winback + ' win-back. Replies come into the chats as usual.', null, 'Joseph');
}
// 5 Dec 2026 (Logan's handbook): "once a job is booked into the pipeline, tell the team what's coming in and what the
// job is". Once per job, the moment it reaches Booked (jobs booked in the last 2 days only — no backlog flood):
// Sudha (workshop) and parts get the KC, car, day/time and the work list.
function mgBookedNews(R) {
  var D = 864e5, sent = 0;
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || j.stage !== 'booked' || j.bookedNewsAt || R.items['bkn:' + j.id] || sent >= 6) return;
    var since = mgStageSince(j); if (!since || R.now - since > 2 * D) return;
    var lines = (j.srtLines || []).map(function (l) { return l && (l.op || l.name); }).concat((j.lines || j.items || []).map(function (l) { return l && (l.name || l.desc); })).filter(Boolean);
    var work = lines.length ? lines.slice(0, 8).join(', ') + (lines.length > 8 ? ' +' + (lines.length - 8) + ' more' : '') : (j.work || j.jobType || 'see the job');
    var when = j.bookedFor ? apLondon(new Date(apLondonMs(j.bookedFor, '12:00')), 'EEE d MMM') + (j.bookedTime ? ' ' + j.bookedTime : '') : 'date not set';
    var text = '📅 Booked in: ' + mgVehLine(j) + (j.make || j.model ? ' · ' + [j.make, j.model].filter(Boolean).join(' ') : '') + '\nWhen: ' + when + '\nWork: ' + work;
    var who = [], seen = {}, st = R.items['bkn:' + j.id + ':to'] || {};
    ['workshop', 'parts'].forEach(function (role) { if (st[role]) return; var p = mgPickRole(R, role); if (p && p.wa && !seen[p.wa]) { seen[p.wa] = 1; who.push(p); st[role] = p.name; } });
    if (!who.length) return;                                                          // nobody on shift yet — next run
    who.forEach(function (p) { R.sayNow(p, text + (mgHas(p, 'parts') ? mgPartsDraft(R, j) : ''), j, 'Joseph'); });
    R.items['bkn:' + j.id + ':to'] = st; sent++;
    var hasParts = R.staff.some(function (p) { return mgHas(p, 'parts') && p.wa; });
    if (st.workshop && (st.parts || !hasParts)) R.items['bkn:' + j.id] = { t: R.now };
    if (R.live) apCasJob(j.id, function (x) { if (x.bookedNewsAt) return null; x.bookedNewsAt = apTs(new Date(R.now)); x.log = (x.log || []).concat([{ t: apTs(new Date(R.now)), s: '📅 Joseph told ' + who.map(function (p) { return p.name; }).join(' + ') + ' what\'s coming in' }]); return x; });
  });
}
// 5 Dec 2026 (Logan: "daily voice briefing … listen on the way in"). Mon–Sat at R.S.voiceBrief (default 07:45) Joseph
// sends Logan a ~1-minute voice note (OpenAI text-to-speech, OPENAI_API_KEY) plus the same words as text: today's
// bookings, cars in, sign-offs waiting, money owed, what's stuck. No key / TTS fails → the text alone.
function mgBriefScript(R) {
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), J = R.jobs.map(function (j) { return R.jobsById[j.id] || j; });
  var todays = J.filter(function (j) { return j.stage === 'booked' && j.bookedFor === today; });
  var inShop = J.filter(function (j) { return ['checkin', 'inprog', 'authwait'].indexOf(j.stage) >= 0; });
  var ready = J.filter(function (j) { return j.stage === 'done' && !j.collectedAt; });
  var sign = J.filter(function (j) { return j.stage === 'signoff'; });
  var owed = J.filter(function (j) { return j.stage === 'receivable' && !j.paid; });
  var owedAmt = owed.reduce(function (a, j) { return a + (aiPaidSoFar(j) ? aiBalance(j) : aiTotal(j)); }, 0);
  var car = function (j) { return [j.make, j.model].filter(Boolean).join(' ') || mgReg(j); };
  var S = ['Morning Logan, it\'s Joseph with today\'s briefing.'];
  S.push(todays.length ? todays.length + ' car' + (todays.length === 1 ? '' : 's') + ' booked in today' + ': ' + todays.slice(0, 5).map(function (j) { return car(j) + (j.bookedTime ? ' at ' + apNiceTime(j.bookedTime) : ''); }).join(', ') + (todays.length > 5 ? ', and ' + (todays.length - 5) + ' more' : '') + '.' : 'Nothing booked in for today yet.');
  S.push(inShop.length + ' in the workshop' + (ready.length ? ', and ' + ready.length + ' ready to collect' : '') + '.');
  if (sign.length) S.push(sign.length + ' quote' + (sign.length === 1 ? ' is' : 's are') + ' waiting for your sign-off.');
  if (owed.length) S.push('We\'re owed about ' + Math.round(owedAmt).toLocaleString('en-GB') + ' pounds across ' + owed.length + ' invoice' + (owed.length === 1 ? '' : 's') + '.');
  var esc = R.escal.length + ((MG_R && MG_R.escCount) || 0); if (esc) S.push(esc + ' chase' + (esc === 1 ? ' has' : 's have') + ' had no reply.');
  S.push('That\'s it. Have a good day.');
  return S.join(' ');
}
function mgVoiceBrief(R) {
  if (R.S.voiceBrief === 'off' || R.now < MG_FEAT_5DEC || !R.logan || !R.logan.wa || apLondon(new Date(R.now), 'u') === '7') return;
  var at = mgMins(R.S.voiceBrief || '07:45'), m = mgLondonMins(R.now), today = apLondon(new Date(R.now), 'yyyy-MM-dd');
  if (m < at || m >= at + 90 || R.items['brief:' + today]) return;
  R.items['brief:' + today] = { t: R.now };
  var script = mgBriefScript(R), link = '';
  if (R.live) link = apSafe(function () { return mgSpeak(script, 'briefings/' + today + '-' + R.now + '.ogg'); }, '') || '';
  if (link) R.msgs.push(apMsg({ kind: 'manager', phone: R.logan.wa, route: ['whatsapp'], idSuffix: '-brief', text: '🎧 Morning briefing', doc: { link: link, audio: true, filename: 'briefing.ogg' } }));
  R.sayNow(R.logan, '🎧 Morning briefing' + (link ? ' (voice note above)' : '') + '\n' + script, null, 'Joseph');
  mgAct(R, 'report', null, 'Logan', mgT(R) + 'Morning briefing' + (link ? ' (voice note)' : ' (text — no voice)'), null, script);
}
function mgSpeak(text, path) {
  var key = apProp('OPENAI_API_KEY'), base = String(apProp('SB_URL') || '').replace(/\/$/, ''); if (!key || !base) return '';
  var tts = UrlFetchApp.fetch('https://api.openai.com/v1/audio/speech', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + key }, payload: JSON.stringify({ model: apProp('TTS_MODEL', 'gpt-4o-mini-tts'), voice: apProp('TTS_VOICE', 'onyx'), input: String(text).slice(0, 3500), response_format: 'opus' }) });
  if (tts.getResponseCode() >= 300) throw new Error('TTS ' + tts.getResponseCode());
  var bucket = apProp('MEDIA_BUCKET', 'job-sheets');
  var up = UrlFetchApp.fetch(base + '/storage/v1/object/' + bucket + '/' + path, { method: 'post', contentType: 'audio/ogg', muteHttpExceptions: true, payload: tts.getBlob().getBytes(),
    headers: { apikey: apProp('SB_KEY'), Authorization: 'Bearer ' + apProp('SB_KEY'), 'x-upsert': 'true' } });
  if (up.getResponseCode() >= 300) throw new Error('Storage ' + up.getResponseCode());
  return base + '/storage/v1/object/public/' + bucket + '/' + path;
}
// 7 Dec 2026 (Logan: "Joseph plans tomorrow"). 17:00 Mon–Sat, for the next working day (Sat → Mon): every car booked in
// gets a mechanic if it hasn't got one — the one who did that car last time if they're free, else whoever has the most
// free hours; bodywork only to mechanics marked for it (settings mechSkills: {"Usman":"mech","Abu":"both"}; not set =
// both). Day = mechHours (default 8) each. Parts not in yet are flagged. Each mechanic with a WhatsApp gets their list;
// Sudha + Logan get the whole plan with warnings (over capacity, no mechanic free, parts missing).
function mgPlanTomorrow(R) {
  var dow = apLondon(new Date(R.now), 'u'); if (dow === '7') return;
  var mins = mgLondonMins(R.now), day = apLondon(new Date(R.now), 'yyyy-MM-dd');
  if (mins < 17 * 60 || mins > 19 * 60 || R.items['plan:' + day]) return;
  R.items['plan:' + day] = R.now;
  var next = R.now + (dow === '6' ? 2 : 1) * 864e5, tm = apLondon(new Date(next), 'yyyy-MM-dd'), tmName = apLondon(new Date(next), 'EEE d MMM');
  var jobs = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) { return j.bookedFor === tm && ['booked', 'ready', 'po', 'raised', 'so', 'soraised', 'checkin'].indexOf(j.stage) >= 0 && !mgOwnCompany(j); });
  if (!jobs.length) return;
  var mechs = (R.mechanics || []).filter(Boolean), skills = R.S.mechSkills || {}, cap = parseFloat(R.S.mechHours) || 8, load = {};
  mechs.forEach(function (m) { load[m] = 0; });
  var body = function (j) { return apSideOf(j) === 'bodywork' || /body/i.test(String(j.jobType || j.division || '')); };
  var can = function (m, j) { var k = String(skills[m] || 'both').toLowerCase(); return k === 'both' || (body(j) ? /body|paint/.test(k) : /mech/.test(k)); };
  var hrs = function (j) { return mgJobHours(j) || (body(j) ? 6 : 1.5); };
  var last = {}; apSafe(function () { aiPastJobs(R).forEach(function (p) { if (p.mechanic && p.reg && p.stage !== 'lost') last[mgReg(p)] = p.mechanic; }); });
  jobs.forEach(function (j) { if (j.mechanic && load[j.mechanic] != null) load[j.mechanic] += hrs(j); });
  var plan = [], warn = [];
  jobs.slice().sort(function (a, b) { return hrs(b) - hrs(a); }).forEach(function (j) {
    var m = j.mechanic, why = m ? 'already set' : '';
    if (!m) {
      var prev = last[mgReg(j)];
      if (prev && load[prev] != null && can(prev, j) && load[prev] + hrs(j) <= cap) { m = prev; why = 'did this car before'; }
      else { m = mechs.filter(function (x) { return can(x, j); }).sort(function (a, b) { return load[a] - load[b]; })[0]; why = m ? 'most free time' : ''; }
      if (m) { load[m] += hrs(j); if (R.live) apCasJob(j.id, function (x) { if (!x.mechanic) { x.mechanic = m; x.mechanicSetBy = 'Joseph (tomorrow\'s plan)'; } return x; }); j.planMechanic = m; }
    }
    var parts = (R.pos || []).filter(function (po) { return po && po.jobId === j.id && po.status !== 'Cancelled' && !po.received && !po.arrivedAt && !/received|arrived|in stock|collected/i.test(po.status || ''); });
    var partsMsg = parts.length ? '⚠ parts not in (' + parts.map(function (po) { return (po.supplier || '?') + (po.eta ? ' ETA ' + String(po.eta).slice(5, 10) : ''); }).join(', ') + ')' : (j.stage === 'po' ? '⚠ POs not raised yet' : '');
    if (partsMsg) warn.push(mgVehLine(j) + ': ' + partsMsg.replace('⚠ ', ''));
    if (!m) warn.push(mgVehLine(j) + ': no mechanic free for it');
    var cf = apCustFlags(mgCustJobs(R, j), R.now); if (cf.comeback) partsMsg = (partsMsg ? partsMsg + ' ' : '') + '⚠ came back before — check carefully';
    plan.push({ j: j, m: m || '—', why: why, h: hrs(j), parts: partsMsg });
  });
  Object.keys(load).forEach(function (m) { if (load[m] > cap) warn.push(m + ' has ' + Math.round(load[m] * 10) / 10 + 'h booked (day is ' + cap + 'h)'); });
  var line = function (x) { return (x.j.bookedTime ? x.j.bookedTime + ' ' : '') + mgVehLine(x.j) + ' — ' + apOneLine(mgWhat(x.j) || x.j.work || '', 50) + ' (' + Math.round(x.h * 10) / 10 + 'h)' + (x.parts ? ' ' + x.parts : ''); };
  mechs.forEach(function (m) {
    var mine = plan.filter(function (x) { return x.m === m; }); if (!mine.length) return;
    var p = R.staff.filter(function (s) { return s.name && s.name.toLowerCase() === String(m).toLowerCase() && s.wa; })[0];
    if (p) R.sayNow(p, '🔧 ' + m + ', your cars for ' + tmName + ':\n' + mine.map(function (x) { return '• ' + line(x); }).join('\n') + '\nCheck-in and health check in the workshop app as usual.', null, 'Joseph');
  });
  var text = '🗓️ Tomorrow\'s plan (' + tmName + ') — ' + jobs.length + ' car' + (jobs.length > 1 ? 's' : '') + ':\n' +
    mechs.concat(['—']).map(function (m) { var mine = plan.filter(function (x) { return x.m === m; }); return mine.length ? (m === '—' ? 'Not assigned' : m + ' (' + Math.round(load[m] * 10) / 10 + 'h)') + ':\n' + mine.map(function (x) { return '  • ' + line(x) + (x.why && x.why !== 'already set' ? ' — ' + x.why : ''); }).join('\n') : ''; }).filter(Boolean).join('\n') +
    (warn.length ? '\n\n⚠️ Sort before tomorrow:\n' + warn.map(function (w) { return '• ' + w; }).join('\n') : '\n\n✅ Parts and mechanics all set.') +
    '\nTo change one, move it on the pipeline (Mechanic on the job).';
  R.staff.filter(function (p) { return p.wa && (p === R.logan || mgHas(p, 'workshop')); }).forEach(function (p) { if (p === R.logan && mgEve(R, text)) return; R.sayNow(p, text, null, 'Joseph'); });
}
// 7 Dec 2026 (Logan: "Joseph spots problems"). Joseph already chases each job when it overstays its stage. This looks
// across the board for PATTERNS and tells Logan + Sudha at 12:30 and 16:30 (Mon–Sat), new problems only:
//  • a mechanic behind — their in-progress cars well over book time;  • someone ignoring Joseph — 3+ chases today, no reply;
//  • a supplier late on 2+ POs;  • a bottleneck — 4+ jobs over time in one stage;  • work finished but not invoiced for a day;
//  • tomorrow's diary over capacity, or under 40% full (so the advisers fill it).
var MG_PROB_AT = ['12:30', '16:30'];
function mgProblems(R) {
  if (apLondon(new Date(R.now), 'u') === '7') return;
  var mins = mgLondonMins(R.now), day = apLondon(new Date(R.now), 'yyyy-MM-dd');
  var slot = MG_PROB_AT.filter(function (t) { var m = mgMins(t); return mins >= m && mins < m + 120; })[0];
  if (!slot || R.items['probrun:' + day + slot]) return;
  R.items['probrun:' + day + slot] = R.now;
  var seen = R.items['prob:' + day] = R.items['prob:' + day] || {}, P = [], hrs = function (ms) { return Math.round(ms / 36e5 * 10) / 10 + 'h'; };
  var J = R.jobs.map(function (j0) { return R.jobsById[j0.id] || j0; }).filter(function (j) { return !mgOwnCompany(j); });
  // mechanic behind
  var mech = {};
  J.forEach(function (j) { if (j.stage !== 'inprog' || !j.mechanic) return; var since = mgStageSince(j); if (!since) return;
    var book = mgJobHours(j) * 36e5, over = (R.now - since) - Math.max(2 * 36e5, book * 1.5); if (over <= 0) return;
    (mech[j.mechanic] = mech[j.mechanic] || []).push(mgVehLine(j) + ' ' + hrs(R.now - since) + ' in' + (book ? ' (book ' + hrs(book) + ')' : '')); });
  Object.keys(mech).forEach(function (n) { P.push({ k: 'behind:' + n + ':' + mech[n].length, t: '🔧 ' + n + ' is behind — ' + mech[n].length + ' car' + (mech[n].length > 1 ? 's' : '') + ' well over time: ' + mech[n].join('; ') }); });
  // ignoring chases
  var ign = {};
  J.forEach(function (j) { ((j[R.key] || {}).chases || []).forEach(function (c) { if (c && c.name && !c.reply && !c.noNumber && apLondon(new Date(c.t || 0), 'yyyy-MM-dd') === day && R.now - c.t > 3600e3) (ign[c.name] = ign[c.name] || []).push(mgVehLine(j)); }); });
  Object.keys(ign).forEach(function (n) { var u = ign[n].filter(function (x, i, a) { return a.indexOf(x) === i; }); if (u.length >= 3 && n !== (R.logan || {}).name)
    P.push({ k: 'ignore:' + n + ':' + u.length, t: '🙉 ' + n + ' hasn\'t answered ' + u.length + ' of my chases today (' + u.slice(0, 5).join(', ') + ')' }); });
  // late suppliers
  var late = {};
  (R.pos || []).forEach(function (po) { if (!po || !po.eta || po.received || po.arrivedAt || po.status === 'Cancelled' || /received|arrived|returned/i.test(po.status || '')) return;
    if (String(po.eta).slice(0, 10) < day) (late[po.supplier || '?'] = late[po.supplier || '?'] || []).push(po.num || po.id); });
  Object.keys(late).forEach(function (sp) { if (late[sp].length >= 2) P.push({ k: 'late:' + sp + ':' + late[sp].length, t: '📦 ' + sp + ' is late on ' + late[sp].length + ' orders (' + late[sp].slice(0, 5).join(', ') + ') — worth a call' }); });
  // bottleneck
  var st = apSafe(function () { return mgStuck(R, (R.S && R.S.limits) || {}); }, []) || [], by = {};
  st.forEach(function (j) { var k = MG_STAGE_NAME[j.stage] || j.stage; (by[k] = by[k] || []).push(mgReg(j)); });
  Object.keys(by).forEach(function (k) { if (by[k].length >= 4) P.push({ k: 'neck:' + k + ':' + by[k].length, t: '🚧 ' + by[k].length + ' jobs over time in ' + k + ' (' + by[k].slice(0, 6).join(', ') + ')' }); });
  // finished, not invoiced
  var ni = J.filter(function (j) { return (j.stage === 'done' || j.stage === 'accounts') && !j.invoicedAt && mgStageSince(j) && R.now - mgStageSince(j) > 24 * 3600e3; });
  if (ni.length) P.push({ k: 'noinv:' + ni.length, t: '🧾 ' + ni.length + ' finished job' + (ni.length > 1 ? 's' : '') + ' not invoiced after a day: ' + ni.slice(0, 6).map(mgVehLine).join(', ') });
  // tomorrow's diary
  var tm = apLondon(new Date(R.now + 864e5), 'yyyy-MM-dd'), tdow = apLondon(new Date(R.now + 864e5), 'u');
  if (tdow !== '7' && slot === '16:30') { var cap = parseFloat(R.S.capacityHours) || 24, h = (mgDayHours(R)[tm] || 0);
    if (h > cap) P.push({ k: 'over:' + tm, t: '📅 Tomorrow is overbooked — ' + Math.round(h) + 'h of mechanical work for ' + cap + 'h. Move something or get help in.' });
    else if (tdow !== '6' && h < cap * 0.4) P.push({ k: 'under:' + tm, t: '📅 Tomorrow is only ' + Math.round(h) + 'h of ' + cap + 'h booked — advisers should ring the quotes waiting and Still interested.' }); }
  if (slot === '12:30' && apLondon(new Date(R.now), 'u') === '1') {
    var rr = Object.keys(R.items.resp || {}).map(function (n) { var r = mgRespRate(R, n); return r && r.n >= 3 ? n + ' ' + Math.round(r.rate * 100) + '%' + (r.mins != null ? ' (~' + r.mins + ' min)' : '') + ' of ' + r.n : ''; }).filter(Boolean);
    if (rr.length) P.push({ k: 'resp:' + day, t: '📊 Who answers my chases (last 2 weeks): ' + rr.join(', ') });
  }
  var fresh = P.filter(function (x) { return !seen[x.k]; });
  if (!fresh.length) return;
  fresh.forEach(function (x) { seen[x.k] = R.now; });
  var text = '🔎 Problems I\'ve spotted (' + slot + '):\n' + fresh.map(function (x) { return '• ' + x.t; }).join('\n');
  [R.logan].concat(R.staff.filter(function (p) { return mgHas(p, 'workshop'); })).filter(function (p, i, a) { return p && p.wa && a.indexOf(p) === i; })
    .forEach(function (p) { R.sayNow(p, text, null, 'Joseph'); });
}
// 7 Dec 2026 (Logan: "learn from your corrections"). Every evening (19:30, Mon–Sat) Joseph looks at today's chats where
// a person stepped in after Sarah (a reply typed on the KITH phone / inbox within 3 h of hers). The AI reads each one —
// what the customer said, what Sarah said, what the team said — and suggests up to 3 general rules that would have made
// Sarah get it right. Logan gets them numbered; "learn 1 3" saves those as house rules (Sarah + Joseph follow them).
function mgTeamPairs(R) {
  var pairs = [], since = R.now - 26 * 3600e3, staffNums = {};
  (R.staff || []).forEach(function (s) { if (s.wa) staffNums[s.wa] = 1; });
  Object.keys(R.leadsByPhone || {}).forEach(function (n) {
    if (staffNums[n]) return; var l = R.leadsByPhone[n], ms = ((l && l.messages) || []).filter(function (m) { return m && m.text; }).sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
    for (var i = 1; i < ms.length; i++) {
      var m = ms[i]; if (m.dir !== 'out' || (m.t || 0) < since || /-ai\d+$/.test(String(m.msgId || '')) || m.by === 'ai' || !(m.fromPhone || apStaffSent(m)) || String(m.text).length < 12) continue;
      var ai = null; for (var k = i - 1; k >= 0; k--) { if (ms[k].dir === 'out' && (/-ai\d+$/.test(String(ms[k].msgId || '')) || ms[k].by === 'ai')) { ai = ms[k]; break; } if (ms[k].dir === 'out') break; }
      if (!ai || (m.t || 0) - (ai.t || 0) > 3 * 3600e3) continue;
      var cust = ms.slice(0, i).filter(function (x) { return x.dir === 'in'; }).slice(-2).map(function (x) { return x.text; }).join(' / ');
      pairs.push({ who: l.name || 'customer', cust: apOneLine(cust, 300), sarah: apOneLine(ai.text, 400), team: apOneLine(m.text, 400) });
      break;
    }
  });
  return pairs.slice(0, 10);
}
// 7 Dec 2026 (Logan: "Sarah's whole chat brain — find where she got it wrong or went quiet, and fix those patterns").
// The evening review now reads ALL of today's chats Sarah handled, not just the ones the team stepped into:
//  • code counts: chats, bookings she made, customers left waiting (last message theirs, 30+ min, unanswered);
//  • the AI reads up to 20 of today's chats + the team's corrections and names what went wrong (wrong/unsure price,
//    promise we can't keep, question not answered, no push to book, asked twice, tone, missed upsell) and up to 3 rules.
// Logan gets "📌 Sarah's day" once; "learn 1 2" saves the rules he agrees with.
function mgSarahDay(R) {
  var start = R.now - 15 * 3600e3, staffNums = {}, chats = [], quiet = [], booked = 0;
  (R.staff || []).forEach(function (s) { if (s.wa) staffNums[s.wa] = 1; });
  Object.keys(R.leadsByPhone || {}).forEach(function (n) {
    var l = R.leadsByPhone[n]; if (!l || staffNums[n] || l.junk || l.deleted || l.supplier) return;
    var ms = (l.messages || []).filter(function (m) { return m && m.text && (m.t || 0) >= start; }).sort(function (a, b) { return a.t - b.t; });
    var ai = ms.filter(function (m) { return m.dir === 'out' && (/-ai\d+$/.test(String(m.msgId || '')) || m.by === 'ai'); });
    var last = ms[ms.length - 1];
    if (last && last.dir === 'in' && R.now - last.t > 30 * 60e3) quiet.push((l.name || 'New customer') + ' (' + Math.round((R.now - last.t) / 60e3) + ' min: "' + apOneLine(last.text, 50) + '")');
    if (!ai.length) return;
    if (ai.some(function (m) { return /\b(booked (you )?in|you'?re booked|see you on|booking (is )?confirmed)\b/i.test(m.text); })) booked++;
    chats.push({ name: l.name || 'customer', lines: ms.slice(-12).map(function (m) { return (m.dir === 'in' ? 'C: ' : (/-ai\d+$/.test(String(m.msgId || '')) || m.by === 'ai') ? 'Sarah: ' : 'Team: ') + apOneLine(m.text, 220); }) });
  });
  return { chats: chats, quiet: quiet, booked: booked };
}
function mgTeamLessons(R) {
  var day = apLondon(new Date(R.now), 'yyyy-MM-dd'), mins = mgLondonMins(R.now);
  if (apLondon(new Date(R.now), 'u') === '7' || mins < 19 * 60 + 30 || mins > 22 * 60 || R.items['teach:' + day] || !R.logan) return;
  var pairs = mgTeamPairs(R), dayv = apSafe(function () { return mgSarahDay(R); }, { chats: [], quiet: [], booked: 0 });
  R.items['teach:' + day] = { t: R.now, n: pairs.length, rules: [] };
  if (!pairs.length && !dayv.chats.length && !dayv.quiet.length) return;
  var b = null;
  if (pairs.length || dayv.chats.length) {
    var out = apSafe(function () { return mgLLM('You coach Sarah, the WhatsApp AI receptionist at KITH Cars (garage + bodyshop, Hackbridge). Her job: answer every customer warmly and fast, give honest price ranges ex VAT, get photos for bodywork, and get them BOOKED. Review today\'s chats. ' +
      'Find real mistakes only: a price that looks wrong or vague, a promise we may not keep, the customer\'s question not answered, no clear push to book / next step, asking for something they already gave, wrong tone, a missed chance (e.g. MOT due, other damage mentioned), or going quiet. Where the team replied after Sarah, learn from what the team did. ' +
      'Return JSON only: {"issues":[{"chat":<number>,"what":"short, specific, no customer names"}],"rules":[{"rule":"one clear sentence Sarah can follow next time","why":"10 words"}]} — at most 6 issues and 3 rules, most important first; empty lists if she did well.',
      (pairs.length ? 'TEAM STEPPED IN:\n' + pairs.map(function (x, i) { return 'T' + (i + 1) + '. Customer: ' + x.cust + '\n   Sarah: ' + x.sarah + '\n   Team: ' + x.team; }).join('\n') + '\n\n' : '') +
      'TODAY\'S CHATS:\n' + dayv.chats.slice(0, 20).map(function (c, i) { return '#' + (i + 1) + '\n' + c.lines.join('\n'); }).join('\n\n')); }, null);
    b = apSafe(function () { var t = String(out || ''); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); }, null);
  }
  var rules = ((b && b.rules) || []).filter(function (x) { return x && x.rule && String(x.rule).length > 10; }).slice(0, 3).map(function (x) { return { agent: 'sarah', rule: apOneLine(x.rule, 250), why: apOneLine(x.why || '', 80) }; });
  var issues = ((b && b.issues) || []).filter(function (x) { return x && x.what; }).slice(0, 6);
  R.items['teach:' + day].rules = rules;
  var head = '📌 Sarah\'s day: ' + dayv.chats.length + ' chat' + (dayv.chats.length === 1 ? '' : 's') + (dayv.booked ? ', ' + dayv.booked + ' booked in' : '') + (pairs.length ? ', team stepped in ' + pairs.length + '×' : '') + '.';
  var parts = [head];
  if (dayv.quiet.length) parts.push('⏳ Left waiting (their message last, no reply): ' + dayv.quiet.slice(0, 8).join('; '));
  if (issues.length) parts.push('Where she slipped:\n' + issues.map(function (x) { var c = dayv.chats[(parseInt(x.chat, 10) || 0) - 1]; return '• ' + apOneLine(x.what, 160) + (c ? ' (' + c.name + ')' : ''); }).join('\n'));
  if (rules.length) parts.push('She could learn:\n' + rules.map(function (x, i) { return (i + 1) + '. ' + x.rule + (x.why ? ' (' + x.why + ')' : ''); }).join('\n') + '\nReply "learn 1 2" to save the ones you agree with — or ignore.');
  if (parts.length > 1 || dayv.chats.length) R.sayNow(R.logan, parts.join('\n\n'), null, 'Joseph');
}
// 7 Dec 2026 (Logan: "Sarah's prices"). Every day after 07:00: match each finished job back to the range Sarah sent
// in its chat (lead.agent.brain lo/hi, inc VAT) and the final invoice total. Table per kind of job → row __pricecheck__
// (Sarah uses it to move her next range — apPriceAdjust). Monday 08:40 Logan gets the report: per kind, how many,
// how far off on average, how many landed inside her range, and the worst misses.
function mgPriceRows(R) {
  var byId = {}; aiPastJobs(R).forEach(function (j) { byId[j.id] = j; });
  var out = [];
  Object.keys(R.leadsByPhone || {}).forEach(function (n) { var l = R.leadsByPhone[n], b = l && l.agent && l.agent.brain;
    if (!b || !b.lo || !b.hi || !l.jobId) return; var j = byId[l.jobId];
    if (!j || !(j.invoicedAt || j.paid) || j.stage === 'lost') return;
    var tot = aiTotal(j); if (!tot) return;
    var lo = b.adj ? b.lo / b.adj : b.lo, hi = b.adj ? b.hi / b.adj : b.hi, mid = (lo + hi) / 2;                 // compare with the Brain's own figure
    out.push({ j: j, cat: b.cat || apPriceCat(j.work || l.what || ''), lo: lo, hi: hi, tot: tot, ratio: tot / mid, inside: tot >= b.lo * 0.97 && tot <= b.hi * 1.03 });
  });
  return out;
}
function mgPriceCheck(R) {
  var mins = mgLondonMins(R.now), day = apLondon(new Date(R.now), 'yyyy-MM-dd'); if (mins < 7 * 60) return;
  var Pp = PropertiesService.getScriptProperties();
  var need = Pp.getProperty('MG_PRICE_DAY') !== day, report = apLondon(new Date(R.now), 'u') === '1' && mins >= 8 * 60 + 40 && Pp.getProperty('MG_PRICE_REP') !== day;
  if (!need && !report) return;
  var rows = mgPriceRows(R), cats = {};
  rows.forEach(function (x) { var c = cats[x.cat] = cats[x.cat] || { n: 0, rs: [], inside: 0 }; c.n++; c.rs.push(x.ratio); if (x.inside) c.inside++; });
  Object.keys(cats).forEach(function (k) { var c = cats[k], rs = c.rs.slice().sort(function (a, b) { return a - b; });
    c.ratio = Math.round(rs[Math.floor(rs.length / 2)] * 100) / 100; delete c.rs; });
  if (need) { if (R.live) { apCasRow('__pricecheck__', function () { return { cats: cats, at: apTs(new Date(R.now)), n: rows.length }; }); Pp.setProperty('MG_PRICE_DAY', day); } else R.items.priceTable = cats; }
  if (report) {
    if (R.live) Pp.setProperty('MG_PRICE_REP', day);
    if (!rows.length) return;
    var keys = Object.keys(cats).sort(function (a, b) { return cats[b].n - cats[a].n; });
    var pct = function (r) { var p = Math.round((r - 1) * 100); return (p > 0 ? '+' : '') + p + '%'; };
    var worst = rows.slice().sort(function (a, b) { return Math.abs(Math.log(b.ratio)) - Math.abs(Math.log(a.ratio)); }).slice(0, 5);
    var text = '🎯 Sarah\'s prices vs what we charged (' + rows.length + ' finished jobs with a range):\n' + keys.map(function (k) { var c = cats[k];
      return '• ' + k + ': ' + c.n + ' jobs, invoice ' + pct(c.ratio) + ' vs her range, ' + c.inside + '/' + c.n + ' inside' + (c.n >= 4 && Math.abs(c.ratio - 1) >= 0.15 && k !== 'other' ? ' → her ranges now moved ' + pct(Math.max(0.6, Math.min(1.4, c.ratio))) : ''); }).join('\n') +
      '\nBiggest misses: ' + worst.map(function (x) { return mgVehLine(x.j) + ' ' + x.cat + ' range £' + Math.round(x.lo) + '–£' + Math.round(x.hi) + ', invoiced £' + Math.round(x.tot); }).join('; ') +
      '\n(All inc VAT.)';
    if (R.logan) R.sayNow(R.logan, text, null, 'Joseph');
  }
}
// 6 Dec 2026 (Logan: "get them booked in straight away and have a system where it chases up bookings or takes a
// deposit for the booking slot … deposit for parts"). Deposit rule (Service Adviser SOP / adviser.ts / index.html
// depositNeeded): mechanical quote £200+ inc VAT → 50% up front; bodywork → 50% only when parts need ordering; never
// fleet/account, comebacks, or when switched off on the job. For a job that's booked (from 6 Dec) with a deposit due
// and not taken: Sarah sends a Stripe card link (relay makePayLink, same project) → reminder after 24 h → after 48 h
// (or the day before the booking) the advisers + Logan are told to ring them. Stripe webhook marks it paid.
var MG_DEP_FROM = Date.parse('2026-12-06T21:00:00Z');
// 7 Dec (shared memory): customer's other jobs (same phone/reg) — a slow payer always pays a deposit
function mgCustJobs(R, j) {
  var ph = String(j.phone || j.waNumber || '').replace(/\D/g, '').slice(-10), rg = mgReg(j);
  return apSafe(function () { return aiPastJobs(R).filter(function (x) { return x.id !== j.id && ((ph.length >= 9 && String(x.phone || x.waNumber || '').replace(/\D/g, '').slice(-10) === ph) || (rg && mgReg(x) === rg)); }); }, []) || [];
}
var AI_BW_SLOT_FEE = 20;   // 10 Dec 2026 (Logan): bodywork slot reservation fee
function mgDepositNeeded(j, R) {
  if (j.fleetAccount || j.comebackNoCharge || j.depositMode === 'off') return false;
  if (j.depositMode === 'on') return true;
  if (R && apCustFlags(mgCustJobs(R, j), R.now).slow) return true;
  // 10 Dec 2026 (Logan): bodywork always takes a £20 booking fee to hold the slot; more (50%) when parts are being ordered
  if (apSideOf(j) === 'bodywork') return true;
  return aiTotal(j) >= 200;
}
function mgDepositStep(R) {
  if (!R.S.customerMsgs || apLondon(new Date(R.now), 'u') === '7') return;
  var mins = mgLondonMins(R.now); if (mins < 9 * 60 || mins >= 19 * 60) return;
  var q15 = apLondon(new Date(R.now), 'yyyy-MM-dd HH') + ':' + Math.floor(mins % 60 / 15); if (R.items['depq'] === q15) return; R.items['depq'] = q15;   // 8 Dec: every 15 min (quota)
  var today = apLondon(new Date(R.now), 'yyyy-MM-dd'), tomorrow = apLondon(new Date(R.now + 864e5), 'yyyy-MM-dd');
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id];
    if (!j || j.stage !== 'booked' || j.depositConfirmed || !j.bookedFor || j.bookedFor < today || !mgRetail(j) || mgOwnCompany(j)) return;
    var since = mgStageSince(j); if (!since || since < MG_DEP_FROM || !mgDepositNeeded(j, R)) return;
    var bwParts = apSideOf(j) === 'bodywork' && (j.parts || []).some(function (p) { return p && String(p.name || '').trim() && !p.fromStock && !p.stock; });
    var amt = apSideOf(j) === 'bodywork' && !bwParts ? AI_BW_SLOT_FEE : Math.round(aiTotal(j) * 50) / 100; if (amt < 1) return;
    var st = R.items['dep:' + j.id] || {}, when = apLondon(new Date(Date.parse(j.bookedFor + 'T12:00:00Z')), 'EEE d MMM') + (j.bookedTime ? ' at ' + j.bookedTime : '');
    var tellTeam = function (text) { var seen = {}; R.staff.filter(function (p) { return p.wa && (mgHas(p, 'adviser') || p === R.logan) && !seen[p.wa] && (seen[p.wa] = 1); }).forEach(function (p) { R.sayNow(p, text, j, 'Aisha'); }); };
    if (!st.sentAt) {
      var link = apSafe(function () { return makePayLink({ amount: amt, jobId: j.id, kind: 'deposit', reg: j.reg, jobNo: mgKc(R, j) }); }, { ok: false, error: 'link failed' });
      if (!link || !link.ok) {
        if (!st.noLink) { st.noLink = R.now; R.items['dep:' + j.id] = st; tellTeam('💳 Deposit due: ' + mgVehLine(j) + ' · ' + (j.name || '') + ' booked ' + when + ' — £' + amt.toFixed(2) + ' (50%). I couldn\'t make a card link (' + ((link && link.error) || 'Stripe') + ') — please take it by phone or bank transfer and record it on the job.'); }
        return;
      }
      if (mgCustomer(R, j, 'deposit_request', 'Hi ' + apFirst(j.name) + ', to hold your booking on ' + when + ' we take ' + (amt === AI_BW_SLOT_FEE && apSideOf(j) === 'bodywork' ? 'a £' + amt.toFixed(2) + ' booking fee to reserve your slot' : 'a 50% deposit of £' + amt.toFixed(2)) + ' — it comes off your final bill, and moves with you if you need to change the day.' + (apIsBodywork(j) ? ' For bodywork the deposit isn\'t refunded if you cancel, as we order paint and parts for your car — but we keep it as credit towards your next job with us.' : '') + ' You can pay securely by card here: ' + link.url + ' — Sarah, KITH Cars', 'deposit link £' + amt.toFixed(2))) {
        st.sentAt = R.now; st.url = link.url; R.items['dep:' + j.id] = st;
        if (R.live) apCasJob(j.id, function (x) { x.payLinks = (x.payLinks || []).concat([{ kind: 'deposit', url: link.url, amount: amt, at: apTs(new Date(R.now)), by: 'Aisha' }]); return x; });
      }
      return;
    }
    if (!st.remindAt && R.now - st.sentAt > 24 * 3600e3 && j.bookedFor > tomorrow) {
      if (mgCustomer(R, j, 'deposit_request', 'Hi ' + apFirst(j.name) + ', just a reminder about the £' + amt.toFixed(2) + ' deposit to hold ' + when + ': ' + st.url + ' — any problem, just reply here. — Sarah, KITH Cars', 'deposit reminder')) { st.remindAt = R.now; R.items['dep:' + j.id] = st; }
      return;
    }
    if (!st.teamAt && (R.now - st.sentAt > 48 * 3600e3 || j.bookedFor <= tomorrow)) {
      st.teamAt = R.now; R.items['dep:' + j.id] = st;
      tellTeam('💳 Deposit NOT paid: ' + mgVehLine(j) + ' · ' + (j.name || '') + ' booked ' + when + ' — £' + amt.toFixed(2) + '. Link sent ' + apLondon(new Date(st.sentAt), 'EEE HH:mm') + (st.remindAt ? ', reminded' : '') + '. Please ring them — keep the slot or free it?');
    }
  });
}
// 6 Dec 2026 (Logan: courtesy cars). Day before the booking, 17:00+: agreement not signed → Sarah sends the link again
// (once). On the day, 08:00+: the workshop is told a courtesy car is needed and whether it's signed — no keys until it is.
function mgCourtesyDay(R) {
  if (apLondon(new Date(R.now), 'u') === '7') return;
  var mins = mgLondonMins(R.now), today = apLondon(new Date(R.now), 'yyyy-MM-dd'), tomorrow = apLondon(new Date(R.now + 864e5), 'yyyy-MM-dd');
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id], c = j && j.courtesy; if (!c || !c.requested || c.declined || j.stage !== 'booked' || apIsClaimJob(j)) return;   // 7 Dec: claims → rental team, no agreement
    if (j.bookedFor === tomorrow && !c.signedAt && mins >= 17 * 60 && !R.items['ccr:' + j.id]) {
      R.items['ccr:' + j.id] = { t: R.now };
      mgCustomer(R, j, 'courtesy_terms', 'Hi ' + apFirst(j.name) + ', just a reminder to sign the courtesy car agreement before tomorrow — it only takes a minute: ' + apCourtesyLink(j) + ' — Sarah, KITH Cars', 'courtesy car agreement reminder');
    }
    if (j.bookedFor === today && mins >= 8 * 60 && !R.items['ccd:' + j.id]) {
      var p = mgPickRole(R, 'workshop'); if (!p || !p.wa) return;
      R.items['ccd:' + j.id] = { t: R.now };
      R.sayNow(p, '🚗 Courtesy car needed today — ' + mgVehLine(j) + ' · ' + (j.name || '') + (j.bookedTime ? ' at ' + j.bookedTime : '') + '\n' +
        (c.signedAt ? '✅ Agreement signed by ' + (c.signedName || 'the customer') + '. Check their licence matches, photo the courtesy car at handover.' : '❌ Agreement NOT signed yet — don\'t hand the keys over until it is. Link for them: ' + apCourtesyLink(j)), j, 'Joseph');
    }
  });
}
// 5 Dec 2026 (Logan: "parts auto-ordering"): when a job is booked, parts get a ready-to-order list — every part on the
// job with qty and part number, grouped by the supplier we last bought that part from (from past orders), and the
// day it's needed. They order it and raise the PO as normal; the PO chase picks it up if they don't.
function mgPartsDraft(R, j) {
  var parts = (j.parts || []).filter(function (x) { return x && x.name && !x.maybe; });
  if (!parts.length) return '\nParts: no parts on the job yet — check with the estimator what\'s needed.';
  var last = {};
  (R.pos || []).slice().sort(function (a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); }).forEach(function (po) {
    (po.items || []).forEach(function (i) { if (i && i.name && po.supplier) last[String(i.name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()] = po.supplier; }); });
  var groups = {};
  parts.forEach(function (x) {
    var key = String(x.name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), sup = x.supplier || x.supplier1 || last[key] || 'usual supplier';
    (groups[sup] = groups[sup] || []).push('  – ' + (parseFloat(x.qty) || 1) + ' × ' + x.name + (x.num || x.partNo ? ' (' + (x.num || x.partNo) + ')' : ''));
  });
  return '\n\n🛒 Parts to order:\n' + Object.keys(groups).map(function (g) { return g + ':\n' + groups[g].join('\n'); }).join('\n') + '\nReply "ordered" (with the supplier if different) once it\'s raised.';
}
// 5 Dec 2026 (Logan: "photo check-in"): when a car arrives (Checked in), the workshop is asked once for the mileage and
// photos (dashboard + four corners). Photos / mileage they send back — swiped onto that message, or within 2 hours with
// the reg / KC — are saved on the job (arrivalPhotos, mileageIn) and the AI notes any damage it can see (arrivalDamage).
var MG_FEAT_5DEC = Date.parse('2026-12-06T00:00:00Z');   // photo check-in + voice briefing start from here (no backlog)
function mgArrivalAsk(R) {
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || j.stage !== 'checkin' || j.arrivalPhotos || R.items['arr:' + j.id]) return;
    var since = mgStageSince(j); if (!since || since < MG_FEAT_5DEC || R.now - since > 864e5) return;
    var p = mgPickRole(R, 'workshop'); if (!p || !p.wa) return;
    R.items['arr:' + j.id] = { t: R.now, wa: p.wa };
    R.sayNow(p, '📸 ' + mgVehLine(j) + ' is in. Swipe-reply to this with the mileage and photos — dashboard + all four corners — so any damage is on record before we start.', j, 'Joseph');
  });
}
function mgArrivalPhotos(R, p, text) {
  var t = String(text || ''), urls = t.match(/https:\/\/[^\s"']+\/storage\/v1\/object\/public\/[^\s"']+\.(?:jpe?g|png|webp|heic)\b/gi) || [];
  var tag = (t.match(/\[job ([^\]]+)\]/) || [])[1], j = tag ? R.jobsById[tag] : null;
  if (!j) { var hits = mgKcJobs(R, t); if (hits.length === 1) j = hits[0]; }
  if (!j) { var f = ' ' + t.toUpperCase().replace(/[^A-Z0-9]+/g, ' ') + ' '; var h2 = R.jobs.filter(function (x) { var r = mgReg(x); return r && r.length >= 5 && f.indexOf(' ' + r + ' ') >= 0 && ['checkin', 'inprog'].indexOf(x.stage) >= 0; }); if (h2.length === 1) j = h2[0]; }
  if (!j || ['checkin', 'inprog', 'authwait'].indexOf(j.stage) < 0) return false;
  var ask = R.items['arr:' + j.id]; if (!ask || R.now - ask.t > 2 * 864e5) return false;
  var words = t.replace(/https:\/\/\S+/g, ' ').replace(/\[job [^\]]*\]/g, ' ');
  var mil = (words.match(/\b(\d{1,3}(?:,\d{3})+|\d{4,6})\s*(?:k\b|miles?|mi\b)?/i) || [])[1], mileage = mil ? parseInt(mil.replace(/,/g, ''), 10) : 0;
  if (!urls.length && !mileage) return false;
  var dmg = '';
  if (urls.length) dmg = apSafe(function () { return apOneLine(mgLLM('You check arrival photos of a customer\'s car at a UK garage. In ONE short line, list visible damage (scratches, dents, cracks, kerbed wheels, warning lights on the dashboard, mileage on the dash if readable). If nothing, say "No damage seen".', 'Arrival photos for ' + mgVehLine(j) + '. ' + urls.join(' ')) || '', 200); }, '') || '';
  if (!mileage) { var dm = dmg.match(/(\d{1,3}(?:,\d{3})+|\d{4,6})\s*miles/i); if (dm) mileage = parseInt(dm[1].replace(/,/g, ''), 10); }
  if (R.live) apCasJob(j.id, function (x) {
    x.arrivalPhotos = (x.arrivalPhotos || []).concat(urls.map(function (u) { return { url: u, by: p.name, at: apTs(new Date(R.now)) }; }));
    if (mileage && !x.mileageIn) x.mileageIn = mileage; if (dmg) x.arrivalDamage = dmg;
    x.log = (x.log || []).concat([{ t: apTs(new Date(R.now)), s: '📸 Arrival: ' + urls.length + ' photo' + (urls.length === 1 ? '' : 's') + (mileage ? ', ' + mileage + ' miles' : '') + (dmg ? ' — ' + dmg : '') + ' (' + p.name + ')' }]); return x; });
  j.arrivalPhotos = (j.arrivalPhotos || []).concat(urls); 
  R.sayNow(p, '📸 Saved on ' + mgVehLine(j) + ': ' + urls.length + ' photo' + (urls.length === 1 ? '' : 's') + (mileage ? ', ' + mileage.toLocaleString('en-GB') + ' miles' : ', no mileage yet — send it when you can') + (dmg ? '\n' + dmg : '') + '.', j, 'Joseph');
  return true;
}
// 5 Dec 2026 (Logan's handbook): "anything the mechanic says the car needs gets upsold — it goes to the CRM for Logan /
// Joe / Elvis to call". A workshop message about a car that's in ("KC-2041 also needs rear pads", "GX66OFU front tyres
// are low, recommend replacing") is saved on the job as an upsell; crm.html shows it under Upsells with a call script.
var MG_UPSELL_RE = /\b(also needs?|will need|needs? (?:a |new |replacing|replacement|changing|doing)|recommend(?:ed)?|advis(?:e|ory)|worn|leak(?:ing|s)?|low on|is low|are low|perished|cracked|split|seized|snapped|play in|knocking|due (?:a|an|for))\b/i;
// 8 Dec 2026 (Logan: "health check upsells"). When a mechanic finishes a health check (workshop app: healthCheck.status
// 'sent') on a car that's still with us, every RED (needs doing now) and AMBER (keep an eye on) item becomes an upsell on
// the job (Sales CRM → Upsells to call), the estimator is asked to price the reds, and Sarah sends the customer the
// findings — reds first, with the mechanic's notes and readings — asking if they'd like them priced while the car's in.
// Retail only, customer messages on, once per check. Item names/thresholds copied from kith-hc.js.
var MG_HC_ITEMS = {"oil": ["Engine oil level and condition"], "coolant": ["Coolant level and condition"], "brakefluid": ["Brake fluid level and condition"], "screenwash": ["Screenwash level"], "battery": ["Battery condition and terminals"], "belt": ["Auxiliary / drive belt"], "hoses": ["Coolant hoses and radiator"], "leaks": ["Engine oil or fluid leaks"], "psfluid": ["Power steering fluid"], "airfilter": ["Air and pollen filters"], "mounts": ["Engine mounts"], "cambelt": ["Cambelt / timing belt due (records)"], "headlights": ["Headlights (dipped and main beam)"], "rearlights": ["Rear lights and brake lights"], "indicators": ["Indicators and hazards"], "warnings": ["Dashboard warning lights"], "wipers": ["Wiper blades and washers"], "horn": ["Horn"], "sidelights": ["Side lights and number plate lights"], "foglights": ["Fog lights and reverse light"], "hvac": ["Heater, air con and demist"], "interior": ["Interior lights"], "windows": ["Electric windows, mirrors and service light"], "tyre_fl": ["Tyre — front left", "tread"], "tyre_fr": ["Tyre — front right", "tread"], "tyre_rl": ["Tyre — rear left", "tread"], "tyre_rr": ["Tyre — rear right", "tread"], "pressures": ["Tyre pressures set"], "spare": ["Spare wheel / repair kit and locking nut key"], "wheels": ["Wheel and tyre damage (sidewalls, rims)"], "bearings": ["Wheel bearings"], "pads_f": ["Front brake pads", "pad"], "pads_r": ["Rear brake pads / shoes", "pad"], "handbrake": ["Handbrake / parking brake"], "discs_f": ["Front discs"], "discs_r": ["Rear discs / drums"], "pipes": ["Brake pipes and hoses"], "calipers": ["Calipers"], "shocks_f": ["Front shock absorbers"], "shocks_r": ["Rear shock absorbers"], "trackrods": ["Track rod ends"], "steerplay": ["Steering play and power assist"], "cvboots": ["CV boots and driveshafts"], "springs": ["Road springs"], "balljoints": ["Ball joints"], "bushes": ["Suspension arms and bushes"], "rack": ["Steering rack and gaiters"], "exhaust": ["Exhaust system and mountings"], "clutch": ["Clutch / gearbox operation"], "smoke": ["Exhaust smoke / emissions"], "fuel": ["Fuel lines and tank"], "gbleaks": ["Gearbox and diff leaks"], "corrosion": ["Underbody corrosion and undertrays"], "screen": ["Windscreen chips and cracks"], "seatbelts": ["Seatbelts"], "plates": ["Number plates"], "mirrors": ["Mirrors (glass and housings)"], "doors": ["Doors, locks and boot"], "bodywork": ["Bodywork damage"], "roadtest": ["Road test"]};
function mgHcRag(id, e) {
  var it = MG_HC_ITEMS[id] || [], r = (e && e.rag) || '', rd = (e && e.reading) || {};
  if (it[1] === 'tread' || it[1] === 'pad') { var v = ['inner', 'mid', 'outer'].map(function (k) { return parseFloat(rd[k]); }).filter(function (x) { return !isNaN(x); });
    if (v.length) { var lo = Math.min.apply(null, v), fr = it[1] === 'tread' ? (lo < 1.6 ? 'red' : lo < 3 ? 'amber' : 'green') : (lo <= 3 ? 'red' : lo <= 5 ? 'amber' : 'green');
      if (!r || r === 'green' || (r === 'amber' && fr === 'red')) r = fr; } }
  return r;
}
function mgHcOffer(R) {
  if (!R.S.customerMsgs) return;
  var mins = mgLondonMins(R.now); if (mins < 8 * 60 || mins >= 19 * 60) return;
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id] || j0, hc = j.healthCheck;
    if (!hc || hc.status !== 'sent' || j.hcOfferedAt || R.items['hcoff:' + j.id] || ['checkin', 'inprog', 'authwait', 'done', 'booked'].indexOf(j.stage) < 0) return;
    if (!mgRetail(j) || mgOwnCompany(j) || j.noCustomerMsg) return;
    R.items['hcoff:' + j.id] = R.now;
    var f = Object.keys(hc.items || {}).map(function (id) { var e = hc.items[id] || {}; return { id: id, name: (MG_HC_ITEMS[id] || [id])[0], rag: mgHcRag(id, e), note: e.note || '', photos: (e.photos || []).length, rd: e.reading || null }; })
      .filter(function (x) { return x.rag === 'red' || x.rag === 'amber'; }).sort(function (a, b) { return (a.rag === 'red' ? 0 : 1) - (b.rag === 'red' ? 0 : 1); });
    if (!f.length) return;
    var rdTxt = function (x) { if (!x.rd) return ''; var v = ['inner', 'mid', 'outer'].map(function (k) { return x.rd[k]; }).filter(function (n) { return n !== '' && n != null; }); return v.length ? ' (' + v.join('/') + 'mm)' : ''; };
    var line = function (x) { return x.name + (x.note ? ' — ' + apOneLine(x.note, 90) : '') + rdTxt(x); };
    var reds = f.filter(function (x) { return x.rag === 'red'; }), ambers = f.filter(function (x) { return x.rag === 'amber'; });
    var ups = f.map(function (x) { return { what: (x.rag === 'red' ? '🔴 ' : '🟠 ') + line(x), by: 'Health check (' + (hc.completedBy || 'mechanic') + ')', at: apTs(new Date(R.now)), t: R.now, status: 'call', src: 'hc', hcItem: x.id }; });
    if (R.live) apCasJob(j.id, function (x) { if (x.hcOfferedAt) return null; var have = (x.upsells || []).map(function (u) { return u && u.hcItem; });
      x.upsells = (x.upsells || []).concat(ups.filter(function (u) { return have.indexOf(u.hcItem) < 0; })); x.hcOfferedAt = apTs(new Date(R.now));
      x.log = (x.log || []).concat([{ t: apTs(new Date(R.now)), s: '🩺 Health check: ' + reds.length + ' urgent, ' + ambers.length + ' advisory — added as upsells; Sarah told the customer' }]); return x; });
    var txt = 'Hi ' + apFirst(j.name) + ', our technician has finished the health check on your ' + apVeh(j) + '.' +
      (reds.length ? '\n\nNeeds doing now:\n' + reds.map(function (x) { return '• ' + line(x); }).join('\n') : '') +
      (ambers.length ? '\n\nKeep an eye on:\n' + ambers.slice(0, 6).map(function (x) { return '• ' + line(x); }).join('\n') : '') +
      '\n\nAs the car\'s already with us, it\'s the cheapest time to sort ' + (reds.length ? 'the urgent ones' : 'these') + ' — would you like us to price ' + (f.length > 1 ? 'them' : 'it') + '? Just reply here. Nothing is done without your OK. — Sarah, KITH Cars';
    mgCustomer(R, j, 'hc_findings', txt, 'health check findings (' + reds.length + ' urgent, ' + ambers.length + ' advisory)');
    if (reds.length) { var seen = {}; ['estimator', 'workshop'].forEach(function (role) { var p = mgPickRole(R, role); if (p && p.wa && !seen[p.wa]) { seen[p.wa] = 1;
      R.sayNow(p, '🩺 Health check on ' + mgVehLine(j) + ' found ' + reds.length + ' urgent: ' + reds.map(function (x) { return x.name; }).join(', ') + '. Sarah has told the customer — please price them so we can send the quote while the car is in.', j, 'Joseph'); } }); }
  });
}
function mgUpsellFromText(R, p, text) {
  var t = String(text || ''); if (!MG_UPSELL_RE.test(t) || /\?\s*$/.test(t)) return false;
  var jobs = mgKcJobs(R, t);
  if (!jobs.length) { var flat = ' ' + t.toUpperCase().replace(/[^A-Z0-9]+/g, ' ') + ' ';
    R.jobs.forEach(function (j) { var r = mgReg(j); if (r && r.length >= 5 && flat.indexOf(' ' + r + ' ') >= 0) jobs.push(j); }); }
  jobs = jobs.filter(function (j) { return ['checkin', 'inprog', 'authwait', 'done', 'booked'].indexOf(j.stage) >= 0; });
  if (jobs.length !== 1) return false;
  var j = jobs[0], what = apOneLine(t.replace(/\bKC\s*[-–#]?\s*\d{2,6}\b/gi, '').replace(new RegExp(mgReg(j).split('').join('\\s*'), 'i'), '').replace(/^[\s,.:\-–]+/, ''), 200);
  if (what.length < 4 || (j.upsells || []).some(function (u) { return u && u.what === what; })) return false;
  var u = { what: what, by: p.name, at: apTs(new Date(R.now)), t: R.now, status: 'call' };
  j.upsells = (j.upsells || []).concat([u]);
  if (R.live) apCasJob(j.id, function (x) { if ((x.upsells || []).some(function (y) { return y && y.what === what; })) return null;
    x.upsells = (x.upsells || []).concat([u]); x.log = (x.log || []).concat([{ t: u.at, s: '💡 Upsell from ' + p.name + ': ' + what + ' — in the Sales CRM to call the customer' }]); return x; });
  mgAct(R, 'note', j, p.name, mgT(R) + p.name + ' spotted extra work: ' + what + ' — added to the Sales CRM to call');
  if (R.logan && R.logan.wa && R.logan !== p) R.sayNow(R.logan, '💡 Upsell on ' + mgVehLine(j) + ' (' + (j.name || 'customer') + '): ' + what + ' — ' + p.name + '. It\'s in the Sales CRM under Upsells to call.', j, 'Joseph');
  return true;
}
function mgUpsellYes(R) {
  R.jobs.forEach(function (j0) {
    var j = R.jobsById[j0.id]; if (!j || !(j.upsells || []).length) return;
    (j.upsells || []).forEach(function (u, k) {
      if (!u || u.status !== 'yes' || u.toldAt || R.items['upy:' + j.id + ':' + k]) return;
      R.items['upy:' + j.id + ':' + k] = { t: R.now };
      var text = '✅ ' + (j.name || 'The customer') + ' said YES to extra work on ' + mgVehLine(j) + ': ' + u.what + ' (' + (u.by2 || 'sales') + '). Please price it and add it to the job before it\'s done.';
      var seen = {}; ['workshop', 'estimator'].forEach(function (role) { var p = mgPickRole(R, role); if (p && p.wa && !seen[p.wa]) { seen[p.wa] = 1; R.sayNow(p, text, j, 'Joseph'); } });
      if (R.live) apCasJob(j.id, function (x) { var y = (x.upsells || [])[k]; if (!y || y.toldAt) return null; y.toldAt = apTs(new Date(R.now)); return x; });
    });
  });
}
// 5 Dec 2026 (Logan: "all the customer details we have … a we miss you Christmas message on WhatsApp" — agreed: batches
// of a few hundred a day, most recent customers first, "reply STOP to opt out", so the WhatsApp number isn't flagged).
// Logan (or a director) starts / stops it on WhatsApp: "start the christmas campaign" [300 a day] · "stop the christmas
// campaign" · "christmas campaign status". State lives in the __xmas__ row: queue (built once a day), sent{number: t}.
// Sends 10:30–16:30 Mon–Sat, spread through the window, never more than perDay a day. Same exclusions as the win-back
// (open job, trade / own company / warranty, complaint, opted out, car gone, staff) plus anyone Sarah messaged in the
// last 14 days. Safety: if more than 3% of the people sent to reply STOP (after 100), it pauses itself and tells Logan.
var MG_XMAS = { row: '__xmas__', perDay: 250, from: '10:30', to: '16:30', until: '2026-12-23', stopPause: 0.03,
  offer: '£20 off your next job if you book before 31 January' };
function mgXmasText(j) {
  return 'Hi ' + apFirst(j.name) + ', Merry Christmas from all of us at KITH Cars! 🎄 We haven\'t seen your ' + String(apVeh(j) || 'car').replace(/^your\s+/i, '') +
    ' for a while — if it needs anything before the new year (service, MOT, brakes, bodywork), just reply here. As a thank-you for coming back: ' + MG_XMAS.offer + '. Reply STOP to opt out.';
}
function mgXmasCommand(R, p, text) {
  var t = String(text || '').trim().toLowerCase();
  if (!/\b(christmas|xmas)\b/.test(t) || !/\b(campaign|messages?|blast|broadcast|we miss you)\b/.test(t)) return false;
  if (!p || !(p === R.logan || mgHas(p, 'director'))) return false;
  var act = /\b(stop|pause|cancel|hold)\b/.test(t) ? 'stop' : /\b(start|go|send|launch|begin|resume|switch on|turn on)\b/.test(t) ? 'start' : /\b(status|how|progress|update|report)\b/.test(t) ? 'status' : '';
  if (!act) return false;
  var per = (t.match(/\b(\d{2,4})\s*(a|per|each)\s*day\b/) || [])[1];
  var st = apSafe(function () { return apGetRow(MG_XMAS.row).data || {}; }, {}) || {};
  if (act === 'status') { R.sayNow(p, mgXmasStatus(R, st), null, 'Joseph'); return true; }
  apSafe(function () { CacheService.getScriptCache().remove('MG_XMAS_OFF'); });
  if (R.live) apCasRow(MG_XMAS.row, function (x) { x = x || {}; x.sent = x.sent || {};
    if (act === 'start') { x.on = true; x.pausedWhy = ''; x.startedAt = x.startedAt || R.now; x.by = p.name; if (per) x.perDay = Math.min(1000, Math.max(20, +per)); x.queueDay = ''; }
    else { x.on = false; x.stoppedAt = R.now; x.stoppedBy = p.name; }
    return x; });
  var n = Object.keys(st.sent || {}).length, perDay = per ? +per : (st.perDay || MG_XMAS.perDay);
  R.sayNow(p, act === 'start'
    ? '🎄 Christmas "we miss you" campaign is ON — about ' + perDay + ' a day, ' + MG_XMAS.from + '–' + MG_XMAS.to + ' Mon–Sat, most recent customers first' + (n ? ' (' + n + ' already sent)' : '') + '. It pauses itself if people start replying STOP. Say "christmas campaign status" any time, or "stop the christmas campaign".\nNote: it needs the WhatsApp template kith_christmas_miss_you approved in Meta, or most people won\'t get it.'
    : '🎄 Christmas campaign stopped' + (n ? ' — ' + n + ' sent so far' : '') + '. Say "start the christmas campaign" to carry on.', null, 'Joseph');
  return true;
}
function mgXmasStatus(R, st) {
  var sent = Object.keys(st.sent || {}), stops = mgXmasStops(R, st), today = apLondon(new Date(R.now), 'yyyy-MM-dd');
  var replied = sent.filter(function (n) { var l = R.leadsByPhone[n]; return l && (l.messages || []).some(function (m) { return m && m.dir === 'in' && m.t > st.sent[n]; }); }).length;
  return '🎄 Christmas campaign: ' + (st.on ? 'ON' : st.pausedWhy ? 'PAUSED — ' + st.pausedWhy : 'off') + '\n• Sent: ' + sent.length + ' (' + ((st.days || {})[today] || 0) + ' today)\n• Left in the queue: ' + ((st.queue || []).length) +
    '\n• Replied: ' + replied + ' · STOP: ' + stops + (sent.length ? ' (' + Math.round(stops / sent.length * 1000) / 10 + '%)' : '') + '\n• ' + (st.perDay || MG_XMAS.perDay) + ' a day, ' + MG_XMAS.from + '–' + MG_XMAS.to + ' Mon–Sat, until ' + MG_XMAS.until;
}
function mgXmasStops(R, st) {
  return Object.keys(st.sent || {}).filter(function (n) { var l = R.leadsByPhone[n]; if (!l) return false;
    return (l.agent || {}).optedOut || (l.messages || []).some(function (m) { return m && m.dir === 'in' && m.t > st.sent[n] && /^\s*(stop|unsubscribe|opt ?out|remove me|take me off)\b/i.test(String(m.text || '')); }); }).length;
}
// Who gets it: one entry per mobile number, newest job first.
function mgXmasQueue(done, openNums, optedOut, sent, recent) {
  var byNum = {}, bad = {};
  done.forEach(function (j) {
    var n = apJobNumber(j); if (!n || !/^447\d{9}$/.test(n) || sent[n] || openNums[n] || optedOut[n] || recent[n] || apIsStaff(n)) return;
    if (j.noCustomerMsg || !mgRetail(j) || mgOwnCompany(j) || aiWarrantyJob(j) || j.third) { bad[n] = 1; return; }   // a business / gone car on that number → leave the number out
    var t = mgLifeT(j) || mgStageSince(j) || 0;
    if (!byNum[n] || t > byNum[n].t) byNum[n] = { n: n, id: j.id, t: t, j: j };
  });
  return Object.keys(byNum).filter(function (n) { return !bad[n]; }).map(function (n) { return byNum[n]; })
    .filter(function (x) { return !MG_COMPLAINT_RE.test([x.j.notes, x.j.signOffNote, (x.j.log || []).slice(-15).map(function (l) { return l && l.s; }).join(' ')].join(' ')); })
    .sort(function (a, b) { return b.t - a.t; }).map(function (x) { return { n: x.n, id: x.id }; });
}
function mgXmas(R) {
  if (!R.S.customerMsgs) return;
  var mins = mgLondonMins(R.now), today = apLondon(new Date(R.now), 'yyyy-MM-dd');
  if (apLondon(new Date(R.now), 'u') === '7' || today > MG_XMAS.until || mins < mgMins(MG_XMAS.from) || mins >= mgMins(MG_XMAS.to)) return;
  var C = CacheService.getScriptCache(); if (C.get('MG_XMAS_OFF')) return;                       // 8 Dec: off → look again in 10 min (quota)
  var row = apGetRow(MG_XMAS.row), st = (row && row.data) || {};
  if (!st.on) { C.put('MG_XMAS_OFF', '1', 600); return; }
  st.sent = st.sent || {}; st.days = st.days || {};
  var nSent = Object.keys(st.sent).length, stops = mgXmasStops(R, st);
  if (nSent >= 100 && stops / nSent > MG_XMAS.stopPause) {                                    // people don't want it — protect the number
    if (R.live) apCasRow(MG_XMAS.row, function (x) { if (!x || !x.on) return null; x.on = false; x.pausedWhy = stops + ' of ' + nSent + ' replied STOP'; x.pausedAt = R.now; return x; });
    if (R.logan) R.sayNow(R.logan, '🎄⚠️ Christmas campaign PAUSED: ' + stops + ' of ' + nSent + ' people replied STOP (over 3%). That can get the WhatsApp number restricted. Say "start the christmas campaign" if you want to carry on anyway.', null, 'Joseph');
    return;
  }
  var perDay = st.perDay || MG_XMAS.perDay, doneToday = st.days[today] || 0;
  var span = mgMins(MG_XMAS.to) - mgMins(MG_XMAS.from), allowed = Math.min(perDay, Math.ceil(perDay * (mins - mgMins(MG_XMAS.from) + 1) / span));
  var room = Math.min(20, allowed - doneToday); if (room <= 0) return;
  // the queue is rebuilt once a day (new jobs, new opt-outs, open jobs)
  if (st.queueDay !== today || !st.queue) {
    var rows = [], q = encodeURIComponent('(data->>payStatus.eq.Paid,data->>stage.in.(' + MG_DONE_STAGES.join(',') + '))');
    for (var off = 0; off < 30000; off += MG_PAGE) {
      var res = apSb('jobs?select=id,data&or=' + q + '&order=id&limit=' + MG_PAGE + '&offset=' + off);
      if (res.code >= 300 || !Array.isArray(res.data)) return;
      rows = rows.concat(res.data); if (res.data.length < MG_PAGE) break;
    }
    var done = rows.map(function (r) { var j = r.data || {}; j.id = j.id || r.id; return j; }).filter(function (j) { return j && !j.mergedInto && !j.deleted && !j.isInternal && String(j.id).indexOf('__') !== 0; });
    var openNums = {}, optedOut = {}, recent = {};
    R.jobs.forEach(function (j) { if (MG_DONE_STAGES.indexOf(j.stage) < 0 && ['lost', 'later'].indexOf(j.stage) < 0) { var n = apJobNumber(j); if (n) openNums[n] = 1; } });
    Object.keys(R.leadsByPhone || {}).forEach(function (n) { var l = R.leadsByPhone[n], a = (l && l.agent) || {};
      if (a.optedOut || apIsStopReply(l)) optedOut[n] = 1;
      if ((l.messages || []).some(function (m) { return m && m.dir === 'out' && R.now - (m.t || 0) < 14 * 864e5; })) recent[n] = 1; });
    st.queue = mgXmasQueue(done, openNums, optedOut, st.sent, recent); st.queueDay = today;
    if (!st.queueToldAt && R.logan) { R.sayNow(R.logan, '🎄 Christmas campaign: ' + st.queue.length + ' past customers queued (most recent first). Sending about ' + perDay + ' a day.', null, 'Joseph'); st.queueToldAt = R.now; }
  }
  var sentNow = [], jobs = {};
  while (room > 0 && st.queue.length) {
    var x = st.queue.shift(); if (st.sent[x.n]) continue;
    var r1 = apSb('jobs?select=id,data&id=eq.' + encodeURIComponent(x.id)); var j = r1 && r1.data && r1.data[0] && Object.assign({}, r1.data[0].data, { id: x.id });
    if (!j || j.noCustomerMsg) continue;
    R.jobsById[j.id] = R.jobsById[j.id] || j;
    if (mgCustomer(R, j, 'xmas_winback', mgXmasText(j), 'Christmas we-miss-you (' + MG_XMAS.offer + ')')) { sentNow.push(x.n); room--; }
    st.sent[x.n] = R.now;                                                                       // tried once, never again
  }
  if (!R.live) return;
  apCasRow(MG_XMAS.row, function (y) { y = y || {}; y.sent = y.sent || {}; y.days = y.days || {};
    Object.keys(st.sent).forEach(function (n) { y.sent[n] = y.sent[n] || st.sent[n]; });
    y.days[today] = (y.days[today] || 0) + sentNow.length; y.queue = st.queue; y.queueDay = st.queueDay; if (st.queueToldAt) y.queueToldAt = st.queueToldAt; return y; });
}
// Monday 09:00: scorecards — each person, and each estimator
function mgScorecard(R, cfg) {
  var d = new Date(R.now), dow = parseInt(apLondon(d, 'u'), 10) % 7, at = mgMins(R.S.scorecard || '09:00'), m = mgLondonMins(R.now);
  var wk = apLondon(d, 'yyyy-MM-dd');
  if (R.S.scorecard === 'off' || (!R.S.scorecard && R.now < Date.parse('2026-12-06T00:00:00Z')) || dow !== 1 || m < at || m >= at + 120 || R.items['score:' + wk] || !R.logan) return;   // on by default (Logan 5 Dec)
  var since = R.now - 7 * 864e5, acts = (cfg.activity || []).concat(R.acts).filter(function (a) { return a.t >= since; });
  var L = ['📊 Joseph · weekly scorecard (last 7 days)', '', 'People (asked · replied · ignored):'];
  R.staff.filter(function (p) { return !mgHas(p, 'director'); }).forEach(function (p) {
    var asked = acts.filter(function (a) { return (a.kind === 'chase' || a.kind === 'chase2' || a.kind === 'daily') && a.name === p.name; }).length;
    var replied = acts.filter(function (a) { return a.kind === 'reply' && a.name === p.name; }).length;
    var ignored = (cfg.escalations || []).concat(R.escal).filter(function (e) { return e.name === p.name && e.t >= since; }).length;
    L.push('• ' + p.name + ': ' + asked + ' · ' + replied + ' · ' + ignored + (ignored >= 3 ? ' ⚠️' : ''));
  });
  var est = {};
  R.jobs.forEach(function (j) {
    (j.stageHistory || []).forEach(function (h) {
      if (!h || h.stage !== 'labour' || !h.left || h.left < since || !h.at) return;
      var who = j.assignedEstimator || '?'; est[who] = est[who] || { n: 0, mins: 0, back: 0 };
      est[who].n++; est[who].mins += (h.left - h.at) / 60e3;
    });
  });
  acts.filter(function (a) { return a.kind === 'reject' && a.jobId; }).forEach(function (a) { var j = R.jobsById[a.jobId]; var who = (j && j.assignedEstimator) || '?'; est[who] = est[who] || { n: 0, mins: 0, back: 0 }; est[who].back++; });
  if (Object.keys(est).length) {
    L.push('', 'Estimators (priced · average time · sent back by you):');
    Object.keys(est).forEach(function (k) { var e = est[k]; L.push('• ' + k + ': ' + e.n + ' · ' + (e.n ? mgAge(e.mins / e.n * 60e3) : '—') + ' · ' + e.back); });
  }
  apSafe(function () { L = L.concat(mgBizWeek(R, since)); });
  R.items['score:' + wk] = { t: R.now };
  apSafe(function () { var lt = mgChaseLearnText(R); if (lt) L.push('', '📈 What gets answers (Joseph uses this):', lt); });   // 8 Dec item 6
  var ok = R.logan.wa ? R.say(R.logan, L.join('\n'), null) : false;
  mgAct(R, 'report', null, 'Logan', (ok ? '' : '(not sent) ') + 'Weekly scorecard', null, L.join('\n'));
}

// 5 Dec 2026 (Logan: weekly scorecard — "leads, conversion rate, average job value and who was fastest"). The business
// half of Monday's scorecard: last 7 days against the 7 before.
function mgBizWeek(R, since) {
  var D = 7 * 864e5, prev = since - D, gbp = function (n) { return '£' + Math.round(n).toLocaleString('en-GB'); };
  var leads = Object.keys(R.leadsByPhone || {}).map(function (n) { return R.leadsByPhone[n]; }).filter(function (l) { return l && !apIsStaff(apIntl(l.phone)); });
  var firstIn = function (l) { var m = (l.messages || []).filter(function (x) { return x && x.dir === 'in' && x.t; })[0]; return m ? m.t : 0; };
  var cnt = function (a, b) { return leads.filter(function (l) { var t = firstIn(l); return t >= a && t < b; }).length; };
  var nNow = cnt(since, R.now), nPrev = cnt(prev, since);
  // speed to lead: first reply from us after their first message
  var speeds = leads.filter(function (l) { return firstIn(l) >= since; }).map(function (l) {
    var t0 = firstIn(l), r = (l.messages || []).filter(function (x) { return x && x.dir === 'out' && x.t > t0; })[0]; return r ? r.t - t0 : null; }).filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; });
  var med = speeds.length ? speeds[Math.floor(speeds.length / 2)] : null;
  var stamp = function (j, f) { var v = j[f]; return typeof v === 'number' ? v : (Date.parse(String(v || '').replace(',', '')) || 0); };
  var booked = R.jobs.filter(function (j) { var t = stamp(j, 'bookedAt') || ((j.stageHistory || []).filter(function (h) { return h && h.stage === 'booked'; })[0] || {}).at || 0; return t >= since; });
  var paid = R.jobs.filter(function (j) { return (j.paid || /^paid/i.test(String(j.payStatus || ''))) && stamp(j, 'paidAt') >= since; });
  var take = paid.reduce(function (a, j) { return a + (parseFloat(j.quote) || parseFloat(j.finalEst) || 0); }, 0);
  var arrow = function (a, b) { return b ? (a > b ? ' ▲' : a < b ? ' ▼' : ' =') + ' (was ' + b + ')' : ''; };
  var L = ['', 'Business (last 7 days):',
    '• New leads: ' + nNow + arrow(nNow, nPrev),
    '• Booked in: ' + booked.length + (nNow ? ' — ' + Math.round(booked.length / nNow * 100) + '% of new leads' : ''),
    '• Paid: ' + paid.length + ' jobs, ' + gbp(take) + (paid.length ? ' — average ' + gbp(take / paid.length) : ''),
    '• Speed to lead (median first reply): ' + (med == null ? '—' : mgAge(med))];
  // 7 Dec 2026 (Logan: "one weekly boss report"): money, profit, conversion, productivity, and 3 things to fix
  apSafe(function () {
    var past = aiPastJobs(R), inv = past.filter(function (j) { var t = mgParseTs(j.invoicedAt); return t >= since; });
    var gross = inv.reduce(function (a, j) { return a + aiTotal(j); }, 0), net = inv.reduce(function (a, j) { return a + aiTotal(j) - aiVatOf(j, aiTotal(j)); }, 0);
    var poNet = function (j) { return (R.pos || []).filter(function (po) { return po && po.jobId === j.id && po.status !== 'Cancelled'; }).reduce(function (a, po) {
      return a + ((po.invoices || []).reduce(function (b, i) { return b + (parseFloat(i.gross) || 0); }, 0) / 1.2 || (po.items || []).reduce(function (b, i) { return b + (parseFloat(i.price) || 0) * (parseInt(i.qty, 10) || 1); }, 0)); }, 0); };
    var parts = inv.reduce(function (a, j) { return a + poNet(j); }, 0);
    L.push('• Invoiced: ' + inv.length + ' jobs, ' + gbp(gross) + ' inc VAT (' + gbp(net) + ' net)' + (net ? ' — parts ' + gbp(parts) + ', so ~' + gbp(net - parts) + ' (' + Math.round((net - parts) / net * 100) + '%) left for labour, wages and overheads' : ''));
    var seenQ = {}, sent = past.concat(R.jobs).filter(function (j) { if (seenQ[j.id]) return false; seenQ[j.id] = 1; return mgParseTs(j.estimateSentAt) >= since - 7 * 864e5 && mgParseTs(j.estimateSentAt) < since + 7 * 864e5; });
    var won = sent.filter(function (j) { return ['ready', 'booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'inprog', 'authwait', 'done', 'accounts', 'receivable', 'review', 'followup', 'aftercare'].indexOf(j.stage) >= 0; });
    var lost = sent.filter(function (j) { return j.stage === 'lost'; });
    if (sent.length) L.push('• Quotes sent (last 2 weeks): ' + sent.length + ' — won ' + won.length + ' (' + Math.round(won.length / sent.length * 100) + '%), lost ' + lost.length + ', still deciding ' + (sent.length - won.length - lost.length));
    var owed = past.filter(function (j) { return (j.stage === 'receivable' || j.stage === 'accounts' || j.invoicedAt) && !j.paid && !/^paid/i.test(String(j.payStatus || '')) && j.stage !== 'lost' && aiBalance(j) > 0.5; });
    L.push('• Owed to us: ' + gbp(owed.reduce(function (a, j) { return a + aiBalance(j); }, 0)) + ' on ' + owed.length + ' jobs' + (owed.filter(function (j) { return R.now - mgParseTs(j.invoicedAt) > 30 * 864e5; }).length ? ' (' + owed.filter(function (j) { return R.now - mgParseTs(j.invoicedAt) > 30 * 864e5; }).length + ' over 30 days)' : ''));
    var mech = {};
    var seenM = {}; past.concat(R.jobs).forEach(function (j) { if (seenM[j.id]) return; seenM[j.id] = 1; var d = (j.stageHistory || []).filter(function (h) { return h && h.stage === 'done' && h.at >= since; })[0]; if (d && j.mechanic) { var m = mech[j.mechanic] = mech[j.mechanic] || { n: 0, h: 0 }; m.n++; m.h += mgJobHours(j); } });
    if (Object.keys(mech).length) L.push('• Mechanics (cars finished · hours billed): ' + Object.keys(mech).map(function (k) { return k + ' ' + mech[k].n + ' · ' + Math.round(mech[k].h * 10) / 10 + 'h'; }).join(', '));
    var probs = Object.keys(R.items).filter(function (k) { return /^prob:/.test(k) && k.slice(5) >= apLondon(new Date(since), 'yyyy-MM-dd'); }).reduce(function (a, k) { return a.concat(Object.keys(R.items[k] || {})); }, []);
    var ask = L.join('\n') + (probs.length ? '\nProblems Joseph flagged this week: ' + probs.slice(0, 30).join(', ') : '');
    var out = mgLLM('You are the operations director of KITH Cars (independent garage + bodyshop, Hackbridge, London). From this week\'s numbers, give the owner the 3 most important things to fix or push this week — specific, practical, one line each, numbered 1–3, no preamble. Base them only on the figures given.', ask);
    if (out && /1[.)]/.test(out)) L.push('', '🎯 3 things this week:', apOneLine(out, 900).replace(/\s*(\d)[.)]\s*/g, '\n$1. ').trim());
  });
  return L;
}

/* ---------------------------------------------------------------- helpers */
function mgAct(R, kind, j, name, text, leadId, body, agent) {
  var a = { t: R.now, at: apTs(new Date(R.now)), kind: kind, name: name || '', text: text, test: !R.live, agent: agent || 'Joseph' };
  if (j) { a.jobId = j.id; a.reg = mgReg(j); a.stage = j.stage; }
  if (leadId) a.leadId = leadId;
  if (body) a.body = body;
  R.acts.push(a);
  if (j) (R.jobLog[j.id] = R.jobLog[j.id] || []).push((agent === 'Aisha' ? '💷 Aisha: ' : '🧭 Joseph: ') + text);
}
function mgT(R) { return R.live ? '' : '(test — not sent) '; }
function mgCopy(v, d) { return JSON.parse(JSON.stringify(v == null ? d : v)); }
// Staff and Logan replying to Sarah's number, split between the two agents:
// "Joseph …" / "Aisha …" pick one; no name → whoever messaged them last.
function mgInbound(leads, lastAsk, refs) {
  var by = { Joseph: {}, Aisha: {} };
  leads.forEach(function (l) {
    var n = l && apIntl(l.phone); if (!n) return;
    var la = lastAsk[n] || {};
    (l.messages || []).forEach(function (m) {
      if (!m || m.dir !== 'in' || !m.t || !m.text) return;
      var t = String(m.text).trim(), agent = la.agent === 'Aisha' ? 'Aisha' : 'Joseph';
      // 1 Dec 2026: "Hi Aisha, …" / "Morning Joseph" count as talking to them, same as "Aisha, …"
      var hi = /^(hi|hey|hello|hiya|ok|okay|morning|good morning|afternoon|good afternoon|evening)?[\s,!.-]*(aisha|joseph)\b[\s,:.!-]*/i, mm = t.match(hi);
      var named = !!(mm && mm[2]);
      if (named) { agent = /^aisha$/i.test(mm[2]) ? 'Aisha' : 'Joseph'; t = t.slice(mm[0].length) || t; }
      // 2 Dec 2026: a swipe-reply to one of our messages about a job → "[job <id>]" so Joseph knows which job
      var ref = m.replyTo && refs && refs[m.replyTo];
      if (ref && ref.job && t.indexOf('[job ') < 0) t = t + ' [job ' + ref.job + ']';
      // 3 Dec 2026 (live): "Standard markup", swiped onto Joseph's own question, was filed as the answer to a chase on
      // another car. A swipe-reply to a message that isn't about a job is an answer to THAT message, never a chase answer.
      (by[agent][n] = by[agent][n] || []).push({ t: m.t, text: t, named: named, quoted: !!ref, swipedOff: !!m.replyTo && !(ref && ref.job) });
    });
  });
  ['Joseph', 'Aisha'].forEach(function (a) { Object.keys(by[a]).forEach(function (k) { by[a][k].sort(function (x, y) { return x.t - y.t; }); }); });
  return by;
}
// The first unused reply after t — a named question ("Joseph, status?") isn't an answer
// One reply answers one question: a reply naming this job's reg wins, else the first one.
function mgIsRequest(t) {
  // 3 Dec 2026 (live): "Joseph I need invoices amended" was filed as Logan's answer to a chase on another car.
  // Talking TO Joseph / Aisha, "I need…", "get the…", "amend the invoices" is a new request, never a chase answer.
  t = String(t || '').trim().replace(/^(hi|hey|ok|okay)?\s*(joseph|aisha|sarah)\b[\s,:.!-]*/i, '');
  if (/^(i|we)\s+(need|want|would like|have)\b|^(need|get|amend|change|update|fix|correct|redo|resend|send|make|do)\b/i.test(t)) return true;
  if (/\b(invoices?|estimates?|quotes?)\b[\s\S]*\b(amend\w*|chang\w*|fix\w*|correct\w*|updat\w*|redo)\b|\b(amend\w*|chang\w*|fix\w*|correct\w*|updat\w*)\b[\s\S]*\b(invoices?|estimates?|quotes?)\b/i.test(t)) return true;
  return /\?\s*$/.test(t) || /^(please|pls|plz|can you|could you|would you|tell me|tell us|explain|show me|send me|list|what|whats|what's|why|which|how|who|where|when)\b/i.test(t) ||
    /\b(please|pls|plz)\s+(tell|explain|send|list|show|give|let me know)\b/i.test(t);
}
function mgReplyAfter(R, agent, wa, t, reg) {
  // 1 Dec 2026 (Logan): "please tell me what each job involved" is a question for them, not the answer — leave it for mgQuestions
  var c = (R.inbox[agent][wa] || []).filter(function (x) { return x.t > t && !x.used && !x.swipedOff && !(x.named && /\?\s*$|^(status|report|summary|update)$/i.test(x.text)) && !mgIsRequest(x.text) &&
    !(R.which && R.which[wa] && x.t > R.which[wa].t && /^\s*(?:no\.?|number|job)?\s*\d{1,2}\s*[.)]?\s*$|\bKC\s*[-–#]?\s*\d{2,6}\b/i.test(x.text)) &&   // an answer to "which job?"
    !mgInvMsg(R, (R.staff || []).filter(function (s) { return s.wa === wa; })[0], x.text); });   // "AB12CDE total 450" is an instruction, not a chase reply
  var flat = function (x) { return x.text.replace(/\s+/g, '').toUpperCase(); };
  // a reply that names ANOTHER job's reg is never taken as the answer for this one
  if (!R.regs) { R.regs = {}; (R.jobs || []).forEach(function (j) { var g = mgReg(j); if (g && g !== 'JOB' && g.length >= 3) R.regs[g] = 1; }); }
  // 2 Dec 2026 (live): "Joseph move KC-1985 to accounts" was filed as Logan's answer to a chase on ANOTHER car.
  // A KC number, job id, invoice number or swipe-reply that points at a different job means it isn't this job's answer.
  var other = function (x) {
    var f = flat(x); if (Object.keys(R.regs).some(function (g) { return g !== reg && f.indexOf(g) >= 0; })) return true;
    var hits = mgKcJobs(R, x.text); return hits.length > 0 && !hits.some(function (h) { return mgReg(h) === reg; });
  };
  c = c.filter(function (x) { var hits = mgKcJobs(R, x.text); return !hits.length || hits.some(function (h) { return mgReg(h) === reg; }); });
  // 3 Dec 2026 (live, Logan: "why is PJ05LVD even showing up — I didn't ask about it"): a reply that doesn't name the car
  // only counts as the answer to this chase if it came within 2 hours AND Joseph hadn't sent them anything else since —
  // otherwise it answers his LATEST message, not an old chase.
  var la0 = (R.lastAsk0 || {})[wa] || {};
  var fresh = function (x) { return x.quoted || (x.t - t <= 2 * 3600e3 && !(la0.t && (la0.agent || "Joseph") === agent && la0.t > t + 60e3 && la0.t < x.t)); };
  var m = (reg && c.filter(function (x) { return flat(x).indexOf(reg) >= 0; })[0]) || c.filter(function (x) { return !other(x) && fresh(x); })[0] || null;
  if (m) { m.used = true; if (R.usedMsgs) R.usedMsgs[wa + ':' + m.t] = R.now; }
  return m;
}
function mgStageSince(j) {
  if (typeof j.stageAt === 'number' && j.stageAt > 0) return j.stageAt;
  var h = (j.stageHistory || []).filter(function (x) { return x && x.stage === j.stage; }).slice(-1)[0];
  if (h && h.at) return h.at;
  return mgParseTs(j.stageAt);
}
// "30 Nov 2026, 11:25" (the CRM's ts()) or ISO → ms
function mgParseTs(s) {
  if (typeof s === 'number') return s;
  var str = String(s || '').trim(); if (!str) return 0;
  var m = str.match(/^(\d{1,2}) ([A-Za-z]{3}) (\d{4}),? (\d{1,2}):(\d{2})/);
  if (m) { var mon = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[2].charAt(0).toUpperCase() + m[2].slice(1, 3).toLowerCase()) / 3;
    if (mon >= 0) return apLondonMs(m[3] + '-' + ('0' + (mon + 1)).slice(-2) + '-' + ('0' + m[1]).slice(-2), ('0' + m[4]).slice(-2) + ':' + m[5]); }
  var p = Date.parse(str); return isNaN(p) ? 0 : p;
}
function mgBookedDue(j, now) {
  if (!j.bookedFor) return 0;
  if (j.bookedFor > apLondon(new Date(now || Date.now()), 'yyyy-MM-dd')) return 0;
  return apLondonMs(j.bookedFor, apOnWayTime(j, j.bookedFor));
}
function mgReg(j) { return String(j.reg || j.id || '').replace(/\s+/g, '').toUpperCase() || 'job'; }
function mgVeh(j) { var v = [j.make, j.model].filter(Boolean).join(' '); return (v ? v + ' ' : '') + (j.reg ? '(' + j.reg + ')' : ''); }
// What the job is, in a few words: the work description, else the labour lines and parts
function mgWhat(j) {
  if (j.work) return apOneLine(j.work, 140);
  var ops = (j.srtLines || []).filter(function (l) { return l && l.op; }).map(function (l) { return l.op; });
  var parts = (j.parts || []).filter(function (p) { return p && p.name; }).map(function (p) { return p.name; });
  return apOneLine(ops.concat(parts).slice(0, 6).join(', '), 140);
}
// Has this person sent anything to Joseph or Aisha since t?
function mgRepliedSince(R, wa, t) {
  return ['Joseph', 'Aisha'].some(function (a) { return (R.inbox[a][wa] || []).some(function (m) { return m.t > t; }); });
}
// 2 Dec 2026 (Logan): the CRM shows KC-1674 on every card — Joseph knows those numbers too, and a
// KC number (or the job id, J400001) in a message picks that exact job, even when the reg has several.
// 9 Dec 2026 (Logan, from Sudha's WhatsApp: "KC-1993 - please change the invoice date to 24th November 2026" got
// "didn't get…"). Changing the invoice DATE now works: "KC-1993 change the invoice date to 24/11/2026" (any order: date
// first, "24th Nov", "24 November 2026", "2026-11-24", "yesterday"). Sets the date printed on the invoice (invDocAt) and
// the date the accounts count it on (invoicedAt), logs it, and tells them to Make PDF again if one was already made.
var MG_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function mgParseDate(t, now) {
  t = String(t || '').toLowerCase(); var y0 = +apLondon(new Date(now), 'yyyy');
  var m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/); if (m) return [+m[1], +m[2], +m[3]];
  m = t.match(/\b(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\b/); if (m) { var yy = m[3] ? +m[3] : y0; if (yy < 100) yy += 2000; return [yy, +m[2], +m[1]]; }
  m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s+(\d{4}))?/);
  if (m) return [m[3] ? +m[3] : y0, MG_MONTHS.indexOf(m[2]) + 1, +m[1]];
  m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  if (m) return [m[3] ? +m[3] : y0, MG_MONTHS.indexOf(m[1]) + 1, +m[2]];
  if (/\byesterday\b/.test(t)) { var d = apLondon(new Date(now - 864e5), 'yyyy-MM-dd').split('-'); return [+d[0], +d[1], +d[2]]; }
  if (/\btoday\b/.test(t)) { var e = apLondon(new Date(now), 'yyyy-MM-dd').split('-'); return [+e[0], +e[1], +e[2]]; }
  return null;
}
function mgInvDateCommand(R, p, text) {
  var t = String(text || '');
  if (!/\b(invoice|inv)\b[\s\S]{0,40}\bdate\b|\bdate\b[\s\S]{0,30}\b(invoice|inv)\b|\bre-?date\b|\bback-?date\b/i.test(t)) return false;
  if (!p || !(mgHas(p, 'director') || mgHas(p, 'accounts') || mgHas(p, 'workshop') || mgHas(p, 'adviser'))) return false;
  var js = mgKcJobs(R, t);
  if (!js.length) { var regs = (t.toUpperCase().match(/\b[A-Z]{2}\d{2}\s?[A-Z]{3}\b/g) || []).map(function (r) { return r.replace(/\s/g, ''); });
    js = R.jobs.filter(function (j) { return regs.indexOf(mgReg(j)) >= 0; }); }
  var dt = mgParseDate(t.replace(/\bKC\s*[-–#]?\s*\d{3,6}\b/gi, ' '), R.now);
  if (!js.length) { R.sayNow(p, '🧾 Which job? Send the KC number with the new date, e.g. "KC-1993 invoice date 24/11/2026".', null, 'Joseph'); return true; }
  if (js.length > 1) { R.sayNow(p, '🧾 That matches ' + js.length + ' jobs — send one KC number at a time.', null, 'Joseph'); return true; }
  var j = R.jobsById[js[0].id] || js[0];
  if (!dt || dt[1] < 1 || dt[1] > 12 || dt[2] < 1 || dt[2] > 31) { R.sayNow(p, '🧾 ' + mgVehLine(j) + ' — what date? e.g. "' + (mgKc(R, j) || mgReg(j)) + ' invoice date 24/11/2026".', j, 'Joseph'); return true; }
  var iso = dt[0] + '-' + ('0' + dt[1]).slice(-2) + '-' + ('0' + dt[2]).slice(-2), ms = Date.parse(iso + 'T12:00:00Z');
  if (isNaN(ms) || ms > R.now + 31 * 864e5 || ms < R.now - 400 * 864e5) { R.sayNow(p, '🧾 ' + iso + ' looks wrong for an invoice date — send it again as DD/MM/YYYY.', j, 'Joseph'); return true; }
  var nice = apLondon(new Date(ms), 'd MMM yyyy'), had = !!(j.invoicePdf || j.invoicePdfUrl || j.invoiceSentAt || j.invoiceNo), was = j.invDocAt ? apLondon(new Date(j.invDocAt), 'd MMM yyyy') : '';
  if (R.live) apCasJob(j.id, function (x) { x.invDocAt = ms; x.invoicedAt = apTs(new Date(ms)); x.invDateBy = p.name;
    x.log = (x.log || []).concat([{ t: apTs(), s: '🧾 Invoice date set to ' + nice + (was ? ' (was ' + was + ')' : '') + ' — ' + p.name + ' on WhatsApp (Joseph)' }]); return x; });
  j.invDocAt = ms;
  R.sayNow(p, '✅ ' + mgVehLine(j) + ' — invoice date is now ' + nice + (was && was !== nice ? ' (was ' + was + ')' : '') + '.' +
    (had ? '\nThe PDF needs making again to show it: ' + MG_CRM_URL + encodeURIComponent(j.id) + ' → Make PDF.' : ''), j, 'Joseph');
  mgAct(R, 'invoice', j, p.name, mgT(R) + 'Invoice date set to ' + nice + ' for ' + p.name, null, null, 'Joseph');
  return true;
}
function mgKc(R, j) { var n = R && R.jobNos && j && R.jobNos[j.id]; return n ? 'KC-' + n : ''; }
// The invoice number a job has (or will have when the CRM makes the PDF): its own, or KI + the job id's digits
function mgInvNoOf(j) { return (j && (j.invoiceNo || ('KI' + String(j.id || '').replace(/^J/, '')))) || ''; }
// "K1254134" and "KI254134" are the same number (1 / I / l typed for each other)
function mgInvNoKey(v) { return String(v || '').toUpperCase().replace(/\s+/g, '').replace(/^K[1IL]/, 'KI').replace(/^INV-?/, 'INV'); }
function mgKcJobs(R, text) {
  var t = String(text || ''), out = [], seen = {};
  var add = function (j) { if (j && !seen[j.id]) { seen[j.id] = 1; out.push(j); } };
  (t.match(/\bKC\s*[-–#]?\s*(\d{3,6})\b/gi) || []).forEach(function (k) {
    var n = k.replace(/\D/g, ''); (R.jobs || []).forEach(function (j) { if (String((R.jobNos || {})[j.id] || '') === n) add(j); }); });
  (t.match(/\bJ\d{5,7}\b/g) || []).forEach(function (id) { add((R.jobs || []).filter(function (j) { return j.id === id; })[0]); });
  // 2 Dec 2026 (Sudha): an invoice number finds its job too — KI254134, K1254134, INV-1001
  (t.match(/\b(?:K[I1l]\d{5,7}|INV-?\d{3,6})\b/gi) || []).forEach(function (no) {
    var key = mgInvNoKey(no); (R.jobs || []).forEach(function (j) { if (mgInvNoKey(mgInvNoOf(j)) === key) add(j); }); });
  (t.match(/\[job ([^\]\s]+)\]/g) || []).forEach(function (k) { var id = k.slice(5, -1); add((R.jobs || []).filter(function (j) { return j.id === id; })[0]); });
  return out;
}
// a note / move / message from the AI: its "job" (KC-… or id) first, then the reg
function mgPickJob(R, o) {
  var k = o && o.job ? mgKcJobs(R, String(o.job))[0] : null; if (k) return k;
  var reg = String(o && o.reg || '').replace(/\s+/g, '').toUpperCase();
  var all = reg ? R.jobs.filter(function (x) { return mgReg(x) === reg; }) : [];
  return all.length === 1 ? all[0] : all.length ? (mgKcJobs(R, String(o && o.text || '')).filter(function (x) { return mgReg(x) === reg; })[0] || null) : null;
}
// 3 Dec 2026 (Logan): "tell me with the job number, not the reg" — and make/model can hold junk ("Minibus World")
function mgVehLine(j) { var kc = mgKc(MG_R, j); return kc ? kc + ' · ' + mgReg(j) : mgReg(j); }
var MG_R = null;
function mgAge(ms) { var m = Math.round(ms / 60e3); return m < 90 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' days'; }
function mgTrimKeys(o, n) { var k = Object.keys(o).sort(); while (k.length > n) delete o[k.shift()]; }

/* ----------------------------- Sarah asks Logan on WhatsApp (1 Dec 2026, Logan) */
// "Get the messages to me on WhatsApp, I just respond, then Sarah words what I said."
// A customer chat that needs a person → Logan gets ONE at a time: who, what they said, why
// Sarah handed it over, and a number. He replies "12 yes drop it after 4" → Sarah turns it into
// a proper reply, sends it to the customer, puts it in the chat, and marks it spoken to.
// "12 skip" = already dealt with. No reply in AL_WAIT_MIN → the next one comes anyway.
var AL_WAIT_MIN = 15, AL_FROM = 7, AL_TO = 23, AL_MAX_AGE_H = 72;
function alStep(R, leads, cfg, live) {
  var L = R.logan; if (!L || !L.wa) return;
  var st = R.askLogan = mgCopy(cfg.askLogan, { open: {}, next: 1, handled: 0, lastSent: 0 });
  st.open = st.open || {};
  // 1. Logan's answers: "12 …" / "#12 …" / "12 skip"
  var mine = (R.inbox.Joseph[L.wa] || []).concat(R.inbox.Aisha[L.wa] || []).sort(function (a, b) { return a.t - b.t; });
  mine.forEach(function (m) {
    if (m.used || m.t <= (st.handled || 0)) return;
    var mm = String(m.text).trim().match(/^#?(\d{1,3})\b[\s:.,-]*([\s\S]*)$/);
    if (!mm || !st.open[mm[1]]) return;
    m.used = true; st.handled = Math.max(st.handled || 0, m.t);
    var ask = st.open[mm[1]], words = mm[2].trim();
    delete st.open[mm[1]];
    var l = leads.filter(function (x) { return x && x.id === ask.leadId; })[0];
    if (!l) { R.sayNow(L, '#' + mm[1] + ': I can\'t find that chat any more.', null, 'Sarah'); return; }
    if (!words || /^(skip|done|dealt with|ignore|no)\b/i.test(words)) {
      if (live) alMark(l.id, null, 'Logan: dealt with (skip)');
      R.sayNow(L, '#' + mm[1] + ' ' + (l.name || '') + ': marked as dealt with.', null, 'Sarah');
      return;
    }
    var text = alWord(R, l, words);
    var num = apIntl(l.phone);
    if (!num) { R.sayNow(L, '#' + mm[1] + ': no mobile number on that chat — reply from KITH Chats.', null, 'Sarah'); return; }
    var msg = apMsg({ kind: 'message', leadId: l.id, phone: num, route: ['whatsapp', 'sms'], idSuffix: '-lg' + mm[1], text: text });
    msg.by = 'Logan (via Sarah)';
    if (live) { R.msgs.push(msg); alMark(l.id, msg, 'Logan replied on WhatsApp: ' + apOneLine(words, 120)); }
    R.sayNow(L, '✓ Sent to ' + (l.name || num) + ':\n"' + text + '"', null, 'Sarah');
    mgAct(R, 'answer', null, 'Logan', mgT(R) + 'Logan answered ' + (l.name || num) + ' through Sarah: "' + apOneLine(words, 60) + '"', null, text, 'Joseph');
  });
  // 2. The next chat for Logan — one at a time, in his hours
  var h = +apLondon(new Date(R.now), 'H');
  if (h < AL_FROM || h >= AL_TO) return;
  var waiting = Object.keys(st.open).filter(function (k) { return R.now - st.open[k].sentAt < AL_WAIT_MIN * 60e3; });
  if (waiting.length) return;
  Object.keys(st.open).forEach(function (k) { if (R.now - st.open[k].sentAt > 24 * 3600e3) delete st.open[k]; });
  var asked = {}; Object.keys(st.open).forEach(function (k) { asked[st.open[k].leadId + ':' + st.open[k].lastIn] = 1; });
  var staffNums = R.staff.map(function (p) { return p.wa; }).filter(Boolean);
  var next = leads.filter(function (l) { return alNeeds(l, R.now, staffNums) && !asked[l.id + ':' + alLastIn(l).t] && !(l.agent && l.agent.askedLoganFor === alLastIn(l).t); })
    .sort(function (a, b) { return (alHot(b) - alHot(a)) || (alLastIn(b).t - alLastIn(a).t); })[0];
  if (!next) return;
  var code = String(st.next || 1); st.next = (+code % 99) + 1;
  var a = next.agent || {}, ins = (next.messages || []).filter(function (m) { return m && m.dir === 'in'; }).slice(-3);
  var why = a.handover && a.handover.reason ? apOneLine(a.handover.reason, 160) : 'waiting for a person';
  var complaint = /complain|unhappy|not happy|angry|disgust|terrible|rubbish|refund|ripped off|worse than|1 star|one star|review/i.test(ins.map(function (m) { return m.text; }).join(' ') + ' ' + why);
  var text = (complaint ? '🚨 COMPLAINT · ' : '') + '📨 #' + code + ' ' + (next.name || next.phone) + (next.reg ? ' · ' + next.reg : '') + ' · waiting ' + mgAge(R.now - alLastIn(next).t) + '\n' +
    'They said: ' + ins.map(function (m) { return '"' + apOneLine(m.text, 200) + '"'; }).join(' ') + '\n' +
    'Why it\'s with you: ' + why + '\n\n' +
    'Reply "' + code + ' …what to tell them…" and I\'ll word it and send it. Or "' + code + ' skip" if it\'s dealt with.';
  if (!R.sayNow(L, text, null, 'Sarah')) return;
  st.open[code] = { leadId: next.id, name: next.name || '', sentAt: R.now, lastIn: alLastIn(next).t };
  st.lastSent = R.now;
  if (live) apSafe(function () { alMark(next.id, null, null, alLastIn(next).t); });
}
function alHot(l) { return /complain|unhappy|not happy|angry|disgust|terrible|rubbish|refund|ripped off|1 star|one star|review/i.test(String(alLastIn(l).text || '')) ? 1 : 0; }
function alLastIn(l) { var m = (l.messages || []).filter(function (x) { return x && x.dir === 'in'; }).slice(-1)[0]; return m || { t: 0 }; }
// Needs a person: the customer wrote last, Sarah handed it over (or it's a website/email chat she can't answer),
// nobody has spoken to them since, not junk / trade / STOP / staff, and not older than 3 days
function alNeeds(l, now, staffNums) {
  if (!l || l.deleted || l.state === 'junk' || l.quiet) return false;
  var a = l.agent || {}, ms = l.messages || [], last = ms[ms.length - 1];
  if (!last || last.dir !== 'in' || !last.t || now - last.t > AL_MAX_AGE_H * 3600e3) return false;
  if (a.optedOut || a.trade || (a.contactedAt && a.contactedAt >= last.t) || (a.outcomeAt && a.outcomeAt >= last.t)) return false;
  if (staffNums.indexOf(apIntl(l.phone)) >= 0) return false;
  if (/^(ok|okay|thanks?|thank you|cheers|ta|great|perfect|👍|👌)[\s!.]*$/i.test(String(last.text || '').trim())) return false;
  return !!a.handedOverAt || (l.channel && l.channel !== 'whatsapp') || (a.paused && now - last.t > 10 * 60e3);
}
// Logan's words → a short customer reply in Sarah's voice (ex VAT, no promises he didn't make)
function alWord(R, l, words) {
  var fallback = String(words).trim().replace(/^./, function (c) { return c.toUpperCase(); }) + '\n— KITH Cars';
  try {
    var ins = (l.messages || []).slice(-8).map(function (m) { return (m.dir === 'in' ? 'CUSTOMER: ' : 'KITH: ') + apOneLine(m.text, 300); }).join('\n');
    var out = mgLLM('You are Sarah at KITH Cars, a garage in Hackbridge. The owner, Logan, has told you what to say to a customer. ' +
      'Write the WhatsApp reply to the customer: friendly, short (1-3 sentences), UK English, first name if known. Say ONLY what Logan said — add no prices, dates, ' +
      'promises or facts he did not give. Prices are always "+ VAT" unless Logan said otherwise. No greeting fluff, no emojis. End with "— Sarah, KITH Cars". ' +
      'Reply with the message text only.',
      'Customer: ' + (l.name || 'unknown') + (l.reg ? ' (' + l.reg + ')' : '') + '\nRecent chat:\n' + ins + '\n\nLogan says to tell them: ' + words);
    out = String(out || '').trim().replace(/^"|"$/g, '');
    return out && out.length < 900 ? out : fallback;
  } catch (e) { return fallback; }
}
// On the chat: the reply in the thread, spoken to (off Needs you / into Closing), and what was asked
function alMark(leadId, msg, note, askedFor) {
  apCasRow('__leads__', function (data) {
    data = data || {}; var leads = data.leads || [], hit = false;
    leads.forEach(function (l) {
      if (!l || l.id !== leadId) return; hit = true;
      var a = l.agent = l.agent || {};
      if (askedFor) { a.askedLoganFor = askedFor; return; }
      if (msg) l.messages = (l.messages || []).concat([Object.assign(apThreadMsg(msg), { by: 'Logan (via Sarah)' })]).slice(-250);
      a.contactedAt = Date.now(); a.contactedBy = 'Logan'; a.contactedHow = '📱 Logan on WhatsApp (via Sarah)';
      a.calls = (a.calls || []).concat([{ at: Date.now(), by: 'Logan', outcome: msg ? 'messaged' : 'dealt-with', note: note || '' }]);
    });
    return hit ? data : null;
  });
}

/* --------------------------- invoice changes made in the CRM → tell the person (1 Dec 2026) */
// The open CRM makes the WhatsApp invoice change (index.html josephInvoiceWorker) and leaves
// n.result on the note. Joseph tells whoever asked: what changed, the new total, and the link.
var MG_CRM_URL = 'https://llogkith-spec.github.io/kith-crm/?job=';
function mgInvoiceNews(R, jobs, live) {
  (jobs || []).forEach(function (j) {
    (j.accountsNotes || []).forEach(function (n, i) {
      if (!n || !n.autoAt || n.toldAt || !n.result) return;
      var p = R.staff.filter(function (x) { return String(x.name).toLowerCase() === String(n.by || '').toLowerCase() || (/^logkith$/i.test(n.by) && x === R.logan); })[0];
      if (!p || !p.wa) return;
      var r = n.result, d = r.done || [];
      var est = n.kind === 'estimate';
      var text = d.length && est
        ? '🧭 ' + mgVehLine(j) + ' — estimate changed:\n' + d.map(function (x) { return '• ' + x; }).join('\n') +
          (r.after ? '\nTotal £' + (+r.before).toFixed(2) + ' → £' + (+r.after).toFixed(2) + ' inc VAT (£' + (r.after / 1.2).toFixed(2) + ' ex VAT)' : '') +
          '\n\nThe estimate is now:\n' + mgLinesText(j) +
          (j.stage === 'signoff' ? '\n\nReply YES to approve £' + (+r.after).toFixed(2) + '.' :
           (j.estimateSentMs || j.estApproved || j.estimateSentAt) ? '\n\n⚠️ The customer was already sent £' + (+r.before).toFixed(2) + ' — let them know the new price.' :
           '\n\nThe estimate PDF needs making again before it goes to the customer: ' + MG_CRM_URL + encodeURIComponent(j.id))
        : d.length
        ? '🧾 ' + mgVehLine(j) + ' — invoice changed:\n' + d.map(function (x) { return '• ' + x; }).join('\n') +
          (r.after ? '\nTotal £' + (+r.before).toFixed(2) + ' → £' + (+r.after).toFixed(2) + ' inc VAT (£' + (r.after / 1.2).toFixed(2) + ' ex VAT)' : '') +
          // 3 Dec 2026 (Logan): "I don't want it to go through estimators" — Joseph asks the person who sent it
          ((r.miss || []).length ? '\n❓ Didn\'t get: ' + r.miss.map(function (x) { return '"' + apOneLine(x, 40) + '"'; }).join(', ') : '') +
          '\n\nThe invoice is now:\n' + mgLinesText(j) +
          '\n\nOpen it, press Make PDF, then send it: ' + MG_CRM_URL + encodeURIComponent(j.id)
        // 3 Dec 2026 (Logan: "why does it say that?"): say WHY, and list what IS on the job so he can name it
        // 4 Dec 2026 (Logan: "too long … make it quick and sharp"): one short line of what he said, what's on the job, done
        : '🧾 ' + mgVehLine(j) + ' — didn\'t get "' + apOneLine(String(n.said || n.text).replace(/\s*\[job [^\]]*\]/gi, '').replace(/\bKC\s*[-–#]?\s*\d{3,6}\b/i, '').trim(), 50) + '"' +
          (n.serverSkip ? ' (' + apOneLine(n.serverSkip, 60) + ')' : '') +
          '\nOn it: ' + ((j.parts || []).map(function (q) { return q && (q.name || q.desc); }).filter(Boolean).concat(mgSrt(j).map(function (l) { return l.op; }).filter(Boolean)).map(function (x) { return apOneLine(x, 28); }).join(', ') || 'nothing yet') +
          '\nTry e.g. "' + (mgKc(R, j) || mgReg(j)) + ' ' + String(((j.parts || [])[0] || {}).name || 'wiper blades').toLowerCase().replace(/\s*[—-]\s*[\d.]+\s*l\b.*$/, '') + ' 9L" or "… to £15"';
      if (!R.sayNow(p, text, j, 'Joseph')) return;
      if (live) apSafe(function () { apCasJob(j.id, function (x) { var m = (x.accountsNotes || [])[i]; if (m && m.autoAt === n.autoAt) m.toldAt = apTs(); return x; }); });
      n.toldAt = apTs();
    });
  });
}

/* --------------- WhatsApp invoice changes with NO CRM page open (2 Dec 2026, Logan — build queue #1) */
// The same rules as the CRM's "Ask Joseph to change the invoice" box (index.html _ijParse / _qeParse),
// for everything that doesn't need the parts price list: mileage, PO / order number, payment terms,
// invoice number, a note on the invoice, the labour rate, a labour line's price, and "total £X".
// Parts added or removed (they need the markup rules) are left for an open CRM, as before —
// Joseph says so. A job with a discount, or a VAT-free labour line being changed, is left too.
var MG_IJ_TRUSTED = ['logan', 'logkith', 'sudha'];
var MG_UNDO_KEYS = ['srtLines', 'parts', 'labourCost', 'quote', 'finalEst', 'srt', 'srtCharged', 'mileageOut', 'custPO', 'payTerms', 'invoiceNo', 'invNote', 'invoicePdfStale', 'estChangedAt'];
// "undo" / "KC-1985 undo" / swipe-reply "undo" from Logan or Sudha → Joseph's last WhatsApp change on that job is put back.
// A plain "undo" takes the newest of: their last invoice/estimate change (24 h), or Logan's last check-in tidy answer (left to ciStep).
function mgUndoStep(R, jobs, live) {
  (R.staff || []).concat(R.logan ? [R.logan] : []).forEach(function (p) {
    if (!p || !p.wa || (MG_IJ_TRUSTED.indexOf(String(p.name || '').toLowerCase()) < 0 && p !== R.logan)) return;
    var msgs = (R.inbox.Joseph[p.wa] || []).concat(R.inbox.Aisha[p.wa] || []).filter(function (m) {
      // 2 Dec 2026 (live): "Joseph i want you to undo this job number: KC-1985" wasn't seen as an undo — any short message
      // from Logan or Sudha with the word "undo" is one now
      return !m.used && m.t > R.now - 24 * 3600e3 && /\bundo\b/i.test(m.text) && String(m.text).split(/\s+/).length <= 20 &&
        !(R.usedMsgs && R.usedMsgs[p.wa + ':' + m.t]); });
    msgs.forEach(function (m) {
      var mine = function (j) { return j.ijUndo && j.ijUndo.at > R.now - 24 * 3600e3 && (String(j.ijUndo.by).toLowerCase() === String(p.name).toLowerCase() || (p === R.logan && /^(logan|logkith)$/i.test(j.ijUndo.by))); };
      var named = mgKcJobs(R, m.text);
      // 3 Dec 2026 (live): "undo KC-1969" on a closed job must undo THAT job, never the last live one
      if (!named.length) { var ukn = (String(m.text).match(/\bKC\s*[-–#]?\s*(\d{3,6})\b/i) || [])[1];
        if (ukn) { var ukid = Object.keys(R.jobNos || {}).filter(function (id) { return String(R.jobNos[id]) === ukn; })[0];
          var uj = ukid ? apSafe(function () { var d = apGetRow(ukid).data; if (d) d.id = d.id || ukid; return d; }, null) : null;
          named = uj ? [uj] : [{ id: '', reg: 'KC-' + ukn }]; } }
      if (!named.length) named = mgNameJobs(R, m.text.replace(/undo/ig, ' '));
      var target = named.length ? named.filter(mine) : jobs.filter(mine).sort(function (a, b) { return b.ijUndo.at - a.ijUndo.at; }).slice(0, 1);
      if (!named.length && p === R.logan) {                          // a plain "undo" after a check-in tidy answer is ciStep's
        var tidyAt = Math.max.apply(null, [0].concat(jobs.map(function (x) { var h = (x.stageHistory || []).slice(-1)[0]; return h && /check-in tidy/.test(h.by || '') ? h.at : 0; })));
        if (tidyAt && (!target.length || tidyAt > target[0].ijUndo.at)) return;
      }
      m.used = true; if (R.usedMsgs) R.usedMsgs[p.wa + ':' + m.t] = R.now;
      if (target.length !== 1) {
        R.sayNow(p, '↩️ ' + (target.length ? 'More than one job has a change I could undo — send "undo" with the KC number.' :
          'Nothing to undo — I haven\'t changed an invoice or estimate for you in the last day' + (named.length ? ' on ' + mgVehLine(named[0]) : '') + '.'), null, 'Joseph');
        return;
      }
      var j = target[0], u = j.ijUndo;
      var saved = !live ? null : apSafe(function () { return apCasJob(j.id, function (x) {
        if (!x.ijUndo || x.ijUndo.at !== u.at) return null;
        Object.keys(x.ijUndo.prev).forEach(function (k) { var v = x.ijUndo.prev[k]; if (v === null) delete x[k]; else x[k] = v; });
        if (MG_INV_STAGES.indexOf(x.stage) >= 0) x.invoicePdfStale = true;
        x.log = (x.log || []).concat([{ t: apTs(), s: '↩️ Joseph undid his last change for ' + p.name + ' (WhatsApp): ' + u.what }]);
        x.ijUndone = x.ijUndo; delete x.ijUndo;
        return x; }); }, null);
      if (live && !saved) return;
      if (saved) { Object.keys(saved).forEach(function (k) { j[k] = saved[k]; }); } else { delete j.ijUndo; }
      mgAct(R, 'invoice', j, p.name, 'Undid: ' + u.what);
      R.sayNow(p, '↩️ ' + mgVehLine(j) + ' — undone: ' + u.what + (u.after != null && u.before != null && u.after !== u.before ? '\nTotal back to £' + (+u.before).toFixed(2) + ' inc VAT' : '') +
        (MG_INV_STAGES.indexOf(j.stage) >= 0 ? '\nPress Make PDF again before it goes out: ' : '\nOpen it: ') + MG_CRM_URL + encodeURIComponent(j.id), j, 'Joseph');
    });
  });
}
var MG_INV_STAGES = ['done', 'accounts', 'receivable', 'review', 'followup'];   // from here on it's the invoice; before, the estimate
var MG_PAY_TERMS = ['On collection', '7 days', '14 days', '30 days', 'End of month'];
var MG_QE_STOP = {}; 'remove delete take off out the and from estimate please pls also them all this that its for with lines line item items get rid drop dont need not any one two job jobs both too can you just put away cancel no'.split(' ').forEach(function (w) { MG_QE_STOP[w] = 1; });
function mgQeWords(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(function (w) { return w.length >= 3 && !MG_QE_STOP[w]; })
    .map(function (w) { return w.replace(/(ies)$/, 'y').replace(/(es|s)$/, ''); });
}
function mgQeNum(c) { var m = String(c).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : NaN; }
function mgSrt(j) { return Array.isArray(j.srtLines) ? j.srtLines : []; }
function mgQeHrs(j) { return mgSrt(j).filter(function (l) { return !l.fixed; }).reduce(function (a, l) { return a + (parseFloat(l.charged) || parseFloat(l.book) || 0); }, 0); }
function mgQeFixed(j) { return mgSrt(j).filter(function (l) { return l.fixed; }).reduce(function (a, l) { return a + (parseFloat(l.labour) || 0); }, 0); }
// ---- the CRM's parts markup, server-side (index.html applyMarkup / isNoMarkup / ladderSell / partsPctFor) ----
var MG_NO_MARKUP = ['engine oil', 'coolant', 'screenwash', 'screen wash', 'antifreeze', 'adblue', 'ad blue', 'washer fluid', 'motor oil', '2-stroke oil', 'windscreen wash', 'tyre', 'tyres', 'tire', 'tires'];
var MG_PARTS_PCT = { aa_smart: 0.15, aa_towin: 0.20, aa_pgc: 0.15, aa_fleet: 0.15, warranty: 0.15, insurance: 0.10 };
var MG_LADDER = [{ to: 10, mult: 2.0, min: 0 }, { to: 20, mult: 1.8, min: 20 }, { to: 30, mult: 1.6, min: 36 }, { to: 40, mult: 1.4, min: 48 }, { to: Infinity, mult: 1.3, min: 56 }];
var MG_SOP = null;
var MG_BULB_RX = /\bbulbs?\b|\bheadlight bulb|\bmain beam\b|\bdipped beam\b|\bh(?:1|3|4|7|11)\b/i;
var MG_BULB_NOT_RX = /xenon|\bhid\b|\bd[1-8][sr]?\b|\bled\b|ballast|projector|headlamp (?:unit|assembly)|headlight (?:unit|assembly|lens)|\bunit\b|wiring|diagnos|check|fault find|adjust|aim|alignment/i;
function mgBulbQty(t) { t = String(t || '').toLowerCase(); var m = t.match(/(\d+)\s*(?:x\s*)?bulbs?/) || t.match(/\bbulbs?\s*x\s*(\d+)\b/);
  if (m) return { q: Math.max(1, Math.min(10, parseInt(m[1], 10))), said: true };
  if (/\b(both|pair|two|left and right|nearside and offside|n\/s and o\/s)\b/.test(t)) return { q: 2, said: true };
  if (/\b(one|single|1)\s+bulb|just one|only one/.test(t)) return { q: 1, said: true };
  return { q: 1, said: false }; }
function mgBulbInc() { var v = parseFloat((((mgSopLive().sop || {}).fixedPrices) || {}).bulbInc); return v > 0 ? v : 20; }
function mgBulbEx() { return Math.round(mgBulbInc() / 1.2 * 100) / 100; }
function mgSopLive() {                                    // the live SOP (same row the CRM reads), once a run
  if (MG_SOP) return MG_SOP;
  var r = apSafe(function () { return apSb('kith_sop_config?id=eq.current&select=data,version'); }, null);
  var d = r && r.code < 300 && Array.isArray(r.data) && r.data[0] ? r.data[0].data || {} : {};
  MG_SOP = { sop: d, ladder: Array.isArray(d.partsLadder) && d.partsLadder.length
    ? d.partsLadder.map(function (b) { return { to: b.to >= (d.partsEscalateAbove || 2000) ? Infinity : b.to, mult: b.mult, min: b.minSell || 0 }; }) : MG_LADDER };
  return MG_SOP;
}
function mgIsOilPart(n) { var t = String(n || '').toLowerCase(); if (/change|service|filter|feed|return|pipe|seal|cooler|pressure|pump|sensor/.test(t) && !/engine oil/.test(t)) return false; return /engine oil|^oil\b/.test(t) || (/\b(0|5|10|15|20)\s?w[-\s]?\d{2}\b/.test(t) && !/gear|atf|transmission|diff|axle|hydraulic|steering/.test(t)); }
function mgIsNoMarkup(p) {
  if (p && typeof p === 'object') { if (p.noMarkup) return true; p = p.name; }
  var n = String(p || '').toLowerCase();
  if (/filter|pump|cooler|seal|gasket|sump|dipstick|separator|housing/.test(n)) return false;
  if (/tank|reservoir|bottle|hose|pipe|sensor|switch|thermostat|radiator|valve|\bcap\b|motor(?!\s*oil)|jet|nozzle|flange|bracket|line|tpms/.test(n)) return false;
  if (/\bmot\b/.test(n)) return true;
  if (/\d{1,2}\s?w[-\s]?\d{2}/.test(n)) return true;
  if (/dexos|dexron|\bsae\b|\batf\b|synthetic|gear oil|brake fluid|power steering fluid|hydraulic/.test(n)) return true;
  return MG_NO_MARKUP.some(function (k) { return n.indexOf(k) >= 0; });
}
function mgIsFluid(p) { var n = String((p && typeof p === 'object' ? p.name : p) || '').toLowerCase(); if (/\btyres?\b|\btires?\b|\bmot\b/.test(n)) return false; return mgIsNoMarkup(p && typeof p === 'object' ? Object.assign({}, p, { noMarkup: false }) : p); }
function mgCustKey(j) {
  var t = String(j.custType || '').toLowerCase();
  if (/aa\s*fleet/.test(t)) return 'aa_fleet'; if (/\bpgc\b|aa\s*pgc/.test(t)) return 'aa_pgc'; if (/tow/.test(t) && /\baa\b/.test(t)) return 'aa_towin';
  if (/^aa\b|aa\s*smart/.test(t) || (j.isAA && !t)) return 'aa_smart'; if (/warranty/.test(t)) return 'warranty'; if (/insurance|insurer/.test(t)) return 'insurance';
  return 'retail';
}
function mgPartsPct(j) {
  var k = mgCustKey(j); if (k === 'retail') return null;
  var c = ((mgSopLive().sop || {}).customers || {})[k]; if (c && c.partsPct != null && isFinite(+c.partsPct)) return +c.partsPct;
  return MG_PARTS_PCT[k] != null ? MG_PARTS_PCT[k] : null;
}
function mgOilPerLitre() { var v = parseFloat((mgSopLive().sop || {}).oilPerLitre); return v > 0 ? v : 12; }
function mgMarkup(cost, p, j) {
  if (p && p.inFixedPrice) return 0;
  if (p && mgIsOilPart(p.name)) return mgOilPerLitre();   // 3 Dec 2026 (Logan): engine oil is always £12 a litre ex VAT
  var c = parseFloat(cost) || 0; if (c <= 0) return 0;
  if (p && p.noMarkup) return c;
  if (mgIsNoMarkup(p) && !mgIsFluid(p)) return c;
  if (p && p.stockStatus === 'stock' && mgIsFluid(p)) return c;
  var pct = mgPartsPct(j); if (pct != null) return Math.round(c * (1 + pct) * 100) / 100;
  var b = mgSopLive().ladder.filter(function (x) { return c <= x.to; })[0] || MG_LADDER[MG_LADDER.length - 1];
  return Math.max(c * b.mult, b.min);
}
function mgPartQty(p) { return p && parseFloat(p.qty) > 0 ? parseFloat(p.qty) : 1; }
function mgPartCost(p) { var c = parseFloat(p.price) || parseFloat(p.price1) || parseFloat(p.price2) || parseFloat(p.price3) || 0; if (c > 25 && (p.unit === 'L' || mgIsOilPart(p.name))) { var q = mgPartQty(p); if (q > 1) c = Math.round(c / q * 100) / 100; } return c; }
function mgLabourNoVat(j) { return mgSrt(j).filter(function (l) { return l.fixed && l.noVat; }).reduce(function (a, l) { return a + (parseFloat(l.labour) || 0); }, 0); }
// The CRM's _reprice total (inc VAT): parts at sell + labour, VAT only on what carries it
function mgRepriceTotal(j) {
  var sell = (j.parts || []).reduce(function (a, p) { return a + mgMarkup(mgPartCost(p), p, j) * mgPartQty(p); }, 0);
  var ex = sell + (parseFloat(j.labourCost) || 0);
  if (j.vatExempt) return ex;
  var nv = Math.min(mgLabourNoVat(j), ex);
  return (ex - nv) * 1.2 + nv;
}
// Same matching as the CRM's estQuickFind: best word overlap across parts and labour lines
function mgQuickFind(j, clause) {
  var parts = (j.parts || []).map(function (p, i) { return { kind: 'part', i: i, name: p.name || '', w: mgQeWords(p.name) }; });
  var labs = mgSrt(j).map(function (l, i) { return { kind: 'labour', i: i, name: l.op || '', w: mgQeWords(l.op) }; });
  var cl = String(clause || '').toLowerCase(), out = [];
  var onlyLab = /\blabou?r\b|\bhours?\b|\bfitting\b/.test(cl) && !/\bparts?\b/.test(cl), onlyPart = /\bparts?\b/.test(cl) && !/\blabou?r\b/.test(cl);
  var w = mgQeWords(cl.replace(/\blabou?r\b|\bparts?\b|\bhours?\b|\bjob\b/g, '')); if (!w.length) return [];
  var pool = onlyLab ? labs : onlyPart ? parts : parts.concat(labs), best = 0;
  var sc = pool.map(function (x) { var n = w.filter(function (a) { return x.w.some(function (b) { return b === a || (a.length >= 4 && b.length >= 4 && (b.indexOf(a) === 0 || a.indexOf(b) === 0)) || (a.length >= 5 && b.length >= 5 && mgEd(a, b) <= 1); }); }).length; if (n > best) best = n; return n; });
  if (best > 0) pool.forEach(function (x, k) { if (sc[k] === best) out.push(x); });
  // "partial" = every hit matched only the SAME few words (e.g. just "pump") — a question, not a removal.
  // "rocker shafts and rocker arms" hits two lines on DIFFERENT words: both meant.
  var mw = function (x) { return w.filter(function (a) { return x.w.some(function (b) { return b === a || (a.length >= 4 && b.length >= 4 && (b.indexOf(a) === 0 || a.indexOf(b) === 0)) || (a.length >= 5 && b.length >= 5 && mgEd(a, b) <= 1); }); }).sort().join(' '); };
  var sets = out.map(mw), real = w.filter(function (a) { return !/^(remove|delete|take|off|out|drop|the|for|and|also|from|get|rid|labou?r|part|parts)$/.test(a); }).length;
  // a part and its own labour line ("brake pads" + "brake pads replacement") is one thing; two different PARTS (or two
  // different labour lines) hit on the same words is the ambiguous case
  out.partial = out.length > 1 && sets.every(function (x) { return x === sets[0]; }) && ['part', 'labour'].some(function (k) {
    var nm = {}; out.forEach(function (x) { if (x.kind === k) nm[String(x.name).toLowerCase()] = 1; }); return Object.keys(nm).length > 1; });
  return out;
}
function mgCap(t) { t = String(t || '').trim(); return t.charAt(0).toUpperCase() + t.slice(1); }
// → { own: [{k,v,label}], acts: [{type,...,label}], crm: [clauses needing the CRM], miss: [clauses not understood] }
// 3 Dec 2026 (Logan: "Joseph isn't understanding what I'm saying — make him AI smarter"). The AI reads the message the way a
// person would (typos, voice-typing, words in any order) and rewrites it as the plain commands the rules below read for sure,
// using the job's exact line names. It never makes a change itself. → { cmds: 'cmd; cmd', ask: 'question' } or null.
var MG_IJ_AI_MAX = 6;
function mgIjAi(R, j, text, n) {
  R = R || {}; R.ijAi = R.ijAi || 0;
  if (R.ijAi >= MG_IJ_AI_MAX || !String(text || '').trim()) return null;
  if (typeof apProp !== 'function' || !apProp('ANTHROPIC_API_KEY')) return null;
  R.ijAi++;
  var parts = (j.parts || []).filter(Boolean).map(function (p) { return '- ' + (p.name || p.desc) + (p.qty > 1 ? ' ×' + p.qty : ''); }).join('\n') || '(none)';
  var labs = (j.srtLines || []).filter(Boolean).map(function (l) { return '- ' + l.op + (l.fixed ? ' (fixed £' + (+l.labour || 0) + ')' : ' (' + (l.charged || l.book || 0) + 'h)'); }).join('\n') || '(none)';
  var sys = 'You turn a garage owner\'s WhatsApp message about ONE job\'s invoice into plain commands. The message may be voice-typed, ' +
    'misspelt, in any word order, or mix several changes. Read it like a sharp service manager would.\n' +
    'Write ONLY these command forms, one per line (use the job\'s EXACT part / labour names when the change is about something on the job):\n' +
    'remove part <part name>\nremove labour <labour line name>\nremove <name>   (the part AND its labour line)\n' +
    'add part <name> <price> ex vat   (a COST price — markup is added)\n' +
    'add part <name> <price> ex vat no markup   (when they say no markup / at cost / that is the selling price)\n' +
    'add <hours>h <labour line name>\nadd <job description>   (a new job with no price or hours given — priced by the system)\n' +
    '<part name> to £<price> ex vat   (change a part\'s cost price; add "no markup" if they say so)\n' +
    '<part name> quantity <n>   (how many / how many litres)\n' +
    '<labour line name> to <hours> hours\n<labour line name> to £<amount> ex vat   (a fixed labour price)\n' +
    'add <n> bulb replacement   (any bulb change — bulbs are a fixed supply & fit price)\n' +
    'rename labour <labour line name> to <new name>   (when they want words taken out of / changed in a DESCRIPTION — never remove the line for that)\n' +
    'remove discount\nremove adjustment   (the "agreed price adjustment" / "discount" line on the invoice)\n' +
    'add part engine oil <litres> litres   (engine oil is always in litres)\n' +
    'mileage <number>\npo number <ref>\ninvoice number <ref>\nnote: <text for the invoice>\n' +
    'They are busy and typing fast: "this", "it", "that" mean the thing in Joseph\'s last message or the last change. If they say a change was ' +
    'wrong, write the commands that FIX it — remove the wrongly added line by its exact name, then add it the right way (and put back what was wrongly ' +
    'taken off). A line with a long or garbled name is still removed by its exact name from the list.\n' +
    (mgRulesText(R, 'joseph') ? 'HOUSE RULES FROM LOGAN (follow them):\n' + mgRulesText(R, 'joseph') + '\n' : '') +
    'Rules: keep every number exactly as said; never invent a price, hours or quantity. If they said inc VAT write "inc vat" instead of "ex vat"; ' +
    'if they gave no VAT word, write "ex vat". "From X to Y" → use Y. Drop complaints, reasons and questions ("not changed", "why", "it wasn\'t done"). ' +
    'EVERY change they ask for must become a command or go in the ASK line — never quietly drop one. "Labour for X" with no hours given → ' +
    '"add X" (the system prices the hours). "Under warranty" / "no need to add parts" → labour only, no part. "Remove X in/from the description" → ' +
    'rename the line without those words; it is NOT a removal. Only remove a whole line when they clearly say to take it off the job. ' +
    'If one sentence names two items, write two commands. If you truly can\'t tell what change they want, or which line they mean, write no commands ' +
    'and put ONE short question on a line starting "ASK:". Reply with the commands (or the ASK line) only.';
  // what's been said about this job lately, so "this is wrong" / "that" / "it" mean what a person would take them to mean
  var hist = '';
  apSafe(function () {
    var who = n && n.by ? (R.staff || []).filter(function (q) { return q && String(q.name || '').toLowerCase() === String(n.by).toLowerCase(); })[0] : null;
    var said = who ? mgSentTo(R, who.wa).filter(function (m) { return m.jobId === j.id; }).slice(-2).map(function (m) { return 'Joseph: ' + String(m.text || '').slice(0, 500); }) : [];
    var done = (j.accountsNotes || []).filter(function (x) { return x && x !== n && x.result; }).slice(-3).map(function (x) {
      return 'Earlier message: "' + String(x.said || x.text || '').replace(/\s*\[job [^\]]*\]/gi, '').slice(0, 200) + '" → done: ' + ((x.result.done || []).join('; ') || 'nothing') + ((x.result.miss || []).length ? ' · not done: ' + x.result.miss.join('; ') : ''); });
    hist = done.concat(said).join('\n');
  });
  var user = 'Parts on the job:\n' + parts + '\nLabour on the job:\n' + labs + (hist ? '\n\nWhat happened on this job lately:\n' + hist : '') + '\n\nMessage:\n' + String(text).replace(/\s*\[job [^\]]*\]/gi, '').slice(0, 600);
  try {
    var out = String(mgLLM(sys, user) || '').replace(/```[a-z]*/gi, '').trim(); if (!out) return null;
    var ask = (out.match(/^\s*ASK:\s*(.+)$/im) || [])[1] || '';
    var cmds = out.split(/\n/).map(function (l) { return l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim(); })
      .filter(function (l) { return l && !/^ASK:/i.test(l) && /^(remove|add|mileage|po|invoice|note|.+\bto\s+£?\d)/i.test(l); });
    if (!cmds.length && !ask) return null;
    return { cmds: cmds.join('; '), ask: ask ? 'I need to check: ' + ask.trim() : '' };
  } catch (e) { apSafe(function () { mgAct(R, 'error', j, '', 'Joseph AI read failed — read the message as sent: ' + apOneLine(e && e.message, 100)); }); return null; }
}
function mgIjParse(j, text) {
  var own = [], acts = [], crm = [], miss = [], okNote = [];
  text = String(text || '').replace(/\s*\[job [^\]]*\]/gi, ' ');   // swipe-reply tag — not part of the change
  var perLitre = /\b(?:litres?|liters?|ltrs?)\b/i.test(text);   // a £/litre price is never a labour rate (KC-1893)
  text = mgFixWords(j, text);
  // 3 Dec 2026 (live KC-1969): "Remove the water pump in the description" took the WHOLE labour line off. A description change
  // is a rename: "rename labour <line> to <new name>" (from the AI), or "remove X from/in the description" (as typed).
  String(text).split(/[;\n]|\.(?=\s|$)/).forEach(function (cl) {
    var rm = cl.match(/^\s*rename\s+(?:labou?r\s+|line\s+)?(.+?)\s+to\s+(.+?)\s*$/i);
    var dm = cl.match(/\b(?:remove|take\s+out|delete|drop)\s+(?:the\s+)?(?:words?\s+)?["']?([a-z][a-z0-9 \-\/]{2,40}?)["']?\s+(?:in|from|out\s+of)\s+(?:the\s+)?(?:labou?r\s+)?(?:description|wording|name|text)\b/i);
    var lines = mgSrt(j), idx = -1, to = '';
    if (rm) { var want = rm[1].toLowerCase().trim(); lines.forEach(function (l, i) { var o = String(l.op || '').toLowerCase(); if (idx < 0 && (o === want || o.indexOf(want) >= 0 || want.indexOf(o) >= 0)) idx = i; }); to = rm[2].trim(); }
    else if (dm) { var w = dm[1].toLowerCase().trim(); lines.forEach(function (l, i) { if (idx < 0 && String(l.op || '').toLowerCase().indexOf(w) >= 0) idx = i; });
      if (idx >= 0) to = String(lines[idx].op).replace(new RegExp('\\s*(?:and|&|\\+|,)?\\s*' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(?:and|&|\\+|,)?\\s*', 'i'), ' ').replace(/\s+/g, ' ').trim(); }
    if (!rm && !dm) return;
    text = text.replace(cl, ' ');
    if (idx < 0 || !to) { miss.push('which labour line to rename? (' + (lines.map(function (l) { return l.op; }).join(' · ') || 'none on the job') + ')'); return; }
    own.push({ k: '__rename', v: { i: idx, to: mgCap(to) }, label: 'Labour "' + lines[idx].op + '" renamed "' + mgCap(to) + '"' });
  });
  if (own.some(function (a) { return a.k === '__rename'; })) text = text.replace(/(^|[.;,\n]\s*)(?:also\s+)?(?:on|in)\s+the\s+(?:labou?r\s+)?description\b[\s.]*/gi, '$1');
  // 3 Dec 2026 (live KC-1872): "remove labour saying agreed part adjustment" — the invoice's "Agreed price adjustment" line isn't a
  // line on the job, it's the gap between the total and the lines. Removing it = the total becomes what the lines add up to.
  var ADJ = /(^|[.;,\n]\s*|\b(?:and|also|then)\s+)(?:please\s+)?(?:remove|take\s+(?:off|out|away)|delete|get\s+rid\s+of|drop|no)\s+(?:the\s+)?(?:labou?r\s+|line\s+)?(?:(?:line|labou?r)\s+)?(?:saying\s+|called\s+|that\s+says\s+)?(?:agreed\s+)?(?:price\s+|part\s+)?adjust(?:ment)?s?\b(?:\s+line)?/i;
  if (ADJ.test(text)) {
    text = text.replace(ADJ, '$1').replace(/^[\s.,;:!\-–]+|[\s.,;:!\-–]+$/g, '');
    own.push({ k: '__noadj', v: true, label: 'Agreed price adjustment removed (total = the lines)' });
  }
  // 3 Dec 2026 (live, KC-1963): "remove the discount. And update …" — the discount wasn't understood, so the whole first part
  // came back as "can't find". Taking off / clearing the discount is its own change.
  var DISC = /(^|[.;,\n]\s*|\b(?:and|also|then)\s+)(?:please\s+)?(?:remove|take\s+(?:off|away)|delete|clear|cancel|drop|get\s+rid\s+of|no(?:\s+more)?)\s+(?:the\s+|any\s+|that\s+|this\s+)?discounts?\b(?:\s+(?:on|from)\s+(?:it|this|the\s+(?:job|invoice|estimate)))?/i;
  if (DISC.test(text)) {
    text = text.replace(DISC, '$1').replace(/(^|[.;,\n]\s*)(?:and\s+)?(?:update|updated)\s*(?=[.;,\n]|$)/gi, '$1');
    text = text.replace(/^[\s.,;:!\-–]+|[\s.,;:!\-–]+$/g, '');
    if (j && j.discount) own.push({ k: 'discount', v: null, label: 'Discount removed' + (parseFloat(j.discount.value) > 0 ? ' (was ' + (j.discount.type === 'pct' ? j.discount.value + '%' : '£' + j.discount.value) + ')' : '') });
    else okNote.push('there was no discount on this job');
  }
  text = text.replace(/^\s*(?:and\s+)?update\s+(?=[a-z])/i, '').replace(/([.;,\n]\s*)and\s+update\s+(?=[a-z])/gi, '$1');   // "And update coolant pipe 107.74" = coolant pipe 107.74
  text = String(text || '').replace(/[\s,.\-–]*\bconfirm(ed)?\b[\s.!]*$/i, '');
  // 3 Dec 2026 (live): "ammed the labour…" — common misspellings of the change words, before anything else
  text = String(text || '').replace(/\b(?:ammend|ammed|amned|admend|amed|amand|ammand|emend)\b/gi, 'amend').replace(/\b(?:reduse|redcue|reduec|redue)\b/gi, 'reduce').replace(/\b(?:chnage|chagne|chang)\b/gi, 'change');
  // 3 Dec 2026 (live, Logan): "bulb price change 15 plus markup get the invoice amended" was dropped whole.
  // A part price is ALWAYS cost + the standard markup, so "plus markup" says nothing new; "get the invoice amended"
  // is what every change does anyway. Both are taken out before reading the change.
  // 3 Dec 2026 (live, KC-1893): "oil filter … no need to add markup … 13.75" — that figure IS the selling price. Marked with a
  // token so the part keeps that price (noMarkup) instead of the words ending up in the part's name.
  text = String(text || '').replace(/\b(?:there'?s\s+|is\s+)?(?:no\s+need\s+(?:to\s+add|for)(?:\s+(?:the|a|any))?|(?:do\s*n'?[’]?o?t|dont)\s+add(?:\s+(?:the|a|any))?|no|without(?:\s+(?:the|a|any))?|not\s+plus)\s+mark\s?-?up\b(?:\s+on\s+(?:it|this|that))?|\bat\s+cost\b|\b(?:that'?s|that\s+is|is)\s+the\s+sell(?:ing)?\s+price\b/gi, ' nomarkup ');
  var partHint = /mark\s?-?up|\bcost\b/i.test(String(text || ''));   // "plus markup" / "cost" = it's a PART price
  text = String(text || '')
    .replace(/[\s,]*(?:\+|plus|with|and|inc(?:luding)?)\s+(?:the\s+|our\s+)?(?:usual\s+|standard\s+|normal\s+)?mark\s?-?up\b/gi, '')
    .replace(/[\s,\-–]*(?:and\s+|then\s+|please\s+)?(?:get|have)\s+(?:the\s+|this\s+)?invoices?\s+(?:amended|updated|changed|corrected|fixed|redone)\b/gi, '')
    .replace(/[\s,\-–]*(?:and\s+|then\s+|please\s+)?(?:amend|update|correct|fix|redo)\s+(?:the\s+|this\s+)?invoices?\b/gi, '')
    .replace(/\bprice\s+change\s+(?:to\s+)?(?=£?\d)/gi, 'to ');
  // 3 Dec 2026 (live): "need to add timing cover 28 ex vat and oil pump belt 24.17 ex vat. Change the coolant prices to 4 pounds a
  // litres plus vat" / "timing belt kit replacement labour hours reduce from 11 to 8"
  text = text.replace(/(^|[.;,\n]\s*)(?:i\s+|we\s+)?(?:need\s+to|needs\s+to|want\s+to|have\s+to|please|pls|can\s+you|could\s+you)\s+/gi, '$1')
    .replace(/\bhours?\s+(?:\w+\s+){0,2}?(?:from\s+\d+(?:\.\d+)?\s*(?:h|hrs?|hours?)?\s+)?to\s+(\d+(?:\.\d+)?)\b(?!\s*(?:h|hrs?|hours?)\b)/gi, 'to $1 hours')
    .replace(/(\d+(?:\.\d+)?)\s*(?:pounds?|quid)\b/gi, '£$1').replace(/\s+(?:a|per|each|\/)\s*(?:litre|liter|ltr|l|unit|each)s?\b/gi, '').replace(/\bprices\b/gi, 'price');
  for (var ai = 0; ai < 5; ai++) text = text.replace(/(\badd\s+[^.;,\n]*?\d+(?:\.\d+)?(?:\s*(?:ex|inc|plus|\+)\s*vat)?)\s+and\s+(?=[a-z])/i, '$1; add ');
  text = text.replace(/(\badd\s+[^.;,\n]*?\d+(?:\.\d+)?(?:\s*(?:ex|inc|plus|\+)\s*vat)?)\s*,\s*(?=[a-z])/gi, '$1; ');   // "add X 136.12 ex vat, timing belt …" = two changes
  text = text.replace(/\s+(?:from|instead of|was)\s+£?\d+(?:\.\d+)?\s*(?:h|hrs?|hours?)?(?=[\s.,;]|$)/gi, ' ');   // "to 4 hours from 7 hours": the 7 is the old value
  text = text.replace(/\s*(?:\+|plus)\s*vat\b/gi, ' ex vat').replace(/\bunit\s+(price|cost)\b/gi, '$1').replace(/\b(?:adjust|amend)\s+(?:the\s+)?/gi, '');
  // fillers that are reasons or reminders, not changes: "it wasn't done so…", "make sure it's updated too"
  text = text.replace(/[\s,\-–]*\b(?:as\s+|because\s+)?it\s+(?:wasn'?[’]?t|was\s+not|weren'?[’]?t|didn'?[’]?t\s+get)\s+(?:done|needed|fitted|used)\b\s*(?:so\b)?/gi, ' ')
    .replace(/[\s,\-–.]*\b(?:the\s+)?(?:price|total|invoice|it|that)(?:'?[’]?s|\s+is)\s+(?:still\s+)?wrong\b[\s.]*/gi, ' ')
    .replace(/[\s,\-–.]*\bmake\s+sure\s+(?:it'?[’]?s?|the\s+invoice\s+is|that'?s?)?\s*(?:is\s+)?(?:updated|update|changed|done)(?:\s+too|\s+as\s+well)?\b[\s.]*/gi, ' ').trim();
  // 3 Dec 2026 (live, KC-1893): "On KC-1893 we don't need parts of timing belt idler pulley" wasn't read. "we don't need /
  // didn't use / isn't needed / no need for X" all mean remove X; a leftover "On"/"For" from before the KC number is dropped.
  text = text.replace(/^\s*(?:on|for|re)\s*[:,]?\s+(?=(?:we|i|you|they|there|it|the|this)\b)/i, '')
    .replace(/(^|[.;,\n]\s*|\s(?:and|but|also)\s+)(?:(?:we|i|you|they|customer)\s+)?(?:do\s*n'?[’]?o?t|dont|did\s*n'?[’]?o?t|didnt|does\s*n'?[’]?o?t|doesnt)\s+(?:need|want|use|require|fit)(?:ed)?\s+(?:the\s+|a\s+|any\s+)?(?:parts?\s+(?:of|for)\s+(?:the\s+)?|parts?\s+)?(?:labou?r\s+(?:of|for)\s+(?:the\s+)?)?/gi, '$1remove ')
    .replace(/(^|[.;,\n]\s*)no\s+need\s+for\s+(?:the\s+)?(?!labou?r\b)/gi, '$1remove ')
    .replace(/(^|[.;,\n]\s*)(?:the\s+)?([a-z][a-z0-9 \-\/]{2,60}?)\s+(?:is|are|was|were)\s*(?:n'?[’]?t|\s+not)\s+(?:needed|required|used|fitted)\b/gi, '$1remove $2');
  // 3 Dec 2026 (live, KC-1997): "water pump part and labour remove- not changed" / "part water pump remove labour for water pump"
  // weren't read. "not changed / still not updated" is a complaint, not a change; the remove word can come last; "X part and
  // labour" = the part AND its labour; "add hours X 2" / "add X hours 2" = "add 2h X" (it made a line called "Hours alternator pulley").
  text = text.replace(/[\s,\-–.]*\b(?:(?:it|this|that|invoice)\s+)?(?:(?:still|has|have|is|was|it'?s)\s+)*(?:(?:has|have|is|was)\s*n'?[’]?t|not)\s+(?:been\s+)?(?:changed?|updated|amended)(?:\s+yet)?\b[\s.!]*/gi, ' ').trim()
    .replace(/(^|[.;\n]\s*)((?:(?!\b(?:remove|delete|add|change|set|make|put|reduce|increase|amend)\b)[^.;\n])+?)\s+remove\s+((?:the\s+)?(?:labou?r|part)\b[^.;\n]*)/gi, '$1$2 remove; remove $3')
    .replace(/(^|[.;\n]\s*)((?:(?!\b(?:remove|delete|add|change|set|make|put|reduce|increase|amend|to)\b)[^.;\n\-–])+?)\s*[\-–,]?\s+(?:remove|removed|delete|take (?:it )?off|take (?:it )?out)\s*[\-–.!]*\s*(?=$|[.;\n])/gi, '$1remove $2')
    .replace(/\b(remove|delete)\s+(?:the\s+)?(?:part\s+)?([a-z][a-z0-9 \-\/]{2,50}?)\s+(?:part|parts)?\s*(?:and|&|\+)\s+(?:the\s+|its\s+|it'?s\s+)?labou?r\b(?:\s+(?:for|of)\s+(?:the\s+)?(?:it|that|this|\2))?/gi, '$1 part $2; $1 labour $2')
    .replace(/\badd\s+(?:labou?r\s+)?(?:hours?|hrs?)\s+(?:for\s+)?([a-z][a-z \-\/]{2,50}?)\s+(\d+(?:\.\d+)?)\b(?!\s*(?:h|hrs?|hours?)\b)/gi, 'add $2h $1')
    .replace(/\badd\s+([a-z][a-z \-\/]{2,50}?)\s+(?:labou?r\s+)?(?:hours?|hrs?)\s+(\d+(?:\.\d+)?)\b/gi, 'add $2h $1');
  var FITTED = /[\s,\-–.]*(?:\bboth (?:the )?labou?r and (?:the )?[a-z]+|\b(?:fitting|labou?r) (?:is )?included|\bincludes? (?:the )?(?:fitting|labou?r)|\bno (?:separate )?labou?r(?: charge)?|\bfitted price|\bit'?[’]?s a fixed price|\b(?:a|as a) fixed price)\b[\s.]*/gi;
  var fitted = FITTED.test(text); text = text.replace(FITTED, ' ').trim();
  String(text || '').split(/(?<=[a-z0-9)])\.\s+(?=[A-Za-z])|\s+but\s+|\s*[-–]\s+(?=[A-Za-z])|\s*,?\s+then\s+|,\s+(?=(?:remove|delete|take|drop|add|reduce|increase|adjust|change|set|make|put|labour)\b)|\s*(?:;|\n|\band then\b|\balso\b)\s*|\s+and\s+(?=(?:remove|delete|take|drop|add|labour|rate|make|set|change|total|bill|put|mileage|po|order|terms|note|invoice)\b)/i)
    .map(function (x) { return x.trim(); }).filter(Boolean)
    // "pads to £35 and discs to £80" — two prices joined by "and" are two changes
    .reduce(function (acc, x) { var parts2 = x.split(/\s+and\s+/i); return acc.concat(parts2.length > 1 && parts2.every(function (y) { return /\d/.test(y); }) ? parts2 : [x]); }, [])
    .forEach(function (c0) {
     // "no markup" said in this change → the price given IS the selling price (parts only)
     var nmk0 = /\bnomarkup\b/i.test(c0), n0 = acts.length;
     (function (c) {
      // 2 Dec 2026 (live, Sudha): "Please add DPF solutions" wasn't read — polite lead-ins are dropped first
      c = c.replace(/[\s,.!]+(?:please|pls|plz|thanks|thank you|cheers|ta)[\s.!]*$/i, '');
      for (var lead = 0; lead < 3; lead++) c = c.replace(/^(?:please|pls|plz|kindly|can you|could you|can u|would you|joseph,?|aisha,?|hi joseph,?|i need (?:you )?to|we need to|need to|i want (?:you )?to|just|also)\s+/i, '');
      var lc = c.toLowerCase(), m;
      if ((m = lc.match(/\b(?:mileage|miles|odometer)\b\D*(\d[\d,]*)/))) { var v = m[1].replace(/,/g, ''); own.push({ k: 'mileageOut', v: v, label: 'Mileage on the invoice → ' + Number(v).toLocaleString('en-GB') }); return; }
      // 4 Dec 2026 (Logan: "KC-2025 change oil quantity to 9 litres"): quantities — "<part> quantity / qty to N",
      // "oil 9 litres", "make it 2 x pads". Parts only; "oil" means the engine oil, not the oil filter.
      if (!/£/.test(c) && (m = lc.match(/^(?:change|set|make|amend|update)?\s*(?:the\s+)?(.*?)\s*(?:qty|quantity|quantities)?\s*(?:to|=|:|should be|is|be)?\s*(\d+(?:\.\d+)?)\s*(?:x|×|off|pcs|pieces|units|litres?|liters?|ltrs?|l)\b\s*(?:of\s+(.+))?$/)) ||
          !/£/.test(c) && (m = lc.match(/^(?:change|set|make|amend|update)?\s*(?:the\s+)?(.*?)\s*(?:qty|quantity)\s*(?:to|=|:|should be|is|be)?\s*(\d+(?:\.\d+)?)\s*$/))) {
        var qName = String(m[3] || m[1] || '').replace(/\b(qty|quantity|the|of|change|set|make|to)\b/g, ' ').trim(), qv = parseFloat(m[2]);
        var qWords = mgQeWords(qName), qCand = [];
        (j.parts || []).forEach(function (p, i) { if (!p || !(p.name || p.desc)) return; var pw = mgQeWords(p.name || p.desc);
          var n = qWords.filter(function (a) { return pw.some(function (b) { return b === a || (a.length >= 4 && b.length >= 4 && (b.indexOf(a) === 0 || a.indexOf(b) === 0)); }); }).length;
          if (n) qCand.push({ i: i, n: n, name: p.name || p.desc, oil: mgIsOilPart(p.name || p.desc) }); });
        if (/\boil\b/.test(qName) && !/filter/.test(qName)) { var oo = qCand.filter(function (x) { return x.oil; }); if (oo.length) qCand = oo; }
        var qTop = Math.max.apply(null, qCand.map(function (x) { return x.n; }).concat([0])), qBest = qCand.filter(function (x) { return x.n === qTop; });
        if (qv > 0 && qv <= 200 && qBest.length === 1) {
          acts.push({ type: 'setqty', i: qBest[0].i, q: qv, label: 'Part "' + qBest[0].name + '" → quantity ' + qv + (/litre|liter|ltr|\dl\b/.test(lc) || qBest[0].oil ? ' litres' : '') });
          return;
        }
      }
      if ((m = c.match(/\b(?:po\b|p\.o\.|purchase order\b|order\b)\s*(?:number|no\.?|#|ref(?:erence)?)?\s*(?:is|:|=|-)?\s*([A-Za-z0-9\-\/]{2,})/i))) { own.push({ k: 'custPO', v: m[1], label: 'Customer PO / order number → ' + m[1] }); return; }
      if ((m = lc.match(/\b(?:terms|payment terms|pay terms)\b.*?(on collection|7 days|14 days|30 days|end of month|[0-9]+ days)/))) {
        var t = MG_PAY_TERMS.filter(function (x) { return x.toLowerCase() === m[1]; })[0] || m[1].replace(/^./, function (ch) { return ch.toUpperCase(); });
        own.push({ k: 'payTerms', v: t, label: 'Payment terms → ' + t }); return; }
      // 2 Dec 2026 (live, Sudha): "Invoice number : K1254134" was her way of saying WHICH invoice — Joseph overwrote the
      // number with it. Now it only changes with a change word ("to", "change", "should be", "new"…), never to itself
      // (exact match — so "invoice number to KI…" can put a wrongly typed K1… back, Logan 2 Dec).
      if ((m = c.match(/\binvoice\s*(?:no\.?|number|#)\s*(is|:|=|to|should be)?\s*([A-Za-z0-9\-]{3,})/i))) {
        var isChange = /\b(to|change|changed|set|should be|make it|new|update|correct|wrong)\b/i.test(c);
        if (isChange && String(m[2]).toUpperCase() !== String(mgInvNoOf(j)).toUpperCase()) own.push({ k: 'invoiceNo', v: m[2], label: 'Invoice number → ' + m[2] });
        return; }
      if ((m = c.match(/^(?:add (?:a )?note|note|put on the invoice|write)\s*[:\-]?\s*(.+)$/i))) { own.push({ k: 'invNote', v: m[1].trim(), label: 'Note on the invoice → "' + m[1].trim() + '"' }); return; }
      // 2 Dec 2026 (Logan): remove a job or a part
      if (/^(remove|delete|take (off|out)|drop|get rid|no |lose )/.test(lc) || /^take\b.*\b(off|out)$/.test(lc)) {
        // 3 Dec 2026 (live, KC-1969): "remove the water pump … on the labour description" took off the WHOLE £495
        // "Timing belt and water pump replacement" line. Wording edits are asked about, never a removal.
        if (/\b(description|wording|words?|name|title|text)\b/i.test(c)) { miss.push(c + ' — I can\'t edit a line\'s wording from WhatsApp; change the wording in the CRM, or send "remove <whole line name>" to take the line off'); return; }
        var h = mgQuickFind(j, c);
        // the exact name of a line (as the AI writes it) means that line only — e.g. a garbled "Oil filter, price is …" next to "Oil filter"
        var exN = c.replace(/^(?:remove|delete|take (?:off|out)|drop|get rid of)\s+(?:the\s+)?(?:(part|labou?r)\s+)?/i, '').trim().toLowerCase(), exK = (c.match(/^(?:remove|delete)\s+(?:the\s+)?(part|labou?r)\b/i) || [])[1];
        var ex = [];
        (j.parts || []).forEach(function (q, qi) { if (q && (!exK || /part/i.test(exK)) && String(q.name || q.desc || '').trim().toLowerCase() === exN) ex.push({ kind: 'part', i: qi, name: q.name || q.desc }); });
        mgSrt(j).forEach(function (l, li) { if (l && (!exK || /lab/i.test(exK)) && String(l.op || '').trim().toLowerCase() === exN) ex.push({ kind: 'labour', i: li, name: l.op }); });
        if (ex.length && exK) h = ex;
        var bigPartial = h.filter(function (x) { if (x.kind !== 'labour') return false;
          var lw = mgQeWords(String(x.name || '').replace(/\([^)]*\)/g, ' ')).filter(function (w) { return !/^(and|the|with|replacement|replace|in|of|system|oil)$/.test(w); });
          var cw = mgQeWords(c).filter(function (w) { return !/^(remove|delete|take|off|out|drop|the|labou?r|line|hours?|part|parts|also|and|for)$/.test(w); });
          var hit = lw.filter(function (w) { return cw.some(function (a) { return a === w || (a.length >= 4 && w.length >= 4 && (a.indexOf(w) === 0 || w.indexOf(a) === 0)); }); }).length;
          return (lw.length >= 4 && hit * 2 < lw.length) || (lw.length >= 3 && hit < lw.length && hit * 2 <= lw.length); });
        if (bigPartial.length && h.length > bigPartial.length) h = h.filter(function (x) { return bigPartial.indexOf(x) < 0; });
        else if (bigPartial.length) { miss.push('"' + c + '" only matches part of "' + bigPartial[0].name + '" — remove that WHOLE line? Reply "remove ' + bigPartial[0].name + '"'); return; }
        // 3 Dec 2026 (live): "remove the vaccum pump" also took off the WATER pump — only "pump" matched. Several lines
        // matching only part of what was said is a question now, never a removal of all of them.
        if (h.length > 1 && h.partial && !/\b(all|both|every)\b/i.test(c)) { miss.push(c + ' (which one? ' + h.map(function (x) { return x.name; }).join(' / ') + ')'); return; }
        if (h.length) h.forEach(function (x) { acts.push({ type: 'remove', x: x, label: 'Remove ' + (x.kind === 'part' ? 'part' : 'labour') + ': ' + x.name }); });
        // 3 Dec 2026 (live, KC-1893): a remove for something not on the job is usually already done — say so, it isn't a failure
        else {
          var cw2 = mgQeWords(c).filter(function (w) { return !/^(remove|delete|take|off|out|drop|the|labou?r|line|hours?|part|parts|also|and|for|get|rid)$/.test(w); });
          var gone = cw2.length && (j.accountsNotes || []).some(function (n) { return n && n.result && (n.result.done || []).some(function (d) {
            return /^Remove /.test(d) && cw2.every(function (w) { return mgQeWords(d).some(function (b) { return b === w || (w.length >= 4 && b.length >= 4 && (b.indexOf(w) === 0 || w.indexOf(b) === 0)); }); }); }); });
          if (gone) okNote.push('"' + c.replace(/^(remove|delete|take (off|out)|drop|get rid of)\s+(the\s+)?/i, '') + '" — already removed earlier, nothing to do');
          else miss.push(c);
        }
        return; }
      // add: hours → a labour line · a price → a part at cost (markup added) · neither → a job priced by the Brain
      if (/^add\b/.test(lc)) {
        var hm = lc.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)\b/);
        // 3 Dec 2026 (live): "add the camshaft carriers for labour and parts but reduce the timing belt hours to 10 hours"
        // became ONE junk labour line. A line name never carries another instruction.
        if (/\b(reduce|increase|change|remove|but|then)\b|\bto\s+\d/i.test(c.replace(/^add\s+/i, ''))) { miss.push(c); return; }
        if (hm) { var op = c.replace(/^add\s+/i, '').replace(new RegExp(hm[0], 'i'), '').replace(/\b(for|of|labour|on|job)\b/ig, ' ').replace(/\s+/g, ' ').trim() || 'Additional labour';
          acts.push({ type: 'addlab', op: mgCap(op), h: parseFloat(hm[1]), label: 'Add labour: ' + op + ' — ' + hm[1] + 'h' }); return; }
        var pm = c.match(/£?\s*(\d+(?:\.\d+)?)/);
        if (pm && /£|\bpart\b|\bcosts?\b|\bcosting\b|\bat\b|\bpounds?\b|\bquid\b|\d+\.\d{2}|\bex\s*vat\b/i.test(c)) {
          var qm = lc.match(/\bx\s*(\d+)\b|\b(\d+)\s*x\b/), qty = qm ? parseInt(qm[1] || qm[2], 10) : 1;
          var nmk = /\bnomarkup\b/i.test(c), incv = /\binc(?:l|luding)?\.?\s*vat\b/i.test(c), cst = parseFloat(pm[1]) / (incv ? 1.2 : 1);
          c = c.replace(/\s*\bnomarkup\b\s*/gi, ' ').replace(/[\s,]+(?:price|cost)\s+(?:is|=)\s*(?=$|£|\d)/gi, ' ').trim();
          var name = c.replace(/^add\s+/i, '').replace(/\s*\b(?:ex|inc|plus|\+)\s*vat\b/gi, '').replace(/\bparts?\b/i, '').replace(pm[0], '').replace(/\bx\s*\d+\b|\b\d+\s*x\b/i, '').replace(/\b(at|for|cost|costs|costing|it|its|it's|pounds?|quid|a|an|the|and|which|that)\b/ig, ' ').replace(/\s+/g, ' ').trim() || 'Part';
          cst = Math.round(cst * 100) / 100;
          acts.push({ type: 'addpart', name: mgCap(name), cost: cst, qty: qty, noMarkup: nmk || undefined, label: 'Add part: ' + name + (qty > 1 ? ' ×' + qty : '') + (nmk ? ' — £' + cst.toFixed(2) + ' ex VAT, no markup (that\'s the selling price)' : ' — cost £' + cst.toFixed(2) + ' ex VAT (markup added)') }); return; }
        var job = c.replace(/^add\s+(an?\s+|the\s+)?(job\s+(of\s+|for\s+)?)?/i, '').replace(/\s*(?:for|with|as|inc(?:luding)?)\s+(?:the\s+)?(?:labou?r|parts?)(?:\s+(?:and|&|\+)\s+(?:labou?r|parts?))?\s*$/i, '').trim();
        if (job.length >= 3) { acts.push({ type: 'addjob', job: job, label: 'Add job: ' + job + ' (hours from the Brain + SOP)' }); return; }
        miss.push(c); return; }
      // 3 Dec 2026 (live, KC-1893): "the oil price is standard rate of 12 pounds ex vat per litre" set the LABOUR rate to £12/h
      // and took £1,000 off. A labour rate change must say labour / per hour, and never talks about litres, oil or fluids.
      if (/\b(per hour|an hour|p\/h|\/h|ph|hourly)\b/.test(lc) || (/\brate\b/.test(lc) && /\blabou?r\b/.test(lc))) if (!perLitre && !/\b(litres?|liters?|ltrs?|oil|coolant|fluid|antifreeze|adblue|per l|a l)\b|\/l\b/.test(lc)) { var r = mgQeNum(c); if (r > 0) { acts.push({ type: 'rate', rate: r, label: 'Labour rate £' + r.toFixed(2) + '/h on the hourly lines' }); return; } }
      // 2 Dec 2026 (live bug): "Logan approved quote (… J400001)" was read as "total £400,001" — job numbers,
      // regs and other letter+digit codes are never money, and an "approved quote" line is news, not a change.
      if (/\bapproved?\b/.test(lc) && !/£/.test(c)) { return; }
      var cm = c.replace(/\b(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]+\b/g, ' ');
      // 2 Dec 2026 (stress test): "brake grease should be £2", "make the brake grease £2", "pads cost £35",
      // "diagnostic should be 45" — a message that names ONE part or labour line and gives a price sets THAT line,
      // whatever the wording; only "total / bill / make it / the invoice" means the whole total. Two lines equally
      // named ("oil" = oil filter or engine oil) → not guessed, it's reported back so they can say which.
      var money = cm.match(/£\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:pounds?|quid|\+\s*vat|ex vat)|\b(?:to|at|=|be|is|cost|costs|price|of)\s*£?\s*(\d+(?:\.\d+)?)\s*$|^\D*?\s(\d+(?:\.\d+)?)\s*$/i);
      if (money && !/\b(total|bill|come to|comes to|overall|whole|invoice|quote|make it|everything)\b/.test(lc) && !/\d\s*(h|hrs?|hours?)\b|\brate\b|per hour|mileage|miles\b/.test(lc)) {
        var mv = parseFloat(money[1] || money[2] || money[3] || money[4]);
        var nw = mgQeWords(c.replace(/£?\s*\b\d+(?:\.\d+)?\b(?!.*\b\d)/, ' ').replace(/\b(amend|change|changed|pricing|price|prices|cost|costs|set|make|should|the|to|at|be|is|of|it|pounds?|quid|vat|ex|inc|plus)\b/ig, ' '));
        var hit2 = function (names) { return nw.filter(function (a) { return names.some(function (b) { return b === a || (a.length >= 4 && b.length >= 4 && (b.indexOf(a) === 0 || a.indexOf(b) === 0)); }); }).length; };
        var cand = [];
        (j.parts || []).forEach(function (p, i) { var n = hit2(mgQeWords(p.name)); if (n) cand.push({ kind: 'part', i: i, n: n, full: n === mgQeWords(p.name).length, name: p.name }); });
        mgSrt(j).forEach(function (l, i) { var n = hit2(mgQeWords(l.op)); if (n) cand.push({ kind: 'labour', i: i, n: n, full: n === mgQeWords(l.op).length, name: l.op }); });
        if (/\blabou?r\b/i.test(c)) cand = cand.filter(function (x) { return x.kind === 'labour'; });
        else if (/\bparts?\b/i.test(c) || partHint || fitted) cand = cand.filter(function (x) { return x.kind === 'part'; });   // "plus markup" = a part (3 Dec)
        if (cand.length && mv > 0) {
          var top = Math.max.apply(null, cand.map(function (x) { return x.n; }));
          var best2 = cand.filter(function (x) { return x.n === top; });
          if (best2.length > 1) { var fullOnes = best2.filter(function (x) { return x.full; }); if (fullOnes.length === 1) best2 = fullOnes; }
          if (best2.length > 1) { var pOnly = best2.filter(function (x) { return x.kind === 'part'; }); if (pOnly.length === 1 && best2.length === 2) best2 = pOnly; }
          if (best2.length === 1) {
            var b2 = best2[0];
            if (b2.kind === 'part') acts.push({ type: 'setpart', i: b2.i, cost: mv, label: 'Part "' + b2.name + '" → cost £' + mv.toFixed(2) + ' ex VAT (markup added)' });
            else acts.push({ type: 'setlab', i: b2.i, v: mv, label: 'Labour "' + b2.name + '" → £' + mv.toFixed(2) + ' ex VAT' });
            return;
          }
          miss.push(c + ' (which one: ' + best2.map(function (x) { return x.name; }).join(' / ') + '?)'); return;
        }
      }
      if (/\b(come to|comes to|total|bill|make it|should be|quote|price it|charge)\b/.test(lc) && !isNaN(mgQeNum(cm)) && !/\b(labour|part)\b.*\bto\b/.test(lc) && !/\d\s*(h|hrs?|hours?)\b/.test(lc)) {
        var val = mgQeNum(cm), inc = /\binc|including|with vat\b/.test(lc) && !/\b(plus|\+|ex|exc|excluding)\s*vat\b/.test(lc);
        acts.push({ type: 'target', ex: inc ? val / 1.2 : val, label: 'Bring the total to £' + (inc ? val / 1.2 : val).toFixed(2) + ' + VAT = £' + (inc ? val : val * 1.2).toFixed(2) + ' inc VAT (labour adjusted)' }); return; }
      // 2 Dec 2026 (Logan): change a job's hours — "clutch 3.5 hours", "clutch hours to 3.5", "make the clutch 3.5h"
      var hh = lc.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)\b/) || (/\bhours?\b/.test(lc) && lc.match(/\b(?:to|=)\s*(\d+(?:\.\d+)?)\s*$/));
      if (hh) {
        var hc = c.replace(hh[0], ' ').replace(/\b(reduce|increase|change|set|make|cut|can|could|should|be|is|at|to|amend|adjust|update|correct|put)\b/gi, ' ');
        // generic words ("replacement", "change", "service") never pick the line on their own
        var hcCore = hc.replace(/\b(replacement|replace|change|service|repair|refit|fit|fitting|removal|remove|and|kit|job|work)\b/gi, ' ');
        var lab = mgQuickFind(j, (mgQeWords(hcCore).length ? hcCore : hc) + ' labour').filter(function (x) { return x.kind === 'labour'; });
        // "add the camshaft carriers … the camshaft carriers can be 4 hours" — the hours are for the line being added now
        var hw = mgQeWords(hc), addAct = acts.filter(function (a) { return (a.type === 'addjob' || a.type === 'addlab') && hw.length &&
          hw.every(function (w) { return mgQeWords(a.job || a.op).some(function (b) { return b === w || (w.length >= 4 && b.length >= 4 && (b.indexOf(w) === 0 || w.indexOf(b) === 0)); }); }); })[0];
        if (addAct && !lab.length) { if (addAct.type === 'addlab') addAct.h = parseFloat(hh[1]); else addAct.hOverride = parseFloat(hh[1]);
          addAct.label = addAct.label.replace(/ \(hours from the Brain \+ SOP\)| — [\d.]+h$/, '') + ' — ' + parseFloat(hh[1]) + 'h' + (addAct.type === 'addjob' ? ' (parts from the Brain)' : ''); return; }
        // every key word said must be in the line ("timing belt" never lands on "…wet belt service")
        var core = mgQeWords(hcCore).filter(function (w) { return !/^(to|be|can|the|labou?r|hours?)$/.test(w); });
        if (lab.length === 1 && core.length > 1 && !core.every(function (w) { return mgQeWords(lab[0].name).some(function (b) { return b === w || (w.length >= 4 && b.length >= 4 && (b.indexOf(w) === 0 || w.indexOf(b) === 0)) || (w.length >= 5 && b.length >= 5 && mgEd(w, b) <= 1); }); })) lab = [];
        if (lab.length === 1) { acts.push({ type: 'hours', i: lab[0].i, h: parseFloat(hh[1]), label: 'Hours "' + lab[0].name + '" → ' + parseFloat(hh[1]) + 'h' }); return; }
        // 3 Dec 2026 (live, KC-1997): hours for a line the job doesn't have — say so and give the "add" reply
        if (!lab.length) { var ln = hc.replace(/\b(the|labou?r|for|of|on|hours?|h|from|\d+(?:\.\d+)?)\b/gi, ' ').replace(/\s+/g, ' ').trim();
          if (ln.length >= 3) { miss.push('there\'s no "' + ln + '" labour on this job — to add it send "add ' + parseFloat(hh[1]) + 'h ' + ln + '"'); return; } }
      }
      var sm = c.match(/^(.*?)\s+(?:to|at|=|for)\s*£?\s*(\d+(?:\.\d+)?)\s*(?:\+?\s*vat|ex vat)?$/i);
      // 2 Dec 2026 (live, Sudha): "amend the pricing of brake grease to £2" set the LABOUR "front brake pads…" to £2 —
      // only labour lines were looked at. Parts are checked too now; the better match wins (a tie goes to the part
      // unless the message says labour). A part's price given here is its COST — the markup goes on top (Logan).
      if (sm) {
        var pw = mgQeWords(sm[1].replace(/\b(amend|change|pricing|price|cost|set|make)\b/ig, ' ')), pBest = -1, pS = 0, lS = 0;
        var hitN = function (names) { return pw.filter(function (a) { return names.some(function (b) { return b === a || (a.length >= 4 && b.length >= 4 && (b.indexOf(a) === 0 || a.indexOf(b) === 0)); }); }).length; };
        (j.parts || []).forEach(function (p, i) { var n = hitN(mgQeWords(p.name)); if (n > pS) { pS = n; pBest = i; } });
        mgSrt(j).forEach(function (l) { var n = hitN(mgQeWords(l.op)); if (n > lS) lS = n; });
        if (pBest >= 0 && (pS > lS || (pS === lS && !/\blabou?r\b/i.test(c)))) {
          var pn = (j.parts[pBest].name || 'part');
          acts.push({ type: 'setpart', i: pBest, cost: parseFloat(sm[2]), label: 'Part "' + pn + '" → cost £' + parseFloat(sm[2]).toFixed(2) + ' ex VAT (markup added)' }); return; }
      }
      if (sm) {
        var words = mgQeWords(sm[1].replace(/\blabou?r\b/ig, '')), best = -1, bs = 0;
        if (partHint || fitted) words = [];   // "bulb to 15 plus markup" is the bulb PART, never the bulb-fitting labour line
        mgSrt(j).forEach(function (l, i) { var w = mgQeWords(l.op); var n = words.filter(function (a) { return w.some(function (b) { return b === a || (a.length >= 4 && b.length >= 4 && (b.indexOf(a) === 0 || a.indexOf(b) === 0)); }); }).length; if (n > bs) { bs = n; best = i; } });
        if (best >= 0) { acts.push({ type: 'setlab', i: best, v: parseFloat(sm[2]), label: 'Labour "' + mgSrt(j)[best].op + '" → £' + parseFloat(sm[2]).toFixed(2) + ' ex VAT' }); return; }
        // 3 Dec 2026 (Logan): "even if we didn't have it in the parts — add it". A price for a part that isn't on the job
        // adds it as a new part at that cost (markup added), instead of "couldn't work out the change".
        var nm = sm[1].replace(/\b(amend|change|pricing|price|cost|set|make|the|a|an|new|part|please|pls)\b/ig, ' ').replace(/\s+/g, ' ').trim();
        // only a real price: "X to 15" / "X = £15" / "plus markup" — never "called him at 3", "collected at 5"
        var priceLike = partHint || fitted || /£/.test(c) || /\s(?:to|=)\s*£?\s*\d/i.test(c);
        var notPart = /\b(called|rang|phoned|collected|picked|dropped|booked|arrived|left|came|ready|done|finished|him|her|them|they|customer|at)\b/i.test(nm);
        if (priceLike && !notPart && nm && !/\blabou?r\b/i.test(sm[1]) && /[a-z]{3,}/i.test(nm) && parseFloat(sm[2]) > 0) {
          acts.push({ type: 'addpart', name: mgCap(nm), cost: parseFloat(sm[2]), qty: 1, label: 'Add part: ' + nm + ' — cost £' + parseFloat(sm[2]).toFixed(2) + ' ex VAT (markup added) (it wasn\'t on the job)' }); return; }
      }
      miss.push(c);
     })(c0.replace(/\s*\bnomarkup\b\s*/gi, ' ').replace(/[\s,]+(?:price|cost)\s+(?:is|=)\s*(?=$|£|\d)/gi, ' ').replace(/\s+/g, ' ').trim());
     if (nmk0) acts.slice(n0).forEach(function (a) { if (a.type !== 'setpart' && a.type !== 'addpart') return;
       a.noMarkup = true; a.label = String(a.label || '').replace(/(?:cost )?£([\d.]+) ex VAT \(markup added\)/, '£$1 ex VAT, no markup (that\'s the selling price)'); });
    });
  // 3 Dec 2026 (Logan): "bulb £15 plus markup — both labour and the bulb, it's a fixed price" = the part price is the
  // WHOLE price, fitting included: the labour line for that part comes off.
  // 3 Dec 2026 (Logan): "no need for labour — it's a fixed cost of £20 for a bulb replacement". Same rule as the CRM
  // (1 Dec, brainFixBulbs): bulb supply & fit is ONE fixed line (SOP fixedPrices.bulbInc, £20 inc VAT each), the bulb part
  // stays for ordering but isn't charged again. Any change that touches a bulb with "fixed price" / "both labour and the bulb"
  // / "bulb replacement" sets that up, instead of cost + markup with the labour taken off.
  var bulbPart = (j.parts || []).some(function (p) { return p && MG_BULB_RX.test(String(p.name || '')) && !MG_BULB_NOT_RX.test(String(p.name || '')); });
  // 3 Dec 2026 (Logan: "it's still wrong — I've said just add bulb replacement"): a bulb is ALWAYS the fixed supply & fit
  // price — any change that names a bulb (a price, "add bulb replacement", "fixed price") sets the fixed line, never cost + markup
  if (/\bbulbs?\b/i.test(text) && !MG_BULB_NOT_RX.test(text) && (bulbPart || /\badd\b|replace|fixed|fit/i.test(text))) {
    acts = acts.filter(function (a) { return !((a.type === 'setpart' && MG_BULB_RX.test(((j.parts || [])[a.i] || {}).name || '')) || a.type === 'labset' || ((a.type === 'addpart' || a.type === 'addjob' || a.type === 'addlab') && MG_BULB_RX.test(a.name || a.job || a.op || '')) || (a.type === 'remove' && a.x && a.x.kind === 'labour' && MG_BULB_RX.test(a.x.name || ''))); });
    // 3 Dec 2026 (Logan): "it's just one bulb" — the number comes from the message (default 1), never from how many
    // bulb lines happen to be on the job. A job that already has the bulb line and gets "add …bulb" again is asked first.
    var bqm = mgBulbQty(text), had = mgSrt(j).filter(function (l) { return /^Bulb supply & fit/.test(l.op || ''); })[0];
    var hadQ = had ? (parseInt((String(had.op).match(/×(\d+)/) || [])[1], 10) || 1) : 0;
    if (had && /\badd\b/i.test(text) && !bqm.said) { miss.push('this job already has the bulb supply & fit line (' + hadQ + ' bulb' + (hadQ > 1 ? 's' : '') + '). Is this a SECOND bulb (another £' + mgBulbInc().toFixed(2) + ' inc VAT)? Reply "' + (mgKc(MG_R, j) || j.reg || 'KC') + ' ' + (hadQ + 1) + ' bulbs" to charge ' + (hadQ + 1) + ', or "' + (mgKc(MG_R, j) || j.reg || 'KC') + ' 1 bulb" to keep one'); }
    else { miss = miss.filter(function (x) { return !/\bbulbs?\b/i.test(x); }); acts.push({ type: 'bulbfix', q: bqm.q, label: 'Bulb supply & fit' + (bqm.q > 1 ? ' ×' + bqm.q : '') + ': fixed £' + (Math.round(bqm.q * mgBulbInc() / 1.2 * 100) / 100).toFixed(2) + ' ex VAT (£' + (bqm.q * mgBulbInc()).toFixed(2) + ' inc VAT) — bulb not charged again, no separate labour' }); }
    fitted = false;
  }
  if (fitted && acts.some(function (a) { return a.type === 'setpart' || a.type === 'addpart'; })) {
    acts.filter(function (a) { return a.type === 'setpart' || a.type === 'addpart'; }).forEach(function (a) {
      var p = a.type === 'addpart' ? { name: a.name } : (j.parts || [])[a.i]; if (!p) return;
      var words = String(p.name || p.desc || '').toLowerCase().split(/[^a-z]+/).filter(function (w) { return w.length >= 4; });
      var hit = 0;
      mgSrt(j).forEach(function (l, li) {
        var op = String(l.op || '').toLowerCase();
        if (words.some(function (w) { return op.indexOf(w) >= 0; }) && !acts.some(function (b) { return b.type === 'remove' && b.x && b.x.kind === 'labour' && b.x.i === li; })) {
          hit++; acts.push({ type: 'remove', x: { kind: 'labour', i: li, name: l.op || '' }, label: 'Remove labour: ' + (l.op || '') + ' (fitting included in the part price)' }); }
      });
      // 3 Dec 2026 (live): jobs whose labour is one lump (no lines) kept their labour silently — now it comes off;
      // with lines that don't name the part, Joseph says so instead of staying quiet
      if (!hit && !mgSrt(j).length && (parseFloat(j.labourCost) || 0) > 0 && !acts.some(function (b) { return b.type === 'labset'; }))
        acts.push({ type: 'labset', v: 0, label: 'Labour £' + (parseFloat(j.labourCost) || 0).toFixed(2) + ' ex VAT → £0 (fitting included in the part price)' });
      else if (!hit && mgSrt(j).length) miss.push('which labour line is the fitting for "' + (p.name || p.desc) + '"? (send "remove <labour line>")');
    });
  }
  return { own: own, acts: acts, crm: crm, miss: miss, notes: okNote };
}
// A job priced by the Brain + SOP, the same way Sarah and the estimator price it.
// → { op, h, labour, parts: [{name, cost}] } or { why }
function mgBrainJob(R, j, job) {
  if (R && (R.brainJobs || 0) >= 3) return { why: 'too many new jobs at once — try again in a minute' };
  if (R) R.brainJobs = (R.brainJobs || 0) + 1;
  var b = apSafe(function () { return apBrain({ customer_type: mgCustKey(j) === 'retail' ? (/trade|fleet|garage|dealer/i.test(j.custType || '') ? 'trade' : 'retail') : mgCustKey(j),
    vehicle: apBrainVeh(j), reg: j.reg || '', complaint: job }); }, null);
  var jobs = b && b.ok && b.data && Array.isArray(b.data.jobs) ? b.data.jobs.filter(function (x) { return x && x.tier !== 'BODY' && x.srt_hours > 0; }) : [];
  if (!jobs.length) return { why: 'the Brain couldn\'t price "' + job + '"' };
  var x = jobs[0];
  return { op: mgCap(x.job_label || job), h: Math.round(x.srt_hours * 100) / 100, labour: Math.round((x.labour_ex_vat || 0) * 100) / 100,
    parts: (x.parts_lines || []).filter(function (p) { return p && p.net > 0; }).map(function (p) { return { name: mgCap(p.part_label || p.part_normalised || 'Part'), cost: Math.round(p.net * 100) / 100 }; }) };
}
// Apply on a copy of the job; returns { job, before, after, extra: [labels] } or { why } when a person / the CRM must do it.
function mgIjApply(j, P, R, brainCache) {
  var x = JSON.parse(JSON.stringify(j)), r2 = function (n) { return Math.round(n * 100) / 100; }, extra = [];
  var before = parseFloat(x.quote) || parseFloat(x.finalEst) || 0;
  if (P.acts.length) {
    var dropDisc = P.own.some(function (a) { return a.k === 'discount'; });
    if (x.discount && parseFloat(x.discount.value) > 0 && !dropDisc) return { why: 'the job has a discount' };
    if (!(before > 0)) return { why: 'the job has no total yet' };
    // 3 Dec 2026 (live KC-1872): a job whose labour is one lump (old TechMan jobs: "Renew the timing belt kit: 12H", no lines)
    // got "add 0.5h battery replacement" → the CRM then put ALL the labour (£875) on the battery line and the timing belt
    // labour vanished from the invoice. The lump becomes its own line first.
    if (!mgSrt(x).length && (parseFloat(x.labourCost) || 0) > 0 && P.acts.some(function (a) { return a.type === 'addlab' || a.type === 'addjob'; }) && !P.acts.some(function (a) { return a.type === 'bulbfix' || a.type === 'fitted' || a.type === 'target'; })) {
      var lumpH = parseFloat(x.srtCharged) || parseFloat(x.srt) || 0, lumpOp = String(x.labourDesc || '').split(/[:\n]| @/)[0].trim() || String(x.work || 'Labour').slice(0, 60);
      x.srtLines = [lumpH > 0 ? { op: lumpOp, book: parseFloat(x.srt) || lumpH, charged: lumpH, by: 'kept from the job' } : { op: lumpOp, fixed: true, labour: parseFloat(x.labourCost), by: 'kept from the job' }];
    }
    var calc0 = mgRepriceTotal(x);
    var hrs0 = mgQeHrs(x), rate0 = hrs0 > 0 ? ((parseFloat(x.labourCost) || 0) - mgQeFixed(x)) / hrs0 : 70;
    var sync = function () { x.srt = r2(mgSrt(x).reduce(function (a, l) { return a + (parseFloat(l.book) || 0); }, 0)); x.srtCharged = r2(mgSrt(x).reduce(function (a, l) { return a + (parseFloat(l.charged) || 0); }, 0)); };
    // 3 Dec 2026 (live): "remove rocker shafts + arms … camshaft carriers to 4 hours" failed "labour line not found" —
    // the removals shifted the lines, so the hours change looked at the wrong index. Each change now holds on to its line.
    P.acts.forEach(function (a) {
      if (a.i == null) return;
      if (a.type === 'setpart') a._ref = (x.parts || [])[a.i]; else if (a.type === 'hours' || a.type === 'setlab') a._ref = mgSrt(x)[a.i];
    });
    // removals first, highest index first (same as the CRM)
    P.acts.filter(function (a) { return a.type === 'remove' && a.x.kind === 'part'; }).sort(function (a, b) { return b.x.i - a.x.i; }).forEach(function (a) { if (x.parts && x.parts[a.x.i]) x.parts.splice(a.x.i, 1); });
    P.acts.filter(function (a) { return a.type === 'remove' && a.x.kind === 'labour'; }).sort(function (a, b) { return b.x.i - a.x.i; }).forEach(function (a) {
      var l = mgSrt(x)[a.x.i]; if (!l) return;
      // the line's share of the hourly labour (the CRM divides by srtCharged; a job without it would lose all its labour)
      var hrsAll = parseFloat(x.srtCharged) || parseFloat(x.srt) || mgQeHrs(x) || 1;
      var share = l.labour != null ? (parseFloat(l.labour) || 0) : ((parseFloat(x.labourCost) || 0) - mgQeFixed(x)) * ((parseFloat(l.charged) || parseFloat(l.book) || 0) / hrsAll);
      x.srtLines.splice(a.x.i, 1); sync(); x.labourCost = Math.max(0, r2((parseFloat(x.labourCost) || 0) - share));
      if (!x.srtLines.length && x.labourCost < 0.01) { x.labourCost = 0; x.srt = 0; x.srtCharged = 0; }
    });
    for (var k = 0; k < P.acts.length; k++) {
      var a = P.acts[k];
      if (a._ref) { var ni = (a.type === 'setpart' ? (x.parts || []) : mgSrt(x)).indexOf(a._ref); if (ni < 0) continue; a = Object.assign({}, a, { i: ni }); }
      if (a.type === 'bulbfix') {
        var bq = 0;
        (x.parts || []).forEach(function (p) { if (p && MG_BULB_RX.test(String(p.name || '')) && !MG_BULB_NOT_RX.test(String(p.name || ''))) { p.inFixedPrice = true; p.inFixedWhy = 'In the £20 bulb supply & fit price'; bq += mgPartQty(p); } });
        bq = a.q > 0 ? a.q : 1;   // 3 Dec: the number said in the message (default ONE), not how many bulb lines are on the job
        // repeated messages left several identical bulb part lines (KC-1922 had 3) — keep as many as bulbs charged
        var seenB = 0; x.parts = (x.parts || []).filter(function (p) { if (!(p && p.inFixedPrice && MG_BULB_RX.test(String(p.name || '')))) return true; seenB++; return seenB <= bq; });
        var keepL = [], gone = 0;
        mgSrt(x).forEach(function (l) { if (MG_BULB_RX.test(String(l.op || '')) && !MG_BULB_NOT_RX.test(String(l.op || ''))) gone += l.fixed ? (parseFloat(l.labour) || 0) : (parseFloat(l.charged) || 0) * rate0; else keepL.push(l); });
        if (!mgSrt(x).length && (x.parts || []).every(function (p) { return !p || p.inFixedPrice; })) gone = parseFloat(x.labourCost) || 0;   // a bulb-only job: its one lump of labour IS the fitting
        var fx = r2(bq * mgBulbInc() / 1.2);
        x.srtLines = keepL.concat([{ op: 'Bulb supply & fit' + (bq > 1 ? ' ×' + bq : '') + ' (fixed price)', fixed: true, labour: fx, book: 0, charged: 0, by: 'Joseph', at: apTs() }]);
        x.labourCost = r2(Math.max(0, (parseFloat(x.labourCost) || 0) - gone) + fx); sync();
      }
      if (a.type === 'labset') { if (mgSrt(x).length) return { why: 'the job has labour lines — say which to remove' }; x.labourCost = r2(a.v); }
      if (a.type === 'rate') { var h = mgQeHrs(x); if (!(h > 0)) return { why: 'there are no hourly labour lines' }; x.labourCost = r2(mgQeFixed(x) + h * a.rate); }
      if (a.type === 'hours') {
        var l = mgSrt(x)[a.i]; if (!l) return { why: 'labour line not found' };
        if (!(a.h > 0 && a.h <= 40)) return { why: a.h + ' hours looks wrong' };
        // 2 Dec 2026 (Logan): "brakes 2 hours" on a line that was wrongly set to a fixed £ puts it back to hours at the job's rate
        if (l.fixed) {
          var fx = parseFloat(l.labour) || 0, rtf = mgQeHrs(x) > 0 ? ((parseFloat(x.labourCost) || 0) - mgQeFixed(x)) / mgQeHrs(x) : rate0;
          delete l.fixed; delete l.labour; delete l.priceManual; l.charged = a.h; if (!l.book) l.book = a.h;
          x.labourCost = r2((parseFloat(x.labourCost) || 0) - fx + a.h * rtf); sync();
          continue; }
        var oldH = parseFloat(l.charged) || parseFloat(l.book) || 0, rt = mgQeHrs(x) > 0 ? ((parseFloat(x.labourCost) || 0) - mgQeFixed(x)) / mgQeHrs(x) : rate0;
        l.charged = a.h; x.labourCost = r2((parseFloat(x.labourCost) || 0) + (a.h - oldH) * rt); sync();
      }
      if (a.type === 'addlab') {
        if (!(a.h > 0 && a.h <= 40)) return { why: a.h + ' hours looks wrong' };
        x.srtLines = mgSrt(x).concat([{ op: a.op, book: a.h, charged: a.h, by: 'Joseph (WhatsApp)', at: apTs() }]);
        x.labourCost = r2((parseFloat(x.labourCost) || 0) + a.h * rate0); sync();
      }
      if (a.type === 'addpart') {
        if (!(a.cost > 0 && a.cost <= 5000)) return { why: '£' + a.cost + ' for a part looks wrong' };
        x.parts = (x.parts || []).concat([Object.assign({ name: a.name, qty: a.qty, price1: a.cost, supplier1: '', chosenSupplier: 1, price: a.cost, addedBy: 'Joseph (WhatsApp)', addedAt: apTs() }, a.noMarkup ? { noMarkup: true } : {}, a.unit ? { unit: a.unit } : {})]);
      }
      if (a.type === 'addjob') {
        var bj = brainCache[a.job] || (brainCache[a.job] = mgBrainJob(R, x, a.job));
        if (bj.why) return { why: bj.why };
        if (a.hOverride > 0) bj = Object.assign({}, bj, { h: a.hOverride, labour: a.hOverride * rate0 });   // "can be 4 hours" (Logan)
        x.srtLines = mgSrt(x).concat([{ op: bj.op, book: bj.h, charged: bj.h, by: 'Joseph (Brain)', at: apTs() }]);
        x.labourCost = r2((parseFloat(x.labourCost) || 0) + (bj.labour > 0 ? bj.labour : bj.h * rate0)); sync();
        bj.parts.forEach(function (pp) { x.parts = (x.parts || []).concat([{ name: pp.name, qty: 1, price1: pp.cost, supplier1: '', chosenSupplier: 1, price: pp.cost, addedBy: 'Joseph (Brain)', addedAt: apTs() }]); });
        extra.push('  ' + bj.op + ': ' + bj.h + 'h, labour £' + (bj.labour > 0 ? bj.labour : bj.h * rate0).toFixed(2) + (bj.parts.length ? ' + parts ' + bj.parts.map(function (pp) { return pp.name + ' (cost £' + pp.cost.toFixed(2) + ')'; }).join(', ') : ''));
      }
      if (a.type === 'setqty') { var sq = (x.parts || [])[a.i]; if (!sq) return { why: 'part not found' }; sq.qty = a.q;
        if (sq.name && /[\d.]+\s*(l|litres?|ltrs?)\b/i.test(sq.name)) sq.name = sq.name.replace(/[\d.]+(\s*)(l|litres?|ltrs?)\b/i, a.q + '$1$2'); }   // "Engine oil — 5.5 L" → "… 9 L"
      if (a.type === 'setpart') {
        var sp = (x.parts || [])[a.i]; if (!sp) return { why: 'part not found' };
        if (!(a.cost > 0 && a.cost <= 5000)) return { why: '£' + a.cost + ' for a part looks wrong' };
        sp.price = a.cost; sp['price' + (parseInt(sp.chosenSupplier, 10) || 1)] = a.cost; delete sp.sellOverride; if (a.noMarkup) sp.noMarkup = true;
      }
      if (a.type === 'setlab') {
        var sl = mgSrt(x)[a.i]; if (!sl) return { why: 'labour line not found' }; if (sl.noVat) return { why: 'that line is the MOT fee' };
        var rate = mgQeHrs(x) > 0 ? ((parseFloat(x.labourCost) || 0) - mgQeFixed(x)) / mgQeHrs(x) : rate0;
        var old = sl.labour != null ? (parseFloat(sl.labour) || 0) : (parseFloat(sl.charged) || parseFloat(sl.book) || 0) * rate;
        sl.fixed = true; sl.labour = a.v; sl.charged = 0; sl.priceManual = true;
        x.labourCost = r2((parseFloat(x.labourCost) || 0) - old + a.v); sync();
      }
    }
    // new total = old total + (what the change does to the CRM's own price) — keeps any hand-set total as it was
    var quote = r2(before + (mgRepriceTotal(x) - calc0));
    // 3 Dec 2026 (Logan: "why are discounts happening"): when the total doesn't match the lines, the invoice shows an
    // "Agreed price adjustment" / "Discount" line for the gap. Joseph now says so in his reply, and how to drop it.
    var gapNow = r2(quote - mgRepriceTotal(x));
    if (Math.abs(gapNow) > 1 && !P.acts.some(function (a2) { return a2.type === 'target'; }) && !P.own.some(function (a2) { return a2.k === '__noadj'; }))
      extra.push('  ⚠ The total is £' + Math.abs(gapNow).toFixed(2) + (gapNow > 0 ? ' MORE' : ' LESS') + ' than the lines add up to, so the invoice shows an "' + (gapNow > 0 ? 'Agreed price adjustment' : 'Discount') + '" line. Reply "' + (mgKc(R, j) || mgReg(j)) + ' remove adjustment" to make the total the lines.');
    var tg = P.acts.filter(function (a2) { return a2.type === 'target'; })[0];
    if (tg) {
      var vat = x.vatExempt ? 1 : 1.2, want = (parseFloat(x.labourCost) || 0) + (tg.ex - quote / vat);
      if (want < 0) return { why: 'the parts alone come to more than that' };
      var hrs = mgQeHrs(x), fx = mgQeFixed(x);
      if (!(hrs > 0 && want >= fx)) { var f = fx > 0 ? want / fx : 0; mgSrt(x).forEach(function (l2) { if (l2.fixed && !l2.noVat) l2.labour = r2((parseFloat(l2.labour) || 0) * f); }); }
      quote = r2(quote + (want - (parseFloat(x.labourCost) || 0)) * vat); x.labourCost = r2(want);
    }
    x.quote = quote;
    if (!(x.quote > 0) || x.quote > before * 5 || (x.quote < before * 0.2 && !P.acts.some(function (a) { return a.type === 'bulbfix'; }))) return { why: 'the new total (£' + x.quote.toFixed(2) + ') looks wrong' };
  }
  var hadDisc = x.discount && parseFloat(x.discount.value) > 0, noAdj = false;
  P.own.forEach(function (a) {
    if (a.k === 'discount') { x.discount = null; return; }
    if (a.k === '__noadj') { noAdj = true; return; }
    if (a.k === '__rename') { var rl = mgSrt(x)[a.v.i]; if (rl) { var was = rl.op; rl.op = a.v.to; if (x.brainAI && x.brainAI.jobs) x.brainAI.jobs.forEach(function (b) { if (b && b.job_label === was) b.job_label = a.v.to; }); x.labourDesc = String(x.labourDesc || '').split(was).join(a.v.to); } return; }
    if (a.k === 'invNote') x.invNote = (x.invNote ? x.invNote + '\n' : '') + a.v;
    else if (a.k === 'custPO') { x.custPO = a.v; if (!/\bPO\b/i.test(x.invNote || '')) x.invNote = 'Your PO: ' + a.v + (x.invNote ? '\n' + x.invNote : ''); }
    else x[a.k] = a.v;
  });
  if (hadDisc && !x.discount) x.quote = r2(mgRepriceTotal(x));   // the discount came off → total without it
  if (noAdj) x.quote = r2(mgRepriceTotal(x));                     // no adjustment → the total is what the lines add up to
  return { job: x, before: before, after: parseFloat(x.quote) || before, extra: extra };
}

// 3 Dec 2026 (Logan: "more active listener"): the whole job as it will be invoiced — every labour line, every part, the total —
// so a read-back / receipt shows exactly what the customer gets.
function mgLinesText(x) {
  var r2 = function (n) { return Math.round(n * 100) / 100; }, L = mgSrt(x), hrs = mgQeHrs(x), fx = mgQeFixed(x);
  var rate = hrs > 0 ? ((parseFloat(x.labourCost) || 0) - fx) / hrs : 0, out = [];
  L.forEach(function (l) { var h = parseFloat(l.charged) || parseFloat(l.book) || 0, v = l.fixed ? (parseFloat(l.labour) || 0) : h * rate;
    out.push('🔧 ' + l.op + (l.fixed ? '' : ' — ' + h + 'h') + ' £' + r2(v).toFixed(2)); });
  if (!L.length && (parseFloat(x.labourCost) || 0) > 0) out.push('🔧 Labour (one lump) £' + r2(+x.labourCost).toFixed(2));
  (x.parts || []).forEach(function (p) { if (!p || p.inFixedPrice) return; var c = mgPartCost(p), q = mgPartQty(p), s = mgMarkup(c, p, x) * q; if (!(s > 0)) return;
    out.push('📦 ' + (p.name || 'Part') + (q !== 1 ? ' ×' + q : '') + ' £' + r2(s).toFixed(2)); });
  var lines = r2(mgRepriceTotal(x)), q0 = r2(parseFloat(x.quote) || 0);
  out.push('Total £' + lines.toFixed(2) + ' inc VAT' + (q0 > 0 && Math.abs(q0 - lines) > 1 ? ' (the job says £' + q0.toFixed(2) + ' — the invoice shows the £' + Math.abs(q0 - lines).toFixed(2) + ' gap as an adjustment line)' : ''));
  return out.join('\n');
}
// 3 Dec 2026 (Logan: "checks his own work"): before saving, Joseph re-reads the job — nothing put on twice, nothing taken off
// that wasn't asked for, no line with no hours and no price. Returns what's wrong, or ''.
function mgSelfCheck(before, after, P) {
  var nm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
  var bp = (before.parts || []).map(function (p) { return nm(p && p.name); }), ap = (after.parts || []).map(function (p) { return nm(p && p.name); });
  var bl = mgSrt(before).map(function (l) { return nm(l.op); }), al = mgSrt(after).map(function (l) { return nm(l.op); });
  var asked = (P.acts || []).filter(function (a) { return a.type === 'remove'; }).map(function (a) { return nm(a.x && a.x.name); });
  // 4 Dec 2026 (live, KC-3033 "oil 10L"): a quantity change renames "Engine oil — 5.8 L" to "… 10 L" — that's not a removal
  (P.acts || []).forEach(function (a) { if (a.type === 'setqty') asked.push(nm(((before.parts || [])[a.i] || {}).name)); });
  var renamed = (P.own || []).some(function (a) { return a.k === '__rename'; });
  var dupP = ap.filter(function (n, i) { return n && ap.indexOf(n) !== i && bp.filter(function (b) { return b === n; }).length < ap.filter(function (b) { return b === n; }).length; });
  if (dupP.length) return 'that would put "' + dupP[0] + '" on twice — it\'s already on the job';
  var dupL = al.filter(function (n, i) { return n && al.indexOf(n) !== i && bl.filter(function (b) { return b === n; }).length < al.filter(function (b) { return b === n; }).length; });
  if (dupL.length) return 'that would put the labour "' + dupL[0] + '" on twice — it\'s already on the job';
  var goneP = bp.filter(function (n) { return n && ap.indexOf(n) < 0 && !asked.some(function (a) { return a && (a === n || n.indexOf(a) >= 0 || a.indexOf(n) >= 0); }); });
  if (goneP.length) return 'that would also take the part "' + goneP[0] + '" off, which you didn\'t ask for';
  if (!renamed) { var goneL = bl.filter(function (n) { return n && al.indexOf(n) < 0 && !asked.some(function (a) { return a && (a === n || n.indexOf(a) >= 0 || a.indexOf(n) >= 0); }); });
    if (goneL.length) return 'that would also take the labour "' + goneL[0] + '" off, which you didn\'t ask for'; }
  var empty = mgSrt(after).filter(function (l) { return !l.fixed && !(parseFloat(l.charged) || parseFloat(l.book)); })[0];
  if (empty && mgSrt(before).indexOf(empty) < 0 && bl.indexOf(nm(empty.op)) < 0) return 'the labour "' + empty.op + '" would go on with no hours';
  return '';
}
// 3 Dec 2026 (Logan): "CONFIRM KC-1963" on its own applies the change Joseph read back and held — no need to resend it.
function mgConfirmHeld(R, jobs, live) {
  var people = (R.staff || []).filter(function (s) { return s && s.wa && (MG_IJ_TRUSTED.indexOf(String(s.name || '').toLowerCase()) >= 0 || s === R.logan); });
  people.forEach(function (p) {
    ((R.inbox.Joseph || {})[p.wa] || []).forEach(function (m) {
      var txt = String(m.text || '').trim();
      // 3 Dec 2026 (Logan: "I just want to say yes or no"): a plain yes / no answers the read-back Joseph sent LAST to this person
      var plainYes = /^(?:yes|yeah|yep|yup|ok|okay|go|go ahead|do it|correct|confirm(?:ed)?|that'?s right|right|sure)\b[\s.!👍]*$/i.test(txt) || /^👍$/.test(txt);
      var plainNo = /^(?:no|nope|nah|don'?t|leave it|cancel|stop|wrong)\b[\s.!]*$/i.test(txt);
      var sayConfirm = /^\s*(?:yes\s+)?confirm(?:ed)?\b/i.test(txt);
      if (m.used || !(plainYes || plainNo || sayConfirm)) return;
      if ((plainYes || plainNo) && !sayConfirm) {
        // only when Joseph's last message to them was a read-back still waiting (not a sign-off or a chase)
        var lastSent = mgSentTo(R, p.wa).slice(-1)[0];
        var lt = String(lastSent && lastSent.text || '');
        // the last thing Joseph said was a read-back, or a receipt for one (two read-backs, one answered) — never a sign-off ask
        if (!lastSent || /to approve|sign-?off/i.test(lt) || !(/held for your OK/.test(lt) || /(invoice|estimate) changed|left .* as it was/.test(lt))) return;
      }
      var who = p === R.logan ? ['logan', 'logkith'] : [String(p.name).toLowerCase()];
      var held = [];
      (jobs || []).forEach(function (j) { (j.accountsNotes || []).forEach(function (n, i) {
        if (n && !n.done && /^held for your OK/.test(n.serverSkip || '') && who.indexOf(String(n.by || '').toLowerCase()) >= 0) held.push({ j: j, n: n, i: i }); }); });
      var named = mgKcJobs(R, m.text).map(function (j) { return j.id; });
      var regs = (String(m.text).toUpperCase().match(/\b[A-Z]{2}\d{2}\s?[A-Z]{3}\b/g) || []).map(function (r) { return r.replace(/\s/g, ''); });
      var pick = held.filter(function (h) { return named.indexOf(h.j.id) >= 0 || regs.indexOf(mgReg(h.j)) >= 0; });
      if (!pick.length && !named.length && !regs.length && held.length === 1) pick = held;
      if (!pick.length && !named.length && !regs.length && held.length > 1) {   // plain yes/no → the read-back Joseph sent last
        var heldIds = held.map(function (h) { return h.j.id; });
        var ls = mgSentTo(R, p.wa).filter(function (x) { return /held for your OK/.test(String(x.text || '')) && heldIds.indexOf(x.jobId) >= 0; }).slice(-1)[0];
        if (ls) pick = held.filter(function (h) { return h.j.id === ls.jobId; }).slice(-1);
      }
      if (plainNo && pick.length) {
        m.used = true; R.usedMsgs[p.wa + ':' + m.t] = R.now;
        pick.forEach(function (h) { h.n.done = true; h.n.cancelled = true; h.n.serverSkip = 'cancelled by ' + p.name;
          if (live) apSafe(function () { apCasJob(h.j.id, function (x) { var q = (x.accountsNotes || [])[h.i]; if (!q || q.at !== h.n.at) return null; q.done = true; q.cancelled = true; q.serverSkip = 'cancelled by ' + p.name; return x; }); }); });
        R.sayNow(p, '👍 OK — left ' + pick.map(function (h) { return mgKc(R, h.j) || mgReg(h.j); }).join(', ') + ' as it was. Nothing changed.', pick[0].j, 'Joseph');
        return;
      }
      m.used = true; R.usedMsgs[p.wa + ':' + m.t] = R.now;
      if (!pick.length) { R.sayNow(p, held.length ? '✋ Which one? Reply CONFIRM with the job number: ' + held.map(function (h) { return mgKc(R, h.j) || mgReg(h.j); }).join(' · ') : '✋ There\'s nothing waiting for CONFIRM.', null, 'Joseph'); return; }
      pick.forEach(function (h) {
        h.n.confirmed = true; delete h.n.serverSkip;
        if (live) apSafe(function () { apCasJob(h.j.id, function (x) { var q = (x.accountsNotes || [])[h.i]; if (!q || q.at !== h.n.at) return null; q.confirmed = true; delete q.serverSkip; return x; }); });
      });
    });
  });
}
function mgInvoiceServer(R, jobs, live) {
  apSafe(function () { mgConfirmHeld(R, jobs, live); });
  (jobs || []).forEach(function (j) {
    (j.accountsNotes || []).forEach(function (n, i) {
      if (!n || n.done || n.autoAt || n.serverSkip || MG_IJ_TRUSTED.indexOf(String(n.by || '').toLowerCase()) < 0) return;
      var text = String(n.text || '').replace(/^\s*(please\s+)?(amend|change|fix|update|edit)\s+(the\s+)?invoices?\s*(for\s+[A-Z0-9 ]{4,9})?\s*[:\-—,]?\s*/i, '')
        .replace(new RegExp('\\b' + String(j.reg || '#').replace(/[^A-Za-z0-9]/g, '').split('').join('\\s*') + '\\b', 'i'), '').trim();
      // 3 Dec 2026 (Logan: "make him AI smarter"): the AI first turns the message into plain commands using the job's own line
      // names; the same rules then make the change (and every guard — CONFIRM hold, sanity checks — still applies).
      // No AI / an error → the message is read as it was sent.
      var AI = mgIjAi(R, j, text, n), P = null;
      if (AI && AI.cmds) { P = mgIjParse(j, AI.cmds); if (!P.own.length && !P.acts.length && !P.miss.length) P = null; }
      if (AI && AI.ask && (!P || (!P.own.length && !P.acts.length))) P = { own: [], acts: [], crm: [], miss: [AI.ask], notes: [] };
      if (!P) P = mgIjParse(j, text);
      // 3 Dec 2026 (live KC-1963): "add oil, 10 litres at 12 per litre" went on as 1 L. Engine oil added by message is in
      // LITRES from the message, at the oil price per litre; no litres given → asked, not guessed.
      P.acts.forEach(function (a) {
        if (a.type !== 'addpart' || !/\boil\b/i.test(a.name || '') || /filter|pump|seal|cooler|pipe|cap\b|sump|gasket|change|service|gear|atf|steering|brake|hydraulic/i.test(a.name || '')) return;
        var Lm = String(n.text || text).match(/(\d+(?:\.\d+)?)\s*(?:l|ltrs?|litres?|liters?)\b/i), L = Lm ? parseFloat(Lm[1]) : 0;
        if (!(L > 0 && L <= 15)) { a.type = 'skip'; P.miss.push('how many litres of engine oil? e.g. "' + (j.reg || 'KC-…') + ' add engine oil 5.5 litres"'); return; }
        var o = mgOilPerLitre();
        a.name = 'Engine oil \u2014 ' + L + ' L'; a.qty = L; a.unit = 'L'; a.cost = o; a.noMarkup = undefined;
        a.label = 'Add part: engine oil \u2014 ' + L + ' L at \u00a3' + o.toFixed(2) + '/L ex VAT';
      });
      P.acts = P.acts.filter(function (a) { return a.type !== 'skip'; });
      var bc = {}, res = (P.crm.length || (!P.own.length && !P.acts.length)) ? null : mgIjApply(j, P, R, bc);
      // 3 Dec 2026 (Logan: "make sure this never happens"): a change that REMOVES parts or labour and takes a lot off
      // (over £250 inc VAT, or over a quarter of the total) is held until it's sent again with CONFIRM — so a wrong match
      // can never quietly strip an invoice again.
      // 3 Dec 2026 (live, KC-1893): a £12 "rate" took £1,000 off — ANY change that takes a lot off, and any labour rate change,
      // is held the same way.
      if (res && !res.why) { var sc = mgSelfCheck(j, res.job, P); if (sc) res = { why: 'I stopped before saving — ' + sc + '. Nothing has been changed. Send it again worded differently, or tell me exactly which line' }; }
      var confirmed = n.confirmed || /\bconfirm(ed)?\b/i.test(String(n.text || '') + ' ' + String(n.said || ''));
      if (res && !res.why && !confirmed) {
        var drop = (+res.before || 0) - (+res.after || 0), rateCh = P.acts.some(function (a) { return a.type === 'rate'; });
        // 3 Dec 2026 (Logan: "read back, then act"): big changes — £200+ off (£150+ when lines are removed) or £500+ added — are read back first
        var removes = P.acts.some(function (a) { return a.type === 'remove'; });
        var tgt = P.acts.some(function (a) { return a.type === 'target'; });   // a total they named is what they asked for
        if (rateCh || (removes && drop >= 150) || (!tgt && (drop >= 200 || -drop >= 500)) || drop > Math.max(250, 0.25 * (+res.before || 0))) {
          var gone = P.acts.map(function (a) { return a.type === 'remove' ? a.x.name : a.label; });
          res = { why: 'held for your OK — this ' + (drop > 0 ? 'takes £' + drop.toFixed(2) + ' inc VAT off' : drop < 0 ? 'adds £' + (-drop).toFixed(2) + ' inc VAT' : 'changes the total') + ' (£' + (+res.before).toFixed(2) + ' → £' + (+res.after).toFixed(2) + '): ' + gone.join(', ') +
            '.\n\nThe invoice would be:\n' + mgLinesText(res.job) + '\n\nReply YES to do it, or NO to leave it', preview: true };
        }
      }
      if (!res || res.why) {                                  // the CRM (or a person) does this one
        if (!live) return;
        var why = res && res.why ? res.why : '';
        // not understood → Joseph says so now (mgInvoiceNews sends "couldn't work out" + examples); left for "Use this"
        if (!why) { apSafe(function () { apCasJob(j.id, function (x) { var m = (x.accountsNotes || [])[i]; if (!m || m.done || m.autoAt || m.at !== n.at) return null; m.autoAt = apTs(); m.result = { done: [], miss: (P.miss || []).length ? P.miss : [text] }; return x; }); });
          n.autoAt = apTs(); n.result = { done: [], miss: (P.miss || []).length ? P.miss : [text] }; return; }
        apSafe(function () { apCasJob(j.id, function (x) { var m = (x.accountsNotes || [])[i]; if (!m || m.done || m.autoAt || m.at !== n.at) return null; m.serverSkip = why; return x; }); });
        if (why) { var p = R.staff.filter(function (s) { return String(s.name).toLowerCase() === String(n.by).toLowerCase() || (/^logkith$/i.test(n.by) && s === R.logan); })[0];
          if (p && p.wa && /^held for your OK/.test(why)) { R.sayNow(p, '✋ ' + mgVehLine(j) + ' — "' + apOneLine(n.text, 100) + '": ' + why + '. Nothing has been changed yet.', j, 'Joseph'); return; }
          if (p && p.wa) R.sayNow(p, '🧾 ' + mgVehLine(j) + ' — "' + apOneLine(n.text, 100) + '": ' + why + ', so I\'ve left it for you. Open the job and press "Use this" under "Ask Joseph to change the invoice": ' + MG_CRM_URL + encodeURIComponent(j.id), j, 'Joseph'); }
        return;
      }
      var done = P.own.map(function (a) { return a.label; }).concat(P.acts.map(function (a) { return a.label; })).concat(res.extra || []);
      if (!live) { mgAct(R, 'note', j, n.by, '(test) Joseph would change the invoice: ' + done.join(' · ')); return; }
      var saved = apSafe(function () { return apCasJob(j.id, function (x) {
        var m = (x.accountsNotes || [])[i]; if (!m || m.done || m.autoAt || m.at !== n.at) return null;
        var y = mgIjApply(x, P, R, bc); if (!y || y.why) return null;
        y = y.job; var m2 = y.accountsNotes[i];
        // 2 Dec 2026 (Logan: "can we not just say undo"): keep what the job looked like before, so "undo" puts it back
        var prev = {}; MG_UNDO_KEYS.forEach(function (k) { prev[k] = x[k] === undefined ? null : JSON.parse(JSON.stringify(x[k])); });
        y.ijUndo = { at: Date.now(), by: n.by, what: done.join(' · '), before: res.before, after: res.after, prev: prev };
        m2.autoAt = apTs(); m2.done = true; m2.doneAt = apTs(); m2.doneBy = 'Joseph (auto, no CRM needed)'; m2.how = 'auto';
        m2.result = { done: done.concat((P.notes || []).map(function (t) { return 'ℹ️ ' + t; })), miss: P.miss, before: res.before, after: res.after };
        // 2 Dec 2026: before accounts it's the estimate / quote that changes; in accounts, the invoice
        if (MG_INV_STAGES.indexOf(x.stage) >= 0) y.invoicePdfStale = true; else { m2.kind = 'estimate'; y.estChangedAt = Date.now(); }
        y.log = (y.log || []).concat([{ t: apTs(), s: '🧭 Joseph changed the ' + (m2.kind === 'estimate' ? 'estimate' : 'invoice') + ' for ' + n.by + ' (WhatsApp): ' + done.join(' · ') + (res.after !== res.before ? ' · total £' + res.before.toFixed(2) + ' → £' + res.after.toFixed(2) : '') }]);
        return y;
      }); }, null);
      if (saved) { j.accountsNotes = saved.accountsNotes; mgAct(R, 'invoice', j, n.by, 'Changed the invoice (no CRM needed): ' + done.join(' · ')); }
    });
  });
}

/* ----------------------------------------- fast answers (1 Dec 2026, Logan: "within a minute") */
// Called by the relay (kith-relay.gs) the moment a WhatsApp from a staff number is saved.
// Same "running" marker as autopilotRun, so the two never run at once.
function mgFastReply(from) {
  var n = String(from || '').replace(/\D/g, '');
  var cache = CacheService.getScriptCache(), nums = String(cache.get('mg-staff-nums') || '').split(',');
  if (!n || nums.indexOf(n) < 0) return { skipped: 'not staff' };
  if (String(apProp('MG_FAST', 'on')).toLowerCase() === 'off') return { skipped: 'off' };
  // 2 Dec 2026 (Logan: "Joseph takes forever"): the minute run often takes 50–100 s (Sarah's AI replies first),
  // so a staff message that lands mid-run was skipped here and waited for the NEXT run. Now it leaves a flag and
  // the running autopilot answers it as soon as it can (kith-autopilot.gs autopilotRun).
  if (cache.get('ap-running')) { cache.put('mg-fast-pending', String(Date.now()), 600); return { skipped: 'a run is going — it answers this as soon as it can' }; }
  var mine = 'fast' + Date.now() + Math.random();
  cache.put('ap-running', mine, 120);
  var out = { notes: [], sent: 0, failed: 0 };
  try {
    var now = Date.now();
    if (typeof _apCal !== 'undefined') _apCal = null;
    if (typeof _apLastIn !== 'undefined') _apLastIn = null;
    mgrStep(out, now, true);
    if (apOn('AP_SEND')) apStepSend(out, now);
  } catch (e) { out.notes.push('fast: ' + String(e && e.message || e)); }
  finally { if (cache.get('ap-running') === mine) cache.remove('ap-running'); }
  return out;
}



/* ------------------------------ Check-in tidy, via Joseph (1 Dec 2026, Logan) */
// 71 cars were sitting in Vehicle check-in (old TechMan jobs), so the mechanics' app listed
// cars that left long ago. Joseph sends Logan the old check-in cars 10 at a time, lettered A–J:
//   "all gone" · "A C here, rest gone" · "B lost" · "all here"
// gone → Work complete (Sudha invoices it; no "car ready" message to the customer — old jobs)
// here → stays in check-in and is never asked about again · lost → Lost.
// Only cars that were already in check-in before 2 Dec 2026. Nothing new ever gets asked.
var CI_START = Date.parse('2026-12-01T23:30:00Z'), CI_BEFORE = Date.parse('2026-12-02T00:00:00Z'), CI_BATCH = 10, CI_LETTERS = 'ABCDEFGHIJ', CI_REMIND_H = 20;
function ciCar(j) { return j && j.stage === 'checkin' && !/^stock$/i.test(String(j.reg || '').replace(/\s+/g, '')) && !/consumables/i.test(String(j.name || '')); }
function ciTodo(R, jobs, st) {
  return (jobs || []).filter(function (j) { var s = mgStageSince(j); return ciCar(j) && !j.onSiteConfirmedAt && !st.done[j.id] && (!s || s < CI_BEFORE || (st.redo && st.redo[j.id])); })
    .sort(function (a, b) { return mgStageSince(a) - mgStageSince(b) || String(a.id).localeCompare(String(b.id)); });
}
// Logan's words → { A: 'here', B: 'gone', … } for the letters in this batch
// 2 Dec 2026 (live bug): Logan replied "Job is done and complete" to a different message and all 10 cars were
// moved to Work complete. A check-in answer may now ONLY use check-in words — anything else isn't one.
var CI_WORDS = ('a b c d e f g h i j and but except apart from not the rest all others other everything else are is were was ' +
  'still here gone left lost collected picked up done finished out went keep kept staying on site onsite in garage cancelled ' +
  'canceled cancel no show coming these those they them both none of yes ok all\'s its it\'s car cars').split(' ');
function ciIsAnswer(text) {
  var w = String(text || '').toLowerCase().replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(Boolean);
  // stress test 2 Dec: a bare "done", "ok" or "yes" must never clear a whole batch — it has to name letters or all / rest
  return w.length > 0 && w.length <= 20 && w.every(function (x) { return CI_WORDS.indexOf(x) >= 0; }) &&
    (w.some(function (x) { return /^([a-j]|all|rest|others|everything|none|both)$/.test(x); }) || (w.length === 1 && /^(gone|here|lost)$/.test(w[0])));
}
function ciParse(text, letters) {
  if (!ciIsAnswer(text)) return null;
  var t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  var word = function (c) { return /\b(lost|cancel+ed|cancel|not coming|no show)\b/.test(c) ? 'lost' : /\b(here|still here|on site|onsite|in the garage|still in|staying|keep)\b/.test(c) ? 'here' : /\b(gone|left|collected|picked up|done|finished|out|went)\b/.test(c) ? 'gone' : ''; };
  if (!word(t)) return null;
  var res = {}, rest = '';
  // clauses: "a c here, rest gone" / "all gone except b" / "b lost"
  String(text).toLowerCase().split(/[,;\n.]+|\band\b|\bbut\b/).forEach(function (c) {
    c = ' ' + c.replace(/[^a-z0-9]+/g, ' ') + ' ';
    var ex = c.split(/\bexcept\b|\bapart from\b|\bnot\b/);
    var w = word(ex[0]) || word(c); if (!w) return;
    var picked = function (part) { return (part.match(/\b[a-j]\b/g) || []).map(function (x) { return x.toUpperCase(); }).filter(function (x) { return letters.indexOf(x) >= 0; }); };
    var main = picked(ex[0].replace(/\b(all|rest|others|other|everything|else|the)\b/g, ' '));
    var other = (ex.length > 1 && word(ex.slice(1).join(' '))) || (w === 'here' ? 'gone' : 'here');
    if (/\b(all|rest|others|everything|every)\b/.test(ex[0])) rest = w;
    main.forEach(function (x) { res[x] = w; });
    if (ex.length > 1) picked(ex.slice(1).join(' ')).forEach(function (x) { res[x] = other; });
  });
  if (!Object.keys(res).length && !rest) { var w0 = word(t); if (w0) rest = w0; }   // "gone" on its own = all of them
  letters.split('').forEach(function (x) { if (!res[x] && rest) res[x] = rest; });
  return res;
}
function ciLine(j) {
  var v = [j.make, j.model].filter(Boolean).join(' ');
  // 4 Dec 2026 (Logan: "I need job numbers"): the KC number leads, the old TechMan number is gone
  var kc = apSafe(function () { return mgKc(MG_R, j); }, '');
  return (kc ? kc + ' · ' : '') + mgReg(j) + (v ? ' ' + v : '') + (j.name ? ' · ' + apOneLine(j.name, 30) : '');
}
function ciStep(R, jobs, cfg, live) {
  var L = R.logan; if (!L || !L.wa || R.now < CI_START || R.now > Date.parse('2026-12-20T00:00:00Z')) return;
  var st = R.ciTidy = mgCopy(cfg.ciTidy, { open: null, done: {}, counts: { here: 0, gone: 0, lost: 0 }, handled: 0 });
  st.done = st.done || {}; st.counts = st.counts || { here: 0, gone: 0, lost: 0 };
  var head = '';
  // 0. "undo" → the last batch Logan answered goes back to check-in and is asked again (2 Dec 2026)
  var undoMsg = (R.inbox.Joseph[L.wa] || []).concat(R.inbox.Aisha[L.wa] || []).filter(function (m) {
    return !m.used && m.t > (st.undoneAt || 0) && m.t > R.now - 24 * 3600e3 && /^\s*undo\b/i.test(m.text); })[0];
  if (undoMsg) {
    undoMsg.used = true; st.undoneAt = undoMsg.t;
    var tidy = function (x) { var h = (x.stageHistory || []).slice(-1)[0]; return h && /check-in tidy/.test(h.by || '') && (x.stage === 'done' || x.stage === 'lost') ? h.at : 0; };
    var last = Math.max.apply(null, [0].concat(jobs.map(tidy)));
    var back = last ? jobs.filter(function (x) { var a = tidy(x); return a && a >= last - 5 * 60e3; }) : [];
    back.forEach(function (j) {
      delete st.done[j.id]; (st.redo = st.redo || {})[j.id] = 1;
      if (live) apSafe(function () { apCasJob(j.id, function (x) {
        if (!tidy(x)) return x;
        var t = Date.now(), l = x.stageHistory[x.stageHistory.length - 1]; if (l && !l.left) l.left = t;
        x.stageHistory.push({ stage: 'checkin', at: t, by: 'Joseph (AI manager) — Logan: undo check-in tidy' });
        x.stage = 'checkin'; x.stageAt = t;
        x.log = (x.log || []).concat([{ t: apTs(), s: '↩️ Back to check-in — Logan undid the check-in tidy answer' }]);
        return x; }); });
      j.stage = 'checkin';
    });
    st.open = null;
    R.sayNow(L, back.length ? '↩️ Undone — ' + back.length + ' cars back in check-in: ' + back.map(mgReg).join(', ') + '. I\'ll ask about them again.' :
      '↩️ Nothing to undo — no check-in tidy answer in the last day.', null, 'Joseph');
  }
  // 1. Logan's answer to the open batch
  if (st.open) {
    var mine = (R.inbox.Joseph[L.wa] || []).concat(R.inbox.Aisha[L.wa] || []).filter(function (m) { return !m.used && m.t > st.open.sentAt && m.t > (st.handled || 0); }).sort(function (a, b) { return a.t - b.t; });
    var batch = st.open, letters = Object.keys(batch.ids).join(''), ans = null, msg = null;
    mine.forEach(function (m) { if (ans) return; var r = ciParse(m.text, letters); if (r && Object.keys(r).length) { ans = r; msg = m; } });
    if (ans) {
      msg.used = true; st.handled = msg.t;
      var n = { here: 0, gone: 0, lost: 0 }, left = [];
      Object.keys(batch.ids).forEach(function (x) {
        var id = batch.ids[x], what = ans[x], j = R.jobsById[id];
        if (!what) { left.push(x); return; }
        n[what]++; st.counts[what]++; st.done[id] = what;
        if (!j || j.stage !== 'checkin') return;
        var note = 'Logan told Joseph (check-in tidy): ' + (what === 'here' ? 'still at the garage' : what === 'gone' ? 'car has gone — Work complete, ready to invoice' : 'lost');
        mgAct(R, 'move', j, 'Logan', mgT(R) + mgReg(j) + ': ' + note, null, null, 'Joseph');
        if (live) apSafe(function () { apCasJob(id, function (x) {
          if (x.stage !== 'checkin') return x;
          var t = Date.now();
          x.log = (x.log || []).concat([{ t: apTs(), s: note }]);
          if (what === 'here') { x.onSiteConfirmedAt = apTs(); return x; }
          x.stageHistory = x.stageHistory || []; var l = x.stageHistory[x.stageHistory.length - 1]; if (l && !l.left) l.left = t;
          x.stageHistory.push({ stage: what === 'gone' ? 'done' : 'lost', at: t, by: 'Joseph (AI manager) — Logan: check-in tidy' });
          x.stage = what === 'gone' ? 'done' : 'lost'; x.stageAt = t; x.noCustomerMsg = true;
          return x;
        }); });
      });
      head = '✓ ' + [n.gone ? n.gone + ' → Work complete' : '', n.here ? n.here + ' kept in check-in' : '', n.lost ? n.lost + ' → Lost' : ''].filter(Boolean).join(' · ') +
        (left.length ? ' · didn\'t catch ' + left.join(' ') + ' — they\'ll come again' : '') + '\n\n';
      st.open = null;
    } else if (R.now - batch.sentAt < CI_REMIND_H * 3600e3) return;   // still waiting for his answer
    else st.open = null;                                              // no answer for a day → send it again
  }
  // 2. The next 10
  var todo = ciTodo(R, jobs, st);
  if (!todo.length) {
    if (head && !st.finished) { st.finished = R.now; R.sayNow(L, head + 'That\'s all the old check-in cars done ✅ (' + st.counts.gone + ' → Work complete, ' + st.counts.here + ' still here, ' + st.counts.lost + ' lost). Sudha can invoice the Work complete ones.', null, 'Joseph'); }
    return;
  }
  var pick = todo.slice(0, CI_BATCH), ids = {};
  pick.forEach(function (j, i) { ids[CI_LETTERS.charAt(i)] = j.id; });
  var text = head + '🚗 Check-in tidy — ' + todo.length + ' old cars still show as "in the garage". Are these still here?\n\n' +
    pick.map(function (j, i) { return CI_LETTERS.charAt(i) + ' · ' + ciLine(j); }).join('\n') +
    '\n\nReply like: "all gone" · "A C here, rest gone" · "B lost". Gone = Work complete for Sudha to invoice (the customer isn\'t messaged).';
  if (!R.sayNow(L, text, null, 'Joseph')) return;
  st.open = { sentAt: R.now, ids: ids };
}


/* ------------------------------------------- 3 Dec 2026 (Logan): two chases */
// Working hours for these lists: Mon–Sat 8am–5pm London, a list at most every 2 hours.
var MG_LIST_GAP = 2 * 3600e3;
function mgWorkHours(R) { var d = new Date(R.now), h = parseInt(apLondon(d, 'H'), 10), wd = parseInt(apLondon(d, 'u'), 10); return wd !== 7 && h >= 8 && h < 17; }
function mgByName(R, name, role) {
  return (R.staff || []).filter(function (p) { return p.wa && String(p.name).toLowerCase() === name; })[0] ||
    (R.staff || []).filter(function (p) { return p.wa && (p.roles || []).indexOf(role) >= 0; })[0] || null;
}
// A. "If Sarah's already sent 'are you still interested', get Joseph to tell Elvis to give them a call — today."
//    Every lead Sarah followed up that hasn't replied since goes to Elvis (or the first adviser) as a call list.
//    Each follow-up is asked about once; the AI files what Elvis says back as a note on the job.
var MG_CALL_DAYS = 10, MG_CALL_MAX = 10;
var MG_CALL_PAST = ['booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog', 'done', 'accounts', 'receivable', 'review', 'followup'];
function mgCallTodo(R, leads, st) {
  return (leads || []).filter(function (l) {
    if (!l || l.deleted || l.state === 'junk' || l.quiet || l.mergedInto) return false;
    var a = l.agent || {}, fu = a.followUps || [], last = fu[fu.length - 1];
    if (!last || !last.t || R.now - last.t > MG_CALL_DAYS * 864e5 || a.optedOut) return false;
    if ((st.asked[l.id] || 0) >= fu.length) return false;                       // already asked about this follow-up
    if ((l.messages || []).some(function (m) { return m && m.dir === 'in' && (m.t || 0) > last.t; })) return false;   // they replied
    if (l.jobId) { var j = R.jobsById[l.jobId]; if (!j || MG_CALL_PAST.indexOf(j.stage) >= 0) return false; }      // booked, done or lost
    return true;
  }).sort(function (a, b) { return (a.agent.followUps.slice(-1)[0].t) - (b.agent.followUps.slice(-1)[0].t); });
}
function mgCallStep(R, leads, cfg, live) {
  var st = R.callAsk = mgCopy(cfg.callAsk, { asked: {}, sentAt: 0 }); st.asked = st.asked || {};
  if (!mgWorkHours(R) || R.now - (st.sentAt || 0) < MG_LIST_GAP) return;
  var who = mgByName(R, 'elvis', 'adviser'); if (!who) return;
  var todo = mgCallTodo(R, leads, st).slice(0, MG_CALL_MAX); if (!todo.length) return;
  var lines = todo.map(function (l, i) {
    var j = l.jobId ? R.jobsById[l.jobId] : null, fu = l.agent.followUps.length;
    var car = [l.make, l.model].filter(Boolean).join(' ') || (j && [j.make, j.model].filter(Boolean).join(' ')) || '';
    var reg = String(l.reg || (j && j.reg) || '').toUpperCase().replace(/\s+/g, '');
    var price = l.rangeLow && l.rangeHigh ? '£' + l.rangeLow + '–£' + l.rangeHigh : (j && (j.quote || j.finalEst) ? '£' + (parseFloat(j.quote) || parseFloat(j.finalEst)).toFixed(0) : '');
    return (i + 1) + ') ' + (l.name || 'Customer') + ' · ' + [reg, car].filter(Boolean).join(' ') + (j ? ' · ' + (mgKc(R, j) || j.id) : '') +
      ' · +' + apIntl(l.phone) + (price ? ' · price given ' + price : '') + ' · Sarah followed up ' + fu + 'x, no reply';
  });
  var text = '📞 ' + who.name + ', please call these customers today. Sarah sent "are you still interested?" on WhatsApp and they haven\'t replied:\n' + lines.join('\n') +
    '\n\nReply with what each one said (e.g. "1 booking Friday", "2 not interested", "3 no answer") and I\'ll put it on the job.';
  if (!R.sayNow(who, text, null, 'Joseph')) return;
  st.sentAt = R.now;
  todo.forEach(function (l) {
    st.asked[l.id] = l.agent.followUps.length;
    var j = l.jobId ? R.jobsById[l.jobId] : null;
    if (j && live) apSafe(function () { apCasJob(j.id, function (x) { x.log = (x.log || []).concat([{ t: apTs(), s: '📞 Joseph asked ' + who.name + ' to call — Sarah\'s follow-up had no reply' }]); return x; }); });
  });
  Object.keys(st.asked).forEach(function (id) { if (!(leads || []).some(function (l) { return l && l.id === id; })) delete st.asked[id]; });
  mgAct(R, 'ask', null, who.name, mgT(R) + 'Asked ' + who.name + ' to call ' + todo.length + ' customers Sarah followed up with no reply', null, text, 'Joseph');
}
// B. "I don't want work sitting in labour estimating, parts estimating or Logan sign-off when the car is already in the garage."
//    Jobs at Intake / Range / Labour / Parts / Sign-off whose car is here (arrived, mechanic on it, additional work,
//    or the same reg is in the workshop on another job) go to Sudha as a list to push on. Sign-offs: Logan is asked too.
var MG_GARAGE_STAGES = ['intake', 'range', 'labour', 'parts', 'signoff'], MG_GARAGE_IN = ['checkin', 'authwait', 'inprog'], MG_GARAGE_AGAIN = 3 * 3600e3;
function mgGarageTodo(R, jobs, st) {
  var inNow = {};
  (jobs || []).forEach(function (x) { if (MG_GARAGE_IN.indexOf(x.stage) >= 0) { var r = mgReg(x); if (r && r !== 'JOB') inNow[r] = x; } });
  return (jobs || []).filter(function (j) {
    if (MG_GARAGE_STAGES.indexOf(j.stage) < 0 || j.saidNo) return false;
    var here = j.arrivedAt || j.onSiteConfirmedAt || j.mechanic || j.additionalWork || j.splitFrom || inNow[mgReg(j)];
    if (!here) return false;
    return R.now - ((st.asked || {})[j.id] || 0) >= MG_GARAGE_AGAIN;
  }).sort(function (a, b) { return mgStageSince(a) - mgStageSince(b); });
}
function mgGarageStep(R, jobs, cfg, live) {
  var st = R.inGarage = mgCopy(cfg.inGarage, { asked: {}, sentAt: 0 }); st.asked = st.asked || {};
  Object.keys(st.asked).forEach(function (id) { if (st.asked[id] < R.now - 7 * 864e5) delete st.asked[id]; });
  if (!mgWorkHours(R) || R.now - (st.sentAt || 0) < MG_LIST_GAP) return;
  var who = mgByName(R, 'sudha', 'workshop'); if (!who) return;
  var todo = mgGarageTodo(R, jobs, st).slice(0, 10); if (!todo.length) return;
  var lines = todo.map(function (j, i) {
    return (i + 1) + ') ' + (mgKc(R, j) || j.id) + ' ' + mgReg(j) + ' · ' + mgJobDesc(j) + ' · stuck at ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' ' + mgAge(R.now - mgStageSince(j)) +
      (j.stage === 'signoff' ? ' (Logan\'s sign-off — I\'ve asked him)' : '');
  });
  var text = '🔧 ' + who.name + ', these cars are already in the workshop but their jobs are still waiting in estimating / sign-off:\n' + lines.join('\n') +
    '\n\nTell me what to do with each so the CRM keeps moving — e.g. "1 in progress", "2 labour 2 hours", "3 add part brake pads £40", "4 lost".';
  if (!R.sayNow(who, text, null, 'Joseph')) return;
  st.sentAt = R.now;
  todo.forEach(function (j) { st.asked[j.id] = R.now; });
  var so = todo.filter(function (j) { return j.stage === 'signoff'; });
  if (so.length && R.logan && R.logan.wa && R.logan.wa !== who.wa)
    R.sayNow(R.logan, '✍️ Logan, ' + so.length + ' car' + (so.length > 1 ? 's are' : ' is') + ' already in the workshop waiting on your sign-off: ' +
      so.map(function (j) { return (mgKc(R, j) || '') + ' ' + mgReg(j); }).join(', ') + '. Reply YES <reg> to approve, or NO <reg> + what to change.', null, 'Joseph');
  mgAct(R, 'ask', null, who.name, mgT(R) + 'Sent ' + who.name + ' ' + todo.length + ' cars in the workshop stuck in estimating / sign-off', null, text, 'Joseph');
}

/* ---- 13 Dec 2026 (Logan: "get Joseph calling those that haven't moved their section in the CRM"). Joseph's normal chases
   go one job at a time per person and stop after he's told Logan, so a big pile of stuck jobs just sits there. Twice a day
   (09:15 and 14:15, not Sundays) each person gets ONE list of every job in their section that's past its time, oldest first,
   with what to do. Logan gets who has how many, and any job that's been on 3 lists in a row without moving — by name. ---- */
var MG_ROLL_MAX = 15, MG_ROLL_MIN = 120;   // at most 15 jobs a list; a job must be stuck at least 2 h to be on it
function mgRollAsk(j, rule) { var a = typeof rule.ask === 'function' ? apSafe(function () { return rule.ask(j); }, '') : rule.ask; return apOneLine(String(a || '').replace(/^it (has been|is|still|was)[^.?]*[.?]\s*/i, ''), 90); }
function mgStuckRoll(R, jobs, limits) {
  var times = R.S.stuckRoll == null ? ['09:15', '14:15'] : R.S.stuckRoll;
  if (!times || !times.length || apLondon(new Date(R.now), 'u') === '7') return;
  var mins = mgLondonMins(R.now), slot = null;
  [].concat(times).forEach(function (t) { var m = mgMins(t); if (mins >= m && mins < m + 90) slot = t; });
  if (!slot) return;
  var day = apLondon(new Date(R.now), 'yyyy-MM-dd'), st = R.items.stuckRoll = R.items.stuckRoll || { seen: {} };
  st.seen = st.seen || {};
  if (st.slot === day + ' ' + slot) return;
  st.slot = day + ' ' + slot;
  var lists = {}, people = {}, seen = {};
  (jobs || []).forEach(function (j) {
    var rule = MG_STAGE_RULES[j.stage]; if (!rule || rule.signoff || j.saidNo) return;   // sign-offs have their own list
    if (j.stage === 'receivable' && aiPayListOn(R)) return;                              // 14 Dec: payments have their own list
    if (rule.check && !apSafe(function () { return rule.check(j); }, false)) return;
    var since = mgStageSince(j); if (!since) return;
    if (rule.booked) { var due = mgBookedDue(j, R.now); if (!due) return; since = due; }
    var lim = Math.max(MG_ROLL_MIN, (rule.dyn ? rule.dyn(j) : 0) || parseFloat((limits || {})[j.stage]) || rule.min) * 60e3;
    if (R.now - since < lim) return;
    var who = mgAishaTo(R, rule) || mgPick(mgOwners(j, rule, R.staff), R.now, rule.role) || mgOwners(j, rule, R.staff).filter(function (p) { return p.wa; })[0];
    if (!who || !who.wa) return;
    var prev = st.seen[j.id], n = prev && prev.stage === j.stage && prev.since === since ? prev.n + 1 : 1;
    seen[j.id] = { stage: j.stage, since: since, n: n, who: who.name };
    (lists[who.name] = lists[who.name] || []).push({ j: j, since: since, n: n, rule: rule });
    people[who.name] = who;
  });
  st.seen = seen;
  var names = Object.keys(lists); if (!names.length) return;
  var tally = [], late = [];
  names.sort(function (a, b) { return lists[b].length - lists[a].length; }).forEach(function (name) {
    var L = lists[name].sort(function (a, b) { return a.since - b.since; }), p = people[name];
    var lines = L.slice(0, MG_ROLL_MAX).map(function (x, i) {
      var ask = mgRollAsk(x.j, x.rule);
      return (i + 1) + ') ' + [mgKc(R, x.j), mgReg(x.j)].filter(Boolean).join(' ') + ' · ' + apOneLine([x.j.name, /^job$/i.test(mgJobDesc(x.j) || '') ? '' : mgJobDesc(x.j)].filter(Boolean).join(' · ') || 'job', 50) +
        ' · ' + (MG_STAGE_NAME[x.j.stage] || x.j.stage) + ' ' + mgAge(R.now - x.since) + (x.n >= 2 ? ' ⚠️ on list ' + x.n : '') + (ask ? '\n   → ' + ask : '');
    });
    var text = '📋 ' + name + ', ' + (L.length > 1 ? 'these ' + L.length + ' jobs haven\'t' : 'this job hasn\'t') + ' moved in your section of the CRM:\n' + lines.join('\n') +
      (L.length > MG_ROLL_MAX ? '\n…and ' + (L.length - MG_ROLL_MAX) + ' more.' : '') +
      '\n\nPlease move each one on in the CRM now, or reply with the reg and what\'s holding it up. Anything still here on the next list goes to Logan.';
    if (R.sayNow(p, text, null, 'Joseph')) {
      mgAct(R, 'ask', null, name, mgT(R) + 'Stuck-jobs list to ' + name + ': ' + L.length + ' jobs', null, text, 'Joseph');
      tally.push(name + ' ' + L.length);
    }
    L.forEach(function (x) { if (x.n >= 3) late.push((mgKc(R, x.j) || mgReg(x.j)) + ' ' + mgReg(x.j) + ' (' + name + ', ' + (MG_STAGE_NAME[x.j.stage] || x.j.stage) + ' ' + mgAge(R.now - x.since) + ')'); });
  });
  if (R.logan && R.logan.wa && tally.length)
    R.sayNow(R.logan, '📋 Logan, stuck-jobs lists sent: ' + tally.join(', ') + '.' +
      (late.length ? '\n\n🔴 Still not moved after 3 lists:\n' + late.slice(0, 15).map(function (s) { return '• ' + s; }).join('\n') + (late.length > 15 ? '\n…and ' + (late.length - 15) + ' more' : '') : ''), null, 'Joseph');
}

/* ---- 13 Dec 2026 (Logan: "I need all the CRMs to be going quick and Joseph to take control — message the employees to push it
   along"). Joseph already runs the pipeline, POs and SOs. This adds the other boards: Accident Management claims (__amc__),
   recovery (__recovery__), rentals (__rentals__), car viewings (__viewings__) and cars for sale (__cars__). Anything sitting too
   long gets a direct message to whoever is on shift for it; the same thing is asked again every 4 working hours, and from the
   second ask Logan is copied in. Joseph remembers when he first saw a claim in a stage (claims don't record it themselves). ---- */
var MG_BOARD_EVERY = 4 * 3600e3;
var MG_AMC_SLA = { // hours a claim may sit in a stage, and what the person has to do
  'new': [1, 'send the customer the "we\'ve got your claim" WhatsApp'], acked: [24, 'make sure the customer has told their own insurer (get the reference)'],
  ownins: [24, 'send the claim to Qdos (Send to Qdos on the claim)'], partner: [48, 'chase Qdos for the liability decision'],
  liability: [72, 'chase Qdos for the liability decision'], hire: [24, 'book the courtesy car with Kindertons (or mark it not needed)'],
  estimate: [48, 'get the estimate sent and approved'], approved: [48, 'book the repair in'], repair: [120, 'check the repair is moving — update the claim'],
  repaired: [24, 'send the invoice to Qdos'], submitted: [336, 'chase payment from Qdos'], partpaid: [336, 'chase the rest of the payment'] };
function mgBoardNudge(R, key, role, text, extraToLogan) {
  var bd = R.items.boards = R.items.boards || {}, b = bd[key] || { n: 0, at: 0 };
  if (R.now - b.at < MG_BOARD_EVERY) return false;
  var p = mgPickRole(R, role) || (role !== 'adviser' ? mgPickRole(R, 'adviser') : null);
  if (!p) return false;
  var sent = R.say(p, text + (b.n ? '\n(asked ' + (b.n + 1) + ' times now)' : ''), null, 'Joseph');
  if (!sent) return false;
  if (b.n >= 1 && R.logan && R.logan.wa !== p.wa) R.say(R.logan, '⏱ Still not done after ' + (b.n + 1) + ' asks — ' + p.name + ': ' + (extraToLogan || text), null, 'Joseph');
  bd[key] = { n: b.n + 1, at: R.now };
  return true;
}
function mgBoardDone(R, keep) { var bd = R.items.boards || {}; Object.keys(bd).forEach(function (k) { if (!keep[k] && R.now - bd[k].at > 2 * 864e5) delete bd[k]; }); }
function mgBoards(R) {
  if (!R.S || R.S.boards === false) return;
  var keep = {}, hrs = function (t) { return (R.now - t) / 3600e3; }, iso = function (x) { var t = Date.parse(x || ''); return isNaN(t) ? 0 : t; };
  // 1. Accident Management claims
  var amc = apSafe(function () { return (apGetRow('__amc__').data || {}).claims || []; }, []) || [];
  var seen = R.items.amcSeen = R.items.amcSeen || {};
  amc.forEach(function (c) {
    if (!c || !c.id) return; var sla = MG_AMC_SLA[c.stage];
    if (!sla) { delete seen[c.id]; return; }
    if (!seen[c.id] || seen[c.id].stage !== c.stage) seen[c.id] = { stage: c.stage, since: R.now };
    var h = hrs(seen[c.id].since); if (h < sla[0]) return;
    var key = 'amc:' + c.id + ':' + c.stage; keep[key] = 1;
    var who = ((c.claimant || {}).name || '').split(' ')[0], reg = ((c.vehicle || {}).reg || '').toUpperCase();
    mgBoardNudge(R, key, 'adviser', '🚗 Claim ' + c.id + (reg ? ' (' + reg + (who ? ', ' + who : '') + ')' : '') + ' has been at "' + c.stage + '" for ' + Math.round(h) + 'h. Please ' + sla[1] + ', then move it on in Accident Management:\nhttps://llogkith-spec.github.io/kith-crm/amc.html');
  });
  Object.keys(seen).forEach(function (id) { if (!amc.some(function (c) { return c && c.id === id; })) delete seen[id]; });
  // 2. Recovery — truck not confirmed / car not arrived
  var rec = apSafe(function () { return (apGetRow('__recovery__').data || {}).list || []; }, []) || [];
  rec.forEach(function (r) {
    if (!r || !r.id || /arrived|cancel/.test(r.status || '')) return;
    var t = iso(r.statusAt) || (+String(r.id).slice(1) || 0); if (!t) return;
    var lim = r.status === 'queued' ? 0.25 : 4; if (hrs(t) < lim) return;
    var key = 'rec:' + r.id + ':' + (r.status || ''); keep[key] = 1;
    mgBoardNudge(R, key, 'adviser', '🛻 Recovery for ' + String(r.reg || r.car || r.name || '').toUpperCase() + (r.status === 'queued' ? ' — the recovery company hasn\'t been texted yet. Check and send it.' : ' was sent ' + Math.round(hrs(t)) + 'h ago and the car isn\'t marked at KITH. Call the recovery company, then tap "Car at KITH".') + '\nhttps://llogkith-spec.github.io/kith-crm/recovery.html');
  });
  // 3. Rentals — not handed over / overdue back / MOT or service due
  var rent = apSafe(function () { return apGetRow('__rentals__').data || {}; }, {}) || {};
  (rent.bookings || []).forEach(function (b) {
    if (!b || !b.id) return; var from = iso(b.from) && iso(b.from) + 10 * 3600e3, to = iso(b.to) && iso(b.to) + 18 * 3600e3;
    var fv = (rent.fleet || []).filter(function (v) { return v && (v.id === b.veh || v.reg === b.veh); })[0]; b = Object.assign({}, b, { reg: fv ? fv.reg + ' ' + (fv.model || '') : b.veh });
    if (b.status === 'booked' && from && R.now - from > 2 * 3600e3) { var k1 = 'rent:' + b.id + ':out'; keep[k1] = 1;
      mgBoardNudge(R, k1, 'adviser', '🔑 Rental ' + (b.reg || '') + ' for ' + (b.name || 'the hirer') + ' was due out ' + Math.round(hrs(from)) + 'h ago and isn\'t marked handed over. Hand it over (photos + mileage) or cancel it:\nhttps://llogkith-spec.github.io/kith-crm/rentals.html'); }
    if (b.status === 'out' && to && R.now > to + 3600e3) { var k2 = 'rent:' + b.id + ':back'; keep[k2] = 1;
      mgBoardNudge(R, k2, 'adviser', '🔑 Rental ' + (b.reg || '') + ' with ' + (b.name || 'the hirer') + (b.phone ? ' (' + b.phone + ')' : '') + ' was due back ' + Math.round(hrs(to)) + 'h ago. Call them, then mark it returned and add any extra days:\nhttps://llogkith-spec.github.io/kith-crm/rentals.html'); }
  });
  (rent.fleet || []).forEach(function (v) {
    if (!v || v.active === false) return;
    [['mot', 'MOT'], ['svc', 'service']].forEach(function (x) { var d = iso(v[x[0]]); if (!d || d - R.now > 14 * 864e5) return; var k = 'fleet:' + v.reg + ':' + x[0] + ':' + v[x[0]]; keep[k] = 1;
      mgBoardNudge(R, k, 'workshop', '🔧 Rental vehicle ' + v.reg + ' — ' + x[1] + ' due ' + String(v[x[0]]).slice(0, 10) + '. Book it into our workshop.'); });
  });
  // 4. Car viewings — viewing time passed, result not put in
  var vw = apSafe(function () { return (apGetRow('__viewings__').data || {}).list || []; }, []) || [];
  vw.forEach(function (v) {
    if (!v || !v.id || v.status !== 'booked') return; var t = iso(String(v.date || '') + 'T' + (v.time || '12:00') + ':00'); if (!t || R.now - t < 2 * 3600e3) return;
    var k = 'view:' + v.id; keep[k] = 1;
    mgBoardNudge(R, k, 'adviser', '🚙 Viewing of ' + (v.car || 'the car') + ' with ' + (v.name || 'the customer') + ' (' + v.date + ' ' + (v.time || '') + ') — did it happen? Mark it Viewed / Sold / No-show, and follow the customer up:\nhttps://llogkith-spec.github.io/kith-crm/viewings.html');
  });
  // 5. Cars for sale — bought but not listed, listed 21+ days with no price drop
  var cars = apSafe(function () { return (apGetRow('__cars__').data || {}).list || []; }, []) || [];
  cars.forEach(function (c) {
    if (!c || !c.id || /sold/.test(c.stage || '')) return; var reg = String(c.reg || c.model || '').toUpperCase();
    var bought = iso(c.boughtAt), listed = iso(c.listedAt), dropped = iso(c.droppedAt);
    if (c.stage === 'bought' && bought && R.now - bought > 3 * 864e5) { var k = 'car:' + c.id + ':list'; keep[k] = 1;
      mgBoardNudge(R, k, 'director', '🏷 ' + reg + ' was bought ' + Math.round(hrs(bought) / 24) + ' days ago and still isn\'t listed. Photos + listing first, then prep:\nhttps://llogkith-spec.github.io/kith-crm/cars.html'); }
    if (listed && R.now - Math.max(listed, dropped) > 21 * 864e5 && !/reserved/.test(c.stage || '')) { var k3 = 'car:' + c.id + ':drop:' + (dropped || listed); keep[k3] = 1;
      mgBoardNudge(R, k3, 'director', '🏷 ' + reg + ' has been listed ' + Math.round((R.now - listed) / 864e5) + ' days' + (dropped ? ' (last drop ' + Math.round((R.now - dropped) / 864e5) + ' days ago)' : '') + ' without selling — time to drop the price:\nhttps://llogkith-spec.github.io/kith-crm/cars.html'); }
  });
  mgBoardDone(R, keep);
}
