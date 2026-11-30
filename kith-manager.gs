/* =============================================================================
   KITH MANAGER  ·  kith-manager.gs  ·  v1.0 (30 Nov 2026)
   =============================================================================
   The AI manager. It runs inside the autopilot, once a minute, in the SAME
   Apps Script project as kith-relay.gs and kith-autopilot.gs, and messages
   staff from Sarah's WhatsApp number. It never talks to customers (that is
   Sarah's job) and it never marks a job done by itself.

   What it does every minute
     HEAD        Reads the CRM, finds jobs that have sat in a stage too long,
                 works out whose job it is and whether they are on shift.
     CHASE       WhatsApps the owner. No reply in 20 min → chases once more.
                 Still nothing 20 min later → goes on Logan's next report.
                 Staff are only messaged during their own working hours.
     DONE CHECK  When someone replies "done", it asks LOGAN ONLY:
                 "Is this job done? Reply YES AB12CDE or NO AB12CDE".
                 On YES it moves the job to Work Complete (stage 17) in the
                 CRM, and Sarah takes it from there.
     LEADS       A customer message with no reply after 5 min → pings the
                 on-shift adviser. Still none after 15 min → Logan's report.
     REPORTS     A summary to Logan at 10:00, 13:00 and 17:00, every day.

   Everything goes through the CRM: each job's log says who was chased, when,
   and why; the full list is on kith-manager.html (row __manager__).

   PLAYBOOKS IN v1: Lead manager and Operations manager (Booked → Work
   Complete). Estimating, Conversion, Accounts and Aftercare come next — add a
   line to MG_STAGE_RULES and they are watched the same way.

   MODES — Script property MANAGER
     off   does nothing
     test  (default) works everything out and writes it to the manager page
           and the job logs as "would chase …", but sends NOTHING
     on    sends for real (and the autopilot itself must be on)
   ============================================================================= */

var MG_VERSION = '1.0';

function mgMode() {
  var m = String(apProp('MANAGER', 'test')).toLowerCase().trim();
  return m === 'on' || m === 'off' ? m : 'test';
}

