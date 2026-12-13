/* Tests for kith-autopilot.gs — runs the real script (plus kith-relay.gs for
   sendMessage) inside Node with fake Apps Script services, a fake Supabase,
   a fake triage/Brain and a fake WhatsApp Cloud API.
   Run: node kith-autopilot.test.js */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };

function world(opts) {
  opts = opts || {};
  const rows = {};               // id → {data, updated_at}
  let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 10, 13, 12, 0, 0) + (++clock)).toISOString();
  const put = (id, data) => { rows[id] = { data: JSON.parse(JSON.stringify(data)), updated_at: stamp() }; };
  const props = Object.assign({ TPL_CHECK_V2: String(Date.now()), WA_PAUSE: 'off', SB_URL: 'https://sb.test', SB_KEY: 'anon', META_TOKEN: 'tok', PHONE_ID: '123',
    AUTOPILOT: 'test', AP_TOCRM: 'off' }, opts.props || {});
  const calls = { meta: [], brain: [], triage: [], adviser: [], patches: 0, sms: [] };
  let conflictOnce = opts.conflictOnce || null;   // row id to bump once between read and write
  const W = {
    open: new Set(opts.window || []),          // numbers inside the 24-hour window
    triage: opts.triage || (() => ({ category: 'adviser', routed_to_roles: ['adviser'], is_rapid_fire: true, is_ambiguous: false,
      suggested_reply: '', priority: 'normal', confidence: 'high' })),
    brain: opts.brain || (() => ({ jobs: [{ job_label: 'Front pads' }], total_inc_vat: 200, total_range: { lo: 180.4, hi: 250.2 },
      confidence: 'medium', sop_version: 7 })),
    adviser: opts.adviser || (() => ({ reply: 'Hi! What’s the reg, and what does the car need?', wants_range: false, fields: { name: '', reg: '', what: '' }, handover: null, intent: 'enquiry' }))
  };
  const resp = (code, obj) => ({ getResponseCode: () => code, getContentText: () => obj == null ? '' : JSON.stringify(obj) });
  const UrlFetchApp = { fetch(url, o) {
    o = o || {}; const method = (o.method || 'get').toLowerCase();
    if (url.startsWith('https://api.twilio.com')) { calls.sms.push(typeof o.payload === 'string' ? o.payload : JSON.stringify(o.payload)); return resp(201, { sid: 'SM' + calls.sms.length }); }
    const body = o.payload ? JSON.parse(o.payload) : null;
    if (url.startsWith('https://graph.facebook.com')) {
      calls.meta.push(body);
      if (body.type === 'template') return resp(200, { messages: [{ id: 'wamid.T' + calls.meta.length }] });
      if (!W.open.has(body.to)) return resp(400, { error: { code: 131047, message: 'Re-engagement message' } });
      return resp(200, { messages: [{ id: 'wamid.' + calls.meta.length }] });
    }
    if (url === 'https://sb.test/functions/v1/triage') { calls.triage.push(body); return resp(200, W.triage(body)); }
    if (url === 'https://sb.test/functions/v1/brain') { calls.brain.push(body); return resp(200, W.brain(body)); }
    if (url === 'https://sb.test/functions/v1/adviser') { calls.adviser.push(body); const a = W.adviser(body); return a === 500 ? resp(500, { error: 'boom' }) : resp(200, a); }
    if (url === 'https://sb.test/functions/v1/inbox-ingest') return resp(200, { ok: true });
    const u = new URL(url); const q = u.searchParams;
    if (!u.pathname.endsWith('/rest/v1/jobs')) return resp(404, null);
    if (method === 'get') {
      if (q.get('or') && /phone\.ilike/.test(q.get('or'))) { const last = (q.get('or').match(/ilike\.\*(\d+)\*/) || [])[1] || '';
        return resp(200, Object.keys(rows).filter(id => { const d = rows[id].data || {}; return String(d.phone || '').replace(/\D/g, '').endsWith(last) || String(d.waNumber || '').replace(/\D/g, '').endsWith(last); })
          .map(id => { const d = rows[id].data; return { id, data: d, stage: d.stage, merged: d.mergedInto || null, del: d.deleted ? 'true' : null, up: d.updatedAt || '' }; })); }
      if (q.get('id')) { const id = q.get('id').replace(/^eq\./, ''); const r = rows[id];
        return resp(200, r ? [{ data: r.data, updated_at: r.updated_at }] : []); }
      if (/^eq\./.test(q.get('data->>bookedFor') || '')) { const d = q.get('data->>bookedFor').slice(3);
        return resp(200, Object.keys(rows).filter(id => rows[id].data && rows[id].data.bookedFor === d && ['booked','po','raised','so','soraised','ready','signoff','contact','contacted','waiting','waiting2'].includes(rows[id].data.stage))
          .map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at }))); }
      if (q.get('data->>bookedFor')) { const from = q.get('data->>bookedFor').replace(/^gte\./, '');
        return resp(200, Object.keys(rows).filter(id => rows[id].data && rows[id].data.bookedFor >= from)
          .map(id => { const d = rows[id].data; return { id, stage: d.stage, bookedFor: d.bookedFor, bookedUntil: d.bookedUntil || null,
            bookSide: d.bookSide || null, calSide: d.calSide || null, work: d.work || null, mergedInto: d.mergedInto || null }; })); }
      if (q.get('data->callFlow->>state')) { const sts = q.get('data->callFlow->>state').replace(/^in\.\(|\)$/g, '').split(',');
        return resp(200, Object.keys(rows).filter(id => rows[id].data && rows[id].data.callFlow && sts.includes(rows[id].data.callFlow.state)).map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at }))); }
      if (q.get('data->>estimateSentMs')) { const from = +q.get('data->>estimateSentMs').replace(/^gte\./, '');
        return resp(200, Object.keys(rows).filter(id => rows[id].data && +rows[id].data.estimateSentMs >= from).map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at }))); }
      if (/^like\./.test(q.get('id') || '')) return resp(200, []);
      const st = (q.get('data->>stage') || '').replace(/^in\.\(|\)$/g, '').split(',');
      return resp(200, Object.keys(rows).filter(id => rows[id].data && st.includes(rows[id].data.stage))
        .map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at })));
    }
    if (method === 'post') { body.forEach(r => put(r.id, r.data)); return resp(201, body); }
    if (method === 'patch') {
      calls.patches++;
      const id = q.get('id').replace(/^eq\./, ''); const want = (q.get('updated_at') || '').replace(/^eq\./, '');
      if (conflictOnce === id) { conflictOnce = null; rows[id].updated_at = stamp(); rows[id].data.touchedByOther = true; }
      const r = rows[id]; if (!r || r.updated_at !== want) return resp(200, []);
      r.data = body.data; r.updated_at = stamp(); return resp(200, [{ id, data: r.data }]);
    }
    return resp(405, null);
  } };
  const store = {}; const cache = { get: k => (k in store ? store[k] : null), put: (k, v) => { store[k] = v; }, remove: k => { delete store[k]; } };
  const ctx = {
    console: { log() {}, warn() {}, error() {} }, JSON, Date, Math, String, Number, Array, Object, RegExp, parseFloat, parseInt, encodeURIComponent, isNaN,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    UrlFetchApp,
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Utilities: { sleep() {}, base64Encode: x => Buffer.from(String(x)).toString('base64'), formatDate: (d, tz, f) => {
      const p = k => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Europe/London' }, k)).format(d);
      if (f === 'yyyy-MM-dd') return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);
      if (f === 'u') return String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p({ weekday: 'short' })) + 1);
      if (f === 'H') return String(parseInt(p({ hour: '2-digit', hour12: false }), 10) % 24);
      if (f === 'm') return String(parseInt(p({ minute: '2-digit' }), 10));
      if (f === 'EEE d MMM') return p({ weekday: 'short' }) + ' ' + parseInt(p({ day: 'numeric' }), 10) + ' ' + p({ month: 'short' });
      return d.toLocaleString('en-GB', { timeZone: 'Europe/London', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); } },
    CacheService: { getScriptCache: () => cache },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'kith-relay.gs'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'kith-autopilot.gs'), 'utf8'), ctx);
  // the fake Meta knows which numbers are inside the 24-hour window; the real code works it out from the chats
  if (!opts.realWindow) ctx.apWindowOpen = (to) => W.open.has(String(to).replace(/\D/g, ''));
  return { ctx, cache, rows, put, calls, props, W, run: () => ctx.autopilotRun(), get: id => rows[id] && rows[id].data };
}

