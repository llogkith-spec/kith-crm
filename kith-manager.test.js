/* Tests for kith-manager.gs — runs the real autopilot + manager inside Node
   with fake Apps Script services and a fake Supabase.
   Run: node kith-manager.test.js */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const T = (s) => Date.parse(s);            // ISO with Z — November, so London = UTC

function world(opts) {
  opts = opts || {};
  const rows = {}; let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 10, 30, 0, 0, 0) + (++clock)).toISOString();
  const put = (id, data) => { rows[id] = { data: JSON.parse(JSON.stringify(data)), updated_at: stamp() }; };
  const props = Object.assign({ SB_URL: 'https://sb.test', SB_KEY: 'anon', META_TOKEN: 'tok', PHONE_ID: '123', AUTOPILOT: 'on', MANAGER: 'on' }, opts.props || {});
  const resp = (code, obj) => ({ getResponseCode: () => code, getContentText: () => obj == null ? '' : JSON.stringify(obj) });
  const UrlFetchApp = { fetch(url, o) {
    o = o || {}; const method = (o.method || 'get').toLowerCase(); const body = o.payload ? JSON.parse(o.payload) : null;
    const u = new URL(url); const q = u.searchParams;
    if (!u.pathname.endsWith('/rest/v1/jobs')) return resp(404, null);
    if (method === 'get') {
      if (q.get('id')) { const id = q.get('id').replace(/^eq\./, ''); const r = rows[id]; return resp(200, r ? [{ data: r.data, updated_at: r.updated_at }] : []); }
      const st = (q.get('data->>stage') || '').replace(/^in\.\(|\)$/g, '').split(',');
      return resp(200, Object.keys(rows).filter(id => rows[id].data && st.includes(rows[id].data.stage)).map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at })));
    }
    if (method === 'post') { body.forEach(r => put(r.id, r.data)); return resp(201, body); }
    if (method === 'patch') {
      const id = q.get('id').replace(/^eq\./, ''); const want = (q.get('updated_at') || '').replace(/^eq\./, '');
      const r = rows[id]; if (!r || r.updated_at !== want) return resp(200, []);
      r.data = body.data; r.updated_at = stamp(); return resp(200, [{ id, data: r.data }]);
    }
    return resp(405, null);
  } };
  const store = {}; const cache = { get: k => (k in store ? store[k] : null), put: (k, v) => { store[k] = v; }, remove: k => { delete store[k]; } };
  const fmt = (d, tz, f) => {
    const p = k => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: tz || 'Europe/London' }, k)).format(d);
    if (f === 'yyyy-MM-dd') return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
    if (f === 'u') return String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p({ weekday: 'short' })) + 1);
    if (f === 'H') return String(parseInt(p({ hour: '2-digit', hour12: false }), 10) % 24);
    if (f === 'm') return String(parseInt(p({ minute: '2-digit' }), 10));
    return p({ day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + p({ hour: '2-digit', minute: '2-digit', hour12: false });
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {} }, JSON, Date, Math, String, Number, Array, Object, RegExp, parseFloat, parseInt, encodeURIComponent, isNaN,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null) }) },
    UrlFetchApp, CacheService: { getScriptCache: () => cache },
    Utilities: { sleep() {}, formatDate: fmt },
  };
  vm.createContext(ctx);
  for (const f of ['kith-autopilot.gs', 'kith-manager.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
  const staff = [
    { name: 'Logan', wa: '447700900001', roles: ['director'], always: true },
    { name: 'Paul', wa: '447700900002', roles: ['parts'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' },
    { name: 'Sudha', wa: '447700900003', roles: ['workshop'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' },
    { name: 'Ali', wa: '2348126024190', roles: ['adviser'], days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', tz: 'Africa/Lagos' }
  ];
  put('__manager__', { staff: opts.staff || staff, settings: opts.settings || {} });
  put('__leads__', { leads: opts.leads || [] });
  put('__outbox__', { msgs: [] });
  (opts.jobs || []).forEach(j => put(j.id, j));
  return {
    rows, ctx,
    run(at) { const out = { notes: [] }; ctx.mgrStep(out, T(at)); return out; },
    outbox() { return rows.__outbox__.data.msgs.filter(m => !/KITH Manager · \d\d:\d\d report/.test(m.text)); },
    all() { return rows.__outbox__.data.msgs; },
    mgr() { return rows.__manager__.data; },
    job(id) { return rows[id].data; },
    staffSays(phone, at, text) {
      const L = rows.__leads__.data; let l = L.leads.find(x => x.phone === phone);
      if (!l) { l = { id: 'L' + phone, phone, channel: 'whatsapp', messages: [] }; L.leads.push(l); }
      l.messages.push({ dir: 'in', t: T(at), text });
    }
  };
}

// Monday 30 Nov 2026
console.log('1. Chase → chase again after 20 min → Logan\'s report');
{
  const w = world({ jobs: [{ id: 'J1', reg: 'AB12 CDE', make: 'Ford', model: 'Focus', stage: 'po', stageAt: T('2026-11-30T08:00:00Z'), partsBy: 'Paul' }] });
  w.run('2026-11-30T09:00:00Z');
  ok(w.outbox().length === 0, 'not chased before the 2 h limit');
  w.run('2026-11-30T10:05:00Z');
  ok(w.outbox().length === 1 && w.outbox()[0].to === '447700900002', 'Paul chased first');
  ok(/AB12CDE/.test(w.outbox()[0].text) && /POs still need raising/.test(w.outbox()[0].text), 'chase names the reg and what is needed');
  ok(w.job('J1').log.some(l => /Chased Paul/.test(l.s)), 'chase written to the job log');
  ok(w.mgr().activity.some(a => a.kind === 'chase' && a.name === 'Paul'), 'chase on the manager activity list');
  w.run('2026-11-30T10:15:00Z');
  ok(w.outbox().length === 1, 'no second chase before 20 min');
  w.run('2026-11-30T10:26:00Z');
  ok(w.outbox().length === 2 && /chasing again/.test(w.outbox()[0].text), 'chased again after 20 min');
  w.run('2026-11-30T10:40:00Z');
  ok(w.outbox().length === 2, 'only chased twice');
  w.run('2026-11-30T10:47:00Z');
  ok((w.mgr().escalations || []).length === 1, 'goes on Logan\'s report after another 20 min');
  ok(w.outbox().length === 2, 'Logan not messaged straight away (summary only)');
  w.run('2026-11-30T11:30:00Z');
  ok((w.mgr().escalations || []).length === 1, 'escalated once only');
}

console.log('2. A reply stops the chase; "done" asks Logan; YES moves to Work Complete');
{
  const w = world({ jobs: [{ id: 'J2', reg: 'XY34ZZZ', name: 'Sam', work: 'Front pads', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T12:01:00Z');
  ok(w.outbox().length === 1 && w.outbox()[0].to === '447700900003', 'Sudha chased on a job in progress 4 h');
  w.staffSays('447700900003', '2026-11-30T12:10:00Z', 'All done, car is finished');
  w.run('2026-11-30T12:11:00Z');
  ok(w.job('J2').stage === 'inprog', 'the manager did NOT mark it done itself');
  const ask = w.outbox()[0];
  ok(ask.to === '447700900001' && /Is this job done\?/.test(ask.text) && /YES XY34ZZZ/.test(ask.text), 'asked Logan only');
  ok(w.mgr().pending.length === 1, 'question waiting for Logan');
  w.run('2026-11-30T12:35:00Z');
  ok(!w.outbox().some(m => /chasing again/.test(m.text)), 'no second chase after a reply');
  w.staffSays('447700900001', '2026-11-30T12:40:00Z', 'Yes XY34ZZZ');
  w.run('2026-11-30T12:41:00Z');
  ok(w.job('J2').stage === 'done', 'Logan\'s YES moves it to Work Complete');
  ok(w.job('J2').stageHistory.slice(-1)[0].by === 'Logan (WhatsApp, via Manager)', 'stage history says why');
  ok(w.job('J2').log.some(l => /Logan confirmed on WhatsApp/.test(l.s) && /had said/.test(l.s)), 'job log keeps the audit trail');
}

console.log('3. NO keeps the job where it is');
{
  const w = world({ jobs: [{ id: 'J3', reg: 'NO11AAA', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T12:01:00Z');
  w.staffSays('447700900003', '2026-11-30T12:05:00Z', 'done');
  w.run('2026-11-30T12:06:00Z');
  w.staffSays('447700900001', '2026-11-30T12:20:00Z', 'no');
  w.run('2026-11-30T12:21:00Z');
  ok(w.job('J3').stage === 'inprog', 'still in progress after NO');
  ok(w.job('J3').log.some(l => /NOT done yet/.test(l.s)), 'NO logged on the job');
}

console.log('4. Only chases people on shift');
{
  const w = world({ jobs: [{ id: 'J4', reg: 'LATE1', stage: 'po', stageAt: T('2026-11-30T14:00:00Z') }] });
  w.run('2026-11-30T17:30:00Z');
  ok(w.outbox().length === 0, 'Paul off shift at 17:30 — not chased');
  w.run('2026-12-01T08:01:00Z');
  ok(w.outbox().length === 1 && w.outbox()[0].to === '447700900002', 'chased when his shift starts');
  const w2 = world({ jobs: [{ id: 'J5', reg: 'SUN1', stage: 'po', stageAt: T('2026-11-28T08:00:00Z') }] });
  w2.run('2026-11-29T11:00:00Z');
  ok(w2.outbox().length === 0, 'nobody chased on Sunday');
}

console.log('5. Booked car not in by its time');
{
  const w = world({ jobs: [{ id: 'J6', reg: 'BK1', stage: 'booked', stageAt: T('2026-11-20T08:00:00Z'), bookedFor: '2026-11-30', bookedTime: '09:00' }] });
  w.run('2026-11-30T09:30:00Z');
  ok(w.outbox().length === 0, 'not before its time + 1 h');
  w.run('2026-11-30T10:01:00Z');
  ok(w.outbox().length === 1 && /is the car in\?/.test(w.outbox()[0].text), 'workshop asked if the car is in');
  const w2 = world({ jobs: [{ id: 'J7', reg: 'BK2', stage: 'booked', stageAt: T('2026-11-20T08:00:00Z'), bookedFor: '2026-12-05' }] });
  w2.run('2026-11-30T12:00:00Z');
  ok(w2.outbox().length === 0, 'future booking left alone');
}

console.log('6. Leads: ping the on-shift adviser at 5 min, report at 15');
{
  const w = world({ leads: [{ id: 'LD1', name: 'Jo', phone: '447700911111', channel: 'whatsapp', messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'how much for a clutch' }] }] });
  w.run('2026-11-30T10:03:00Z');
  ok(w.outbox().length === 0, 'not before 5 min');
  w.run('2026-11-30T10:06:00Z');
  ok(w.outbox().length === 1 && w.outbox()[0].to === '2348126024190' && /Jo/.test(w.outbox()[0].text), 'Ali pinged (on shift in Lagos time)');
  w.run('2026-11-30T10:08:00Z');
  ok(w.outbox().length === 1, 'pinged once');
  w.run('2026-11-30T10:16:00Z');
  ok((w.mgr().escalations || []).some(e => /Jo/.test(e.text)), 'on Logan\'s report after 15 min');
  const w2 = world({ leads: [{ id: 'LD2', name: 'Kim', phone: '447700922222', channel: 'whatsapp', messages: [
    { dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'hi' }, { dir: 'out', t: T('2026-11-30T10:00:40Z'), text: 'Hi Kim!', status: 'sent' }] }] });
  w2.run('2026-11-30T10:10:00Z');
  ok(w2.outbox().length === 0, 'answered lead left alone');
  const w3 = world({ leads: [{ id: 'LD3', name: 'Night', phone: '447700933333', channel: 'whatsapp', messages: [{ dir: 'in', t: T('2026-11-30T22:00:00Z'), text: 'hi' }] }] });
  w3.run('2026-11-30T22:10:00Z');
  ok(w3.outbox().length === 0, 'out of hours: Sarah holds the fort, nobody pinged');
  const w4 = world({ leads: [{ id: 'LD4', name: 'Staff', phone: '447700900002', channel: 'whatsapp', messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'ok will do' }] }] });
  w4.run('2026-11-30T10:10:00Z');
  ok(w4.outbox().length === 0, 'staff messages are not treated as leads');
}

console.log('7. Reports at 10:00, 13:00 and 17:00');
{
  const w = world({ jobs: [{ id: 'J8', reg: 'RP1', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') }, { id: 'J9', reg: 'SG1', stage: 'signoff', stageAt: T('2026-11-30T05:00:00Z') }] });
  w.run('2026-11-30T09:59:00Z');
  ok(!w.all().some(m => /report/.test(m.text)), 'no report before 10:00');
  w.run('2026-11-30T10:00:00Z');
  const rep = w.all().find(m => /10:00 report/.test(m.text));
  ok(rep && rep.to === '447700900001', '10:00 report to Logan');
  ok(rep && /1 quote to sign off/.test(rep.text) && /RP1/.test(rep.text), 'report has sign-offs and over-time jobs');
  w.run('2026-11-30T10:01:00Z');
  ok(w.all().filter(m => /report/.test(m.text)).length === 1, 'sent once');
  w.run('2026-11-30T13:00:00Z');
  ok(w.all().some(m => /13:00 report/.test(m.text)), 'lunchtime report');
  w.run('2026-11-30T17:02:00Z');
  ok(w.all().some(m => /17:00 report/.test(m.text)), '5pm report');
}

console.log('8. Test mode sends nothing but records everything');
{
  const w = world({ props: { MANAGER: 'test' }, jobs: [{ id: 'J10', reg: 'TS1', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') }] });
  w.run('2026-11-30T09:00:00Z');
  ok(w.outbox().length === 0, 'nothing queued');
  ok(w.mgr().activity.some(a => a.kind === 'chase' && /test — not sent/.test(a.text)), 'would-chase on the activity list');
  ok(w.job('J10').mgrTest && !w.job('J10').mgr, 'test state kept apart from live state');
  const off = world({ props: { MANAGER: 'off' }, jobs: [{ id: 'J11', reg: 'OF1', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') }] });
  off.run('2026-11-30T09:00:00Z');
  ok(!off.mgr().activity, 'off does nothing');
}

console.log('9. Moving stage resets the chase');
{
  const w = world({ jobs: [{ id: 'J12', reg: 'MV1', stage: 'po', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T10:05:00Z');
  const j = w.rows.J12.data; j.stage = 'raised'; j.stageAt = T('2026-11-30T10:10:00Z');
  w.run('2026-11-30T10:30:00Z');
  ok(w.outbox().length === 1, 'no "chasing again" after the job moved on');
}

console.log('10. Staff numbers are kept away from Sarah and triage');
{
  const w = world({});
  w.run('2026-11-30T09:00:00Z');
  ok(w.ctx.apIsStaff('447700900003') && w.ctx.apIsStaff('07700900002'), 'roster numbers count as staff');
  ok(!w.ctx.apIsStaff('447700955555'), 'customers are not staff');
}

console.log('\n' + (fail ? '✗' : '✓') + ' ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
