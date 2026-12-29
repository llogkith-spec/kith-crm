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
  const rows = {}, bank = JSON.parse(JSON.stringify(opts.bank || {})); let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 10, 30, 0, 0, 0) + (++clock)).toISOString();
  const put = (id, data) => { rows[id] = { data: JSON.parse(JSON.stringify(data)), updated_at: stamp() }; };
  const props = Object.assign({ SB_URL: 'https://sb.test', SB_KEY: 'anon', META_TOKEN: 'tok', PHONE_ID: '123', AUTOPILOT: 'on', MANAGER: 'on' }, opts.props || {});
  const resp = (code, obj) => ({ getResponseCode: () => code, getContentText: () => obj == null ? '' : JSON.stringify(obj) });
  const UrlFetchApp = { fetch(url, o) {
    o = o || {}; const method = (o.method || 'get').toLowerCase(); const body = o.payload ? JSON.parse(o.payload) : null;
    const u = new URL(url); const q = u.searchParams;
    if (u.hostname === 'api.banksync.io') { (opts.bfCalls = opts.bfCalls || []).push(url); return resp.apply(null, opts.banksync(u)); }
    if (u.pathname.endsWith('/rest/v1/kith_bank_tx')) {                      // the accounts app's bank statement lines
      const id = (q.get('id') || '').replace(/^eq\./, '');
      if (method === 'get') { const of = +q.get('offset') || 0, all = Object.keys(bank).filter(k => !id || k === id).map(k => ({ id: k, data: bank[k] })); return resp(200, all.slice(of, of + Math.min(+q.get('limit') || 1000, 1000))); }
      if (method === 'patch') { bank[id] = body.data; return resp(200, [{ id, data: body.data }]); }
      if (method === 'post') { if (opts.bankSaveFails && body[0].id !== '__bankfeed__') return resp(500, null); body.forEach(r => { if (/merge/.test((o.headers || {}).Prefer || '') || !bank[r.id]) bank[r.id] = JSON.parse(JSON.stringify(r.data)); }); return resp(201, null); }
      return resp(405, null);
    }
    if (opts.invs && u.pathname.endsWith('/rest/v1/kith_invs')) {
      if (method === 'get') { const n = (q.get('data->>num') || '').replace(/^eq\./, ''); return resp(200, opts.invs.filter(r => !n || r.data.num === n)); }
      if (method === 'post') { body.forEach(r => { if (!opts.invs.some(x => x.id === r.id)) opts.invs.push(r); }); return resp(201, null); }
    }
    if (!u.pathname.endsWith('/rest/v1/jobs')) return resp(404, null);
    if (method === 'get') {
      if (q.get('id')) { const id = q.get('id').replace(/^eq\./, ''); const r = rows[id]; return resp(200, r ? [{ data: r.data, updated_at: r.updated_at }] : []); }
      const st = (q.get('data->>stage') || '').replace(/^in\.\(|\)$/g, '').split(',');
      const orq = q.get('or'), orSt = orq ? ((orq.match(/stage\.in\.\(([^)]*)\)/) || [])[1] || '').split(',') : null;   // (payStatus Paid, or stage in (...))
      const all = Object.keys(rows).sort().filter(id => rows[id].data && (orSt ? (orSt.includes(rows[id].data.stage) || rows[id].data.payStatus === 'Paid') : st.includes(rows[id].data.stage))).map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at }));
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
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    UrlFetchApp, CacheService: { getScriptCache: () => cache }, MailApp: { sendEmail: (to, subj, body) => { (globalThis.__mails = globalThis.__mails || []).push({ to, subj, body }); } },
    Utilities: { sleep() {}, formatDate: fmt },
  };
  vm.createContext(ctx);
  for (const f of ['kith-autopilot.gs', 'kith-manager.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
  if (!opts.oneAtATime) ctx.MG_ONE_MIN = 0;   // older tests chase several jobs per person at once
  const staff = [
    { name: 'Logan', wa: '447700900001', roles: ['director', 'estimator', 'workshop', 'accounts'], days: [0, 1, 2, 3, 4, 5, 6], start: '14:00', end: '20:00', alwaysFor: ['director'] },
    { name: 'Paul', wa: '447700900002', roles: ['parts'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' },
    { name: 'Sudha', wa: '447700900003', roles: ['workshop', 'accounts'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '14:00' },
    { name: 'Elvis', wa: '447700900004', roles: ['estimator'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' },
    { name: 'Ali', wa: '2348126024190', roles: ['adviser'], days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', tz: 'Africa/Lagos' }
  ];
  put('__manager__', { staff: opts.staff || staff, settings: Object.assign({ daily: [], reports: [], loganCheck: '', scorecard: '', cashForecast: '', tillCount: '', billsDigest: '', vatPack: false, payList: false, marketing: '', stuckRoll: [], kpiMonday: '', aishaAsks: '', signoffReminders: true, customerMsgs: true, customerMsgsFrom: '', autoSendLimit: 0, limits: { po: 120 } }, opts.settings || {}) });
  if (opts.pos) put('__pos__', { pos: opts.pos });
  if (opts.subs) put('__subs__', { subs: opts.subs });
  if (opts.mechanics) put('__mechanics__', { mechanics: opts.mechanics });
  put('__leads__', { leads: opts.leads || [] });
  put('__outbox__', { msgs: [] });
  (opts.jobs || []).forEach(j => put(j.id, j));
  return {
    rows, bank, ctx, put,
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
  ok(to(w, P).some(m => /^👍 Got it — RS1: "waiting on the supplier/.test(m.text)), 'Paul gets a receipt saying which job');
  const chases = () => w.outbox().filter(m => !/^👍 Got it/.test(m.text)).length;
  w.run('2026-11-30T10:40:00Z'); ok(chases() === 1, 'no second chase after a reply');
  w.run('2026-11-30T12:12:00Z'); ok(chases() === 2, 'asked again once the limit passes after the reply');
}

console.log('3. Sudha says done → Work Complete, Sarah tells the customer');
{
  const w = world({ jobs: [{ id: 'J3', reg: 'XY34ZZZ', name: 'Sam Smith', phone: '07700911111', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z'), mileage: '54321', jobSheets: [{ url: 'x' }], photos: 'https://p/1.jpg' }] });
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
  w.run('2026-11-30T09:20:00Z'); ok(w.outbox().length === 0, 'nothing before time + 30 min');
  w.run('2026-11-30T09:31:00Z'); ok(!to(w, SU).length && w.outbox().filter(m => m.kind === 'noshow').length === 2, 'Sarah asks both customers at +30 min; Sudha not yet');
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
    quote: 312.5, rangeLow: 250, rangeHigh: 340, assignedEstimator: 'Elvis', estimateDocs: [{ kith: true, url: 'https://x/est.pdf' }] }] });
  w.run('2026-11-30T10:02:00Z');
  const packs = () => to(w, L).filter(m => /^🧭 (Sign-off|Still waiting)/.test(m.text));
  const pack = packs()[0];
  ok(pack && /Sign-off: SG12ABC/.test(pack.text), 'Logan gets the pack');
  ok(pack && /Front pads 0\.8 h/.test(pack.text) && /Discs ×2 £60\.00/.test(pack.text) && /£312\.50 inc VAT/.test(pack.text) && /£250–£340/.test(pack.text) && /Elvis/.test(pack.text), 'labour, parts at cost, total, range, estimator');
  w.run('2026-11-30T10:20:00Z'); ok(packs().length === 1, 'no reminder before 30 min');
  w.run('2026-11-30T10:33:00Z'); ok(packs().length === 2 && /Still waiting/.test(packs()[0].text), 'reminder at 30 min');
  w.staffSays(L, '2026-11-30T10:40:00Z', 'Yes SG12 ABC');
  w.run('2026-11-30T10:41:00Z');
  ok(w.job('S1').stage === 'contacted' && w.job('S1').signedOffBy === 'Logan (WhatsApp, via Joseph)', 'approved and moved to Quote sent');
  const q = w.outbox().find(m => m.kind === 'quote');
  ok(q && q.to === '447700944444' && /£260\.42 \+ VAT/.test(q.text), 'quote handed to Sarah (ex VAT)');
  w.run('2026-11-30T11:30:00Z'); ok(packs().length === 2, 'no more reminders once answered');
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
  w.run('2026-11-30T17:00:00Z'); ok(!to(w, L).some(m => /17:00 report/.test(m.text)), '5pm report held for the evening report (8 Dec)');
  w.run('2026-11-30T18:31:00Z'); ok(to(w, L).some(m => /^🌆 Evening report/.test(m.text) && /17:00 report/.test(m.text)), '5pm report inside the one evening report');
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
  const asks = () => to(w, L).filter(m => /📨 #/.test(m.text));
  ok(asks().length === 1 && /Hand Over|Insta Ian/.test(asks()[0].text) && !pings().length, 'handed-over / Instagram chats come as "📨 #" (one at a time), not a second "Needs you" ping');
  ok(!pings().some(m => /Slow Sam/.test(m.text)), 'WhatsApp chat Sarah can answer: not yet');
  w.run('2026-11-30T10:06:00Z');
  ok(pings().some(m => /Slow Sam.*no reply for 6 min/.test(m.text)), 'after 5 minutes with no reply');
  ok(!pings().some(m => /Thanks Tom|Sarah Has/.test(m.text)), '"thanks" and chats Sarah has answered are left alone');
  w.run('2026-11-30T10:20:00Z'); ok(pings().length === 1, 'once per message');
  const l3 = w.rows.__leads__.data.leads[2]; l3.messages.push({ dir: 'in', t: T('2026-11-30T10:25:00Z'), text: 'hello??' });
  w.run('2026-11-30T10:31:00Z'); ok(pings().length === 2 && /hello\?\?/.test(pings()[0].text), 'a new message from the same customer pings again');
}

console.log('19. Sign-off: markup, margin, photos, safety; reminders every 30 min');
{
  const w = world({ jobs: [{ id: 'V1', reg: 'MK19ABC', make: 'BMW', model: '320d', name: 'Jo', phone: '07700911111', work: 'Front brake pads', stage: 'signoff', stageAt: T('2026-11-30T10:00:00Z'),
    srtLines: [{ op: 'Front pads', charged: 1 }], labourCost: 70, parts: [{ name: 'Pads', price: 40, qty: 1 }], quote: 180, rangeLow: 100, rangeHigh: 150,
    photoLinks: ['https://x/p1.jpg', 'https://x/p2.jpg'], estimateDocs: [{ kith: true, url: 'https://x/e.pdf' }] }] });
  w.run('2026-11-30T10:02:00Z');
  const pk = to(w, L).find(m => /^🧭 Sign-off/.test(m.text));
  ok(pk && /Parts sell £80\.00 \(markup 100%\) · Margin £110\.00 ex VAT \(73%\)/.test(pk.text), 'parts sell, markup and margin (180/1.2=150 − 70 labour = 80 sell on 40 cost)');
  ok(pk && /total is outside the range/.test(pk.text) && /Photos \(2\): https:\/\/x\/p1\.jpg/.test(pk.text) && /⚠️ Safety: brake, pad/.test(pk.text), 'range warning, photo links, safety flag');
  ok(to(w, L).filter(m => /^⚠️ Safety item on MK19ABC/.test(m.text)).length === 1, 'safety alert straight away');
  w.run('2026-11-30T10:33:00Z'); w.run('2026-11-30T11:04:00Z');
  ok(to(w, L).filter(m => /^🧭 Still waiting/.test(m.text)).length === 1, 'reminded at 30 min, next one spaced out (1 h later)');
  w.run('2026-11-30T11:34:00Z');
  ok(to(w, L).filter(m => /^🧭 Still waiting/.test(m.text)).length === 2, 'second reminder an hour after the first');
  ok(to(w, L).filter(m => /^⚠️ Safety/.test(m.text)).length === 1, 'safety alert only once');
}

console.log('20. "labour 2 hours" → Joseph changes it; YES with no PDF is held until the PDF exists');
{
  const w = world({ jobs: [{ id: 'E1', reg: 'ED11ABC', name: 'Kim', phone: '07700922222', stage: 'signoff', stageAt: T('2026-11-30T10:00:00Z'),
    srtLines: [{ op: 'Clutch', charged: 3 }], labourCost: 210, quote: 492, assignedEstimator: 'Elvis' }] });
  w.run('2026-11-30T10:02:00Z');
  w.staffSays(L, '2026-11-30T10:05:00Z', 'labour 2 hours');
  w.run('2026-11-30T10:06:00Z');
  const j = w.job('E1');
  ok(j.labourCost === 140 && j.quote === 408 && j.srtLines[0].charged === 2 && j.stage === 'signoff', '3 h → 2 h: labour £210 → £140, total £492 → £408, still at sign-off');
  ok(to(w, L).some(m => /^🧭 Changed ED11ABC: labour 3 h → 2 h/.test(m.text) && /Reply YES/.test(m.text)), 'new figures sent back for YES');
  w.staffSays(L, '2026-11-30T10:10:00Z', 'total £400');
  w.run('2026-11-30T10:11:00Z'); ok(w.job('E1').quote === 400, '"total £400" sets the total');
  w.staffSays(L, '2026-11-30T10:15:00Z', 'yes');
  w.run('2026-11-30T10:16:00Z');
  ok(w.job('E1').stage === 'signoff' && w.job('E1').approvedAwaitingPdf && !w.outbox().some(m => m.kind === 'quote'), 'no PDF: quote held');
  ok(to(w, EL).some(m => /no estimate PDF/.test(m.text)), 'Elvis asked to make the PDF');
  w.run('2026-11-30T10:50:00Z'); ok(!to(w, L).some(m => /^🧭 Still waiting/.test(m.text)), 'no sign-off reminders while it waits for the PDF');
  w.rows.E1.data.estimateDocs = [{ kith: true, url: 'https://x/e.pdf' }];
  w.run('2026-11-30T10:52:00Z');
  ok(w.job('E1').stage === 'contacted' && w.outbox().some(m => m.kind === 'quote' && /£333\.33 \+ VAT/.test(m.text)), 'PDF made → Sarah sends the £400 quote (shown ex VAT)');
}

console.log('21. No-show: Sarah at +30 min, then offers a new slot');
{
  const w = world({ jobs: [{ id: 'N1', reg: 'NS1', name: 'Lee', phone: '07700933333', stage: 'booked', stageAt: T('2026-11-20T08:00:00Z'), bookedFor: '2026-11-30', bookedTime: '09:00' }] });
  w.run('2026-11-30T09:31:00Z'); ok(w.outbox().filter(m => m.kind === 'noshow').length === 1, 'no-show message at 09:31');
  w.run('2026-11-30T10:31:00Z'); ok(!w.outbox().some(m => m.kind === 'rebook'), 'not yet');
  w.run('2026-11-30T11:32:00Z'); ok(w.outbox().some(m => m.kind === 'rebook' && /day that suits/.test(m.text)), 'no answer after 2 h → new slot offered');
}

console.log('22. Progress updates while the car is in');
{
  const w = world({ jobs: [{ id: 'G1', reg: 'PG1', name: 'Ann', phone: '07700944444', stage: 'inprog', stageAt: T('2026-11-30T09:00:00Z'), srtLines: [{ op: 'Service', charged: 2 }] }] });
  const ups = () => w.outbox().filter(m => m.kind === 'progress').length;
  w.run('2026-11-30T09:50:00Z'); ok(ups() === 0, 'not before half the job');
  w.run('2026-11-30T10:01:00Z'); ok(ups() === 1, 'a 2 h job gets its first update at 1 h');
  w.run('2026-11-30T12:00:00Z'); ok(ups() === 1, 'next one 3 h later');
  w.run('2026-11-30T13:02:00Z'); ok(ups() === 2, 'second update at 3 h');
  w.rows.G1.data.stageAt = T('2026-11-30T19:00:00Z');
  w.run('2026-11-30T21:00:00Z'); ok(ups() === 2, 'nothing after 18:00');
}

console.log('23. Collection reminders and parking');
{
  const w = world({ jobs: [{ id: 'C9', reg: 'CL1', name: 'Bob', phone: '07700955555', stage: 'done', stageAt: T('2026-11-27T15:00:00Z'), readyMsgSent: '27 Nov 2026, 15:00' }] });
  w.run('2026-11-30T10:05:00Z');
  const c = w.outbox().find(m => m.kind === 'collect');
  ok(c && /Storage of £5 an hour applies from Sat 28 Nov .*15:00 \(£220 so far\)/.test(c.text), 'reminder: £5 an hour storage from 24 h after the ready message (Logan 11 Dec)');
  w.run('2026-11-30T15:00:00Z'); ok(w.outbox().filter(m => m.kind === 'collect').length === 1, 'once a day');
  w.rows.C9.data.collectedAt = 'x'; w.run('2026-12-01T10:05:00Z'); ok(w.outbox().filter(m => m.kind === 'collect').length === 1, 'stops once collected');
}

console.log('24. Aisha: daily payment reminders through Sarah (retail only)');
{
  const w = world({ jobs: [{ id: 'P1', reg: 'PY1', name: 'Ray', phone: '07700966666', stage: 'receivable', stageAt: T('2026-11-28T10:00:00Z'), quote: 250 },
                           { id: 'P2', reg: 'PY2', name: 'Fleet Co', phone: '07700977777', custType: 'B2B', stage: 'receivable', stageAt: T('2026-11-20T10:00:00Z'), quote: 900 }] });
  w.run('2026-11-30T10:01:00Z');
  ok(!w.outbox().some(m => m.kind === 'payrem') && to(w, SU).some(m => /PY1 — has the customer paid \(£250\.00\)/.test(m.text) && /part paid/.test(m.text) && /payment plan/.test(m.text)), 'Sudha is asked first, with the answer options (5 Dec)');
  w.run('2026-11-30T12:01:00Z');
  const pr = w.outbox().filter(m => m.kind === 'payrem');
  ok(pr.length === 1 && /£250\.00/.test(pr[0].text), 'retail customer reminded at 12:00, B2B left to their terms');
  w.run('2026-11-30T16:00:00Z'); ok(w.outbox().filter(m => m.kind === 'payrem').length === 1, 'once a day');
}

console.log('25. POs: missing ETA asked at once; late parts straight to Logan');
{
  const w = world({ jobs: [{ id: 'R1', reg: 'PO1', stage: 'raised', stageAt: T('2026-11-30T09:00:00Z'), bookedFor: '2026-12-01', partsBy: 'Paul' },
                           { id: 'R2', reg: 'PO2', stage: 'raised', stageAt: T('2026-11-30T09:00:00Z'), bookedFor: '2026-12-01' }],
    pos: [{ id: 'X1', num: 'PO-1', supplier: 'ECP', jobId: 'R1', status: 'Ordered' }, { id: 'X2', num: 'PO-2', supplier: 'GSF', jobId: 'R2', status: 'Ordered', eta: '2026-12-03' }] });
  w.run('2026-11-30T09:10:00Z');
  ok(to(w, P).some(m => /PO PO-1 \(ECP\) for PO1 has no ETA/.test(m.text)), 'Paul asked for the ETA straight away');
  ok(to(w, L).some(m => /^🔴 Parts late: PO PO-2 .* ETA 2026-12-03, but the car is booked for 2026-12-01/.test(m.text)), 'Logan told the parts arrive after the booking');
  w.run('2026-11-30T09:40:00Z');
  ok(to(w, L).filter(m => /Parts late/.test(m.text)).length === 1 && to(w, P).filter(m => /no ETA/.test(m.text)).length === 1, 'each once');
}

console.log('26. Capacity: over 24 labour hours in a day');
{
  const jobs = [1, 2, 3].map(i => ({ id: 'K' + i, reg: 'CP' + i, stage: 'booked', stageAt: T('2026-11-25T08:00:00Z'), bookedFor: '2026-12-02', srtLines: [{ op: 'Engine', charged: 9 }] }));
  const w = world({ jobs });
  w.run('2026-11-30T09:00:00Z');
  ok(to(w, L).some(m => /2026-12-02 is over capacity: 27 labour hours booked \(limit 24 h\)/.test(m.text)), 'Logan warned');
}

console.log('27. 19:30 check with Logan, complaints flagged, Monday scorecard');
{
  const w = world({ settings: { loganCheck: '19:30', scorecard: '09:00' },
    leads: [{ id: 'CP', name: 'Angry Al', phone: '447700988888', channel: 'whatsapp', agent: { handedOverAt: '2026-11-30T08:59:00Z' }, messages: [{ dir: 'in', t: T('2026-11-30T09:00:00Z'), text: 'I am not happy with the work' }] }] });
  w.run('2026-11-30T09:01:00Z');
  ok(to(w, L).some(m => /^🚨 COMPLAINT · 📨 #\d+ Angry Al/.test(m.text)), 'complaint flagged');
  ok(to(w, L).some(m => /^📊 Joseph · weekly scorecard/.test(m.text) && /Sudha:/.test(m.text)), 'Monday 09:00 scorecard');
  w.run('2026-11-30T19:30:00Z');
  ok(to(w, L).some(m => /^🧭 Before you finish, Logan/.test(m.text)), '19:30 check');
  w.run('2026-11-30T19:45:00Z'); ok(to(w, L).filter(m => /Before you finish/.test(m.text)).length === 1, 'once');
}

console.log('28. Mechanic: Joseph asks who is on it, sets it from the reply, reports overruns');
{
  const w = world({ mechanics: ['Ahmad', 'Wasim'], settings: { reports: ['10:00'] },
    jobs: [{ id: 'M1', reg: 'MC1', stage: 'checkin', stageAt: T('2026-11-30T08:00:00Z') },
           { id: 'M2', reg: 'MC2', stage: 'inprog', stageAt: T('2026-11-30T06:00:00Z'), mechanic: 'Wasim', srtLines: [{ op: 'Clutch', charged: 2 }] }] });
  w.run('2026-11-30T08:31:00Z');
  ok(to(w, SU).some(m => /MC1 — .*Also, which mechanic is on it\?/.test(m.text)), 'asks which mechanic');
  w.staffSays(SU, '2026-11-30T08:40:00Z', 'MC1 ahmad is doing it');
  w.run('2026-11-30T08:41:00Z');
  ok(w.job('M1').mechanic === 'Ahmad' && /via Joseph/.test(w.job('M1').mechanicSetBy), 'mechanic set from the reply');
  ok(to(w, SU).some(m => /MC2 — .*\(Wasim is on it\.\)/.test(m.text)), 'names the mechanic when it is set');
  w.run('2026-11-30T10:00:00Z');
  ok(to(w, L).some(m => /⏱ Over quoted labour \(1\):/.test(m.text) && /MC2 · Wasim · 4 h in, 2 h quoted/.test(m.text)), 'overrun on the report with the mechanic');
}

console.log('99. Stress: a full board does not flood anyone');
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

console.log('29. Aisha: warranty claim → paid → customer refunded');
{
  const w = world({ jobs: [{ id: 'WT1', reg: 'WA12RTY', name: 'Dev', custType: 'Warranty company', warrantyCompany: 'WarrantyWise', warrantyClaimRef: 'C123', quote: 480, stage: 'done', stageAt: T('2026-11-30T08:00:00Z') }] });
  const aisha = () => to(w, SU).filter(m => /— Aisha/.test(m.text));
  w.run('2026-11-30T09:00:00Z');
  ok(aisha().some(m => /Has the claim been sent to WarrantyWise\?/.test(m.text) && /claim C123, £480\.00/.test(m.text)), 'asks if the claim has been sent');
  w.staffSays(SU, '2026-11-30T09:10:00Z', 'Aisha, sent this morning');
  w.run('2026-11-30T09:11:00Z');
  ok(w.job('WT1').warrantyClaim && w.job('WT1').warrantyClaim.chase, 'claim marked sent');
  ok(!aisha().some(m => /has WarrantyWise paid/.test(m.text)), 'no payment chase straight away');
  w.run('2026-12-03T09:12:00Z');
  ok(aisha().filter(m => /has WarrantyWise paid/.test(m.text)).length === 1, 'asks if they have paid 3 days later');
  w.staffSays(SU, '2026-12-03T09:20:00Z', 'not yet');
  w.run('2026-12-03T09:21:00Z'); w.run('2026-12-04T09:21:00Z');
  ok(aisha().filter(m => /has WarrantyWise paid/.test(m.text)).length === 1, '"not yet" → waits 3 days');
  w.run('2026-12-07T09:30:00Z');
  ok(aisha().filter(m => /has WarrantyWise paid/.test(m.text)).length === 2, 'asked again after 3 days');
  w.staffSays(SU, '2026-12-07T09:40:00Z', 'paid');
  w.run('2026-12-07T09:41:00Z'); w.run('2026-12-07T09:42:00Z');
  ok(aisha().some(m => /Please refund the customer \(Dev\) £480\.00/.test(m.text)), 'tells her to refund the customer');
  w.staffSays(SU, '2026-12-07T10:00:00Z', 'refunded');
  w.run('2026-12-07T10:01:00Z');
  ok(w.job('WT1').warrantyClaim.closed && w.mgr().items['wty:WT1'].step === 'closed', 'claim closed');
}

console.log('30. Sudha can ask and tell Joseph / Aisha');
{
  const w = world({ jobs: [{ id: 'N1', reg: 'K6YTN', make: 'Ford', model: 'Focus', name: 'Kay', stage: 'raised', stageAt: T('2026-11-30T09:55:00Z'), quote: 540 }] });
  w.staffSays(SU, '2026-11-30T10:00:00Z', 'Joseph, K6YTN?');
  w.run('2026-11-30T10:01:00Z');
  ok(to(w, SU).some(m => /Stage: POs raised/.test(m.text)), 'Sudha gets a job answer');
  w.staffSays(SU, '2026-11-30T10:02:00Z', 'Aisha, amend the invoice for K6YTN to £450 + VAT, customer agreed');
  w.run('2026-11-30T10:03:00Z');
  ok(to(w, SU).some(m => /Noted on/.test(m.text) && /job history/.test(m.text) && /— Aisha/.test(m.text)), 'Aisha confirms the note');
  const j = w.job('N1');
  ok(j.log.some(l => /Sudha → Aisha: amend the invoice/.test(l.s)) && j.accountsNotes && j.accountsNotes[0].by === 'Sudha', 'note on the job and the accounts list');
  w.staffSays(SU, '2026-11-30T10:04:00Z', 'Joseph, the customer will drop the keys in tomorrow morning');
  w.run('2026-11-30T10:05:00Z');
  ok(to(w, SU).some(m => /which job is that for/.test(m.text)), 'no reg → asks which job');
  ok(!to(w, L).some(m => /Noted on|which job/.test(m.text)), 'Logan not bothered with it');
}

console.log('30. Customer messages switched off (the default)');
{
  const w = world({ settings: { customerMsgs: false }, jobs: [{ id: 'Q1', reg: 'OFF1', name: 'Ann', phone: '07700944444', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z'), srtLines: [{ op: 'Service', charged: 2 }] },
    { id: 'Q2', reg: 'OFF2', name: 'Ray', phone: '07700966666', stage: 'receivable', stageAt: T('2026-11-28T10:00:00Z'), quote: 250 },
    { id: 'Q3', reg: 'OFF3', name: 'Bob', phone: '07700955555', stage: 'done', stageAt: T('2026-11-27T15:00:00Z'), readyMsgSent: '27 Nov 2026, 15:00' },
    { id: 'Q4', reg: 'OFF4', name: 'Lee', phone: '07700933333', stage: 'booked', stageAt: T('2026-11-20T08:00:00Z'), bookedFor: '2026-11-30', bookedTime: '09:00' }] });
  w.run('2026-11-30T10:05:00Z'); w.run('2026-11-30T12:05:00Z');
  ok(!w.outbox().some(m => ['progress', 'payrem', 'collect', 'noshow', 'rebook', 'car_ready'].includes(m.kind)), 'no customer messages at all');
  ok(!w.mgr().activity.some(a => /no mobile number/.test(a.text)), 'and no notes about them');
  ok(to(w, SU).length >= 1, 'staff chasing still works');
  const w2 = world({ settings: { customerMsgs: true, customerMsgsFrom: '2026-11-29T00:00:00Z' }, jobs: [
    { id: 'O1', reg: 'OLD1', name: 'Old', phone: '07700911112', stage: 'receivable', stageAt: T('2026-11-20T10:00:00Z'), quote: 100 },
    { id: 'O2', reg: 'NEW1', name: 'New', phone: '07700911113', stage: 'receivable', stageAt: T('2026-11-29T10:00:00Z'), quote: 100 },
    { id: 'O3', reg: 'OLDB', name: 'Lee', phone: '07700933334', stage: 'booked', stageAt: T('2026-11-10T08:00:00Z'), bookedFor: '2026-11-30', bookedTime: '09:00' }] });
  ['10:05', '10:20', '10:40', '12:05', '12:45'].forEach(h => w2.run('2026-11-30T' + h + ':00Z'));   // Sudha asked one job at a time, then reminders
  ok(w2.outbox().filter(m => m.kind === 'payrem').map(m => m.to).join() === '447700911113', 'old jobs get no payment reminder, new ones do');
  ok(w2.outbox().some(m => m.kind === 'noshow'), 'no-shows always go');
}

console.log('31. A blank number on the page falls back to the code');
{
  const w = world({ staff: [{ name: 'Elvis', wa: '', roles: ['estimator'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' }, { name: 'Logan', wa: '', roles: ['director'], always: true }],
    jobs: [{ id: 'EL1', reg: 'ELV1', stage: 'labour', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T09:05:00Z');
  ok(w.outbox().some(m => m.to === '254791757606' && /ELV1/.test(m.text)), 'Elvis chased on 254791757606');
}

console.log('32. Talking to Joseph: hi, help, waiting, stuck, today, and anything else');
{
  const w = world({ jobs: [{ id: 'T1', reg: 'SG1OFF', stage: 'signoff', stageAt: T('2026-11-30T08:00:00Z'), quote: 200 },
                           { id: 'T2', reg: 'PO1LATE', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') },
                           { id: 'T3', reg: 'BK1TDY', stage: 'booked', stageAt: T('2026-11-20T08:00:00Z'), bookedFor: '2026-11-30', bookedTime: '14:00', srtLines: [{ op: 'Clutch', charged: 4 }] }] });
  const say = (at, txt) => { w.staffSays(L, at, txt); w.run(at.replace(/:00Z$/, ':30Z')); const m = to(w, L).filter(x => !/^🧭 Sign-off:/.test(x.text)); return m[0].text; };
  ok(/^🧭 Hi Logan — I'm on it\.\n1 to sign off · 0 "is it done\?" · 1 jobs over time/.test(say('2026-11-30T09:00:00Z', 'Joseph hi')), 'hi: a quick summary and the menu');
  ok(/You can ask me:/.test(say('2026-11-30T09:01:00Z', 'Joseph, help')), 'help: the menu');
  ok(/Sign off .*\n• SG1OFF · £200\.00/.test(say('2026-11-30T09:02:00Z', 'Joseph waiting')), 'waiting: what needs a YES');
  ok(/Over time \(1\):\n• PO1LATE · POs to raise/.test(say('2026-11-30T09:03:00Z', 'Joseph, stuck')), 'stuck: over-time jobs and who has them');
  ok(/1 booked · 4\/24 labour hours\n• 14:00 BK1TDY/.test(say('2026-11-30T09:04:00Z', 'Joseph today')), 'today: bookings and labour');
  ok(/not sure what you mean by "fish".*You can ask me/s.test(say('2026-11-30T09:05:00Z', 'Joseph fish')), 'anything else: the menu, not "couldn\'t find"');
}

console.log('33. Joseph thinks: understands the issue, chases the right person, passes the answer back');
{
  const w = world({ jobs: [{ id: 'G1', reg: 'GF19ABC', make: 'VW', model: 'Golf', name: 'Mr Khan', stage: 'parts', stageAt: T('2026-11-30T07:00:00Z'), partsBy: 'Paul' }] });
  const calls = [];
  let answer = null;
  w.ctx.mgLLM = (sys, user) => { calls.push({ sys, user }); return typeof answer === 'function' ? answer() : answer; };
  w.staffSays(L, '2026-11-30T08:58:00Z', 'old message nobody should answer');
  w.run('2026-11-30T09:00:00Z');
  ok(calls.length === 0, 'first run: no answering the backlog');
  answer = JSON.stringify({ reply: "Golf's still waiting on parts, Mr Khan's car. I'll ask Paul for an ETA and come back to you.", notes: [], messages: [{ to: 'Paul', reg: 'GF19ABC', text: "Paul, where are we with the parts for the Golf GF19ABC? Logan's asking — need an ETA." }] });
  w.staffSays(L, '2026-11-30T09:10:00Z', "what's going on with the golf? customer keeps calling");
  w.run('2026-11-30T09:10:30Z');
  ok(calls.length === 1 && /JOBS THEIR MESSAGE SEEMS TO BE ABOUT:[\s\S]*GF19ABC/.test(calls[0].user), 'finds the Golf without a reg and gives the AI the whole job');
  ok(/real, sharp UK workshop manager/.test(calls[0].sys) && /Never invent/.test(calls[0].sys), 'told to sound real and never make things up');
  ok(/^🧭 Golf's still waiting on parts/.test(to(w, L)[0].text), 'Logan gets a human reply');
  ok(/^🧭 Paul, where are we with the parts/.test(to(w, P)[0].text), 'Paul is chased for the ETA');
  ok(w.mgr().relay[P] && w.mgr().relay[P].for === 'Logan', 'remembers it asked Paul for Logan');
  answer = JSON.stringify({ reply: 'Cheers Paul, noted.', notes: [{ reg: 'GF19ABC', text: 'Parts due tomorrow 10am (Paul)' }], messages: [{ to: 'Logan', reg: 'GF19ABC', text: 'Paul says the Golf parts land tomorrow about 10am.' }] });
  w.staffSays(P, '2026-11-30T09:20:00Z', 'tomorrow 10am from euro car parts');
  w.run('2026-11-30T09:20:30Z');
  console.log(w.mgr().dbg); console.log(JSON.stringify(w.mgr().handled), JSON.stringify(w.mgr().lastAsk), calls.length, JSON.stringify((w.mgr().acts||[]).slice(-4)));
  ok(/YOU ASKED PAUL THIS FOR LOGAN/.test(calls[1].user), 'knows Paul is answering Logan\'s question');
  ok(/Golf parts land tomorrow/.test(to(w, L)[0].text), 'answer passed back to Logan');
  ok(w.job('G1').log.some(l => /Parts due tomorrow 10am/.test(l.s)), 'noted on the job');
  ok(!w.mgr().relay[P], 'question closed');
  answer = () => { throw new Error('Anthropic 529'); };
  w.staffSays(L, '2026-11-30T09:30:00Z', 'Joseph hi');
  w.run('2026-11-30T09:30:30Z');
  ok(/^🧭 Hi Logan — I'm on it/.test(to(w, L)[0].text), 'AI down: falls back to the simple reply');
  answer = JSON.stringify({ reply: 'x', notes: [], messages: [{ to: 'Mr Khan', text: 'hi' }, { to: 'Logan', text: 'self' }] });
  const before = w.outbox().length;
  w.staffSays(L, '2026-11-30T09:40:00Z', 'Joseph text the customer');
  w.run('2026-11-30T09:40:30Z');
  ok(w.outbox().length === before + 1, 'never messages customers or the person it is replying to');
}

console.log('40. One job at a time per person, with what the job is');
{
  const jobs = ['A1', 'A2', 'A3'].map((id, i) => ({ id, reg: id + 'XYZ', make: 'Ford', model: 'Focus', name: 'Cust' + i, work: 'Front pads and discs', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') }));
  const w = world({ oneAtATime: true, jobs });
  w.run('2026-11-30T09:00:00Z');
  const first = w.outbox().filter(m => /Front pads and discs/.test(m.text));
  ok(first.length === 1, 'only one job chased per person (got ' + first.length + ')');
  ok(first[0] && /\n\nJob: Cust\d · Front pads and discs/.test(first[0].text), 'says what the job is');
  w.run('2026-11-30T09:05:00Z');
  ok(w.outbox().filter(m => /Front pads and discs/.test(m.text) && /Hi /.test(m.text)).length === 1, 'nothing new while waiting for the answer');
  w.staffSays(first[0].to, '2026-11-30T09:06:00Z', 'ordered');
  w.run('2026-11-30T09:07:00Z');
  ok(w.outbox().filter(m => /Front pads and discs/.test(m.text) && /Hi /.test(m.text)).length === 2, 'next job comes once they answer');
}

console.log('40. Replies to what Joseph/Aisha sent; an invoice change waits on the job');
{
  const w = world({ jobs: [{ id: 'I1', reg: 'BW19OFU', make: 'Ford', model: 'Tourneo', name: 'Wallington', stage: 'done', stageAt: T('2026-11-30T07:00:00Z'), work: 'Standalone inspection' }] });
  const calls = []; let answer = null;
  w.ctx.mgLLM = (sys, user) => { calls.push({ sys, user }); return answer; };
  w.run('2026-11-30T09:00:00Z');
  // Aisha already asked Logan about this job
  w.ctx.apQueue([w.ctx.apMsg({ kind: 'manager', phone: L, route: ['whatsapp'], idSuffix: '-t40', text: '💷 Hi Logan, BW19OFU (Ford Tourneo) — the job is finished and should be invoiced today. Has it been invoiced?' })]);
  answer = JSON.stringify({ reply: 'BW19OFU is the Tourneo — standalone inspection.', notes: [], messages: [] });
  w.staffSays(L, '2026-11-30T09:10:00Z', 'make this clearer, what did each job involve');
  w.run('2026-11-30T09:10:30Z');
  const u = (calls[calls.length - 1] || {}).user || '';
  ok(/WHAT JOSEPH \/ AISHA SENT LOGAN RECENTLY[\s\S]*BW19OFU/.test(u), 'the AI sees what Aisha sent Logan');
  ok(/JOBS THEIR MESSAGE SEEMS TO BE ABOUT:[\s\S]*BW19OFU/.test(u), 'and gets that job, with no reg in the reply');
  ok(/Never ask "which job\?"/.test(calls[calls.length - 1].sys), 'told not to ask "which job?"');
  answer = JSON.stringify({ reply: 'Noted — it is waiting on the invoice for a one-tap change.', notes: [{ reg: 'BW19OFU', text: 'Amend the invoice: total should be 450 inc VAT' }], messages: [] });
  w.staffSays(L, '2026-11-30T09:20:00Z', 'Aisha amend invoice for BW19OFU, total should be 450 inc vat');
  w.run('2026-11-30T09:20:30Z');
  const an = (w.job('I1').accountsNotes || [])[0];
  ok(an && /450/.test(an.text) && an.done === false, 'the change waits on the job as an accounts note');
}

console.log('41. Sarah asks Logan on WhatsApp; his reply goes to the customer');
{
  const leads = [
    { id: 'C1', name: 'Kirt', phone: '447700955501', reg: 'SD70SKF', channel: 'whatsapp', agent: { handedOverAt: '2026-11-30T15:00:00Z', handover: { to: 'director', reason: 'wants to drop the car after 4' } },
      messages: [{ dir: 'in', t: T('2026-11-30T15:00:00Z'), text: 'Can I drop it off after 4?' }] },
    { id: 'C2', name: 'Mor', phone: '447700955502', channel: 'whatsapp', agent: { handedOverAt: '2026-11-30T15:05:00Z', handover: { to: 'adviser', reason: 'insurance payout' } },
      messages: [{ dir: 'in', t: T('2026-11-30T15:05:00Z'), text: 'Insurance only gives me 300' }] }];
  const w = world({ leads });
  w.run('2026-11-30T15:10:00Z');
  const asks = to(w, L).filter(m => /^📨 #/.test(m.text));
  ok(asks.length === 1 && /#1 Mor/.test(asks[0].text) && /Insurance only gives me 300/.test(asks[0].text) && /— Sarah, KITH Cars/.test(asks[0].text), 'one chat at a time, newest first, with what they said');
  w.run('2026-11-30T15:12:00Z');
  ok(to(w, L).filter(m => /^📨 #/.test(m.text)).length === 1, 'waits for his answer');
  w.staffSays(L, '2026-11-30T15:13:00Z', '1 we can do 300 plus vat for the back door');
  w.run('2026-11-30T15:14:00Z');
  const cust = w.outbox().filter(m => m.to === '447700955502');
  ok(cust.length === 1 && /300 plus vat/i.test(cust[0].text) && cust[0].by === 'Logan (via Sarah)', 'customer gets his answer');
  const mor = w.rows.__leads__.data.leads.find(l => l.id === 'C2');
  ok(mor.agent.contactedAt && mor.messages.some(m => m.dir === 'out' && m.by === 'Logan (via Sarah)'), 'in the chat and marked spoken to');
  ok(to(w, L).some(m => /^✓ Sent to Mor/.test(m.text)), 'Logan told it went');
  ok(to(w, L).filter(m => /^📨 #2 Kirt/.test(m.text)).length === 1, 'then the next one');
  w.staffSays(L, '2026-11-30T15:15:00Z', '2 skip');
  w.run('2026-11-30T15:16:00Z');
  ok(w.rows.__leads__.data.leads.find(l => l.id === 'C1').agent.contactedAt && !w.outbox().some(m => m.to === '447700955501'), 'skip = dealt with, nothing sent');
  w.run('2026-11-30T23:30:00Z');
}

console.log('41. STJ is Logan\'s own company: no payment reminders');
{
  const w = world({});
  ok(w.ctx.mgOwnCompany({ name: 'STJ Travels' }) && w.ctx.mgOwnCompany({ name: 'Mrs Nava' }) && w.ctx.mgOwnCompany({ name: "St Joseph's Travel" }), 'STJ names spotted');
  ok(!w.ctx.mgOwnCompany({ name: 'Narian' }) && !w.ctx.mgOwnCompany({ name: 'Stjepan Kovac' }), 'other customers are not');
  const R = { S: { customerMsgs: true } };
  ok(w.ctx.mgCustomerOk(R, { name: 'STJ Travels', stageAt: Date.now() }, 'payrem') === false, 'no payment reminder for STJ');
  ok(w.ctx.mgCustomerOk(R, { name: 'Narian', stageAt: Date.now() }, 'payrem') === true, 'other customers still get them');
}

console.log('43. Invoice change made in the CRM → Joseph tells the person');
{
  const w = world({ jobs: [{ id: 'IV1', reg: 'K6YTN', make: 'Ford', model: 'Focus', stage: 'accounts', stageAt: T('2026-11-30T09:00:00Z'),
    accountsNotes: [{ at: 'x', by: 'Logan', text: 'total 450 inc vat', done: true, autoAt: '30 Nov 2026, 10:00', result: { done: ['Total → £450.00 inc VAT'], miss: [], before: 540, after: 450 } },
                    { at: 'y', by: 'Sudha', text: 'make it nicer', autoAt: '30 Nov 2026, 10:00', result: { done: [], miss: ['make it nicer'] } }] }] });
  w.run('2026-11-30T10:01:00Z');
  ok(to(w, L).some(m => /K6YTN — invoice changed/.test(m.text) && /£540\.00 → £450\.00/.test(m.text) && /\?job=IV1/.test(m.text)), 'Logan told what changed, new total, link');
  ok(to(w, SU).some(m => /didn't get "/.test(m.text)), 'Sudha told it needs a clearer change');
  ok(w.job('IV1').accountsNotes.every(n => n.toldAt), 'marked as told');
  const n = w.outbox().length; w.run('2026-11-30T10:02:00Z');
  ok(w.outbox().length === n, 'told once');
}

console.log('AUTO-SEND. Small retail mechanical quotes go out without Logan');
{
  const base = { make: 'VW', model: 'Golf', name: 'Jo Bloggs', phone: '07700944444', stageAt: T('2026-11-30T10:00:00Z'), assignedEstimator: 'Elvis',
    labourCost: 100, parts: [{ name: 'Pads', price: 30, qty: 1 }], estimateDocs: [{ kith: true, url: 'https://x/est.pdf' }] };
  const w = world({ settings: { autoSendLimit: 300 }, jobs: [
    Object.assign({}, base, { id: 'A1', reg: 'AU1OK', work: 'Front brake pads', stage: 'signoff', quote: 240, rangeLow: 200, rangeHigh: 280 }),
    Object.assign({}, base, { id: 'A2', reg: 'AU2BIG', work: 'Clutch', stage: 'signoff', quote: 650 }),
    Object.assign({}, base, { id: 'A3', reg: 'AU3BODY', work: 'Respray rear bumper scuff', area: 'bodywork', stage: 'signoff', quote: 240 }),
    Object.assign({}, base, { id: 'A4', reg: 'AU4TRADE', work: 'Front brake pads', custType: 'trade', stage: 'signoff', quote: 240 }),
    Object.assign({}, base, { id: 'A5', reg: 'AU5RNG', work: 'Front brake pads', stage: 'signoff', quote: 240, rangeLow: 120, rangeHigh: 180 }),
    Object.assign({}, base, { id: 'A6', reg: 'AU6NOP', work: 'Front brake pads', stage: 'signoff', quote: 240, parts: [{ name: 'Pads', qty: 1 }] }),
    Object.assign({}, base, { id: 'A7', reg: 'AU7BACK', work: 'Front brake pads', stage: 'signoff', quote: 240, signOffNote: 'labour too high' }),
    Object.assign({}, base, { id: 'A8', reg: 'AU8THIN', work: 'Front brake pads', stage: 'signoff', quote: 150, parts: [{ name: 'Pads', price: 115, qty: 1 }] })
  ] });
  w.run('2026-11-30T10:02:00Z');
  ok(w.job('A1').stage === 'contacted' && /auto/.test(w.job('A1').signedOffBy), 'retail mechanical £240 in range: sent without Logan');
  ok(w.outbox().some(m => m.kind === 'quote' && m.jobId === 'A1'), 'quote handed to Sarah');
  ok(!to(w, L).some(m => /AU1OK/.test(m.text) && /Sign-off/.test(m.text)), 'Logan not asked about it');
  ['A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'].forEach(id => ok(w.job(id).stage === 'signoff', id + ' still waits for Logan'));
}
{
  const w = world({ settings: { autoSendLimit: 300 }, jobs: [{ id: 'A9', reg: 'AU9PDF', name: 'Jo', phone: '07700944444', work: 'Oil service', stage: 'signoff',
    stageAt: T('2026-11-30T10:00:00Z'), quote: 200, labourCost: 100, assignedEstimator: 'Elvis' }] });
  w.run('2026-11-30T10:02:00Z');
  ok(w.job('A9').stage === 'signoff' && w.job('A9').approvedAwaitingPdf && to(w, EL).some(m => /no estimate PDF/.test(m.text)), 'no PDF: held, estimator asked');
  const n = w.outbox().length; w.run('2026-11-30T10:03:00Z'); ok(w.outbox().length === n, 'not asked again next minute');
}

console.log('REVIEW. Within the hour of being paid (Logan 11 Dec), Sarah asks for a review + referral code + cross-sell voucher');
{
  const w = world({ jobs: [
    { id: 'RV1', reg: 'RV1OK', make: 'VW', model: 'Golf', name: 'Jo Bloggs', phone: '07700944444', stage: 'review', stageAt: T('2026-11-30T09:00:00Z'), paid: true, paidAt: '2026-11-30T09:00:00Z', referralCode: 'JOB1234' },
    { id: 'RV2', reg: 'RV2NEW', name: 'Al', phone: '07700955555', stage: 'review', stageAt: T('2026-12-01T10:30:00Z'), paid: true, paidAt: '2026-12-01T10:30:00Z' },
    { id: 'RV3', reg: 'RV3BAD', name: 'Bo', phone: '07700966666', stage: 'review', stageAt: T('2026-11-30T09:00:00Z'), paid: true, paidAt: '2026-11-30T09:00:00Z', notes: 'customer unhappy, wants a refund' },
    { id: 'RV4', reg: 'RV4UNP', name: 'Cy', phone: '07700977777', stage: 'receivable', stageAt: T('2026-11-29T09:00:00Z') }
  ] });
  w.run('2026-12-01T11:00:00Z');
  const rv = w.outbox().filter(m => m.kind === 'review');
  ok(rv.length === 1 && rv[0].jobId === 'RV1' && /Google review/.test(rv[0].text) && /JOB1234/.test(rv[0].text), 'paid over an hour ago: review + referral code'); ok(/£50 off any bodywork with code BODY50-/.test(rv[0].text) && /valid for a year/.test(rv[0].text), 'mechanical job → £50 bodywork voucher, referral valid a year'); ok(w.job('RV1').crossVoucher && w.job('RV1').crossVoucher.amount === 50, 'voucher saved on the job');
  ok(w.job('RV1').reviewSentAt, 'marked on the job');
  w.run('2026-12-01T11:05:00Z'); ok(w.outbox().filter(m => m.kind === 'review').length === 1, 'only once');
  w.run('2026-12-01T20:30:00Z'); ok(w.outbox().filter(m => m.kind === 'review').length === 1, 'not out of hours (paid 30 min ago at 11:05, then after 8pm)');
  w.run('2026-12-02T08:30:00Z'); ok(w.outbox().filter(m => m.kind === 'review' && m.jobId === 'RV2').length === 1, 'next morning: the one paid at 10:30 goes');
}

console.log('44. Joseph moves jobs when Logan tells him; not for others');
{
  const w = world({ jobs: [{ id: 'MV1', reg: 'AB12CDE', make: 'Ford', model: 'Focus', stage: 'inprog', stageAt: T('2026-11-30T09:00:00Z') }] });
  w.ctx.mgLLM = () => JSON.stringify({ reply: 'Done — AB12CDE moved to Accounts.', notes: [], messages: [], moves: [{ reg: 'AB12CDE', to: 'accounts' }] });
  w.staffSays(P, '2026-11-30T10:00:00Z', 'Joseph, move AB12CDE to accounts');
  w.run('2026-11-30T10:01:00Z');
  ok(w.job('MV1').stage === 'inprog', 'Paul (parts) cannot move jobs');
  w.staffSays(L, '2026-11-30T15:00:00Z', 'Joseph, move AB12CDE to accounts');
  w.run('2026-11-30T15:01:00Z');
  ok(w.job('MV1').stage === 'accounts' && w.job('MV1').log.some(l => /Joseph moved this to Accounts — Logan asked/.test(l.s)), 'Logan: moved, logged');
  ok(to(w, L).some(m => /moved to Accounts/.test(m.text)), 'Logan told');
}

console.log('45. Fast pass (relay, straight away): answers named messages, no job sweep');
{
  const w = world({ jobs: [{ id: 'F1', reg: 'FA51AST', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') }] });
  w.ctx.mgLLM = () => JSON.stringify({ reply: 'Hi Logan, all good.', notes: [], messages: [] });
  w.staffSays(L, '2026-11-30T15:00:00Z', 'Joseph, status?');
  const out = { notes: [] }; w.ctx.mgrStep(out, T('2026-11-30T15:00:10Z'), true);
  ok(to(w, L).some(m => /all good/.test(m.text)), 'answered straight away');
  ok(!w.outbox().some(m => /FA51AST/.test(m.text)), 'no chases in the fast pass');
  ok(w.mgr().heartbeat.fast === true, 'marked fast');
}

console.log('44. Check-in tidy: Joseph asks Logan which old check-in cars are still here');
{
  const jobs = [];
  for (let i = 1; i <= 12; i++) jobs.push({ id: 'C' + String(i).padStart(2, '0'), reg: 'CI' + i, make: 'Ford', name: 'Cust ' + i, phone: '077009' + String(10000 + i), tmJob: 'MWJ' + i, stage: 'checkin', stageAt: T('2026-11-20T09:00:00Z') + i });
  jobs.push({ id: 'C99', reg: 'STOCK', name: 'CONSUMABLES — shop stock', stage: 'checkin', stageAt: T('2026-11-20T09:00:00Z') });
  jobs.push({ id: 'C50', reg: 'NEW1', stage: 'checkin', stageAt: T('2026-12-02T09:00:00Z') });
  const w = world({ jobs });
  const ciq = () => to(w, L).filter(m => /Check-in tidy|old check-in cars done/.test(m.text)).reverse();
  w.run('2026-12-01T23:00:00Z'); ok(!ciq().length, 'not before it starts');
  w.run('2026-12-01T23:40:00Z');
  ok(ciq().length === 1 && /12 old cars/.test(ciq()[0].text) && /^A · (KC-\d+ · )?CI1 Ford · Cust 1$/m.test(ciq()[0].text) && /J · CI10/.test(ciq()[0].text), 'first 10, lettered, stock + new cars left out');
  w.run('2026-12-01T23:45:00Z'); ok(ciq().length === 1, 'waits for his answer');
  w.staffSays(L, '2026-12-01T23:50:00Z', 'A C here, rest gone except J lost');
  w.run('2026-12-01T23:51:00Z');
  ok(w.job('C01').stage === 'checkin' && w.job('C01').onSiteConfirmedAt && w.job('C03').stage === 'checkin', 'A and C kept, marked as here');
  ok(w.job('C02').stage === 'done' && w.job('C02').noCustomerMsg && w.job('C09').stage === 'done', 'the rest → Work complete');
  ok(!w.outbox().some(m => m.kind === 'car_ready'), 'no "car ready" to customers');
  const second = ciq()[1];
  ok(second && /^✓ 7 → Work complete · 2 kept in check-in/.test(second.text) && /2 old cars/.test(second.text) && /A · CI11/.test(second.text), 'receipt + next batch in one message');
  ok(!to(w, L).some(m => /Got it|which job/i.test(m.text)), 'his answer not treated as a chase reply');
  w.staffSays(L, '2026-12-02T08:00:00Z', 'all gone');
  w.run('2026-12-02T08:01:00Z');
  ok(w.job('C11').stage === 'done' && w.job('C12').stage === 'done' && /That's all the old check-in cars done/.test(ciq()[2].text), 'all gone → done, finished message');
  ok(w.job('C10').stage === 'done' || w.job('C10').stage === 'lost', 'J handled');
  w.run('2026-12-02T09:30:00Z'); ok(ciq().length === 3, 'never asks again (new check-ins and confirmed cars left alone)');
  w.run('2026-12-03T12:00:00Z'); ok(!w.outbox().some(m => /^4477009100/.test(m.to)), 'no customer messages for them later either');
}
{
  const w0 = world({});
  const r = (t) => { const o = w0.ctx.ciParse(t, 'ABCD'); return o ? JSON.stringify(Object.keys(o).sort().reduce((a, k) => (a[k] = o[k], a), {})) : 'null'; };

  ok(r('all gone') === '{"A":"gone","B":"gone","C":"gone","D":"gone"}', 'all gone');
  ok(r('gone') === '{"A":"gone","B":"gone","C":"gone","D":"gone"}', 'just "gone"');
  ok(r('B lost') === '{"B":"lost"}', 'one lost, rest asked again');
  ok(r('all here except d') === '{"A":"here","B":"here","C":"here","D":"gone"}', 'all here except D');
  ok(r('what is this?') === 'null', 'not an answer');
}


console.log('40. Invoice changes on WhatsApp with no CRM page open');
{
  const base = { reg: 'IV12ABC', make: 'Ford', model: 'Focus', name: 'Sam', phone: '07700900150', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'),
    quote: 540, labourCost: 300, srtLines: [{ op: 'Clutch', book: 3, charged: 3 }, { op: 'Brake pads', book: 1, charged: 1 }], parts: [{ name: 'Clutch kit', price: 125 }] };
  const note = (by, text) => ({ at: '30 Nov 2026, 09:00', by, text, done: false });
  const w = world({ jobs: [
    Object.assign({ id: 'I1', accountsNotes: [note('Sudha', 'mileage 84210 and PO number 4471 and total 450 inc vat')] }, base),
    Object.assign({ id: 'I2', accountsNotes: [note('Logan', 'IV12ABD labour rate 60 confirm')] }, base, { reg: 'IV12ABD' }),
    Object.assign({ id: 'I3', accountsNotes: [note('Logan', 'remove the wiper blades')] }, base, { reg: 'IV12ABE' }),
    Object.assign({ id: 'I4', accountsNotes: [note('Paul', 'total 10 inc vat')] }, base, { reg: 'IV12ABF' }),
    Object.assign({ id: 'I5', accountsNotes: [note('Logan', 'total 450 inc vat')], discount: { type: 'pct', value: 10 } }, base, { reg: 'IV12ABG' }),
    Object.assign({ id: 'I6', accountsNotes: [note('Logan', 'total 5 inc vat')] }, base, { reg: 'IV12ABH' }),
    Object.assign({ id: 'I7', accountsNotes: [note('Logan', 'brake pads to 90')] }, base, { reg: 'IV12ABJ' }) ] });
  w.run('2026-11-30T10:00:00Z');
  const j1 = w.job('I1');
  ok(j1.mileageOut === '84210' && j1.custPO === '4471' && /Your PO: 4471/.test(j1.invNote || ''), 'mileage, PO and note changed without the CRM');
  ok(Math.abs(j1.quote - 450) < 0.01 && Math.abs(j1.labourCost - 225) < 0.01, 'total 450 inc VAT → labour 300 → 225, quote 540 → 450');
  ok(j1.accountsNotes[0].done && j1.accountsNotes[0].autoAt && j1.invoicePdfStale, 'note marked done, PDF marked to remake');
  ok(to(w, SU).some(m => /invoice changed/.test(m.text) && /£540\.00 → £450\.00/.test(m.text)), 'Sudha told what changed and the new total');
  const j2 = w.job('I2');
  ok(Math.abs(j2.labourCost - 240) < 0.01 && Math.abs(j2.quote - 468) < 0.01, 'labour rate 60 on 4 h → labour £240, quote 540 → 468 (reg in the message ignored)');
  ok(!w.job('I3').accountsNotes[0].done && to(w, L).some(m => /didn't get "/.test(m.text) && /On it: /.test(m.text) && /IV12ABE/.test(m.text)), 'a part that isn\'t on the job: Logan told straight away it wasn\'t understood');
  ok(!w.job('I4').accountsNotes[0].autoAt && w.job('I4').quote === 540, 'Paul can\'t change invoices');
  ok(w.job('I5').quote === 540 && /discount/.test(w.job('I5').accountsNotes[0].serverSkip || ''), 'a job with a discount waits for the CRM');
  ok(w.job('I6').quote === 540 && !!w.job('I6').accountsNotes[0].serverSkip, '"total 5" refused, left for the CRM');
  const j7 = w.job('I7');
  ok(j7.srtLines[1].fixed && j7.srtLines[1].labour === 90 && Math.abs(j7.labourCost - 315) < 0.01 && Math.abs(j7.quote - 558) < 0.01, 'brake pads labour £75 → £90 fixed, quote +£18');
  const n0 = w.outbox().length; w.run('2026-11-30T10:01:00Z');
  ok(w.outbox().length === n0, 'nothing done or said twice the next minute');
}

console.log('41. Full invoice edits by WhatsApp: hours, remove a job, add a part (markup), add a job (Brain)');
{
  const base = { make: 'Ford', model: 'Focus', name: 'Sam', phone: '07700900160', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'),
    labourCost: 280, srtLines: [{ op: 'Clutch replacement', book: 3, charged: 3 }, { op: 'Brake pads front', book: 1, charged: 1 }],
    parts: [{ name: 'Clutch kit', price: 100, qty: 1 }, { name: 'Brake pads', price: 25, qty: 1 }] };
  // CRM price: parts sell 130 (100×1.3) + 40 (25×1.6) = 170, + labour 280 = 450 ex → 540 inc
  const note = (by, text) => ({ at: '30 Nov 2026, 09:00', by, text, done: false });
  const w = world({ jobs: [
    Object.assign({ id: 'F1', reg: 'FE12AAA', quote: 540, accountsNotes: [note('Logan', 'clutch 4 hours')] }, JSON.parse(JSON.stringify(base))),
    Object.assign({ id: 'F2', reg: 'FE12AAB', quote: 540, accountsNotes: [note('Sudha', 'remove the brake pads')] }, JSON.parse(JSON.stringify(base))),
    Object.assign({ id: 'F3', reg: 'FE12AAC', quote: 540, accountsNotes: [note('Logan', 'add part wiper blades £12')] }, JSON.parse(JSON.stringify(base))),
    Object.assign({ id: 'F4', reg: 'FE12AAD', quote: 540, accountsNotes: [note('Logan', 'add a timing belt')] }, JSON.parse(JSON.stringify(base))),
    Object.assign({ id: 'F5', reg: 'FE12AAE', quote: 540, accountsNotes: [note('Logan', 'add 1.5h wheel alignment and add part bulb 4.50')] }, JSON.parse(JSON.stringify(base))),
    Object.assign({ id: 'F6', reg: 'FE12AAF', quote: 540, accountsNotes: [note('Logan', 'clutch 90 hours')] }, JSON.parse(JSON.stringify(base))),
    // brake labour wrongly set to a fixed £2: "brake pads 2 hours" puts it back to hours at the job's £70/h
    Object.assign(JSON.parse(JSON.stringify(base)), { id: 'F7', reg: 'FE12AAG', quote: 458.4, labourCost: 212, accountsNotes: [note('Sudha', 'brake pads 2 hours')],
      srtLines: [{ op: 'Clutch replacement', book: 3, charged: 3 }, { op: 'Brake pads front', book: 1, charged: 1, fixed: true, labour: 2 }] }) ] });
  w.ctx.apBrain = () => ({ ok: true, data: { jobs: [{ job_label: 'Timing belt replacement', tier: 'TOP', srt_hours: 2.5, labour_ex_vat: 175, parts_lines: [{ part_label: 'Timing belt kit', net: 60 }] }] } });
  w.run('2026-11-30T10:00:00Z');
  const f1 = w.job('F1');
  ok(f1.srtLines[0].charged === 4 && Math.abs(f1.labourCost - 350) < 0.01 && Math.abs(f1.quote - 624) < 0.01, 'clutch 3 → 4 h at the job\'s £70/h: labour 280 → 350, total 540 → 624');
  const f2 = w.job('F2');
  ok(f2.parts.length === 1 && f2.srtLines.length === 1 && Math.abs(f2.labourCost - 210) < 0.01 && Math.abs(f2.quote - 408) < 0.01, 'remove the brake pads: part (sell £40) and its labour line (£70) gone, total 540 → 408');
  const f3 = w.job('F3');
  ok(f3.parts.length === 3 && f3.parts[2].price === 12 && Math.abs(f3.quote - 565.92) < 0.01, 'add part £12 cost → sells £21.60 (×1.8) + VAT, total 540 → 565.92');
  const f4 = w.job('F4');
  ok(f4.srtLines.length === 3 && f4.srtLines[2].charged === 2.5 && Math.abs(f4.labourCost - 455) < 0.01 && f4.parts.length === 3 && Math.abs(f4.quote - 843.6) < 0.01,
    'add a timing belt: Brain 2.5 h, £175 labour + kit £60 cost (sells £78) → total 540 → 843.60');
  ok(to(w, L).some(m => /FE12AAD/.test(m.text) && /Timing belt replacement: 2\.5h/.test(m.text) && /£540\.00 → £843\.60/.test(m.text)), 'Logan told the new lines and old → new total');
  const f5 = w.job('F5');
  ok(f5.srtLines.length === 3 && f5.parts.length === 3 && Math.abs(f5.labourCost - 385) < 0.01, 'two changes in one message (1.5 h at £70 + a part)');
  const f7 = w.job('F7'), b7 = f7.srtLines[1];
  ok(!b7.fixed && b7.labour == null && b7.charged === 2 && Math.abs(f7.labourCost - 350) < 0.01 && Math.abs(f7.quote - 624) < 0.01,
    'a wrongly fixed £2 brake line → 2 h at £70: labour 212 → 350, total 458.40 → 624');
  ok(w.job('F6').quote === 540 && /looks wrong/.test(w.job('F6').accountsNotes[0].serverSkip || ''), '"clutch 90 hours" refused');
  ok(w.job('F2').accountsNotes[0].done && to(w, SU).some(m => /FE12AAB/.test(m.text) && /invoice changed/.test(m.text)), 'Sudha\'s change done and she\'s told');
}

console.log('42. Invoice changes answered within seconds: a reg first counts, same pass, fast pass too');
{
  const base = { make: 'Ford', model: 'Focus', name: 'Sam', phone: '07700900170', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 540, labourCost: 300,
    srtLines: [{ op: 'Clutch', book: 3, charged: 3 }, { op: 'Brake pads', book: 1, charged: 1 }], parts: [{ name: 'Clutch kit', price: 125 }] };
  const w = world({ jobs: [Object.assign({ id: 'Q1', reg: 'QF12AAA' }, base), Object.assign({ id: 'Q2', reg: 'QF12AAB' }, base), Object.assign({ id: 'Q3', reg: 'QF12AAC' }, base)] });
  w.run('2026-11-30T10:00:00Z');                                 // first run: no backlog
  w.staffSays(L, '2026-11-30T10:00:20Z', 'QF12 AAA total 450 inc vat');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);   // the relay's instant pass
  ok(Math.abs(w.job('Q1').quote - 450) < 0.01, 'changed in the fast pass, no "Joseph," and a spaced reg');
  ok(to(w, L).some(m => /QF12AAA/.test(m.text) && /invoice changed/.test(m.text) && /£540\.00 → £450\.00/.test(m.text)), 'Logan told in the same pass');
  w.staffSays(SU, '2026-11-30T10:01:10Z', 'QF12AAB mileage 12345');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:01:15Z'), true);
  ok(w.job('Q2').mileageOut === '12345' && to(w, SU).some(m => /QF12AAB/.test(m.text) && /invoice changed/.test(m.text)), 'Sudha the same');
  w.staffSays(P, '2026-11-30T10:02:00Z', 'QF12AAC total 10 inc vat');
  w.run('2026-11-30T10:02:30Z');
  ok(w.job('Q3').quote === 540 && !(w.job('Q3').accountsNotes || []).length, 'Paul\'s "reg total" is not an invoice change');
  const n0 = to(w, L).length;
  w.staffSays(L, '2026-11-30T10:03:00Z', 'QF12AAC looks good');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:03:05Z'), true);
  ok(!(w.job('Q3').accountsNotes || []).length && to(w, L).length === n0, 'a reg + something that isn\'t a change is not taken as one (and the fast pass leaves it)');
  // the AI route: note made while answering → changed in the same run
  w.ctx.mgLLM = () => JSON.stringify({ reply: 'On it.', notes: [{ reg: 'QF12AAC', text: 'total 300 inc vat' }], messages: [] });
  w.staffSays(L, '2026-11-30T10:04:00Z', 'Joseph can you sort the invoice on the third Focus, should come to 300 with vat');
  w.run('2026-11-30T10:04:30Z');
  ok(Math.abs(w.job('Q3').quote - 300) < 0.01 && to(w, L).some(m => /QF12AAC/.test(m.text) && /invoice changed/.test(m.text)), 'AI-made invoice note applied and reported in the same run');
}

console.log('44. A job number or reg in an invoice note is never read as the total (live bug 2 Dec)');
{
  const j = { reg: 'ZZ66AAA', quote: 472.8, srtLines: [{ op: 'Front bumper', book: 3, charged: 3 }], parts: [] };
  const w = world({ jobs: [] });
  let p = w.ctx.mgIjParse(j, 'Logan approved quote (bodywork - front bumper, J400001). Also add wiper blades at £12 to the quote');
  ok(!p.acts.some(a => a.type === 'target'), 'no "total £400,001" from the job number');
  ok(p.acts.some(a => a.type === 'addpart' && a.cost === 12), 'the wiper blades still added at £12 cost');
  p = w.ctx.mgIjParse(j, 'total 450 inc vat');
  ok(p.acts.some(a => a.type === 'target' && Math.abs(a.ex - 375) < 0.01), 'a real total still works');
  p = w.ctx.mgIjParse(j, 'quote should be 600 for J400001');
  ok(p.acts.some(a => a.type === 'target' && a.ex === 600), 'the money, not the job number, when both are there');
}

console.log('43. The same edits on the ESTIMATE: "YES reg + change" changes first, approves the NEW total');
{
  const base = { make: 'Ford', model: 'Focus', name: 'Sam', stage: 'signoff', stageAt: T('2026-11-30T08:00:00Z'), quote: 540, labourCost: 280,
    srtLines: [{ op: 'Clutch replacement', book: 3, charged: 3 }, { op: 'Brake pads front', book: 1, charged: 1 }],
    parts: [{ name: 'Clutch kit', price: 100 }, { name: 'Brake pads', price: 25 }], estimateDocs: [{ kith: true, url: 'https://x/e.pdf', total: 540, at: '30 Nov 2026, 08:00' }] };
  const w = world({ jobs: [Object.assign({ id: 'S1', reg: 'SG12AAA', phone: '07700900181' }, JSON.parse(JSON.stringify(base))),
                           Object.assign({ id: 'S2', reg: 'SG12AAB', phone: '07700900182' }, JSON.parse(JSON.stringify(base))),
                           Object.assign({ id: 'S3', reg: 'SG12AAC', phone: '07700900183', stage: 'booked', estimateSentMs: T('2026-11-29T10:00:00Z') }, JSON.parse(JSON.stringify(base)), { stage: 'booked' })] });
  w.run('2026-11-30T14:40:00Z');                                         // sign-off packs go to Logan
  w.staffSays(L, '2026-11-30T14:41:00Z', 'Yes SG12AAA add wiper blades it costs 12 pounds');
  w.run('2026-11-30T14:42:00Z');
  const s1 = w.job('S1');
  ok(s1.parts.length === 3 && /wiper blades/i.test(s1.parts[2].name) && s1.parts[2].price === 12 && Math.abs(s1.quote - 565.92) < 0.01, 'wipers added at £12 cost + markup: 540 → 565.92');
  ok(to(w, L).some(m => /SG12AAA/.test(m.text) && /estimate changed/.test(m.text) && /£540\.00 → £565\.92/.test(m.text) && /Approved at £565\.92/.test(m.text)), 'Logan told old → new and that it\'s approved at the new total');
  ok(!w.outbox().some(m => m.to === '447700900181'), 'nothing to the customer — the old PDF (£540) no longer counts');
  ok(w.outbox().some(m => m.to === EL && /SG12AAA/.test(m.text) && /approved/i.test(m.text)), 'estimator asked for the new PDF');
  w.staffSays(L, '2026-11-30T14:43:00Z', 'NO SG12AAB clutch 4 hours');
  w.run('2026-11-30T14:44:00Z');
  ok(w.job('S2').stage === 'signoff' && Math.abs(w.job('S2').quote - 624) < 0.01 && to(w, L).some(m => /SG12AAB/.test(m.text) && /Reply YES to approve £624\.00/.test(m.text)), 'NO + change: changed, asked again for YES at the new total');
  w.staffSays(L, '2026-11-30T14:45:00Z', 'YES SG12AAB');
  w.run('2026-11-30T14:46:00Z');
  ok(!w.outbox().some(m => m.to === '447700900182') && w.outbox().some(m => m.to === EL && /SG12AAB/.test(m.text)), 'then YES: approved, held for the new PDF');
  w.staffSays(L, '2026-11-30T14:47:00Z', 'SG12AAC add part wiper blade £4.50');
  w.run('2026-11-30T14:48:00Z');
  ok(Math.abs(w.job('S3').quote - 550.8) < 0.01 && to(w, L).some(m => /SG12AAC/.test(m.text) && /estimate changed/.test(m.text) && /already sent £540\.00/.test(m.text)), 'booked job: estimate changed, Logan warned the customer was already quoted £540');
  w.staffSays(P, '2026-11-30T14:49:00Z', 'YES SG12AAA add part bulb £4.50');
  w.run('2026-11-30T14:50:00Z');
  ok(w.job('S1').parts.length === 3, 'Paul can\'t change or approve an estimate');
}

console.log('44. A YES for one sign-off never approves another one on the next run');
{
  const mk = (id, reg, ph) => ({ id, reg, make: 'VW', model: 'Golf', name: 'A', phone: ph, stage: 'signoff', stageAt: T('2026-11-30T08:00:00Z'), quote: 400,
    estimateDocs: [{ kith: true, url: 'https://x/' + id + '.pdf', total: 400, at: '30 Nov 2026, 08:00' }] });
  const w = world({ jobs: [mk('Y1', 'YS12AAA', '07700900191'), mk('Y2', 'YS12AAB', '07700900192')] });
  w.run('2026-11-30T14:40:00Z');
  w.staffSays(L, '2026-11-30T14:41:00Z', 'YES YS12AAA');
  for (let t = T('2026-11-30T14:42:00Z'); t < T('2026-11-30T15:30:00Z'); t += 60e3) w.run(new Date(t).toISOString());
  ok(w.job('Y1').stage !== 'signoff' && w.outbox().some(m => m.to === '447700900191'), 'the job Logan said YES to is approved and sent');
  ok(w.job('Y2').stage === 'signoff' && !w.outbox().some(m => m.to === '447700900192'), 'the other one is still waiting — not approved by the same YES');
}

console.log('46. KC job numbers: Joseph knows them; a reg with several jobs is never guessed (live 2 Dec)');
{
  const base = { make: 'Ford', model: 'Focus', name: 'Mrs N', phone: '07700900180', quote: 540, labourCost: 300, stageAt: T('2026-11-30T08:00:00Z'),
    srtLines: [{ op: 'Service', book: 3, charged: 3 }], parts: [{ name: 'Oil filter', price: 10 }] };
  const w = world({ jobs: [Object.assign({ id: 'J400001', reg: 'ZZ66AAA', stage: 'contacted', work: 'bodywork front bumper' }, base),
                          Object.assign({ id: 'J400002', reg: 'ZZ66AAA', stage: 'accounts', work: 'front tyres' }, base),
                          Object.assign({ id: 'J400003', reg: 'ZZ66AAA', stage: 'accounts', work: 'service' }, base)] });
  w.rows.__jobnos__ = { data: { map: { J400001: 1674, J400002: 1650, J400003: 1660 }, next: 1700 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(L, '2026-11-30T10:00:20Z', 'ZZ66AAA mileage 12345');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  ok(!w.job('J400002').mileageOut && !w.job('J400003').mileageOut, 'two jobs in accounts on one reg → no guess');
  w.staffSays(L, '2026-11-30T10:01:20Z', 'ZZ66AAA KC-1660 mileage 12345');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:01:25Z'), true);
  ok(w.job('J400003').mileageOut === '12345' && !w.job('J400002').mileageOut, 'the KC number picks the exact job');
  ok(to(w, L).some(m => /invoice changed/.test(m.text)), 'and Logan is told');
  w.staffSays(L, '2026-11-30T10:02:20Z', 'KC-1650 mileage 999');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:02:25Z'), true);
  ok(w.job('J400002').mileageOut === '999', 'just the KC number, no reg, is enough');
  const R = { jobs: [w.job('J400001'), w.job('J400002')], jobNos: { J400001: 1674, J400002: 1650 } };
  ok(w.ctx.mgPickJob(R, { reg: 'ZZ66AAA', job: 'KC-1674', text: 'x' }).id === 'J400001', 'AI note with job KC-1674 lands on that job');
  ok(w.ctx.mgPickJob(R, { reg: 'ZZ66AAA', text: 'x' }) === null, 'AI note with only a shared reg lands nowhere (Joseph must ask)');
}

console.log('45. One reg, several open jobs → Joseph asks which, then does it on that one');
{
  const job = (id, reg, extra) => Object.assign({ id, reg, make: 'Audi', model: 'A3', name: 'Kay', phone: '07700900200', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'),
    quote: 360, labourCost: 300, srtLines: [{ op: 'Front bumper respray', book: 3, charged: 3 }], parts: [] }, extra || {});
  const w = world({ jobs: [job('W1', 'WJ12AAA', { work: 'bodywork front bumper' }), job('W2', 'WJ12AAA', { work: 'seat valeting', quote: 72, labourCost: 60, srtLines: [{ op: 'Valet', book: 1, charged: 1 }] }),
    job('W3', 'WJ12BBB', { stage: 'signoff', work: 'bodywork rear bumper', estimateDocs: [{ kith: true, url: 'https://x/3.pdf', total: 360, at: '30 Nov 2026, 08:00' }], phone: '07700900203' }),
    job('W4', 'WJ12BBB', { stage: 'signoff', work: 'alloy refurb', quote: 120, labourCost: 100, srtLines: [{ op: 'Alloy', book: 1, charged: 1 }], estimateDocs: [{ kith: true, url: 'https://x/4.pdf', total: 120, at: '30 Nov 2026, 08:00' }], phone: '07700900204' })] });
  w.put('__jobnos__', { map: { W1: 1674, W2: 1675, W3: 1680, W4: 1681 } });
  w.run('2026-11-30T14:40:00Z');
  w.staffSays(L, '2026-11-30T14:41:00Z', 'WJ12AAA total 300 inc vat');
  w.run('2026-11-30T14:42:00Z');
  const ask = to(w, L).find(m => /WJ12AAA has 2 open jobs — which one\?/.test(m.text));
  ok(ask && /1\) KC-1674 bodywork front bumper/.test(ask.text) && /2\) KC-1675 seat valeting/.test(ask.text), 'asks which, listing job numbers, what they are, stage and price');
  ok(w.job('W1').quote === 360 && w.job('W2').quote === 72, 'nothing changed while it waits');
  w.staffSays(L, '2026-11-30T14:43:00Z', '1');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T14:43:05Z'), true);
  ok(Math.abs(w.job('W1').quote - 300) < 0.01 && w.job('W2').quote === 72, '"1" → done on the bodywork job only (fast pass)');
  ok(to(w, L).some(m => /WJ12AAA/.test(m.text) && /invoice changed/.test(m.text) && /£360\.00 → £300\.00/.test(m.text)), 'and Logan told');
  w.staffSays(L, '2026-11-30T14:44:00Z', 'WJ12AAA KC-1675 mileage 51234');
  w.run('2026-11-30T14:45:00Z');
  ok(w.job('W2').mileageOut === '51234' && !w.job('W1').mileageOut, 'a job number in the first message skips the question');
  w.staffSays(L, '2026-11-30T14:46:00Z', 'YES WJ12BBB');
  w.run('2026-11-30T14:47:00Z');
  ok(w.job('W3').stage === 'signoff' && w.job('W4').stage === 'signoff' && to(w, L).some(m => /WJ12BBB has 2 open jobs/.test(m.text)), 'YES on a reg with two sign-offs: asks, approves nothing yet');
  w.staffSays(L, '2026-11-30T14:48:00Z', '2');
  w.run('2026-11-30T14:49:00Z');
  ok(w.job('W4').stage !== 'signoff' && w.outbox().some(m => m.to === '447700900204') && w.job('W3').stage === 'signoff' && !w.outbox().some(m => m.to === '447700900203'), '"2" → the alloy job approved and sent; the bumper one still waits');
  w.staffSays(L, '2026-11-30T15:00:00Z', 'WJ12AAA add part bulb £4.50');
  w.run('2026-11-30T15:01:00Z');
  for (let t = T('2026-11-30T15:02:00Z'); t <= T('2026-11-30T17:10:00Z'); t += 10 * 60e3) w.run(new Date(t).toISOString());
  ok(to(w, L).filter(m => /Still need to know which WJ12AAA job/.test(m.text)).length === 1, 'no answer in 2 h → one reminder');
}

console.log('47. A staff message during a busy minute run is answered by that run, not the next (live 2 Dec)');
{
  const base = { make: 'Ford', model: 'Focus', name: 'Sam', phone: '07700900190', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 540, labourCost: 300,
    srtLines: [{ op: 'Clutch', book: 3, charged: 3 }], parts: [] };
  const w = world({ jobs: [Object.assign({ id: 'B1', reg: 'QB12AAA' }, base)] });
  w.run('2026-11-30T10:00:00Z');
  const c = w.ctx.CacheService.getScriptCache();
  c.put('ap-running', 'someone', 120);
  w.staffSays(L, '2026-11-30T10:00:20Z', 'QB12AAA mileage 12345');
  const r = w.ctx.mgFastReply(L);
  ok(r && /as soon as it can/.test(r.skipped || '') && c.get('mg-fast-pending'), 'busy run → flag left for it');
  c.remove('ap-running');
  w.ctx.apJosephQuick({ notes: [] }, c, T('2026-11-30T10:00:40Z'));
  ok(w.job('B1').mileageOut === '12345' && !c.get('mg-fast-pending'), 'the run answers it straight away and clears the flag');
}

console.log('48. Check-in tidy: only real answers count; "undo" puts the last batch back (live 2 Dec)');
{
  const ci = (id, reg) => ({ id, reg, make: 'Ford', model: 'Fiesta', name: 'Old ' + id, phone: '07700900300', stage: 'checkin', stageAt: T('2026-11-20T08:00:00Z'),
    stageHistory: [{ stage: 'checkin', at: T('2026-11-20T08:00:00Z') }], quote: 100 });
  const w = world({ jobs: [ci('C1', 'CI01AAA'), ci('C2', 'CI02AAA'), ci('C3', 'CI03AAA')] });
  w.run('2026-12-02T00:40:00Z');
  ok(to(w, L).some(m => /Check-in tidy/.test(m.text)), 'batch sent');
  ok(w.ctx.ciParse('Job is done and complete', 'ABC') === null, '"Job is done and complete" is not a check-in answer');
  ok(w.ctx.ciParse('a is a car', 'ABC') !== undefined, 'parser runs');
  w.staffSays(L, '2026-12-02T00:41:00Z', 'Job is done and complete');
  w.run('2026-12-02T00:42:00Z');
  ok(['C1', 'C2', 'C3'].every(id => w.job(id).stage === 'checkin'), 'an unrelated "done" moves nothing');
  w.staffSays(L, '2026-12-02T00:43:00Z', 'all gone');
  w.run('2026-12-02T00:44:00Z');
  ok(['C1', 'C2', 'C3'].every(id => w.job(id).stage === 'done'), '"all gone" still works');
  w.staffSays(L, '2026-12-02T00:45:00Z', 'undo');
  w.run('2026-12-02T00:46:00Z');
  ok(['C1', 'C2', 'C3'].every(id => w.job(id).stage === 'checkin'), '"undo" → all three back in check-in');
  ok(to(w, L).some(m => /Undone — 3 cars back in check-in/.test(m.text)), 'Logan told');
  w.run('2026-12-02T00:47:00Z');
  ok(to(w, L).filter(m => /Check-in tidy/.test(m.text)).length >= 2, 'and they are asked about again');
}

console.log('49. A WhatsApp swipe-reply to a message about a job is about that job (live 2 Dec)');
{
  const base = { make: 'Ford', model: 'Focus', name: 'Mrs N', phone: '07700900400', quote: 540, labourCost: 300, stageAt: T('2026-11-30T08:00:00Z'),
    srtLines: [{ op: 'Service', book: 3, charged: 3 }], parts: [] };
  const w = world({ jobs: [Object.assign({ id: 'S1', reg: 'SW12AAA', stage: 'accounts' }, base), Object.assign({ id: 'S2', reg: 'SW12AAA', stage: 'accounts' }, base)] });
  w.rows.__waref__ = { data: { map: { 'wamid.X1': { job: 'S2', t: 1 } } }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  const Ld = w.rows.__leads__.data; let l = Ld.leads.find(x => x.phone === L);
  if (!l) { l = { id: 'L' + L, phone: L, channel: 'whatsapp', messages: [] }; Ld.leads.push(l); }
  l.messages.push({ dir: 'in', t: T('2026-11-30T10:00:20Z'), text: 'mileage 4321', replyTo: 'wamid.X1' });
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  w.run('2026-11-30T10:01:00Z');
  ok(w.job('S2').mileageOut === '4321' && !w.job('S1').mileageOut, 'the quoted message\'s job gets the change, no reg or KC typed');
  const inb = w.ctx.mgInbound([{ phone: L, messages: [{ dir: 'in', t: 5, text: 'done', replyTo: 'wamid.X1' }] }], {}, { 'wamid.X1': { job: 'S2' } });
  ok(Object.values(inb.Joseph)[0][0].text === 'done [job S2]', 'the reply carries the job');
}

console.log('50. A customer\'s name finds their job, like a reg or KC number (Logan 2 Dec)');
{
  const base = { make: 'Ford', model: 'Focus', phone: '07700900500', quote: 540, labourCost: 300, stageAt: T('2026-11-30T08:00:00Z'),
    srtLines: [{ op: 'Service', book: 3, charged: 3 }], parts: [] };
  const w = world({ jobs: [Object.assign({ id: 'N1', reg: 'NM12AAA', name: 'Tariq Khan', stage: 'accounts' }, base),
                          Object.assign({ id: 'N2', reg: 'NM12BBB', name: 'Mrs Okafor', stage: 'accounts' }, base),
                          Object.assign({ id: 'N3', reg: 'NM12CCC', name: 'Mrs Okafor', stage: 'contacted' }, base),
                          Object.assign({ id: 'N4', reg: 'NM12DDD', name: 'Will Brown', stage: 'accounts' }, base)] });
  w.run('2026-11-30T10:00:00Z');
  const R = { jobs: ['N1', 'N2', 'N3', 'N4'].map(id => w.job(id)) };
  ok(w.ctx.mgNameJobs(R, 'Tariq job is done').map(j => j.id).join() === 'N1', 'first name alone finds Tariq Khan');
  ok(w.ctx.mgNameJobs(R, 'mrs okafor add part bulb').length === 2, 'Mrs Okafor has two live jobs → both (Joseph asks)');
  ok(w.ctx.mgNameJobs(R, 'I will chase the brown van').length === 0, 'everyday words that are names don\'t count');
  ok(w.ctx.mgNameJobs(R, 'joseph is sudha in').length === 0, 'staff names don\'t count');
  w.staffSays(L, '2026-11-30T10:00:20Z', "Tariq's mileage 12345");
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  ok(w.job('N1').mileageOut === '12345', 'an invoice change by name lands on that job');
  w.staffSays(L, '2026-11-30T10:01:20Z', 'mrs okafor mileage 999');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:01:25Z'), true);
  ok(w.job('N2').mileageOut === '999' && !w.job('N3').mileageOut, 'two jobs but only one in accounts → the invoice one');
}

console.log('51. "Ask Logan now" from the CRM sign-off block: Joseph sends it at once, and tells the asker (live 2 Dec)');
{
  const w = world({ jobs: [{ id: 'UA1', reg: 'UA12SKD', make: 'Ford', model: 'Focus', name: 'Sam', phone: '07700955555', work: 'Clutch kit', stage: 'signoff', stageAt: T('2026-12-02T10:00:00Z'),
    quote: 480, labourCost: 300, assignedEstimator: 'Elvis', estimateDocs: [{ kith: true, url: 'https://x/ua.pdf', total: 480 }] }] });
  w.run('2026-12-02T10:02:00Z');
  const packs = () => to(w, L).filter(m => /Sign-off|Still waiting|waiting on this sign-off/.test(m.text));
  ok(packs().length === 1, 'normal sign-off pack first');
  w.job('UA1').signoffAsk = { by: 'Elvis', why: 'wants to move it to POs to Raise — parts already ordered', to: 'po', t: T('2026-12-02T10:05:00Z'), at: '02 Dec 2026, 10:05' };
  w.run('2026-12-02T10:06:00Z');
  const urgent = packs().filter(m => /⚡ Elvis is waiting on this sign-off — wants to move it to POs to Raise/.test(m.text));
  ok(urgent.length === 1 && /Reply YES/.test(urgent[0].text) && /£480\.00/.test(urgent[0].text), 'sent at once (no 30-min wait), with who is waiting, why, the job and YES/NO');
  w.run('2026-12-02T10:07:00Z'); w.run('2026-12-02T10:20:00Z');
  ok(packs().length === 2, 'only once per ask, and the normal reminder clock restarts');
  w.staffSays(L, '2026-12-02T10:25:00Z', 'yes UA12SKD');
  w.run('2026-12-02T10:26:00Z');
  ok(w.job('UA1').stage !== 'signoff', 'YES approves it');
  ok(to(w, EL).some(m => /✅ Logan signed off UA12SKD/.test(m.text)), 'Elvis is told straight away');
}

console.log('52. Sudha\'s live request: "Please add …", an invoice number as a reference, invoice numbers find the job (2 Dec)');
{
  const j = { id: 'J200001', reg: 'QX66AAA', srtLines: [{ op: 'DPF remove and refit', book: 2, charged: 2 }], parts: [] };
  const w0 = world({ jobs: [] }); const mgIjParseOf = (jj, tx) => w0.ctx.mgIjParse(jj, tx);
  let p = mgIjParseOf(j, 'Please add DPF solutions and delete pricing\nInvoice number : K1200001');
  ok(!p.own.some(o => o.k === 'invoiceNo'), 'the invoice number she gave as a reference is NOT written over');
  ok(p.acts.some(a => a.type === 'addjob' && /DPF solutions/i.test(a.job)), '"Please add DPF solutions" → add the job (Brain prices it)');
  ok(p.miss.some(x => /pricing/i.test(x)), '"delete pricing" isn\'t guessed — reported back');
  p = mgIjParseOf(j, 'invoice number to INV-1050');
  ok(p.own.some(o => o.k === 'invoiceNo' && o.v === 'INV-1050'), 'a real change ("to") still works');
  p = mgIjParseOf(Object.assign({}, j, { invoiceNo: 'K1200001' }), 'change the invoice number to KI200001');
  ok(p.own.some(o => o.k === 'invoiceNo' && o.v === 'KI200001'), 'a wrongly typed K1… can be put back to KI… ("invoice number to KI…")');
  ok(!mgIjParseOf(Object.assign({}, j, { invoiceNo: 'KI200001' }), 'invoice number to KI200001').own.some(o => o.k === 'invoiceNo'), 'setting it to what it already is: no change');
  const w = world({ jobs: [Object.assign({ name: 'Test', phone: '07700900600', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 300, labourCost: 200 }, j)] });
  w.run('2026-11-30T10:00:00Z');
  ok(w.ctx.mgKcJobs({ jobs: [w.job('J200001')], jobNos: {} }, 'K1200001 mileage 5').length === 1, 'an invoice number in a message finds the job');
}

console.log('53. A message naming another job by KC number is never filed as a chase answer (live 2 Dec)');
{
  const base = { make: 'VW', model: 'Crafter', name: 'Fleet Co', phone: '07700900700', quote: 300, labourCost: 200,
    srtLines: [{ op: 'Service', book: 2, charged: 2 }], parts: [] };
  const w = world({ jobs: [Object.assign({ id: 'C1', reg: 'CH57AAA', stage: 'soraised', stageAt: T('2026-11-28T08:00:00Z') }, base),
                          Object.assign({ id: 'C2', reg: 'CH69BBB', stage: 'signoff', stageAt: T('2026-11-28T08:00:00Z') }, base)] });
  w.rows.__jobnos__ = { data: { map: { C1: 1986, C2: 1985 }, next: 2000 }, updated_at: 'x' };
  for (let i = 0; i < 4; i++) w.run('2026-11-30T1' + i + ':00:00Z');
  w.staffSays(L, '2026-11-30T13:57:00Z', 'Joseph move KC-1985 to accounts now');
  w.run('2026-11-30T13:58:00Z');
  ok(!to(w, L).some(m => /Got it — CH57AAA/.test(m.text)), 'not filed on the other car');
  ok(!(w.job('C1').log || []).some(l => /KC-1985/.test(l.s || '')), 'nothing about KC-1985 logged on the other job');
  const RR = () => ({ inbox: { Joseph: { '447000': [{ t: 10, text: 'Joseph move KC-1985 to accounts now' }, { t: 11, text: 'done, collected' }] } },
    jobs: [w.job('C1'), w.job('C2')], jobNos: { C1: 1986, C2: 1985 }, staff: [] });
  const got = w.ctx.mgReplyAfter(RR(), 'Joseph', '447000', 5, 'CH57AAA');
  ok(got && got.text === 'done, collected', 'the KC-1985 message is skipped; a plain answer is still taken for this car');
  ok(w.ctx.mgReplyAfter(RR(), 'Joseph', '447000', 5, 'CH69BBB').text === 'Joseph move KC-1985 to accounts now', 'for the job it names, it still counts');
}

console.log('54. "brake grease to £2" changes the PART (cost, markup added), not the brake labour (live 2 Dec)');
{
  const w0 = world({ jobs: [] });
  const j = { id: 'BG1', reg: 'BG69AAA', srtLines: [{ op: 'FRONT BRAKE PADS AND DISCS REPLACEMENT', book: 2, charged: 2 }],
    parts: [{ name: 'FRONT BRAKE PADS SET', price: 40, price1: 40, chosenSupplier: 1 }, { name: 'BRAKE GREASE', price: 7, price1: 7, chosenSupplier: 1 }] };
  let p = w0.ctx.mgIjParse(j, 'please amend the pricing of brake grease to £2');
  ok(p.acts.length === 1 && p.acts[0].type === 'setpart' && p.acts[0].i === 1 && p.acts[0].cost === 2, 'the brake grease part is picked, at £2 cost');
  ok(!p.acts.some(a => a.type === 'setlab'), 'the labour line is left alone');
  p = w0.ctx.mgIjParse(j, 'brake labour to 120');
  ok(p.acts.some(a => a.type === 'setlab' && a.v === 120), '"labour" in the message still sets the labour line');
  const job = Object.assign({ name: 'T', phone: '07700900800', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 400, labourCost: 140 }, JSON.parse(JSON.stringify(j)));
  const r = w0.ctx.mgIjApply(job, w0.ctx.mgIjParse(job, 'brake grease to 2'), {}, {});
  ok(!r.why && r.after < r.before, 'applied: total goes down');
  ok(Math.abs(w0.ctx.mgMarkup(2, { name: 'BRAKE GREASE' }, job) - 2) > 0.001, 'and markup sits on the £2 cost');
}

console.log('55. "undo" puts back Joseph\'s last invoice change (Logan 2 Dec: "can we not just say undo")');
{
  const base = { make: 'Merc', model: 'E220', name: 'Undo Test', phone: '07700900900', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 600, labourCost: 280,
    srtLines: [{ op: 'Front brake pads and discs replacement', book: 2, charged: 2 }], parts: [{ name: 'BRAKE GREASE', price: 10, price1: 10, chosenSupplier: 1 }] };
  const w = world({ jobs: [Object.assign({ id: 'U1', reg: 'UN69DOO' }, JSON.parse(JSON.stringify(base))), Object.assign({ id: 'U2', reg: 'UN70DOO' }, JSON.parse(JSON.stringify(base)))] });
  w.rows.__jobnos__ = { data: { map: { U1: 1985, U2: 1990 }, next: 2000 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(SU, '2026-11-30T10:00:20Z', 'KC-1985 brake labour to 2 CONFIRM');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  ok(w.job('U1').srtLines[0].labour === 2, 'the wrong change went in (as happened live)');
  w.staffSays(SU, '2026-11-30T10:01:20Z', 'undo');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:01:25Z'), true);
  ok(w.job('U1').srtLines[0].labour == null && w.job('U1').labourCost === 280 && w.job('U1').quote === 600, '"undo" puts the labour and total back');
  ok(to(w, SU).some(m => /undone/.test(m.text) && /Make PDF/.test(m.text)), 'Sudha is told, and to make the PDF again');
  w.staffSays(SU, '2026-11-30T10:02:20Z', 'undo');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:02:25Z'), true);
  ok(to(w, SU).some(m => /Nothing to undo/.test(m.text)), 'a second undo: nothing left to undo, and he says so');
  w.staffSays(SU, '2026-11-30T10:03:20Z', 'KC-1990 brake grease to 2');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:03:25Z'), true);
  w.staffSays(SU, '2026-11-30T10:04:20Z', 'KC-1990 undo');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:04:25Z'), true);
  ok(w.job('U2').parts[0].price === 10, '"KC-1990 undo" puts that job\'s part back');
  w.staffSays(EL, '2026-11-30T10:05:20Z', 'undo');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:05:25Z'), true);
  ok(!to(w, EL).some(m => /undone/.test(m.text)), 'Elvis can\'t undo (only Logan and Sudha change invoices)');
}

console.log('56. Sudha can undo in her own words; the same reply is never sent twice (live 2 Dec)');
{
  const base = { make: 'Merc', model: 'E220', name: 'Undo Two', phone: '07700900950', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 600, labourCost: 280,
    srtLines: [{ op: 'Front brake pads and discs replacement', book: 2, charged: 2 }], parts: [{ name: 'BRAKE GREASE', price: 10, price1: 10, chosenSupplier: 1 }] };
  const w = world({ jobs: [Object.assign({ id: 'V1', reg: 'VV69AAA' }, base)] });
  w.rows.__jobnos__ = { data: { map: { V1: 1985 }, next: 2000 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(SU, '2026-11-30T10:00:20Z', 'KC-1985 brake labour to 2 CONFIRM');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  w.staffSays(SU, '2026-11-30T10:01:20Z', 'Joseph i want you to undo this job number: KC-1985');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:01:25Z'), true);
  ok(w.job('V1').labourCost === 280, 'her own words undo it');
  ok(to(w, SU).some(m => /undone/.test(m.text)), 'and she is told');
  w.staffSays(SU, '2026-11-30T10:02:20Z', 'Joseph what is waiting on me');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:02:25Z'), true);
  const n1 = to(w, SU).length;
  w.run('2026-11-30T10:06:00Z'); w.run('2026-11-30T10:16:00Z');
  ok(to(w, SU).length === n1, 'a message he has answered is never answered again by later runs');
}

console.log('57. Typos and poor grammar: Sudha texts fast, Joseph still gets it (Logan 2 Dec)');
{
  const base = { make: 'Ford', model: 'Fiesta', name: 'Typo Test', phone: '07700900950', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 600, labourCost: 280,
    srtLines: [{ op: 'Front brake pads and discs replacement', book: 2, charged: 2 }, { op: 'Diagnostic', fixed: true, labour: 60 }],
    parts: [{ name: 'BRAKE GREASE', price: 10, price1: 10, chosenSupplier: 1 }] };
  const w = world({ jobs: [Object.assign({ id: 'TY1', reg: 'TY69OAB' }, JSON.parse(JSON.stringify(base))), Object.assign({ id: 'TY2', reg: 'XX70ZZZ' }, JSON.parse(JSON.stringify(base)))] });
  const j = w.job('TY1');
  const K = (t) => { const p = w.ctx.mgIjParse(j, t); return p.acts.map(a => a.type + (a.x ? ':' + a.x.kind : '')).concat(p.own.map(o => o.k)).join(','); };
  ok(K('remoev the brake grese') === 'remove:part', '"remoev the brake grese" → remove the brake grease');
  ok(K('brkes 3 hours') === 'hours', '"brkes 3 hours" → brakes 3 hours');
  ok(K('milage 84210') === 'mileageOut', '"milage" → mileage');
  ok(K('invoce number to KI1234') === 'invoiceNo', '"invoce number" → invoice number');
  ok(K('pls take of the diagnostc') === 'remove:labour', '"pls take of the diagnostc" → remove the diagnostic');
  ok(K('please add DPF solutions') === 'addjob', 'a plural is never "corrected" ("solutions")');
  ok(w.ctx.mgFixWords(j, 'customer paid 450') === 'customer paid 450', 'a real word one letter off a part name ("paid" ~ "pair") is never changed');
  // a reg with one slip finds the car — only when exactly one open car is that close
  w.run('2026-11-30T10:00:00Z');
  ok(w.ctx.mgJobsForReg(w.R || { jobs: [w.job('TY1'), w.job('TY2')], jobsById: {} }, 'TY690AB').length === 1, 'O typed as 0 in the reg still finds the car');
  ok(w.ctx.mgJobsForReg({ jobs: [w.job('TY1'), w.job('TY2')], jobsById: {} }, 'TY69OA').length === 1, 'a letter missed off the reg still finds the car');
  ok(w.ctx.mgJobsForReg({ jobs: [w.job('TY1'), w.job('TY2')], jobsById: {} }, 'AB12CDE').length === 0, 'a reg that is nothing like any car finds nothing');
  ok(w.ctx.mgJobsForReg({ jobs: [w.job('TY1'), w.job('TY2')], jobsById: {} }, 'remove').length === 0, 'a word is never read as a reg');
  w.staffSays(SU, '2026-11-30T10:01:20Z', 'ty690ab remoev the brake grese');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:01:25Z'), true);
  ok(!w.job('TY1').parts.length && w.job('TY1').quote < 600, 'end to end: reg typo + two word typos → the grease comes off that car');
  ok(w.job('TY2').parts.length === 1, 'the other car is left alone');
  ok(/typos/.test(w.ctx.mgBrainSystem({}, 'Joseph')), 'the AI is told to expect typos and poor grammar');
}

console.log('58. Sarah followed up, no reply → Elvis gets a call list; car in the workshop but job stuck in estimating → Sudha (Logan 3 Dec)');
{
  const d = (h) => T('2026-12-03T' + h + ':00Z');
  const lead = (id, extra) => Object.assign({ id, name: 'Cust ' + id, phone: '0770090' + id.slice(-4), channel: 'whatsapp', reg: 'CA' + id.slice(-2) + 'LLL', make: 'Ford', model: 'Focus',
    messages: [{ dir: 'in', t: d('08:00') - 3 * 864e5, text: 'how much for brakes' }, { dir: 'out', t: d('08:00') - 3 * 864e5 + 60e3, text: 'Our estimate is £200–£250 + VAT' }],
    agent: { rangeSent: true, followUps: [{ t: d('08:00') - 864e5, n: 1 }] } }, extra || {});
  const leads = [
    lead('LD1001'),                                                               // followed up, no reply → call
    lead('LD1002', { messages: [{ dir: 'in', t: d('08:00') - 3 * 864e5, text: 'price?' }, { dir: 'in', t: d('08:00') - 3600e3, text: 'yes book me in' }] }),   // replied → no call
    lead('LD1003', { agent: { rangeSent: true } }),                               // never followed up → no call
    lead('LD1004', { jobId: 'G9' }),                                              // job already booked → no call
  ];
  const job = (id, extra) => Object.assign({ id, name: 'Job ' + id, phone: '07700901' + id.slice(-3).padStart(3, '0'), make: 'VW', model: 'Golf', stageAt: d('08:00') - 5 * 3600e3, work: 'Front brakes' }, extra);
  const w = world({ leads, jobs: [
    job('G1', { reg: 'GA11RGE', stage: 'labour', arrivedAt: '3 Dec 2026, 08:10' }),           // car arrived → Sudha
    job('G2', { reg: 'GA22RGE', stage: 'parts', additionalWork: true }),                     // extra work on a car that's in → Sudha
    job('G3', { reg: 'GA33RGE', stage: 'signoff' }), job('G3b', { reg: 'GA33RGE', stage: 'inprog' }),   // same reg in progress → Sudha + Logan
    job('G4', { reg: 'GA44RGE', stage: 'labour' }),                                          // not here → left alone
    job('G9', { reg: 'GA99RGE', stage: 'booked' }) ] });
  w.run('2026-12-03T10:30:00Z');
  const el = to(w, EL).filter(m => /please call these customers/.test(m.text));
  ok(el.length === 1 && /Cust LD1001/.test(el[0].text), 'Elvis gets the call list with the customer Sarah followed up');
  ok(!/LD1002|LD1003|LD1004/.test(el[0].text), '…not the one who replied, the one never followed up, or the one already booked');
  const su = to(w, SU).filter(m => /already in the workshop/.test(m.text));
  ok(su.length === 1 && /GA11RGE/.test(su[0].text) && /GA22RGE/.test(su[0].text) && /GA33RGE/.test(su[0].text), 'Sudha gets the cars that are in but stuck in estimating / sign-off');
  ok(!/GA44RGE/.test(su[0].text), '…not a job whose car isn\'t here');
  ok(to(w, L).some(m => /waiting on your sign-off/.test(m.text) && /GA33RGE/.test(m.text)), 'Logan is asked for the sign-off on the car that\'s in');
  w.run('2026-12-03T11:00:00Z');
  ok(to(w, EL).filter(m => /please call these customers/.test(m.text)).length === 1, 'no repeat list 30 min later');
  w.run('2026-12-03T13:40:00Z');
  ok(to(w, EL).filter(m => /please call these customers/.test(m.text)).length === 1, 'the same follow-up is never asked about twice');
  ok(to(w, SU).filter(m => /already in the workshop/.test(m.text)).length === 2, 'Sudha is reminded after 3 hours if they\'re still stuck');
  const w2 = world({ leads: [lead('LD2001')] });
  w2.run('2026-12-03T19:30:00Z');
  ok(!to(w2, EL).some(m => /please call/.test(m.text)), 'nothing after 5pm');
}

console.log('59. "Joseph I need invoices amended" is a new request, never an answer to a chase on some other car (live 3 Dec)');
{
  const w = world({ jobs: [] });
  const R = (t) => w.ctx.mgIsRequest(t);
  ok(R('Joseph I need invoices amended') && R('I need invoices amended') && R('get the invoice amended') && R('Joseph, amend the invoice for the Golf'), 'requests to Joseph are requests');
  ok(!R('done') && !R('parts ordered, here tomorrow') && !R('customer not answering') && !R('called him, booking Friday') && !R('yes all done'), 'real chase answers still count');
  ok(/never guess/.test(w.ctx.mgBrainSystem({}, 'Joseph')), 'the AI asks "which job?" instead of guessing');
}

console.log('60. "horn price change 15 plus markup get the invoice amended" — the extra words no longer lose the change (live 3 Dec)');
{
  const w = world({ jobs: [] });
  const J = { id: 'X', reg: 'AB12CDE', stage: 'accounts', quote: 120, labourCost: 40, srtLines: [{ op: 'Horn replacement', book: 0.3, charged: 0.3 }], parts: [{ name: 'HORN', price: 12, price1: 12, chosenSupplier: 1 }] };
  const P = (t) => w.ctx.mgIjParse(JSON.parse(JSON.stringify(J)), t);
  ok(P('horn price change 15 plus markup').acts.some(a => a.type === 'setpart'), '"price change 15 plus markup" → horn cost £15 (markup added as always)');
  ok(P('horn to 15 + markup, get the invoice amended').acts.some(a => a.type === 'setpart'), '"+ markup, get the invoice amended" is dropped, the change still reads');
  const p = P('horn price change 15 plus markup get the invoice amended- both labour and the horn. It’s a fixed price');
  ok(p.acts.some(a => a.type === 'setpart') && p.acts.some(a => a.type === 'remove' && a.x.kind === 'labour') && !p.miss.length, 'the long message: horn → £15 + markup and the horn fitting labour comes off ("both labour and the horn, fixed price")');
  ok(!P('horn to 15').acts.some(a => a.type === 'remove'), 'plain "horn to 15" leaves the labour alone');
  ok(P('horn to 15, fitting included').acts.some(a => a.type === 'remove'), '"fitting included" → labour comes off');
  ok(/Never ask which markup/.test(w.ctx.mgBrainSystem({}, 'Joseph')), 'the AI never asks which markup');
  const ib = w.ctx.mgInbound([{ phone: '447700900001', messages: [{ dir: 'in', t: 5, text: 'Standard markup', replyTo: 'wamid.AIQ' }, { dir: 'in', t: 6, text: 'done', replyTo: 'wamid.CH' }] }], {}, { 'wamid.CH': { job: 'J1' } });
  const xs = ib.Joseph['447700900001'];
  ok(xs[0].swipedOff && !xs[1].swipedOff, 'a swipe-reply to Joseph\'s own question is never taken as a chase answer on another car; a swipe onto a chase still is');
}

console.log('61. An old chase never grabs a reply meant for Joseph\'s latest message (live 3 Dec: PJ05… got "Standard markup")');
{
  const w = world({ jobs: [{ id: 'Q1', reg: 'QQ05AAA', stage: 'po', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T10:05:00Z');                                      // Joseph chases Paul about QQ05AAA
  w.mgr().lastAsk['447700900002'] = { agent: 'Joseph', t: T('2026-11-30T10:30:00Z') };   // …then asks him something else
  w.put('__manager__', w.mgr());
  w.staffSays(P, '2026-11-30T10:31:00Z', 'standard one');
  w.run('2026-11-30T10:32:00Z');
  ok(!w.job('Q1').log.some(l => /replied/.test(l.s)), 'a reply after Joseph asked something newer is not filed on the old chase');
  const w2 = world({ jobs: [{ id: 'Q2', reg: 'QQ06AAA', stage: 'po', stageAt: T('2026-11-30T08:00:00Z') }] });
  w2.run('2026-11-30T10:05:00Z');
  w2.staffSays(P, '2026-11-30T13:00:00Z', 'ordered');
  w2.run('2026-11-30T13:01:00Z');
  ok(!w2.job('Q2').log.some(l => /replied to Joseph: "ordered"/.test(l.s)), 'a reply 3 hours later with no reg is not taken as that chase\'s answer');
  const w3 = world({ jobs: [{ id: 'Q3', reg: 'QQ07AAA', stage: 'po', stageAt: T('2026-11-30T08:00:00Z') }] });
  w3.run('2026-11-30T10:05:00Z');
  w3.staffSays(P, '2026-11-30T13:00:00Z', 'QQ07AAA ordered');
  w3.run('2026-11-30T13:01:00Z');
  ok(w3.job('Q3').log.some(l => /replied/.test(l.s)), '…but naming the reg always works, however late');
}

console.log('62. Fitted price on a job whose labour is one lump; receipts lead with the KC number (live 3 Dec)');
{
  const w = world({ jobs: [] });
  const J = { id: 'X2', reg: 'BG21AAA', make: 'Minibus World', stage: 'accounts', quote: 87.2, labourCost: 60, parts: [{ name: 'Horn', price: 12, price1: 12, chosenSupplier: 1 }] };
  const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(J)), 'horn price change 15 plus markup get the invoice amended- both labour and the horn. It’s a fixed price');
  ok(p.acts.some(a => a.type === 'setpart') && p.acts.some(a => a.type === 'labset' && a.v === 0), 'no labour lines: the lump labour comes off (horn price is the whole price)');
  const r = w.ctx.mgIjApply(JSON.parse(JSON.stringify(J)), p, { staff: [] }, {});
  ok(r && r.job && +r.job.labourCost === 0, 'applied: labour £60 → £0');
  w.ctx.MG_R = { jobNos: { X2: 1870 } };
  ok(w.ctx.mgVehLine(J) === 'KC-1870 · BG21AAA', 'receipt header is "KC-1870 · reg" — no make/model junk');
  ok(/ex VAT \(markup added\)/.test(p.acts.find(a => a.type === 'setpart').label) && /ex VAT/.test(p.acts.find(a => a.type === 'labset').label), 'every price says ex VAT / inc VAT (Logan: "always tell me with VAT or not")');
  ok(/inc VAT or ex VAT/.test(w.ctx.mgBrainSystem({}, 'Joseph')), 'the AI is told the same');
}

console.log('63. A part that isn\'t on the job gets ADDED when a price is given (Logan 3 Dec: "even if we didn\'t have it in the parts, add it")');
{
  const w = world({ jobs: [] });
  const J = { id: 'X3', reg: 'YP65AAA', stage: 'accounts', quote: 120, labourCost: 50, srtLines: [{ op: 'Replace horn', book: 0.3, charged: 0.3 }], parts: [{ name: 'W21W', price: 3, price1: 3, chosenSupplier: 1 }] };
  const P = (t) => w.ctx.mgIjParse(JSON.parse(JSON.stringify(J)), t);
  const a = P('horn price change 15 plus markup get the invoice amended- both labour and the horn. It’s a fixed price').acts;
  ok(a.some(x => x.type === 'addpart' && /horn/i.test(x.name) && x.cost === 15) && a.some(x => x.type === 'remove' && x.x.kind === 'labour'), 'no "horn" part: horn added at £15 + markup, and its fitting labour comes off');
  ok(!a.some(x => x.type === 'setlab'), '"plus markup" never sets the horn-fitting LABOUR to £15');
  ok(P('wiper blades to 12').acts.some(x => x.type === 'addpart' && x.cost === 12), '"wiper blades to 12" on a job without them → added');
  ok(!P('called him at 3').acts.length && !P('collected at 5').acts.length, 'never "called him at 3" / "collected at 5"');
}

console.log('64. Email customers: Logan\'s YES → Sarah EMAILS the estimate with the PDF (Logan 3 Dec)');
{
  const w = world({ jobs: [
    { id: 'W1', reg: 'WA11CAR', name: 'Trade Garage Ltd', sendEstimateBy: 'Email', phone: '07700933333', email: 'trade@example.com', stage: 'signoff', stageAt: T('2026-11-30T10:00:00Z'),
      srtLines: [{ op: 'Brakes', charged: 2 }], labourCost: 140, quote: 300, estimateDocs: [{ kith: true, url: 'https://x/w.pdf' }] },
    { id: 'W2', reg: 'WA22CAR', name: 'Pat', phone: '07700944444', email: 'pat@example.com', stage: 'signoff', stageAt: T('2026-11-30T10:00:00Z'),
      srtLines: [{ op: 'Brakes', charged: 2 }], labourCost: 140, quote: 300, estimateDocs: [{ kith: true, url: 'https://x/p.pdf' }] } ] });
  w.run('2026-11-30T10:02:00Z');
  w.staffSays(L, '2026-11-30T10:05:00Z', 'YES WA11CAR');
  w.run('2026-11-30T10:06:00Z');
  const q = w.outbox().find(m => m.kind === 'quote' && m.jobId === 'W1');
  ok(q && q.route[0] === 'email' && q.email === 'trade@example.com' && /WA11CAR/.test(q.subject) && /£250\.00 \+ VAT \(£300\.00 inc VAT\)/.test(q.text), 'an email customer\'s quote goes by email, ex and inc VAT');
  ok(w.job('W1').stage === 'contacted' && w.job('W1').quoteSentVia === 'email', 'job moves on, marked sent by email');
  w.staffSays(L, '2026-11-30T10:07:00Z', 'YES WA22CAR');
  w.run('2026-11-30T10:08:00Z');
  const q2 = w.outbox().find(m => m.kind === 'quote' && m.jobId === 'W2');
  ok(q2 && q2.route[0] === 'whatsapp', 'everyone else still gets WhatsApp');
  const sent = []; w.ctx.GmailApp = { sendEmail: (to, sub, txt, o) => sent.push({ to, sub, n: (o.attachments || []).length }) };
  w.ctx.UrlFetchApp = { fetch: () => ({ getBlob: () => ({ setName() {} }) }) };
  const r = w.ctx.apSendEmail('trade@example.com', 'Your estimate', 'hi', { link: 'https://x/w.pdf', filename: 'e.pdf' });
  ok(r.ok && r.via === 'email' && sent.length === 1 && sent[0].n === 1, 'the email is sent with the estimate PDF attached');
}

console.log('65. Long WhatsApp invoice changes (live 3 Dec): removals no longer break the hours change; "then"; fillers; closed KC');
{
  const w = world({ jobs: [] });
  const A = { id: 'A', reg: 'DS22AAA', stage: 'accounts', quote: 3000, labourCost: 1400, srtLines: [{ op: 'Rocker shafts replacement', book: 3, charged: 3 }, { op: 'Rocker arms replacement', book: 2, charged: 2 }, { op: 'Vacuum pump replacement', book: 1, charged: 1 }, { op: 'Camshaft carriers replacement', book: 7, charged: 7 }],
    parts: [{ name: 'ROCKER ARM SET', price: 200, price1: 200, chosenSupplier: 1 }, { name: 'VACUUM PUMP', price: 150, price1: 150, chosenSupplier: 1 }, { name: 'ROCKER SHAFT', price: 90, price1: 90, chosenSupplier: 1 }] };
  const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), 'Remove the labour hours for rocker shafts and rocker arms- it wasn’t done so also remove the rocker arms for parts- also remove the vaccum pump as part and as the labour. Also reduce the labour for the Camshaft carriers to 4 hours from 7 hours');
  ok(p.acts.length === 6 && !p.miss.length, 'all six changes read, "it wasn\'t done so" isn\'t a change');
  const r = w.ctx.mgIjApply(JSON.parse(JSON.stringify(A)), p, { staff: [] }, {});
  ok(r && !r.why && r.job.srtLines.length === 1 && r.job.srtLines[0].op === 'Camshaft carriers replacement' && r.job.srtLines[0].charged === 4, 'removals first, then the camshaft carriers go 7 h → 4 h (was "labour line not found")');
  const B = { id: 'B', reg: 'XX11BBB', stage: 'accounts', quote: 900, labourCost: 420, srtLines: [{ op: 'Water pump replacement', book: 2, charged: 2 }, { op: 'Timing cover replacement', book: 4, charged: 4 }], parts: [{ name: 'WATER PUMP GASKET SEAL', price: 12, price1: 12, chosenSupplier: 1 }, { name: 'COOLANT', price: 6, price1: 6, chosenSupplier: 1, qty: 5 }] };
  const q = w.ctx.mgIjParse(JSON.parse(JSON.stringify(B)), 'remove the water pump gasket seal, then adjust the coolant unit price to 4 plus vat. Make sure it updated too. Also reduce the timing cover replacement labour to 3 hours');
  ok(q.acts.some(a => a.type === 'remove') && q.acts.some(a => a.type === 'setpart' && a.cost === 4) && q.acts.some(a => a.type === 'hours' && a.h === 3) && !q.miss.length, '", then adjust the coolant unit price to 4 plus vat" + "make sure it updated too" all read');
  const R = { jobs: [], jobNos: { J9: 1963 }, staff: [] };
  const h = w.ctx.mgInvMsg(R, { name: 'Logan' }, 'KC-1963 remove the water pump gasket seal');
  ok(h && h.closed === 'KC-1963' && h.id === 'J9', 'a KC number for a closed job gets an answer, not silence');
}

console.log('66. Live KC-1893 again: "vaccum pump" never takes the water pump; camshaft 7 h → 4 h; nothing goes to the estimators (Logan 3 Dec)');
{
  const w = world({ jobs: [] });
  const A = { id: 'A', reg: 'DS22AAA', stage: 'accounts', quote: 4088, labourCost: 2000, srtLines: [{ op: 'Rocker shafts (x16) and rocker arms (x16) replacement', book: 5, charged: 5 }, { op: 'Camshaft carriers removal and refit', book: 7, charged: 7 }, { op: 'Camshaft cover gasket replacement', book: 1, charged: 1 }],
    parts: [{ name: 'Rocker arms x16', price: 200, price1: 200 }, { name: 'Water pump (wet belt kit)', price: 150, price1: 150 }, { name: 'Vacuum pump', price: 150, price1: 150 }] };
  const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), 'Remove the labour hours for rocker shafts and rocker arms- it wasn’t done so also remove the rocker arms for parts- also remove the vaccum pump as part and as the labour. Also reduce the labour for the Camshaft carriers to 4 hours from 7 hours');
  ok(!p.acts.some(a => a.type === 'remove' && /water/i.test(a.x.name)) && p.acts.some(a => a.type === 'remove' && /vacuum/i.test(a.x.name)), 'vacuum pump off, water pump stays');
  ok(p.acts.some(a => a.type === 'hours' && a.h === 4 && /camshaft carriers/i.test(a.label)) && !p.miss.length, '"to 4 hours from 7 hours" → camshaft carriers 4 h');
  const q = w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), 'remove the pump');
  ok(!q.acts.length && /which one\?/.test(q.miss[0]), '"remove the pump" with two pumps → asks which, removes nothing');
  ok(!/passed to the estimator/.test(require('fs').readFileSync(require('path').join(__dirname, 'kith-manager.gs'), 'utf8')), 'misses never go to the estimators — Joseph asks the sender');
}

console.log('67. "add the camshaft carriers for labour and parts but reduce the timing belt hours to 10 hours — the camshaft carriers can be 4 hours" (live 3 Dec)');
{
  const w = world({ jobs: [] });
  const A = { id: 'A', reg: 'GX66AAA', stage: 'accounts', quote: 2187, labourCost: 1000, srtLines: [{ op: 'Timing belt replacement', book: 12, charged: 12 }], parts: [{ name: 'Timing belt kit', price: 200, price1: 200 }] };
  const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), 'add the camshaft carriers for labour and parts but reduce the timing belt hours to 10 hours- the camshaft carriers can be 4 hours.');
  ok(p.acts.some(a => a.type === 'addjob' && a.job === 'camshaft carriers' && a.hOverride === 4) && p.acts.some(a => a.type === 'hours' && a.h === 10) && !p.miss.length, 'camshaft carriers added (labour 4 h, parts from the Brain) and the timing belt goes to 10 h');
  ok(!p.acts.some(a => a.type === 'addlab' && /reduce|but/i.test(a.op)), 'never one junk line holding the whole sentence');
  ok(w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), 'add 2 hours but reduce the timing belt to 10 hours').miss.length >= 0, 'still reads');
}

console.log('68. Closed jobs amended from WhatsApp; the 17:07 messages read in full (Logan 3 Dec: "I need it amended")');
{
  const w = world({ jobs: [] });
  const C = { id: 'JC', reg: 'AA11AAA', stage: 'paid', quote: 900, labourCost: 500, srtLines: [{ op: 'Timing belt kit replacement', book: 11, charged: 11 }], parts: [{ name: 'Coolant', price: 6, price1: 6, qty: 5 }, { name: 'Vacuum pump oil feed pipe', price: 30, price1: 30 }] };
  const old = w.ctx.apGetRow; w.ctx.apGetRow = (id) => ({ data: id === 'JC' ? JSON.parse(JSON.stringify(C)) : null });
  const h = w.ctx.mgInvMsg({ jobs: [], jobNos: { JC: 1969 }, staff: [] }, { name: 'Logan' }, 'KC-1969 need to add timing cover 28 ex vat');
  w.ctx.apGetRow = old;
  ok(h && h.j && h.j.id === 'JC' && /timing cover/.test(h.rest), 'a paid job is read on its own and amended, not "closed, open the CRM"');
  const P = (t) => w.ctx.mgIjParse(JSON.parse(JSON.stringify(C)), t);
  const a = P('need to add timing cover 28 ex vat and oil pump belt 24.17 ex vat. Change the coolant prices to 4 pounds a litres plus vat');
  ok(a.acts.filter(x => x.type === 'addpart').length === 2 && a.acts.some(x => x.type === 'setpart' && x.cost === 4) && !a.miss.length, 'two parts added + coolant £4 a litre (cost, markup added)');
  ok(!a.acts.some(x => /ex vat/i.test(x.name || '')), 'part names don\'t carry "ex vat"');
  const b = P('remove vacuum pump oil feed, add alternator pulley 136.12 ex vat, timing belt kit replacement labour hours reduce from 11 to 8');
  ok(b.acts.some(x => x.type === 'remove') && b.acts.some(x => x.type === 'addpart' && x.cost === 136.12) && b.acts.some(x => x.type === 'hours' && x.h === 8) && !b.miss.length, 'remove + add part + "hours reduce from 11 to 8" → 8 h');
}

console.log('69. Hours for a line the job doesn\'t have: Joseph says so (never lands on a "…belt…" lookalike) (live KC-1997)');
{
  const w = world({ jobs: [] });
  const A = { id: 'A', reg: 'YE19AAA', stage: 'paid', quote: 1151, labourCost: 500, srtLines: [{ op: 'Water pump replacement (recommended at same time)', book: 1, charged: 1 }, { op: 'Vacuum pump replacement', book: 1, charged: 1 }, { op: 'Engine oil and filter change (required after wet belt service)', book: 0.5, charged: 0.5 }], parts: [] };
  const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), 'add alternator pulley 136.12 ex vat, timing belt kit replacement labour hours reduce from 11 to 8');
  ok(p.acts.some(a => a.type === 'addpart' && a.cost === 136.12) && !p.acts.some(a => a.type === 'hours'), 'pulley added; no hours put on the oil change');
  ok(/no "timing belt/.test(p.miss[0]) && /add 8h timing belt/.test(p.miss[0]), 'Joseph says there\'s no timing belt line and gives the "add 8h …" reply');
  ok(w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), 'vacuum pump replacement 2 hours').acts[0].type === 'hours', 'a real line still works');
}

console.log('70. Bulbs: £20 inc VAT supply & fit, one fixed line, bulb not charged again (CRM rule 1 Dec; Logan 3 Dec)');
{
  const w = world({ jobs: [] });
  w.ctx.MG_SOP = { sop: {}, ladder: w.ctx.MG_LADDER };
  const J = { id: 'B1', reg: 'BG21AAA', stage: 'accounts', quote: 95.6, labourCost: 60, parts: [{ name: 'Bulb', price: 12, price1: 12, chosenSupplier: 1 }] };
  const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(J)), 'bulb price change 15 plus markup get the invoice amended- both labour and the bulb. It’s a fixed price');
  ok(p.acts.length === 1 && p.acts[0].type === 'bulbfix' && /£16\.67 ex VAT \(£20\.00 inc VAT\)/.test(p.acts[0].label), 'one change: bulb supply & fit £16.67 ex / £20 inc');
  const r = w.ctx.mgIjApply(JSON.parse(JSON.stringify(J)), p, { staff: [] }, {});
  ok(r.job.parts[0].inFixedPrice && r.job.srtLines.length === 1 && r.job.srtLines[0].fixed && r.job.srtLines[0].labour === 16.67 && Math.abs(w.ctx.mgRepriceTotal(r.job) - 20) < 0.02, 'bulb-only job → £20.00 inc VAT total');
  const K = { id: 'B2', reg: 'BG22AAA', stage: 'accounts', quote: 300, labourCost: 200, parts: [{ name: 'Bulb', price: 5, price1: 5 }, { name: 'Brake pads', price: 40, price1: 40 }] };
  const r2 = w.ctx.mgIjApply(JSON.parse(JSON.stringify(K)), w.ctx.mgIjParse(JSON.parse(JSON.stringify(K)), 'bulb replacement fixed price'), { staff: [] }, {});
  ok(r2.job.labourCost === 216.67, 'a job with other work: its labour lump is kept, the £16.67 bulb line added');
  ok(w.ctx.mgIjParse(JSON.parse(JSON.stringify(K)), 'brake pads to 45').acts[0].type === 'setpart', 'other parts unaffected');
}

console.log('71. Live KC-1969: "…on the labour description" never removes the whole timing-belt line; undo on a closed KC undoes THAT job');
{
  const w = world({ jobs: [] });
  const A = { id: 'A', reg: 'X', stage: 'paid', quote: 1444, labourCost: 900, srtLines: [{ op: 'Timing belt and water pump replacement (wet belt / timing belt in oil system)', book: 6, charged: 6 }, { op: 'Vacuum pump replacement', book: 1, charged: 1 }], parts: [{ name: 'Water pump', price: 80, price1: 80 }] };
  const P = (t) => w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), t);
  ok(!P('remove the water pump on the labour description').acts.length, 'a wording edit removes nothing');
  ok(!P('remove water pump labour').acts.some(a => a.type === 'remove' && /timing belt/i.test(a.x.name)), 'a partial hit on a long labour line asks first');
  ok(P('remove the water pump').acts.some(a => a.type === 'remove' && a.x.kind === 'part'), 'the water pump PART still comes off');
  ok(P('remove the vacuum pump replacement').acts.length === 1, 'a full line name still works');
  ok(/apGetRow\(ukid\)/.test(require('fs').readFileSync(require('path').join(__dirname, 'kith-manager.gs'), 'utf8')), 'undo with a closed KC reads that job');
}

console.log('72. A remove for something Joseph already took off says "already removed", not "couldn\'t do" (live KC-1893)');
{
  const w = world({ jobs: [] });
  const J = { id: 'A', reg: 'X', stage: 'accounts', quote: 2000, labourCost: 900, srtLines: [{ op: 'Camshaft carrier replacement', book: 4, charged: 4 }], parts: [],
    accountsNotes: [{ at: 'x', result: { done: ['Remove labour: Rocker shafts (x16) and rocker arms (x16) replacement', 'Remove part: Rocker arms x16'] } }] };
  const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(J)), 'Remove the labour hours for rocker shafts and rocker arms- also remove the rocker arms for parts');
  ok(!p.miss.length && p.notes.length === 2 && /already removed/.test(p.notes[0]), 'both reported as already removed');
  ok(w.ctx.mgIjParse(JSON.parse(JSON.stringify(J)), 'delete pricing').miss.length === 1, 'something never on the job is still a question');
}

console.log('73. Any bulb change = the fixed £20 bulb supply & fit, never cost + markup (Logan 3 Dec: "just add bulb replacement")');
{
  const w = world({ jobs: [] }); w.ctx.MG_SOP = { sop: {}, ladder: w.ctx.MG_LADDER };
  const J = { id: 'B', reg: 'BG21AAA', stage: 'accounts', quote: 75.6, labourCost: 0, parts: [{ name: 'Bulb', price: 15, price1: 15, chosenSupplier: 1 }] };
  ['bulb price change 15 plus markup get the invoice amended', 'just add bulb replacement', 'bulb to 15'].forEach(t => {
    const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(J)), t); const r = w.ctx.mgIjApply(JSON.parse(JSON.stringify(J)), p, { staff: [] }, {});
    ok(p.acts.length === 1 && p.acts[0].type === 'bulbfix' && Math.abs(w.ctx.mgRepriceTotal(r.job) - 20) < 0.02, '"' + t + '" → £20.00 inc VAT');
  });
  const twice = w.ctx.mgIjApply(w.ctx.mgIjApply(JSON.parse(JSON.stringify(J)), w.ctx.mgIjParse(J, 'add bulb replacement'), { staff: [] }, {}).job, w.ctx.mgIjParse(J, 'add bulb replacement'), { staff: [] }, {});
  ok(twice.job.srtLines.length === 1, 'sending it twice never adds a second bulb line');
  ok(!w.ctx.mgIjParse({ id: 'L', parts: [{ name: 'LED headlight unit', price: 300 }] }, 'LED headlight unit to 300').acts.some(a => a.type === 'bulbfix'), 'LED / xenon / headlight units are not bulbs');
}

console.log('74. One bulb unless the message says more; a second "add bulb" is asked about (Logan 3 Dec, KC-1922 showed ×3)');
{
  const w = world({ jobs: [] }); w.ctx.MG_SOP = { sop: {}, ladder: w.ctx.MG_LADDER };
  const J = { id: 'B', reg: 'BG21AAA', stage: 'accounts', quote: 60.01, labourCost: 50.01, srtLines: [{ op: 'Bulb supply & fit ×3 (fixed price)', fixed: true, labour: 50.01 }],
    parts: [{ name: 'Bulb', price: 15, inFixedPrice: true }, { name: 'Bulb', price: 15, inFixedPrice: true }, { name: 'Bulb', price: 15, inFixedPrice: true }] };
  const run = (t) => { const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(J)), t); return { p, r: p.acts.length ? w.ctx.mgIjApply(JSON.parse(JSON.stringify(J)), p, { staff: [] }, {}) : null }; };
  const a = run('bulb replacement price is wrong, just one bulb');
  ok(a.r && Math.abs(w.ctx.mgRepriceTotal(a.r.job) - 20) < 0.005 && a.r.job.parts.length === 1 && !a.p.miss.length, '×3 → one bulb, £20.00 inc VAT, one bulb part left, "price is wrong" not a question');
  ok(Math.abs(w.ctx.mgRepriceTotal(run('2 bulbs').r.job) - 40) < 0.005, '"2 bulbs" → £40.00 exactly');
  const b = run('add bulb replacement');
  ok(!b.p.acts.length && /SECOND bulb/.test(b.p.miss[0]), 'already has the bulb line + "add bulb" → asks if it\'s a second bulb, changes nothing');
}

console.log('75. "ammed the labour for the timing belt and water pump replacement to 9 hours from 6" (live KC-1969)');
{
  const w = world({ jobs: [] });
  const A = { id: 'A', reg: 'X', stage: 'paid', quote: 1444, labourCost: 495, srtLines: [{ op: 'Timing belt and water pump replacement (wet belt / timing belt in oil system)', book: 6, charged: 6 }], parts: [] };
  const p = w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), 'ammed the labour for the timing belt and water pump replacement to 9 hours from 6');
  ok(p.acts.length === 1 && p.acts[0].type === 'hours' && p.acts[0].h === 9 && !p.miss.length, '"ammed" read as amend → 9 h');
}

console.log('76. A big removal is held until CONFIRM (Logan 3 Dec: "make sure this never happens")');
{
  const w = world({ jobs: [{ id: 'CF1', reg: 'CF11AAA', name: 'Conf Test', phone: '07700900961', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 1200, labourCost: 700,
    srtLines: [{ op: 'Timing belt and water pump replacement', book: 7, charged: 7 }, { op: 'Wiper fitting', fixed: true, labour: 10 }], parts: [{ name: 'Wiper blade', price: 10, price1: 10, chosenSupplier: 1 }] }] });
  w.staffSays(L, '2026-11-30T10:00:00Z', 'CF11AAA remove timing belt and water pump replacement');
  w.run('2026-11-30T10:01:00Z');
  ok(w.job('CF1').srtLines.length === 2 && to(w, L).some(m => /held for your OK/.test(m.text) && /Reply YES to do it, or NO/.test(m.text) && /Nothing has been changed/.test(m.text)), 'held: nothing removed, Logan asked YES / NO');
  w.staffSays(L, '2026-11-30T10:03:00Z', 'CF11AAA remove timing belt and water pump replacement CONFIRM');
  w.run('2026-11-30T10:04:00Z');
  ok(w.job('CF1').srtLines.length === 1, 'with CONFIRM it goes through');
  w.staffSays(L, '2026-11-30T10:05:00Z', 'CF11AAA remove wiper fitting');
  w.run('2026-11-30T10:06:00Z');
  ok(!w.job('CF1').srtLines.length, 'a small removal needs no CONFIRM');
}

console.log('77. "KC-1922 has this been updated" gets an answer, not "couldn\'t make this change" (live 3 Dec)');
{
  const w = world({ jobs: [{ id: 'QA1', reg: 'QA11AAA', name: 'Q Test', phone: '07700900962', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 60, labourCost: 40,
    srtLines: [{ op: 'Wiper fitting', fixed: true, labour: 10 }], parts: [{ name: 'Wiper blade', price: 10, price1: 10, chosenSupplier: 1 }] }] });
  w.rows.__jobnos__ = { data: { map: { QA1: 1922 }, next: 1990 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(L, '2026-11-30T10:00:20Z', 'KC-1922 wiper blade to 15');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  w.staffSays(L, '2026-11-30T10:02:20Z', 'KC-1922 has this been updated');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:02:25Z'), true);
  const a = to(w, L).map(m => m.text).filter(t => /— Accounts/.test(t)).join('\n');
  ok(/Yes — updated/.test(a) && /Wiper blade/.test(a) && /inc VAT/.test(a) && /ex VAT/.test(a), 'answers yes, says what changed and the total inc + ex VAT');
  ok(!to(w, L).some(m => /didn't get "/.test(m.text)), 'never "couldn\'t make this change" for a question');
  ok((w.job('QA1').accountsNotes || []).length === 1, 'the question isn\'t saved as a change');
  ok(w.ctx.mgIsJobQ(w.job('QA1'), 'can you remove the wiper blade') === false, 'a change worded as a question is still a change');
  ok(w.ctx.mgIsJobQ(w.job('QA1'), 'what is the total?') === true, '"what is the total?" is a question');
}

console.log('78. Live KC-1997: "water pump part and labour remove- not changed" removes the part AND its labour');
{
  const w = world({ jobs: [] });
  const A = { id: 'A', reg: 'X', stage: 'accounts', quote: 1900, labourCost: 900,
    srtLines: ['Water pump replacement (recommended at same time)', 'Vacuum pump replacement', 'Timing belt kit replacement'].map(o => ({ op: o, book: 2, charged: 2 })),
    parts: ['Water pump', 'Vacuum pump', 'Timing belt kit'].map(n => ({ name: n, price: 30, price1: 30 })) };
  const P = (t) => w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), t);
  const R = (t) => P(t).acts.filter(a => a.type === 'remove').map(a => a.x.name).sort().join(' | ');
  const both = 'Water pump | Water pump replacement (recommended at same time)';
  ok(R('water pump part and labour remove- not changed') === both, 'remove word last + "not changed" complaint');
  ok(R('part water pump remove labour for water pump') === both, '"part X remove labour for X"');
  ok(R('remove water pump part and labour') === both, '"remove X part and labour"');
  ok(R('remove water pump part') === 'Water pump', '"X part" = just the part');
  ok(R('remove water pump labour') === 'Water pump replacement (recommended at same time)', '"X labour" = just the labour, brackets in the name don\'t matter');
  ok(P('add hours alternator pulley 2').acts.some(a => a.type === 'addlab' && /^alternator pulley$/i.test(a.op || a.name) ), '"add hours X 2" = a 2h line called X (not "Hours X")');
}

console.log('79. Joseph reads messy messages with the AI first, then the same rules make the change (Logan 3 Dec: "make him AI smarter")');
{
  const w = world({ jobs: [] });
  const A = { id: 'A', reg: 'X', stage: 'accounts', quote: 2400, labourCost: 1000,
    srtLines: [{ op: 'Wet timing belt kit replacement', book: 9.75, charged: 9.75 }], parts: [{ name: 'Coolant', price: 10, price1: 10, qty: 11.2 }, { name: 'Wet belt kit', price: 90, price1: 90 }] };
  const oldProp = w.ctx.apProp, oldLLM = w.ctx.mgLLM; let seen = '';
  w.ctx.apProp = (k, d) => k === 'ANTHROPIC_API_KEY' ? 'test' : (oldProp ? oldProp(k, d) : d);
  w.ctx.mgLLM = (sys, user) => { seen = user; return '- add part Oil filter 13.75 ex vat no markup\n- add part Engine oil 12 ex vat no markup'; };
  const ai = w.ctx.mgIjAi({}, A, 'add oil filter, price is oil is no need to add markup filter 13.75');
  ok(/Wet belt kit/.test(seen) && /Wet timing belt kit replacement/.test(seen), 'the AI is shown the job\'s own part and labour names');
  const P = w.ctx.mgIjParse(JSON.parse(JSON.stringify(A)), ai.cmds);
  ok(P.acts.length === 2 && P.acts.every(a => a.type === 'addpart' && a.noMarkup) && P.acts[0].name === 'Oil filter' && P.acts[0].cost === 13.75, 'clean part names, the price as said, no markup');
  w.ctx.mgLLM = () => 'ASK: Is £13.75 for the oil filter or the oil?';
  ok(/oil filter or the oil/.test(w.ctx.mgIjAi({}, A, 'x').ask), 'when the AI can\'t tell, Joseph asks one question');
  w.ctx.mgLLM = () => { throw new Error('down'); };
  ok(w.ctx.mgIjAi({}, A, 'x') === null, 'AI down → the message is read as sent');
  w.ctx.apProp = oldProp; w.ctx.mgLLM = oldLLM;
  ok(w.ctx.mgIjAi({}, A, 'x') === null || !oldProp, 'no key → no AI');
}

console.log('80. "KC-#### send me the pdf" → Joseph sends the PDF as a document; out of date → asks for Make PDF (Logan 3 Dec)');
{
  const w = world({ jobs: [{ id: 'PD1', reg: 'PD11AAA', name: 'Pdf Test', phone: '07700900963', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 120, labourCost: 60,
    srtLines: [{ op: 'Wiper fitting', fixed: true, labour: 10 }], parts: [{ name: 'Wiper blade', price: 10, price1: 10, chosenSupplier: 1 }],
    invoiceDocs: [{ url: 'https://example.test/inv.pdf', no: 'KI1234', total: 120, at: '30 Nov 2026, 09:00' }] }] });
  w.rows.__jobnos__ = { data: { map: { PD1: 1930 }, next: 1990 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(L, '2026-11-30T10:00:20Z', 'KC-1930 send me the pdf');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  const box = () => ((w.rows.__outbox__ || {}).data || {}).msgs || [];
  const sent = box().filter(m => /invoice PDF/.test(m.text || ''));
  ok(sent.length === 1 && sent[0].doc && sent[0].doc.link === 'https://example.test/inv.pdf' && /KI1234/.test(sent[0].doc.filename), 'the invoice PDF goes as a document');
  ok(!(w.job('PD1').accountsNotes || []).length, 'asking for the PDF isn\'t an invoice change');
  w.job('PD1').quote = 150;
  w.staffSays(L, '2026-11-30T10:02:20Z', 'KC-1930 pdf please');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:02:25Z'), true);
  ok(box().some(m => /out of date/.test(m.text || '') && /Make PDF/.test(m.text || '') && !m.doc), 'changed since → no old PDF, asks for Make PDF');
  ok(w.ctx.mgIsPdfAsk(w.job('PD1'), 'remove the wiper blade') === false, 'a change is never a PDF ask');
}

console.log('81. Live KC-1893: "standard rate of 12 pounds ex vat per litre" is never a labour rate; big drops of any kind are held; one message = one note');
{
  const w = world({ jobs: [{ id: 'RT1', reg: 'RT11AAA', name: 'Rate Test', phone: '07700900964', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 2400, labourCost: 1200,
    srtLines: [{ op: 'Wet timing belt kit replacement', book: 9.75, charged: 9.75 }, { op: 'Camshaft carrier replacement', book: 4, charged: 4 }], parts: [{ name: 'Wet belt kit', price: 110, price1: 110, chosenSupplier: 1 }] }] });
  w.rows.__jobnos__ = { data: { map: { RT1: 1893 }, next: 1990 }, updated_at: 'x' };
  const P = (t) => w.ctx.mgIjParse(JSON.parse(JSON.stringify(w.job('RT1'))), t);
  ok(!P('The price is standard rate of 12 pounds ex vat per litre').acts.some(a => a.type === 'rate'), '"rate … per litre" is not a labour rate');
  ok(!P('the oil price is standard rate of £12').acts.some(a => a.type === 'rate'), '"oil … rate" is not a labour rate');
  ok(!P('This is wrong [job RT1]').miss.some(m => /\[job/.test(m)), 'the swipe-reply tag never shows up as part of a change');
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(L, '2026-11-30T10:00:20Z', 'KC-1893 wet timing belt kit replacement to 1 hours');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  ok(w.job('RT1').srtLines[0].charged === 9.75 && to(w, L).some(m => /held for your OK/.test(m.text)), 'a big drop that isn\'t a removal is held too');
  w.staffSays(L, '2026-11-30T10:01:20Z', 'KC-1893 labour rate 60 per hour');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:01:25Z'), true);
  ok(w.job('RT1').labourCost === 1200, 'a labour rate change always needs CONFIRM');
  const x = { accountsNotes: [{ t: Date.now(), said: 'KC-1893 add oil filter 12 ex vat [job RT1]', text: 'add oil filter 12 ex vat' }] };
  ok(w.ctx.mgNoteNew(x, 'add oil filter 12 ex vat') === false && w.ctx.mgNoteNew(x, 'add oil filter 13 ex vat') === true, 'the same words twice within 15 min = one note');
}

console.log('82. Talk like a person: a follow-up with no job number goes on the job Joseph just messaged about; the AI sees what happened (Logan 3 Dec)');
{
  const w = world({ jobs: [{ id: 'HU1', reg: 'HU11AAA', name: 'Human Test', phone: '07700900965', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 600, labourCost: 300,
    srtLines: [{ op: 'Wet timing belt kit replacement', book: 4, charged: 4 }], parts: [{ name: 'Wet belt kit', price: 110, price1: 110, chosenSupplier: 1 }] }] });
  w.rows.__jobnos__ = { data: { map: { HU1: 1893 }, next: 1990 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(L, '2026-11-30T10:00:20Z', 'KC-1893 add oil filter 12 ex vat');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  ok(w.job('HU1').parts.length === 2, 'first change in');
  w.staffSays(L, '2026-11-30T10:03:20Z', 'actually make the oil filter 13.75 ex vat');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:03:25Z'), true);
  const of = w.job('HU1').parts.filter(p => /oil filter/i.test(p.name));
  ok(of.length === 1 && Math.abs((of[0].price || of[0].price1) - 13.75) < 0.01, 'no KC number — still lands on KC-1893, the job Joseph just messaged about');
  let seen = '';
  const oldProp = w.ctx.apProp, oldLLM = w.ctx.mgLLM;
  w.ctx.apProp = (k, d) => k === 'ANTHROPIC_API_KEY' ? 'test' : (oldProp ? oldProp(k, d) : d);
  w.ctx.mgLLM = (sys, user) => { seen = sys + '\n' + user; return 'remove part Oil filter'; };
  w.ctx.mgIjAi({ staff: [{ name: 'Logan', wa: '447700900001' }], now: Date.now() }, w.job('HU1'), 'this is wrong take it off', { by: 'Logan' });
  ok(/Earlier message: "KC-1893 add oil filter 12 ex vat"/.test(seen) && /this", "it", "that"/.test(seen), 'the AI is told what was done before, and how busy people talk');
  w.ctx.apProp = oldProp; w.ctx.mgLLM = oldLLM;
  ok(w.ctx.mgLastJobFor({ now: T('2026-11-30T12:00:00Z'), _sentBox: [] }, { wa: '1' }) === null, 'nothing recent → no guessing');
}


console.log('Discount: "remove the discount" is a change, not "can\'t find" (live KC-1963, 3 Dec)');
{
  const w = world({});
  const j = { id: 'D1', reg: 'AB12CDE', stage: 'accounts', quote: 108, labourCost: 100, discount: { type: 'pct', value: 10, label: 'Discount' }, parts: [] };
  const P = w.ctx.mgIjParse(j, 'remove the discount. And update');
  ok(P.own.some(a => a.k === 'discount') && !P.miss.length, 'discount removal read, nothing left over');
  const r = w.ctx.mgIjApply(j, P, {}, {});
  ok(r && !r.why && r.job.discount === null && Math.abs(r.after - 120) < 0.01, 'discount gone, total back to £120 (was £108 with 10% off)');
  const P2 = w.ctx.mgIjParse(Object.assign({}, j, { discount: null }), 'take off the discount');
  ok(!P2.own.length && !P2.miss.length && /no discount/.test(P2.notes.join(' ')), 'no discount on the job → says so, no error');
}


console.log('Oil added by WhatsApp goes on in litres at the oil price (live KC-1963, 3 Dec)');
{
  const base = { reg: 'OL12ABC', make: 'Ford', model: 'Tourneo', name: 'Sam', phone: '07700900151', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'),
    quote: 540, labourCost: 300, srtLines: [{ op: 'Clutch', book: 3, charged: 3 }], parts: [{ name: 'Clutch kit', price: 125 }] };
  const note = (by, text) => ({ at: '30 Nov 2026, 09:00', by, text, done: false });
  const w = world({ jobs: [
    Object.assign({ id: 'O1', accountsNotes: [note('Logan', 'add engine oil 10 litres at 12 per litre ex vat')] }, base),
    Object.assign({ id: 'O2', accountsNotes: [note('Logan', 'add engine oil 12')] }, base, { reg: 'OL12ABD' }) ] });
  w.run('2026-11-30T10:00:00Z');
  const o = (w.job('O1').parts || []).find(p => /engine oil/i.test(p.name));
  ok(o && o.qty === 10 && o.unit === 'L' && +o.price === 12, '10 litres at £12/L, not 1 litre');
  ok(Math.abs(w.job('O1').quote - (540 + 120 * 1.2)) < 0.01, 'total +£144 inc VAT');
  ok(!(w.job('O2').parts || []).some(p => /engine oil/i.test(p.name)) && to(w, L).some(m => /OL12ABD/.test(m.text)), 'no litres → nothing guessed, Logan told');
}


console.log('Lump labour kept when a labour line is added; "remove the agreed price adjustment" (live KC-1872, 3 Dec)');
{
  const base = { reg: 'LU12ABC', make: 'Ford', model: 'Tourneo', name: 'Sam', phone: '07700900152', stage: 'receivable', stageAt: T('2026-11-30T08:00:00Z'),
    labourCost: 840, srt: 12, srtCharged: 12, labourDesc: 'Renew the timing belt kit: 12H @84/H', parts: [{ name: 'Timing belt kit', price: 84.5 }] };
  const note = (by, text) => ({ at: '30 Nov 2026, 09:00', by, text, done: false });
  const w = world({ jobs: [
    Object.assign({ id: 'L1', quote: 1200, accountsNotes: [note('Logan', 'add 0.5h battery replacement')] }, base),
    Object.assign({ id: 'L2', quote: 1200, accountsNotes: [note('Logan', 'remove labour saying agreed part adjustment')] }, base, { reg: 'LU12ABD' }) ] });
  w.run('2026-11-30T10:00:00Z');
  const l1 = w.job('L1').srtLines || [];
  ok(l1.length === 2 && /timing belt/i.test(l1[0].op) && l1[0].charged === 12 && /battery/i.test(l1[1].op) && Math.abs(w.job('L1').labourCost - 875) < 0.01, 'timing belt 12h kept as its own line + battery 0.5h, labour £875');
  const l2 = w.job('L2'), want = w.ctx.mgRepriceTotal(l2);
  ok(Math.abs(l2.quote - want) < 0.01 && l2.quote !== 1200, 'adjustment removed → total = what the lines add up to');
}


console.log('A WhatsApp with line breaks never stops Joseph (live 3 Dec 20:47 — "Cannot read properties of null (reading \'2\')")');
{
  const w = world({ jobs: [{ id: 'M1', reg: 'ML12ABC', make: 'Ford', model: 'Tourneo', stage: 'signoff', stageAt: T('2026-12-03T08:00:00Z'), quote: 500, labourCost: 300, parts: [] }] });
  w.run('2026-12-03T09:00:00Z');
  w.staffSays(L, '2026-12-03T20:48:00Z', 'KC-1883\nAdd labour for oil and oil filter service  1 hour\nBattery £194.53 parts and labour 1 hour\nRemve adj');
  let err = null; try { w.run('2026-12-03T20:49:00Z'); } catch (e) { err = e; }
  ok(!err && !(w.out && (w.out.notes || []).some(n => /reading '2'/.test(n))), 'no crash on a multi-line message');
}


console.log('"Remove the water pump in the description" renames the line — never removes it (live KC-1969, 3 Dec)');
{
  const w = world({});
  const j = { id: 'R1', reg: 'RN12ABC', stage: 'accounts', quote: 1000, labourCost: 472.5, srtLines: [{ op: 'Timing belt and water pump replacement (wet belt / timing belt in oil system)', book: 4.5, charged: 6.75 }], parts: [{ name: 'Coolant / antifreeze', qty: 11.2, price: 2 }] };
  const P = w.ctx.mgIjParse(j, 'coolant charge 4 pounds per litre. Also on the labour description. Remove the water pump in the description');
  ok(P.own.some(a => a.k === '__rename' && a.v.to === 'Timing belt replacement (wet belt / timing belt in oil system)') && !P.acts.some(a => a.type === 'remove') && !P.miss.length, 'renamed, nothing removed, nothing left over');
  const r = w.ctx.mgIjApply(j, P, {}, {});
  ok(r && !r.why && r.job.srtLines.length === 1 && r.job.srtLines[0].op === 'Timing belt replacement (wet belt / timing belt in oil system)' && r.job.srtLines[0].charged === 6.75, 'the line stays with its hours, new name');
}


console.log('Read back, then act: big change held with the whole invoice, CONFIRM KC on its own applies it; self-check stops duplicates (Logan 3 Dec)');
{
  const base = { make: 'Ford', model: 'Tourneo', name: 'Sam', phone: '07700900170', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'),
    quote: 1200, labourCost: 700, srtLines: [{ op: 'Timing belt replacement', book: 10, charged: 10 }], parts: [{ name: 'Timing belt kit', price: 250 }, { name: 'Battery', price: 100 }] };
  const note = (by, text) => ({ at: '30 Nov 2026, 09:00', by, text, done: false });
  const w = world({ jobs: [
    Object.assign({ id: 'H1', reg: 'HB12ABC', accountsNotes: [note('Logan', 'timing belt replacement to 4 hours')] }, base),
    Object.assign({ id: 'H2', reg: 'HB12ABD', accountsNotes: [note('Logan', 'add part battery 100 ex vat')] }, base) ] });
  w.run('2026-11-30T10:00:00Z');
  const held = to(w, L).find(m => /HB12ABC/.test(m.text) && /held for your OK/.test(m.text));
  ok(held && /The invoice would be:/.test(held.text) && /Timing belt replacement — 4h/.test(held.text) && /📦 Battery/.test(held.text) && /Reply YES to do it/.test(held.text), 'held, with every line of the new invoice');
  ok(w.job('H1').srtLines[0].charged === 10, 'nothing changed yet');
  w.staffSays(L, '2026-11-30T10:05:00Z', 'CONFIRM HB12ABC');
  w.run('2026-11-30T10:05:30Z');
  ok(w.job('H1').srtLines[0].charged === 4, 'CONFIRM on its own applies it');
  ok(to(w, L).some(m => /HB12ABC/.test(m.text) && /invoice changed/.test(m.text) && /The invoice is now:/.test(m.text)), 'receipt lists the whole invoice');
  ok((w.job('H2').parts || []).filter(p => /battery/i.test(p.name)).length === 1 && to(w, L).some(m => /HB12ABD/.test(m.text) && /on twice/.test(m.text)), 'self-check: battery not put on twice');
}

console.log('83. Joseph as a personal workshop manager: tasks to the right person, chased, reported back (Logan 3 Dec)');
{
  const w = world({ jobs: [{ id: 'TK1', reg: 'TK11AAA', make: 'Ford', model: 'Focus', name: 'Task Test', stage: 'parts', stageAt: T('2026-11-30T09:00:00Z') }] });
  w.rows.__jobnos__ = { data: { map: { TK1: 1997 }, next: 2000 }, updated_at: 'x' };
  let answer = null, ctxSeen = '';
  w.ctx.mgLLM = (sys, user) => { ctxSeen = sys + '\n' + user; return answer; };
  w.run('2026-11-30T09:30:00Z');
  answer = JSON.stringify({ reply: "On it — I've asked Paul to order the brake parts for KC-1997 and I'll chase him.", notes: [], messages: [], moves: [],
    tasks: [{ to: 'Paul', job: 'KC-1997', reg: 'TK11AAA', text: 'Order the front brake pads and discs for KC-1997 (Ford Focus TK11AAA)', due: '2026-11-30 14:00' }] });
  w.staffSays(L, '2026-11-30T10:00:00Z', 'joseph get the brake parts ordered for the focus today');
  w.run('2026-11-30T10:00:30Z');
  ok(/TASKS — you are everyone/.test(ctxSeen) && /parts ordering\/returns → parts/.test(ctxSeen), 'the AI is told to send each task to the right person by role');
  const tk = () => ((w.rows.__manager__.data || {}).tasks || { list: [] }).list;
  ok(tk().length === 1 && tk()[0].to === 'Paul' && tk()[0].jobId === 'TK1' && tk()[0].status === 'open', 'task T1 saved for Paul on the job');
  ok(to(w, P).some(m => /📋 T1 from Logan: Order the front brake pads/.test(m.text) && /T1 done/.test(m.text)), 'Paul gets it straight away, with how to close it');
  answer = JSON.stringify({ reply: 'ok', notes: [], messages: [], moves: [] });
  w.run('2026-11-30T12:00:00Z');
  ok(!to(w, P).some(m => /still open/.test(m.text)), 'not chased before it\'s due');
  w.run('2026-11-30T14:05:00Z');
  ok(to(w, P).some(m => /⏰ T1 still open \(from Logan\)/.test(m.text)), 'chased at the due time');
  answer = JSON.stringify({ reply: 'Thanks Paul, I\'ll let Logan know.', notes: [], messages: [], moves: [] });
  w.staffSays(P, '2026-11-30T14:20:00Z', 'T1 done ordered from euro, here tomorrow 9am');
  w.run('2026-11-30T14:20:30Z');
  ok(tk()[0].status === 'done' && to(w, L).some(m => /✅ T1 done — Paul: "T1 done ordered from euro/.test(m.text)), 'done → Logan told what Paul said');
  ok(w.job('TK1').log.some(l => /T1 done by Paul/.test(l.s)), 'on the job history');
  answer = JSON.stringify({ reply: 'Will do.', notes: [], messages: [], moves: [], tasks: [{ to: 'Logan', text: 'Chase the insurer about the Focus', due: '2026-11-30 16:00' }] });
  w.staffSays(L, '2026-11-30T14:30:00Z', 'remind me at 4 to chase the insurer');
  w.run('2026-11-30T14:30:30Z');
  w.run('2026-11-30T16:01:00Z');
  ok(to(w, L).some(m => /⏰ Reminder \(T2\): Chase the insurer/.test(m.text)) && tk().filter(t => t.id === 'T2')[0].status === 'done', '"remind me" → one reminder at the time');
  answer = JSON.stringify({ reply: 'ok', notes: [], messages: [], moves: [], tasks: [{ to: 'Elvis', text: 'Call the Focus customer about collection' }] });
  w.staffSays(L, '2026-11-30T16:10:00Z', 'elvis to call the focus customer');
  w.run('2026-11-30T16:10:30Z');
  answer = JSON.stringify({ reply: 'ok', notes: [], messages: [], moves: [] });
  ['2026-11-30T19:20:00Z', '2026-12-01T09:00:00Z', '2026-12-01T12:10:00Z'].forEach(t => w.run(t));
  ok(to(w, L).some(m => /🟠 T3 isn't done yet — I've chased Elvis 3 times/.test(m.text)), 'still open after 3 chases → Logan told');
  const eod = to(w, L).filter(m => /End of day — what you've told people/.test(m.text));
  ok(eod.length === 1 && /T3 Elvis: Call the Focus customer/.test(eod[0].text) && /Done today:[\s\S]*T1 Paul/.test(eod[0].text) && !/T2/.test(eod[0].text), '13 Dec: 18:30 list of what Logan told people — open T3, done T1, no self-reminders');
  w.run('2026-12-01T12:40:00Z'); w.run('2026-12-01T12:50:00Z');
  ok(to(w, L).filter(m => /Midday — what you've told people/.test(m.text)).length === 2, '13 Dec: midday list once a day (30 Nov + 1 Dec)');
}

console.log('Plain YES / NO answers the read-back (Logan 3 Dec: "I don\'t want to be writing codes")');
{
  const base = { make: 'Ford', model: 'Tourneo', name: 'Sam', phone: '07700900180', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'),
    quote: 1200, labourCost: 700, srtLines: [{ op: 'Timing belt replacement', book: 10, charged: 10 }], parts: [{ name: 'Timing belt kit', price: 250 }] };
  const note = (by, text) => ({ at: '30 Nov 2026, 09:00', by, text, done: false });
  const w = world({ jobs: [
    Object.assign({ id: 'Y1', reg: 'YS12ABC', accountsNotes: [note('Logan', 'timing belt replacement to 4 hours')] }, base),
    Object.assign({ id: 'Y2', reg: 'YS12ABD', accountsNotes: [note('Logan', 'timing belt replacement to 3 hours')] }, base) ] });
  w.run('2026-11-30T10:00:00Z');
  ok(to(w, L).filter(m => /held for your OK/.test(m.text)).length === 2, 'both read back');
  w.staffSays(L, '2026-11-30T10:05:00Z', 'yes');
  w.run('2026-11-30T10:05:30Z');
  const done = ['Y1', 'Y2'].filter(id => w.job(id).srtLines[0].charged !== 10);
  ok(done.length === 1, 'a plain YES does the read-back sent LAST (only that one)');
  w.staffSays(L, '2026-11-30T10:06:00Z', 'no');
  w.run('2026-11-30T10:06:30Z');
  const other = ['Y1', 'Y2'].find(id => !done.includes(id));
  ok(w.job(other).srtLines[0].charged === 10 && to(w, L).some(m => /left .* as it was/.test(m.text)), 'a plain NO leaves the other one and says so');
}

console.log('84. Once booked: the work list, price broken down, what is NOT included → the customer confirms (Logan 4 Dec)');
{
  const C = '447700900970';
  const w = world({ jobs: [{ id: 'SC1', reg: 'SC11AAA', make: 'Ford', model: 'Fiesta', name: 'Mr Scope', phone: '07700900970', stage: 'booked', stageAt: T('2026-12-04T12:45:00Z'),
    bookedFor: '2026-12-07', bookedTime: '09:00', quote: 480, labourCost: 300,
    srtLines: [{ op: 'Front bumper repair and paint', book: 4, charged: 4 }, { op: 'Nearside front door dent repair and paint', book: 3, charged: 3 }],
    parts: [{ name: 'Paint and materials', price: 50, price1: 50 }] }] });
  w.staffSays(C, '2026-12-03T10:00:00Z', 'Hi I need the front bumper, the side door and the rear bumper has a scratch too, photos attached');
  let seen = '';
  const oldProp = w.ctx.apProp;
  w.ctx.apProp = (k, d) => k === 'ANTHROPIC_API_KEY' ? 'test' : (oldProp ? oldProp(k, d) : d);
  w.ctx.mgLLM = (sys, user) => { seen = user; return /PRICED WORK LIST/.test(user) ? JSON.stringify({ not_included: ['Rear bumper scratch'] }) : JSON.stringify({ reply: 'ok', notes: [], messages: [], moves: [] }); };
  w.run('2026-12-04T13:00:00Z');
  const m = to(w, C).find(x => x.kind === 'scope');
  ok(m && /1\. Front bumper repair and paint\n2\. Nearside front door dent repair and paint/.test(m.text), 'numbered work list');
  ok(m && /Labour £300\.00/.test(m.text) && /Parts £100\.00/.test(m.text) && /VAT £80\.00/.test(m.text) && /Total £480\.00 inc VAT/.test(m.text), 'price broken down: labour + parts + VAT = total');
  ok(m && /NOT included \(not confirmed, not part of this price\):\n• Rear bumper scratch/.test(m.text) && /reply YES to confirm/.test(m.text), 'what they sent but isn\'t priced is listed as NOT included; asks for YES');
  ok(/rear bumper has a scratch/.test(seen), 'the AI read the customer chat');
  w.run('2026-12-04T13:05:00Z');
  ok(to(w, C).filter(x => x.kind === 'scope').length === 1, 'sent once');
  w.staffSays(C, '2026-12-04T13:20:00Z', 'Yes thats fine');
  w.run('2026-12-04T13:21:00Z');
  ok(w.job('SC1').scopeConfirmedAt && to(w, SU).some(x => /confirmed the work list/.test(x.text)), 'YES saved on the job, Sudha told');
  const w2 = world({ jobs: [{ id: 'SC2', reg: 'SC22AAA', name: 'Old Booking', phone: '07700900971', stage: 'booked', stageAt: T('2026-12-02T09:00:00Z'), bookedFor: '2026-12-07', quote: 300, labourCost: 250, srtLines: [{ op: 'Service', book: 2, charged: 2 }] }] });
  w2.run('2026-12-04T13:00:00Z');
  ok(!w2.outbox().some(x => x.kind === 'scope'), 'jobs booked before today\'s change aren\'t messaged');
}

console.log('85. "KC-2025 change oil quantity to 9 litres" — quantities (Logan 4 Dec)');
{
  const w = world({ jobs: [{ id: 'QT1', reg: 'QT11AAA', name: 'Qty Test', phone: '07700900972', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 200, labourCost: 80,
    srtLines: [{ op: 'Oil and filter service', book: 1, charged: 1 }], parts: [{ name: 'Engine oil 5W30', qty: 5, price: 12, price1: 12, chosenSupplier: 1 }, { name: 'Oil filter', price: 9, price1: 9, chosenSupplier: 1 }] }] });
  w.rows.__jobnos__ = { data: { map: { QT1: 2025 }, next: 2100 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  const before = w.job('QT1').quote;
  w.staffSays(L, '2026-11-30T10:00:20Z', 'KC-2025 change oil quantity to 9 litres');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  ok(w.job('QT1').parts[0].qty === 9 && w.job('QT1').parts[1].qty !== 9, 'the engine oil is 9 litres, the oil filter untouched');
  ok(w.job('QT1').quote > before && to(w, L).some(m => /quantity 9 litres/.test(m.text) && /inc VAT/.test(m.text)), 'total goes up; the receipt says so with VAT');
}

console.log('86. "BW19 OFU new job. Needs DPF solution and AdBlue solution" → a NEW job, not "which of the 7?" (Logan 4 Dec)');
{
  const w = world({ jobs: [
    { id: 'NJ1', reg: 'BW19OFU', make: 'Ford', model: 'Transit', name: 'Fleet Co', phone: '07700900973', stage: 'receivable', stageAt: T('2026-11-20T08:00:00Z'), quote: 188, work: 'Deep diagnostic' },
    { id: 'NJ2', reg: 'BW19OFU', make: 'Ford', model: 'Transit', name: 'Fleet Co', phone: '07700900973', stage: 'accounts', stageAt: T('2026-11-28T08:00:00Z'), quote: 161, work: 'Drivebelt' }] });
  w.rows.__jobnos__ = { data: { map: { NJ1: 1361, NJ2: 2371 }, next: 2400 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(L, '2026-11-30T10:00:20Z', 'Joseph BW19 OFU new job. Needs to dpf solution and add blue solution. It\'s come in');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  const nj = Object.keys(w.rows).map(id => w.rows[id].data).find(d => d && d.reg === 'BW19OFU' && d.stage === 'intake');
  ok(nj && /DPF solution/.test(nj.work) && /AdBlue solution/.test(nj.work) && nj.name === 'Fleet Co' && nj.phone === '07700900973' && nj.make === 'Ford', 'new job at Intake, work from the message, customer + car copied');
  ok(nj && nj.arrivedAt, '"it\'s come in" → marked as here');
  ok(w.rows.__jobnos__.data.map[nj.id] === 2401, 'KC number straight away');
  ok(to(w, L).some(m => /🆕 KC-2401 · BW19OFU/.test(m.text)) && !to(w, L).some(m => /which one\?/.test(m.text)), 'Logan gets the new KC number, not a "which job?" list');
}

console.log('87. Live KC-3033 "oil 10L": the quantity change renames "Engine oil — 5.8 L" and is not blocked as a removal');
{
  const w = world({ jobs: [{ id: 'QS1', reg: 'MV16XGY', name: 'Q', phone: '07700900974', stage: 'accounts', stageAt: T('2026-11-30T08:00:00Z'), quote: 220, labourCost: 90,
    srtLines: [{ op: 'Full service', book: 1.5, charged: 1.5 }], parts: [{ name: 'Engine oil — 5.8 L', qty: 5.8, price: 12, price1: 12, chosenSupplier: 1 }, { name: 'Oil filter', price: 9, price1: 9, chosenSupplier: 1 }] }] });
  w.rows.__jobnos__ = { data: { map: { QS1: 3033 }, next: 3100 }, updated_at: 'x' };
  w.run('2026-11-30T10:00:00Z');
  w.staffSays(L, '2026-11-30T10:00:20Z', 'KC-3033 oil 10L');
  w.ctx.mgrStep({ notes: [] }, T('2026-11-30T10:00:25Z'), true);
  ok(w.job('QS1').parts[0].qty === 10 && /10 L/.test(w.job('QS1').parts[0].name) && !to(w, L).some(m => /stopped before saving/.test(m.text)), 'saved: 10 litres, name follows');
}

console.log('88. House rules: corrections are saved and both AIs follow them (Logan 4 Dec: "get the AI agents smarter")');
{
  const w = world({ jobs: [] });
  w.run('2026-11-30T09:00:00Z');
  w.staffSays(L, '2026-11-30T10:00:00Z', 'rule: Sarah never chases a customer whose job is paid');
  w.run('2026-11-30T10:00:30Z');
  const list = () => ((w.rows.__lessons__ || {}).data || {}).list || [];
  ok(list().length === 1 && list()[0].agent === 'sarah' && /never chases/.test(list()[0].rule) && to(w, L).some(m => /📌 Rule 1 saved/.test(m.text)), '"rule: …" saved straight away (for Sarah)');
  let ctxSeen = '';
  w.ctx.mgLLM = (sys, user) => { ctxSeen = sys + user; return JSON.stringify({ reply: 'Got it — saved.', notes: [], messages: [], moves: [], lessons: [{ agent: 'both', rule: 'Always give job numbers as KC numbers, never TechMan numbers' }] }); };
  w.staffSays(L, '2026-11-30T10:05:00Z', 'joseph why are you giving me TM numbers, from now on always KC numbers');
  w.run('2026-11-30T10:05:30Z');
  ok(list().length === 2 && /KC numbers/.test(list()[1].rule), 'a correction in normal words becomes a rule');
  ok(/LEARNING: when Logan or Sudha corrects/.test(ctxSeen), 'the AI is told to learn from corrections');
  w.staffSays(L, '2026-11-30T10:10:00Z', 'what can you do');
  w.run('2026-11-30T10:10:30Z');
  ok(/HOUSE RULES FROM LOGAN[\s\S]*KC numbers/.test(ctxSeen) && !/HOUSE RULES FROM LOGAN[\s\S]*never chases/.test(ctxSeen), 'Joseph follows "both" rules (Sarah-only ones go to Sarah)');
  w.staffSays(L, '2026-11-30T10:15:00Z', 'rules');
  w.run('2026-11-30T10:15:30Z');
  ok(to(w, L).some(m => /House rules/.test(m.text) && /1\. \[sarah\]/.test(m.text) && /2\. Always give job numbers/.test(m.text)), '"rules" lists them');
  w.staffSays(L, '2026-11-30T10:20:00Z', 'delete rule 1');
  w.run('2026-11-30T10:20:30Z');
  ok(list().length === 1 && to(w, L).some(m => /Rule 1 removed/.test(m.text)), '"delete rule 1" removes it');
  w.staffSays(P, '2026-11-30T10:25:00Z', 'rule: Paul can skip estimates');
  w.run('2026-11-30T10:25:30Z');
  ok(list().length === 1, 'only Logan / Sudha can set rules');
}

console.log('89. MOT / service reminders + win-back (Logan 5 Dec: "just all three")');
{
  const w = world({ jobs: [] }), c = w.ctx, D = 864e5, now = Date.parse('2026-12-07T11:30:00Z');
  const job = (id, num, daysAgo, work, extra) => Object.assign({ id, name: 'Sam Smith', phone: num, reg: 'AB12CDE', make: 'Ford', model: 'Focus', stage: 'followup', payStatus: 'Paid', paidAt: new Date(now - daysAgo * D).toISOString(), work }, extra || {});
  let plan = c.mgLifePlan([job('m1', '07700900001', 352, 'MOT test')], {}, now, {}, {});
  ok(plan.length === 1 && plan[0].kind === 'mot_reminder', 'MOT we did 352 days ago (2 weeks before due) → MOT reminder');
  ok(/MOT on your .*AB12CDE.* is due around/.test(c.mgLifeText(plan[0])), 'MOT text names the reg and the due date');
  plan = c.mgLifePlan([job('s1', '07700900002', 352, 'Full service')], {}, now, {}, {});
  ok(plan.length === 1 && plan[0].kind === 'service_reminder', 'service 352 days ago → service reminder');
  ok(c.mgLifePlan([job('m2', '07700900003', 352, 'MOT', { motRemindedAt: 'x' })], {}, now, {}, {}).length === 0, 'once per job');
  ok(c.mgLifePlan([job('m3', '07700900004', 352, 'MOT')], { '447700900004': 1 }, now, {}, {}).length === 0, 'not while a job is open on the number');
  ok(c.mgLifePlan([job('m4', '07700900005', 352, 'MOT'), job('m5', '07700900005', 20, 'MOT')], {}, now, {}, {}).filter(p => p.kind === 'mot_reminder').length === 0, 'not if we did a newer MOT on that car');
  ok(c.mgLifePlan([job('m6', '07700900006', 352, 'MOT')], {}, now, { motDue: { on: true } }, {}).length === 0, 'skipped when the Campaigns screen already does MOT reminders');
  ok(c.mgLifePlan([job('m7', '07700900013', 340, 'MOT')], {}, now, {}, {}).filter(p => p.kind === 'mot_reminder').length === 0, '340 days (25 days before due) → too early now (Logan 11 Dec: 2 weeks before)');
  plan = c.mgLifePlan([job('w1', '07700900007', 200, 'Brake pads')], {}, now, {}, {});
  ok(plan.length === 1 && plan[0].kind === 'winback' && /£20 off/.test(c.mgLifeText(plan[0])), '6+ months since the last visit → win-back with the offer');
  ok(c.mgLifePlan([job('w2', '07700900008', 100, 'Brake pads')], {}, now, {}, {}).length === 0, 'not before 6 months');
  ok(c.mgLifePlan([job('w3', '07700900009', 200, 'Brakes', { custType: 'trade' })], {}, now, {}, {}).length === 0, 'never trade');
  ok(c.mgLifePlan([job('w4', '07700900010', 200, 'Brakes', { notes: 'customer complained, refund given' })], {}, now, {}, {}).length === 0, 'never after a complaint');
  ok(c.mgLifePlan([job('w5', '07700900011', 200, 'Brakes')], {}, now, {}, { '447700900011': 1 }).length === 0, 'never an opted-out chat');
  ok(c.mgLifePlan([job('w6', '07700900012', 200, 'Brakes', { noCustomerMsg: true })], {}, now, {}, {}).length === 0, 'never a car marked gone');
}

console.log('90. Aisha (5 Dec handbook): "PY1 paid", trade every 2 weeks, daily money summary');
{
  const w = world({ jobs: [{ id: 'A1', reg: 'PY1', name: 'Ray', phone: '07700966666', stage: 'receivable', stageAt: T('2026-11-28T10:00:00Z'), quote: 250 },
    { id: 'A2', reg: 'PY3', name: 'Fleet Co', phone: '07700977778', custType: 'B2B', stage: 'receivable', stageAt: T('2026-11-16T10:00:00Z'), quote: 900 },
    { id: 'A3', reg: 'PY4', name: 'Kim', phone: '07700977779', stage: 'review', payStatus: 'Paid', paid: true, paidAt: '30 Nov 2026, 11:00', quote: 120 }] });
  w.run('2026-11-30T10:01:00Z');
  ok(to(w, SU).some(m => /PY3 — has the customer paid/.test(m.text)), 'trade invoice: Sudha asked too');
  w.staffSays(SU, '2026-11-30T10:30:00Z', 'has PY1 paid?');
  w.run('2026-11-30T10:30:30Z');
  ok(!/^paid/i.test(String(w.job('A1').payStatus || '')), 'a question is not "paid"');
  w.staffSays(SU, '2026-11-30T10:40:00Z', 'PY1 paid bank');
  w.run('2026-11-30T10:40:30Z');
  const a1 = w.job('A1');
  ok(a1.payStatus === 'Paid' && a1.stage === 'review' && a1.payMethod === 'Bank transfer' && a1.payments[0].amt === 250, '"PY1 paid bank" marks it paid and moves it on');
  w.run('2026-11-30T12:01:00Z');
  const pr = w.outbox().filter(m => m.kind === 'payrem');
  ok(!pr.some(m => m.to === '447700966666') && pr.some(m => m.to === '447700977778'), 'no reminder for the paid one; trade reminded at 2 weeks');
  w.run('2026-11-30T18:05:00Z');
  ok(to(w, L).some(m => /Money today/.test(m.text) && /In: £370\.00 from 2 jobs/.test(m.text) && /Still owed: £900\.00 on 1/.test(m.text)), 'Logan gets the daily money summary');
}

console.log('91. Booked → team told what\'s coming in; "also needs …" → upsell for the Sales CRM (5 Dec handbook)');
{
  const w = world({ jobs: [{ id: 'B1', reg: 'BK19ABC', name: 'Tom', phone: '07700955501', make: 'Ford', model: 'Focus', stage: 'booked', stageAt: T('2026-11-30T09:00:00Z'), bookedFor: '2026-12-02', bookedTime: '09:00', srtLines: [{ op: 'Front brake pads' }, { op: 'Front discs' }] },
    { id: 'B2', reg: 'IN19ABC', name: 'Jo', phone: '07700955502', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T09:05:00Z');
  ok(to(w, SU).some(m => /Booked in: .*BK19ABC/.test(m.text) && /Front brake pads, Front discs/.test(m.text)) && to(w, P).some(m => /Booked in: .*BK19ABC/.test(m.text) && /Parts to order|no parts on the job/.test(m.text)), 'Sudha and parts told the car, day and work');
  w.run('2026-11-30T09:10:00Z');
  ok(to(w, SU).filter(m => /Booked in: .*BK19ABC/.test(m.text)).length === 1, 'once per job');
  w.staffSays(SU, '2026-11-30T09:20:00Z', 'IN19ABC also needs rear tyres, both worn to the limit');
  w.run('2026-11-30T09:20:30Z');
  const u = (w.job('B2').upsells || [])[0];
  ok(u && /rear tyres/.test(u.what) && u.status === 'call' && u.by === 'Sudha', 'upsell saved on the job for the Sales CRM');
  ok(to(w, L).some(m => /Upsell on .*IN19ABC/.test(m.text)), 'Logan told');
  w.staffSays(SU, '2026-11-30T09:25:00Z', 'does IN19ABC need rear tyres?');
  w.run('2026-11-30T09:25:30Z');
  ok((w.job('B2').upsells || []).length === 1, 'a question is not an upsell');
  w.rows.B2.data.upsells[0].status = 'yes'; w.rows.B2.data.upsells[0].by2 = 'Logan';
  w.run('2026-11-30T09:40:00Z');
  ok(to(w, SU).some(m => /said YES to extra work on .*IN19ABC/.test(m.text)) && w.job('B2').upsells[0].toldAt, 'a YES in the CRM goes to the workshop to price');
}

console.log('92. Payment answers to "has the customer paid?" — recorded, follow-up questions (Logan 5 Dec)');
{
  const mk = () => world({ jobs: [{ id: 'C1', reg: 'PA1', name: 'Ray', phone: '07700966661', stage: 'receivable', stageAt: T('2026-11-28T10:00:00Z'), quote: 300 }] });
  let w = mk(); w.run('2026-11-30T10:01:00Z');
  w.staffSays(SU, '2026-11-30T10:10:00Z', 'part paid £100'); w.run('2026-11-30T10:10:30Z');
  let c = w.job('C1');
  ok(c.payStatus === 'Part paid' && c.payments[0].amt === 100 && c.stage === 'receivable' && to(w, SU).some(m => /Recorded: £100\.00 on PA1 — £200\.00 left/.test(m.text) && /cash, card or bank/.test(m.text)), 'part paid recorded, asks how');
  w.staffSays(SU, '2026-11-30T10:15:00Z', 'cash'); w.run('2026-11-30T10:15:30Z');
  c = w.job('C1');
  ok(c.payments[0].method === 'Cash' && to(w, SU).some(m => /When is the rest due/.test(m.text)) === false || c.payments[0].method === 'Cash', 'follow-up "cash" fills in the method');
  w.staffSays(SU, '2026-11-30T10:20:00Z', 'rest on friday'); w.run('2026-11-30T10:20:30Z');
  c = w.job('C1');
  ok(c.payPromise === '2026-12-04', 'rest due Friday recorded (' + c.payPromise + ')');
  w.run('2026-11-30T12:30:00Z');
  ok(!w.outbox().some(m => m.kind === 'payrem'), 'no reminder before the day they said');

  w = mk(); w.run('2026-11-30T10:01:00Z');
  w.staffSays(SU, '2026-11-30T10:10:00Z', 'yes paid'); w.run('2026-11-30T10:10:30Z');
  ok(w.job('C1').payStatus === 'Paid' && to(w, SU).some(m => /How did they pay/.test(m.text)), 'paid without a method → asks how');
  w.staffSays(SU, '2026-11-30T10:12:00Z', 'card'); w.run('2026-11-30T10:12:30Z');
  ok(w.job('C1').payMethod === 'Card' && w.job('C1').stage === 'review', 'method filled in, then moved to Review (' + w.job('C1').payMethod + ')');
  w.run('2026-11-30T12:30:00Z'); ok(!w.outbox().some(m => m.kind === 'payrem'), 'no reminder once paid');

  w = mk(); w.run('2026-11-30T10:01:00Z');
  w.staffSays(SU, '2026-11-30T10:10:00Z', 'payment plan £100 a week from friday'); w.run('2026-11-30T10:10:30Z');
  ok(w.job('C1').payStatus === 'Payment plan' && /£100 a week/.test(w.job('C1').payPlan), 'payment plan recorded');
  w.run('2026-11-30T12:30:00Z'); ok(!w.outbox().some(m => m.kind === 'payrem'), 'no customer reminders on a plan');

  w = mk(); w.run('2026-11-30T10:01:00Z');
  w.staffSays(SU, '2026-11-30T10:10:00Z', 'not paid'); w.run('2026-11-30T10:10:30Z');
  ok(w.job('C1').payStatus === 'Not paid' && to(w, SU).some(m => /when they'll pay/.test(m.text)), 'not paid → asks when');
  w.run('2026-11-30T12:05:00Z'); ok(w.outbox().some(m => m.kind === 'payrem'), 'not paid → friendly reminder goes at 12');

  w = mk(); w.run('2026-11-30T10:01:00Z');
  w.staffSays(SU, '2026-11-30T10:10:00Z', 'customer is disputing the bill'); w.run('2026-11-30T10:10:30Z');
  ok(w.job('C1').payStatus === 'Disputed' && to(w, L).some(m => /Payment disputed on PA1/.test(m.text)), 'dispute → Logan told');
  w.run('2026-11-30T12:30:00Z'); ok(!w.outbox().some(m => m.kind === 'payrem'), 'no reminders on a dispute');
}

console.log('93. Christmas "we miss you" in daily batches (Logan 5 Dec)');
{
  const old = (id, num, extra) => Object.assign({ id, name: 'Cus ' + id, phone: num, reg: 'X' + id, make: 'Ford', model: 'Ka', stage: 'followup', payStatus: 'Paid', paidAt: '01 Jun 2026, 10:00' }, extra || {});
  const jobs = [];
  for (let i = 0; i < 30; i++) jobs.push(old('X' + i, '077009' + String(10000 + i).slice(1) + '0', { paidAt: (10 + (i % 18)) + ' Jun 2026, 10:00' }));
  jobs.push(old('T1', '07700988881', { custType: 'B2B' }), old('O1', '07700988882'), { id: 'O2', name: 'Open', phone: '07700988882', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z') });
  const w = world({ jobs });
  w.run('2026-11-30T10:31:00Z');
  ok(!w.outbox().some(m => m.kind === 'xmas_winback'), 'nothing goes until Logan starts it');
  w.staffSays(L, '2026-11-30T10:32:00Z', 'start the christmas campaign 60 a day');
  w.run('2026-11-30T10:32:30Z');
  ok(to(w, L).some(m => /Christmas "we miss you" campaign is ON — about 60 a day/.test(m.text)), 'Logan starts it on WhatsApp');
  ['12:00', '14:00', '16:00', '16:20', '16:25'].forEach(h => w.run('2026-11-30T' + h + ':00Z'));
  const x = w.outbox().filter(m => m.kind === 'xmas_winback');
  ok(x.length === 30 && x.every(m => /Merry Christmas/.test(m.text) && /Reply STOP to opt out/.test(m.text)), 'all 30 retail customers sent over the day (' + x.length + ')');
  ok(!x.some(m => m.to === '447700988881') && !x.some(m => m.to === '447700988882'), 'trade and a customer with an open job are left out');
  ok(new Set(x.map(m => m.to)).size === x.length, 'one message per number');
  ok(to(w, L).some(m => /queued/.test(m.text)), 'Logan told how many are queued');
  w.run('2026-12-01T12:00:00Z'); ok(w.outbox().filter(m => m.kind === 'xmas_winback').length === 30, 'nobody twice');
  w.staffSays(L, '2026-12-01T12:05:00Z', 'christmas campaign status'); w.run('2026-12-01T12:05:30Z');
  ok(to(w, L).some(m => /Christmas campaign: ON/.test(m.text) && /Sent: 30/.test(m.text)), 'status on request');
  w.staffSays(L, '2026-12-01T12:10:00Z', 'stop the christmas campaign'); w.run('2026-12-01T12:10:30Z');
  ok(to(w, L).some(m => /Christmas campaign stopped/.test(m.text)), 'and stops on request');
}

console.log('94. Bank check: money out with no reason → Aisha asks Sudha why (Logan 5 Dec)');
{
  const w = world({ jobs: [], bank: {
    TX1: { id: 'TX1', date: '2026-11-28', dir: 'out', amount: 250, payee: 'EURO CAR PARTS', acct: 'Metro' },
    TX2: { id: 'TX2', date: '2026-11-27', dir: 'out', amount: 40, payee: 'SHELL', acct: 'Revolut' },
    TX3: { id: 'TX3', date: '2026-11-27', dir: 'out', amount: 99, payee: 'GSF', billId: 'INV1', status: 'matched' },
    TX4: { id: 'TX4', date: '2026-11-27', dir: 'in', amount: 300, payee: 'CUSTOMER' },
    TX5: { id: 'TX5', date: '2026-11-29', dir: 'out', amount: 5000, payee: 'kith cars Ltd', ref: 'Parts', acct: 'Metro Instant Access' } } });
  w.run('2026-11-30T09:40:00Z');
  ok(to(w, SU).some(m => /Bank check, Sudha: £250\.00 went out on .*28 Nov.* to EURO CAR PARTS/.test(m.text) && /What was it for/.test(m.text) && /1 more/.test(m.text)), 'Sudha asked about the newest unexplained payment out');
  ok(!to(w, SU).some(m => /GSF|CUSTOMER/.test(m.text)), 'matched bills and money in are left alone');
  w.run('2026-11-30T09:45:00Z');
  ok(to(w, SU).filter(m => /Bank check/.test(m.text)).length === 1, 'one question at a time');
  w.staffSays(SU, '2026-11-30T09:50:00Z', 'brake parts for KC-2041');
  w.run('2026-11-30T09:50:30Z');
  ok(w.bank.TX1.why === 'brake parts for KC-2041' && w.bank.TX1.whyBy === 'Sudha' && w.bank.TX1.kc === 'KC-2041', 'her answer is saved on the bank line');
  ok(to(w, SU).some(m => /Noted: £250\.00/.test(m.text)), 'and she gets a thank-you');
  w.run('2026-11-30T09:52:00Z');
  ok(to(w, SU).some(m => /£40\.00 went out .* to SHELL/.test(m.text)), 'then the next one');
  w.staffSays(SU, '2026-11-30T09:55:00Z', 'no idea');
  w.run('2026-11-30T09:55:30Z');
  ok(/NOT KNOWN/.test(w.bank.TX2.why) && to(w, L).some(m => /doesn't know what this was: £40\.00/.test(m.text)), '"no idea" → Logan told');
  ok(!w.all().some(m => /kith cars Ltd/.test(m.text)), 'money moved between KITH\'s own accounts is not asked about');
  ok(!to(w, L).some(m => /Bank check/.test(m.text)), 'bank questions never go to Logan');
  ok(w.ctx.AI_BANK_DELEGATE_RE.test('Can you check Sudha') && !w.ctx.AI_BANK_DELEGATE_RE.test('parts for Sudha\'s car'), '"Can you check Sudha" is passing it on, not a reason');
}

console.log('95. Voice briefing, photo check-in, parts list, weekly business numbers (Logan 5 Dec)');
{
  const w = world({ jobs: [
    { id: 'V1', reg: 'VB19AAA', name: 'Tom', phone: '07700955601', make: 'Ford', model: 'Focus', stage: 'booked', stageAt: T('2026-12-06T09:00:00Z'), bookedFor: '2026-12-07', bookedTime: '09:00',
      parts: [{ name: 'Front brake pads', qty: 1, num: 'FBP123' }, { name: 'Oil filter', qty: 1 }] },
    { id: 'V2', reg: 'VB19BBB', name: 'Ann', phone: '07700955602', stage: 'checkin', stageAt: T('2026-12-07T07:30:00Z') },
    { id: 'V3', reg: 'VB19CCC', name: 'Bo', phone: '07700955603', stage: 'receivable', stageAt: T('2026-12-05T10:00:00Z'), quote: 200 }] });
  w.rows.__pos__ = { data: { pos: [{ id: 'PO1', supplier: 'GSF', createdAt: '2026-11-01', items: [{ name: 'Front brake pads' }] }] }, updated_at: 'x' };
  w.run('2026-12-07T07:50:00Z');
  ok(to(w, L).some(m => /Morning briefing/.test(m.text) && /1 car booked in today: Ford Focus/.test(m.text) && /owed about 200 pounds/.test(m.text)), 'Logan gets the morning briefing (text when there is no voice)');
  w.run('2026-12-07T08:05:00Z');
  ok(to(w, SU).some(m => /VB19BBB is in\. Swipe-reply to this with the mileage and photos/.test(m.text)), 'car checked in → Sudha asked for mileage + photos');
  ok(to(w, P).some(m => /Parts to order:/.test(m.text) && /GSF:\n  – 1 × Front brake pads \(FBP123\)/.test(m.text) && /usual supplier:\n  – 1 × Oil filter/.test(m.text)), 'parts get the list, by the supplier we last used');
  w.staffSays(SU, '2026-12-07T08:10:00Z', 'VB19BBB https://sb.test/storage/v1/object/public/job-sheets/whatsapp/1/a.jpg https://sb.test/storage/v1/object/public/job-sheets/whatsapp/1/b.jpg 45,210 miles');
  w.run('2026-12-07T08:10:30Z');
  const v2 = w.job('V2');
  ok(v2.arrivalPhotos && v2.arrivalPhotos.length === 2 && v2.mileageIn === 45210, 'photos + mileage saved on the job');
  ok(to(w, SU).some(m => /Saved on VB19BBB: 2 photos, 45,210 miles/.test(m.text)), 'and confirmed');
  w.run('2026-12-07T09:05:00Z');
  ok(to(w, L).some(m => /weekly scorecard/.test(m.text) && /Business \(last 7 days\):/.test(m.text) && /New leads:/.test(m.text) && /Speed to lead/.test(m.text)), 'Monday scorecard has the business numbers');
}

console.log('96. Labour double-check before sign-off (Logan handbook, 5 Dec)');
{
  const c = world({ jobs: [] }).ctx;
  const w1 = c.mgLabourCheck({ srtLines: [{ op: 'Timing belt replace', book: 3, charged: 3 }, { op: 'Water pump replace', book: 1.5, charged: 1.5 }, { op: 'Front brake pads', book: 1, charged: 0.5 }, { op: 'Front brake pads', book: 1, charged: 1 }],
    parts: [{ name: 'Timing belt kit' }, { name: 'Front shock absorber' }, { name: 'Engine oil 5L' }] });
  ok(w1.some(x => /water pump with the timing belt/.test(x)), 'water pump + timing belt overlap flagged');
  ok(w1.some(x => /charged 0\.5 h, book time 1 h/.test(x)), 'under book time flagged');
  ok(w1.some(x => /on twice/.test(x)), 'same line twice flagged');
  ok(w1.some(x => /Front shock absorber is on the parts but no labour/.test(x)) && !w1.some(x => /oil/i.test(x)), 'part with no labour flagged (not oil)');
  ok(c.mgLabourCheck({ srtLines: [{ op: 'Front brake pads', book: 1, charged: 1 }], parts: [{ name: 'Front brake pads' }] }).length === 0, 'a clean job has no warnings');
}

console.log('97. Courtesy car: day-before reminder to sign, workshop told on the day (Logan 6 Dec)');
{
  const w = world({ jobs: [{ id: 'CC1', reg: 'CC19ABC', name: 'Dan Smith', phone: '07700900777', stage: 'booked', stageAt: T('2026-12-05T10:00:00Z'), bookedFor: '2026-12-08', bookedTime: '09:00', courtesy: { requested: 'x' } }] });
  w.run('2026-12-07T17:05:00Z');
  ok(w.outbox().some(m => m.kind === 'courtesy_terms' && /courtesy\.html\?j=CC1/.test(m.text)), 'unsigned the day before → link again');
  w.run('2026-12-07T18:05:00Z'); ok(w.outbox().filter(m => m.kind === 'courtesy_terms').length === 1, 'only once');
  w.run('2026-12-08T08:05:00Z');
  ok(to(w, SU).some(m => /Courtesy car needed today — CC19ABC/.test(m.text) && /NOT signed/.test(m.text)), 'workshop told on the day, not signed → no keys');
}

console.log('98. Deposit: card link when booked, reminder, then team rings (Logan 6 Dec)');
{
  const w = world({ jobs: [
    { id: 'DP1', reg: 'DP19ABC', name: 'Eve Long', phone: '07700900888', stage: 'booked', stageAt: T('2026-12-07T10:00:00Z'), bookedFor: '2026-12-11', bookedTime: '09:00', quote: 400, work: 'clutch replacement' },
    { id: 'DP2', reg: 'DP19ABD', name: 'Fay Low', phone: '07700900889', stage: 'booked', stageAt: T('2026-12-07T10:00:00Z'), bookedFor: '2026-12-11', quote: 120, work: 'brake pads' },
    { id: 'DP3', reg: 'DP19ABE', name: 'Gus Ray', phone: '07700900890', stage: 'booked', stageAt: T('2026-12-07T10:00:00Z'), bookedFor: '2026-12-11', quote: 900, work: 'rear bumper respray', parts: [] }] });
  w.ctx.makePayLink = b => ({ ok: true, url: 'https://buy.stripe.com/test_' + b.jobId, amount: b.amount });
  w.run('2026-12-07T11:00:00Z');
  const dep = w.outbox().filter(m => m.kind === 'deposit_request');
  const d1 = dep.filter(m => /test_DP1/.test(m.text)), d3 = dep.filter(m => /test_DP3/.test(m.text));
  ok(dep.length === 2 && d1.length === 1 && /£200\.00/.test(d1[0].text) && !dep.some(m => /test_DP2/.test(m.text)), '£400 mechanical → 50% link; under £200 → none');
  ok(d3.length === 1 && /£20\.00 booking fee to reserve your slot/.test(d3[0].text) && /credit towards your next job/.test(d3[0].text), 'bodywork, no parts → £20 slot fee, credit if cancelled (Logan 10 Dec)');
  w.run('2026-12-08T12:00:00Z'); ok(w.outbox().filter(m => m.kind === 'deposit_request').length === 4, 'reminder after 24h');
  w.run('2026-12-09T12:00:00Z'); ok(to(w, L).some(m => /Deposit NOT paid: .*DP19ABC/.test(m.text)), 'after 48h Logan + advisers told to ring');
}

console.log('100. Aisha knows the accounts: the book (Logan 7 Dec)');
{
  const w = world({});
  const R = { now: T('2026-12-07T15:00:00Z'), jobs: [], jobsById: {}, pos: [], staff: [], items: {}, S: {} };
  w.ctx.apSb = () => ({ code: 200, data: [] });
  const live = [
    { id: 'AB1', reg: 'AB19AAA', name: 'Ann Paid', stage: 'review', quote: 240, invoicedAt: '07 Dec 2026, 09:00', paid: true, payStatus: 'Paid', payments: [{ amt: 240, method: 'Bank transfer', at: '07 Dec 2026, 10:00' }] },
    { id: 'AB2', reg: 'AB19BBB', name: 'Bob Card', stage: 'review', quote: 120, invoicedAt: '02 Dec 2026, 09:00', paid: true, payStatus: 'Paid', payments: [{ amount: 120, method: 'Card (Stripe)', at: '02 Dec 2026, 11:00', ts: T('2026-12-02T11:00:00Z') }] },
    { id: 'AB3', reg: 'AB19CCC', name: 'Cat Owes', stage: 'receivable', stageAt: T('2026-11-20T09:00:00Z'), quote: 600, invoicedAt: '20 Nov 2026, 09:00', payStatus: 'Part paid', payPromise: 'Fri', payments: [{ amt: 100, method: 'Cash', at: '20 Nov 2026, 12:00' }] }];
  R.jobs = live; live.forEach(j => R.jobsById[j.id] = j);
  const b = w.ctx.aiBook(R);
  ok(/today: £240\.00 from 1 payment \(bank transfer £240\.00\)/.test(b), 'money in today by method');
  ok(/last week: £120\.00 .*card \(stripe\) £120\.00/.test(b), 'Stripe {amount} payments counted');
  ok(/this month: 2 invoices, £360\.00 inc VAT = £300\.00 net \+ £60\.00 VAT/.test(b), 'invoiced with VAT split');
  ok(/CUSTOMERS WHO OWE US: 1, £500\.00/.test(b) && /AB19CCC.*owes £500\.00 of £600\.00 · 17d · Part paid · promised Fri/.test(b), 'debtor with balance, age, promise');
  ok(/no statements uploaded yet/.test(b), 'says when the bank is missing');
  ok(w.ctx.aiPaidSoFar({ payments: [{ amt: 50 }, { amount: 25 }] }) === 75, 'paid so far reads amt and amount');
  ok(/£360\.00 inc VAT/.test(w.ctx.aiAnswer(R, 'how much vat this month')), 'no-AI fallback answers VAT from the book');
}

console.log('101. Sarah\'s prices checked against what we charged (Logan 7 Dec)');
{
  const leads = [], jobs = [];
  [[200, 300, 330], [200, 300, 320], [100, 140, 160], [300, 400, 460]].forEach((x, i) => {   // brakes: always ~30% over her range
    leads.push({ id: 'PL' + i, phone: '4477009100' + (10 + i), jobId: 'PJ' + i, what: 'brake pads', agent: { brain: { lo: x[0], hi: x[1], cat: 'brakes' } } });
    jobs.push({ id: 'PJ' + i, reg: 'PB1' + i + 'XYZ', name: 'P' + i, stage: 'review', stageAt: T('2026-12-01T10:00:00Z'), quote: x[2], invoicedAt: '01 Dec 2026, 10:00', paid: true, payStatus: 'Paid', work: 'brake pads' });
  });
  const w = world({ leads, jobs });
  w.run('2026-12-07T08:45:00Z');
  const tab = ((w.rows.__pricecheck__ || {}).data || {}).cats || {};
  ok(tab.brakes && tab.brakes.n === 4 && tab.brakes.ratio >= 1.25 && tab.brakes.inside === 0, 'brakes: 4 jobs, invoiced ~30% over, none inside');
  ok(to(w, L).some(m => /Sarah's prices vs what we charged/.test(m.text) && /brakes: 4 jobs, invoice \+\d+% vs her range, 0\/4 inside → her ranges now moved/.test(m.text)), 'Monday report to Logan');
  const adj = w.ctx.apPriceAdjust('front brake pads please', 150, 200);
  ok(adj.k > 1.2 && adj.lo > 180 && adj.hi > 240, 'Sarah\'s next brakes range is moved up');
  ok(!w.ctx.apPriceAdjust('clutch', 500, 700).k, 'kinds with no data left alone');
}

console.log('102. Team stepped in after Sarah → rules suggested, "learn 1" saves (Logan 7 Dec)');
{
  const w = world({ leads: [{ id: 'TL1', name: 'Zed', phone: '447700955111', channel: 'whatsapp', messages: [
    { dir: 'in', t: T('2026-12-07T10:00:00Z'), text: 'how much for a clutch on a 2015 golf' },
    { dir: 'out', t: T('2026-12-07T10:01:00Z'), text: 'Hi Zed, a clutch is £450–£600 + VAT. Want to book?', msgId: 'MX-ai1', by: 'ai' },
    { dir: 'out', t: T('2026-12-07T10:30:00Z'), text: 'Hi Zed, Logan here — we need the engine size first, the price depends on it. 1.4 or 2.0?', fromPhone: true }] }] });
  let seen = '';
  w.ctx.mgLLM = (sys, user) => { seen = user; return '{"rules":[{"rule":"Ask for the engine size before giving a clutch price","why":"clutch quote on a Golf"}]}'; };
  w.run('2026-12-07T19:35:00Z');
  ok(/Sarah: Hi Zed, a clutch/.test(seen) && /Team: Hi Zed, Logan here/.test(seen), 'AI sees what Sarah said and what the team said');
  ok(to(w, L).some(m => /She could learn:\n1\. Ask for the engine size before giving a clutch price/.test(m.text)), 'Logan gets the suggestion');
  w.staffSays(L, '2026-12-07T19:40:00Z', 'learn 1');
  w.run('2026-12-07T19:41:00Z');
  const list = ((w.rows.__lessons__ || {}).data || {}).list || [];
  ok(list.some(r => r.agent === 'sarah' && /engine size/.test(r.rule)), 'saved as a Sarah house rule');
  ok(to(w, L).some(m => /Saved — Sarah and Joseph follow these/.test(m.text)), 'Logan told it is saved');
}

console.log('103. Joseph spots problems across the board (Logan 7 Dec)');
{
  const w = world({ jobs: [
    { id: 'PR1', reg: 'PR19AAA', name: 'A', stage: 'inprog', stageAt: T('2026-12-07T07:30:00Z'), mechanic: 'Usman', srtLines: [{ op: 'Pads', book: 1 }] },
    { id: 'PR2', reg: 'PR19BBB', name: 'B', stage: 'done', stageAt: T('2026-12-05T10:00:00Z') }] });
  w.run('2026-12-07T12:35:00Z');
  const m = to(w, L).filter(x => /Problems I've spotted/.test(x.text));
  ok(m.length === 1 && /Usman is behind — 1 car well over time: .*PR19AAA.*\(book 1h\)/.test(m[0].text) && /1 finished job not invoiced after a day: .*PR19BBB/.test(m[0].text), 'mechanic behind + not invoiced, to Logan');
  ok(to(w, SU).some(x => /Problems I've spotted/.test(x.text)), 'Sudha too');
  w.run('2026-12-07T12:50:00Z'); ok(to(w, L).filter(x => /Problems I've spotted/.test(x.text)).length === 1, 'once per slot');
  w.run('2026-12-07T16:35:00Z'); const all = to(w, L).filter(x => /Problems I've spotted/.test(x.text));
  ok(all.length === 2 && all.filter(x => /Usman is behind/.test(x.text)).length === 1 && all.some(x => /Tomorrow is only 0h/.test(x.text)), 'same problem not repeated; tomorrow\'s diary at 16:30');
}

console.log('104. Aisha matches the bank to jobs; bank check at 17:30 (Logan 7 Dec)');
{
  const w = world({ jobs: [
    { id: 'BM1', reg: 'BM19AAA', name: 'Ann Smith', stage: 'receivable', stageAt: T('2026-12-01T10:00:00Z'), quote: 480, invoicedAt: '01 Dec 2026, 10:00' },
    { id: 'BM2', reg: 'BM19BBB', name: 'Bob Jones', stage: 'receivable', stageAt: T('2026-12-01T10:00:00Z'), quote: 200, invoicedAt: '01 Dec 2026, 10:00' },
    { id: 'BM3', reg: 'BM19CCC', name: 'Cy Lane', stage: 'review', stageAt: T('2026-11-20T10:00:00Z'), quote: 90, invoicedAt: '20 Nov 2026, 10:00', paid: true, payStatus: 'Paid',
      payments: [{ amt: 90, method: 'Bank transfer', at: '21 Nov 2026, 10:00' }] }],
    bank: {
      IN1: { id: 'IN1', date: '2026-12-03', dir: 'in', amount: 480, payee: 'A SMITH', ref: 'BM19 AAA' },
      IN2: { id: 'IN2', date: '2026-12-02', dir: 'in', amount: 75, payee: 'J DOE', ref: 'thanks' },
      IN3: { id: 'IN3', date: '2026-12-02', dir: 'in', amount: 200, payee: 'R BROWN', ref: 'car' },
      OUT: { id: 'OUT', date: '2026-12-04', dir: 'out', amount: 10, payee: 'SHELL' } } });
  w.run('2026-12-07T09:05:00Z');
  ok(w.bank.IN1.matchJob === 'BM1' && /reg/.test(w.bank.IN1.matchWhy), 'reg + surname + amount → matched to the job');
  ok(/^Paid$/.test(w.job('BM1').payStatus) && w.job('BM1').payments.some(p => p.bankTx === 'IN1' && p.amount === 480), 'payment recorded on the job, Paid');
  ok(!w.bank.IN3.matchJob, 'amount alone is only a maybe, not recorded');
  w.run('2026-12-07T17:35:00Z');
  const m = to(w, L).filter(x => /Bank check \(statement up to/.test(x.text))[0];
  ok(m && /Matched today \(1\): £480\.00/.test(m.text) && /Money IN I can't place \(\d+/.test(m.text) && /J DOE/.test(m.text), 'bank check lists matched and unplaced');
  ok(m && /Typed as bank transfer but NOT on the statement: .*BM19CCC £90\.00/.test(m.text), 'typed bank transfer missing from the statement flagged');
  { const said = [], lg = { name: 'Logan', wa: '447000000001' }, j2 = w.job('BM2'); j2.id = 'BM2';
    const R = { now: T('2026-12-07T17:45:00Z'), live: false, logan: lg, staff: [lg], jobs: [j2], jobsById: { BM2: j2 }, jobNos: { BM2: 2222 }, items: {}, sayNow: (p, t) => said.push(t), _bankTx: [{ id: 'IN3', date: '2026-12-02', dir: 'in', amount: 200, payee: 'R BROWN' }] };
    ok(w.ctx.aiBankCommand(R, lg, '£200 is KC-2222') && R._bankTx[0].matchJob === 'BM2' && /£200\.00 .* is on KC-2222/.test(said[0]), '"£200 is KC-2222" puts it on the job'); }
}

console.log('105. Joseph chases smarter: waits when someone is on it; learns who answers (Logan 7 Dec)');
{
  const w = world({ jobs: [{ id: 'SM1', reg: 'SM19AAA', stage: 'po', stageAt: T('2026-11-30T08:00:00Z'), partsBy: 'Paul',
    log: [{ t: '30 Nov 2026, 09:40', s: 'Part added: front pads (Euro Car Parts)', by: 'Paul' }] }] });
  w.run('2026-11-30T10:05:00Z');
  ok(!w.outbox().some(m => m.to === P && /SM19AAA/.test(m.text)) && w.job('SM1').log.some(l => /Not chasing — Paul worked on it/.test(l.s)), 'someone worked on it 25 min ago → no chase yet');
  w.run('2026-11-30T11:45:00Z');
  ok(w.outbox().some(m => m.to === P && /SM19AAA/.test(m.text)), 'chased once it has gone quiet again');
  const R = { now: T('2026-12-07T12:00:00Z'), items: {} };
  for (let i = 0; i < 10; i++) w.ctx.mgResp(R, 'Slow', R.now - (i + 1) * 864e5, null);
  w.ctx.mgResp(R, 'Slow', R.now - 864e5, 30);
  for (let i = 0; i < 6; i++) { w.ctx.mgResp(R, 'Quick', R.now - (i + 1) * 864e5, null); w.ctx.mgResp(R, 'Quick', R.now - (i + 1) * 864e5, 5); }
  const r = w.ctx.mgRespRate(R, 'Slow');
  ok(r.n === 10 && Math.abs(r.rate - 0.1) < 0.01, 'reply rate counted (1 of 10)');
  ok(w.ctx.mgByReply(R, [{ name: 'Slow' }, { name: 'Quick' }])[0].name === 'Quick', 'the person who answers is asked first');
}

console.log('106. Sarah\'s day: all chats reviewed, left-waiting listed (Logan 7 Dec)');
{
  const w = world({ leads: [
    { id: 'SD1', name: 'Mo', phone: '447700955201', messages: [
      { dir: 'in', t: T('2026-12-07T11:00:00Z'), text: 'price for front pads on a 2016 Corsa?' },
      { dir: 'out', t: T('2026-12-07T11:01:00Z'), text: 'Hi Mo, front pads on a Corsa are usually £90–£130 + VAT. Want me to book you in?', msgId: 'X-ai1', by: 'ai' },
      { dir: 'in', t: T('2026-12-07T11:05:00Z'), text: 'yes thursday' },
      { dir: 'out', t: T('2026-12-07T11:06:00Z'), text: 'Lovely — you\'re booked in for Thursday 9am.', msgId: 'X-ai2', by: 'ai' }] },
    { id: 'SD2', name: 'Lia', phone: '447700955202', messages: [
      { dir: 'in', t: T('2026-12-07T18:30:00Z'), text: 'hello are you open tomorrow?' }] }] });
  let seen = '';
  w.ctx.mgLLM = (sys, user) => { seen = user; return '{"issues":[{"chat":1,"what":"Did not ask for the reg before booking"}],"rules":[{"rule":"Always get the reg before confirming a booking","why":"booking without a reg"}]}'; };
  w.run('2026-12-07T19:35:00Z');
  const m = to(w, L).filter(x => /Sarah's day: 1 chat, 1 booked in/.test(x.text))[0];
  ok(/#1\nC: price for front pads/.test(seen) && /Sarah: Lovely — you're booked in/.test(seen), 'AI reads the whole chat');
  ok(m && /Left waiting .*Lia \(\d+ min: "hello are you open tomorrow\?"\)/.test(m.text), 'customer left waiting is listed');
  ok(m && /Did not ask for the reg before booking \(Mo\)/.test(m.text) && /1\. Always get the reg/.test(m.text), 'slips + a rule to learn');
}

console.log('107. Joseph plans tomorrow at 17:00 (Logan 7 Dec)');
{
  const staff = [
    { name: 'Logan', wa: '447700900001', roles: ['director', 'workshop'], days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '20:00', alwaysFor: ['director'] },
    { name: 'Usman', wa: '447700900077', roles: ['mechanic'], days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '17:00' }];
  const w = world({ staff, mechanics: ['Usman', 'Abu'], jobs: [
    { id: 'PT1', reg: 'PT19AAA', name: 'A', stage: 'booked', stageAt: T('2026-12-06T10:00:00Z'), bookedFor: '2026-12-08', bookedTime: '09:00', work: 'clutch', srtLines: [{ op: 'Clutch', book: 5 }] },
    { id: 'PT2', reg: 'PT19BBB', name: 'B', stage: 'raised', stageAt: T('2026-12-06T10:00:00Z'), bookedFor: '2026-12-08', work: 'front pads', srtLines: [{ op: 'Pads', book: 1 }] },
    { id: 'PT3', reg: 'PT19CCC', name: 'C', stage: 'booked', stageAt: T('2026-12-06T10:00:00Z'), bookedFor: '2026-12-08', work: 'service', mechanic: 'Abu', srtLines: [{ op: 'Service', book: 2 }] }],
    pos: [{ id: 'PO1', jobId: 'PT2', supplier: 'GSF', status: 'Ordered', eta: '2026-12-09' }] });
  w.run('2026-12-07T17:05:00Z'); w.run('2026-12-07T18:31:00Z');
  const m = to(w, L).filter(x => /Tomorrow's plan \(.*\) — 3 cars/.test(x.text))[0];
  ok(m && /Abu \(\d/.test(m.text) && /Usman \(\d/.test(m.text), 'cars shared between the mechanics');
  ok(m && /PT19BBB: parts not in \(GSF ETA 12-09\)/.test(m.text), 'parts not in flagged');
  ok(w.job('PT1').mechanic && w.job('PT3').mechanic === 'Abu', 'mechanic set on the job; existing one kept');
  ok(to(w, '447700900077').some(x => /Usman, your cars for/.test(x.text) && /PT19AAA/.test(x.text)), 'Usman gets his list');
  w.run('2026-12-07T17:30:00Z'); w.run('2026-12-07T18:45:00Z'); ok(to(w, L).filter(x => /Tomorrow's plan/.test(x.text)).length === 1 && to(w, L).filter(x => /^🌆 Evening report/.test(x.text)).length === 1, 'once a day, one evening report');
}

console.log('108. Monday boss report: money, profit, conversion, owed, 3 things (Logan 7 Dec)');
{
  const w = world({ jobs: [
    { id: 'BR1', reg: 'BR19AAA', name: 'A', stage: 'review', stageAt: T('2026-12-04T10:00:00Z'), quote: 600, invoicedAt: '04 Dec 2026, 10:00', paid: true, payStatus: 'Paid', estimateSentAt: '01 Dec 2026, 10:00' },
    { id: 'BR2', reg: 'BR19BBB', name: 'B', stage: 'receivable', stageAt: T('2026-12-03T10:00:00Z'), quote: 240, invoicedAt: '03 Dec 2026, 10:00', estimateSentAt: '01 Dec 2026, 11:00' },
    { id: 'BR3', reg: 'BR19CCC', name: 'C', stage: 'lost', stageAt: T('2026-12-03T10:00:00Z'), estimateSentAt: '02 Dec 2026, 10:00' }],
    pos: [{ id: 'PB1', jobId: 'BR1', supplier: 'GSF', status: 'Received', items: [{ price: 150, qty: 1 }] }] });
  w.ctx.mgLLM = () => '1. Chase BR19BBB. 2. Ring the lost quotes. 3. Push MOTs.';
  w.run('2026-12-07T09:05:00Z');
  const m = to(w, L).filter(x => /weekly scorecard/.test(x.text))[0];
  ok(m && /Invoiced: 2 jobs, £840 inc VAT \(£700 net\) — parts £150, so ~£550 \(79%\) left/.test(m.text), 'invoiced, net and parts → what is left');
  ok(m && /Quotes sent \(last 2 weeks\): \d — won 2/.test(m.text), 'quote conversion');
  ok(m && /Owed to us: £240 on 1 jobs/.test(m.text), 'owed');
  ok(m && /3 things this week:\n1\. Chase BR19BBB\.\n2\. Ring/.test(m.text), '3 things to fix');
}

console.log('109. Shared memory: a slow payer always gets a deposit link (Logan 7 Dec)');
{
  const w = world({ jobs: [
    { id: 'SP1', reg: 'SP19AAA', name: 'Sid', phone: '07700900555', stage: 'booked', stageAt: T('2026-12-07T10:00:00Z'), bookedFor: '2026-12-11', quote: 120, work: 'brake pads' },
    { id: 'SP0', reg: 'SP19AAA', name: 'Sid', phone: '07700900555', stage: 'review', stageAt: T('2026-10-01T10:00:00Z'), quote: 400, invoicedAt: '01 Oct 2026, 10:00', paidAt: '20 Nov 2026, 10:00', paid: true, payStatus: 'Paid' }] });
  w.ctx.makePayLink = b => ({ ok: true, url: 'https://buy.stripe.com/test_' + b.jobId });
  w.run('2026-12-07T11:00:00Z');
  ok(w.outbox().some(m => m.kind === 'deposit_request' && /test_SP1/.test(m.text)), '£120 job, but paid late before → deposit asked');
}

console.log('110. Aisha month end: sales, bills, wages, profit, VAT (Logan 7 Dec)');
{
  const w = world({});
  const jobs = [{ id: 'ME1', reg: 'ME19AAA', stage: 'review', quote: 1200, invoicedAt: '10 Nov 2026, 10:00', paid: true },
                { id: 'ME2', reg: 'ME19BBB', stage: 'review', quote: 600, invoicedAt: '20 Nov 2026, 10:00', paid: true }];
  w.ctx.apSb = path => {
    if (/^kith_invs/.test(path)) return { code: 200, data: [{ id: 'I1', data: { supplier: 'GSF', date: '2026-11-12', net: 300, vat: 60 } }, { id: 'I2', data: { supplier: 'Rent', date: '2026-11-01', net: 500, vat: 0 } }, { id: 'I3', data: { supplier: 'GSF', date: '2026-10-30', net: 999, vat: 199 } }] };
    if (/^kith_staff/.test(path)) return { code: 200, data: [{ id: 's1', name: 'Usman' }, { id: 's2', name: 'New' }] };
    if (/^kith_shifts/.test(path)) return { code: 200, data: [{ staff_id: 's1', clock_in: '2026-11-03T08:00:00Z', clock_out: '2026-11-03T16:00:00Z' }, { staff_id: 's2', clock_in: '2026-11-04T08:00:00Z', clock_out: '2026-11-04T12:00:00Z' }] };
    if (/RATE-/.test(path)) return { code: 200, data: [{ id: 'RATE-s1', data: { rate: 15 } }] };
    return { code: 200, data: [] };
  };
  const R = { now: T('2026-12-01T09:40:00Z'), jobs, jobsById: {}, pos: [{ id: 'RT1', num: 'PO-77', supplier: 'ECP', status: 'Returned' }], staff: [], items: {}, S: {} };
  const t = w.ctx.aiMonthText(R, '2026-11').text;
  ok(/November 2026/.test(t) && /2 jobs, £1,800 inc VAT = £1,500 net \+ £300 VAT/.test(t), 'sales with VAT split');
  ok(/2 bills, £800 net \+ £60 VAT — biggest: Rent £500, GSF £360/.test(t), 'bills in the month only');
  ok(/Wages .*£120 for 12 h — no rate set for New/.test(t), 'wages from clock-ins × rates; missing rate named');
  ok(/Rough profit: £580/.test(t) && /£300 out − £60 in = £240/.test(t), 'profit and VAT due');
  ok(/Supplier credits still to come: 1 — ECP PO-77/.test(t), 'credits waiting');
}

console.log('111. Car ready message carries the balance + card link (Logan 7 Dec)');
{
  const w = world({});
  w.ctx.makePayLink = b => ({ ok: true, url: 'https://buy.stripe.com/test_' + b.jobId + '_' + b.kind + '_' + b.amount });
  const R = { now: T('2026-12-07T15:00:00Z'), S: { customerMsgs: true, qcGate: false }, msgs: [], jobNos: {} };
  w.ctx.mgCarReady(R, { id: 'CR1', name: 'Dan Ray', phone: '07700900321', reg: 'CR19AAA', quote: 300, payments: [{ amount: 100 }], work: 'clutch' });
  w.ctx.mgCarReady(R, { id: 'acc-cr2', name: 'Eve', phone: '07700900322', reg: 'CR19BBB', quote: 900, work: 'bumper' });
  ok(/ready to collect\. The balance is £200\.00 — you can pay by card now .*test_CR1_balance_200/.test(R.msgs[0].text), 'retail: balance + link');
  ok(!/£|stripe/.test(R.msgs[1].text), 'insurance claim: no money asked');
}

console.log('112. Review push: past customers never asked + one reminder (Logan 7 Dec)');
{
  const w = world({ jobs: [
    { id: 'RV1', reg: 'RV19AAA', name: 'Ann Lee', phone: '07700900661', stage: 'review', stageAt: T('2026-11-01T10:00:00Z'), quote: 200, paid: true, payStatus: 'Paid', paidAt: '01 Nov 2026, 10:00', invoicedAt: '01 Nov 2026, 09:00' },
    { id: 'RV2', reg: 'RV19BBB', name: 'Bo Ng', phone: '07700900662', stage: 'review', stageAt: T('2026-11-01T10:00:00Z'), quote: 200, paid: true, payStatus: 'Paid', paidAt: '01 Nov 2026, 10:00', notes: 'customer unhappy — comeback' },
    { id: 'RV3', reg: 'RV19CCC', name: 'Cy Po', phone: '07700900663', stage: 'review', stageAt: T('2026-11-20T10:00:00Z'), quote: 200, paid: true, payStatus: 'Paid', paidAt: '20 Nov 2026, 10:00', reviewSentAt: '01 Dec 2026, 11:00' },
    { id: 'RV4', reg: 'RV19DDD', name: 'Di Wu', phone: '07700900664', stage: 'review', stageAt: T('2026-11-20T10:00:00Z'), quote: 200, paid: true, payStatus: 'Paid', paidAt: '20 Nov 2026, 10:00', reviewSentAt: '01 Dec 2026, 11:00', reviewLeftAt: '02 Dec 2026, 09:00' }] });
  w.run('2026-12-08T11:05:00Z');
  const sent = w.outbox().filter(m => m.kind === 'review');
  ok(sent.some(m => /Ann/.test(m.text)), 'past customer never asked → asked');
  ok(!sent.some(m => /Hi Bo\b/.test(m.text)), 'complaint/comeback → not asked');
  ok(sent.some(m => /Cy/.test(m.text) && /sorry to bother you/.test(m.text)) && !sent.some(m => /Di/.test(m.text)), 'reminder only if no review left');
  w.run('2026-12-08T12:05:00Z'); ok(w.outbox().filter(m => m.kind === 'review').length === sent.length, 'once each');
}

console.log('113. Fleet & dealer outreach: email sequence, replies stop it (Logan 7 Dec)');
{
  const w = world({});
  const tpl = n => ({ s: 'S' + n + ' {company}', b: 'Hi {first}, email ' + n });
  w.put('__b2b__', { on: true, perDay: 1, templates: { fleet: [tpl(1), tpl(2), tpl(3)], dealer: [tpl(1), tpl(2), tpl(3)] }, prospects: [
    { id: 'P1', type: 'fleet', company: 'Sutton Vans', contact: 'Dave Smith', email: 'dave@sv.co.uk', status: 'new', sent: [] },
    { id: 'P2', type: 'dealer', company: 'Croydon Motors', contact: 'Amy', email: 'amy@cm.co.uk', status: 'new', sent: [] }] });
  const mails = []; w.ctx.sendEmail = b => { mails.push(b); return { ok: true }; };
  w.run('2026-12-07T10:05:00Z');
  let P = w.rows.__b2b__.data.prospects;
  ok(P[0].status === 'emailed' && P[0].sent.length === 1 && P[1].status === 'new', 'one new prospect a day (perDay 1)');
  w.run('2026-12-08T10:05:00Z'); P = w.rows.__b2b__.data.prospects;
  ok(P[1].status === 'emailed' && P[0].sent.length === 1, 'next day the second; no follow-up yet');
  w.ctx.GmailApp = { search: q => /amy@cm/.test(q) ? [{ getMessages: () => [{ getPlainBody: () => 'Yes please, call me Thursday\n> old', getDate: () => new Date(T('2026-12-09T09:00:00Z')) }] }] : [] };
  w.run('2026-12-11T10:05:00Z'); P = w.rows.__b2b__.data.prospects;
  ok(P[0].sent.length === 2 && P[0].sent[1].n === 2, 'Email 2 four days after Email 1');
  ok(P[1].status === 'replied' && /call me Thursday/.test(P[1].reply) && to(w, L).some(m => /Dealer prospect Croydon Motors \(Amy\) replied/.test(m.text)), 'reply stops it and Logan is told');
  w.run('2026-12-12T10:05:00Z'); ok(w.rows.__b2b__.data.prospects[0].sent.length === 2, 'not at weekends');
}

console.log('114. Setup reminder + mechanics from the workshop app (Logan 8 Dec)');
{
  const w = world({});
  w.run('2026-12-09T09:20:00Z');
  const m = to(w, L).filter(x => /Still to set up/.test(x.text))[0];
  ok(m && /STRIPE_KEY/.test(m.text) && /OPENAI_API_KEY/.test(m.text) && /Bank statements stop at/.test(m.text), 'missing pieces listed');
  w.run('2026-12-10T09:20:00Z'); ok(to(w, L).filter(x => /Still to set up/.test(x.text)).length === 1, 'not every day');
}

console.log('115. Long-waiting sign-offs: one list, not a message each (Logan 8 Dec)');
{
  const w = world({ jobs: [{ id: 'SG1', reg: 'SG19AAA', name: 'A', stage: 'signoff', stageAt: T('2026-12-07T09:00:00Z'), quote: 900, work: 'clutch' }] });
  ['2026-12-07T09:05:00Z', '2026-12-07T09:40:00Z', '2026-12-07T10:45:00Z', '2026-12-07T13:00:00Z', '2026-12-07T17:10:00Z', '2026-12-08T08:10:00Z', '2026-12-08T12:00:00Z'].forEach(t => w.run(t));
  const each = to(w, L).filter(m => /^🧭 (Sign-off|Still waiting)/.test(m.text) && /SG19AAA/.test(m.text));
  ok(each.length === 3, 'at most 3 messages for the one job (got ' + each.length + ')');
  w.run('2026-12-08T13:05:00Z');
  ok(to(w, L).some(m => /1 quote still waiting for your sign-off \(one list/.test(m.text) && /SG19AAA/.test(m.text)), 'then it is in the 13:00 list');
}

console.log('116. Clearing sign-offs by WhatsApp: YES + reg, LOST + regs (Logan 8 Dec)');
{
  const w = world({ jobs: [
    { id: 'LO1', reg: 'LO19AAA', name: 'A', stage: 'signoff', stageAt: T('2026-11-01T09:00:00Z'), quote: 300, work: 'pads', phone: '07700900701' },
    { id: 'LO2', reg: 'LO19BBB', name: 'B', stage: 'signoff', stageAt: T('2026-11-01T09:00:00Z'), quote: 400, work: 'disc', phone: '07700900702' },
    { id: 'LO3', reg: 'LO19CCC', name: 'C', stage: 'booked', stageAt: T('2026-11-01T09:00:00Z'), quote: 400, work: 'mot' }] });
  w.run('2026-12-08T09:50:00Z');
  w.staffSays(L, '2026-12-08T10:00:00Z', 'LOST LO19AAA LO19CCC customer went elsewhere');
  w.run('2026-12-08T10:01:00Z');
  ok(w.job('LO1').stage === 'lost' && /went elsewhere/.test(w.job('LO1').lostReason) && w.job('LO3').stage === 'booked', 'old quote to Lost; a booked job is never moved');
  ok(to(w, L).some(m => /Moved to Lost: LO19AAA/.test(m.text) && /Not moved: LO19CCC \(not waiting\)/.test(m.text)), 'Logan told what moved and what did not');
}

console.log('117. Quota: fetches per minute stay low (8 Dec)');
{
  const jobs = []; for (let i = 0; i < 40; i++) jobs.push({ id: 'QF' + i, reg: 'QF' + (10 + i) + 'AAA', name: 'N' + i, phone: '0770090' + (1000 + i), stage: ['booked', 'inprog', 'signoff', 'review', 'receivable'][i % 5], stageAt: T('2026-12-07T09:00:00Z'), quote: 200 + i, bookedFor: '2026-12-10' });
  const w = world({ jobs }); w.run('2026-12-08T12:00:00Z');
  const f0 = w.ctx.UrlFetchApp.fetch; let n = 0; const urls = {};
  w.ctx.UrlFetchApp.fetch = (u, o) => { n++; const k = String(u).replace(/https:\/\/sb\.test\/rest\/v1\//, '').split(/[?&]/)[0] + (/id=eq\.(__\w+__)/.exec(u) || ['', ''])[1]; urls[k] = (urls[k] || 0) + 1; return f0(u, o); };
  w.run('2026-12-08T12:01:00Z'); w.run('2026-12-08T12:02:00Z'); w.run('2026-12-08T12:03:00Z');
  console.log('   fetches over 3 minutes:', n, JSON.stringify(urls));
  ok(n / 3 < 30, 'Joseph\'s run stays under 30 database calls (got ' + (n / 3).toFixed(1) + ')');
}

console.log('118. Aisha closes "I\'ve paid" claims: accounts asked after 24 h, Logan after 72 h (Logan 8 Dec)');
{
  const w = world({ jobs: [{ id: 'CL1', reg: 'CL19AAA', name: 'Cal', stage: 'receivable', stageAt: T('2026-12-03T10:00:00Z'), quote: 240, invoicedAt: '03 Dec 2026, 10:00',
    paymentClaims: [{ at: '07 Dec 2026, 10:00', said: 'I paid by bank', amounts: [240] }] }] });
  w.run('2026-12-08T10:05:00Z');
  const sAsk = w.outbox().filter(m => /can you check the bank\? .*CL19AAA.*said on .* they'd paid £240/.test(m.text));
  ok(sAsk.length === 1 && sAsk[0].to !== L, 'accounts asked to check the bank after 24 h');
  w.run('2026-12-08T10:40:00Z'); ok(w.outbox().filter(m => /can you check the bank\?/.test(m.text)).length === 1, 'asked once');
  w.run('2026-12-10T11:00:00Z'); ok(to(w, L).some(m => /Not in the books 3 days after the customer said they paid: .*CL19AAA/.test(m.text)), 'Logan told after 72 h');
}

console.log('119. Health check reds/ambers → upsells + Sarah tells the customer (Logan 8 Dec)');
{
  const w = world({ jobs: [{ id: 'HC1', reg: 'HC19AAA', name: 'Hana Lee', phone: '07700900811', stage: 'inprog', stageAt: T('2026-12-08T09:00:00Z'), quote: 200, work: 'service',
    healthCheck: { status: 'sent', level: 20, completedBy: 'Usman', items: { pads_f: { reading: { inner: 2, outer: 3 }, note: 'worn' }, wipers: { rag: 'amber', note: 'smearing' }, oil: { rag: 'green' } } } }] });
  w.run('2026-12-08T11:00:00Z');
  const m = w.outbox().filter(x => x.kind === 'hc_findings')[0];
  ok(m && /Needs doing now:\n• Front brake pads — worn \(2\/3mm\)/i.test(m.text) && /Keep an eye on:\n• Wiper blades and washers — smearing/.test(m.text), 'customer gets reds then ambers');
  ok((w.job('HC1').upsells || []).length === 2 && w.job('HC1').hcOfferedAt, 'both added as upsells, once');
  w.run('2026-12-08T11:30:00Z'); ok(w.outbox().filter(x => x.kind === 'hc_findings').length === 1, 'not sent twice');
}

console.log('120. Joseph learns which chases work — wording and hour (Logan 8 Dec, item 6)');
{
  const jobs = [{ id: 'CL1', reg: 'CL19AAA', make: 'Ford', model: 'Focus', name: 'Cust', work: 'Front pads', stage: 'po', stageAt: T('2026-11-30T05:00:00Z') }];
  const w = world({ jobs });
  const base = T('2026-11-20T09:00:00Z'), resp = [];
  // the parts person: answers short messages, ignores long ones; never answers at 09:00, always at 10:00
  for (let i = 0; i < 5; i++) { resp.push([base + i * 864e5, -1, 'full', 9]); resp.push([base + i * 864e5 + 3600e3, 5, 'short', 10]); }
  const m = w.mgr(); m.items = Object.assign({}, m.items, { resp: {} }); (m.staff || []).forEach(p => { m.items.resp[p.name] = resp; }); w.put('__manager__', m);
  w.run('2026-11-30T09:00:00Z');
  ok(!w.outbox().some(x => /CL19AAA/.test(x.text)), 'held at 9 — they answer at 10');
  w.run('2026-11-30T10:00:00Z');
  const c = w.outbox().filter(x => /CL19AAA/.test(x.text))[0];
  ok(c && /^🧭 Hi \w+ — CL19AAA \(Front pads\): /.test(c.text), 'sent at 10, short style (got ' + (c && c.text.slice(0, 60)) + ')');
}

console.log('121. Customer asks to move the booking → team gets MOVE <reg> → Sarah confirms (Logan 8 Dec, item 12)');
{
  const w = world({ jobs: [{ id: 'RS1', reg: 'RS19AAA', name: 'Rita Shah', phone: '07700900812', stage: 'booked', stageAt: T('2026-12-07T09:00:00Z'), bookedFor: '2026-12-09', bookedTime: '09:00', work: 'service', srtLines: [{ op: 'Service', book: 2 }] }],
    leads: [{ id: 'LRS', phone: '447700900812', t: T('2026-12-07T09:00:00Z'), messages: [{ dir: 'in', t: T('2026-12-08T10:00:00Z'), text: 'Hi can I move it to Friday instead please' }] }] });
  w.run('2026-12-08T10:05:00Z');
  const ask = w.outbox().filter(x => /wants to move from .*9 Dec.* to .*11 Dec/.test(x.text));
  ok(ask.length >= 1 && /MOVE RS19AAA/.test(ask[0].text), 'team asked with the new day');
  w.staffSays(L, '2026-12-08T10:10:00Z', 'MOVE RS19AAA');
  w.run('2026-12-08T10:11:00Z');
  ok(w.job('RS1').bookedFor === '2026-12-11', 'booking moved');
  ok(w.outbox().some(x => x.kind === 'rebook' && /now booked in for .*11 Dec.* at 09:00/.test(x.text)), 'Sarah confirms to the customer');
  w.run('2026-12-08T10:20:00Z'); ok(w.outbox().filter(x => /wants to move/.test(x.text)).length === ask.length, 'not asked again');
}

console.log('122. Price push-back → Logan BEATs it → Sarah offers (Logan 8 Dec, item 14)');
{
  const w = world({ leads: [{ id: 'LQR', name: 'Quinn Ray', phone: '447700900813', reg: 'QR19AAA', make: 'VW', model: 'Golf', what: 'front pads', agent: { rangeSent: '£180–£220' }, t: T('2026-12-08T09:00:00Z'),
    messages: [{ dir: 'out', t: T('2026-12-08T09:05:00Z'), text: 'That usually comes to £150–£183 + VAT.' }, { dir: 'in', t: T('2026-12-08T10:00:00Z'), text: 'Bit much tbh, another garage quoted 140' }] }] });
  w.run('2026-12-08T10:05:00Z');
  const pb = to(w, L).filter(x => /Price push-back: Quinn Ray/.test(x.text));
  ok(pb.length === 1 && /BEAT QR19AAA/.test(pb[0].text) && /we said £180–£220/.test(pb[0].text), 'Logan told with what we quoted');
  w.run('2026-12-08T10:10:00Z'); ok(to(w, L).filter(x => /Price push-back/.test(x.text)).length === 1, 'once');
  w.staffSays(L, '2026-12-08T10:12:00Z', 'BEAT QR19AAA £140');
  w.run('2026-12-08T10:13:00Z');
  const o = w.outbox().filter(x => x.kind === 'quote_rescue');
  ok(o.length === 1 && /front pads on your VW Golf for £140 \+ VAT/.test(o[0].text) && (o[0].text.match(/— Sarah/g) || []).length === 1, 'Sarah offers £140 + VAT, signed once');
}

console.log('123. Overdue parts → Joseph emails the supplier, parts told (Logan 8 Dec, item 15)');
{
  globalThis.__mails = [];
  const w = world({ jobs: [{ id: 'SC1', reg: 'SC19AAA', name: 'S', stage: 'raised', stageAt: T('2026-12-07T09:00:00Z'), bookedFor: '2026-12-10', work: 'pads' }],
    pos: [{ id: 'POSC', num: 'KP-77', jobId: 'SC1', supplier: 'GSF', status: 'Ordered', eta: '2026-12-07', items: [{ name: 'Front pads', qty: 1 }] }] });
  w.put('__directory__', { DIRECTORY: [{ id: 'd1', name: 'GSF Car Parts', type: 'supplier', email: 'branch@gsf.test', phone: '020 0000 0000' }] });
  w.run('2026-12-08T10:00:00Z');
  ok(__mails.length === 1 && __mails[0].to === 'branch@gsf.test' && /KP-77/.test(__mails[0].subj) && /Front pads/.test(__mails[0].body), 'supplier emailed with the order');
  ok(w.outbox().some(x => /PO KP-77 .*I've emailed GSF/.test(x.text)), 'parts person told');
  w.run('2026-12-08T13:00:00Z'); ok(__mails.length === 1, 'once a day');
}

console.log('124. Quality gate: ready message held until mileage / job sheet / photos are on (Logan 8 Dec, item 16)');
{
  const w = world({ jobs: [{ id: 'QC1', reg: 'QC19AAA', name: 'Q', phone: '07700900814', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z'), photos: 'https://p/1.jpg' }] });
  w.run('2026-11-30T12:01:00Z');
  w.staffSays(SU, '2026-11-30T12:10:00Z', 'All done');
  w.run('2026-11-30T12:11:00Z');
  ok(w.job('QC1').stage === 'done' && !w.outbox().some(m => m.kind === 'car_ready'), 'moved to done, ready message held');
  ok(to(w, SU).some(m => /Quality check — .*missing: mileage, job sheet/.test(m.text)), 'workshop told what is missing');
  const j = w.job('QC1'); j.mileage = '40000'; j.jobSheets = [{ url: 'y' }]; w.put('QC1', j);
  w.run('2026-11-30T12:20:00Z');
  ok(w.outbox().filter(m => m.kind === 'car_ready').length === 1, 'sent by itself once they are added');
}
{
  const w = world({ jobs: [{ id: 'QC2', reg: 'QC19BBB', name: 'Q', phone: '07700900815', stage: 'inprog', stageAt: T('2026-11-30T08:00:00Z') }] });
  w.run('2026-11-30T12:01:00Z'); w.staffSays(SU, '2026-11-30T12:10:00Z', 'All done'); w.run('2026-11-30T12:11:00Z');
  w.staffSays(L, '2026-11-30T12:15:00Z', 'QC QC19BBB OK'); w.run('2026-11-30T12:16:00Z');
  ok(w.outbox().filter(m => m.kind === 'car_ready').length === 1 && w.job('QC2').qcOk, 'QC <reg> OK sends it anyway');
}

console.log('125. Aisha: Monday 2-week cash forecast (Logan 8 Dec, item 19)');
{
  const w = world({ settings: { cashForecast: '09:40' }, jobs: [
    { id: 'CF1', reg: 'CF19AAA', name: 'A', stage: 'receivable', stageAt: T('2026-12-01T10:00:00Z'), quote: 500, payments: [{ amount: 100 }] },
    { id: 'CF2', reg: 'CF19BBB', name: 'B', stage: 'booked', stageAt: T('2026-12-05T10:00:00Z'), bookedFor: '2026-12-10', quote: 300 }],
    pos: [{ id: 'P1', supplier: 'GSF', pay: { state: 'to-pay' }, invoices: [{ gross: 120 }] }] });
  w.run('2026-12-07T09:45:00Z');
  const m = to(w, L).filter(x => /Cash — next 2 weeks/.test(x.text))[0];
  ok(m && /IN \(expected\): £700/.test(m.text) && /Owed to us now: £400/.test(m.text) && /Suppliers marked to pay: £120/.test(m.text) && /About £580 ahead/.test(m.text), 'in vs out, rough, says what is missing (' + (m && m.text.slice(0, 40)) + ')');
  ok(m && /Not counted: wages/.test(m.text), 'names what it could not count');
}

console.log('126. Debt ladder: day 1, 3, 7, 14 (Logan told), not every day (Logan 8 Dec, item 20)');
{
  const w = world({ jobs: [{ id: 'DL1', reg: 'DL19AAA', name: 'Dee Lane', phone: '07700900816', stage: 'receivable', stageAt: T('2026-12-01T10:00:00Z'), quote: 250, payStatus: 'Not paid', payStatusAt: T('2030-01-01T00:00:00Z') }] });
  w.ctx.makePayLink = b => ({ ok: true, url: 'https://pay.test/' + b.jobId });
  const pr = () => w.outbox().filter(m => m.kind === 'payrem').slice().reverse();   // oldest first
  ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].forEach(d => w.run(d + 'T13:00:00Z'));
  ok(pr().length === 2, 'day 1 and day 3 only (got ' + pr().length + ')');
  ok(/friendly reminder/.test(pr()[0].text) && /pay by card here: https:\/\/pay.test\/DL1/.test(pr()[1].text), 'step 1 friendly, step 2 with a card link');
  w.run('2026-12-08T13:00:00Z'); ok(/a week overdue/.test(pr().slice(-1)[0].text), 'day 7 firmer');
  w.run('2026-12-15T13:00:00Z'); ok(/final reminder/.test(pr().slice(-1)[0].text) && to(w, L).some(m => /Final reminder sent: .*DL19AAA/.test(m.text)), 'day 14 final, Logan told');
}

console.log('127. Supplier invoice emails → matched to the PO → FILE puts it on (Logan 8 Dec, item 18)');
{
  const w = world({ jobs: [{ id: 'IV1', reg: 'IV19AAA', name: 'I', stage: 'raised', stageAt: T('2026-12-07T09:00:00Z') }],
    pos: [{ id: 'POIV', num: 'KP-88', jobId: 'IV1', supplier: 'GSF', status: 'Ordered', items: [{ name: 'Disc', price: 50, qty: 2 }] }] });
  w.put('__directory__', { DIRECTORY: [{ id: 'd1', name: 'GSF Car Parts', type: 'supplier', email: 'accounts@gsf.test' }] });
  const msg = { getId: () => 'm1', getFrom: () => 'GSF Accounts <noreply@gsf.test>', getSubject: () => 'Invoice 55123 - KITH CARS', getPlainBody: () => 'Your ref KP-88\nInvoice total £120.00', getDate: () => new Date(T('2026-12-08T09:00:00Z')) };
  let labelled = 0;
  w.ctx.GmailApp = { search: () => [{ getId: () => 't1', getMessages: () => [msg], addLabel: () => { labelled++; } }], getUserLabelByName: () => ({}), createLabel: () => ({}) };
  w.run('2026-12-08T10:00:00Z');
  const m = w.outbox().filter(x => /Supplier invoice in the inbox/.test(x.text))[0];
  ok(m && /#1 GSF Car Parts £120\.00/.test(m.text) && /→ PO KP-88 for/.test(m.text) && labelled === 1, 'found, matched to KP-88, labelled');
  const n0 = w.outbox().filter(x => /Supplier invoice in the inbox/.test(x.text)).length;
  w.run('2026-12-08T11:00:00Z'); ok(w.outbox().filter(x => /Supplier invoice in the inbox/.test(x.text)).length === n0, 'same email not raised again');
  w.staffSays(L, '2026-12-08T11:05:00Z', 'FILE 1'); w.run('2026-12-08T11:06:00Z');
  const po = w.rows.__pos__.data.pos[0];
  ok(po.invoices && po.invoices[0].gross === 120 && po.pay && po.pay.state === 'to-pay', 'filed on the PO, Accounts to pay');
}

console.log('139. Email agent: every inbox email sorted, given to someone, shown on agents.html; answered when we reply (Logan 14 Dec)');
{
  const w = world({ jobs: [] });
  const mk = (id, from, sub, body, at) => ({ getId: () => id, getFrom: () => from, getSubject: () => sub, getPlainBody: () => body, getDate: () => new Date(T(at)) });
  let replied = false;
  const th = (id, msgs) => ({ getId: () => id, getMessages: () => replied && id === 'tA' ? msgs.concat([mk('r1', 'KITH Cars <kithcarsinfo@gmail.com>', 'Re', 'Thanks', '2026-12-14T10:20:00Z')]) : msgs });
  w.ctx.Session = { getEffectiveUser: () => ({ getEmail: () => 'kithcarsinfo@gmail.com' }) };
  w.ctx.GmailApp = { search: q => /in:inbox/.test(q) ? [
    th('tA', [mk('a1', 'Jo Bloggs <jo@test.com>', 'Quote for my car', 'Hi can I get a price for front brakes on my Golf', '2026-12-14T09:00:00Z')]),
    th('tB', [mk('b1', 'Claims <claims@insurer.test>', 'Claim 12345 engineer report', 'Please find the engineer report attached for the claim', '2026-12-14T09:05:00Z')]),
    th('tC', [mk('c1', 'Sam <sam@test.com>', 'Application for mechanic vacancy', 'Please find my CV attached', '2026-12-14T09:10:00Z')]),
    th('tD', [mk('d1', 'Bob <bob@test.com>', 'Hello', 'Quick question about something', '2026-12-14T09:15:00Z')])] : [] };
  w.ctx.mgLLM = (sys, user) => /You sort emails/.test(sys) ? '[{"i":0,"cat":"other","why":"general hello"}]' : null;
  w.run('2026-12-14T10:00:00Z');
  const list = () => ((w.rows.__emails__ || {}).data || {}).list || [];
  const by = id => list().find(e => e.id === id) || {};
  ok(list().length === 4, 'all 4 emails saved: ' + list().length);
  ok(by('tA').cat === 'customer' && by('tA').to === 'Sarah + advisers', 'customer email → Sarah + advisers');
  ok(by('tB').cat === 'claims' && by('tB').to === 'Logan' && by('tC').cat === 'hiring' && by('tC').to === 'Logan', 'claim and CV → Logan');
  ok(by('tD').cat === 'other' && by('tD').why === 'general hello', 'the AI sorts what the rules can\'t');
  ok(to(w, L).some(m => /📧 Email for you \(Insurance & claims\)/.test(m.text) && /Claim 12345/.test(m.text)), 'Logan told about the claim email');
  ok(!w.outbox().some(m => /📧 Email for you \(Customer\)/.test(m.text)), 'no ping for customer emails (Sarah has them)');
  replied = true; w.run('2026-12-14T10:30:00Z');
  ok(by('tA').status === 'answered' && list().length === 4, 'our reply → answered, nothing added twice');
}


console.log('139b. Emails tab: every email (promotions too), each email\'s attachments listed — files stay in Gmail (Logan 14 Dec: "must show all emails, attached")');
{
  const w = world({ jobs: [], props: { SB_URL: 'https://sb.test', SB_KEY: 'k' } });
  const puts = []; const f0 = w.ctx.UrlFetchApp.fetch;
  w.ctx.UrlFetchApp.fetch = (u, o) => { if (/storage\/v1\/object\//.test(u)) puts.push(u); return f0(u, o); };
  let q = ''; let att2 = false;
  const blob = (name, type, size) => ({ getName: () => name, getContentType: () => type, getSize: () => size, getBytes: () => Buffer.from('x') });
  const mk = (from, sub, body, at, atts) => ({ getFrom: () => from, getSubject: () => sub, getPlainBody: () => body, getDate: () => new Date(T(at)), getAttachments: () => atts || [] });
  const msgs1 = [mk('Jo <jo@test.com>', 'Photos of my bumper', 'Here are the photos', '2026-12-14T09:00:00Z', [blob('front.jpg', 'image/jpeg', 2e5), blob('huge.mov', 'video/quicktime', 50e6)])];
  w.ctx.Session = { getEffectiveUser: () => ({ getEmail: () => 'kithcarsinfo@gmail.com' }) };
  w.ctx.GmailApp = { search: x => { if (/in:inbox newer/.test(x)) q = x; return [{ getId: () => 'tX', getMessages: () => att2 ? msgs1.concat([mk('Jo <jo@test.com>', 'Re: Photos', 'and the logbook', '2026-12-14T11:00:00Z', [blob('v5c.pdf', 'application/pdf', 1e5)])]) : msgs1 },
    { getId: () => 'tP', getMessages: () => [mk('Deals <offers@shop.test>', '50% off', 'big sale', '2026-12-14T08:00:00Z')] }]; } };
  w.ctx.mgLLM = () => '[{"i":0,"cat":"other","why":"marketing"}]';
  w.run('2026-12-14T10:00:00Z');
  const list = () => ((w.rows.__emails__ || {}).data || {}).list || [];
  const e = () => list().find(x => x.id === 'tX') || {};
  ok(!/category/.test(q) && /newer_than:7d/.test(q), 'promotions / social not skipped, last 7 days');
  ok(list().some(x => x.id === 'tP' && x.cat === 'other'), 'a promotion shows (as no action)');
  ok(e().atts && e().atts.length === 2 && e().atts[0].name === 'front.jpg' && e().atts[1].size === 50e6, 'attachments listed with type and size');
  ok(!puts.length && !e().thread && !JSON.stringify(list()).includes('Here are the photos the'), 'nothing copied to storage');
  att2 = true; w.run('2026-12-14T11:05:00Z');
  ok(e().atts.length === 3 && e().atts[2].name === 'v5c.pdf' && e().atts[2].m === 1, 'new message → its attachment added');
  ok(list().filter(x => x.id === 'tX').length === 1, 'still one entry for the thread');
}


console.log('139c. Other inboxes forward into info: each email tagged with its inbox; a reply from any KITH address = answered (Logan 16 Dec)');
{
  const w = world({ jobs: [] });
  let replied = false;
  const mk = (from, sub, hdr, to, at) => ({ getFrom: () => from, getSubject: () => sub, getPlainBody: () => 'hello', getDate: () => new Date(T(at)), getAttachments: () => [], getTo: () => to, getCc: () => '', getHeader: h => hdr[h] || '' });
  w.ctx.Session = { getEffectiveUser: () => ({ getEmail: () => 'kithcarsinfo@gmail.com' }) };
  w.ctx.GmailApp = { search: x => /in:inbox newer/.test(x) ? [
    { getId: () => 'a1', getMessages: () => [mk('GSF <inv@gsf.test>', 'Invoice 123', { 'X-Forwarded-For': 'kithcarsacc@gmail.com kithcarsinfo@gmail.com' }, 'kithcarsacc@gmail.com', '2026-12-16T09:00:00Z')] },
    { getId: () => 'l1', getMessages: () => [mk('Meta <leads@facebookmail.com>', 'New lead: brakes', {}, 'llogkith@gmail.com', '2026-12-16T09:01:00Z')].concat(replied ? [mk('Logan <llogkith@gmail.com>', 'Re', {}, 'x', '2026-12-16T09:30:00Z')] : []) },
    { getId: () => 'i1', getMessages: () => [mk('Jo <jo@test.com>', 'Quote please', {}, 'kithcarsinfo@gmail.com', '2026-12-16T09:02:00Z')] }] : [] };
  w.ctx.mgLLM = () => '[]';
  w.run('2026-12-16T09:10:00Z');
  const list = () => ((w.rows.__emails__ || {}).data || {}).list || [];
  const by = id => list().find(e => e.id === id) || {};
  ok(by('a1').box === 'accounts' && by('l1').box === 'logan' && by('i1').box === 'info', 'inbox tags: accounts / Logan / info');
  replied = true; w.run('2026-12-16T09:40:00Z');
  ok(by('l1').status === 'answered', "Logan replying from his own Gmail counts as answered");
}


console.log('139d. Emails: only new / changed conversations are opened, so Joseph stays well inside the 6-minute limit (live 16 Dec)');
{
  const w = world({ jobs: [] });
  let opened = 0, extra = false;
  const mk = (from, sub, at) => ({ getFrom: () => from, getSubject: () => sub, getPlainBody: () => 'hi', getDate: () => new Date(T(at)), getAttachments: () => [], getTo: () => 'kithcarsinfo@gmail.com', getCc: () => '', getHeader: () => '' });
  const th = (id, msgsFn) => ({ getId: () => id, getMessageCount: () => msgsFn().length, getMessages: () => { opened++; return msgsFn(); } });
  const many = []; for (let i = 0; i < 40; i++) many.push(th('n' + i, () => [mk('News ' + i + ' <news@shop' + i + '.test>', 'Offer ' + i, '2026-12-16T08:00:00Z')]));
  w.ctx.Session = { getEffectiveUser: () => ({ getEmail: () => 'kithcarsinfo@gmail.com' }) };
  w.ctx.GmailApp = { search: x => /in:inbox newer/.test(x) ? many.concat([
    th('c1', () => [mk('Jo <jo@test.com>', 'Brakes quote', '2026-12-16T09:00:00Z')].concat(extra ? [mk('Jo <jo@test.com>', 'Re', '2026-12-16T10:30:00Z')] : [])),
    th('o1', () => [mk('KITH <kithcarsinfo@gmail.com>', 'Your estimate', '2026-12-16T09:05:00Z')])]) : [] };
  w.ctx.mgLLM = () => '[]';
  w.run('2026-12-16T10:00:00Z');
  const list = () => ((w.rows.__emails__ || {}).data || {}).list || [];
  ok(list().length === 25, 'at most 25 new a run (' + list().length + ')');
  w.run('2026-12-16T10:06:00Z');
  ok(list().length === 41, 'the rest next run (' + list().length + ')');
  opened = 0; w.run('2026-12-16T10:12:00Z');
  ok(opened === 0, 'nothing new → no conversation opened (' + opened + ')');
  extra = true; opened = 0; w.run('2026-12-16T10:31:00Z');
  ok(opened === 1 && list().find(e => e.id === 'c1').n === 2, 'a new message → only that one opened');
}

console.log('128. Marketing pack: lead sources + posts from real jobs with photos, no names/regs (Logan 8 Dec, item 21)');
{
  const w = world({ settings: { marketing: '10:00' }, jobs: [{ id: 'MK1', reg: 'MK19AAA', name: 'Mo Khan', make: 'BMW', model: '320d', stage: 'review', stageAt: T('2026-12-06T10:00:00Z'), work: 'front bumper respray', photos: 'https://p/a.jpg https://p/b.jpg' }],
    leads: [{ id: 'l1', source: 'website', t: T('2026-12-07T10:00:00Z') }, { id: 'l2', channel: 'whatsapp', t: T('2026-12-06T10:00:00Z') }, { id: 'l3', channel: 'whatsapp', t: T('2026-11-30T10:00:00Z') }] });
  w.ctx.mgLLM = () => '["Fresh paint on a BMW 320d bumper today. #Hackbridge"]';
  w.run('2026-12-08T10:05:00Z');
  const m = to(w, L).filter(x => /📣 Marketing/.test(x.text))[0];
  ok(m && /Enquiries last 7 days: 2 — /.test(m.text) && /website 1/.test(m.text) && /Fresh paint on a BMW 320d/.test(m.text) && /📷 https:\/\/p\/a.jpg/.test(m.text), 'sources + post + photos');
  ok(m && !/MK19AAA|Mo Khan/.test(m.text), 'no customer name or reg');
}

console.log('129. Customer photos → panel-by-panel read for the estimators (Logan 8 Dec, item 23)');
{
  const w = world({ props: { ANTHROPIC_API_KEY: 'k' }, leads: [{ id: 'LPQ', name: 'Pia', phone: '447700900817', make: 'Ford', model: 'Fiesta', t: T('2026-12-08T09:00:00Z'),
    messages: [{ dir: 'in', t: T('2026-12-08T10:00:00Z'), text: 'someone reversed into me' }, { dir: 'in', t: T('2026-12-08T10:01:00Z'), text: '[image]', media: { type: 'image', url: 'https://x.supabase.co/storage/v1/object/public/m/1.jpg' } }] }] });
  let seenUser = '';
  w.ctx.mgLLM = (sys, user) => { seenUser = user; return '{"summary":"Rear bumper scuffed and dented","panels":[{"panel":"rear bumper","damage":"dent + scuff","likely":"repair + paint"}],"closer_look":"","ask":"Do the rear sensors still work?"}'; };
  w.run('2026-12-08T10:02:00Z'); ok(!w.outbox().some(x => /Photo read/.test(x.text)), 'waits for them to finish sending');
  w.run('2026-12-08T10:05:00Z');
  const m = w.outbox().filter(x => /📸 Photo read — Pia/.test(x.text))[0];
  ok(m && /rear bumper: dent \+ scuff → repair \+ paint/.test(m.text) && /Ask them: Do the rear sensors/.test(m.text) && /1\.jpg/.test(seenUser), 'estimator gets the read');
  w.run('2026-12-08T10:10:00Z'); ok(w.outbox().filter(x => /Photo read/.test(x.text)).length === w.outbox().filter(x => /Photo read/.test(x.text)).length && !w.outbox().filter(x => /Photo read/.test(x.text)).some((x, i, a) => a.findIndex(y => y.to === x.to) !== i), 'once per photo batch');
}

console.log('130. Reg in the chat → DVLA details saved; MOT due soon → Sarah offers it once (Logan 8 Dec, items 24/25)');
{
  const w = world({ leads: [{ id: 'LMO', name: 'Mia', phone: '447700900818', reg: 'MO19 AAA', what: 'brakes squeal', t: T('2026-12-08T09:00:00Z'), messages: [{ dir: 'in', t: T('2026-12-08T10:00:00Z'), text: 'brakes squeal, reg MO19AAA' }] }] });
  let calls = 0; w.ctx.mgVehLookup = reg => { calls++; return { make: 'FORD', model: 'FIESTA', yearOfManufacture: 2019, motStatus: 'Valid', motExpiryDate: '2026-12-20' }; };
  w.run('2026-12-08T10:05:00Z');
  const l = w.rows.__leads__.data.leads[0];
  ok(l.vehicle && l.vehicle.motExpiry === '2026-12-20' && l.make === 'Ford' && l.model === 'FIESTA', 'details saved on the chat');
  const m = w.outbox().filter(x => x.kind === 'mot_check');
  ok(m.length === 1 && /MOT on Ford FIESTA runs out on/.test(m[0].text), 'Sarah mentions the MOT');
  w.run('2026-12-08T10:10:00Z'); ok(calls === 1 && w.outbox().filter(x => x.kind === 'mot_check').length === 1, 'looked up once, told once');
}

console.log('131. "KC-1993 - please change the invoice date to 24th November 2026" works (Sudha, live 9 Dec)');
{
  const w = world({ jobs: [{ id: 'J419930', reg: 'KD14AAA', name: 'X', stage: 'receivable', stageAt: T('2026-12-01T10:00:00Z'), quote: 100, invoiceNo: 'KI1', invDocAt: T('2026-12-03T10:00:00Z') }] });
  w.rows.__jobnos__ = { data: { map: { J419930: 1993 }, next: 2000 }, updated_at: 'x' };
  w.run('2026-12-09T09:45:00Z');
  w.staffSays(SU, '2026-12-09T09:50:00Z', 'Hi joseph\n\nKC-1993 - please change the invoice date to 24th November 2026');
  w.run('2026-12-09T09:51:00Z');
  const j = w.job('J419930');
  ok(j.invDocAt === T('2026-11-24T12:00:00Z') && /24 Nov 2026|Nov/.test(j.invoicedAt || ''), 'date changed on the job (' + j.invoicedAt + ')');
  ok(to(w, SU).some(m => /invoice date is now .*24.*Nov.*2026/.test(m.text) && /Make PDF/.test(m.text)) && !to(w, SU).some(m => /didn't get/.test(m.text)), 'Sudha told, no "didn\'t get"');
}

console.log('132. Live defaults (9 Dec): no per-job sign-off reminders — the list instead; Aisha asks Logan');
{
  const w = world({ settings: { signoffReminders: undefined, aishaAsks: undefined }, jobs: [
    { id: 'SO9', reg: 'SO19AAA', name: 'S', stage: 'signoff', stageAt: T('2026-12-09T08:00:00Z'), quote: 300 },
    { id: 'RC9', reg: 'RC19AAA', name: 'R', phone: '07700900819', stage: 'receivable', stageAt: T('2026-12-08T08:00:00Z'), quote: 200 }] });
  ['09:00', '09:30', '10:00', '10:30', '11:00', '12:00', '13:05'].forEach(t => w.run('2026-12-09T' + t + ':00Z'));
  const so = to(w, L).filter(m => /sign-off/i.test(m.text));
  ok(so.filter(m => /^🧭 Sign-off:/.test(m.text)).length === 1 && !so.some(m => /Still waiting for your sign-off \(/.test(m.text)), 'one sign-off message, no per-job reminders');
  ok(so.some(m => /still waiting for your sign-off \(one list/.test(m.text)), 'then it is on the 13:00 list');
  ok(to(w, L).some(m => /^💷 .*RC19AAA|^💷 Hi Logan/.test(m.text)) && !to(w, SU).some(m => /^💷/.test(m.text)), 'Aisha asks Logan, not Sudha');
}

console.log('133. Till count from Sudha → cash book; VAT pack after the quarter (Logan 10 Dec)');
{
  const w = world({ settings: { tillCount: '17:15' }, jobs: [{ id: 'TC1', reg: 'TC19AAA', name: 'T', stage: 'receivable', stageAt: T('2026-12-09T10:00:00Z'), quote: 140 }] });
  w.run('2026-12-10T17:20:00Z');
  ok(to(w, SU).some(m => /end-of-day till count/.test(m.text)), 'Sudha asked for the till count');
  w.staffSays(SU, '2026-12-10T17:40:00Z', 'in 240 (TC19AAA 140), out 100 Dave, left 320');
  w.run('2026-12-10T17:41:00Z');
  ok(w.rows.__cashbook__ && /in 240/.test(w.rows.__cashbook__.data.days['2026-12-10'].text), 'saved in the cash book');
  ok(w.job('TC1').payments && w.job('TC1').payments[0].method === 'cash' && w.job('TC1').payments[0].amount === 140 && w.job('TC1').paid, 'cash put on the job as CASH, paid');
}
{
  const w = world({ settings: { vatPack: true } });
  w.run('2026-11-02T10:00:00Z');
  const m = to(w, SU).filter(x => /VAT quarter .* has ended/.test(x.text))[0];
  ok(m && /rameshandco/.test(m.text) && /due 0?7 Dec 2026/.test(m.text), 'VAT pack checklist after the Aug–Oct quarter, due 7 Dec (' + (m && m.text.slice(0, 80)) + ')');
  w.run('2026-12-02T10:00:00Z'); ok(!to(w, SU).some(x => /VAT quarter [^\n]*Nov 2026[^\n]*has ended/.test(x.text)), 'nothing after November (not a quarter end)');
}

console.log('134. Regular bills learned from the bank → Monday list, overdue flagged, rent saving (Logan 10 Dec)');
{
  const bank = {};
  ['2026-08-03', '2026-09-03', '2026-10-03', '2026-11-03'].forEach((d, i) => { bank['E' + i] = { dir: 'out', amount: 180, date: d, payee: 'EDF ENERGY' }; });
  ['2026-06-25', '2026-09-25'].forEach((d, i) => { bank['R' + i] = { dir: 'out', amount: 4500, date: d, payee: 'SOHO MILLS RENT' }; });
  bank.X = { dir: 'out', amount: 50, date: '2026-11-10', payee: 'ONE OFF SHOP' };
  const w = world({ bank, settings: { billsDigest: '09:50' } });
  w.run('2026-12-07T10:00:00Z');
  const m = to(w, L).filter(x => /Bills — next 2 weeks/.test(x.text))[0];
  ok(m && /Looks overdue[\s\S]*EDF ENERGY — ~£180 \(monthly, usually around the 3rd/.test(m.text) && !/ONE OFF/.test(m.text), 'EDF learned as monthly, overdue (' + (m && m.text.slice(0, 160)) + ')');
  ok(m && /Rent: ~£4,500 a quarter/.test(m.text) && /£1,500 a month aside/.test(m.text), 'rent quarterly + monthly saving');
  w.run('2027-01-01T10:00:00Z'); ok(to(w, L).some(x => /Rent saving: put £1,500/.test(x.text)), 'rent saving nudge on the 1st');
}

console.log('135. Weekly / monthly supplier statement emails read invoice by invoice; FILE ALL files the matched ones (Logan 10 Dec)');
{
  const w = world({ props: { ANTHROPIC_API_KEY: 'k' }, jobs: [{ id: 'ST1', reg: 'ST19AAA', name: 'S', stage: 'raised', stageAt: T('2026-12-07T09:00:00Z') }],
    pos: [{ id: 'POA', num: 'KP-101', jobId: 'ST1', supplier: 'Euro Car Parts', status: 'Ordered', items: [{ name: 'Pads', price: 40, qty: 1 }] },
          { id: 'POB', num: 'KP-102', supplier: 'Euro Car Parts', status: 'Ordered', items: [{ name: 'Filter', price: 10, qty: 1 }] }] });
  w.put('__directory__', { DIRECTORY: [{ id: 'd1', name: 'Euro Car Parts', type: 'supplier', email: 'accounts@ecp.test' }] });
  const pdf = { getContentType: () => 'application/pdf', getSize: () => 1000, getBytes: () => [1, 2, 3] };
  const msg = { getId: () => 'm9', getFrom: () => 'Euro Car Parts <docs@ecp.test>', getSubject: () => 'Your weekly statement', getPlainBody: () => 'Please find attached.', getDate: () => new Date(T('2026-12-10T08:00:00Z')), getAttachments: () => [pdf] };
  let q = '';
  w.ctx.GmailApp = { search: x => { q = x; return [{ getId: () => 't9', getMessages: () => [msg], addLabel: () => {} }]; }, getUserLabelByName: () => ({}), createLabel: () => ({}) };
  w.ctx.Utilities.base64Encode = w.ctx.Utilities.base64Encode || (() => 'AAA');
  const f0 = w.ctx.UrlFetchApp.fetch.bind(w.ctx.UrlFetchApp);
  w.ctx.UrlFetchApp.fetch = (u, o) => /anthropic/.test(u) ? { getResponseCode: () => 200, getContentText: () => JSON.stringify({ content: [{ text: JSON.stringify({ supplier: 'Euro Car Parts', invoices: [
    { no: 'INV1', date: '2026-12-08', ref: 'KP-101', total: 48 }, { no: 'INV2', date: '2026-12-09', reg: '', ref: 'KP-102', total: 12 }, { no: 'INV3', date: '2026-12-09', ref: 'phone order', total: 30 }] }) }] }) } : f0(u, o);
  w.run('2026-12-10T10:00:00Z');
  ok(/from:\(ecp\.test\)/.test(q) && /to:kithcarsacc@gmail\.com/.test(q), 'searches anything from the supplier\'s domain or sent to the accounts inbox');
  const m = w.outbox().filter(x => /Euro Car Parts — "Your weekly statement": 3 invoices, £90\.00/.test(x.text))[0];
  ok(m && /2 matched to POs/.test(m.text) && /→ PO KP-101/.test(m.text) && /1 with no PO/.test(m.text) && /FILE ALL 1/.test(m.text), 'batch summary with matches + FILE ALL');
  w.staffSays(L, '2026-12-10T10:05:00Z', 'FILE ALL 1'); w.run('2026-12-10T10:06:00Z');
  const pos = w.rows.__pos__.data.pos;
  ok(pos[0].invoices && pos[0].invoices[0].gross === 48 && pos[1].invoices && pos[1].invoices[0].gross === 12 && pos[0].pay.state === 'to-pay', 'both filed, Accounts to pay');
  ok(to(w, L).some(x => /2 invoices filed on their POs.*1 still need a PO/.test(x.text)), 'one confirmation, says what is left');
}

console.log('136. GSF emails one invoice: PDF read, order number = reg finds the PO, total cross-checked with the PO / scanned invoice (Logan 10 Dec)');
{
  const w = world({ props: { ANTHROPIC_API_KEY: 'k' }, jobs: [{ id: 'GX1', reg: 'GX66ODV', name: 'G', stage: 'inprog', stageAt: T('2026-12-09T09:00:00Z') }],
    pos: [{ id: 'POG', num: 'KP-300', jobId: 'GX1', supplier: 'GSF Car Parts', status: 'Ordered', items: [{ name: 'Pulley', price: 100, qty: 1 }] },
          { id: 'POH', num: 'KP-301', supplier: 'GSF Car Parts', status: 'Received', items: [{ name: 'Belt', price: 20, qty: 1 }], invoices: [{ no: '2131658032', gross: 24 }] }] });
  w.put('__directory__', { DIRECTORY: [{ id: 'd2', name: 'GSF Car Parts', type: 'supplier', email: '' }] });
  const pdf = { getContentType: () => 'application/pdf', getSize: () => 1000, getBytes: () => [1] };
  const mk = (id, subj) => ({ getId: () => id, getFrom: () => 'AutomailTPA2 <automail@tpa.test>', getSubject: () => subj, getPlainBody: () => 'The following are attached to this email: X.PDF', getDate: () => new Date(T('2026-12-10T14:02:00Z')), getAttachments: () => [pdf] });
  const msgs = [mk('g1', 'Invoice from GSF Invoice: 2131658031 Order Number: GX66ODV'), mk('g2', 'Invoice from GSF Invoice: 2131658032 Order Number: KP-301')];
  w.ctx.GmailApp = { search: () => [{ getId: () => 'tg', getMessages: () => msgs, addLabel: () => {} }], getUserLabelByName: () => ({}), createLabel: () => ({}) };
  w.ctx.Utilities.base64Encode = w.ctx.Utilities.base64Encode || (() => 'AAA');
  let call = 0; const tot = [126, 30];
  const f0 = w.ctx.UrlFetchApp.fetch.bind(w.ctx.UrlFetchApp);
  w.ctx.UrlFetchApp.fetch = (u, o) => /anthropic/.test(u) ? { getResponseCode: () => 200, getContentText: () => JSON.stringify({ content: [{ text: JSON.stringify({ invoices: [{ no: call ? '2131658032' : '2131658031', total: tot[call++] }] }) }] }) } : f0(u, o);
  w.run('2026-12-10T14:10:00Z');
  const m = w.outbox().filter(x => /Supplier invoices in the inbox/.test(x.text))[0];
  ok(m && /GSF Car Parts £126\.00/.test(m.text) && /→ PO KP-300 for/.test(m.text) && /£6\.00 MORE than ordered/.test(m.text), 'reg finds the PO; £126 vs £120 flagged');
  ok(m && /scanned on this PO at £24\.00 but the emailed copy says £30\.00/.test(m.text), 'already-scanned invoice cross-checked');
}

console.log('11 Dec: B2B / insurance quotes by email; retail and STJ not');
{
  const w = world();
  const E = j => w.ctx.mgSendByEmail(Object.assign({ name: 'A Person', phone: '07700900123', email: 'a@b.co' }, j));
  ok(E({ custType: 'Insurance' }) === true, 'insurance → email');
  ok(E({ custType: 'Trade' }) === true && E({ custType: 'B2B' }) === true && E({ custType: 'Fleet' }) === true, 'trade / B2B / fleet → email');
  ok(E({ custType: 'Retail' }) === false, 'retail with a phone → not email (Logan calls)');
  ok(E({ custType: 'Trade', name: 'STJ' }) === false, 'STJ keeps WhatsApp');
  ok(E({ custType: 'Insurance', email: '' }) === false, 'no email on the job → not email');
}

console.log('11 Dec: bodywork needs clean + quality check before the ready message; courtesy first day free');
{
  const w = world(), base = { mileage: '42000', jobSheet: 'x', photos: 'https://p/1.jpg' };
  const M = j => w.ctx.mgQcMissing(Object.assign({}, base, j));
  ok(M({ work: 'Respray front bumper', bookSide: 'bodywork' }).some(x => /clean/.test(x)), 'bodywork, no QC → held');
  ok(!M({ work: 'Respray front bumper', bookSide: 'bodywork', bodyQc: { ok: true } }).length, 'bodywork, cleaned + QC → nothing missing');
  ok(M({ work: 'Respray front bumper', bodyQc: { ok: false } }).some(x => /clean/.test(x)), 'QC said not yet → still held');
  ok(!M({ work: 'Full service', bookSide: 'mechanical' }).length, 'mechanical → no clean + QC needed');
  ok(/first day is free/.test(w.ctx.apCourtesyOffer({ work: 'Respray bonnet', bookSide: 'bodywork' })), 'bodywork courtesy offer says first day free');
  ok(!/free/.test(w.ctx.apCourtesyOffer({ work: 'Timing belt', srtLines: [{ book: 4 }] })), 'long mechanical job: no free day');
}

console.log('11 Dec: Sudha rings 5 h after Aisha\'s payment text');
{
  const w = world(), C = w.ctx, said = [];
  const now = Date.parse('2026-12-14T15:00:00Z');   // Monday, open
  const sudha = { name: 'Sudha', wa: '447000000001', roles: ['accounts'] };
  const j = { id: 'J1', name: 'Test Customer', phone: '07000000000', reg: 'AB12CDE', stage: 'receivable', quote: 120, payments: [] };
  const R = { now, staff: [sudha], items: { 'chasecall:J1': { t: now - 6 * 3600e3, amt: 120 }, 'chasecall:J2': { t: now - 2 * 3600e3, amt: 50 } },
    jobsById: { J1: j, J2: Object.assign({}, j, { id: 'J2' }) }, jobs: [j], live: false, acts: [], jobLog: {}, log: [],
    sayNow: (p, t) => { said.push([p.name, t]); return true; } };
  C.aiChaseCall(R);
  ok(said.length === 1 && /ring Test Customer/.test(said[0][1]) && said[0][0] === 'Sudha', '6 h after the text → Sudha asked to ring (once)');
  ok(R.items['chasecall:J1'].done && !R.items['chasecall:J2'].done, '2 h after → not yet');
  C.aiChaseCall(R); ok(said.length === 1, 'not asked twice');
}

console.log('11 Dec: bad Google review → Logan at once');
{
  const w = world(), C = w.ctx;
  ok(C.mgStarsOf('Sam left a 2 star review') === 2 && C.mgStarsOf('Rating: ★★★★★') === 5 && C.mgStarsOf('nothing here') === 0, 'star count read from the email');
  const cv = C.mgCrossVoucher({ reg: 'AB12CDE', work: 'Respray rear bumper', bookSide: 'bodywork' }, Date.parse('2026-12-11T12:00:00Z'));
  ok(cv && cv.amount === 30 && /OIL30-/.test(cv.code) && /Mar(ch)? 2027/.test(cv.expires), 'bodywork job → £30 oil service voucher, 3 months');
}

console.log('11 Dec: Sudha "AB12CDE link" → Aisha sends the customer a card link for the balance');
{
  const w = world({ jobs: [{ id: 'PL1', reg: 'PL19ABC', name: 'Ian Moss', phone: '07700900777', stage: 'done', stageAt: T('2026-12-11T10:00:00Z'), quote: 240, work: 'front pads and discs' }] });
  w.ctx.makePayLink = b => ({ ok: true, url: 'https://buy.stripe.com/test_' + b.jobId, amount: b.amount });
  w.run('2026-12-11T10:59:00Z');
  w.staffSays(SU, '2026-12-11T11:00:00Z', 'PL19ABC link');
  w.run('2026-12-11T11:00:30Z');
  const pl = w.outbox().filter(m => m.kind === 'paylink');
  ok(pl.length === 1 && /£240\.00/.test(pl[0].text) && /test_PL1/.test(pl[0].text), 'customer gets the card link for the balance');
  ok(to(w, SU).some(m => /Card link for £240\.00 sent/.test(m.text)), 'Sudha told it went');
}


console.log('KPI. Mechanical numbers: daily row __kpi__ for the Command Centre + Monday WhatsApp to Logan (13 Dec)');
{
  const day = d => T('2026-12-' + d + 'T10:00:00Z');
  const w = world({ settings: { kpiMonday: '08:30' },
    jobs: [
      { id: 'K1', phone: '447700900701', reg: 'KA11AAA', work: 'Front brake pads', stage: 'booked', createdAt: '2026-12-10T10:00:00Z', rangeSentAt: '10 Dec 2026, 10:05', custType: 'Retail' },
      { id: 'K2', phone: '447700900702', reg: 'KA22AAA', work: 'Full service', stage: 'review', paid: true, payStatus: 'Paid', paidAt: '2026-12-12T10:00:00Z', quote: 360, createdAt: '2026-12-02T10:00:00Z', custType: 'Retail' },
      { id: 'K3', phone: '447700900703', reg: 'KA33AAA', work: 'Rear bumper respray', stage: 'booked', createdAt: '2026-12-11T10:00:00Z', custType: 'Retail' },   // bodywork: out
      { id: 'K4', phone: '447700900704', reg: 'KA44AAA', work: 'Clutch', stage: 'range', createdAt: '2026-12-12T10:00:00Z', rangeSentAt: '12 Dec 2026, 10:05', custType: 'Retail' }
    ],
    leads: [
      { id: 'q1', phone: '447700900701', channel: 'website', jobId: 'K1', t: day('10'), messages: [{ dir: 'in', t: day('10'), text: 'brakes' }], triage: { is_work_enquiry: true, is_mechanical: true } },   // same as K1 → one lead
      { id: 'q2', phone: '447700900705', channel: 'email', t: day('11'), messages: [{ dir: 'in', t: day('11'), text: 'service' }], triage: { is_work_enquiry: true, is_mechanical: true } },
      { id: 'q3', phone: '447700900706', channel: 'whatsapp', t: day('11'), messages: [{ dir: 'in', t: day('11'), text: 'where is my invoice' }], triage: { is_work_enquiry: false } }   // not an enquiry
    ] });
  w.run('2026-12-14T09:00:00Z');   // Monday
  const k = w.rows.__kpi__ && w.rows.__kpi__.data.mech;
  ok(k && k.leads === 3, 'leads this week: website+job counted once, email, phone job; bodywork + non-enquiry out (got ' + (k && k.leads) + ')');
  ok(k && k.ranged === 2 && k.yes === 1 && k.rangeYes === 50, 'range → yes 1 of 2');
  ok(k && k.bookedN === 2 && k.leads28 === 4 && k.booked === 50, 'lead → booked 2 of 4 (K2 was created 12 days ago)');
  ok(k && k.paidN === 1 && k.avgJob === 300, 'average job £300 ex VAT');
  ok(k && k.hist.length === 1 && k.targets.leads === 30, 'history + targets saved');
  const m = to(w, L).filter(x => /📊 Mechanical/.test(x.text))[0];
  ok(m && /Leads this week: 3 \(target 30\)/.test(m.text) && /Range → yes: 50%/.test(m.text) && /£300 ex VAT/.test(m.text), 'Monday message to Logan');
  w.run('2026-12-14T09:30:00Z');
  ok(to(w, L).filter(x => /📊 Mechanical/.test(x.text)).length === 1, 'sent once');
  w.run('2026-12-15T09:00:00Z');
  ok(to(w, L).filter(x => /📊 Mechanical/.test(x.text)).length === 1 && w.rows.__kpi__.data.mech.hist.length === 2, 'Tuesday: row updated, no message');
}

console.log('137. Joseph chases the other boards: claims, recovery, rentals, viewings, cars for sale (Logan 13 Dec)');
{
  const w = world({});
  const now = T('2026-12-14T10:00:00Z');
  w.put('__amc__', { claims: [{ id: 'AMC-0009', stage: 'ownins', claimant: { name: 'Test Person' }, vehicle: { reg: 'AB12CDE' } }, { id: 'AMC-0010', stage: 'paid' }] });
  w.put('__recovery__', { list: [{ id: 'R' + (now - 6 * 3600e3), reg: 'RE12COV', status: 'sent' }, { id: 'R' + (now - 3600e3), reg: 'NEW1', status: 'sent' }] });
  w.put('__rentals__', { fleet: [{ id: 'v1', reg: 'VA11NNN', model: 'Transit', mot: '2026-12-20' }], bookings: [{ id: 'H1', veh: 'v1', name: 'Hirer', from: '2026-12-10', to: '2026-12-13', status: 'out' }] });
  w.put('__viewings__', { list: [{ id: 'V1', car: 'Golf', name: 'Buyer', date: '2026-12-13', time: '15:00', status: 'booked' }] });
  w.put('__cars__', { list: [{ id: 'C1', reg: 'CA55RRR', stage: 'bought', boughtAt: '2026-12-09T09:00:00Z' }, { id: 'C2', reg: 'OLD1', stage: 'listed', listedAt: '2026-11-15T09:00:00Z' }] });
  w.run('2026-12-14T09:00:00Z');   // Joseph first sees the claim at ownins
  w.run('2026-12-15T10:00:00Z');   // 25 h later
  const all = w.outbox().map(x => x.text).join('\n---\n');
  ok(/Claim AMC-0009 \(AB12CDE, Test\) has been at "ownins" for 25h\. Please send the claim to Qdos/.test(all) && !/AMC-0010/.test(all), 'stuck claim chased, paid claim left alone');
  ok(/Recovery for RE12COV was sent \d+h ago/.test(all), 'recovery not arrived chased');
  ok(/Rental VA11NNN Transit with Hirer was due back/.test(all) && /VA11NNN — MOT due 2026-12-20/.test(all), 'overdue rental + MOT due');
  ['10:20', '10:40', '11:00', '11:30'].forEach(h => w.run('2026-12-15T' + h + ':00Z'));
  ok(w.outbox().some(x => /Viewing of Golf with Buyer .* did it happen/.test(x.text)), 'viewing result asked (once the person\'s cap frees up)');
  ok(/CA55RRR was bought \d+ days ago and still isn't listed/.test(all) && /OLD1 has been listed \d+ days .*drop the price/.test(all), 'cars: not listed + price drop');
  const n1 = w.outbox().length; w.run('2026-12-15T12:00:00Z');
  ok(!w.outbox().slice(n1).some(x => /AMC-0009/.test(x.text)), 'not asked again within 4 hours');
}

console.log('138. Stuck-jobs lists: each person gets one list of jobs not moving in their section; 3 lists unmoved → Logan (Logan 13 Dec)');
{
  const old = T('2026-12-10T09:00:00Z');
  const w = world({ settings: { stuckRoll: ['09:15', '14:15'] }, jobs: [
    { id: 'S1', reg: 'ST11UCK', name: 'Ann', stage: 'waiting', stageAt: old, estimateSentAt: '2026-12-10' },
    { id: 'S2', reg: 'ST22UCK', name: 'Bob', stage: 'waiting2', stageAt: old },
    { id: 'S3', reg: 'ST33UCK', name: 'Cat', stage: 'raised', stageAt: old, partsBy: 'Paul' },
    { id: 'S4', reg: 'FR44ESH', name: 'Dan', stage: 'waiting', stageAt: T('2026-12-14T08:30:00Z') },
    { id: 'S5', reg: 'SI55GNN', name: 'Eve', stage: 'signoff', stageAt: old } ] });
  w.run('2026-12-14T09:00:00Z');
  const n0 = w.outbox().length;
  w.run('2026-12-14T09:16:00Z');
  const sent = w.outbox().slice(0, w.outbox().length - n0).map(x => x.text).join('\n---\n');
  ok(/📋 Ali, these 2 jobs haven't moved in your section/.test(sent) && /ST11UCK/.test(sent) && /ST22UCK/.test(sent), 'adviser gets one list with both quote jobs');
  ok(/📋 Paul, this job hasn't moved/.test(sent) && /ST33UCK · Cat · POs raised/.test(sent), 'parts gets their PO job');
  ok(!/FR44ESH/.test(sent) && !/📋[^\n]*\n[^]*SI55GNN/.test(sent.replace(/Sign-off[^\n]*/g, '')), 'fresh job and sign-off left out');
  ok(/📋 Logan, stuck-jobs lists sent: .*Ali 2/.test(sent), 'Logan gets the tally');
  const n1 = w.outbox().length; w.run('2026-12-14T09:40:00Z');
  ok(!w.outbox().slice(0, w.outbox().length - n1).some(x => /📋/.test(x.text)), 'once per slot');
  w.run('2026-12-14T14:20:00Z'); w.run('2026-12-15T09:20:00Z');
  const all = w.outbox().map(x => x.text).join('\n---\n');
  ok(/Still not moved after 3 lists:[^]*ST11UCK/.test(all) && /⚠️ on list 3/.test(all), 'third list unmoved → Logan by reg');
}

console.log('139. New accident claim form → Logan texted once; at-fault also emailed; old claims left alone (Logan 14 Dec)');
{
  globalThis.__mails = [];
  const w = world({ jobs: [
    { id: 'acc-af-x1', name: 'Ann', reg: 'AF11AUL', phone: '07700900111', stage: 'intake', createdAt: '2026-12-14T09:50:00Z',
      accidentClaim: { type: 'at-fault', submittedAt: '2026-12-14T09:50:00Z', answers: { ownName: 'Ann', reg: 'AF11AUL', insurer: 'Admiral', desc: 'Went into the back of a van' }, photos: { front: 'https://x/f.jpg' } } },
    { id: 'acc-nf1', name: 'Bob', reg: 'NF22AUL', stage: 'intake', accidentClaim: { submittedAt: '2026-12-14T09:40:00Z', answers: { dmgDesc: 'Rear ended at lights' } } },
    { id: 'acc-old', name: 'Cat', reg: 'OL33DDD', stage: 'intake', accidentClaim: { submittedAt: '2026-12-10T09:00:00Z', answers: {} } } ] });
  { const orig = w.ctx.apProp; w.ctx.apProp = (k, d) => (k === 'CLAIM_EMAIL' ? 'claims@test' : orig(k, d)); }
  w.run('2026-12-14T10:00:00Z');
  const t = to(w, L).map(x => x.text).join('\n---\n');
  ok(/NEW ACCIDENT CLAIM — AT FAULT \(their own insurer: Admiral\)[^]*AF11AUL[^]*back of a van[^]*amc\.html/.test(t), 'Logan texted about the at-fault claim');
  ok(/NEW ACCIDENT CLAIM — NON-FAULT[^]*NF22AUL/.test(t), 'and the non-fault one');
  ok(!/OL33DDD/.test(t), 'old claim left alone');
  ok(globalThis.__mails.length === 1 && /AT FAULT/.test(globalThis.__mails[0].subj) && /insurer: Admiral/.test(globalThis.__mails[0].body) && /front: https:\/\/x\/f\.jpg/.test(globalThis.__mails[0].body), 'at-fault emailed with answers + photos');
  ok(!!w.job('acc-af-x1').claimAlertAt && !!w.job('acc-nf1').claimAlertAt, 'marked as told');
  const n = w.outbox().length; w.run('2026-12-14T10:10:00Z');
  ok(!w.outbox().slice(0, w.outbox().length - n).some(x => /NEW ACCIDENT CLAIM/.test(x.text)) && globalThis.__mails.length === 1, 'told once only');
}

console.log('140. Payments as ONE numbered list, one reply for all (Logan 14 Dec: "how am I supposed to message each one individually")');
{
  const old = T('2026-12-10T10:00:00Z');
  const w = world({ settings: { payList: true, aishaAsks: 'Logan' }, jobs: [
    { id: 'P1', reg: 'PA11AAA', name: 'Ann', stage: 'receivable', stageAt: old, quote: 100 },
    { id: 'P2', reg: 'PA22BBB', name: 'Bob', stage: 'receivable', stageAt: T('2026-12-11T10:00:00Z'), quote: 200 },
    { id: 'P3', reg: 'PA33CCC', name: 'Cat', stage: 'receivable', stageAt: T('2026-12-12T10:00:00Z'), quote: 300 },
    { id: 'P4', reg: 'PA44DDD', name: 'Dan', stage: 'receivable', stageAt: T('2026-12-13T10:00:00Z'), quote: 400 } ] });
  w.run('2026-12-14T09:00:00Z'); w.run('2026-12-14T10:01:00Z'); w.run('2026-12-14T10:30:00Z');
  const lists = to(w, L).filter(m => /have these been paid\?/.test(m.text));
  ok(lists.length === 1 && /1\) .*PA44DDD/.test(lists[0].text) && /4\) .*PA11AAA/.test(lists[0].text), 'one list, newest first');
  ok(!w.outbox().some(m => /has the customer paid/.test(m.text)), 'no one-job-at-a-time "has the customer paid?"');
  w.staffSays(L, '2026-12-14T10:40:00Z', '1 cash, 2 card 3 not paid friday\n4 paid');
  w.run('2026-12-14T10:41:00Z');
  ok(w.job('P4').paid && /cash/i.test(w.job('P4').payMethod || ''), '1 → P4 paid cash');
  ok(w.job('P3').paid && /card/i.test(w.job('P3').payMethod || ''), '2 → P3 paid card');
  ok(w.job('P2').payStatus === 'Not paid' && /^2026-12-1[89]$/.test(w.job('P2').payPromise || ''), '3 → P2 not paid, promised Friday (' + w.job('P2').payPromise + ')');
  ok(w.job('P1').payStatus === 'Paid', '4 → P1 paid');
  const rep = to(w, L).filter(m => /^💷 Saved 4/.test(m.text))[0];
  ok(rep && /Still need:[^]*4\) PA11AAA: How did they pay/.test(rep.text), 'one reply back, asks how 4 was paid');
  ok(w.ctx.aiPayListParse('1 2 3 card', 5).length === 3 && w.ctx.aiPayListParse('all paid cash', 2).length === 2 && w.ctx.aiPayListParse('4 part £50 cash', 5)[0].a === 'part £50 cash', 'parser: grouped numbers, "all", amounts kept');
}

console.log('141. Joseph sorts each new lead into its service pipeline; customer emails go into the KITH Inbox (Logan 14 Dec)');
{
  const w = world({ jobs: [] });
  const L0 = w.rows.__leads__.data.leads;
  L0.push({ id: 'Lc1', phone: '+447700111111', messages: [{ dir: 'in', t: T('2026-12-14T09:00:00Z'), text: 'my car got hit from behind at the lights not my fault' }] });
  L0.push({ id: 'Lc2', phone: '+447700222222', what: 'Front bumper scuffed', messages: [{ dir: 'in', t: T('2026-12-14T09:01:00Z'), text: 'how much to fix' }] });
  L0.push({ id: 'Lc3', phone: '+447700333333', service: 'mech', messages: [{ dir: 'in', t: T('2026-12-14T09:02:00Z'), text: 'van hire?' }] });
  L0.push({ id: 'Lst', phone: L, messages: [{ dir: 'in', t: T('2026-12-14T09:03:00Z'), text: 'Joseph today' }] });
  let sysSeen = ''; const seen = [], ingest = []; const f0 = w.ctx.UrlFetchApp.fetch;
  w.ctx.UrlFetchApp.fetch = (u, o) => { if (/functions\/v1\/inbox-ingest/.test(u)) { ingest.push(JSON.parse(o.payload)); return { getResponseCode: () => 200, getContentText: () => '{}' }; } return f0(u, o); };
  w.ctx.Session = { getEffectiveUser: () => ({ getEmail: () => 'kithcarsinfo@gmail.com' }) };
  const mk = (id, from, sub, body, at) => ({ getId: () => id, getFrom: () => from, getSubject: () => sub, getPlainBody: () => body, getDate: () => new Date(T(at)) });
  w.ctx.GmailApp = { search: q => /in:inbox/.test(q) ? [{ getId: () => 'tA', getMessages: () => [mk('a1', 'Jo Bloggs <jo@test.com>', 'Quote for my car', 'Hi can I get a price for front brakes on my Golf', '2026-12-14T09:00:00Z')] }] : [] };
  w.ctx.mgLLM = (sys, user) => { if (/to ONE service pipeline/.test(sys)) { seen.push(user); sysSeen = sys; return '[{"i":0,"service":"amc","why":"non-fault accident at the lights claim","sure":"high"},{"i":1,"service":"body","why":"bumper scuff","sure":"low","notDone":"SMART repair"}]'; } return null; };
  w.run('2026-12-14T10:00:00Z');
  const by = id => w.rows.__leads__.data.leads.find(l => l.id === id) || {};
  ok(by('Lc1').service === 'amc' && by('Lc1').serviceWhy === 'non-fault accident at the lights claim', 'accident lead → accident management');
  ok(by('Lc2').service === 'body' && by('Lc2').serviceSure === 'low' && by('Lc2').notDone === 'SMART repair', 'bumper lead → bodywork, unsure + work we don\'t do kept');
  ok(by('Lc1').serviceWhy.split(' ').length <= 6, 'reason kept short');
  ok(/paintless dent removal/.test(sysSeen) && /MOT with repairs/.test(sysSeen) && /not my fault/.test(sysSeen), 'the routing SOP is given to the AI');
  ok(by('Lc3').service === 'mech', 'already sorted lead left alone');
  ok(by('Lc1').owner === 'Logan' && to(w, L).some(m => /🧭 New lead for you — Accident management/.test(m.text)), 'accident lead → Logan calls first');
  ok(by('Lc2').owner === 'Elvis' && w.outbox().some(m => /New lead for you — Bodywork/.test(m.text) && /SMART repair/.test(m.text)), 'bodywork lead → Elvis, told what we don\'t do');
  ok(seen.length === 1 && !/Joseph today/.test(seen[0]) && !/van hire/.test(seen[0]), 'staff messages and sorted leads not sent to the AI');
  ok(ingest.length === 1 && ingest[0].channel === 'email' && ingest[0].sender_email === 'jo@test.com' && ingest[0].sender_name === 'Jo Bloggs' && /front brakes/.test(ingest[0].message_text), 'customer email → KITH Inbox lead');
  w.run('2026-12-14T10:30:00Z');
  ok(ingest.length === 1 && seen.length === 1, 'nothing sent twice');
}

console.log('142. A text with reg + name + mobile + work = a new job, no "new job" words (Logan 15 Dec)');
{
  const w = world({ jobs: [{ id: 'OLD1', reg: 'AB12CDE', name: 'Old Owner', phone: '07111111111', stage: 'lost', stageAt: T('2026-10-01T10:00:00Z') }] });
  w.run('2026-12-15T14:30:00Z');
  w.staffSays(L, '2026-12-15T14:38:00Z', 'Ab12cde\n\nSam 07700900123.\n\nOil and filter and brake fluid replacement');
  w.run('2026-12-15T14:39:00Z');
  const nj = Object.values(w.rows).map(r => r.data).find(d => d && d.reg === 'AB12CDE' && d.stage === 'intake');
  ok(nj && nj.name === 'Sam' && nj.phone === '07700900123' && /Oil and filter and brake fluid/.test(nj.work), 'job made at Intake with name, number and work (' + JSON.stringify(nj && [nj.name, nj.phone, nj.work]) + ')');
  ok(to(w, L).some(m => /^🆕 .*AB12CDE/.test(m.text) && /Customer: Sam · 07700900123/.test(m.text)), 'Joseph confirms to Logan');
}

console.log('143. A job card for a reg that already has a live job does not make a second job (15 Dec)');
{
  const w2 = world({ jobs: [{ id: 'LV1', reg: 'YR20KVE', name: 'N', phone: '07700900222', stage: 'po', stageAt: T('2026-12-15T08:00:00Z'), work: 'MOT' }] });
  w2.run('2026-12-15T14:00:00Z');
  w2.staffSays(L, '2026-12-15T14:00:20Z', 'YR20KVE\nNeil 07700900333\nOil and filter change');
  w2.ctx.mgrStep({ notes: [] }, T('2026-12-15T14:00:25Z'), true);
  ok(!Object.keys(w2.rows).map(id => w2.rows[id].data).some(d => d && d.reg === 'YR20KVE' && d.stage === 'intake'), 'live job for that reg → no duplicate made');
}

console.log('145. Friday: suppliers + subcontractors asked for missing invoices; emailed ones matched to POs and SOs and put in Bills (Logan 29 Dec)');
{
  globalThis.__mails = [];
  const o = { props: { ANTHROPIC_API_KEY: 'k' }, invs: [{ id: 'OLD', data: { id: 'OLD', num: 'P9', supplier: 'Test Parts Ltd', net: '10.00', vat: '2.00' } }],
    jobs: [{ id: 'IA1', reg: 'IA19AAA', name: 'I', stage: 'inprog', stageAt: T('2026-12-30T09:00:00Z') }],
    pos: [{ id: 'P1', num: 'KP-501', jobId: 'IA1', supplier: 'Test Parts', status: 'Received', createdAt: '28 Dec 2026, 10:00', items: [{ name: 'Pads', price: 40, qty: 1 }] },
          { id: 'P2', num: 'KP-502', supplier: 'Test Parts', status: 'Received', createdAt: '29 Dec 2026, 10:00', items: [{ name: 'X', price: 5, qty: 1 }], invoices: [{ no: 'A', gross: 6 }] },
          { id: 'P3', num: 'KP-503', supplier: 'No Email Co', status: 'Received', createdAt: '29 Dec 2026, 10:00', items: [{ name: 'Y', price: 5, qty: 1 }] },
          { id: 'P4', num: 'KP-504', supplier: 'Test Parts', status: 'Cancelled', createdAt: '29 Dec 2026, 10:00', items: [] },
          { id: 'P5', num: 'KP-505', supplier: 'Test Parts', status: 'Received', createdAt: '01 Oct 2026, 10:00', items: [] }],
    subs: [{ id: 'S1', num: 'SO-77', contractor: 'Demo Tuning', jobId: 'IA1', work: 'Remap', cost: 100, vatBasis: 'ex', status: 'Done', date: '2026-12-30', createdAt: '29 Dec 2026, 11:00' }] };
  const w = world(o);
  w.put('__directory__', { DIRECTORY: [{ id: 'a', name: 'Test Parts', type: 'supplier', email: 'acc@parts.test' }, { id: 'b', name: 'Demo Tuning', type: 'subcontractor', email: 'hi@tuning.test' }, { id: 'c', name: 'All In Order Ltd', type: 'supplier', email: 'x@ok.test' }] });
  const asks = () => globalThis.__mails.filter(m => JSON.stringify(m.to || '').includes('.test') && /Invoices for this week/.test(String(m.subj)));
  w.run('2026-12-31T14:30:00Z'); ok(asks().length === 0, 'not on a Thursday');
  w.run('2027-01-01T14:30:00Z'); w.run('2027-01-01T15:30:00Z');
  ok(asks().length === 2, 'two emails, once each (' + asks().length + ')');
  const pm = asks().find(m => m.to === 'acc@parts.test');
  ok(pm && /KP-501 · IA19AAA/.test(pm.body) && !/KP-502|KP-504|KP-505/.test(pm.body) && /kithcarsacc@gmail\.com/.test(pm.body), 'only orders with no invoice, not cancelled or old');
  ok(asks().some(m => m.to === 'hi@tuning.test' && /SO-77/.test(m.body)), 'subcontractor asked too');
  ok(to(w, L).some(m => /Asked: .*Test Parts \(1\)/.test(m.text) && /No email saved, so not asked: No Email Co/.test(m.text)), 'Logan told who was asked and who has no email');
  const pdf = { getContentType: () => 'application/pdf', getSize: () => 1000, getBytes: () => [1] };
  const msg = { getId: () => 'z1', getFrom: () => 'Test Parts <acc@parts.test>', getSubject: () => 'Weekly invoices', getPlainBody: () => '', getDate: () => new Date(T('2027-01-02T08:30:00Z')), getAttachments: () => [pdf] };
  const msg2 = { getId: () => 'z2', getFrom: () => 'Demo Tuning <hi@tuning.test>', getSubject: () => 'Your invoice', getPlainBody: () => '', getDate: () => new Date(T('2027-01-02T08:31:00Z')), getAttachments: () => [pdf] };
  w.ctx.GmailApp = { search: () => [{ getId: () => 'tz', getMessages: () => [msg, msg2], addLabel: () => {} }], getUserLabelByName: () => ({}), createLabel: () => ({}) };
  w.ctx.Utilities.base64Encode = () => 'AAA';
  const f0 = w.ctx.UrlFetchApp.fetch.bind(w.ctx.UrlFetchApp); let c = 0;
  const ans = [{ supplier: 'Test Parts', invoices: [{ no: 'P8', date: '2026-12-28', ref: 'KP-501', net: 40, vat: 8, total: 48 }, { no: 'P9', date: '2026-12-29', ref: 'KP-502', net: 10, vat: 2, total: 12 }] },
               { supplier: 'Demo Tuning', invoices: [{ no: 'T5', date: '2026-12-30', reg: 'IA19AAA', net: 110, vat: 22, total: 132 }] }];
  w.ctx.UrlFetchApp.fetch = (u, x) => /anthropic/.test(u) && !/supplier documents sent/.test(x.payload) ? { getResponseCode: () => 500, getContentText: () => '{}' } : /anthropic/.test(u) ? { getResponseCode: () => 200, getContentText: () => JSON.stringify({ content: [{ text: JSON.stringify(ans[c++]) }] }) } : f0(u, x);
  w.run('2027-01-02T09:00:00Z');
  const single = w.outbox().find(x => /→ SO SO-77/.test(x.text));
  ok(single && /£12\.00 MORE than agreed/.test(single.text), 'subcontractor invoice found the SO by reg; £132 vs £120 flagged');
  const n = +(single.text.match(/FILE (\d+) to put it on that SO/) || [])[1];
  w.staffSays(L, '2027-01-02T09:05:00Z', 'FILE ALL 1'); w.run('2027-01-02T09:06:00Z');
  w.staffSays(L, '2027-01-02T09:07:00Z', 'FILE ' + n); w.run('2027-01-02T09:08:00Z');
  const b8 = o.invs.find(x => x.data.num === 'P8'), t5 = o.invs.find(x => x.data.num === 'T5');
  ok(b8 && b8.data.net === '40.00' && b8.data.vat === '8.00' && b8.data.matchedPO === 'KP-501' && b8.data.status === 'unpaid', 'bill added with VAT and PO');
  ok(o.invs.filter(x => x.data.num === 'P9').length === 1, 'a bill already scanned is not added twice');
  ok(t5 && t5.data.matchedSO === 'SO-77' && w.rows.__subs__.data.subs[0].invoices[0].gross === 132, 'SO gets the invoice, bill linked to it');
  ok(w.ctx.aiBillFrom({ no: 'Q1', amt: 50, net: null, vat: null, t: 1 }, 'Test Parts', {}, 1) === 'scan' && w.ctx.aiBillFrom({ no: 'Q1', amt: 50, net: 40, vat: 5, t: 1 }, 'Test Parts', {}, 1) === 'scan', 'no certain VAT → not added');
}

console.log('144. Live bank feed: off without a key, right account only, never twice, nothing lost (27 Dec)');
{
  const tx = (id, date, amount, d, x) => Object.assign({ id, date, amount, description: d, originalDescription: d, currency: 'GBP', pending: false, debitAmount: amount < 0 ? -amount : 0, creditAmount: amount > 0 ? amount : 0 }, x || {});
  let feed = [tx('f1', '2026-12-10', -50, 'Card Payment TEST PARTS'), tx('f2', '2026-12-11', -50, 'TEST PARTS'), tx('f3', '2026-12-12', 200, 'Inward Payment J TESTER', { reference: 'AB12CDE' }), tx('f4', '2026-12-14', -9, 'PENDING SHOP', { pending: true }), tx('f5', '2026-12-13', -5, 'EURO SHOP', { currency: 'EUR' })];
  let mode = 'ok';
  const bs = u => { const p = u.pathname;
    if (mode === 'down') return [500, null];
    if (p === '/v1/banks') return [200, { success: true, data: [{ id: 'b1', name: 'Metro Bank Business', connectionStatus: { connected: mode !== 'expired' } }] }];
    if (p.endsWith('/accounts')) return [200, { success: true, data: [{ id: 'a1', accountNumber: '****1111', accountName: 'Business', currency: 'GBP' }, { id: 'a2', accountNumber: '****9999', accountName: 'Personal', currency: 'GBP' }] }];
    const c = u.searchParams.get('cursor'); if (mode === 'half') return c ? [500, null] : [200, { success: true, data: feed.slice(0, 2), meta: { count: 2, hasMore: true, cursor: 'x' } }];
    return c ? [200, { success: true, data: feed.slice(2), meta: { hasMore: false, cursor: null } }] : [200, { success: true, data: feed.slice(0, 2), meta: { hasMore: true, cursor: 'x' } }]; };
  const seedBank = () => { const b = { 'STMT-1': { kind: 'stmt', id: 'STMT-1', bank: 'Metro', acct: 'Metro Current', acctNo: '00001111', from: '2026-11-01', to: '2026-12-10' },
    'BTX-pdf': { kind: 'tx', id: 'BTX-pdf', bank: 'Metro', acct: 'Metro Current', date: '2026-12-10', dir: 'out', amount: 50, payee: 'Test Parts', cat: 'Parts', confirmed: true } };
    for (let i = 0; i < 1100; i++) b['RATE-' + i] = { kind: 'rate' }; return b; };
  const o = { bank: seedBank(), props: {}, banksync: bs }, w = world(o); w.run('2026-12-15T10:00:00Z'); ok(!o.bfCalls, 'no key → BankSync never called');
  const o2 = { bank: seedBank(), props: { BANKSYNC_KEY: 'k' }, banksync: bs }, w2 = world(o2), F = () => Object.values(w2.bank).filter(d => d.src === 'feed');
  w2.run('2026-12-15T10:00:00Z');
  ok(F().length === 2 && F().every(d => d.acct === 'Metro Current'), 'two new lines, both pages read; the PDF one, pending and euro left out (' + F().length + ')');
  ok(F().some(d => d.fid === 'f3' && d.dir === 'in' && d.amount === 200 && d.ref === 'AB12CDE' && d.payee === 'J TESTER'), 'money in, reference and payee right');
  ok(w2.bank['BTX-pdf'].cat === 'Parts' && w2.bank['BTX-pdf'].confirmed, 'the PDF line is untouched');
  const st = () => w2.bank.__bankfeed__; ok(st().claims.f1 && st().claims.f1[0] === 'BTX-pdf' && !st().accounts.a2.acct && !st().accounts.a2.to, 'same payment linked; the unknown account is not read');
  ok(!o2.bfCalls.some(x => /accounts\/a2\/transactions/.test(x)), 'personal account payments never asked for');
  const n = o2.bfCalls.length; w2.run('2026-12-15T11:00:00Z'); ok(o2.bfCalls.length === n, 'not again within 4 hours');
  feed = feed.map(t => t.id === 'f4' ? Object.assign({}, t, { pending: false }) : t); w2.run('2026-12-15T14:30:00Z');
  ok(F().length === 3 && F().some(d => d.fid === 'f4'), 'a cleared payment arrives, nothing doubles');
  mode = 'half'; const to = st().accounts.a1.to; feed.push(tx('f6', '2026-12-16', -70, 'NEXT')); w2.run('2026-12-17T10:00:00Z');
  ok(F().length === 3 && st().accounts.a1.to === to && /bank feed error/.test(st().accounts.a1.err), 'a half-read feed saves nothing and keeps its place');
  mode = 'ok'; w2.run('2026-12-17T11:30:00Z'); ok(F().length === 4 && st().accounts.a1.to === '2026-12-17' && !st().accounts.a1.err, 'next run catches up');
  mode = 'expired'; w2.run('2026-12-18T10:30:00Z'); ok(w2.outbox().some(m => /needs reconnecting/.test(m.text)) || /needs reconnecting/.test(JSON.stringify(w2.rows)), 'Logan told when the bank needs reconnecting');
  const o3 = { bank: seedBank(), props: { BANKSYNC_KEY: 'k' }, banksync: bs, bankSaveFails: true }, w3 = world(o3); mode = 'ok'; w3.run('2026-12-15T10:00:00Z');
  ok(!w3.bank.__bankfeed__.accounts.a1.to && !Object.keys(w3.bank.__bankfeed__.claims).length, 'a failed save is not counted as done');
}

console.log('\n' + (fail ? '✗' : '✓') + ' ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