const NOW = Date.now(), H = 3600e3;
const lead = (o) => Object.assign({ id: 'L1', name: 'Sam Jones', phone: '07700 900123', reg: 'AB12CDE', make: 'Ford', model: 'Focus',
  channel: 'website', what: 'front brakes grinding', t: NOW - 60e3,
  messages: [{ dir: 'in', channel: 'website', text: 'front brakes grinding', t: NOW - 60e3, at: 'now' }] }, o || {});
const job = (o) => Object.assign({ id: 'J100001', name: 'Mr Alex Brown', phone: '07700 900456', reg: 'XY34ZZZ', make: 'BMW', model: '320d',
  work: 'Front brake pads and discs', stage: 'intake', stageAt: NOW - 5 * 60e3, custType: 'Retail', source: 'Phone Call',
  fromIntakeApp: true, wa: true, log: [] }, o || {});

/* ------------------------------------------------------------------------ */
/* ======================= STRESS: mechanical enquiries → Sarah (13 Dec) ======================= */
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
const CH = ['website', 'website', 'website', 'email', 'facebook', 'instagram', 'email', 'facebook', 'instagram', 'gbp', 'tiktok', 'whatsapp', 'sms', 'bmg', 'messenger', 'phone', '', undefined];
const PH = () => pick(['07700 9' + String(Math.floor(rnd() * 1e5)).padStart(5, '0'), '+44 7700 9' + String(Math.floor(rnd() * 1e5)).padStart(5, '0'), '020 8123 4567', '', null, 'not a number', '0044 7700 900111', '01234']);
const EM = () => pick(['sam@example.com', '', null, 'nope', 'a@b', 'x.y@kith.co.uk']);
const WHAT = ['front brakes grinding', 'full service and MOT', 'rear bumper scratched', 'accident claim, bumper smashed', 'clutch slipping', '', 'where is my invoice', 'dpf light on', 'van fleet service x5', 'ok', '🙂'];
const CT = ['', 'Retail', '', 'Retail', '', 'Retail', 'Trade', 'B2B', 'Fleet', 'Insurance', 'warranty', 'AA', undefined];
const flagsOf = text => ({ mech: /MECH/.test(text), body: /BODY/.test(text), amb: /AMB/.test(text), work: !/NOWORK/.test(text) });
const triage = body => { const f = flagsOf(String(body.text || '') + ' ' + JSON.stringify(body.prev_messages || []));
  return { category: f.amb ? 'ambiguous' : 'adviser', routed_to_roles: ['adviser'], is_work_enquiry: f.work, is_mechanical: f.mech, is_bodywork: f.body,
    is_rapid_fire: rnd() < 0.7, is_ambiguous: f.amb, suggested_reply: 'Thanks, we have your enquiry.', priority: 'normal', confidence: 'high' }; };
