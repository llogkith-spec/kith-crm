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
    if (u.pathname.endsWith('/rest/v1/kith_bank_tx')) {                      // the accounts app's bank statement lines
      const id = (q.get('id') || '').replace(/^eq\./, '');
      if (method === 'get') return resp(200, Object.keys(bank).filter(k => !id || k === id).map(k => ({ id: k, data: bank[k] })));
      if (method === 'patch') { bank[id] = body.data; return resp(200, [{ id, data: body.data }]); }
      return resp(405, null);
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
  put('__manager__', { staff: opts.staff || staff, settings: Object.assign({ daily: [], reports: [], loganCheck: '', scorecard: '', cashForecast: '', tillCount: '', billsDigest: '', vatPack: false, marketing: '', kpiMonday: '', aishaAsks: '', signoffReminders: true, customerMsgs: true, customerMsgsFrom: '', autoSendLimit: 0, limits: { po: 120 } }, opts.settings || {}) });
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

/* ======================= STRESS: Mechanical numbers (13 Dec) ======================= */
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
const START = Date.parse('2026-11-30T09:00:00Z'), D = 864e5;
const WORK = ['Front brake pads', 'Full service', 'Rear bumper respray', 'Clutch replacement', 'MOT', 'Diagnostic', 'Dent and paint door', '', null, 'Recovery to garage', 'Tyres x2'];
const STG = ['range', 'intake', 'labour', 'parts', 'signoff', 'booked', 'inprog', 'done', 'accounts', 'review', 'followup', 'weird', undefined];
const dateIn = (days) => { const t = START - Math.floor(rnd() * days * D); return pick([new Date(t).toISOString(), new Date(t).toLocaleString('en-GB'), t, '', 'not a date', null]); };
function build(N) {
  const jobs = [], leads = [];
  for (let i = 0; i < N; i++) {
    const ph = pick(['07700 9' + String(Math.floor(rnd() * 3e4)).padStart(5, '0'), '', null, '020 8123 4567']);
    const paid = rnd() < 0.3;
    jobs.push({ id: 'J' + (100000 + i), phone: ph, reg: pick(['AB12CDE', 'XY' + i + 'ZZ', '', null]), work: pick(WORK), stage: pick(STG),
      custType: pick(['Retail', 'Retail', 'Trade', '', undefined, 'Insurance']), createdAt: dateIn(40), rangeSentAt: rnd() < 0.5 ? dateIn(40) : undefined,
      rangeYesAt: rnd() < 0.2 ? dateIn(30) : undefined, paid, payStatus: paid ? 'Paid' : pick(['', 'Unpaid', null]), paidAt: paid ? dateIn(35) : undefined,
      quote: pick([120, 250.5, 999, 0, -50, 'abc', null, '360', 1e6]), jobType: pick(['', 'mechanical', 'bodywork', 'recovery', undefined]), log: [] });
    const lt = START - Math.floor(rnd() * 35 * D);
    leads.push({ id: 'LD' + i, phone: rnd() < 0.3 ? ph : pick(['07700 8' + String(i).padStart(5, '0'), '', null]), channel: pick(['website', 'whatsapp', 'email', 'instagram', '']),
      what: pick(WORK), jobId: rnd() < 0.3 ? 'J' + (100000 + Math.floor(rnd() * N)) : undefined, t: lt,
      messages: pick([[{ dir: 'in', t: lt, text: 'hi' }], [], [null], [{ dir: 'out', t: lt }], undefined]),
      triage: pick([{ is_work_enquiry: true, is_mechanical: true }, { is_work_enquiry: true, is_bodywork: true }, { is_work_enquiry: false }, undefined, { toSarahAt: 'x', is_mechanical: true, is_work_enquiry: true }]),
      agent: pick([undefined, { rangeSent: '£100–£200' }, { custType: 'Trade' }]), deleted: rnd() < 0.05, junk: rnd() < 0.05 });
  }
  return { jobs, leads };
}
const { jobs, leads } = build(800);
const w = world({ settings: { kpiMonday: '08:30' }, jobs, leads });
let msgs = 0, mondays = 0, bad = [], days = 0, slow = 0;
for (let d = 0; d < 21; d++) {
  for (const hh of ['05:00', '06:30', '09:00', '09:40', '13:00']) {
    const at = new Date(START - 9 * 3600e3 + d * D + (+hh.slice(0, 2)) * 3600e3 + (+hh.slice(3)) * 60e3).toISOString();
    const t0 = Date.now(); try { w.run(at); } catch (e) { bad.push('run threw ' + e.message); } if (Date.now() - t0 > 20000) slow++;
  }
  const dow = new Date(START + d * D).getUTCDay(); if (dow === 1) mondays++;
  const k = w.rows.__kpi__ && w.rows.__kpi__.data.mech;
  if (!k) { bad.push('day ' + d + ': no row'); continue; }
  days++;
  const pctOk = v => v == null || (Number.isInteger(v) && v >= 0 && v <= 100);
  if (!(k.yes <= k.ranged && k.bookedN <= k.leads28 && k.leads <= k.leads28 && k.ranged <= k.leads28)) bad.push('day ' + d + ' counts ' + JSON.stringify(k).slice(0, 160));
  if (!pctOk(k.rangeYes) || !pctOk(k.booked)) bad.push('day ' + d + ' pct ' + k.rangeYes + '/' + k.booked);
  if (!(k.avgJob == null || (isFinite(k.avgJob) && k.avgJob >= 0))) bad.push('day ' + d + ' avg ' + k.avgJob);
  if (k.hist.length !== days) bad.push('day ' + d + ' history ' + k.hist.length + ' vs ' + days);
}
msgs = w.outbox().filter(m => /📊 Mechanical/.test(m.text || '')).length;
const k = w.rows.__kpi__.data.mech;
console.log('last row:', JSON.stringify({ leads: k.leads, leads28: k.leads28, ranged: k.ranged, yes: k.yes, rangeYes: k.rangeYes, booked: k.booked, bookedN: k.bookedN, paidN: k.paidN, avgJob: k.avgJob }));
ok(!bad.length, 'numbers sane every day: ' + bad.slice(0, 4).join(' | '));
ok(msgs === mondays, 'one Monday message per Monday (' + msgs + ' for ' + mondays + ')');
ok(!w.outbox().some(m => /📊 Mechanical/.test(m.text || '') && m.to !== L), 'only Logan gets it');
ok(!slow, 'no run took over 20 s');
ok(w.outbox().filter(m => /📊 Mechanical/.test(m.text || '')).every(m => { const v = +(m.text.match(/Average job: £(\d+)/) || [0, 0])[1]; return v < 20000; }), 'a typo bill can\'t wreck the average');
ok(!/NaN|undefined|Infinity/.test(w.outbox().filter(m => /📊 Mechanical/.test(m.text || '')).map(m => m.text).join(' ')), 'message has no NaN / undefined');
const sample = w.outbox().filter(m => /📊 Mechanical/.test(m.text || ''))[0]; if (sample) console.log('\n' + sample.text + '\n');
// average value check on a clean set
{
  const w2 = world({ settings: { kpiMonday: '' }, jobs: [
    { id: 'Q1', phone: '07700900111', work: 'Brakes', stage: 'review', paid: true, payStatus: 'Paid', paidAt: '2026-12-10T10:00:00Z', quote: 240, createdAt: '2026-12-01T10:00:00Z', custType: 'Retail' },
    { id: 'Q2', phone: '07700900112', work: 'Service', stage: 'review', paid: true, payStatus: 'Paid', paidAt: '2026-12-11T10:00:00Z', quote: 480, createdAt: '2026-12-02T10:00:00Z', custType: 'Retail' },
    { id: 'Q3', phone: '07700900113', work: 'Rear bumper respray', stage: 'review', paid: true, payStatus: 'Paid', paidAt: '2026-12-11T10:00:00Z', quote: 900, createdAt: '2026-12-02T10:00:00Z', custType: 'Retail' }], leads: [] });
  w2.run('2026-12-14T09:00:00Z');
  const k2 = w2.rows.__kpi__.data.mech;
  ok(k2.avgJob === 300 && k2.paidN === 2, 'average = (240+480)/2/1.2 = £300, bodywork left out (got ' + k2.avgJob + ')');
  ok(!w2.outbox().some(m => /📊 Mechanical/.test(m.text || '')), "kpiMonday '' → no message, row still saved");
}
console.log((fail ? '✗ ' : '✓ ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