/* ---------------------------------------------------------------- defaults */
// The roster saved on the manager page (__manager__.staff) replaces this.
// days: 0 = Sunday … 6 = Saturday. Times are the person's own local time.
var MG_STAFF_DEFAULT = [
  { name: 'Logan', wa: '', roles: ['director'], always: true },
  { name: 'Ali',   wa: '2348126024190', roles: ['adviser'],                       days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00', tz: 'Europe/London' },
  { name: 'Elvis', wa: '', roles: ['adviser', 'estimator', 'parts'],              days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00', tz: 'Europe/London' },
  { name: 'Paul',  wa: '', roles: ['parts', 'estimator'],                         days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00', tz: 'Europe/London' },
  { name: 'Joel',  wa: '', roles: ['estimator'],                                  days: [1, 2, 3, 4, 5, 6], start: '12:00', end: '17:00', tz: 'Europe/London' },
  { name: 'Sudha', wa: '447514422991', roles: ['workshop', 'accounts'],           days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00', tz: 'Europe/London' }
];

var MG_SETTINGS_DEFAULT = {
  chaseAgainMin: 20,          // no reply → chase once more after this
  escalateMin: 20,            // still no reply → on Logan's report
  leadPingMin: 5,             // customer waiting this long → ping the adviser
  leadEscalateMin: 15,        // still waiting → on Logan's report
  reports: ['10:00', '13:00', '17:00'],
  instant: false              // true: no-reply escalations also WhatsApp Logan straight away
};

// Which stages are watched, whose they are, and how long a job may sit
// there (minutes) before the owner is chased. Edit `limits` on the page.
var MG_STAGE_RULES = {
  booked:   { role: 'workshop', min: 60,   ask: 'is the car in? If it has arrived, please move it to Vehicle Check-In.' },
  po:       { role: 'parts',    min: 120,  ask: 'the POs still need raising. Can you raise them, or tell me what is holding it up?' },
  raised:   { role: 'parts',    min: 1440, ask: 'the POs were raised a day ago. Have the parts arrived?' },
  so:       { role: 'parts',    min: 120,  ask: 'the subcontractor orders still need raising. Can you raise them?' },
  soraised: { role: 'parts',    min: 1440, ask: 'the subcontractor work was ordered a day ago. Any update?' },
  checkin:  { role: 'workshop', min: 30,   ask: 'check-in is not done yet (check-in sheet and damage photos). Can you do it now?' },
  authwait: { role: 'adviser',  min: 60,   ask: 'we are waiting on the customer to authorise extra work. Any update?' },
  inprog:   { role: 'workshop', min: 240,  ask: 'how is it going? Reply DONE when the work is finished, or tell me what is holding it up.' }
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
var MG_STAGE_NAME = { booked: 'Booked', po: 'POs to raise', raised: 'POs raised', so: 'SOs to raise', soraised: 'SOs raised',
  checkin: 'Vehicle check-in', authwait: 'Awaiting authority', inprog: 'In progress', done: 'Work complete' };
var MG_DONE_RE = /\b(done|finished|complete|completed|all done|ready (for|to) (collect|collection|go))\b/i;
var MG_LIMIT = { chases: 15 };   // messages per run, so a backlog doesn't flood anyone

/* ------------------------------------------------------------------ roster */
function mgStaff(cfg) {
  var list = cfg && Array.isArray(cfg.staff) && cfg.staff.length ? cfg.staff : MG_STAFF_DEFAULT;
  return list.filter(function (p) { return p && p.name && !p.left; }).map(function (p) {
    var x = JSON.parse(JSON.stringify(p)); x.wa = apIntl(x.wa); x.roles = x.roles || []; return x;
  });
}
// Every staff number the manager knows — Sarah and triage leave these alone
function mgrStaffNumbers() {
  var c = apSafe(function () { return CacheService.getScriptCache().get('mg-staff-nums'); }, null);
  if (c) return c.split(',').filter(Boolean);
  return MG_STAFF_DEFAULT.map(function (p) { return apIntl(p.wa); }).filter(Boolean);
}
function mgLogan(staff) { return staff.filter(function (p) { return p.roles.indexOf('director') >= 0; })[0] || null; }

// Is this person working right now, in their own time zone?
function mgOnShift(p, now) {
  if (!p) return false;
  if (p.always) return true;
  if (p.off && p.off.indexOf(apLondon(new Date(now), 'yyyy-MM-dd')) >= 0) return false;   // holiday dates
  var tz = p.tz || 'Europe/London', d = new Date(now);
  var dow = parseInt(Utilities.formatDate(d, tz, 'u'), 10) % 7;           // u: 1=Mon … 7=Sun
  if ((p.days || [1, 2, 3, 4, 5]).indexOf(dow) < 0) return false;
  var mins = parseInt(Utilities.formatDate(d, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(d, tz, 'm'), 10);
  return mins >= mgMins(p.start || '08:00') && mins < mgMins(p.end || '17:00');
}
function mgMins(hm) { var m = String(hm || '').match(/^(\d{1,2}):(\d{2})/); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : 0; }

// Whose job is it? The person named on the job first, then anyone with the role.
function mgOwners(j, rule, staff) {
  var named = rule.role === 'parts' ? j.partsBy : rule.role === 'adviser' ? (j.adviser || j.estimateSentBy) : rule.role === 'workshop' ? j.workshopBy : '';
  var withRole = staff.filter(function (p) { return p.roles.indexOf(rule.role) >= 0; });
  var first = named ? withRole.filter(function (p) { return p.name.toLowerCase() === String(named).trim().toLowerCase(); }) : [];
  return first.concat(withRole.filter(function (p) { return first.indexOf(p) < 0; }));
}
function mgPick(owners, now) {
  var on = owners.filter(function (p) { return mgOnShift(p, now); });
  return on.filter(function (p) { return p.wa; })[0] || on[0] || null;
}

/* -------------------------------------------------------------- the step */
function mgrStep(out, now) {
  var mode = mgMode();
  if (mode === 'off') return;
  AP_TEMPLATES.manager = function (m) { return ['kith_staff_alert', [apOneLine(m.text, 200)]]; };
  var live = mode === 'on';
  var key = live ? 'mgr' : 'mgrTest';            // test runs keep their own state, so switching on starts clean
  var cfg = apGetRow('__manager__').data || {};
  var S = {}; Object.keys(MG_SETTINGS_DEFAULT).forEach(function (k) { S[k] = cfg.settings && cfg.settings[k] != null ? cfg.settings[k] : MG_SETTINGS_DEFAULT[k]; });
  var limits = (cfg.settings && cfg.settings.limits) || {};
  var staff = mgStaff(cfg), logan = mgLogan(staff);
  apSafe(function () { CacheService.getScriptCache().put('mg-staff-nums', staff.map(function (p) { return p.wa; }).filter(Boolean).join(','), 21600); });

  var leads = (apGetRow('__leads__').data || {}).leads || [];
  var inbox = mgInbound(leads);                 // phone → [{t, text}] staff/Logan replies
  var res = apSb('jobs?select=id,data&data-%3E%3Estage=in.(' + MG_ALL_STAGES.join(',') + ')&limit=2000');
  if (res.code >= 300 || !Array.isArray(res.data)) { out.notes.push('manager: could not read jobs ' + res.code); return; }
  var jobs = res.data.map(function (r) { var j = r.data || {}; j.id = j.id || r.id; return j; })
    .filter(function (j) { return j && !j.mergedInto && !j.deleted && String(j.id).indexOf('__') !== 0; });

  var R = { msgs: [], acts: [], escal: [], pending: JSON.parse(JSON.stringify(cfg.pending || [])), leadPings: JSON.parse(JSON.stringify(cfg.leadPings || {})),
            sent: 0, now: now, live: live, key: key, staff: staff, logan: logan, S: S, jobLog: {} };
  var say = function (p, text, j, kind) {
    if (!p || !p.wa) return false;
    if (R.msgs.length >= MG_LIMIT.chases) return false;
    if (live) R.msgs.push(apMsg({ kind: 'manager', jobId: j ? j.id : '', phone: p.wa, route: ['whatsapp'], idSuffix: '-mg' + R.msgs.length + (j ? j.id : ''), text: text }));
    else R.msgs.push(null);
    return true;
  };
  R.say = say;

  // 1. Logan's YES / NO answers to "is this job done?"
  mgLoganAnswers(R, jobs, inbox);

  // 2. Chase jobs that have sat too long
  jobs.forEach(function (j) {
    var rule = MG_STAGE_RULES[j.stage]; if (!rule) return;
    var limit = (parseFloat(limits[j.stage]) || rule.min) * 60e3;
    mgJob(R, j, rule, limit, inbox);
  });

  // 3. Leads waiting for a reply
  mgLeads(R, leads);

  // 4. Reports to Logan
  mgReports(R, cfg, jobs, limits);

  // Write everything back in one go
  var real = R.msgs.filter(Boolean);
  if (real.length) apQueue(real);
  apCasRow('__manager__', function (data) {
    data = data || {};
    data.activity = R.acts.slice().reverse().concat(data.activity || []).slice(0, 800);
    data.pending = R.pending;
    data.leadPings = R.leadPings;
    if (R.reportKey) { data.reportsSent = data.reportsSent || {}; data.reportsSent[R.reportKey] = R.reportAt; mgTrimKeys(data.reportsSent, 40); }
    if (R.escal.length) data.escalations = R.escal.concat(data.escalations || []).slice(0, 300);
    if (R.reportKey) data.escalations = (data.escalations || []).map(function (e) { if (!e.reportedAt) e.reportedAt = R.reportAt; return e; });
    data.heartbeat = { at: new Date(now).toISOString(), mode: mgMode(), version: MG_VERSION, messages: real.length, events: R.acts.length };
    return data;
  });
  out.manager = { mode: mode, messages: real.length, events: R.acts.length };
}

/* ---------------------------------------------------------------- chasing */
function mgJob(R, j, rule, limit, inbox) {
  var now = R.now, st = j[R.key] || {}, logFrom = (R.jobLog[j.id] || []).length;
  if (st.stage !== j.stage || st.stageAt !== (j.stageAt || 0)) st = { stage: j.stage, stageAt: j.stageAt || 0, round: 0, chases: [] };
  var anchor = Math.max(mgStageSince(j), st.anchor || 0);
  if (!anchor) return;
  if (j.stage === 'booked') {                  // "booked" only matters once the car is due in
    var due = mgBookedDue(j, now); if (!due) return;
    anchor = Math.max(due, st.anchor || 0);
  }
  var cur = st.chases.filter(function (c) { return c.round === st.round; });
  var last = cur[cur.length - 1];
  var changed = false;
  var reg = mgReg(j);

  // Did they reply?
  if (last && !last.repliedAt) {
    var rep = (inbox[last.wa] || []).filter(function (m) { return m.t > last.t; })[0];
    if (rep) {
      last.repliedAt = rep.t; last.reply = apOneLine(rep.text, 300);
      st.round++; st.anchor = rep.t; changed = true;
      mgAct(R, 'reply', j, last.name, last.name + ' replied: "' + apOneLine(rep.text, 120) + '"');
      if (MG_DONE_RE.test(rep.text) && ['inprog', 'checkin', 'authwait'].indexOf(j.stage) >= 0) mgAskLogan(R, j, last.name, rep.text);
    }
  }
  if (!changed) {
    var who = null;
    if (!cur.length && now - anchor >= limit) {
      who = mgPick(mgOwners(j, rule, R.staff), now);
      if (who) changed = mgChase(R, j, st, who, 1, rule);
      else if (!st.noOneAt) { st.noOneAt = now; changed = true; }          // nobody on shift: waits for the next shift
    } else if (cur.length === 1 && now - last.t >= R.S.chaseAgainMin * 60e3) {
      who = R.staff.filter(function (p) { return p.name === last.name; })[0];
      if (who && mgOnShift(who, now)) changed = mgChase(R, j, st, who, 2, rule);
    } else if (cur.length >= 2 && now - last.t >= R.S.escalateMin * 60e3 && st.escalatedRound !== st.round) {
      st.escalatedRound = st.round; changed = true;
      var e = { t: now, at: apTs(new Date(now)), jobId: j.id, reg: reg, stage: j.stage, name: last.name,
        text: reg + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' — ' + last.name + ' chased ' + cur.map(function (c) { return c.at.slice(-5); }).join(' & ') + ', no reply' };
      R.escal.push(e);
      mgAct(R, 'escalate', j, 'Logan', 'No reply from ' + last.name + ' after two chases — added to Logan\'s report');
      if (R.S.instant && R.logan) R.say(R.logan, '🔴 ' + e.text, j);
    }
  }
  if (!changed) return;
  var key = R.key;
  apCasJob(j.id, function (x) {
    if (x.stage !== j.stage) return null;                      // moved on meanwhile
    x[key] = st;
    x.log = (x.log || []).concat((R.jobLog[j.id] || []).slice(logFrom).map(function (s) { return { t: apTs(), s: s }; }));
    return x;
  });
  j[key] = st;
}

function mgChase(R, j, st, who, n, rule) {
  var reg = mgReg(j);
  var text = (n === 1 ? '🧭 Hi ' + who.name + ', ' : '🧭 ' + who.name + ', chasing again: ') +
    reg + (j.make || j.model ? ' (' + [j.make, j.model].filter(Boolean).join(' ') + ')' : '') + ' — ' + rule.ask +
    (j.stage === 'inprog' ? '' : '\nReply here with an update.') + '\n— KITH Manager';
  if (!who.wa) {
    mgAct(R, 'no-number', j, who.name, 'Could not chase ' + who.name + ' — no WhatsApp number on the manager page');
    st.chases.push({ round: st.round, n: n, name: who.name, wa: '', t: R.now, at: apTs(new Date(R.now)), noNumber: true });
    return true;
  }
  if (!R.say(who, text, j)) return false;
  st.chases.push({ round: st.round, n: n, name: who.name, wa: who.wa, t: R.now, at: apTs(new Date(R.now)) });
  mgAct(R, n === 1 ? 'chase' : 'chase2', j, who.name, (R.live ? '' : '(test — not sent) ') + (n === 1 ? 'Chased ' : 'Chased again ') + who.name + ' on WhatsApp: ' + (MG_STAGE_NAME[j.stage] || j.stage));
  return true;
}

/* -------------------------------------------------------- Logan's done check */
function mgAskLogan(R, j, who, said) {
  var reg = mgReg(j);
  if (R.pending.some(function (q) { return q.jobId === j.id && !q.answer; })) return;
  var text = '🧭 Is this job done?\n' + reg + ' · ' + (j.name || '') + ' · ' + apOneLine(j.work || '', 80) +
    '\n' + who + ' says: "' + apOneLine(said, 120) + '"\n\nReply YES ' + reg + ' or NO ' + reg + '.';
  if (!R.logan || !R.logan.wa) {
    mgAct(R, 'ask', j, 'Logan', 'Wanted to ask Logan if the job is done — Logan\'s WhatsApp number is not on the manager page');
    R.pending.push({ jobId: j.id, reg: reg, t: R.now, at: apTs(new Date(R.now)), who: who, said: apOneLine(said, 200), unsent: true });
    return;
  }
  R.say(R.logan, text, j);
  R.pending.push({ jobId: j.id, reg: reg, t: R.now, at: apTs(new Date(R.now)), who: who, said: apOneLine(said, 200) });
  mgAct(R, 'ask', j, 'Logan', (R.live ? '' : '(test — not sent) ') + 'Asked Logan "is this job done?" after ' + who + ' said: "' + apOneLine(said, 80) + '"');
}

function mgLoganAnswers(R, jobs, inbox) {
  if (!R.logan || !R.logan.wa) return;
  var open = R.pending.filter(function (q) { return !q.answer && !q.unsent; });
  if (!open.length) return;
  (inbox[R.logan.wa] || []).forEach(function (m) {
    var a = String(m.text || '').trim().match(/^(yes|y|yep|yeah|done|no|n|nope|not yet)\b[\s,.:-]*([a-z0-9 ]{2,10})?/i);
    if (!a) return;
    var yes = /^(yes|y|yep|yeah|done)$/i.test(a[1]);
    var regIn = String(a[2] || '').replace(/\s+/g, '').toUpperCase();
    var mine = open.filter(function (q) { return !q.answer && q.t < m.t; });
    var q = regIn ? mine.filter(function (x) { return x.reg.replace(/\s+/g, '').toUpperCase() === regIn; })[0] : (mine.length === 1 ? mine[0] : null);
    if (!q) return;
    q.answer = yes ? 'yes' : 'no'; q.answeredAt = m.t;
    var j = jobs.filter(function (x) { return x.id === q.jobId; })[0];
    if (!j) return;
    if (yes) {
      var moved = R.live ? apCasJob(j.id, function (x) {
        if (x.stage === 'done' || AP_DONE_STAGES.indexOf(x.stage) >= 0) return null;
        var from = x.stage, t = Date.now();
        x.stageHistory = x.stageHistory || []; var lst = x.stageHistory[x.stageHistory.length - 1]; if (lst && !lst.left) lst.left = t;
        x.stageHistory.push({ stage: 'done', at: t, by: 'Logan (WhatsApp, via Manager)' });
        x.stage = 'done'; x.stageAt = t; x.doneConfirmedBy = 'Logan'; x.doneConfirmedAt = apTs();
        x.log = (x.log || []).concat([{ t: apTs(), s: '✅ Logan confirmed on WhatsApp that the job is done ("' + apOneLine(m.text, 60) + '"). Manager moved it from ' + (MG_STAGE_NAME[from] || from) + ' to Work Complete — ' + q.who + ' had said: "' + apOneLine(q.said, 80) + '"' }]);
        return x;
      }) : null;
      mgAct(R, 'done', j, 'Logan', R.live ? (moved ? 'Logan said YES — moved to Work Complete' : 'Logan said YES — job had already moved on') : '(test) Logan said YES — would move to Work Complete');
    } else {
      mgAct(R, 'notdone', j, 'Logan', 'Logan said not done yet ("' + apOneLine(m.text, 60) + '")');
      if (R.live) apCasJob(j.id, function (x) { x.log = (x.log || []).concat([{ t: apTs(), s: '🧭 Logan said the job is NOT done yet ("' + apOneLine(m.text, 60) + '")' }]); return x; });
    }
  });
  R.pending = R.pending.filter(function (q) { return !q.answer || R.now - (q.answeredAt || 0) < 7 * 864e5; });
}

/* ------------------------------------------------------------------ leads */
function mgLeads(R, leads) {
  var now = R.now, staffNums = R.staff.map(function (p) { return p.wa; }).filter(Boolean);
  var advisers = R.staff.filter(function (p) { return p.roles.indexOf('adviser') >= 0; });
  leads.forEach(function (l) {
    if (!l || !l.id || l.deleted || l.junk || l.jobId || l.closed || l.status === 'done') return;
    if (staffNums.indexOf(apIntl(l.phone)) >= 0) return;
    var msgs = (l.messages || []).filter(Boolean);
    var lastIn = null, i;
    for (i = msgs.length - 1; i >= 0; i--) { if (msgs[i].dir === 'in') { lastIn = msgs[i]; break; } }
    if (!lastIn || !lastIn.t || now - lastIn.t > 24 * 3600e3) return;
    if (msgs.slice(i + 1).some(function (m) { return m.dir === 'out' && m.status !== 'draft' && m.status !== 'failed'; })) return;
    var wait = now - lastIn.t, lp = R.leadPings[l.id];
    if (lp && lp.inT !== lastIn.t) lp = null;
    var who = l.name || l.handle || l.phone || 'a customer';
    if (!lp && wait >= R.S.leadPingMin * 60e3) {
      var p = mgPick(advisers, now);
      if (!p) return;                                    // out of hours: Sarah holds the fort
      var ok = p.wa ? R.say(p, '🧭 ' + p.name + ', ' + who + ' (' + apChannelLabel(l.channel) + ') has been waiting ' + Math.round(wait / 60e3) + ' min for a reply: "' +
        apOneLine(lastIn.text, 120) + '"\nPlease answer them in the Lead Inbox.\n— KITH Manager') : false;
      R.leadPings[l.id] = { inT: lastIn.t, at: now, to: p.name };
      mgAct(R, 'lead', null, p.name, (R.live ? '' : '(test — not sent) ') + (ok ? 'Pinged ' : 'Could not ping (no number) ') + p.name + ' — ' + who + ' waiting ' + Math.round(wait / 60e3) + ' min for a reply', l.id);
    } else if (lp && !lp.escalated && wait >= R.S.leadEscalateMin * 60e3) {
      lp.escalated = now;
      R.escal.push({ t: now, at: apTs(new Date(now)), leadId: l.id, name: lp.to, text: who + ' (' + apChannelLabel(l.channel) + ') — no reply after ' + Math.round(wait / 60e3) + ' min, ' + lp.to + ' pinged' });
      mgAct(R, 'escalate', null, 'Logan', 'Lead ' + who + ' still unanswered after ' + Math.round(wait / 60e3) + ' min — added to Logan\'s report', l.id);
    }
  });
  Object.keys(R.leadPings).forEach(function (k) { if (now - R.leadPings[k].at > 3 * 864e5) delete R.leadPings[k]; });
}

/* ---------------------------------------------------------------- reports */
function mgReports(R, cfg, jobs, limits) {
  var now = R.now, today = apLondon(new Date(now), 'yyyy-MM-dd');
  var mins = parseInt(apLondon(new Date(now), 'H'), 10) * 60 + parseInt(apLondon(new Date(now), 'm'), 10);
  var sent = cfg.reportsSent || {};
  var slot = (R.S.reports || []).filter(function (hm) { var m = mgMins(hm); return mins >= m && mins < m + 120 && !sent[today + ' ' + hm]; })[0];
  if (!slot) return;
  R.reportKey = today + ' ' + slot; R.reportAt = apTs(new Date(now));
  var text = mgReportText(R, cfg, jobs, limits, slot);
  R.report = text;
  if (R.logan && R.logan.wa) R.say(R.logan, text, null);
  mgAct(R, 'report', null, 'Logan', (R.live && R.logan && R.logan.wa ? '' : '(not sent) ') + slot + ' report', null, text);
}

function mgReportText(R, cfg, jobs, limits, slot) {
  var now = R.now, L = ['🧭 KITH Manager · ' + slot + ' report'];
  L.push(MG_DEPTS.map(function (d) { return d[0] + ' ' + jobs.filter(function (j) { return d[1].indexOf(j.stage) >= 0; }).length; }).join(' · '));
  var signoff = jobs.filter(function (j) { return j.stage === 'signoff'; }).length;
  var asks = R.pending.filter(function (q) { return !q.answer; });
  if (signoff || asks.length) {
    L.push('', '⏳ Waiting for you: ' + [signoff ? signoff + ' quote' + (signoff > 1 ? 's' : '') + ' to sign off' : '', asks.length ? asks.length + ' "is it done?" (' + asks.map(function (q) { return q.reg; }).join(', ') + ')' : ''].filter(Boolean).join(', '));
  }
  var esc = (cfg.escalations || []).filter(function (e) { return !e.reportedAt; }).concat(R.escal);
  if (esc.length) { L.push('', '🔴 No reply (' + esc.length + '):'); esc.slice(0, 10).forEach(function (e) { L.push('• ' + e.text); }); }
  var stuck = jobs.filter(function (j) {
    var rule = MG_STAGE_RULES[j.stage]; if (!rule) return false;
    var since = j.stage === 'booked' ? mgBookedDue(j, now) : mgStageSince(j);
    return since && now - since >= (parseFloat(limits[j.stage]) || rule.min) * 60e3;
  }).sort(function (a, b) { return mgStageSince(a) - mgStageSince(b); });
  if (stuck.length) {
    L.push('', '🐢 Over time (' + stuck.length + '):');
    stuck.slice(0, 10).forEach(function (j) { L.push('• ' + mgReg(j) + ' · ' + (MG_STAGE_NAME[j.stage] || j.stage) + ' · ' + mgAge(now - (j.stage === 'booked' ? mgBookedDue(j, now) : mgStageSince(j)))); });
    if (stuck.length > 10) L.push('…and ' + (stuck.length - 10) + ' more on the manager page');
  }
  var since = mgLastReportT(cfg);
  var acts = (cfg.activity || []).filter(function (a) { return a.t > since; }).concat(R.acts);
  var n = function (k) { return acts.filter(function (a) { return a.kind === k || (k === 'chase' && a.kind === 'chase2'); }).length; };
  L.push('', '✅ Since last report: ' + n('chase') + ' chases · ' + n('reply') + ' replies · ' + n('lead') + ' lead pings · ' + n('done') + ' jobs signed off as done');
  var noNum = R.staff.filter(function (p) { return !p.wa; }).map(function (p) { return p.name; });
  if (noNum.length) L.push('⚠ No WhatsApp number for: ' + noNum.join(', '));
  if (!R.live) L.push('', '(Manager is in TEST mode — nothing has been sent to staff)');
  return L.join('\n');
}
function mgLastReportT(cfg) {
  var acts = (cfg.activity || []).filter(function (a) { return a.kind === 'report'; });
  return acts.length ? acts[0].t : 0;
}

/* ---------------------------------------------------------------- helpers */
function mgAct(R, kind, j, name, text, leadId, body) {
  var a = { t: R.now, at: apTs(new Date(R.now)), kind: kind, name: name || '', text: text, test: !R.live };
  if (j) { a.jobId = j.id; a.reg = mgReg(j); a.stage = j.stage; }
  if (leadId) a.leadId = leadId;
  if (body) a.body = body;
  R.acts.push(a);
  if (j) { (R.jobLog[j.id] = R.jobLog[j.id] || []).push('🧭 Manager: ' + text); }
}
// Inbound WhatsApp messages by number (staff and Logan replying to Sarah's number)
function mgInbound(leads) {
  var by = {};
  leads.forEach(function (l) {
    var n = l && apIntl(l.phone); if (!n) return;
    (l.messages || []).forEach(function (m) { if (m && m.dir === 'in' && m.t && m.text) (by[n] = by[n] || []).push({ t: m.t, text: String(m.text) }); });
  });
  Object.keys(by).forEach(function (k) { by[k].sort(function (a, b) { return a.t - b.t; }); });
  return by;
}
function mgStageSince(j) {
  if (typeof j.stageAt === 'number' && j.stageAt > 0) return j.stageAt;
  var h = (j.stageHistory || []).filter(function (x) { return x && x.stage === j.stage; }).slice(-1)[0];
  if (h && h.at) return h.at;
  var p = Date.parse(j.stageAt || ''); return isNaN(p) ? 0 : p;
}
// When a booked car should have arrived: its booked time (or opening time) + the grace period
function mgBookedDue(j, now) {
  if (!j.bookedFor) return 0;
  var today = apLondon(new Date(now || Date.now()), 'yyyy-MM-dd');
  if (j.bookedFor > today) return 0;
  return apLondonMs(j.bookedFor, apOnWayTime(j, j.bookedFor));
}
function mgReg(j) { return String(j.reg || j.id || '').replace(/\s+/g, '').toUpperCase() || 'job'; }
function mgAge(ms) { var m = Math.round(ms / 60e3); return m < 90 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' days'; }
function mgTrimKeys(o, n) { var k = Object.keys(o).sort(); while (k.length > n) delete o[k.shift()]; }
