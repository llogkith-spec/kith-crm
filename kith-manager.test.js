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
      const all = Object.keys(rows).sort().filter(id => rows[id].data && st.includes(rows[id].data.stage)).map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at }));
      const lim = Math.min(+q.get('limit') || 1000, opts.cap || 1000), off = +q.get('offset') || 0;   // Supabase caps at 1000
      return resp(200, all.slice(off, off + lim));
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
    { name: 'Logan', wa: '447700900001', roles: ['director', 'estimator', 'workshop', 'accounts'], days: [0, 1, 2, 3, 4, 5, 6], start: '14:00', end: '20:00', alwaysFor: ['director'] },
    { name: 'Paul', wa: '447700900002', roles: ['parts'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' },
    { name: 'Sudha', wa: '447700900003', roles: ['workshop', 'accounts'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '14:00' },
    { name: 'Elvis', wa: '447700900004', roles: ['estimator'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' },
    { name: 'Ali', wa: '2348126024190', roles: ['adviser'], days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', tz: 'Africa/Lagos' }
  ];
  put('__manager__', { staff: opts.staff || staff, settings: Object.assign({ daily: [], reports: [] }, opts.settings || {}) });
  if (opts.pos) put('__pos__', { pos: opts.pos });
  if (opts.subs) put('__subs__', { subs: opts.subs });
  put('__leads__', { leads: opts.leads || [] });
  put('__outbox__', { msgs: [] });
  (opts.jobs || []).forEach(j => put(j.id, j));
  return {
    rows, ctx,
    run(at) { const out = { notes: [] }; ctx.mgrStep(out, T(at)); return out; },
    outbox() { return rows.__outbox__.data.msgs; },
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


const to = (w, n) => w.outbox().filter(m => m.to === n);
const L = '447700900001', P = '447700900002', SU = '447700900003', EL = '447700900004', ALI = '2348126024190';

// Monday 30 Nov 2026
console.log('1. Chase → once more after 20 min → Logan\'s report');
{
  const w = world({ jobs: [{ id: 'J1', reg: 'AB12 CDE', make: 'Ford', model: 'Focus', stage: 'po', stageAt: T('2026-11-30T08:00:00Z'), partsBy: 'Paul' }] });
  w.run('2026-11-30T09:00:00Z'); ok(w.outbox().length === 0, 'not before the 2 h limit');
  w.run('2026-11-30T10:05:00Z');
  ok(w.outbox().length === 1 && w.outbox()[0].to === P, 'Paul asked first');
  ok(/AB12CDE/.test(w.outbox()[0].text) && /POs still need raising/.test(w.outbox()[0].text) && /— Joseph/.test(w.outbox()[0].text), 'names the reg, the step, signed Joseph');
  ok(w.job('J1').log.some(l => /Joseph: Asked Paul/.test(l.s)), 'in the job log');
  w.run('2026-11-30T10:15:00Z'); ok(w.outbox().length === 1, 'not again before 20 min');
  w.run('2026-11-30T10:26:00Z'); ok(w.outbox().length === 2 && /following up/.test(w.outbox()[0].text), 'asked again at 20 min');
  w.run('2026-11-30T10:47:00Z');
  ok((w.mgr().escalations || []).length === 1 && w.outbox().length === 2, 'on Logan\'s report, not messaged instantly');
}

console.log('2. Paul replies with a reason — logged, chase stops');
{
  const w = world({ jobs: [{ id: 'J2', reg: 'RS1', stage: 'po', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T10:05:00Z');
  w.staffSays(P, '2026-11-30T10:10:00Z', 'waiting on the supplier to call back');
  w.run('2026-11-30T10:11:00Z');
  ok(w.job('J2').log.some(l => /Paul replied to Joseph: "waiting on the supplier/.test(l.s)), 'reason on the job');
  w.run('2026-11-30T10:40:00Z'); ok(w.outbox().length === 1, 'no second chase after a reply');
  w.run('2026-11-30T12:12:00Z'); ok(w.outbox().length === 2, 'asked again once the limit passes after the reply');
}

console.log('3. Sudha says done → Work Complete, Sarah tells the customer');
{
  const w = world({ jobs: [{ id: 'J3', reg: 'XY34ZZZ', name: 'Sam Smith', phone: '07700911111', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T12:01:00Z'); ok(to(w, SU).length === 1, 'Sudha asked how it\'s going');
  w.staffSays(SU, '2026-11-30T12:10:00Z', 'All done');
  w.run('2026-11-30T12:11:00Z');
  ok(w.job('J3').stage === 'done', 'her word moves it on');
  ok(w.job('J3').stageHistory.slice(-1)[0].by.indexOf('Joseph') === 0, 'stage history says Joseph and why');
  const r = w.outbox().find(m => m.kind === 'car_ready');
  ok(r && r.to === '447700911111' && /ready to collect/.test(r.text) && /Sarah/.test(r.text), 'Sarah tells the customer');
  ok(!to(w, L).length, 'Logan not asked');
}

console.log('4. Someone else says done → asks Sudha (or Logan after 2pm)');
{
  const w = world({ jobs: [{ id: 'J4', reg: 'AW1', stage: 'authwait', stageAt: T('2026-11-30T09:00:00Z') }] });
  w.run('2026-11-30T10:01:00Z'); ok(to(w, ALI).length === 1, 'adviser asked about the authority');
  w.staffSays(ALI, '2026-11-30T10:05:00Z', 'customer said yes and it is done');
  w.run('2026-11-30T10:06:00Z');
  ok(w.job('J4').stage === 'authwait' && to(w, SU).some(m => /Is this job done\?/.test(m.text)), 'Sudha asked to confirm');
  w.staffSays(SU, '2026-11-30T10:20:00Z', 'yes');
  w.run('2026-11-30T10:21:00Z');
  ok(w.job('J4').stage === 'done', 'her YES moves it');
}

console.log('5. Handover: workshop questions go to Logan 14:00–20:00, then wait');
{
  const w = world({ jobs: [{ id: 'J5', reg: 'HO1', stage: 'checkin', stageAt: T('2026-11-30T14:10:00Z') }] });
  w.run('2026-11-30T14:45:00Z'); ok(to(w, L).length === 1 && !to(w, SU).length, 'Logan asked after 2pm');
  const w2 = world({ jobs: [{ id: 'J6', reg: 'HO2', stage: 'checkin', stageAt: T('2026-11-30T20:10:00Z') }] });
  w2.run('2026-11-30T21:00:00Z'); ok(w2.outbox().length === 0, 'nobody after 8pm');
  w2.run('2026-12-01T08:01:00Z'); ok(to(w2, SU).length === 1, 'Sudha in the morning');
  const w3 = world({ jobs: [{ id: 'J7', reg: 'HO3', stage: 'checkin', stageAt: T('2026-11-30T13:00:00Z') }] });
  w3.run('2026-11-30T13:31:00Z'); ok(to(w3, SU).length === 1, 'Sudha at 13:31');
  w3.run('2026-11-30T14:05:00Z'); ok(to(w3, L).length === 1, 'her shift ended — the follow-up goes to Logan');
}

console.log('6. Booked car: IN → Check-In · NOT HERE → Sarah asks the customer');
{
  const w = world({ jobs: [{ id: 'B1', reg: 'BK1', stage: 'booked', stageAt: T('2026-11-20T08:00:00Z'), bookedFor: '2026-11-30', bookedTime: '09:00', phone: '07700922222', name: 'Kim' },
                           { id: 'B2', reg: 'BK2', stage: 'booked', stageAt: T('2026-11-20T08:00:00Z'), bookedFor: '2026-11-30', bookedTime: '09:00', phone: '07700933333', name: 'Lee' }] });
  w.run('2026-11-30T09:30:00Z'); ok(w.outbox().length === 0, 'not before time + 1 h');
  w.run('2026-11-30T10:01:00Z'); ok(to(w, SU).length === 2, 'Sudha asked about both');
  w.staffSays(SU, '2026-11-30T10:05:00Z', 'BK1 in');
  w.staffSays(SU, '2026-11-30T10:06:00Z', 'BK2 not here');
  w.run('2026-11-30T10:07:00Z');
  ok(w.job('B1').stage === 'checkin', 'BK1 moved to check-in (reply matched by reg)');
  ok(w.outbox().some(m => m.kind === 'noshow' && m.to === '447700933333' && /still coming in/.test(m.text)), 'Sarah asks Lee if they\'re coming');
  ok(w.job('B2').stage === 'booked', 'BK2 stays booked');
}

console.log('7. Sign-off: the whole job to Logan, YES sends the quote');
{
  const w = world({ jobs: [{ id: 'S1', reg: 'SG12ABC', make: 'VW', model: 'Golf', name: 'Jo Bloggs', phone: '07700944444', work: 'Front pads and discs', stage: 'signoff', stageAt: T('2026-11-30T10:00:00Z'),
    srtLines: [{ op: 'Front pads', charged: 0.8 }, { op: 'Front discs', charged: 0.6 }], labourCost: 98, parts: [{ name: 'Pads', price: 24, qty: 1 }, { name: 'Discs', price: 30, qty: 2 }],
    quote: 312.5, rangeLow: 250, rangeHigh: 340, assignedEstimator: 'Elvis' }] });
  w.run('2026-11-30T10:02:00Z');
  const pack = to(w, L)[0];
  ok(pack && /Sign-off: SG12ABC \(VW Golf\)/.test(pack.text), 'Logan gets the pack');
  ok(pack && /Front pads 0\.8 h/.test(pack.text) && /Discs ×2 £60\.00/.test(pack.text) && /£312\.50 inc VAT/.test(pack.text) && /£250–£340/.test(pack.text) && /Elvis/.test(pack.text), 'labour, parts at cost, total, range, estimator');
  w.run('2026-11-30T10:20:00Z'); ok(to(w, L).length === 1, 'no reminder before 30 min');
  w.run('2026-11-30T10:33:00Z'); ok(to(w, L).length === 2 && /Still waiting/.test(to(w, L)[0].text), 'reminder at 30 min');
  w.staffSays(L, '2026-11-30T10:40:00Z', 'Yes SG12 ABC');
  w.run('2026-11-30T10:41:00Z');
  ok(w.job('S1').stage === 'contacted' && w.job('S1').signedOffBy === 'Logan (WhatsApp, via Joseph)', 'approved and moved to Quote sent');
  const q = w.outbox().find(m => m.kind === 'quote');
  ok(q && q.to === '447700944444' && /£312\.50/.test(q.text), 'quote handed to Sarah');
  w.run('2026-11-30T11:30:00Z'); ok(to(w, L).length === 2, 'no more reminders');
}

console.log('8. Sign-off: NO with a note goes back to the estimator');
{
  const w = world({ jobs: [{ id: 'S2', reg: 'NO12XYZ', stage: 'signoff', stageAt: T('2026-11-30T10:00:00Z'), quote: 200, assignedEstimator: 'Elvis' }] });
  w.run('2026-11-30T10:02:00Z');
  w.staffSays(L, '2026-11-30T10:10:00Z', 'no NO12XYZ labour should be 2 hours');
  w.run('2026-11-30T10:11:00Z');
  ok(w.job('S2').stage === 'labour' && /labour should be 2 hours/.test(w.job('S2').signOffNote), 'back to labour with the note');
  ok(to(w, EL).some(m => /labour should be 2 hours/.test(m.text)), 'Elvis told what to change');
}

console.log('9. Reply routing: "Aisha …" never answers Joseph');
{
  const w = world({ jobs: [{ id: 'R1', reg: 'RT1', stage: 'po', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T10:05:00Z');
  w.staffSays(P, '2026-11-30T10:06:00Z', 'Aisha, paid the supplier');
  w.run('2026-11-30T10:07:00Z');
  ok(!w.job('R1').log.some(l => /replied/.test(l.s)), 'Aisha message not taken as the answer');
  w.staffSays(P, '2026-11-30T10:08:00Z', 'Joseph, raising them now');
  w.run('2026-11-30T10:09:00Z');
  ok(w.job('R1').log.some(l => /replied to Joseph: "raising them now"/.test(l.s)), 'Joseph-named reply taken, name stripped');
}

console.log('10. Subcontractors');
{
  const w = world({ jobs: [{ id: 'SC1', reg: 'SC1', stage: 'soraised', stageAt: T('2026-11-30T09:00:00Z') }],
    subs: [{ id: 'SUB1', contractor: 'Ace Glass', work: 'windscreen', jobId: 'SC1', reg: 'SC1', date: '', status: 'Booked' },
           { id: 'SUB2', contractor: 'Tyre Man', work: 'alignment', jobId: 'SC1', reg: 'SC1', date: '2026-12-01', status: 'Booked' }] });
  w.run('2026-11-30T09:05:00Z');
  ok(to(w, SU).some(m => /please book Ace Glass in for SC1/.test(m.text)), 'Sudha asked to book the undated one');
  ok(to(w, SU).some(m => /Tyre Man.*booked for tomorrow/.test(m.text)), 'reminded about tomorrow\'s');
  w.run('2026-11-30T09:30:00Z'); ok(to(w, SU).length === 2, 'asked once');
}

console.log('11. Aisha: returns refunded or credited');
{
  const pos = [{ id: 'PO1', num: 'PO-101', supplier: 'Euro Car Parts', jobId: '', status: 'Return Requested', returnAt: '26 Nov 2026, 10:00', items: [{ name: 'Pads', price: 30, qty: 1, returned: true }] },
               { id: 'PO2', num: 'PO-102', supplier: 'GSF', status: 'Returned', returnAt: '29 Nov 2026, 10:00', items: [{ name: 'Disc', price: 40, qty: 1 }] }];
  const w = world({ pos });
  w.run('2026-11-30T09:00:00Z');
  const a = to(w, SU);
  ok(a.length === 1 && /PO-101 to Euro Car Parts \(£30\.00\)/.test(a[0].text) && /— Aisha/.test(a[0].text), 'asks about the 4-day-old return, signed Aisha');
  w.staffSays(SU, '2026-11-30T09:10:00Z', 'credit on the account');
  w.run('2026-11-30T09:11:00Z');
  ok(w.rows.__pos__.data.pos[0].creditReceived === true && /told Aisha/.test(w.rows.__pos__.data.pos[0].statusLog.slice(-1)[0]), 'marked credited in the CRM');
  ok(!w.rows.__pos__.data.pos[1].creditReceived, 'the 1-day-old one left alone');
}

console.log('12. Ask Joseph / Aisha');
{
  const w = world({ jobs: [{ id: 'Q1', reg: 'AB12CDE', make: 'VW', model: 'Golf', name: 'Jo', stage: 'raised', stageAt: T('2026-11-30T08:00:00Z'), bookedFor: '2026-12-02', quote: 300 }],
    pos: [{ id: 'PO9', num: 'PO-9', supplier: 'Euro Car Parts', jobId: 'Q1', status: 'Ordered', eta: '2026-12-01', items: [{ name: 'Clutch kit', qty: 1, price: 120 }], pay: { state: 'to-pay' } }],
    subs: [{ id: 'S9', contractor: 'Ace Glass', work: 'windscreen', jobId: 'Q1', date: '2026-12-01', status: 'Booked' }] });
  w.staffSays(L, '2026-11-30T10:00:00Z', 'Joseph, AB12 CDE');
  w.run('2026-11-30T10:01:00Z');
  const r = to(w, L).find(m => /Stage: POs raised/.test(m.text));
  ok(r && /PO PO-9: Euro Car Parts · Ordered · ETA 2026-12-01 · Clutch kit/.test(r.text) && /SO: Ace Glass/.test(r.text) && /Booked: 2026-12-02/.test(r.text), 'full picture with PO, ETA, SO and booking');
  w.staffSays(L, '2026-11-30T10:05:00Z', 'Joseph, the golf');
  w.run('2026-11-30T10:06:00Z'); ok(to(w, L).filter(m => /Stage: POs raised/.test(m.text)).length === 2, 'finds it by model');
  w.staffSays(L, '2026-11-30T10:07:00Z', 'Aisha, what do we owe?');
  w.run('2026-11-30T10:08:00Z');
  ok(to(w, L).some(m => /We owe 1 supplier PO/.test(m.text) && /Euro Car Parts £144\.00/.test(m.text) && /— Aisha/.test(m.text)), 'Aisha answers what we owe');
  w.staffSays(L, '2026-11-30T10:09:00Z', 'thanks');
  w.run('2026-11-30T10:10:00Z'); ok(to(w, L).length === 3, 'un-named messages aren\'t treated as questions');
}

console.log('13. Leads: 5 min for new enquiries, 60 min on live jobs');
{
  const w = world({ leads: [{ id: 'LD1', name: 'Jo', phone: '447700911111', channel: 'whatsapp', messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'clutch price?' }] },
                            { id: 'LD2', name: 'Kim', phone: '447700922222', channel: 'whatsapp', jobId: 'X', messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'when is it ready' }] }] });
  w.run('2026-11-30T10:06:00Z'); ok(to(w, ALI).length === 1 && /Jo/.test(to(w, ALI)[0].text), 'new enquiry pinged at 5 min');
  w.run('2026-11-30T10:30:00Z'); ok(to(w, ALI).length === 1, 'live-job customer not yet');
  w.run('2026-11-30T11:01:00Z'); ok(to(w, ALI).length === 2 && /Kim .*live job/.test(to(w, ALI)[0].text), 'live-job customer at 60 min');
  const w3 = world({ leads: [{ id: 'LD3', name: 'Night', phone: '447700933333', channel: 'whatsapp', messages: [{ dir: 'in', t: T('2026-11-30T22:00:00Z'), text: 'hi' }] }] });
  w3.run('2026-11-30T22:10:00Z'); ok(!to(w3, ALI).length && to(w3, L).length === 1, 'out of hours: no adviser pinged, only Logan (no quiet hours)');
}

console.log('14. Sudha\'s daily checks and Logan\'s reports');
{
  const w = world({ settings: { daily: ['08:10', '12:00', '13:45'], reports: ['10:00', '13:00', '17:00'] },
    jobs: [{ id: 'RP1', reg: 'RP1', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') }] });
  w.run('2026-11-30T08:05:00Z'); ok(!to(w, SU).some(m => /check/.test(m.text)), 'nothing before 08:10');
  w.run('2026-11-30T08:10:00Z'); ok(to(w, SU).some(m => /Morning check, Sudha: any cars in that aren't on the CRM/.test(m.text)), '08:10 check');
  w.staffSays(SU, '2026-11-30T08:20:00Z', 'NONE');
  w.run('2026-11-30T08:21:00Z'); ok(w.mgr().activity.some(a => /answered the 08:10 check: "NONE"/.test(a.text)), 'answer logged');
  w.run('2026-11-30T10:00:00Z');
  const rep = to(w, L).find(m => /Joseph · 10:00 report/.test(m.text));
  ok(rep && /Over time/.test(rep.text) && /RP1/.test(rep.text), '10:00 report with over-time jobs');
  w.run('2026-11-30T12:00:00Z'); ok(to(w, SU).some(m => /Midday check/.test(m.text)), 'midday check');
  w.run('2026-11-30T13:45:00Z'); ok(to(w, SU).some(m => /Before you go, Sudha/.test(m.text)), '13:45 before-you-go check');
  w.run('2026-11-30T17:00:00Z'); ok(to(w, L).some(m => /17:00 report/.test(m.text)), '5pm report');
}

console.log('15. Test mode and the rest');
{
  const w = world({ props: { MANAGER: 'test' }, jobs: [{ id: 'T1', reg: 'TS1', stage: 'inprog', stageAt: T('2026-11-30T05:00:00Z') }] });
  w.run('2026-11-30T09:00:00Z');
  ok(w.outbox().length === 0 && w.mgr().activity.some(a => /test — not sent/.test(a.text)), 'test: nothing sent, all listed');
  w.staffSays(SU, '2026-11-30T09:05:00Z', 'done');
  w.run('2026-11-30T09:06:00Z');
  ok(w.job('T1').stage === 'inprog', 'test: stages never change');
  const off = world({ props: { MANAGER: 'off' }, jobs: [{ id: 'T2', reg: 'OF1', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') }] });
  off.run('2026-11-30T09:00:00Z'); ok(!off.mgr().activity, 'off does nothing');
  const w2 = world({ jobs: [{ id: 'M1', reg: 'MV1', stage: 'po', stageAt: T('2026-11-30T08:00:00Z') }] });
  w2.run('2026-11-30T10:05:00Z');
  const j = w2.rows.M1.data; j.stage = 'raised'; j.stageAt = T('2026-11-30T10:10:00Z');
  w2.run('2026-11-30T10:30:00Z'); ok(w2.outbox().length === 1, 'moving stage resets the chase');
  ok(w2.ctx.apIsStaff(SU) && w2.ctx.apIsStaff('07700900002') && !w2.ctx.apIsStaff('447700955555'), 'roster numbers kept away from Sarah');
}

console.log('16. Reads every job, past the 1000-row cap');
{
  const jobs = []; for (let i = 0; i < 5; i++) jobs.push({ id: 'P' + i, reg: 'PG' + i, stage: 'po', stageAt: T('2026-11-30T05:00:00Z') });
  const w = world({ cap: 2, jobs }); w.ctx.MG_PAGE = 2;
  w.run('2026-11-30T09:00:00Z'); w.run('2026-11-30T09:01:00Z'); w.run('2026-11-30T09:02:00Z');   // 2 a minute per person
  ok(w.mgr().activity.filter(a => a.kind === 'chase').length === 5, 'all 5 jobs chased with a 2-row page cap');
}

console.log('17. Logan covers mornings when Sudha is off; repeat no-replies get warned');
{
  const staff = [
    { name: 'Logan', wa: L, roles: ['director', 'workshop', 'accounts'], days: [0, 1, 2, 3, 4, 5, 6], start: '14:00', end: '20:00', alwaysFor: ['director'], coverFrom: '08:00' },
    { name: 'Sudha', wa: SU, roles: ['workshop', 'accounts'], days: [1, 2, 3, 4, 5], start: '08:00', end: '14:00' },
    { name: 'Paul', wa: P, roles: ['parts'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' }];
  const w = world({ staff, jobs: [{ id: 'C1', reg: 'SAT1', stage: 'checkin', stageAt: T('2026-12-05T08:00:00Z') }] });   // Saturday
  w.run('2026-12-05T09:00:00Z'); ok(to(w, L).length === 1 && !to(w, SU).length, 'Saturday morning: Logan asked, Sudha off');
  const w2 = world({ staff, jobs: [{ id: 'C2', reg: 'MON1', stage: 'checkin', stageAt: T('2026-11-30T08:00:00Z') }] });
  w2.run('2026-11-30T09:00:00Z'); ok(to(w2, SU).length === 1 && !to(w2, L).length, 'weekday morning: Sudha, not Logan');
  const jobs = [1, 2, 3].map(i => ({ id: 'W' + i, reg: 'WN' + i, stage: 'po', stageAt: T('2026-11-30T07:00:00Z') }));
  const w3 = world({ staff, jobs });
  w3.run('2026-11-30T09:00:00Z'); w3.run('2026-11-30T09:01:00Z');   // max 2 chases a minute per person
  w3.run('2026-11-30T09:21:00Z'); w3.run('2026-11-30T09:22:00Z');
  ok(!to(w3, P).some(m => /missed/.test(m.text)), 'no warning before the escalations');
  w3.run('2026-11-30T09:42:00Z'); w3.run('2026-11-30T09:43:00Z');
  const warn = to(w3, P).find(m => /missed 3 of my messages this week/.test(m.text));
  ok(warn && /Logan can see this/.test(warn.text), 'Paul warned after 3 ignored chases');
  w3.run('2026-11-30T10:30:00Z'); ok(to(w3, P).filter(m => /missed/.test(m.text)).length === 1, 'warned once');
}

console.log('18. Every "Needs you" chat is pinged to Logan, once per customer message');
{
  const leads = [
    { id: 'H1', name: 'Hand Over', phone: '447700981111', channel: 'whatsapp', agent: { handedOverAt: '2026-11-30T09:59:00Z', handover: { reason: 'wants to book' } }, messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'can I come Friday?' }] },
    { id: 'H2', name: 'Insta Ian', handle: 'ian', channel: 'instagram', messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'price for a bumper?' }] },
    { id: 'H3', name: 'Slow Sam', phone: '447700983333', channel: 'whatsapp', messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'hello?' }] },
    { id: 'H4', name: 'Thanks Tom', phone: '447700984444', channel: 'whatsapp', agent: { handedOverAt: '2026-11-30T09:00:00Z' }, messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'Thanks mate 👍' }] },
    { id: 'H5', name: 'Sarah Has', phone: '447700985555', channel: 'whatsapp', messages: [{ dir: 'in', t: T('2026-11-30T10:00:00Z'), text: 'hi' }, { dir: 'out', t: T('2026-11-30T10:00:30Z'), text: 'Hi!', by: 'ai', status: 'sent' }] }];
  const w = world({ leads });
  w.run('2026-11-30T10:01:00Z');
  const pings = () => to(w, L).filter(m => /Needs you/.test(m.text));
  ok(pings().length === 2 && pings().some(m => /Hand Over.*Sarah handed it over: wants to book/.test(m.text) && /kith-chats\.html\?chat=H1/.test(m.text)), 'handover and Instagram pinged at once, with a link to the chat');
  ok(!pings().some(m => /Slow Sam/.test(m.text)), 'WhatsApp chat Sarah can answer: not yet');
  w.run('2026-11-30T10:06:00Z');
  ok(pings().some(m => /Slow Sam.*no reply for 6 min/.test(m.text)), 'after 5 minutes with no reply');
  ok(!pings().some(m => /Thanks Tom|Sarah Has/.test(m.text)), '"thanks" and chats Sarah has answered are left alone');
  w.run('2026-11-30T10:20:00Z'); ok(pings().length === 3, 'once per message');
  const l1 = w.rows.__leads__.data.leads[0]; l1.messages.push({ dir: 'in', t: T('2026-11-30T10:25:00Z'), text: 'hello??' });
  w.run('2026-11-30T10:26:00Z'); ok(pings().length === 4 && /hello\?\?/.test(pings()[0].text), 'a new message from the same customer pings again');
}

console.log('19. Stress: a full board does not flood anyone');
{
  const jobs = []; for (let i = 0; i < 60; i++) jobs.push({ id: 'F' + i, reg: 'FL' + i, stage: 'po', stageAt: T('2026-11-30T05:00:00Z') - i * 60e3 });
  const w = world({ jobs });
  w.run('2026-11-30T09:00:00Z');
  const first = w.outbox().length;
  ok(first <= 2, 'first minute: at most 2 messages to one person (got ' + first + ')');
  for (let m = 1; m < 60; m++) w.run(new Date(T('2026-11-30T09:00:00Z') + m * 60e3).toISOString());
  const hour = w.outbox().filter(x => x.kind === 'manager').length;
  ok(hour <= 8, 'first hour: at most 8 messages to one person (got ' + hour + ')');
  const asked = w.mgr().activity.filter(a => a.kind === 'chase').map(a => a.reg);
  ok(asked[asked.length - 1] === 'FL59' || asked.includes('FL59'), 'longest-stuck job asked first');
}

console.log('\n' + (fail ? '✗' : '✓') + ' ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