const adviser = () => ({ reply: 'Hi — that is usually {{RANGE}}. Want me to book you in?', wants_range: true, job_for_range: 'front pads', fields: { name: 'Sam', reg: 'AB12CDE', what: 'brakes' }, handover: null, intent: 'price' });

function scenario(name, props, N) {
  console.log('\n' + name);
  const t0 = Date.now();
  const w = world({ props: Object.assign({ AUTOPILOT: 'on' }, props), triage, adviser, window: [] });
  const leads = [];
  for (let i = 0; i < N; i++) {
    const tags = [rnd() < 0.6 ? 'MECH' : '', rnd() < 0.2 ? 'BODY' : '', rnd() < 0.1 ? 'AMB' : '', rnd() < 0.15 ? 'NOWORK' : ''].join(' ');
    const ago = Math.floor(rnd() * 20) * 60e3 + 90e3, txt = pick(WHAT) + ' ' + tags;
    const l = { id: 'S' + i, name: pick(['Sam', '', null]), phone: PH(), email: EM(), reg: pick(['AB12CDE', '', null]), channel: pick(CH), what: txt,
      custType: pick(CT), t: NOW - ago, messages: [{ dir: 'in', channel: 'x', text: txt, t: NOW - ago }] };
    if (rnd() < 0.05) l.deleted = true; if (rnd() < 0.05) l.junk = true; if (rnd() < 0.05) l.noAuto = true; if (rnd() < 0.05) l.jobId = 'J' + i;
    if (rnd() < 0.05) l.messages.push(null); if (rnd() < 0.03) l.messages = [];
    leads.push(l);
  }
  w.put('__leads__', { leads }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  let errors = 0;
  for (let r = 0; r < 110; r++) { try { w.run(); } catch (e) { errors++; if (errors < 3) console.log('   run threw:', e.message); } }
  ok(!errors, name + ': no run crashed (' + errors + ')');
  const L = w.get('__leads__').leads, box = w.get('__outbox__').msgs || [];
  const by = {}; box.forEach(m => { (by[m.leadId] = by[m.leadId] || []).push(m); });
  let routed = 0, bad = [], dbl = [], ranges = [], routeBad = [], replies = 0;
  const ukMob = p => /^447\d{9}$/.test(w.ctx.apIntl(p) || '');
  const isEm = e => w.ctx.apIsEmail(e);
  L.forEach(l => {
    const t = l.triage || {}, ms = by[l.id] || [];
    if (t.toSarahAt) {
      routed++;
      const why = [];
      if (!/^(website|email|facebook|instagram|messenger|gbp|tiktok)$/.test(l.channel)) why.push('channel ' + l.channel);
      if (!t.is_mechanical || t.is_bodywork || t.is_ambiguous || !t.is_work_enquiry) why.push('flags');
      if (/trade|b2b|fleet|insurance|warranty|aa/i.test(l.custType || '')) why.push('custType ' + l.custType);
      if (!ukMob(l.phone) && !isEm(l.email)) why.push('unreachable');
      if (l.deleted || l.junk || l.noAuto) why.push('dead lead');
      if (why.length) bad.push(l.id + ':' + why.join(','));
      if (ms.some(m => /^triage_/.test(m.kind))) dbl.push(l.id);
    }
    const rng = ms.filter(m => /£\d/.test(m.text || ''));
    if (rng.length > 1) ranges.push(l.id + ' x' + rng.length);
    ms.filter(m => m.kind === 'agent_reply').forEach(m => {
      replies++;
      if (m.route[0] === 'email' && !(isEm(m.email) && m.subject)) routeBad.push(l.id + ' email w/o address');
      if (m.route[0] === 'whatsapp' && l.channel !== 'whatsapp' && l.channel !== 'sms' && !ukMob(m.to || l.phone)) routeBad.push(l.id + ' WA to non-mobile ' + l.phone);
      if (m.route[0] === 'email' && ukMob(l.phone) && !(props.WA_PAUSE && !props.TWILIO_SID)) routeBad.push(l.id + ' emailed although mobile');
    });
    if (ms.filter(m => m.kind === 'agent_reply').length > 1) ranges.push(l.id + ' agent replied ' + ms.filter(m => m.kind === 'agent_reply').length + 'x to 1 message');
  });
  ok(!bad.length, name + ': only the right leads go to Sarah ' + bad.slice(0, 5).join(' | '));
  ok(!dbl.length, name + ': Sarah leads get no triage ack/range too ' + dbl.slice(0, 5).join(','));
  ok(!ranges.length, name + ': never two ranges / two replies to one message ' + ranges.slice(0, 5).join(','));
  ok(!routeBad.length, name + ': replies go the right way ' + routeBad.slice(0, 5).join(' | '));
  console.log('   ' + N + ' leads → ' + routed + ' to Sarah, ' + replies + ' Sarah replies, ' + box.length + ' messages, ' + (Date.now() - t0) + ' ms');
  return { w, L };
}
const A = scenario('Normal (WhatsApp working)', {}, 300);
ok(A.L.filter(l => l.triage && l.triage.toSarahAt).length > 5, 'a good number were routed');
scenario('WhatsApp paused, no Twilio', { WA_PAUSE: 'in review' }, 200);
scenario('WhatsApp paused, Twilio set', { WA_PAUSE: 'in review', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' }, 200);
const off = scenario('AP_SARAH_ALL off', { AP_SARAH_ALL: 'off' }, 150);
ok(!off.L.some(l => l.triage && l.triage.toSarahAt), 'switch off → nobody routed');
scenario('Sarah switched off (AP_AGENT off)', { AP_AGENT: 'off' }, 150);

// Follow-up: the customer answers → Sarah replies once more, not twice; re-triage keeps her
{
  console.log('\nCustomer replies after Sarah');
  const w = A.w, leads = w.get('__leads__').leads, picked = leads.filter(l => l.triage && l.triage.toSarahAt && l.agent && l.agent.lastReplyAt).slice(0, 20);
  picked.forEach(l => { const back = 15 * 60e3; l.messages.forEach(m => { if (m && m.t) m.t -= back; }); l.t -= back; ['lastReplyAt', 'lastInAt', 'at'].forEach(k => { if (l.agent[k]) l.agent[k] = typeof l.agent[k] === 'number' ? l.agent[k] - back : new Date(Date.parse(l.agent[k]) - back).toISOString(); });
    l.messages.push({ dir: 'in', channel: l.channel, text: 'yes please book me in MECH', t: Date.now() - 3 * 60e3 }); });
  w.put('__leads__', { leads });
  const before = (w.get('__outbox__').msgs || []).filter(m => m.kind === 'agent_reply').length;
  for (let r = 0; r < 20; r++) w.run();
  const L2 = w.get('__leads__').leads, box = w.get('__outbox__').msgs;
  const after = box.filter(m => m.kind === 'agent_reply').length;
  ok(picked.length >= 5, 'enough chats picked (' + picked.length + ')');
  ok(after - before === picked.length, 'each reply answered exactly once (' + (after - before) + ' for ' + picked.length + ')');
  ok(picked.every(p => { const l = L2.find(x => x.id === p.id); return l.triage && l.triage.toSarahAt; }), 're-triage keeps them with Sarah');
  ok(!box.some(m => picked.some(p => p.id === m.leadId) && /^triage_/.test(m.kind)), 'no triage message on the follow-up');
}
console.log('\n' + (fail ? '✗ ' : '✓ ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
