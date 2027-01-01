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
    AUTOPILOT: 'test', AP_TOCRM: 'off', AP_FUNNEL: 'off' }, opts.props || {});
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
      if (/signedOff/.test(q.get('or') || '')) { const from = +(q.get('or').match(/estimateSentMs\.gte\.(\d+)/) || [])[1];
        return resp(200, Object.keys(rows).filter(id => { const d = rows[id].data || {}; return +d.estimateSentMs >= from || (d.stage === 'contacted' && d.signedOff === true); }).map(id => ({ id, data: rows[id].data }))); }
      if (q.get('or') && /phone\.ilike/.test(q.get('or'))) { const last = (q.get('or').match(/ilike\.\*(\d+)\*/) || [])[1] || '';
        return resp(200, Object.keys(rows).filter(id => { const d = rows[id].data || {}; return String(d.phone || '').replace(/\D/g, '').endsWith(last) || String(d.waNumber || '').replace(/\D/g, '').endsWith(last); })
          .map(id => { const d = rows[id].data; return { id, data: d, stage: d.stage, merged: d.mergedInto || null, del: d.deleted ? 'true' : null, up: d.updatedAt || '' }; })); }
      if (/^like\.__qp_/.test(q.get('id') || '')) return resp(200, Object.keys(rows).filter(id => id.startsWith('__qp_') && rows[id].data && rows[id].data.done == null)
        .map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at })));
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
      if (q.get('data->callMe->>at')) { const from = +q.get('data->callMe->>at').replace(/^gte\./, '');
        return resp(200, Object.keys(rows).filter(id => rows[id].data && rows[id].data.callMe && +rows[id].data.callMe.at >= from).map(id => ({ id, data: rows[id].data, updated_at: rows[id].updated_at }))); }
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
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, getProperties: () => Object.assign({}, props), deleteProperty: k => { delete props[k]; } }) },
    UrlFetchApp,
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Utilities: { sleep() {}, base64Encode: x => Buffer.from(String(x)).toString('base64'), formatDate: (d, tz, f) => {
      const p = k => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Europe/London' }, k)).format(d);
      if (f === 'yyyy-MM-dd') return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);
      if (f === 'u') return String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p({ weekday: 'short' })) + 1);
      if (f === 'H') return String(parseInt(p({ hour: '2-digit', hour12: false }), 10) % 24);
      if (f === 'm') return String(parseInt(p({ minute: '2-digit' }), 10));
      if (f === 'HH:mm') return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);   // 26 Dec: missing → failed on the 24th–31st
      if (f === 'EEE d MMM') return p({ weekday: 'short' }) + ' ' + parseInt(p({ day: 'numeric' }), 10) + ' ' + p({ month: 'short' });
      return d.toLocaleString('en-GB', { timeZone: 'Europe/London', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); } },
    CacheService: { getScriptCache: () => cache },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'kith-relay.gs'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'kith-autopilot.gs'), 'utf8'), ctx);
  ctx.TWILIO_STOPPED = false;   // 21 Dec: live Twilio is stopped; the tests still check the sending code
  ctx.AP_CUSTOMER_SMS = opts.custSms !== false;   // 29 Dec: live = false (WhatsApp only); most tests still check the text fallback
  // the fake Meta knows which numbers are inside the 24-hour window; the real code works it out from the chats
  if (!opts.realWindow) ctx.apWindowOpen = (to) => W.open.has(String(to).replace(/\D/g, ''));
  return { ctx, cache, rows, put, calls, props, W, run: () => ctx.autopilotRun(), get: id => rows[id] && rows[id].data };
}

const NOW = Date.now(), H = 3600e3;
const lead = (o) => Object.assign({ id: 'L1', name: 'Sam Jones', phone: '07700 900123', reg: 'AB12CDE', make: 'Ford', model: 'Focus',
  channel: 'website', what: 'front brakes grinding', t: NOW - 60e3,
  messages: [{ dir: 'in', channel: 'website', text: 'front brakes grinding', t: NOW - 60e3, at: 'now' }] }, o || {});
const job = (o) => Object.assign({ id: 'J100001', name: 'Mr Alex Brown', phone: '07700 900456', reg: 'XY34ZZZ', make: 'BMW', model: '320d',
  work: 'Front brake pads and discs', stage: 'intake', stageAt: NOW - 5 * 60e3, custType: 'Retail', source: 'Website',   /* 17 Dec: was 'Phone Call' — phone-call jobs now get no range */
  fromIntakeApp: true, wa: true, log: [] }, o || {});

/* ------------------------------------------------------------------------ */
console.log('1. Test mode: a website lead is triaged and the range queued, nothing sent');
{
  const w = world();
  w.put('__leads__', { leads: [lead()] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', { live: { whatsapp: true } });
  const out = w.run();
  const l = w.get('__leads__').leads[0], box = w.get('__outbox__').msgs;
  ok(out.mode === 'test', 'mode is test by default');
  ok(out.triaged === 1, 'one lead triaged');
  ok(l.triage && l.triage.rapidFireSentAt && l.triage.rapidFireRange.lo === 180 && l.triage.rapidFireRange.hi === 250, 'range recorded on the lead (rounded)');
  ok(l.triage.text_hash && l.triage.by === 'autopilot', 'triage hash + who');
  ok(box.some(m => m.kind === 'triage_rapid_fire' && m.status === 'queued' && m.to === '447700900123'), 'range queued to the customer');
  ok(box.some(m => m.kind === 'staff_ping' && m.to === '2348126024190'), 'adviser pinged (queued)');
  ok(l.messages.some(m => m.dir === 'out' && m.status === 'queued' && /£150–£210 \+ VAT/.test(m.text)), 'range in the lead thread (ex VAT)');
  ok(w.calls.meta.length === 0, 'nothing sent to WhatsApp in test mode');
  ok(out.wouldSend >= 2, 'reports what would be sent');
  const hb = w.get('__msgcfg__');
  ok(hb.autopilot && hb.autopilot.mode === 'test' && hb.live.whatsapp === false, 'heartbeat written (test mode: WhatsApp not live)');
  const out2 = w.run();
  ok(out2.triaged === 0 && w.calls.triage.length === 1 && w.get('__outbox__').msgs.length === box.length, 'second run does nothing new');
}

console.log('2. Ambiguous, STOP and ack routes');
{
  const w = world({ triage: b => /cheap/.test(b.text) ? { category: 'unsure', is_ambiguous: true, suggested_reply: '' }
    : { category: 'parts', routed_to_roles: ['parts'], is_rapid_fire: false, suggested_reply: 'Thanks — Giles will come back to you on parts.' } });
  w.put('__leads__', { leads: [
    lead({ id: 'A', what: 'cheap?', messages: [{ dir: 'in', text: 'cheap?', t: NOW - 1000 }] }),
    lead({ id: 'B', what: 'need a part', phone: '07700 900777', messages: [{ dir: 'in', text: 'do you sell wishbones', t: NOW - 1000 }] }),
    lead({ id: 'C', what: '', messages: [{ dir: 'in', text: 'STOP', t: NOW - 1000 }] }),
    lead({ id: 'OLD', messages: [{ dir: 'in', text: 'old one', t: NOW - 3 * 864e5 }] })
  ] });
  w.put('__outbox__', { msgs: [] });
  w.run();
  const L = id => w.get('__leads__').leads.find(x => x.id === id);
  const box = w.get('__outbox__').msgs;
  ok(L('A').triage && !box.some(m => m.leadId === 'A'), 'ambiguous: triaged, nothing queued');
  ok(box.some(m => m.leadId === 'B' && m.kind === 'triage_ack'), 'parts enquiry gets the ack');
  ok(box.filter(m => m.leadId === 'B' && m.kind === 'staff_ping').length === 3, 'parts staff with numbers pinged (Harith, Paul, Sudha)');
  ok(L('C').triage && L('C').triage.optedOut && !box.some(m => m.leadId === 'C'), 'STOP: opted out, nothing queued');
  ok(!L('OLD').triage, 'leads with nothing new in 24h are left alone');
}

console.log('3. Intake jobs: who gets a range');
{
  const w = world();
  w.put('__leads__', { leads: [lead({ id: 'LX', phone: '07700 900999', triage: { rapidFireSentAt: 'x' } })] });
  w.put('__outbox__', { msgs: [] });
  const cases = {
    J1: {}, J2: { custType: 'Trade', isB2B: true }, J3: { source: 'Walk In' }, J4: { work: 'MOT only' },
    J5: { stageAt: NOW - 30 * H }, J6: { phone: '020 8123 4567' }, J7: { phone: '07700 900999' },
    J8: { work: 'DIAGNOSTIC FIRST — brakes' }, J9: { custType: 'AA Smart', isAA: true }, J10: { work: 'Rear bumper scuff' },
    J11: { work: 'Rear bumper scuff', damagePanels: ['Rear bumper'] }, J12: { jobType: 'recovery', work: 'Recovery: A → B' },
    J13: { rangeSentAt: 'earlier' }, J14: { stage: 'labour' }, J15: { custType: 'Warranty', isWarrantyCo: true }, J16: { wa: false }
  };
  Object.keys(cases).forEach(id => w.put(id, job(Object.assign({ id }, cases[id]))));
  const out = w.run();
  const drafted = Object.keys(cases).filter(id => w.get(id).autopilotDraft);
  ok(JSON.stringify(drafted) === JSON.stringify(['J1', 'J11']), 'eligible: retail phone-in + bodywork with damage picker; got ' + drafted);
  ok(w.calls.meta.length === 0, 'test mode sends nothing');
  ok(/would send the range £180–£250/.test(w.get('J1').log.slice(-1)[0].s), 'job log says what would be sent');
  ok(!w.get('J1').rangeSentAt && w.get('J1').stage === 'intake', 'test mode leaves the job where it is');
  ok(w.get('J1').brainAI && w.get('J1').brainAI.source === 'autopilot', 'Brain result cached on the job');
  w.run();
  ok(w.calls.brain.length === 2, 'drafts are not repeated');
  const why = w.ctx.apRangeWhyNot;
  const L = w.get('__leads__').leads;
  ok(w.get('J2').stage === 'labour' && w.get('J2').rangeSkipped === 'B2B' && /Trade \/ B2B/.test(w.get('J2').log.slice(-1)[0].s), 'trade job: no range, straight to 2 · Labour Estimate (16 Dec)');
  ok(/trade/.test(why(Object.assign({}, w.get('J2'), { stage: 'intake', rangeSkipped: '' }), L, NOW)) && /walk-in/.test(why(w.get('J3'), L, NOW)) && /fixed price/.test(why(w.get('J4'), L, NOW)), 'reasons: trade, walk-in, fixed price');
  ok(/too old/.test(why(w.get('J5'), L, NOW)) && /UK mobile/.test(why(w.get('J6'), L, NOW)) && /inbox/.test(why(w.get('J7'), L, NOW)), 'reasons: old, landline, inbox handled');
  ok(/safety/.test(why(w.get('J8'), L, NOW)) && /bodywork/.test(why(w.get('J10'), L, NOW)) && /recovery/.test(why(w.get('J12'), L, NOW)), 'reasons: safety, bodywork, recovery');
  // 15 Dec 2026: a website instant-quote job has no stageAt — only an ISO time on its first log line. It's new, not "too old".
  const web = { stage: 'intake', work: 'Starlight headliner', custType: 'Retail', phone: '07700 900123', log: [{ at: new Date(NOW - 60e3).toISOString(), by: 'Website', text: 'Estimate sent' }] };
  ok(!/too old/.test(why(web, L, NOW)), 'website job with no stageAt is not "too old" (' + why(web, L, NOW) + ')');
  ok(w.ctx.apJobStartMs({ stageAt: NOW - 5 }) === NOW - 5 && w.ctx.apJobStartMs({ createdAt: new Date(NOW).toISOString() }) === NOW && w.ctx.apJobStartMs({}) === 0, 'start time: stageAt, createdAt, none');
}

console.log('4. On: the intake range goes out, template outside the window');
{
  const w = world({ props: { AUTOPILOT: 'on' } });
  w.put('__leads__', { leads: [] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', { live: { whatsapp: true } });
  w.put('J1', job({ id: 'J1' }));
  const out = w.run();
  const j = w.get('J1');
  ok(out.ranges === 1, 'one range sent');
  ok(w.calls.meta.length === 2 && w.calls.meta[0].type === 'text' && w.calls.meta[1].type === 'template', 'free text refused, template used');
  const t = w.calls.meta[1].template;
  ok(t.name === 'kith_price_range_exvat' && JSON.stringify(t.components[0].parameters.map(p => p.text)) === '["Alex","150","210"]', 'template params: first name (title dropped), lo, hi');
  ok(j.rangeSentAt && j.rangeLow === 180 && j.rangeHigh === 250 && j.rangeSentBy === 'Autopilot', 'range recorded like the CRM button');
  ok(j.stage === 'range' && j.stageHistory.slice(-1)[0].stage === 'range', 'moved to Price Range');
  ok(j.waMsgs[0].kind === 'range' && /^wamid/.test(j.waMsgs[0].id), 'message id kept for the ticks');
  w.run();
  ok(w.calls.meta.length === 2, 'never sent twice');
}

console.log('5. On: the outbox empties — inbox replies and your approved quote');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900123'] });
  w.put('__msgcfg__', { live: { whatsapp: true } });
  w.put('J7', job({ id: 'J7', stage: 'contacted', quote: 412.5, msgOutbox: [{ id: 'MSGQ', status: 'queued' }] }));
  w.put('__leads__', { leads: [lead({ id: 'L9', triage: { text_hash: 'x', rapidFireRange: { lo: 90, hi: 120 } },
    messages: [{ dir: 'in', text: 'hi', t: NOW - 3 * 864e5 }, { dir: 'out', msgId: 'MSGR', status: 'queued', text: 'range' }] })] });
  w.put('__outbox__', { msgs: [
    { id: 'MSGR', kind: 'triage_rapid_fire', leadId: 'L9', to: '447700900123', route: ['whatsapp', 'sms'], text: 'range', status: 'queued', t: NOW - 60e3 },
    { id: 'MSGQ', kind: 'quote', jobId: 'J7', to: '447700900456', route: ['whatsapp', 'sms'], text: 'quote text', status: 'queued', t: NOW - 60e3 },
    { id: 'MSGOLD', kind: 'triage_ack', leadId: 'L9', to: '447700900123', route: ['whatsapp'], text: 'old', status: 'queued', t: NOW - 3 * 864e5 },
    { id: 'MSGMAIL', kind: 'triage_ack', to: '', email: 'a@b.co', route: ['email'], text: 'x', status: 'queued', t: NOW - 60e3 }
  ] });
  const out = w.run();
  const box = w.get('__outbox__').msgs, M = id => box.find(m => m.id === id);
  ok(out.sent === 2, 'two sent');
  ok(M('MSGR').status === 'sent' && /autopilot/.test(M('MSGR').sentVia), 'range sent as free text inside the window');
  ok(M('MSGQ').status === 'sent' && /template/.test(M('MSGQ').sentVia), 'quote sent with the template outside the window');
  const qt = w.calls.meta.find(b => b.type === 'template');
  ok(qt.template.name === 'kith_quote_ready' && qt.template.components[0].parameters[2].text === '412.50', 'quote template carries the amount');
  ok(M('MSGOLD').status === 'queued', 'a 3-day-old message is NOT sent');
  ok(M('MSGMAIL').status === 'queued', 'email-only messages are left alone');
  ok(w.get('__leads__').leads[0].messages.find(m => m.msgId === 'MSGR').status === 'sent', 'lead thread shows sent');
  const j = w.get('J7');
  ok(j.msgOutbox[0].status === 'sent' && j.waMsgs.slice(-1)[0].kind === 'estimate' && /Quote sent/.test(j.log.slice(-1)[0].s), 'job shows the quote went');
  ok(j.estimateSentMs > 0, 'estimate marked sent so the chase clock starts');
}

console.log('5b. The quote goes with the KITH PDF');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900456'] });
  w.put('__msgcfg__', { live: { whatsapp: true } }); w.put('__leads__', { leads: [] });
  w.put('J8', job({ id: 'J8', stage: 'contacted', quote: 300, estimateDocs: [{ url: 'https://files.test/est.pdf', name: 'Estimate XY34ZZZ', kith: true }] }));
  w.put('__outbox__', { msgs: [{ id: 'MQ', kind: 'quote', jobId: 'J8', to: '447700900456', route: ['whatsapp'], text: 'Your quote', status: 'queued', t: NOW }] });
  w.run();
  const b = w.calls.meta[0];
  ok(b.type === 'document' && b.document.link === 'https://files.test/est.pdf' && b.document.filename === 'KITH Cars estimate XY34ZZZ.pdf' && b.document.caption === 'Your quote', 'inside the window: the PDF with the quote as its caption');
  const w2 = world({ props: { AUTOPILOT: 'on' } });
  w2.put('__msgcfg__', { live: { whatsapp: true } }); w2.put('__leads__', { leads: [] });
  w2.put('J8', job({ id: 'J8', stage: 'contacted', quote: 300, estimateDocs: [{ url: 'https://files.test/est.pdf', kith: true }] }));
  w2.put('__outbox__', { msgs: [{ id: 'MQ', kind: 'quote', jobId: 'J8', to: '447700900456', route: ['whatsapp'], text: 'Your quote', status: 'queued', t: NOW }] });
  w2.run();
  const t2 = w2.calls.meta.find(m => m.type === 'template');   // template straight away now (window closed)
  ok(t2 && t2.template.name === 'kith_estimate' && t2.template.components[0].type === 'header' &&
     t2.template.components[0].parameters[0].document.link === 'https://files.test/est.pdf' &&
     t2.template.components[1].parameters[2].text === '£250.00 + VAT', 'outside the window: kith_estimate template with the PDF header');
}

console.log('6. Safety stops');
{
  const w = world({ props: { AUTOPILOT: 'on' } });
  w.put('__msgcfg__', { live: { email: true } }); w.put('__leads__', { leads: [] }); w.put('__outbox__', { msgs: [] });
  w.run();
  ok(w.get('__msgcfg__').live.whatsapp === true && w.get('__msgcfg__').live.email === true, 'on + Meta details: inbox told WhatsApp is live, other switches kept');
  const wt = world();
  wt.put('__msgcfg__', { live: { whatsapp: true } });
  wt.run();
  ok(wt.get('__msgcfg__').live.whatsapp === false, 'test mode: inbox told WhatsApp is not sending');

  const w2 = world({ props: { AUTOPILOT: 'on' }, brain: () => ({ jobs: [{}], total_range: { lo: 100, hi: 130 }, safety_concern: 'brakes may fail' }) });
  w2.put('__leads__', { leads: [] }); w2.put('__outbox__', { msgs: [] }); w2.put('__msgcfg__', { live: { whatsapp: true } });
  w2.put('J1', job({ id: 'J1' }));
  w2.run(); w2.run();
  ok(w2.calls.meta.length === 0 && /safety/.test(w2.get('J1').autopilotRange.skipped), 'Brain safety concern: no range, left for a person');
  ok(w2.calls.brain.length === 1, '…and not retried every minute');

  const w3 = world({ props: { AUTOPILOT: 'off' } });
  w3.put('__msgcfg__', {}); w3.put('__leads__', { leads: [lead()] });
  w3.run();
  ok(w3.calls.triage.length === 0 && w3.get('__msgcfg__').autopilot.mode === 'off', 'off: does nothing but say so');

  const w4 = world({ props: { AUTOPILOT: 'on', META_TOKEN: '' } });
  w4.put('__msgcfg__', { live: { whatsapp: true } }); w4.put('__leads__', { leads: [] });
  w4.put('__outbox__', { msgs: [{ id: 'M1', kind: 'triage_ack', to: '447700900123', route: ['whatsapp'], text: 'x', status: 'queued', t: NOW }] });
  w4.put('J1', job({ id: 'J1' }));
  const o4 = w4.run();
  ok(w4.calls.meta.length === 0 && o4.notes.some(n => /META_TOKEN/.test(n)), 'no Meta token: nothing sent, says why');
  ok(w4.get('J1').autopilotDraft && !w4.get('J1').rangeSentAt, 'no Meta token: intake range is drafted, not marked sent');
}

console.log('7. Someone else saving at the same moment');
{
  const w = world({ props: { AUTOPILOT: 'on' }, conflictOnce: 'J1' });
  w.put('__leads__', { leads: [] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', { live: { whatsapp: true } });
  w.put('J1', job({ id: 'J1' }));
  w.run();
  const j = w.get('J1');
  ok(j.rangeSentAt && j.touchedByOther === true, 'retries and keeps the other person’s change');
}

console.log('7b. Two runs at once');
{
  const w = world();
  w.put('__msgcfg__', {});
  w.cache.put('ap-running', 'other');
  ok(/still going/.test(w.run().skipped || ''), 'a second run backs off');
  w.cache.remove('ap-running');
  ok(!w.run().skipped && w.cache.get('ap-running') === null, 'runs and clears its marker');
}

console.log('8. Wording matches the CRM and inbox');
{
  const w = world();
  const t = w.ctx.apRangeMsg(job(), 180, 250);
  ok(/^Hi Alex, thanks for getting in touch with KITH Cars about your BMW 320d \(XY34ZZZ\)\./.test(t) && /reply YES/.test(t), 'range message wording');
  const html = fs.readFileSync(path.join(__dirname, 'kith-inbox.html'), 'utf8');
  const fn = html.match(/function triageHash\(l\) \{[\s\S]*?\n\}/)[0] + html.match(/function triageText\(l\) \{[\s\S]*?\n\}/)[0];
  const c = { }; vm.createContext(c); vm.runInContext(fn, c);
  const L = lead({ messages: [{ dir: 'in', text: 'a' }, { dir: 'out', text: 'b' }, { dir: 'in', text: 'grinding noise' }] });
  ok(c.triageHash(L) === w.ctx.apTriageHash(L), 'triage hash identical to the inbox page');
  ok(/autopilotAlive\(\)\) return;/.test(html), 'inbox page stands down while the autopilot runs');
}

console.log('9. AI adviser on WhatsApp');
const waLead = (o) => lead(Object.assign({ id: 'W1', channel: 'whatsapp', name: 'Tharsan', phone: '+447706941991', reg: '', make: '', model: '', what: 'Hi mate',
  t: NOW - 60e3, messages: [{ dir: 'in', channel: 'whatsapp', text: 'Hi mate', t: NOW - 60e3, at: 'now' }] }, o || {}));
{
  // test mode: draft in the thread, nothing queued to the customer, triage leaves it alone
  const w = world();
  w.put('__leads__', { leads: [waLead()] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  const out = w.run();
  const l = w.get('__leads__').leads[0], box = w.get('__outbox__').msgs;
  ok(out.agent === 1 && w.calls.adviser.length === 1, 'adviser called once');
  ok(w.calls.adviser[0].messages.slice(-1)[0].text === 'Hi mate' && w.calls.adviser[0].lead.name === 'Tharsan', 'adviser gets the chat and what we know');
  ok(l.messages.some(m => m.dir === 'out' && m.status === 'draft' && m.by === 'ai' && /reg/.test(m.text)), 'test mode: AI reply saved as a draft in the thread');
  ok(!box.some(m => m.to === '447706941991'), 'test mode: nothing queued to the customer');
  ok(!box.some(m => m.kind === 'staff_ping' || m.kind === 'triage_ack' || m.kind === 'triage_rapid_fire'), 'triage does not ack or ping on an AI chat');
  ok(l.agent && l.agent.hash && l.agent.mode === 'test' && l.agent.replies === 1, 'agent state recorded');
  w.run();
  ok(w.calls.adviser.length === 1, 'same message not answered twice');
}
{
  // waits for the customer to finish typing
  const w = world();
  w.put('__leads__', { leads: [waLead({ messages: [{ dir: 'in', text: 'Hi', t: NOW - 5e3 }] })] }); w.put('__outbox__', { msgs: [] });
  w.run();
  ok(w.calls.adviser.length === 0, 'no reply within 30s of the last message');
}
{
  // on: range from the Brain filled in and queued; fields filled on the lead
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'],
    adviser: () => ({ reply: 'Thanks Tharsan — front pads on that usually come to {{RANGE}} including VAT. Want us to put the exact quote together?',
      wants_range: true, job_for_range: 'front brake pads', fields: { name: 'Tharsan', reg: 'AB12CDE', what: 'front brake pads' }, handover: null, intent: 'enquiry' }) });
  w.put('__leads__', { leads: [waLead({ what: '' })] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  const l = w.get('__leads__').leads[0], box = w.get('__outbox__').msgs;
  ok(w.calls.brain.length === 1 && w.calls.brain[0].reg === 'AB12CDE' && w.calls.brain[0].complaint === 'front brake pads', 'Brain asked for the range');
  const sent = w.calls.meta.find(m => m.to === '447706941991');
  ok(sent && /£150–£210 \+ VAT\./.test(sent.text.body) && !/including VAT/.test(sent.text.body) && !/\{\{RANGE\}\}/.test(sent.text.body), 'reply sent with the Brain range');
  ok(l.reg === 'AB12CDE' && l.what === 'front brake pads', 'reg and job filled in on the lead');
  ok(l.agent.rangeSent === '£180–£250', 'range remembered so it is not sent twice');
  ok(box.some(m => m.kind === 'agent_reply' && m.status === 'sent'), 'outbox shows it sent');
}
{
  // Brain fails: no guessed price, holding reply + handover
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991', '2348126024190'], brain: () => ({ error: 'nope' }),
    adviser: () => ({ reply: 'That usually comes to {{RANGE}}.', wants_range: true, job_for_range: 'service', fields: { reg: 'AB12CDE' }, handover: null }) });
  w.put('__leads__', { leads: [waLead()] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  const l = w.get('__leads__').leads[0];
  const toCust = w.calls.meta.filter(m => m.to === '447706941991');
  ok(toCust.length === 1 && !/£/.test(toCust[0].text.body) && /team will check/.test(toCust[0].text.body), 'Brain down: holding reply, no price');
  ok(l.agent.handedOverAt && w.calls.meta.some(m => m.to === '2348126024190' && /AI handover/.test(m.text.body)), 'Brain down: handed to the adviser');
}
{
  // handover on YES: staff pinged with summary, then the AI goes quiet
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991', '2348126024190'],
    adviser: () => ({ reply: 'Brilliant — one of the team will be in touch shortly to book you in.', wants_range: false, fields: {},
      handover: { to: 'adviser', reason: 'said yes to the range', summary: 'Tharsan, AB12CDE, front pads, said YES to £180–£250', priority: 'normal' }, intent: 'go_ahead' }) });
  w.put('__leads__', { leads: [waLead({ messages: [{ dir: 'in', text: 'yes please', t: NOW - 60e3 }] })] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  const out = w.run();
  const l = w.get('__leads__').leads[0];
  ok(out.handovers === 1 && l.agent.handedOverAt && l.agent.handover.to === 'adviser' && l.agent.handover.pinged[0] === 'Ali', 'handover recorded');
  const ping = w.calls.meta.find(m => m.to === '2348126024190');
  ok(ping && /said YES/.test(ping.text.body) && /Why: said yes/.test(ping.text.body), 'staff ping carries the summary');
  // a new message after handover: the AI stays quiet
  const L = w.get('__leads__');
  L.leads[0].messages.push({ dir: 'in', text: 'what time?', t: NOW - 50e3 }); w.put('__leads__', L);
  w.run();
  ok(w.calls.adviser.length === 1, 'after handover the AI does not reply');
  // estimator handover goes to the estimators with numbers (Elvis, Paul)
  const w2 = world({ adviser: () => ({ reply: 'Thanks for the photos — our estimator will price it up.', fields: {}, handover: { to: 'estimator', reason: 'bodywork photos', summary: 'scratch rear bumper' } }) });
  w2.put('__leads__', { leads: [waLead()] }); w2.put('__outbox__', { msgs: [] });
  w2.run();
  ok(['254791757606', '2347069265766'].every(n => w2.get('__outbox__').msgs.some(m => m.kind === 'staff_ping' && m.to === n)), 'estimators Elvis + Paul pinged');
}
{
  // Take over / STOP / not WhatsApp
  const w = world();
  w.put('__leads__', { leads: [
    waLead({ id: 'P', agent: { paused: 'Logan' } }),
    waLead({ id: 'S', phone: '+447700900321', messages: [{ dir: 'in', text: 'STOP', t: NOW - 60e3 }] }),
    waLead({ id: 'R', phone: '+447700900322', messages: [{ dir: 'in', text: 'hi', t: NOW - 90e3 }, { dir: 'out', text: 'staff said hi', t: NOW - 40e3 }] })
  ] }); w.put('__outbox__', { msgs: [] });
  w.run();
  const L = id => w.get('__leads__').leads.find(x => x.id === id);
  ok(!w.calls.adviser.length, 'paused, STOP and staff-replied chats: adviser not called');
  ok(L('S').agent && L('S').agent.optedOut, 'STOP recorded');
  ok(L('P').triage && w.get('__outbox__').msgs.some(m => m.leadId === 'P'), 'taken-over chat goes back to the normal triage flow');
}
{
  // adviser keeps failing → normal triage reply takes over
  const w = world({ adviser: () => 500 });
  w.put('__leads__', { leads: [waLead()] }); w.put('__outbox__', { msgs: [] });
  w.run(); w.run(); w.run();
  const l = w.get('__leads__').leads[0];
  ok(w.calls.adviser.length === 3 && l.agent.fallback, 'three failures → fallback');
  w.run();
  ok(w.calls.adviser.length === 3 && w.get('__outbox__').msgs.some(m => m.leadId === 'W1' && m.kind !== 'agent_reply'), 'then triage replies as before');
}

{
  // the inbox page: chip + Take over / Let AI reply
  const html = fs.readFileSync(path.join(__dirname, 'kith-inbox.html'), 'utf8');
  ok(/data-aioff/.test(html) && /data-aion/.test(html) && /function setAI/.test(html), 'inbox has Take over / Let AI reply');
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'] });
  w.put('__leads__', { leads: [waLead({ agent: { resumedAtMs: NOW - 45e3 }, messages: [{ dir: 'out', text: 'staff', t: NOW - 90e3, msgId: 'MSG1' }, { dir: 'in', text: 'ok and the price?', t: NOW - 40e3 }] })] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  ok(w.calls.adviser.length === 1, 'after "Let AI reply", older staff messages no longer keep it quiet');
}
{
  // staff numbers and [reaction]/[revoke] get no AI reply
  const w = world();
  w.put('__leads__', { leads: [
    waLead({ id: 'ST', phone: '+447514422991', messages: [{ dir: 'in', text: 'https://ebay.io/x', t: NOW - 60e3 }] }),
    waLead({ id: 'RX', phone: '+447700900555', messages: [{ dir: 'in', text: '[reaction]', t: NOW - 60e3 }] })
  ] }); w.put('__outbox__', { msgs: [] });
  w.run();
  const L = id => w.get('__leads__').leads.find(x => x.id === id);
  ok(w.calls.adviser.length === 0, 'no adviser call for a staff number or a reaction');
  ok(L('RX').agent && L('RX').agent.hash && !L('RX').agent.replies, 'reaction marked as seen, no reply');
  ok(!(L('ST').agent && L('ST').agent.replies), 'staff number left to the normal flow');
}
{
  // quotes already sent by hand / said no are cancelled, not sent twice
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900456'] });
  w.put('__msgcfg__', {}); w.put('__leads__', { leads: [] });
  w.put('JH', job({ id: 'JH', stage: 'contacted', quote: 400, estimateSentAt: '27 Nov 2026, 18:24', estimateSentVia: 'sent by hand', msgOutbox: [{ id: 'QH', status: 'queued' }] }));
  w.put('JN', job({ id: 'JN', stage: 'lost', saidNo: true, quote: 800 }));
  w.put('JS', job({ id: 'JS', stage: 'contacted', quote: 660 }));
  w.put('__outbox__', { msgs: [
    { id: 'QH', kind: 'quote', jobId: 'JH', to: '447700900456', route: ['whatsapp'], text: 'q1', status: 'queued', t: NOW - 60e3 },
    { id: 'QN', kind: 'quote', jobId: 'JN', to: '447700900456', route: ['whatsapp'], text: 'q2', status: 'queued', t: NOW - 60e3 },
    { id: 'QS', kind: 'quote', jobId: 'JS', to: '447700900456', route: ['whatsapp'], text: 'q3', status: 'queued', t: NOW - 60e3 }] });
  w.run();
  const box = w.get('__outbox__').msgs, M = id => box.find(m => m.id === id);
  ok(M('QH').status === 'cancelled' && /already sent/.test(M('QH').error), 'quote sent by hand: cancelled');
  ok(M('QN').status === 'cancelled' && /said no/.test(M('QN').error), 'customer said no: cancelled');
  ok(M('QS').status === 'sent' && w.calls.meta.filter(x => x.to === '447700900456').length === 1, 'unsent quote goes out once');
  ok(/did not send the queued quote/.test(w.get('JH').log.slice(-1)[0].s) && w.get('JH').msgOutbox[0].status === 'cancelled', 'job log says why');
}
{
  // profile names: junk is not used to greet; a typed name replaces it
  const w = world({ adviser: () => ({ reply: 'Thanks Cam!', fields: { name: 'Cam Henry', reg: 'C2RHX' } }) });
  w.put('__leads__', { leads: [waLead({ name: 'Boomboom 😎' })] }); w.put('__outbox__', { msgs: [] });
  w.run();
  const l = w.get('__leads__').leads[0];
  ok(w.calls.adviser[0].lead.name === '', 'emoji profile name not sent to the AI');
  ok(l.name === 'Cam Henry' && l.nameFrom === 'customer' && l.waName === 'Boomboom 😎', 'typed name replaces the profile name (kept as waName)');
  const c = w.ctx;
  ok(c.apRealName('Tharsan') && c.apRealName('Rose-Hazel') && c.apRealName("Gaurish O'Neil") && !c.apRealName('.') && !c.apRealName('~Sudha') && !c.apRealName('ALHAMDULILAH THANKS TO ALLAH') && !c.apRealName('APPAN(447472297879'), 'name check');
}
{
  // handed over, nobody replied for 10+ minutes: the AI answers again (no second ping within 30 min)
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991', '2348126024190'],
    adviser: b => ({ reply: 'Yes, our work comes with a 6-month warranty.', fields: {}, handover: b.lead.handed_over ? { to: 'adviser', reason: 'still haggling' } : null }) });
  w.put('__leads__', { leads: [waLead({ agent: { handedOverAt: new Date(NOW - 20 * 60e3).toISOString(), lastPingMs: NOW - 15 * 60e3, hash: 'x', replies: 2 },
    messages: [{ dir: 'in', text: 'too much', t: NOW - 20 * 60e3 }, { dir: 'out', by: 'ai', msgId: 'M-ai1', text: 'team will call', t: NOW - 19 * 60e3 }, { dir: 'in', text: '6 months warranty?', t: NOW - 12 * 60e3 }] })] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  ok(w.calls.adviser.length === 1 && w.calls.adviser[0].lead.handed_over === true, 'AI steps back in after 10 min with no staff reply');
  ok(w.calls.meta.some(m => m.to === '447706941991') && !w.calls.meta.some(m => m.to === '2348126024190'), 'customer answered, staff not pinged again within 30 min');
  const w2 = world();
  w2.put('__leads__', { leads: [waLead({ agent: { handedOverAt: new Date(NOW - 20 * 60e3).toISOString() }, messages: [{ dir: 'in', text: 'hello?', t: NOW - 3 * 60e3 }] })] });
  w2.put('__outbox__', { msgs: [] });
  w2.run();
  ok(w2.calls.adviser.length === 0, 'under 10 min: still waiting for staff');
}
{
  // a sales handover with a reg goes on the CRM as a job at 1 · Intake; an existing job gets the note
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991', '2348126024190'],
    adviser: () => ({ reply: 'Brilliant — one of the team will confirm shortly.', fields: { name: 'Saan', reg: 'MA20XNK', what: 'front and back pads and discs' },
      handover: { to: 'adviser', reason: 'said yes', summary: 'Saan MA20XNK wants pads and discs all round' }, intent: 'go_ahead' }) });
  w.put('__leads__', { leads: [waLead({ id: 'LS', name: 'Saan', messages: [{ dir: 'in', text: 'yes go ahead', t: NOW - 60e3, at: 'x' }] })] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  const l = w.get('__leads__').leads[0], j = w.get('JLLS');
  ok(j && j.stage === 'intake' && j.reg === 'MA20XNK' && j.leadId === 'LS', 'handover created the CRM job at Intake');
  ok(j && j.log.some(e => /AI \(WhatsApp\) handed over to adviser/.test(e.s)) && j.log.some(e => /yes go ahead/.test(e.s)), 'job log has the handover note and the chat');
  ok(l.jobId === 'JLLS' && l.state === 'job', 'lead linked to the job');
  // existing job: note appended, no second job
  const w2 = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991', '2348126024190'],
    adviser: () => ({ reply: 'I\'ll get the team to check.', fields: {}, handover: { to: 'adviser', reason: 'asking if ready' } }) });
  w2.put('J9', job({ id: 'J9', stage: 'inprog', log: [] }));
  w2.put('__leads__', { leads: [waLead({ id: 'LE', jobId: 'J9', messages: [{ dir: 'in', text: 'is it ready', t: NOW - 11 * 60e3 }] })] });
  w2.put('__outbox__', { msgs: [] }); w2.put('__msgcfg__', {});
  w2.run();
  ok(w2.calls.adviser.length === 1, 'chat with a job still gets an answer after 10 min');
  ok(/handed over to adviser/.test(w2.get('J9').log.slice(-1)[0].s) && w2.get('J9').stage === 'inprog', 'existing job gets the note, stage untouched');
  // 1 Dec 2026: no reg still goes into the CRM (the job says to get the reg)
  const w3 = world({ adviser: () => ({ reply: 'ok', fields: {}, handover: { to: 'adviser', reason: 'call me' } }) });
  w3.put('__leads__', { leads: [waLead({ id: 'LN' })] }); w3.put('__outbox__', { msgs: [] });
  w3.run();
  ok(w3.get('JLLN') && w3.get('JLLN').reg === '' && /No reg yet/.test(JSON.stringify(w3.get('JLLN').log)) && w3.get('__leads__').leads[0].jobId === 'JLLN', 'no reg: still a CRM job, flagged to get the reg');
  // a handover to parts (supplier / staff side) never makes a job
  const w4 = world({ adviser: () => ({ reply: 'ok', fields: {}, handover: { to: 'parts', reason: 'supplier invoice' } }) });
  w4.put('__leads__', { leads: [waLead({ id: 'LP', reg: 'AB12CDE' })] }); w4.put('__outbox__', { msgs: [] });
  w4.run();
  ok(!w4.get('JLLP') && !w4.get('__leads__').leads[0].jobId, 'parts handover: no CRM job');
  // 1 Dec 2026 (Elvis): the customer already has an open job on the same mobile → no reg-less copy
  const w5 = world({ adviser: () => ({ reply: 'ok', fields: {}, handover: { to: 'adviser', reason: 'asking about the estimate' } }) });
  const lead5 = waLead({ id: 'LM' });
  w5.put('J77', job({ id: 'J77', stage: 'signoff', reg: 'WM17VJU', phone: '0' + String(lead5.phone).replace(/\D/g, '').slice(-10), log: [] }));
  w5.put('__leads__', { leads: [lead5] }); w5.put('__outbox__', { msgs: [] });
  w5.run();
  ok(!w5.get('JLLM') && /handed over to adviser/.test(JSON.stringify(w5.get('J77').log)), 'existing open job by phone gets the note — no duplicate');
}
console.log('10. Sarah books into the CRM calendar');
{
  const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(NOW + n * 864e5));
  const wd = n => new Date(NOW + n * 864e5).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short' });
  // pick a working day 2–8 days out (not Sunday), and one that's full
  let d1 = 2; while (wd(d1) === 'Sun') d1++;
  let d2 = d1 + 1; while (wd(d2) === 'Sun') d2++;
  const mk = (adviser) => {
    const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'], adviser });
    w.put('__leads__', { leads: [waLead({ reg: 'AB12CDE', what: 'full service' })] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
    w.put('__schedcap__', { cap: { mechanical: 2, bodywork: 2 } });
    ['B1', 'B2'].forEach(id => w.put(id, { id, stage: 'booked', bookedFor: day(d2), bookSide: 'mechanical', work: 'MOT' }));   // d2 full
    w.put('B3', { id: 'B3', stage: 'done', bookedFor: day(d1), work: 'MOT' });                                                     // done doesn't count
    return w;
  };
  {
    const w = mk(b => ({ reply: 'You’re booked in for that day at 9am — see you then.', wants_range: false, fields: { name: 'Tharsan', reg: 'AB12CDE', what: 'full service' },
      handover: null, intent: 'booking', booking: { date: b.lead.free_days[0].date, time: '09:00', job: 'Full service', fixed_price: false } }));
    w.run();
    const fd = w.calls.adviser[0].lead.free_days.map(f => f.date);
    ok(fd.length >= 3 && fd.includes(day(d2)), 'a day at the car limit is still offered (1 Dec: book as many as possible)');
    ok(fd.every(ds => new Date(ds + 'T12:00:00Z').getUTCDay() !== 0), 'no Sundays offered');
    const l = w.get('__leads__').leads[0], j = w.get('JLW1');
    ok(j && j.stage === 'booked' && j.bookedFor === fd[0] && j.bookedTime === '09:00' && j.bookSide === 'mechanical', 'job on the calendar');
    ok(j && j.reg === 'AB12CDE' && j.log.some(x => /Sarah \(AI\) booked/.test(x.s)), 'job has reg + booking note');
    ok(l.jobId === 'JLW1' && l.state === 'job', 'lead linked to the job');
    const box = w.get('__outbox__').msgs;
    ok(box.some(m => m.kind === 'staff_ping' && /Sarah booked/.test(m.text) && /Exact price still to confirm/.test(m.text)), 'adviser told about the booking');
    ok(!box.some(m => m.kind === 'booking_reminder' && m.notBefore), 'no separate held reminder — the 6pm sweep sends it');
  }
  {
    // 1 Dec 2026 (Logan): a day at the car limit still takes the booking
    const w = mk(() => ({ reply: 'You’re booked in.', wants_range: false, fields: { reg: 'AB12CDE' }, handover: null, intent: 'booking',
      booking: { date: day(d2), time: '10:00', job: 'Full service' } }));
    w.run();
    ok(w.get('JLW1') && w.get('JLW1').bookedFor === day(d2), 'booked even though the day already had 2 cars');
  }
  {
    // no reg → never books
    const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'], adviser: b => ({ reply: 'Booked!', wants_range: false, fields: {}, handover: null,
      intent: 'booking', booking: { date: b.lead.free_days[0].date, time: '09:00', job: 'MOT' } }) });
    w.put('__leads__', { leads: [waLead()] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
    w.run();
    ok(!w.get('JLW1'), 'no booking without a reg');
    const sent = w.calls.meta.find(m => m.to === '447706941991');
    ok(sent && /reg/.test(sent.text.body), 'asks for the reg instead');
  }
  {
    // reminder waits, then is cancelled if the booking moved
    const w = world({ props: { AUTOPILOT: 'on' } });
    w.put('J9', { id: 'J9', stage: 'booked', bookedFor: '2026-12-02', phone: '07700 900123', name: 'Sam' });
    w.put('__leads__', { leads: [] }); w.put('__msgcfg__', {});
    w.put('__outbox__', { msgs: [
      { id: 'R1', kind: 'booking_reminder', jobId: 'J9', to: '447700900123', route: ['whatsapp'], text: 'reminder', status: 'queued', t: Date.now() + 864e5, notBefore: Date.now() + 864e5, bookedFor: '2026-12-02' },
      { id: 'R2', kind: 'booking_reminder', jobId: 'J9', to: '447700900123', route: ['whatsapp'], text: 'reminder', status: 'queued', t: Date.now() - 1000, notBefore: Date.now() - 1000, bookedFor: '2026-12-01' }] });
    w.run();
    const box = w.get('__outbox__').msgs;
    ok(box.find(m => m.id === 'R1').status === 'queued', 'future reminder not sent yet');
    ok(box.find(m => m.id === 'R2').status !== 'sent', 'reminder for a moved booking not sent');
  }
}

console.log('11. No second voice: intake range skips chats Sarah is in');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'] });
  w.put('__leads__', { leads: [waLead({ id: 'S1', reg: 'PO13VFL', agent: { hash: 'h', lastReplyAt: 'x', handedOverAt: 'y', paused: true } })] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.put('JLS1', job({ id: 'JLS1', phone: '+447706941991', reg: 'PO13VFL', work: 'Full service', by: 'AI adviser', leadId: 'S1', source: 'WhatsApp' }));
  w.put('J55', job({ id: 'J55', phone: '+447706941991', reg: 'PO13VFL', work: 'Full service', leadId: '' }));
  w.run();
  ok(!w.calls.meta.some(m => m.to === '447706941991' && /thanks for (getting in touch|your enquiry)/.test(JSON.stringify(m))), 'no rapid-fire range to a customer Sarah is talking to');
  ok(/Sarah/.test(w.ctx.apRangeWhyNot(w.get('JLS1'), [waLead({ id: 'S1', agent: { handedOverAt: 'y' } })], Date.now())), 'Sarah-made job never gets the old range text');
  ok(/Sarah/.test(w.ctx.apRangeWhyNot(w.get('J55'), [waLead({ id: 'S1', agent: { lastReplyAt: 'y' } })], Date.now())), 'any job for a customer Sarah is talking to is skipped');
}

console.log('12. Booked today: "are you on your way?" + the workshop manager list');
{
  const lond = (ms, o) => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Europe/London' }, o)).format(new Date(ms));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const hNow = parseInt(lond(Date.now(), { hour: '2-digit', hour12: false }), 10) % 24, mNow = parseInt(lond(Date.now(), { minute: '2-digit' }), 10);
  const hm = (mins) => { const t = Math.max(0, Math.min(23 * 60 + 59, hNow * 60 + mNow + mins)); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900123'] });
  w.put('__leads__', { leads: [lead({ id: 'LB', phone: '07700 900123', channel: 'whatsapp', messages: [] })] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.put('JB1', job({ id: 'JB1', stage: 'booked', bookedFor: today, bookedTime: hm(30), phone: '07700 900123', name: 'Sam Jones', reg: 'AB12CDE', make: 'Ford', model: 'Focus' }));
  w.put('JB2', job({ id: 'JB2', stage: 'booked', bookedFor: today, bookedTime: hm(180), phone: '07700 900777' }));   // too early to ask
  w.run();
  const box = w.get('__outbox__').msgs;
  if (hNow >= 7 && hNow < 21) {
    ok(box.some(m => m.kind === 'on_way' && m.to === '447700900123' && /on your way/.test(m.text) && /AB12CDE/.test(m.text)), 'customer asked if they are on their way');
    ok(!box.some(m => m.kind === 'on_way' && m.jobId === 'JB2'), 'not asked hours early');
    ok(w.get('JB1').onWayAsked === today && w.get('JB1').log.some(x => /on their way/.test(x.s)), 'job marked + logged');
    ok(w.get('__leads__').leads[0].messages.some(m => /on your way/.test(m.text)), 'question shows in the customer chat');
    if (hNow * 60 + mNow >= 450) ok(box.some(m => m.kind === 'staff_ping' && m.to === '447514422991' && /Booked in today \(2\)/.test(m.text)), 'workshop manager gets the day list');
    w.run();
    ok(w.get('__outbox__').msgs.filter(m => m.kind === 'on_way').length === 1, 'asked once only');
    // their reply goes straight to Sarah
    const l = w.get('__leads__').leads[0];
    l.messages.push({ dir: 'in', text: 'yes on my way', t: Date.now() - 60e3 }); l.jobId = 'JB1';
    ok(w.ctx.apAgentWhyNot(l, Date.now()) === '', 'Sarah answers the reply straight away');
  } else ok(true, 'outside 7am–9pm: skipped');
}

console.log('13. A range fires once — carried onto the job, never sent again');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900123'] });
  const sentAt = new Date(Date.now() - 3600e3).toISOString();
  w.put('__leads__', { leads: [
    lead({ id: 'LR', channel: 'whatsapp', jobId: 'JR1', agent: { brain: { lo: 236, hi: 328, conf: 'medium' }, rangeSent: '£236–£328', rangeAt: sentAt, hash: 'x' } }),
    lead({ id: 'LB2', phone: '07700 900888', range: { low: 120, high: 160, basis: 'brakes' }, bot: { rangeAt: Date.now() - 7200e3 } })
  ] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.put('JR1', job({ id: 'JR1', phone: '07700 900123', leadId: 'LR', work: 'Full service' }));
  w.put('JR2', job({ id: 'JR2', phone: '07700 900888', fromLead: 'LB2', work: 'Front brakes' }));
  w.put('JR3', job({ id: 'JR3', phone: '07700 900999', work: 'Rear brakes' }));        // walk-in style: no lead range
  w.run();
  const j1 = w.get('JR1'), j2 = w.get('JR2');
  ok(j1.rangeSentAt === sentAt && j1.rangeLow === 236 && j1.rangeHigh === 328 && j1.rangeSentBy === 'Sarah (AI)', 'Sarah’s range carried onto the job');
  ok(j2.rangeSentAt && j2.rangeLow === 120 && j2.rangeSentBy === 'Bot', 'inbox bot range carried onto the job');
  ok(j1.log.some(x => /no second range/.test(x.s)), 'logged on the job');
  ok(!w.calls.meta.some(m => /thanks for getting in touch/.test(JSON.stringify(m)) && (m.to === '447700900123' || m.to === '447700900888')), 'no second range sent');
  ok(!/Sarah|Bot|Triage/.test(w.get('JR3').rangeSentBy || ''), 'job with no lead range is priced the normal way');
  w.run();
  ok(w.get('JR1').log.filter(x => /no second range/.test(x.s)).length === 1, 'carried once');
}

console.log('14. Sarah sets the customer type');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'],
    adviser: () => ({ reply: 'Thanks — I’ll get the team to look at the fleet pricing.', wants_range: false, fields: { reg: 'AB12CDE', what: '3 vans serviced' },
      handover: { to: 'adviser', reason: 'fleet account', summary: 'Fleet of vans', priority: 'normal' }, intent: 'enquiry', customer_type: 'Fleet' }) });
  w.put('__leads__', { leads: [waLead({ reg: 'AB12CDE', what: 'vans' })] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  const j = w.get('JLW1');
  ok(j && j.custType === 'Fleet' && j.fleetAccount === true && j.custTypeBy === 'Sarah (AI)', 'job made by Sarah has her customer type');
  ok(w.get('__leads__').leads[0].agent.custType === 'Fleet', 'kept on the chat');
}

console.log('15. Booked but not arrived 30 min after the time');
{
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const lond = o => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Europe/London' }, o)).format(new Date());
  const hNow = parseInt(lond({ hour: '2-digit', hour12: false }), 10) % 24, mNow = parseInt(lond({ minute: '2-digit' }), 10);
  const t = hNow * 60 + mNow - 60; const hm = String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  if (hNow >= 8 && hNow < 21) {
    const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900123'] });
    w.put('__leads__', { leads: [] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', { workshopDayList: today });
    w.put('JN1', job({ id: 'JN1', stage: 'booked', bookedFor: today, bookedTime: hm, onWayAsked: today, phone: '07700 900123', name: 'Sam Jones', reg: 'AB12CDE' }));
    w.put('JN2', job({ id: 'JN2', stage: 'checkin', bookedFor: today, bookedTime: hm, onWayAsked: today, phone: '07700 900777' }));   // arrived
    w.run();
    const box = w.get('__outbox__').msgs;
    ok(box.some(m => m.kind === 'late' && m.to === '447700900123' && /still coming/.test(m.text)), 'customer nudged');
    ok(box.some(m => m.kind === 'staff_ping' && m.to === '447514422991' && /Not arrived/.test(m.text)), 'workshop manager told');
    ok(!box.some(m => m.jobId === 'JN2' && m.kind === 'late'), 'checked-in car left alone');
    w.put('JN3', job({ id: 'JN3', stage: 'signoff', bookedFor: today, bookedTime: hm, phone: '07700 900555', name: 'Kim' }));   // never asked "on your way"
    w.run();
    ok(w.get('__outbox__').msgs.filter(m => m.kind === 'late' && m.jobId === 'JN1').length === 1, 'nudged once only');
    ok(w.get('__outbox__').msgs.some(m => m.kind === 'late' && m.jobId === 'JN3'), 'late car nudged even if it was never asked "on your way"');
  } else ok(true, 'outside hours: skipped');
}

console.log('16. Day-before reminder for every car on tomorrow’s calendar (6pm–9pm)');
{
  const lond = o => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Europe/London' }, o)).format(new Date());
  const hNow = parseInt(lond({ hour: '2-digit', hour12: false }), 10) % 24;
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(Date.now() + 864e5));
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900123'] });
  w.put('__leads__', { leads: [] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.put('JT1', job({ id: 'JT1', stage: 'signoff', bookedFor: tomorrow, bookedTime: '09:30', phone: '07700 900123', name: 'Kevi Adu', reg: 'GH06BOY' }));
  w.put('JT2', job({ id: 'JT2', stage: 'inprog', bookedFor: tomorrow, phone: '07700 900777' }));   // already in
  w.run();
  const box = w.get('__outbox__').msgs;
  if (process.env.FORCE_REMIND || (hNow >= 18 && hNow < 21)) {
    ok(box.some(m => m.kind === 'booking_reminder' && m.to === '447700900123' && /tomorrow at 9:30am/.test(m.text) && /GH06BOY/.test(m.text)), 'reminder sent');
    ok(!box.some(m => m.kind === 'booking_reminder' && m.jobId === 'JT2'), 'car already in the workshop skipped');
    w.run(); ok(w.get('__outbox__').msgs.filter(m => m.kind === 'booking_reminder').length === 1, 'once only');
  } else ok(!box.some(m => m.kind === 'booking_reminder'), 'outside 6pm–9pm: no reminder yet');
}

console.log('17. 24-hour window worked out from the chats (Meta accepts free text outside it, then fails it)');
{
  const w = world({ props: { AUTOPILOT: 'on' }, realWindow: true });
  w.put('__leads__', { leads: [lead({ id: 'LW', phone: '07700 900321', messages: [{ dir: 'in', t: Date.now() - 30 * 3600e3, text: 'hi' }] })] });
  w.put('__msgcfg__', {});
  w.put('__outbox__', { msgs: [{ id: 'S1', kind: 'staff_ping', to: '447700900321', route: ['whatsapp'], text: 'Joseph here', status: 'queued', t: Date.now() - 1000 },
                               { id: 'S2', kind: 'staff_ping', to: '447700900999', route: ['whatsapp'], text: 'never messaged us', status: 'queued', t: Date.now() - 1000 }] });
  w.run();
  const sends = w.calls.meta.filter(m => m.to === '447700900321' || m.to === '447700900999');
  ok(sends.length >= 2 && sends.every(m => m.type === 'template'), 'no message in 23h → template first (got ' + sends.map(m => m.type).join(',') + ')');
}

console.log('18. Sarah always has days to offer — the soonest working days, busy or not');
{
  const w = world({ jobs: [] });
  const ctx = w.ctx || w;
  const now = Date.UTC(2026, 11, 1, 10, 0, 0);          // Tue 1 Dec 2026, 10:00
  ctx._apCal = { jobs: ['a','b','c'].map(x => ({ id: x, stage: 'booked', bookedFor: '2026-12-02', bookSide: 'mechanical' }))
    .concat(['d','e','f'].map(x => ({ id: x, stage: 'booked', bookedFor: '2026-12-01', bookSide: 'mechanical' }))), cap: { mechanical: 3, bodywork: 2 } };
  const f = ctx.apFreeDays('mechanical', 6, now);
  ok(f.length === 6, 'always 6 days, even when some are at the limit (got ' + f.length + ')');
  ok(f[0].date === '2026-12-01' && f[0].full && f[1].date === '2026-12-02', 'today and tomorrow offered even with 3 cars on (got ' + f.map(x => x.date).join(',') + ')');
  ok(!f.some(x => x.date === '2026-12-06'), 'no Sundays');
  ctx._apCal = null; ctx.apCalendar = () => { throw new Error('read failed'); };
  ok(ctx.apFreeDays('mechanical', 6, now).length === 6, 'calendar unreadable: still offers working days');
}

console.log('19. Someone types on the KITH phone → Sarah stays out of that chat');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'] });
  w.put('__leads__', { leads: [waLead({ messages: [
    { dir: 'in', channel: 'whatsapp', text: 'How much for the bumper?', t: NOW - 40 * 60e3 },
    { dir: 'out', channel: 'whatsapp', text: '£245 ex vat', t: NOW - 30 * 60e3, by: 'KITH phone (WhatsApp app)', fromPhone: true },
    { dir: 'in', channel: 'whatsapp', text: 'Okay great, I will get back to you', t: NOW - 20 * 60e3 }] })] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  ok(w.calls.adviser.length === 0, 'Sarah does not answer, even after the 10-minute staff wait');
  ok(w.ctx.apAgentWhyNot(w.get('__leads__').leads[0], NOW) === 'a person is chatting from the KITH phone', 'reason shown');
  const l2 = Object.assign({}, w.get('__leads__').leads[0], { agent: { resumedAtMs: NOW - 10 * 60e3 } });
  ok(w.ctx.apAgentWhyNot(l2, NOW) !== 'a person is chatting from the KITH phone', '"Let Sarah reply" switches her back on');
}
{
  // Sarah's reply already queued, then the team replies from the phone → hers is cancelled
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'] });
  w.put('__leads__', { leads: [waLead({ messages: [
    { dir: 'in', channel: 'whatsapp', text: 'How much?', t: NOW - 3 * 60e3 },
    { dir: 'out', channel: 'whatsapp', text: '£245 ex vat', t: NOW - 60e3, fromPhone: true }] })] });
  w.put('__outbox__', { msgs: [{ id: 'm-ai1', kind: 'agent_reply', leadId: 'W1', to: '447706941991', route: ['whatsapp'], status: 'queued', text: 'I will pass this to the estimator', t: NOW - 2 * 60e3 }] });
  w.put('__msgcfg__', {});
  w.run();
  ok(!w.calls.meta.some(m => m.to === '447706941991' && /estimator/.test(JSON.stringify(m))), 'queued Sarah message not sent');
}

console.log('20. Trade contact: Sarah stays out, no automatic messages, quotes still go');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'] });
  w.put('__leads__', { leads: [waLead({ quiet: { by: 'Logan' } })] });
  w.put('__outbox__', { msgs: [
    { id: 'q-ai1', kind: 'agent_reply', leadId: 'W1', to: '447706941991', route: ['whatsapp'], status: 'queued', text: 'auto hello', t: NOW - 60e3 },
    { id: 'q-rdy', kind: 'car_ready', to: '447706941991', route: ['whatsapp'], status: 'queued', text: 'car ready', t: NOW - 60e3 },
    { id: 'q-msg', kind: 'message', to: '447706941991', route: ['whatsapp'], status: 'queued', text: 'from Logan by hand', t: NOW - 60e3 }] });
  w.put('__msgcfg__', {});
  w.run();
  ok(w.calls.adviser.length === 0, 'Sarah does not answer a trade contact');
  const sent = JSON.stringify(w.calls.meta.filter(m => m.to === '447706941991'));
  ok(!/auto hello|car ready/.test(sent), 'automatic messages cancelled');
  ok(/from Logan by hand/.test(sent), 'a message a person sends still goes');
}

console.log('21. Suppliers: Sarah never replies');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'] });
  w.put('__leads__', { leads: [waLead({ name: 'Reliance Automotive Ltd', messages: [{ dir: 'in', channel: 'whatsapp', text: 'ANY UPDATE ON PAYMENT ?', t: NOW - 20 * 60e3 }] })] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  ok(w.calls.adviser.length === 0, 'no Sarah reply to a supplier');
}

console.log('22. Follow-ups: a priced chat that went quiet gets a nudge after 2 days, then one more');
{
  const ctx = world({}).ctx, so = () => '';
  const base = { id: 'F1', phone: '07706941991', name: 'Quaco Smith', make: 'BMW', model: 'X3', channel: 'whatsapp', agent: {},
    messages: [{ dir: 'out', text: 'It comes to £350 + VAT', t: NOW - 3 * 864e5 }, { dir: 'in', text: 'Thanks for the quote I\'ll get back to you', t: NOW - 3 * 864e5 + 60e3 }] };
  ok(ctx.apFollowWhyNot(base, NOW, so) === '', 'due after 2 quiet days with a price given');
  ok(ctx.apFollowWhyNot(Object.assign({}, base, { messages: [base.messages[1]] }), NOW, so) === 'no price given yet', 'no price → no follow-up');
  ok(ctx.apFollowWhyNot(Object.assign({}, base, { messages: [base.messages[0], { dir: 'in', text: 'How much for MOT too?', t: NOW - 3 * 864e5 }] }), NOW, so) === 'their question is waiting on us', 'unanswered question → not a follow-up');
  ok(ctx.apFollowWhyNot(Object.assign({}, base, { quiet: { by: 'L' } }), NOW, so) === 'skip', 'trade contact skipped');
  ok(ctx.apFollowWhyNot(Object.assign({}, base, { jobId: 'J9' }), NOW, () => 'booked') === 'booked or done', 'booked job skipped');
  ok(ctx.apFollowWhyNot(Object.assign({}, base, { agent: { outcome: 'lost', outcomeAt: NOW - 864e5 } }), NOW, so) === 'won/lost', 'won/lost skipped');
  const one = Object.assign({}, base, { agent: { followUps: [{ t: NOW - 3 * 864e5 + 2 * 60e3 }] } });
  ok(ctx.apFollowWhyNot(one, NOW, so) === 'not quiet long enough', 'second waits 5 days');
  const D = 864e5, two = (q) => Object.assign({}, base, { agent: { followUps: [{ t: NOW - 13 * D }, { t: NOW - q * D }] },
    messages: [{ dir: 'out', text: 'It comes to £350 + VAT', t: NOW - 15 * D }, { dir: 'out', text: 'nudge', t: NOW - 13 * D }, { dir: 'out', text: 'nudge 2', t: NOW - q * D }] });
  ok(ctx.apFollowWhyNot(two(8), NOW, so) === '', 'day-14 win-back due 7 days after the second nudge');
  ok(ctx.apFollowWhyNot(two(6), NOW, so) === 'not quiet long enough', 'win-back waits the full 7 days');
  ok(ctx.apFollowWhyNot(Object.assign({}, base, { agent: { followUps: [{}, {}, {}] } }), NOW, so) === 'already followed up 3 times', 'stops after three (day-14 win-back is the last)');
  // 4 Dec 2026 (live): done + paid yesterday on another job for the same number → no "checking in about the price"
  ok(/another job for this number/.test(ctx.apFollowWhyNot(base, NOW, id => id === 'num:447706941991' ? 'past' : '')), 'any booked / done / paid job on the number stops the chase');
  // the team answers Sarah's "shall I chase?"
  ctx.apIsStaff = p => /900001/.test(p);
  const ans = ctx.apFollowAnswers([{ phone: '+447700900001', messages: [{ dir: 'in', t: NOW - 60e3, text: 'chase KS53 SXL' }, { dir: 'in', t: NOW - 30e3, text: 'done AB12CDE' }] }], NOW);
  ok(ans.KS53SXL && ans.KS53SXL.go && ans.AB12CDE && !ans.AB12CDE.go, '"chase <reg>" = send it, "done <reg>" = leave it');
}

console.log('23. Two chat records for one number: a phone reply on one stops Sarah on the other');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447706941991'] });
  const a = waLead({ id: 'W1', messages: [{ dir: 'in', channel: 'whatsapp', text: 'my insurance only pays about £100', t: NOW - 20 * 60e3 }] });
  const b = waLead({ id: 'W2', messages: [{ dir: 'out', channel: 'whatsapp', text: 'Next time give us a shot', t: NOW - 30 * 60e3, fromPhone: true, by: 'KITH phone (WhatsApp app)' }] });
  w.put('__leads__', { leads: [a, b] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  ok(w.calls.adviser.length === 0, 'Sarah stays out — the phone reply is on the other record');
}

console.log('24. Every customer enquiry goes on the CRM straight away (AP_TOCRM)');
{
  const w = world({ props: { AP_TOCRM: 'on', AP_AGENT: 'off', AP_TRIAGE: 'off', AP_RANGE: 'off', AP_FOLLOWUP: 'off', AP_MANAGER: 'off' } });
  const tri = { category: 'adviser', is_ambiguous: false };
  w.put('__leads__', { leads: [
    lead({ id: 'C1', channel: 'whatsapp', phone: '+447700900301', reg: '', make: '', model: '', what: 'how much for a service on my golf', triage: tri,
      agent: { rangeSent: '£180–£250', brain: { lo: 180, hi: 250 }, rangeAt: NOW - 30e3 }, messages: [{ dir: 'in', text: 'how much for a service on my golf', t: NOW - 60e3 }] }),
    lead({ id: 'C2', channel: 'whatsapp', phone: '+447700900302', triage: { category: 'parts' }, reg: '', what: 'invoice attached', messages: [{ dir: 'in', text: 'invoice attached', t: NOW - 60e3 }] }),
    lead({ id: 'C3', channel: 'whatsapp', phone: '+447700900303', quiet: { by: 'L' }, messages: [{ dir: 'in', text: 'mate can you call me', t: NOW - 60e3 }] }),
    lead({ id: 'C4', channel: 'whatsapp', phone: '+447700900304', state: 'junk', messages: [{ dir: 'in', text: 'buy followers', t: NOW - 60e3 }] }),
    lead({ id: 'C5', channel: 'email', phone: '+447700900305', triage: tri, messages: [{ dir: 'in', text: 'old one', t: NOW - 10 * 864e5 }], t: NOW - 10 * 864e5 }),
    lead({ id: 'C6', channel: 'instagram', phone: '', triage: { category: 'unsure', is_ambiguous: true }, reg: '', make: '', model: '', what: '', messages: [{ dir: 'in', text: '🔥', t: NOW - 60e3 }] })
  ] });
  w.run();
  const leads = w.get('__leads__').leads, byId = id => leads.find(x => x.id === id);
  const j1 = w.get(byId('C1').jobId || 'none');
  ok(j1 && j1.stage === 'intake' && j1.sarahLead && j1.source === 'WhatsApp', 'WhatsApp customer → CRM job at Intake straight away, marked Sarah\'s');
  ok(j1 && j1.rangeLow === 180 && j1.rangeHigh === 250, 'Sarah\'s range is on the job');
  ['C2', 'C3', 'C4', 'C5', 'C6'].forEach(id => ok(!byId(id).jobId, id + ' stays off the CRM (parts / trade / junk / old / spam)'));
  w.run(); ok(Object.keys(w.rows).filter(k => /^JL/.test(k)).length === 1, 'never made twice');
  // existing open job for the same mobile → linked, no second card
  const w2 = world({ props: { AP_TOCRM: 'on', AP_AGENT: 'off', AP_TRIAGE: 'off', AP_RANGE: 'off', AP_FOLLOWUP: 'off', AP_MANAGER: 'off' } });
  w2.put('J55', job({ id: 'J55', phone: '07700 900306', stage: 'contacted' }));
  w2.put('__leads__', { leads: [lead({ id: 'D1', channel: 'whatsapp', phone: '+447700900306', triage: tri, messages: [{ dir: 'in', text: 'any update?', t: NOW - 60e3 }] })] });
  w2.run();
  ok(w2.get('__leads__').leads[0].jobId === 'J55' && !Object.keys(w2.rows).some(k => /^JL/.test(k)), 'same mobile, open job → linked to it');
  ok(!w2.get('J55').sarahLead && /linked to this job/.test(JSON.stringify(w2.get('J55').log)), 'note on the existing job, still owned by the team');
}

console.log('Reminder held when the customer cancelled on WhatsApp (live 3 Dec)');
{
  const c = { console, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) }, Utilities: { formatDate: () => '' } };
  vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(__dirname, 'kith-autopilot.gs'), 'utf8'), c);
  const now = Date.now(), num = '447700900555';
  const L = (msgs) => [{ id: 'L1', phone: '07700900555', messages: msgs }];
  const J = { bookedAt: new Date(now - 3 * 864e5).toISOString() };
  ok(c.apCancelledInChat(L([{ dir: 'in', t: now - 864e5, text: 'Sorry I need to cancel, found someone closer' }]), num, J), 'customer "cancel" → held');
  ok(c.apCancelledInChat(L([{ dir: 'out', t: now - 864e5, text: 'That’s fine, if you need us for the future let us know' }]), num, J), 'KITH replied as if it was off → held');
  ok(!c.apCancelledInChat(L([{ dir: 'in', t: now - 864e5, text: 'see you tomorrow at 9' }]), num, J), 'a normal chat → reminder goes');
  ok(!c.apCancelledInChat(L([{ dir: 'in', t: now - 2 * 864e5, text: 'I need to cancel' }, { dir: 'in', t: now - 864e5, text: 'actually can I still come tomorrow?' }]), num, J), 'cancelled then re-booked → reminder goes');
  ok(!c.apCancelledInChat(L([{ dir: 'in', t: now - 30 * 864e5, text: 'cancel my old booking' }]), num, J), 'an old cancellation (before this booking) doesn\'t count');
  // 4 Dec (live): cancelled Wednesday, said so again after the reminder → still got "on your way?" and "we were expecting you"
  ok(c.apCancelledInChat(L([{ dir: 'in', t: now - 2 * 864e5, text: 'Hi, I need to cancel Friday please' }, { dir: 'in', t: now - 864e5, text: 'Yes I cancelled already, not coming tomorrow' }]), num, J), 'saying "cancelled" again is never a re-booking');
  ok(c.apCancelledInChat(L([{ dir: 'out', t: now - 864e5, text: 'Thanks Thomas, I\'ve noted your cancellation and let the team know.' }]), num, J), 'Sarah noting the cancellation counts');
  const sent = [], logs = [];
  c.apCasJob = (id, fn) => { const x = { log: [] }; const r = fn(x); if (r) logs.push(r.log[0].s); return r; };
  c.AP_STAFF_BY_ROLE = { workshop: [{ wa: '447700900003' }], director: [{ wa: '447700900001' }] };
  const held = c.apHeldForCancel(sent, { id: 'J1', name: 'Thomas', reg: 'AB12CDE', bookedAt: J.bookedAt }, num, L([{ dir: 'in', t: now - 864e5, text: 'I cancelled on Wednesday' }]), '2026-12-04', 'on-the-way message');
  ok(held && sent.length === 2 && sent.every(m => m.kind === 'staff_ping' && /move the job to Lost/.test(m.text)) && /No on-the-way message sent/.test(logs[0]), 'on-the-way / not-arrived: nothing to the customer, workshop + director told to move it to Lost');
  ok(!c.apHeldForCancel([], { id: 'J2', bookedAt: J.bookedAt }, num, L([{ dir: 'in', t: now - 864e5, text: 'see you at 9' }]), '2026-12-04', 'x'), 'not cancelled → message goes');
}

{
  // 4 Dec 2026 (live): whatever step queued it, an automatic booking message never goes to a customer who cancelled
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900777', '447700900778'] });
  w.put('__msgcfg__', {});
  w.put('__leads__', { leads: [
    waLead({ id: 'CX', phone: '+447700900777', messages: [{ dir: 'in', text: 'Hello, I cancelled on Wednesday', t: NOW - 864e5 }] }),
    waLead({ id: 'OK', phone: '+447700900778', messages: [{ dir: 'in', text: 'see you at 9', t: NOW - 864e5 }] })] });
  w.put('JC', job({ id: 'JC', stage: 'booked', bookedFor: '2026-12-04', bookedAt: new Date(NOW - 3 * 864e5).toISOString() }));
  w.put('JK', job({ id: 'JK', stage: 'booked', bookedFor: '2026-12-04', bookedAt: new Date(NOW - 3 * 864e5).toISOString() }));
  w.put('__outbox__', { msgs: [
    { id: 'OW1', kind: 'on_way', jobId: 'JC', leadId: 'CX', to: '447700900777', route: ['whatsapp'], text: 'on your way?', status: 'queued', t: NOW - 60e3 },
    { id: 'LT1', kind: 'late', jobId: 'JC', leadId: 'CX', to: '447700900777', route: ['whatsapp'], text: 'we were expecting you', status: 'queued', t: NOW - 60e3 },
    { id: 'OW2', kind: 'on_way', jobId: 'JK', leadId: 'OK', to: '447700900778', route: ['whatsapp'], text: 'on your way?', status: 'queued', t: NOW - 60e3 }] });
  w.run();
  const box = w.get('__outbox__').msgs, M = id => box.find(m => m.id === id);
  ok(M('OW1').status === 'cancelled' && M('LT1').status === 'cancelled' && /cancelled on WhatsApp/.test(M('OW1').error), 'cancelled customer: on-the-way and not-arrived both stopped at the last step');
  ok(M('OW2').status === 'sent', 'everyone else still gets theirs');
}

console.log('Chat a person is having: a day + time agreed → Sarah books it, confirms, tells the team (live 4 Dec)');
{
  const day = (() => { for (let i = 1; i < 4; i++) { const d = new Date(NOW + i * 864e5); const ds = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);
    if (new Date(ds + 'T12:00:00Z').getUTCDay() !== 0) return ds; } })();
  const w = world({ props: { AUTOPILOT: 'on', ANTHROPIC_API_KEY: 'k' }, window: ['447700900888'] });
  w.put('__msgcfg__', {});
  w.put('__leads__', { leads: [waLead({ id: 'PB', name: 'Akref', phone: '+447700900888', reg: 'AK12REF', what: 'service', messages: [
    { dir: 'in', text: 'I\'m still waiting for you respond', t: NOW - 30 * 60e3 },
    { dir: 'out', text: 'Bring it tommorow. 9\'oclock', t: NOW - 12 * 60e3, fromPhone: true, msgId: 'wamid.p1' },
    { dir: 'in', text: 'Ok', t: NOW - 11 * 60e3 },
    { dir: 'in', text: 'Tomorrow I\'m busy at 9 clock I will bring it at 10 :30', t: NOW - 10 * 60e3 }] })] });
  w.put('__outbox__', { msgs: [] });
  let asked = '';
  w.ctx.mgLLM = (sys, user) => { asked = sys + user; return JSON.stringify({ agreed: true, date: day, time: '10:30', job: 'service', reason: 'customer will bring it at 10:30 on the day offered' }); };
  w.run();
  const jb = Object.keys(w.rows).map(id => w.get(id)).find(d => d && d.leadId === 'PB');
  ok(/I will bring it at 10 :30/.test(asked) && /KITH \[/.test(asked), 'the AI reads the whole chat, team lines marked');
  ok(jb && jb.stage === 'booked' && jb.bookedFor === day && jb.bookedTime === '10:30', 'on the CRM calendar at the customer\'s time');
  const box = w.get('__outbox__').msgs;
  const cf = box.find(m => m.kind === 'booking_confirm');
  ok(cf && /that's booked in for/.test(cf.text) && /10:30am/.test(cf.text) && cf.status === 'sent', 'Sarah confirms it to the customer');
  ok(box.some(m => m.kind === 'staff_ping' && /Booked from the chat/.test(m.text)), 'the team is told');
  w.run();
  ok(w.get('__outbox__').msgs.filter(m => m.kind === 'booking_confirm').length === 1, 'only once');
}
{
  const w = world({ props: { AUTOPILOT: 'on', ANTHROPIC_API_KEY: 'k' }, window: ['447700900889'] });
  w.put('__msgcfg__', {});
  w.put('__leads__', { leads: [waLead({ id: 'PN', phone: '+447700900889', messages: [
    { dir: 'out', text: 'Can you bring it tomorrow at 9?', t: NOW - 12 * 60e3, fromPhone: true, msgId: 'wamid.p2' },
    { dir: 'in', text: 'not sure, I will let you know', t: NOW - 10 * 60e3 }] })] });
  w.put('__outbox__', { msgs: [] });
  w.ctx.mgLLM = () => JSON.stringify({ agreed: false, reason: 'customer will let them know' });
  w.run();
  ok(!w.get('__outbox__').msgs.some(m => m.kind === 'booking_confirm') && !Object.keys(w.rows).some(id => (w.get(id) || {}).leadId === 'PN'), 'nothing agreed → nothing booked or sent');
}

{
  // 4 Dec 2026 (live): the same automatic text never goes to a customer twice in 12 hours, whatever queued it
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900999'] });
  w.put('__msgcfg__', {}); w.put('__leads__', { leads: [] });
  const txt = 'Perfect — that\'s booked in for tomorrow at 10:30am. See you then! — Sarah, KITH Cars';
  w.put('__outbox__', { msgs: [
    { id: 'S0', kind: 'booking_confirm', to: '447700900999', route: ['whatsapp'], text: txt, status: 'sent', t: NOW - 5 * 60e3 },
    { id: 'S1', kind: 'booking_confirm', to: '447700900999', route: ['whatsapp'], text: txt, status: 'queued', t: NOW - 60e3 },
    { id: 'S2', kind: 'agent_reply', to: '447700900999', route: ['whatsapp'], text: 'Something new', status: 'queued', t: NOW - 60e3 },
    { id: 'S3', kind: 'agent_reply', to: '447700900999', route: ['whatsapp'], text: 'Something new', status: 'queued', t: NOW - 30e3 }] });
  w.run();
  const box = w.get('__outbox__').msgs, M = id => box.find(m => m.id === id);
  ok(M('S1').status === 'cancelled' && /same message already went/.test(M('S1').error), 'a repeat of a sent text is stopped');
  ok(M('S2').status === 'sent' && M('S3').status === 'cancelled', 'two identical in one batch → only one goes');
}

{
  // 4 Dec 2026 (live): photos → Sarah said "voice notes don't play on this device"
  const vn = () => ({ reply: "Sorry, voice notes don't play on this device — I've asked the manager to listen to it.", wants_range: false, fields: {}, handover: { to: 'adviser', reason: 'voice note', summary: '', priority: 'normal' }, intent: 'other' });
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900321', '447700900322'], adviser: vn });
  w.put('__msgcfg__', {});
  w.put('__leads__', { leads: [
    waLead({ id: 'PH', name: 'Sam', phone: '+447700900321', messages: [{ dir: 'in', text: '[image]', t: NOW - 5 * 60e3 }, { dir: 'in', text: '[image]', t: NOW - 4 * 60e3 }] }),
    waLead({ id: 'VN', name: 'Kim', phone: '+447700900322', messages: [{ dir: 'in', text: '[audio]', t: NOW - 4 * 60e3 }] })] });
  w.put('__outbox__', { msgs: [] });
  w.run();
  const box = w.get('__outbox__').msgs, r = to => (box.find(m => m.kind === 'agent_reply' && m.to === to) || {}).text || '';
  ok(/got the photos/.test(r('447700900321')) && !/voice/i.test(r('447700900321')), 'photos are never called a voice note');
  ok(/voice notes don't play/.test(r('447700900322')), 'a real voice note still gets the voice-note line');
}

{
  // 4 Dec 2026 (live): "Yeah I'm here" at 09:07 and still "we were expecting you at 9am" at 09:36
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900444', '447700900445'] });
  w.put('__msgcfg__', {});
  w.put('__leads__', { leads: [
    waLead({ id: 'HR', phone: '+447700900444', messages: [{ dir: 'in', text: "Yeah I'm here", t: NOW - 30 * 60e3 }] }),
    waLead({ id: 'NR', phone: '+447700900445', messages: [{ dir: 'in', text: 'ok thanks', t: NOW - 20 * 3600e3 }] })] });
  w.put('__outbox__', { msgs: [
    { id: 'L1', kind: 'late', to: '447700900444', route: ['whatsapp'], text: 'we were expecting you', status: 'queued', t: NOW - 60e3 },
    { id: 'L2', kind: 'late', to: '447700900445', route: ['whatsapp'], text: 'we were expecting you', status: 'queued', t: NOW - 60e3 }] });
  w.run();
  const box = w.get('__outbox__').msgs, M = id => box.find(m => m.id === id);
  ok(M('L1').status === 'cancelled' && /said on WhatsApp they're here/.test(M('L1').error), '"I\'m here" → no "we were expecting you"');
  ok(M('L2').status === 'sent', 'no word from them → the late message still goes');
  const L = [{ phone: '+447700900446', messages: [{ dir: 'in', t: NOW - 60e3, text: 'running 10 mins late sorry' }] }];
  const a = w.ctx.apArrivalInChat(L, '447700900446', NOW - 3600e3);
  ok(a && !a.here, '"running late" counts as on the way');
}

console.log('Payment news: "sent £150 … extra £50 … reference RF63JUV" → accounts told, customer thanked (live 4 Dec)');
{
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900555'] });
  w.put('__msgcfg__', {});
  w.put('__leads__', { leads: [waLead({ id: 'RC', name: 'Rico', phone: '+447700900555', messages: [
    { dir: 'in', text: '[image]', t: NOW - 20 * 60e3 },
    { dir: 'in', text: 'All sent reference is Rf63juv', t: NOW - 19 * 60e3 },
    { dir: 'in', text: 'Sorry sent £150 instead of £200 will send the extra £50 now', t: NOW - 17 * 60e3 },
    { dir: 'in', text: '[image]', t: NOW - 16 * 60e3 }] })] });
  w.put('__outbox__', { msgs: [] });
  w.run();
  const box = w.get('__outbox__').msgs;
  const acc = box.filter(m => m.kind === 'staff_ping' && /Payment news/.test(m.text));
  ok(acc.length >= 1 && /£150/.test(acc[0].text) && /£50/.test(acc[0].text) && /RF63JUV/.test(acc[0].text) && /2 screenshots/.test(acc[0].text), 'accounts get the amounts, the reference and the screenshots');
  ok(box.some(m => m.kind === 'payment_ack' && /accounts team will check/.test(m.text)), 'the customer is thanked');
  w.run();
  ok(w.get('__outbox__').msgs.filter(m => m.kind === 'payment_ack').length === 1, 'only once');
  ok(!w.ctx.AP_PAID_RX.test('That sounds good, I will need to get back to you tonight to see if we can do it this month. Does this mean the discounted price would be £450 cash, or £540'), 'a customer weighing up a price is not a payment (live 4 Dec)');
}

{
  // 5 Dec 2026: spin-the-wheel — same result in spin.html, Joseph and Sarah; a WIN code is checked and Logan told
  const page = require('fs').readFileSync(__dirname + '/spin.html', 'utf8');
  const fn = new Function(page.match(/function spinResult[\s\S]*?\n  return\{[^}]*\};\}/)[0] + '; return spinResult;')();
  const w = world({ props: { AUTOPILOT: 'on' }, window: ['447700900666'] });
  let id = ''; for (let i = 0; i < 200 && !id; i++) if (w.ctx.apSpinResult('JSP' + i).win) id = 'JSP' + i;
  ok(fn(id).code === w.ctx.apSpinResult(id).code && fn('JX').win === w.ctx.apSpinResult('JX').win, 'the page and Sarah agree on every result');
  w.put('__msgcfg__', {});
  w.put('__leads__', { leads: [waLead({ id: 'SPL', name: 'Ann', phone: '+447700900666', jobId: id, messages: [{ dir: 'in', text: 'WIN ' + w.ctx.apSpinResult(id).code, t: NOW - 60e3 }] })] });
  w.put('__outbox__', { msgs: [] });
  w.run();
  const box = w.get('__outbox__').msgs;
  ok(box.some(m => m.kind === 'staff_ping' && /Spin winner/.test(m.text) && /checked ✓/.test(m.text)) && box.some(m => m.kind === 'payment_ack' && /voucher is on its way/.test(m.text)), 'a real winner: Logan told to send the voucher, customer congratulated');
  ok(!box.some(m => m.kind === 'agent_reply'), 'Sarah\'s AI doesn\'t also answer the code');
}

console.log('Missed-call text-back (Logan 5 Dec)');
{
  const w = world({});
  w.put('__leads__', { leads: [] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', { live: { whatsapp: true } });
  w.props.MISSED_CALL_KEY = 'k1';
  const r = w.ctx.doGet({ parameter: { missed: '07700 900123', key: 'k1' } });
  ok(/queued/.test(String(r)), 'the phone system can report a missed call with the key');
  w.ctx.doGet({ parameter: { missed: '07700900999', key: 'wrong' } });
  w.ctx.doGet({ parameter: { missed: '02012345678', key: 'k1' } });
  w.ctx.doGet({ parameter: { missed: '+44 7514 422991', key: 'k1' } });   // staff (Sudha)
  w.run();
  let box = w.get('__outbox__').msgs;
  const cust = box.filter(m => m.kind === 'missed_call');
  ok(cust.length === 1 && cust[0].to === '447700900123' && /sorry we missed your call/i.test(cust[0].text), 'the caller gets one text');
  ok(!box.some(m => m.to === '447700900999'), 'a wrong key is ignored');
  ok(box.some(m => m.kind === 'staff_ping' && /02012345678|442012345678/.test(m.text) && /not a mobile/.test(m.text)) && !box.some(m => m.kind === 'missed_call' && m.to === '442012345678'), 'a landline: no text, the team is told to ring back');
  ok(!box.some(m => m.to === '447514422991' || /447514422991/.test(m.text)), 'staff calling in are ignored');
  ok(box.some(m => m.kind === 'staff_ping' && m.to === '447470114333' && /Sarah has texted them/.test(m.text)), 'Logan is told');
  w.ctx.doGet({ parameter: { missed: '07700900123', key: 'k1' } });
  w.run();
  box = w.get('__outbox__').msgs;
  ok(box.filter(m => m.kind === 'missed_call' && m.to === '447700900123').length === 1, 'a second missed call within 2 hours gets no second text');
  ok((w.get('__missed__').list || []).filter(m => m.num === '447700900123').length === 2 && w.get('__missed__').list.some(m => m.num === '442012345678' && !m.texted), 'every missed call is listed for the Sales CRM');
}

console.log('Supplier auto-greeting is not a job (live KC-3042, 5 Dec)');
{
  const w = world({});
  const lead = { id: 'LSUP', phone: '447392373779', name: 'CERTIFIED PLATES & TYRES', state: 'new', messages: [{ dir: 'in', t: Date.now() - 600e3, at: 'x', text: 'Thank you for contacting CERTIFIED PLATES & TYRES, Please let us know how we can help you.' }] };
  ok(w.ctx.apIsSupplier(lead), 'a business auto-greeting marks the chat as a supplier');
  ok(!w.ctx.apIsSupplier({ messages: [{ dir: 'in', text: 'Thanks for contacting me back, can you do my brakes?' }] }), 'a customer saying thanks is still a customer');
  w.put('__leads__', { leads: [lead] }); w.put('__outbox__', { msgs: [] });
  w.put('JSUP', { stage: 'range', phone: '+447392373779', leadId: 'LSUP', intakeBy: 'Autopilot', name: 'CERTIFIED PLATES & TYRES' });
  w.ctx.apStepSupplierJobs({ notes: [] }, Date.now());
  const j = w.get('JSUP');
  ok(j.stage === 'lost' && /supplier/.test(j.lostReason), 'the job it made goes to Lost');
}

console.log('Reminder asks for the locking wheel nut key / service book only when needed (Logan 5 Dec)');
{
  const c = world({}).ctx;
  ok(/locking wheel nut key/.test(c.apBringText({ work: 'Front brake pads' })) && !/service book/.test(c.apBringText({ work: 'Front brake pads' })), 'brakes: wheel nut key, no service book');
  ok(/locking wheel nut key/.test(c.apBringText({ work: 'Full service' })) && /service book/.test(c.apBringText({ work: 'Full service' })), 'service: both');
  ok(c.apBringText({ work: 'Respray rear bumper', bookSide: 'bodywork' }) === '', 'bodywork: nothing');
}

console.log('Deposit wording counts as a payment (Logan 5 Dec, Rico)');
{ const c = world({}).ctx; ['paid the deposit', 'transferred the deposit now', 'I have sent the deposit for the parts'].forEach(t => ok(c.AP_PAID_RX.test(t), '"' + t + '" is a payment'));
  ok(!c.AP_PAID_RX.test('how much is the deposit?'), 'asking about the deposit is not'); }

console.log('Courtesy car: offer → customer asks → agreement link → signed (Logan 6 Dec)');
{
  const w = world({}), c = w.ctx;
  ok(/courtesy car/.test(c.apCourtesyOffer({ work: 'Respray rear bumper', bookSide: 'bodywork' })) && /£40 \+ VAT/.test(c.apCourtesyOffer({ work: 'Respray rear bumper', bookSide: 'bodywork' })), 'bodywork reminder offers a courtesy car at £40 + VAT a day');
  ok(c.apCourtesyOffer({ work: 'Oil change', srtLines: [{ op: 'Oil change', book: 0.5 }] }) === '', 'a quick service doesn\'t');
  ok(/accident management rental team/.test(c.apCourtesyOffer({ work: 'Non-fault accident claim repair', bookSide: 'bodywork' })) && !/£40/.test(c.apCourtesyOffer({ id: 'acc-x1', work: 'Bumper', bookSide: 'bodywork' })), 'a claim offers the rental team, not our car (7 Dec)');
  ok(c.AP_COURTESY_WANT_RX.test('Yes please, I need a courtesy car') && c.AP_COURTESY_WANT_RX.test('courtesy car') && !c.AP_COURTESY_WANT_RX.test('my car is making a noise'), 'spots a customer asking for one');
  const t0 = Date.now() - 5 * 60e3;
  w.put('__leads__', { leads: [{ id: 'LCC', phone: '447700900777', name: 'Dan Smith', jobId: 'JCC', messages: [{ dir: 'in', t: t0, at: 'x', text: 'Yes please I need a courtesy car' }] }] });
  w.put('__outbox__', { msgs: [] });
  w.put('JCC', { stage: 'booked', name: 'Dan Smith', reg: 'CC19ABC', phone: '07700900777', bookedFor: '2026-12-08', bookedTime: '09:00', work: 'Bumper respray' });
  c.apStepCourtesy({}, Date.now());
  const box = w.get('__outbox__').msgs, link = box.find(m => m.kind === 'courtesy_terms');
  ok(link && /courtesy\.html\?j=JCC&t=/.test(link.text) && link.to === '447700900777', 'customer gets the agreement link');
  ok(box.some(m => m.kind === 'staff_ping' && /Courtesy car wanted — Dan Smith · CC19ABC · booked 2026-12-08/.test(m.text)), 'team told to have a car ready');
  ok(w.get('JCC').courtesy && w.get('JCC').courtesy.requested, 'marked on the job');
  const tok = c.apCourtesyToken('JCC');
  w.put('__courtesy__', { list: [{ j: 'JCC', t: tok, name: 'Dan Smith', dob: '1980-01-01', licence: 'https://x/l.jpg', at: '2026-12-06T20:00:00Z' }, { j: 'JCC', t: 'wrong', name: 'Hacker', at: 'x' }] });
  c.apStepCourtesy({}, Date.now());
  const j = w.get('JCC');
  ok(j.courtesy.signedName === 'Dan Smith' && j.courtesy.licence === 'https://x/l.jpg', 'signature with the right code goes on the job');
  ok(w.get('__courtesy__').list[1].done === 'bad code' && j.courtesy.signedName !== 'Hacker', 'a wrong code is ignored');
  ok(w.get('__outbox__').msgs.some(m => /agreement SIGNED — Dan Smith/.test(m.text)), 'team told it\'s signed');
}

console.log('Logan gets a 30-minute digest of what Sarah\'s customers want (Logan 6 Dec)');
{
  const w = world({}), c = w.ctx;
  w.put('__outbox__', { msgs: [] });
  c.apFeed({ id: 'L1', name: 'Amy', reg: 'AB12CDE', want: 'front brake pads', intent: 'price', said: 'Hi Amy — £120–£160 + VAT', t: Date.now() - 20 * 60e3 });
  c.apFeed({ id: 'L1', name: 'Amy', reg: 'AB12CDE', want: 'front brake pads', intent: 'booking', said: 'Booked for Tuesday', t: Date.now() - 10 * 60e3 });
  c.apFeed({ id: 'L2', name: 'Bob', want: 'MOT', said: 'We can do Thursday', t: Date.now() - 5 * 60e3 });
  const noon = Date.parse(new Date().toISOString().slice(0, 10) + 'T12:00:00Z');
  c.apStepLoganFeed({}, noon);
  const m = w.get('__outbox__').msgs.filter(x => /Sarah's chats/.test(x.text));
  ok(m.length >= 1 && /Amy · AB12CDE — wants: front brake pads \[booking\]/.test(m[0].text) && /Booked for Tuesday/.test(m[0].text) && !/£120/.test(m[0].text) && /Bob — wants: MOT/.test(m[0].text), 'one line per chat, latest reply');
  c.apStepLoganFeed({}, noon + 60e3); ok(w.get('__outbox__').msgs.filter(x => /Sarah's chats/.test(x.text)).length === m.length, 'not again within 30 min');
}

console.log('Sarah knows the customer: their file from the CRM (Logan 7 Dec)');
{
  const w = world({}), c = w.ctx;
  w.put('JH1', job({ id: 'JH1', phone: '07700900321', reg: 'HI19ABC', make: 'VW', model: 'Golf', work: 'front brake pads', quote: 180, stage: 'review', paid: true, payStatus: 'Paid', invoicedAt: '12 Mar 2026, 10:00' }));
  w.put('JH2', job({ id: 'JH2', phone: '07700900321', reg: 'HI19ABC', make: 'VW', model: 'Golf', work: 'clutch', quote: 650, stage: 'receivable', payments: [{ amount: 150 }], invoicedAt: '01 Dec 2026, 10:00' }));
  w.put('JH3', job({ id: 'JH3', phone: '07700900321', reg: 'HI19ABC', work: 'MOT', stage: 'booked', bookedFor: '2026-12-09' }));
  const h = c.apCustomerHistory({ phone: '447700900321', reg: '' }, Date.now());
  ok(/3 jobs/.test(h) && /front brake pads · £180\.00 inc VAT, paid · done/.test(h) && /clutch · £650\.00 inc VAT, OWES £500\.00/.test(h) && /OPEN NOW \(booked, booked 2026-12-09\)/.test(h), 'past work, money and the open job');
  ok(c.apCustomerHistory({ phone: '447700900999' }, Date.now()) === '', 'new customer → nothing');
}

console.log('Courtesy car on an insurance claim → rental team, no agreement (live Karvin, Logan 7 Dec)');
{
  const w = world({}), c = w.ctx, t0 = Date.now() - 5 * 60e3;
  w.put('__leads__', { leads: [{ id: 'LKV', phone: '447700900666', name: 'Karl', jobId: 'acc-kv1', messages: [{ dir: 'in', t: t0, at: 'x', text: 'can I get a courtesy car please' }] }] });
  w.put('__outbox__', { msgs: [] });
  w.put('acc-kv1', { stage: 'booked', name: 'Karl', reg: 'KV19ABC', bookedFor: '2026-12-09', work: 'Rear bumper — accident' });
  c.apStepCourtesy({}, Date.now());
  const box = w.get('__outbox__').msgs, cust = box.find(m => m.to === '447700900666');
  ok(cust && /accident management rental team/.test(cust.text) && !/courtesy\.html/.test(cust.text), 'customer told the rental team will sort it — no agreement link');
  ok(box.some(m => m.kind === 'staff_ping' && /HIRE CAR on a claim — Karl · KV19ABC/.test(m.text)), 'team told to pass it to the rental team');
  ok(w.get('acc-kv1').courtesy.rental && !w.get('acc-kv1').courtesy.requested, 'marked as rental, not our courtesy car');
  c.apStepCourtesy({}, Date.now()); ok(w.get('__outbox__').msgs.length === box.length, 'not twice');
}

console.log('Courtesy smarter: asks claim-or-self-pay, acts on the answer, answers age questions (Logan 7 Dec)');
{
  const w = world({}), c = w.ctx, t0 = Date.now() - 10 * 60e3;
  ok(c.AP_CLAIM_NO_RX.test('I will pay myself') && !c.AP_CLAIM_NO_RX.test('it was not my fault') && c.AP_CLAIM_YES_RX.test('going through the other drivers insurance'), 'reads the answer');
  // accident, unknown → asks
  w.put('__leads__', { leads: [{ id: 'LQ', phone: '447700900611', name: 'Amy', jobId: 'JQ', messages: [{ dir: 'in', t: t0, at: 'x', text: 'can I get a courtesy car' }] }] });
  w.put('__outbox__', { msgs: [] });
  w.put('JQ', { stage: 'booked', name: 'Amy', reg: 'QQ19ABC', bookedFor: '2026-12-09', work: 'Front bumper — someone hit me in a car park', bookSide: 'bodywork' });
  c._apThreads = null; c.apStepCourtesy({}, Date.now());
  let box = w.get('__outbox__').msgs;
  ok(box.some(m => m.to === '447700900611' && /going through insurance .* or are you paying for it yourself/.test(m.text)) && !box.some(m => /courtesy\.html/.test(m.text)), 'unclear accident → Sarah asks first, no link');
  // answers: claim
  w.get('__leads__').leads[0].messages.push({ dir: 'in', t: t0 + 60e3, at: 'x', text: 'its going through the other drivers insurance' });
  c._apThreads = null; c.apStepCourtesy({}, Date.now());
  box = w.get('__outbox__').msgs;
  ok(box.some(m => m.to === '447700900611' && /accident management rental team/.test(m.text)) && w.get('JQ').courtesy.claim, 'claim → rental team');
  // self pay, then young driver
  w.put('__leads__', { leads: [{ id: 'LS', phone: '447700900612', name: 'Ben', jobId: 'JS', messages: [{ dir: 'in', t: t0, at: 'x', text: 'need a courtesy car please' }] }] });
  w.put('JS', { stage: 'booked', name: 'Ben', reg: 'SS19ABC', work: 'Rear quarter accident damage', bookSide: 'bodywork' });
  c._apThreads = null; c.apStepCourtesy({}, Date.now());
  w.get('__leads__').leads[0].messages.push({ dir: 'in', t: t0 + 60e3, at: 'x', text: 'I will pay myself' });
  c._apThreads = null; c.apStepCourtesy({}, Date.now());
  ok(w.get('__outbox__').msgs.some(m => m.to === '447700900612' && /courtesy\.html\?j=JS/.test(m.text) && /25 or over/.test(m.text)), 'self-pay → our agreement with the 25+ rule');
  w.get('__leads__').leads[0].messages.push({ dir: 'in', t: t0 + 120e3, at: 'x', text: "I am not 25 I'm only 20 can I still do this?" });
  c._apThreads = null; c.apStepCourtesy({}, Date.now());
  ok(w.get('__outbox__').msgs.some(m => m.to === '447700900612' && /only covers drivers 25 or over/.test(m.text)) && w.get('JS').courtesy.young === 20, 'age 20 → told kindly, team told');
  // Karvin case: claim job, young
  w.put('__leads__', { leads: [{ id: 'LK', phone: '447700900613', name: 'Karl', jobId: 'acc-k2', messages: [{ dir: 'in', t: t0, at: 'x', text: "I am not 25 + I'm only 20 can I still do this ?" }] }] });
  w.put('acc-k2', { stage: 'booked', name: 'Karl', reg: 'KK19ABC', work: 'Bodywork', courtesy: { requested: 'x' } });
  c._apThreads = null; c.apStepCourtesy({}, Date.now());
  ok(w.get('__outbox__').msgs.some(m => m.to === '447700900613' && /ignore our courtesy car agreement — the hire car comes from our accident management rental team/.test(m.text)), 'claim + young → ignore the agreement, rental team will check');
}

console.log('Shared memory: slow payer / comeback / loyal flags in Sarah\'s customer file (Logan 7 Dec)');
{
  const w = world({}), c = w.ctx;
  w.put('SF1', job({ id: 'SF1', phone: '07700900444', reg: 'SF19ABC', work: 'clutch', quote: 600, stage: 'review', paid: true, payStatus: 'Paid', invoicedAt: '01 Oct 2026, 10:00', paidAt: '15 Nov 2026, 10:00' }));
  w.put('SF2', job({ id: 'SF2', phone: '07700900444', reg: 'SF19ABC', work: 'brakes', quote: 200, stage: 'review', paid: true, payStatus: 'Paid', notes: 'customer unhappy, came back with noise' }));
  const h = c.apCustomerHistory({ phone: '447700900444' }, Date.now());
  ok(/SLOW PAYER/.test(h) && /Came back with a problem/.test(h), 'slow payer + comeback flagged for Sarah');
  const f = c.apCustFlags([{ paid: true }, { paid: true }, { paid: true }], Date.now());
  ok(f.loyal && /Loyal customer \(3 jobs/.test(f.lines.join()), 'loyal customer');
}

console.log('Missed-call alert emails (CircleLoop) → Sarah\'s text-back (Logan 8 Dec)');
{
  const w = world({}), c = w.ctx, got = [];
  const msg = (id, subj, body, from) => ({ getId: () => id, getSubject: () => subj, getPlainBody: () => body, getFrom: () => from || 'CircleLoop <notifications@circleloop.com>', getDate: () => new Date() });
  c.GmailApp = { search: () => [{ getMessages: () => [msg('m1', 'Caller hung up early: 020 7112 9009', 'From: 020 7112 9009\nNumber called: 020 8064 2629'), msg('m2', 'You missed a call from sesugh a (020 8064 2051)', '')] }] };
  c.missedCallSave = (n, src) => got.push(n);
  c.apStepCallEmails({}, Date.now());
  ok(got.length === 1 && got[0] === '442071129009', 'customer number sent to the text-back; our own line ignored');
  c.apStepCallEmails({}, Date.now() + 5 * 60e3); ok(got.length === 1, 'each email once');
}

console.log('Leads Breakdown bookings emailed in → CRM calendar (Logan 23 Dec)');
{
  const w = world({}), c = w.ctx, sent = [];
  c.Utilities.base64Decode = b => Array.from(Buffer.from(b, 'base64'));
  c.Utilities.newBlob = bytes => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') });
  const enc = o => Buffer.from(JSON.stringify(o), 'utf8').toString('base64').replace(/(.{64})/g, '$1\n');
  const body = o => 'Booking from the Leads Breakdown\nKITH-BOOKING-START\n' + enc(o) + '\nKITH-BOOKING-END\n';
  const msg = (id, b, from) => ({ getId: () => id, getPlainBody: () => b, getFrom: () => from || 'Logan <llogkith@gmail.com>', getDate: () => new Date() });
  let msgs = [];
  const labelled = [];
  c.GmailApp = { search: () => [{ getMessages: () => msgs, addLabel: () => labelled.push(1) }], getUserLabelByName: () => ({}), createLabel: () => ({}),
    sendEmail: (to, subj) => sent.push([to, subj]) };
  w.put('OPEN1', job({ id: 'OPEN1', phone: '07700900111', reg: 'AB12CDE', work: 'bumper', stage: 'contacted' }));
  msgs = [msg('b1', body({ v: 1, ref: 'web-abc', name: 'Jo Bloggs', phone: '+447700900111', reg: 'AB12 CDE', service: 'Bodywork', job: 'Front bumper dent', price: '450', pay: 'cash', date: '2027-01-04', time: '08:50' })),
          msg('b2', body({ v: 1, ref: 'web-new', name: 'Sam Né', phone: '+447700900222', reg: 'XY34ZZZ', vehicle: '2016 BMW 116', service: 'Tuning', job: 'Stage 1 remap', date: '2027-01-05', time: '10:00' })),
          msg('b3', body({ v: 1, ref: 'web-evil', name: 'X', phone: '+447700900333', date: '2027-01-06' }), 'Someone <evil@example.com>')];
  c.apStepLeadBookings({}, Date.now());
  const o = w.get('OPEN1');
  ok(o.stage === 'booked' && o.bookedFor === '2027-01-04' && o.bookedTime === '08:50' && o.bookSide === 'bodywork' && o.agreedPrice === '450' && o.agreedPay === 'cash', 'open job for that car booked onto the calendar with day, time and price');
  ok(/Leads Breakdown/.test(o.log[o.log.length - 1].s), 'job log says it came from the Leads Breakdown');
  const nj = Object.keys(w.rows).map(id => w.get(id)).find(d => d && d.leadRef === 'web-new');
  ok(nj && nj.stage === 'booked' && nj.bookSide === 'mechanical' && nj.make === 'BMW' && nj.name === 'Sam Né', 'no open job → new booked job (name with accents kept)');
  ok(!Object.keys(w.rows).some(id => (w.get(id) || {}).phone === '447700900333'), 'a booking email from a stranger is ignored');
  ok(sent.length === 2 && sent.every(x => x[0] === 'llogkith@gmail.com' && /^\[KITH-BOOKING-OK\]/.test(x[1])), 'OK email back to Logan for each booking');
  c.PropertiesService.getScriptProperties().setProperty('LEADBOOK_AT', '0');
  c.apStepLeadBookings({}, Date.now() + 3 * 60e3);
  ok(sent.length === 2, 'each booking email handled once');
  msgs = [msg('b4', body({ v: 1, ref: 'web-abc', phone: '+447700900111', reg: 'AB12CDE', date: '2027-01-08', time: '09:30' }))];
  c.PropertiesService.getScriptProperties().setProperty('LEADBOOK_AT', '0');
  c.apStepLeadBookings({}, Date.now() + 6 * 60e3);
  ok(w.get('OPEN1').bookedFor === '2027-01-08' && w.get('OPEN1').bookedTime === '09:30', 'booking changed on the page → CRM day moves');
}

console.log('Leads Breakdown texts go out by Twilio even while Twilio is stopped — nothing else does (Logan 23 Dec)');
{
  const w = world({ props: { TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' } }), c = w.ctx, mails = [];
  c.Utilities.base64Decode = b => Array.from(Buffer.from(b, 'base64'));
  c.Utilities.newBlob = bytes => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') });
  const body = o => 'Text from the Leads Breakdown\nKITH-TEXT-START\n' + Buffer.from(JSON.stringify(o), 'utf8').toString('base64').replace(/(.{64})/g, '$1\n') + '\nKITH-TEXT-END\n';
  const msg = (id, b, from, age) => ({ getId: () => id, getPlainBody: () => b, getFrom: () => from || 'Logan <llogkith@gmail.com>', getDate: () => new Date(Date.now() - (age || 0)) });
  let msgs = [];
  c.GmailApp = { search: () => [{ getMessages: () => msgs, addLabel() {} }], getUserLabelByName: () => ({}), createLabel: () => ({}), sendEmail: (to, subj) => mails.push(subj) };
  c.TWILIO_STOPPED = true;   // live setting
  ok(c.smsReady() === false && c.apSmsReady() === false, 'Twilio still stopped for everything else');
  msgs = [msg('t1', body({ v: 1, ref: 'web-a', kind: 'tried', to: '+447700900111', text: 'Hi Jo, it\'s Logan from KITH Cars. I tried to call you.' })),
          msg('t2', body({ v: 1, ref: 'web-b', kind: 'tried', to: '+442071234567', text: 'landline' })),
          msg('t3', body({ v: 1, ref: 'web-c', kind: 'tried', to: '+447700900333', text: 'stranger' }), 'x <evil@example.com>'),
          msg('t4', body({ v: 1, ref: 'web-d', kind: 'tried', to: '+447700900444', text: 'old' }), null, 40 * 60e3)];
  c.apStepLeadTexts({}, Date.now());
  ok(w.calls.sms.length === 1 && /447700900111/.test(w.calls.sms[0]), 'only the UK mobile from Logan, sent in the last 30 min, is texted');
  ok(mails.some(x => /^\[KITH-TEXT-OK\] web-a tried/.test(x)) && mails.some(x => /^\[KITH-TEXT-FAIL\] web-b/.test(x)) && mails.some(x => /^\[KITH-TEXT-FAIL\] web-d/.test(x)), 'OK / FAIL notes back to Logan');
  msgs = [msg('t5', body({ v: 1, ref: 'web-a', kind: 'tried', to: '+447700900111', text: 'again' }))];
  c.PropertiesService.getScriptProperties().setProperty('LEADTEXT_AT', '0');
  c.apStepLeadTexts({}, Date.now() + 60e3);
  ok(w.calls.sms.length === 1 && mails.some(x => /^\[KITH-TEXT-FAIL\] web-a/.test(x)), 'same text to the same number within 30 min is not sent twice');
  msgs = [msg('t6', body({ v: 1, ref: 'web-a', kind: 'booked', to: '+447700900111', text: 'You are booked in' }))];
  c.PropertiesService.getScriptProperties().setProperty('LEADTEXT_AT', '0');
  c.apStepLeadTexts({}, Date.now() + 120e3);
  ok(w.calls.sms.length === 2, 'a different text (booking confirmation) to the same customer does go');
}

console.log('WhatsApp templates: missing ones submitted to Meta, Logan told (8 Dec)');
{
  const w = world({}), c = w.ctx, posts = [];
  w.put('__outbox__', { msgs: [] });
  c.PropertiesService.getScriptProperties().setProperty('WABA_ID', 'W1'); c.PropertiesService.getScriptProperties().setProperty('TPL_CHECK_V2', '0');
  const f0 = c.UrlFetchApp.fetch;
  c.UrlFetchApp.fetch = (u, o = {}) => {
    if (/W1\/message_templates\?fields/.test(u)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ data: [{ name: 'kith_missed_call', status: 'APPROVED' }] }) };
    if (/W1\/message_templates$/.test(u)) { posts.push(JSON.parse(o.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ id: 'T', status: 'PENDING' }) }; }
    return f0(u, o);
  };
  c.apEnsureTemplates({}, Date.now());
  ok(posts.length === 5 && !posts.some(p => p.name === 'kith_missed_call') && posts.every(p => p.language === 'en_GB'), 'only the missing ones submitted');
  ok(posts.find(p => p.name === 'kith_deposit_request').components[0].example.body_text[0].length === 3, 'examples for each variable');
  ok(w.get('__outbox__').msgs.some(m => /WhatsApp templates in Meta/.test(m.text) && /kith_deposit_request ⏳/.test(m.text)), 'Logan told');
  const tp = c.AP_TEMPLATES.deposit_request({ text: 'Hi Sam, deposit of £120.00 … here: https://buy.stripe.com/x1 — Sarah' }, { job: { name: 'Sam Lee' } });
  ok(tp[0] === 'kith_deposit_request' && tp[1][1] === '120.00' && tp[1][2] === 'https://buy.stripe.com/x1', 'deposit template reads amount + link');
}

console.log('Quota: Sarah\'s minute run (8 Dec)');
{
  const w = world({ props: { AUTOPILOT: 'on', AP_MANAGER: 'off' } }), c = w.ctx;
  const leads = []; for (let i = 0; i < 60; i++) leads.push({ id: 'Q' + i, phone: '4477009' + (10000 + i), name: 'N' + i, jobId: 'QJ' + i, messages: [{ dir: 'in', t: Date.now() - 3 * 864e5, at: 'x', text: 'hello' }, { dir: 'out', t: Date.now() - 3 * 864e5 + 60e3, at: 'x', text: 'hi' }] });
  w.put('__leads__', { leads }); w.put('__outbox__', { msgs: [] });
  c.autopilotRun();
  const f0 = c.UrlFetchApp.fetch; let n = 0, k = {};
  c.UrlFetchApp.fetch = (u, o) => { n++; const key = String(u).replace(/^https:\/\/[^/]+\/(rest\/v1\/)?/, '').split(/[?&]/)[0] + (/id=eq\.(__\w+__)/.exec(u) || ['', ''])[1]; k[key] = (k[key] || 0) + 1; return f0(u, o); };
  c.autopilotRun();
  console.log('   fetches in one quiet minute:', n, JSON.stringify(k));
  // 29 Dec: from 5pm the reminders step also reads tomorrow's bookings — one more read, evenings only (it failed the test, and so the deploy, after 6pm)
  const eve = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hour12: false }).format(new Date()) >= 17;
  ok(n < (eve ? 16 : 15), 'a quiet minute stays under 15 calls (got ' + n + ')');
}


// 8 Dec 2026: website duplicates merge only when they really are duplicates
{
  const w = world(); const D = w.ctx.apDupeOf;
  const web = (id, o) => Object.assign({ id, stage: 'intake', phone: '07437564523', reg: 'FD64 YXN', work: 'Starlight headliner · 2014 Audi A1 · £425' }, o || {});
  const a = web('web-mxf451mw'), b = web('web-mxf46zzw');
  ok(D(b, [a, b]) && D(b, [a, b]).id === 'web-mxf451mw', 'same phone + reg + work, sent twice → the later one merges into the first');
  ok(!D(a, [a, b]), 'the first one is never merged into the later one');
  ok(!D(web('web-mxf46zzx', { work: 'Bodywork · rear bumper scuff · £200' }), [a]), 'same car, different work → NOT a duplicate');
  ok(!D(web('web-mxf46zzy', { reg: 'AB12CDE' }), [a]), 'different car → NOT a duplicate');
  ok(!D(web('web-mxf46zzz', { phone: '07700900123' }), [a]), 'different phone → NOT a duplicate');
  ok(!D(web('web-mxf47000', { reg: '' }), [a]), 'no reg → left alone');
  ok(!D(web('web-mxf47001', { stageHistory: [{}, {}] }), [a]), 'a website job someone has already moved is left alone');
  ok(!D(web('web-mxf47002'), [Object.assign(web('web-mxf451mw'), { stage: 'lost' })]), 'the other job is lost → not merged into it');
  const real = { id: 'J573004', stage: 'labour', phone: '+447437564523', reg: 'FD64YXN', work: 'Starlight headliner 2014 Audi A1 fitted' };
  ok(D(web('web-mxf47003', { work: 'Starlight headliner · 2014 Audi A1 · £425 · this month' }), [a, real]).id === 'J573004', 'the real job wins over another website copy');
}


{
  const w = world(); const D = w.ctx.apDupeOf;
  const mk = (id, svc, names, o) => Object.assign({ id, stage: 'intake', phone: '07443961061', reg: 'AK17XUO', service: svc, jobs: names.map(n => ({ name: n })) }, o || {});
  const real = { id: 'J573004', stage: 'labour', phone: '07443961061', reg: 'AK17XUO', work: 'Major service (60-point)', stageHistory: [{}, {}] };
  const s1 = mk('web-mwvcoi3p', 'Mechanical', ['Major service']), body = mk('web-mwvdi4xz', 'Bodywork', ['Front bumper: light scuff or scratch', 'Rear bumper']), s2 = mk('web-mxcbc642', 'Mechanical', ['Major service']);
  ok(D(s1, [real, s1, body, s2]) && D(s1, [real, s1, body, s2]).id === 'J573004', 'website "Major service" → merged into the real major-service job');
  ok(D(s2, [real, s1, body, s2]).id === 'J573004', 'the second "Major service" form → the real job too');
  ok(!D(body, [real, s1, body, s2]), 'the bodywork form for the same car is different work → left alone');
  const d1 = mk('web-mxf451mw', 'Starlight headliner', ['Starlight headliner — Standard'], { phone: '07437564523', reg: 'FD64YXN' });
  const d2 = mk('web-mxf46zzw', 'Starlight headliner', ['Starlight headliner — Standard'], { phone: '07437564523', reg: 'FD64YXN' });
  ok(D(d2, [d1, d2]) && D(d2, [d1, d2]).id === 'web-mxf451mw' && !D(d1, [d1, d2]), 'starlight headliner sent twice → second merges into the first');
}

console.log('Item 13. Sarah answers in the customer\'s language; the team sees English (8 Dec)');
{
  const w = world({ adviser: () => ({ reply: 'Dzień dobry! Jaki jest numer rejestracyjny?', language: 'Polish', reply_en: 'Good morning! What is the reg?', customer_en: 'Hello, I need brakes',
    wants_range: false, fields: { name: '', reg: '', what: '' }, handover: null, intent: 'enquiry' }) });
  w.put('__leads__', { leads: [waLead({ messages: [{ dir: 'in', channel: 'whatsapp', text: 'Dzień dobry, potrzebuję hamulców', t: NOW - 60e3, at: 'now' }] })] }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  const l = w.get('__leads__').leads[0], out = l.messages.filter(m => m.dir === 'out').slice(-1)[0], inn = l.messages.filter(m => m.dir === 'in').slice(-1)[0];
  ok(out && /Dzień dobry/.test(out.text) && out.en === 'Good morning! What is the reg?' && out.lang === 'Polish', 'reply in Polish, English kept for the team');
  ok(inn && inn.en === 'Hello, I need brakes', 'customer message translated for the team');
}

console.log('Item 14. WhatsApp paused: team messages go by text with the Team page link; customers by text (11 Dec)');
{
  const props = { WA_PAUSE: 'Account in review', AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' };
  const w = world({ props });
  w.put('__outbox__', { msgs: [
    { id: 'T1', kind: 'staff_ping', to: '447700900111', route: ['whatsapp'], text: 'Joseph: KC-1 needs your sign-off', status: 'queued', t: NOW - 60e3 },
    { id: 'T3', kind: 'manager', to: '447700900111', route: ['whatsapp'], text: '💷 Logan, following up: KC-2 has it been invoiced?', status: 'queued', t: NOW - 60e3 },
    { id: 'C1', kind: 'message', to: '447700900222', route: ['whatsapp', 'sms'], text: 'Your car is ready', status: 'queued', t: NOW - 60e3 } ] });
  w.run();
  const sms = w.calls.sms.map(x => { try { return decodeURIComponent(String(x).replace(/\+/g, ' ')); } catch (e) { return String(x); } });
  ok(!sms.some(x => /KC-1 needs your sign-off/.test(x)), '28 Dec: no team texts at all — even a sign-off stays on the Team page');
  ok(!sms.some(x => /KC-2/.test(x)), 'a chase is NOT texted (18 Dec: important stuff only)');
  ok(sms.some(x => /Your car is ready/.test(x)), 'customer message went by text');
  ok(!w.calls.meta.length, 'nothing went to WhatsApp while paused');
  const box = (w.get('__outbox__').msgs || []);
  ok(box.find(m => m.id === 'C1').status === 'sent' && ['T1', 'T3'].every(id => box.find(m => m.id === id).status === 'team-page'), 'customer text sent; both team messages left on the Team page');
  const live = (w.get('__msgcfg__') || {}).live || {};
  ok(/review/i.test(live.waPaused || '') && live.teamSms !== true, 'heartbeat: WhatsApp paused, team texts off');
}
console.log('Item 14b. Old jobs before arrival get no automatic customer messages (28 Dec)');
{
  const w = world({ props: { WA_PAUSE: 'Account in review', AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' } });
  const old = new Date(NOW - 40 * 864e5).toISOString(), past = new Date(NOW - 39 * 864e5).toISOString().slice(0, 10);
  w.put('JOLD', { stage: 'booked', bookedFor: past, stageAt: old, updatedAt: old, phone: '07700900333' });
  w.put('JQ', { stage: 'contacted', stageAt: old, updatedAt: old, phone: '07700900444', closedQuiet: old });
  w.put('JNEW', { stage: 'booked', bookedFor: new Date(NOW + 864e5).toISOString().slice(0, 10), stageAt: old, updatedAt: old, phone: '07700900555' });
  w.put('__outbox__', { msgs: [
    { id: 'S1', kind: 'chase', jobId: 'JOLD', to: '447700900333', route: ['whatsapp', 'sms'], text: 'Old chase', status: 'queued', t: NOW - 60e3 },
    { id: 'S2', kind: 'chase', jobId: 'JQ', to: '447700900444', route: ['whatsapp', 'sms'], text: 'Quiet chase', status: 'queued', t: NOW - 60e3 },
    { id: 'S3', kind: 'chase', jobId: 'JNEW', to: '447700900555', route: ['whatsapp', 'sms'], text: 'Live chase', status: 'queued', t: NOW - 60e3 } ] });
  w.run();
  const sms = w.calls.sms.map(x => { try { return decodeURIComponent(String(x).replace(/\+/g, ' ')); } catch (e) { return String(x); } });
  ok(!sms.some(x => /Old chase|terms/i.test(x) && !/Live/.test(x)) || !sms.some(x => /Old chase/.test(x)), 'job sat in Booked for 40 days → no message');
  ok(!sms.some(x => /Old chase/.test(x)), 'job sat in Booked for 40 days → no chase');
  ok(!sms.some(x => /Quiet chase/.test(x)), 'job closed on the clear-up page → no message');
  ok(sms.some(x => /Live chase/.test(x)), 'job booked for tomorrow → still messaged');
}
{
  const w = world({ props: { WA_PAUSE: 'Account in review', AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999', AP_TEAM_SMS: 'off' } });
  w.put('__outbox__', { msgs: [ { id: 'T2', kind: 'staff_ping', to: '447700900111', route: ['whatsapp'], text: 'Joseph: hi', status: 'queued', t: NOW - 60e3 } ] });
  w.run();
  ok(!w.calls.sms.length && (['queued', 'team-page'].includes(w.get('__outbox__').msgs[0].status)), 'AP_TEAM_SMS=off: team message held (shows on the Team page only)');
}

console.log('Item 15. Quote sent → customer texted → rings Logan only → press 1 puts him through (11 Dec)');
{
  const props = { AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999', TWILIO_VOICE_FROM: '+447700900998', RELAY_URL: 'https://relay.test/exec' };
  const w = world({ props });
  w.put('__callcfg__', { numbers: { Logkith: '07700900500', Elvis: '07700900501' }, days: [1,2,3,4,5,6,7], from: '00:00', to: '23:59' });
  w.put('J200', job({ id: 'J200', name: 'Mr Test Person', phone: '07700 900777', email: 'a@b.com', estimateSentMs: NOW - 60e3, quote: 432, stage: 'contacted' }));
  w.run();
  const dec = x => { try { return decodeURIComponent(String(x).replace(/\+/g, ' ')); } catch (e) { return String(x); } };
  const j1 = w.get('J200'), cf = j1.callFlow || {};
  ok(cf.kind === 'quote' && cf.only === 'Logkith' && cf.state === 'texted', 'quote call started for Logan only: ' + JSON.stringify(cf).slice(0, 120));
  const nt = w.get('__outbox__').msgs.filter(m => m.kind === 'final_call_notice');
  ok(nt.length === 1 && nt[0].route[0] === 'whatsapp' && /final price for your .* is ready.*about 15 minutes.*Is that okay for you\?/.test(nt[0].text) && cf.notice === 'whatsapp', 'customer told: final price ready, 15 minutes, is that okay');
  w.rows.J200.data.callFlow.textedAt = NOW - 10 * 60e3; w.run();
  ok(w.get('J200').callFlow.state === 'texted', 'not rung before the 15 minutes are up');
  // 15 minutes later the next run rings Logan
  w.rows.J200.data.callFlow.textedAt = NOW - 16 * 60e3;
  const before = w.calls.sms.length; w.run();
  const placed = w.calls.sms.slice(before).map(dec).filter(x => /07700900500|447700900500/.test(x));
  ok(placed.length === 1, 'rang Logan\'s number (and nobody else)');
  ok(!w.calls.sms.slice(before).map(dec).some(x => /900501/.test(x)), 'Elvis not rung');
  ok((w.get('J200').callFlow || {}).state === 'calling' && w.get('J200').callFlow.who === 'Logkith', 'job shows Logan being rung');
  // the same quote is not called about twice
  w.rows.J200.data.callFlow.state = 'spoke'; const b2 = w.calls.sms.length; w.run();
  ok(w.calls.sms.length === b2, 'no second call for the same quote');
  // the spoken script
  const say = w.ctx.leadCall({ lc: 'say', job: 'J200', who: 'Logkith', AccountSid: 'AC1' });
  w.rows.J200.data.callFlow.state = 'calling';
  const say2 = String(w.ctx.leadCall({ lc: 'say', job: 'J200', who: 'Logkith', AccountSid: 'AC1' }));
  ok(/Final price call/.test(say2) && /They know you are calling/.test(say2) && /432 pounds/.test(say2) && /Press 1/.test(say2), 'Logan hears it is a quote call with the total, press 1');
}
{
  const w = world({ props: { AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999', TWILIO_VOICE_FROM: '+447700900998' } });
  w.put('__callcfg__', { quoteOn: false, numbers: { Logkith: '07700900500' }, days: [1,2,3,4,5,6,7], from: '00:00', to: '23:59' });
  w.put('J201', job({ id: 'J201', phone: '07700 900778', estimateSentMs: NOW - 60e3 }));
  w.run();
  ok(!(w.get('J201').callFlow), 'quote calls OFF on calls.html: nothing happens');
}

{
  const w = world({ props: { AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999', TWILIO_VOICE_FROM: '+447700900998' } });
  w.put('__callcfg__', { numbers: { Logkith: '07700900500' }, days: [1,2,3,4,5,6,7], from: '00:00', to: '23:59' });
  w.put('J202', job({ id: 'J202', phone: '07700 900779', estimateSentMs: NOW - 60e3, custType: 'Insurance' }));
  w.run();
  ok(!(w.get('J202').callFlow), 'insurance / B2B quote: no quote call (they get it by email)');
}

console.log('Item 21. Yes on the website → final estimate → 15-minute message → Logan rung with the final price (29 Dec)');
{
  const props = { AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999', TWILIO_VOICE_FROM: '+447700900998', RELAY_URL: 'https://relay.test/exec' };
  const cfg = { on: true, numbers: { Logkith: '07700900500' }, days: [1,2,3,4,5,6,7], from: '00:00', to: '24:00' };
  const mk = (extra, c) => { const w = world({ props: Object.assign({}, props, extra || {}) }); w.ctx.AP_FINAL_CALL_FROM = 0; w.put('__callcfg__', Object.assign({}, cfg, c || {})); w.put('__outbox__', { msgs: [] }); return w; };
  const web = o => job(Object.assign({ id: 'web-1', fromWebsite: true, happy: 'yes', formDoneAt: new Date(NOW - 6 * 60e3).toISOString(), createdAt: new Date(NOW - 12 * 60e3).toISOString(), webEstimate: { lo: 200, hi: 250 }, work: 'Front brake pads', phone: '07700 900777' }, o || {}));
  const run = (w, n) => { const o = { notes: [] }; w.ctx.apStepRange(o, n || NOW); return o; }, calls = (w, n) => { const o = { notes: [] }; w.ctx.apStepLeadCalls(o, n || NOW); return o; };
  let w = mk(); w.put('web-1', web()); run(w);
  ok(w.get('web-1').stage === 'labour' && /FINAL price/.test(JSON.stringify(w.get('web-1').log)), 'yes → moved to Labour Estimate for the final price');
  w = mk(); w.put('web-1', web({ formDoneAt: new Date(NOW - 60e3).toISOString() })); run(w); ok(w.get('web-1').stage === 'intake', 'still answering the last questions → waits');
  w = mk(); w.put('web-1', web({ happy: 'no' })); run(w); ok(w.get('web-1').stage === 'intake', 'no → not estimated');
  w = mk(); w.put('web-1', web({ serviceType: 'bodywork', work: 'Bodywork: Front bumper' })); run(w); run(w);
  ok(w.get('web-1').stage === 'intake' && (JSON.stringify(w.get('web-1').log).match(/sent no photos/g) || []).length === 1, 'bodywork with no photos → photos first, said once');
  w.rows['web-1'].data.photoLinks = ['x']; run(w); ok(w.get('web-1').stage === 'labour', 'photos in → moves on');
  w = mk(); w.put('web-1', web({ stage: 'intake' })); calls(w); ok(!w.get('web-1').callFlow, 'said yes → not rung about the range');
  w = mk(); w.put('web-1', web({ callFlow: { state: 'texted', textedAt: NOW - 9 * 60e3 } })); calls(w); ok(w.get('web-1').callFlow.state === 'done' && !w.calls.sms.length, 'yes while a lead call was waiting → that call is dropped');
  const signed = o => job(Object.assign({ id: 'J210', name: 'Sam Test', phone: '07700 900777', stage: 'contacted', signedOff: true, signedOffAt: 'x', signedOffAmount: 238, quote: 238, stageAt: NOW - 60e3 }, o || {}));
  w = mk(); w.put('J210', signed()); calls(w);
  ok(w.get('J210').callFlow && w.get('J210').callFlow.notice === 'whatsapp', 'signed off, quote not sent yet → the message still goes');
  w.put('J211', signed({ id: 'J211', phone: '07700 900778' })); calls(w, NOW + 60e3); ok(!w.get('J211').callFlow, 'second customer waits: one call at a time');
  w.put('__leads__', { leads: [{ id: 'L', phone: '07700 900777', messages: [{ dir: 'in', text: 'can you call after 5 please', t: NOW + 2 * 60e3 }] }] });
  calls(w, NOW + 16 * 60e3); ok(w.get('J210').callFlow.state === 'putoff' && !w.calls.sms.some(x => /900500/.test(x)), '"after 5 please" → Logan not rung');
  ok(w.get('J211').callFlow && w.get('J211').callFlow.state === 'texted', 'the next customer then gets their message');
  const P = (t) => { const v = mk(); v.put('__leads__', { leads: [{ id: 'L', phone: '07700 900777', messages: [{ dir: 'in', text: t, t: NOW }] }] }); return v.ctx.apCallPutOff({ phone: '07700900777' }, NOW - 1); };
  ok(!P('yes that is fine') && !P('No problem') && !P('ok') && !P('What does it include?') && P('No sorry') && P('im at work') && P('ok but tomorrow'), 'yes / no answers read right');
  w = mk({ WA_PAUSE: 'paused' }); w.put('J210', signed({ email: 'sam@test.com' })); calls(w);
  ok(w.get('J210').callFlow.notice === 'email' && !w.calls.sms.length, 'WhatsApp paused → emailed, never texted by itself');
  w = mk({ WA_PAUSE: 'paused' }); w.put('J210', signed()); calls(w); calls(w, NOW + 60e3);
  ok(w.get('J210').callFlow.state === 'calling' && /have not had a message/.test(String(w.ctx.leadCall({ lc: 'say', job: 'J210', who: 'Logkith', AccountSid: 'AC1' }))), 'no way to message → Logan rung and told so');
  w.ctx.leadCall({ lc: 'status', job: 'J210', who: 'Logkith', AccountSid: 'AC1', CallStatus: 'no-answer' });
  ok(w.get('J210').callFlow.state === 'texted' && w.get('J210').callFlow.ringAt > Date.now() + 4 * 60e3, 'Logan missed it → rung again in 5 minutes');
  const n0 = w.calls.sms.length; calls(w, NOW + 2 * 60e3); ok(w.calls.sms.length === n0, 'not before the 5 minutes'); calls(w, NOW + 8 * 60e3); ok(w.calls.sms.length === n0 + 1, 'second ring');
  w.ctx.leadCall({ lc: 'status', job: 'J210', who: 'Logkith', AccountSid: 'AC1', CallStatus: 'no-answer' }); ok(w.get('J210').callFlow.state === 'nobody', 'missed twice → stops');
  w = mk(); w.put('J210', signed({ isB2B: true })); w.put('J212', signed({ id: 'J212', bookedFor: '2027-01-02' })); w.put('J213', signed({ id: 'J213', quote: 0, signedOffAmount: 0 })); calls(w);
  ok(!w.get('J210').callFlow && !w.get('J212').callFlow && !w.get('J213').callFlow, 'trade, already booked, no price → not rung');
  w = mk({}, { from: '00:00', to: '00:01' }); w.put('J210', signed()); calls(w); ok(!w.get('J210').callFlow, 'closed → waits for opening');
}

console.log('Item 17. Sales CRM "Ring me" → rings that person straight away, they press 1 to reach the customer (13 Dec)');
{
  const w = world({ props: { AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999', TWILIO_VOICE_FROM: '+447700900998', RELAY_URL: 'https://relay.test/exec' } });
  w.put('__callcfg__', { on: false, quoteOn: false, numbers: { Logkith: '07700900500', Elvis: '07700900501' } });
  w.put('J300', job({ id: 'J300', name: 'Ann Buyer', phone: '07700 900880', stage: 'contacted', callMe: { who: 'Logkith', at: NOW - 10e3 } }));
  const dec = x => { try { return decodeURIComponent(String(x).replace(/\+/g, ' ')); } catch (e) { return String(x); } };
  const b = w.calls.sms.length; w.run();
  const j = w.get('J300'), cf = j.callFlow || {};
  ok(cf.kind === 'manual' && cf.who === 'Logkith' && cf.state === 'calling', 'Logan being rung: ' + JSON.stringify(cf).slice(0, 100));
  ok(w.calls.sms.slice(b).map(dec).some(x => /900500/.test(x)) && !w.calls.sms.slice(b).map(dec).some(x => /900501/.test(x)), 'only Logan rung, even with lead calls off');
  ok(!w.calls.sms.slice(b).map(dec).some(x => /900880/.test(x) && /will call/.test(x)), 'customer not texted first');
  const b2 = w.calls.sms.length; w.run(); ok(w.calls.sms.length === b2, 'one press = one call');
}

console.log('Item 19. Customer presses Book on quote.html → job noted, Logan texted and rung (13 Dec)');
{
  const w = world({ props: { TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' } });
  w.put('JQP1', { id: 'JQP1', name: 'Test Person', phone: '07700900123', reg: 'AB12CDE', make: 'VW', model: 'Golf', stage: 'contacted', quote: 300, twoPrice: true });
  w.put('__q_tok123__', { v: 1, jobId: 'JQP1', opts: [{ key: 'af', name: 'Recommended', total: 300 }, { key: 'md', name: 'Premium', total: 380 }] });
  w.put('__qp_tok123_1__', { tok: 'tok123', jobId: 'JQP1', pick: 'md', name: 'Premium', total: 380, day: 'Tuesday 15 Dec', msg: 'after 9', at: '2026-12-13T23:00:00Z' });
  w.put('__qp_bad_2__', { tok: 'nope', jobId: 'JQP1', pick: 'af', name: 'Recommended', total: 300 });
  w.ctx.apStepQuotePicks({ notes: [] }, Date.now());
  const j = w.get('JQP1');
  ok(j.quotePick && j.quotePick.pick === 'md' && j.quotePick.total === 380, 'pick saved on the job');
  ok(j.callMe && j.callMe.who && j.callMe.why === 'quote page book', 'Logan is rung (callMe set)');
  ok(/pressed BOOK/.test(JSON.stringify(j.log)) && /set the option on the job card/.test(JSON.stringify(j.log)) && !j.bookedFor, 'job log says what to do');
  ok(w.get('__qp_tok123_1__').done === 'ok' && w.get('__qp_bad_2__').done === 'no quote', 'requests marked done; a wrong code is ignored');
  const before = JSON.stringify(j.quotePick); w.ctx.apStepQuotePicks({ notes: [] }, Date.now());
  ok(JSON.stringify(w.get('JQP1').quotePick) === before && (w.get('JQP1').log || []).filter(l => /pressed BOOK/.test(l.s)).length === 1, 'run again → nothing twice');
}

console.log('Item 20. Quote page: opened → counted; not happy → reason saved + Logan told; one price + free day → booked (13 Dec)');
{
  const w = world({ props: { TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' } });
  w.put('JQP2', { id: 'JQP2', name: 'Test Two', phone: '07700900124', reg: 'CD34EFG', make: 'Ford', model: 'Focus', stage: 'contacted', quote: 200 });
  w.put('__q_tokB__', { v: 1, jobId: 'JQP2', body: false, opts: [{ key: 'one', name: 'Your quote', total: 200 }] });
  w.put('__qp_tokB_1__', { type: 'open', tok: 'tokB', jobId: 'JQP2', at: 'a' });
  w.put('__qp_tokB_2__', { type: 'open', tok: 'tokB', jobId: 'JQP2', at: 'b' });
  w.put('__qp_tokB_3__', { type: 'unhappy', tok: 'tokB', jobId: 'JQP2', reason: 'Found it cheaper elsewhere', price: '150', at: 'c' });
  w.ctx.apStepQuotePicks({ notes: [] }, Date.now());
  let j = w.get('JQP2');
  ok(j.quoteOpens && j.quoteOpens.n === 2 && j.quoteOpens.first === 'a' && j.quoteOpens.last === 'b', 'two opens counted, first + last kept');
  ok(j.quoteUnhappy && /cheaper/.test(j.quoteUnhappy.reason) && j.quoteUnhappy.price === '150' && j.chasePaused, 'not happy: reason + price saved, chasing paused');
  // a free day on the calendar → booked straight away
  const d = new Date(Date.now() + 3 * 864e5); while (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  const day = d.toISOString().slice(0, 10), free = w.ctx.apFreeDays('mechanical', 21, Date.now(), 'JQP2').find(x => x.date === day);
  w.put('__qp_tokB_4__', { type: 'book', tok: 'tokB', jobId: 'JQP2', pick: 'one', name: 'Your quote', total: 200, day, at: 'd' });
  w.ctx.apStepQuotePicks({ notes: [] }, Date.now());
  j = w.get('JQP2');
  if (free && !free.full) ok(j.stage === 'booked' && j.bookedFor === day && j.bookedBy === 'Customer (quote page)', 'one price + free day → booked for ' + day);
  else ok(!j.bookedFor, 'day not free in this test calendar → not booked (request only)');
}

console.log('Item 18. Sender-name texts (TWILIO_FROM = KITHCars) go out with a "call us" line, since nobody can reply (13 Dec)');
{
  const dec = x => { try { return decodeURIComponent(String(x).replace(/\+/g, ' ')); } catch (e) { return String(x); } };
  const w = world({ props: { TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: 'KITHCars' } });
  const r = w.ctx.sendSms({ to: '07700900123', text: 'Your car is ready.' });
  const sent = dec(w.calls.sms.slice(-1)[0] || '');
  ok(r.ok && /KITHCars/.test(sent) && /Replies to this text don't reach us/.test(sent) && /020 4629 9469/.test(sent), 'sender name + call-us line: ' + sent.slice(0, 160));
  const w2 = world({ props: { TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' } });
  w2.ctx.sendSms({ to: '07700900123', text: 'Your car is ready.' });
  ok(!/Replies to this text/.test(dec(w2.calls.sms.slice(-1)[0] || '')), 'real number: no extra line (they can reply)');
}

console.log('Item 16. Booked retail job → T&Cs link once; signed on terms.html → on the job; trade skipped (11 Dec)');
{
  const w = world({ props: { AUTOPILOT: 'on', WA_PAUSE: 'Account in review', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' } });
  w.put('J300', job({ id: 'J300', name: 'Ms Jane Test', phone: '07700 900331', stage: 'booked', bookedFor: '2026-12-15 09:00', custType: 'Retail' }));
  w.put('J301', job({ id: 'J301', name: 'Fleet Co', phone: '07700 900332', stage: 'booked', bookedFor: '2026-12-15 10:00', custType: 'Trade' }));
  w.run();
  const dec = x => { try { return decodeURIComponent(String(x).replace(/\+/g, ' ')); } catch (e) { return String(x); } };
  const sms = w.calls.sms.map(dec);
  ok(sms.some(x => /sign our terms/.test(x) && /terms\.html\?j=J300/.test(x)), 'retail customer got the signing link');
  ok(!sms.some(x => /terms\.html\?j=J301/.test(x)), 'trade customer skipped');
  ok(!!w.get('J300').tcAskedAt, 'job marked as asked');
  const n1 = w.calls.sms.length; w.run(); ok(!w.calls.sms.slice(n1).map(dec).some(x => /terms\.html/.test(x)), 'not sent twice');
  const tok = w.ctx.apTermsToken('J300');
  w.put('__terms__', { list: [{ j: 'J300', t: tok, name: 'Jane Test', at: '2026-12-11T00:30:00Z' }, { j: 'J300', t: 'bad', name: 'Faker', at: 'x' }] });
  w.run();
  ok(w.get('J300').tcSignedAt && w.get('J300').tcSignedName === 'Jane Test', 'signature put on the job');
  const L = w.get('__terms__').list; ok(L[0].done === 'ok' && L[1].done === 'bad code', 'wrong code refused');
}


console.log('S1. Mechanical enquiries from the website / email / social go to Sarah (13 Dec)');
{
  const mech = () => ({ category: 'adviser', routed_to_roles: ['adviser'], is_work_enquiry: true, is_mechanical: true, is_bodywork: false,
    is_rapid_fire: true, is_ambiguous: false, suggested_reply: '', priority: 'normal', confidence: 'high' });
  const w = world({ props: { AUTOPILOT: 'on' }, triage: mech, window: ['447700900123'],
    adviser: () => ({ reply: 'Hi Sam — brakes on the Focus are usually {{RANGE}}. Want me to book you in?', wants_range: true, job_for_range: 'front pads and discs', fields: { name: 'Sam', reg: 'AB12CDE', what: 'brakes' }, handover: null, intent: 'price' }) });
  const old = NOW - 2 * 60e3, m = t => [{ dir: 'in', channel: 'website', text: t, t: old }];
  w.put('__leads__', { leads: [
    lead({ id: 'W1', t: old, messages: m('front brakes grinding') }),                                                   // website, mobile
    lead({ id: 'E1', channel: 'email', phone: '', email: 'sam@example.com', t: old, messages: m('car needs a service') }),  // email only
    lead({ id: 'L1x', phone: '020 8123 4567', email: '', t: old, messages: m('clutch slipping') }),                      // landline, no email
    lead({ id: 'T1', custType: 'Trade', phone: '07700 900555', t: old, messages: m('fleet van service') })               // trade
  ] });
  w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
  w.run();
  const L = id => w.get('__leads__').leads.find(x => x.id === id);
  ok(L('W1').triage.toSarahAt && !L('W1').triage.rapidFireSentAt && !L('W1').triage.pingSentAt, 'website lead → Sarah (no separate range, no ping)');
  ok(L('E1').triage.toSarahAt, 'email lead with an email address → Sarah');
  ok(!L('L1x').triage.toSarahAt, 'landline + no email → not Sarah (old way)');
  ok(!L('T1').triage.toSarahAt, 'trade → not Sarah');
  ok(!w.get('__outbox__').msgs.some(x => x.leadId === 'W1' && x.kind === 'triage_rapid_fire'), 'no triage range for the Sarah lead');
  ok(w.ctx.apAgentWhyNot(L('W1'), Date.now()) === '', 'Sarah answers it straight away');
  w.run();
  const box = w.get('__outbox__').msgs;
  const r1 = box.find(x => x.leadId === 'W1' && x.kind === 'agent_reply');
  ok(r1 && r1.to === '447700900123' && r1.route[0] === 'whatsapp' && /\+ VAT/.test(r1.text), 'Sarah replies to the mobile with the range');
  const r2 = box.find(x => x.leadId === 'E1' && x.kind === 'agent_reply');
  ok(r2 && r2.route[0] === 'email' && r2.email === 'sam@example.com' && r2.subject, 'no mobile → Sarah emails');
  ok(L('W1').agent && L('W1').agent.rangeSent, 'range recorded once (on Sarah)');
  w.props.AP_SARAH_ALL = 'off';
  ok(w.ctx.apToSarahWhyNot(lead({ id: 'Z' }), mech()) === 'switched off', 'AP_SARAH_ALL = off switches it off');
}
{
  const w = world({ props: { AUTOPILOT: 'on', WA_PAUSE: 'in review' } });
  const l = lead({ email: 'a@b.co', triage: { toSarahAt: 'x' } });
  ok(w.ctx.apSarahRoute(l)[0] === 'email', 'WhatsApp paused, no Twilio, has email → email');
  w.props.TWILIO_SID = 'AC1'; w.props.TWILIO_TOKEN = 't'; w.props.TWILIO_FROM = '+447700900999';
  ok(w.ctx.apSarahRoute(l)[0] === 'whatsapp', 'paused but Twilio set → mobile (goes by text)');
  ok(w.ctx.apToSarahWhyNot(lead(), { is_work_enquiry: true, is_mechanical: true, is_bodywork: true }) === 'not a mechanical work enquiry', 'bodywork keeps its own route');
}

{
  // 13 Dec stress find: one blank message in a chat stopped the WHOLE autopilot run
  const w = world({ props: { AUTOPILOT: 'on' } });
  w.put('__leads__', { leads: [lead({ id: 'B1', messages: [{ dir: 'in', text: 'brakes', t: NOW - 60e3 }, null] }), lead({ id: 'B2', phone: '07700 900999' })] });
  w.put('__outbox__', { msgs: [] });
  const o = w.run();
  ok(!o.error && w.get('__leads__').leads.every(l => l.triage), 'a blank message in one chat doesn\'t stop the run');
}
console.log('B2B. Company email = trade, freemail = not (16 Dec)');
{
  const w = world(); const T = w.ctx.apIsTradeJob;
  ok(T({ email: 'clive@wallingtoncars.com' }) && !T({ email: 'someone@gmail.com' }) && !T({ email: 'x@hotmail.co.uk' }), 'company email → trade; gmail / hotmail → not');
  ok(!T({ email: 'clive@wallingtoncars.com', custType: 'Retail' }), 'a set customer type wins over the email');
  ok(w.ctx.apIsPhoneJob({ source: 'Phone Call' }) && w.ctx.apIsPhoneJob({ intakeAnswers: { channel: 'phone' } }) && !w.ctx.apIsPhoneJob({ source: 'WhatsApp' }), 'phone-call jobs are spotted (17 Dec)');
  ok(w.ctx.apRangeWhyNot({ id: 'P', stage: 'range', source: 'Phone Call', work: 'x', stageAt: 1 }, [], Date.now()) === 'phone call', 'a phone-call job gets no range');
  ok(T({ custType: 'B2B' }) && T({ fleetAccount: 'true' }) && !T({}), 'type / fleet account → trade');
  ok(w.ctx.apRangeWhyNot({ id: 'X', stage: 'range', email: 'clive@wallingtoncars.com', work: 'x', stageAt: 1 }, [], Date.now()) === 'trade / B2B', 'an OLD B2B job at 1b is still moved on (not "too old")');
}
{
  // 16 Dec: step timing is diagnostic only — a slow step is recorded in the heartbeat, nothing else changes
  const w = world({ props: { AUTOPILOT: 'on' } });
  w.put('__leads__', { leads: [] }); w.put('__outbox__', { msgs: [] });
  const real = Date.now; let fake = 0; const f0 = w.ctx.apStepMissedCalls;
  w.ctx.apStepMissedCalls = function () { fake += 5000; return f0.apply(this, arguments); };
  w.ctx.Date.now = () => real() + fake;
  const o = w.run();
  w.ctx.Date.now = real;
  ok(!o.error && o.slow && o.slow.apStepMissedCalls >= 5000, 'a slow step is named in the run report');
}
console.log('RE. A reply to our email never becomes a new job (16 Dec)');
{
  const w = world(); const R = w.ctx.apIsReplyToUs;
  ok(R({ channel: 'email', subject: 'RE: OBD and ODV', what: 'Thanks Sudha' }) && R({ channel: 'email', what: 'OK\nFrom: Kith Cars Service Team <kithcarsinfo@gmail.com>' }), 'RE: / quoted Kith email → reply');
  ok(!R({ channel: 'email', subject: 'Service for my Golf', what: 'Hi, can you book me in' }) && !R({ channel: 'whatsapp', what: 'RE: hi' }), 'a fresh email / a WhatsApp → not a reply');
}
{ // 26 Dec: website "Happy with this price?" + Sarah link times carried from the lead onto the job
  const w = world({}), H = w.ctx.apCarryHappy;
  const j = H({}, { extra: { context: { happy: 'no', happyReason: 'Too much', formDoneAt: 'x', linkSentAt: 'y' } } });
  ok(j.happy === 'no' && j.happyReason === 'Too much' && j.formDoneAt === 'x' && j.linkSentAt === 'y', 'happy / reason / link times copied to the job');
  ok(!('happy' in H({}, { extra: { context: { happy: 'maybe' } } })) && Object.keys(H({}, {})).length === 0, 'nothing odd copied, no context = nothing');
}
{ // 26 Dec (Logan): Sarah gets them to fill in the website form
  const wl = o => waLead(Object.assign({ jobId: 'J7' }, o || {})), on = { AUTOPILOT: 'on', AP_FUNNEL: 'on' };
  const ans = o => () => Object.assign({ reply: 'That usually comes to {{RANGE}}.', wants_range: true, job_for_range: 'front brake pads', fields: { reg: 'AB12CDE', what: 'front pads' }, handover: null, intent: 'enquiry', customer_type: 'Retail' }, o || {});
  const go = (o, l, extra) => { const w = world({ props: Object.assign({}, on, (o && o.props) || {}), window: ['447700900123', '447700900999'], adviser: ans(o && o.a) }); w.put('__msgcfg__', { live: { whatsapp: true } }); w.put('__outbox__', { msgs: [] });
    const L = Object.assign({}, l); w.put('__leads__', { leads: [L].concat(extra || []) }); w.run(); const x = w.get('__leads__').leads[0]; return { w, l: x, said: ((x.messages || []).filter(m => m.dir === 'out').slice(-1)[0] || {}).text || '' }; };
  const base = waLead({}), noJob = Object.assign({}, base, { jobId: '' });
  let r = go({}, noJob);
  ok(/kithcars\.com\/price-repairs\?reg=AB12CDE/.test(r.said) && /ref=W1/.test(r.said) && !/£/.test(r.said) && r.w.calls.brain.length === 0, 'enquiry → the form link, no range in the chat: ' + r.said.slice(0, 90));
  ok(r.l.agent.linkCount === 1 && r.l.agent.linkSentAt && !r.l.agent.rangeSent, 'link recorded on the chat');
  r = go({ a: { job_for_range: 'scratch on rear bumper', wants_range: false, intent: 'bodywork', handover: { to: 'estimator', reason: 'bodywork' } } }, noJob);
  ok(/price-bodywork/.test(r.said) && !r.l.agent.handedOverAt, 'bodywork → bodywork form, not handed to the estimator');
  r = go({ a: { reply: 'We open at 8.', wants_range: false, intent: 'question' } }, Object.assign({}, noJob, { agent: { linkCount: 1, linkSentAt: 'x', replies: 1 } }));
  ok(/We open at 8/.test(r.said) && /price-repairs/.test(r.said), 'a question after the link: answered, link again');
  r = go({}, Object.assign({}, noJob, { agent: { linkCount: 2, linkSentAt: 'x', replies: 2 } }));
  ok(/give you a call/.test(r.said) && r.l.agent.handedOverAt, 'sent twice, not filled in → a person rings');
  const done = lead({ id: 'WEB', phone: noJob.phone, extra: { context: { formDoneAt: new Date(NOW).toISOString() } }, noAuto: true });
  r = go({}, noJob, [done]); ok(/£/.test(r.said) && !/price-repairs/.test(r.said), 'form already filled in → Sarah carries on as normal');
  { const w = world({ props: on, window: ['447706941991'], adviser: ans() }); w.put('J8', { id: 'J8', stage: 'intake', formDoneAt: 'x', phone: noJob.phone }); w.put('__outbox__', { msgs: [] }); w.put('__msgcfg__', {});
    w.put('__leads__', { leads: [Object.assign({}, noJob, { jobId: 'J8', triage: { toSarahAt: 'x' }, channel: 'website' })] }); w.run();
    ok(!/price-repairs/.test(JSON.stringify(w.get('__leads__').leads[0].messages)), 'the job says the form is done → not asked again'); }
  for (const [n, a] of [['trade', { customer_type: 'Fleet' }], ['claim', { claim_form: 'non-fault' }], ['complaint', { intent: 'complaint', wants_range: false }], ['director', { handover: { to: 'director', reason: 'discount' } }]])
    { r = go({ a: Object.assign({ reply: 'ok', wants_range: false }, a) }, noJob); ok(!/kithcars\.com\/price/.test(r.said), n + ' → no form link'); }
  r = go({ props: { WA_PAUSE: 'paused' } }, noJob); r.w.ctx.TWILIO_STOPPED = true; ok(!r.w.ctx.apCanReachNow(noJob), 'WhatsApp paused and Twilio stopped → not reachable, so not marked as sent');
  r = go({}, Object.assign({}, noJob, { channel: 'website', reg: 'AB12CDE', what: 'front pads' })); ok(!/kithcars\.com\/price-/.test(r.said), 'website lead with reg + job → not sent back to the website');
  const P = world({}).ctx.apFunnelPage;
  { const N = world({}).ctx.apFunnelNo;
    ok(N('want my car wrapped matte black').label === 'wrapping' && N('tint my windows').label === 'window tinting' && /price-tuning/.test(N('dpf delete').alt) && /price-bodywork/.test(N('bent alloy wheel').alt) && /price-recovery/.test(N('need roadside assistance').alt) && N('front brake pads') === null && N('scuffed alloys') === null, 'work we don\'t do is spotted, with what we do instead');
    r = go({ a: { job_for_range: 'full car wrap', fields: { what: 'wrap the car' } } }, noJob);
    ok(/don't do wrapping/.test(r.said) && !/kithcars\.com\/price-/.test(r.said), 'wrap enquiry → polite no, no form link: ' + r.said.slice(0, 80));
    ok(P('broken down, need a tow') === 'price-recovery' && P('dpf cleaning') === 'price-repairs', 'recovery → recovery page; DPF no longer sent to tuning'); }
  ok(P('4 tyres') === 'price-tyres' && P('MOT due') === 'price-mot' && P('full service and MOT') === 'price-servicing' && P('stage 1 remap') === 'price-tuning' && P('back box blowing') === 'price-exhaust' && P('broken down on the A23') === 'price-recovery' && P('sell my car') === 'we-buy-your-car' && P('timing chain') === 'price-repairs' && P('') === '' && P('starlight headliner') === 'price-cosmetic' && P('coilovers fitted') === 'price-cosmetic' && P('scuffed alloys') === 'price-bodywork' && P('new alloys fitted') === 'price-cosmetic', 'each service → its own page');
  const w = world({}); ok(w.ctx.apRangeWhyNot(job({ id: 'web-x', webEstimate: { lo: 200, hi: 250 } }), [], NOW) === 'range already dealt with', 'price seen on the website → no second range');
}
console.log('Item 60. Old bodywork chats → one tracked text to the bodywork page; opens tracked (28 Dec)');
{
  const w = world({ props: { AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' } });
  const C = w.ctx; let u = 0; C.Utilities.getUuid = () => 'abcdef0123456789'.slice(0, 6) + String(1000 + (u++));
  ok(C.AP_BW.on === false, '31 Dec: win-back is paused in code until the template is approved'); C.AP_BW.on = true;   // the rest tests it as if approved
  const old = NOW - 20 * 864e5, so = () => '';
  const L = (id, txt, o) => Object.assign({ id, name: 'Sam Smith', phone: '0770090' + id.slice(-4), messages: [{ dir: 'in', text: txt, t: old }] }, o || {});
  const body = L('l0001', 'how much to respray my bumper'), mech = L('l0002', 'need brakes'), stop = L('l0003', 'scratch on door', { agent: { optedOut: true } }),
    fresh = L('l0004', 'dent in wing', { messages: [{ dir: 'in', text: 'dent in wing', t: NOW - 3600e3 }] }), sent = L('l0005', 'bumper', { agent: { bwSentAt: old } }),
    booked = L('l0006', 'bumper scuff', { jobId: 'JB' });
  ok(C.apBwWhyNot(body, NOW, so) === '', 'old bodywork chat that never booked → gets it');
  ok(C.apBwWhyNot(mech, NOW, so) === 'not bodywork', 'brakes chat → no');
  ok(C.apBwWhyNot(stop, NOW, so) === 'opted out', 'said STOP → no');
  ok(C.apBwWhyNot(fresh, NOW, so) === 'chat still active', 'talking this week → no');
  ok(C.apBwWhyNot(sent, NOW, so) === 'already sent', 'only ever once');
  ok(C.apBwWhyNot(booked, NOW, id => id === 'JB' ? 'booked' : '') === 'booked or done', 'booked → no');
  w.put('__leads__', { leads: [body, mech, stop, fresh, sent, booked] }); w.put('__outbox__', { msgs: [] }); w.put('JB', { stage: 'booked' });
  const realSb = C.apSb; C.apSb = (pth, o) => /or=\(data/.test(pth) ? { code: 200, data: [] } : /id=in\.\(/.test(pth) ? { code: 200, data: [{ id: 'JB', stage: 'booked' }] } : realSb(pth, o);
  const tue = Date.parse('2026-12-29T12:00:00Z'), out = { notes: [] };
  C.apStepBodyWinback(out, tue);
  const ls = w.get('__leads__').leads, b = ls.find(l => l.id === 'l0001');
  ok(out.bodyWinback === 1 && b.agent.bwSentAt === tue && b.agent.bwTok, 'one text queued, chat marked with its link token');
  const q = (w.get('__outbox__').msgs || []).find(m => m.leadId === 'l0001');
  ok(q && q.kind === 'campaign' && q.text.indexOf('price-bodywork?k=' + b.agent.bwTok) > 0 && /STOP/.test(q.text), 'text has the tracked bodywork link and STOP');
  const out2 = { notes: [] }; C.apStepBodyWinback(out2, tue + 3600e3); ok(!out2.bodyWinback, 'not sent twice');
  ok(!(C.apStepBodyWinback({ notes: [] }, Date.parse('2026-12-29T21:00:00Z'))), 'nothing at night');
  w.put('__lo_' + b.agent.bwTok + '_1__', { tok: b.agent.bwTok, page: '/price-bodywork', at: tue + 600e3 });
  C.apSb = (pth, o) => /id=like\.__lo_/.test(pth) ? { code: 200, data: [{ id: '__lo_' + b.agent.bwTok + '_1__', data: w.get('__lo_' + b.agent.bwTok + '_1__') }] } : realSb(pth, o);
  C.apStepLinkOpens({ notes: [] }, tue + 700e3);
  const b2 = w.get('__leads__').leads.find(l => l.id === 'l0001');
  ok(b2.agent.linkOpens && b2.agent.linkOpens.n === 1 && b2.agent.linkOpens.first === tue + 600e3, 'opening the link is noted on the chat');
  ok(w.get('__lo_' + b.agent.bwTok + '_1__').done === 'ok', 'open row marked done');
}
console.log('Item 61. WhatsApp only: no automatic customer texts while WhatsApp is paused (Logan 29 Dec)');
{
  const w = world({ custSms: false, props: { WA_PAUSE: 'Account in review', AUTOPILOT: 'on', TWILIO_SID: 'AC1', TWILIO_TOKEN: 't', TWILIO_FROM: '+447700900999' } });
  w.put('__outbox__', { msgs: [{ id: 'W1', kind: 'chase', to: '447700900777', route: ['whatsapp', 'sms'], text: 'Customer chase', status: 'queued', t: NOW - 60e3 }] });
  w.run();
  const sms = w.calls.sms.map(x => { try { return decodeURIComponent(String(x).replace(/\+/g, ' ')); } catch (e) { return String(x); } });
  ok(!sms.some(x => /Customer chase/.test(x)), 'customer message not texted');
  ok(w.get('__outbox__').msgs[0].status !== 'sent', 'it waits for WhatsApp');
  ok(w.ctx.apCanReachNow({ phone: '07700900777' }) === false, 'Sarah knows she cannot reach a WhatsApp customer right now');
}
console.log('Item 62. Sarah nudges once after a price link that was not finished (30 Dec)');
{
  const w = world({ props: { AUTOPILOT: 'on' } }); const C = w.ctx;
  const sentAt = new Date(NOW - 3 * 3600e3).toISOString();
  const L = (id, o) => Object.assign({ id, name: 'Sam Smith', channel: 'whatsapp', phone: '0770090' + id.slice(-4), messages: [{ dir: 'in', text: 'need a service', t: NOW - 4 * 3600e3 }], agent: { linkSentAt: sentAt, linkPage: 'price-servicing' } }, o || {});
  const ok1 = L('l0101'), soon = L('l0102', { agent: { linkSentAt: new Date(NOW - 600e3).toISOString() } }),
    again = L('l0103', { agent: { linkSentAt: sentAt, linkNudgeAt: sentAt } }),
    replied = L('l0104', { messages: [{ dir: 'in', text: 'need a service', t: NOW - 4 * 3600e3 }, { dir: 'in', text: 'ok', t: NOW - 600e3 }] }),
    stale = L('l0105', { messages: [{ dir: 'in', text: 'need a service', t: NOW - 30 * 3600e3 }], agent: { linkSentAt: new Date(NOW - 26 * 3600e3).toISOString() } }),
    done = L('l0106', { extra: { context: { formDoneAt: new Date(NOW - 3600e3).toISOString() } } });
  const why = l => C.apLinkNudgeWhyNot(l, [], NOW);
  ok(why(soon) === 'too soon', 'not within 2 hours of the link');
  ok(why(again) === 'no link / already nudged', 'only once per link');
  ok(why(replied) === 'replied since — Sarah is talking to them', 'they replied → no nudge');
  ok(why(stale) === 'outside the 24-hour WhatsApp window', 'outside the WhatsApp window → no nudge');
  ok(why(done) === 'finished the form', 'finished the form → no nudge');
  ok(['', 'not Sarah\'s to chase'].indexOf(why(ok1)) >= 0, 'a fresh unfinished link is a candidate (when Sarah owns the chat)');
}
console.log('Item 63. "Is this job still there?" once, to quiet unconverted WhatsApp enquiries (31 Dec)');
{
  const w = world({ props: { AUTOPILOT: 'on' } }); const C = w.ctx;
  const L = (id, o) => Object.assign({ id, name: 'Sam Smith', channel: 'whatsapp', phone: '0770090' + id.slice(-4), state: 'new',
    messages: [{ dir: 'in', text: 'need my brakes done', t: NOW - 4 * 864e5 }, { dir: 'out', text: 'Here is your link', t: NOW - 3 * 864e5 }], agent: {} }, o || {});
  const why = l => C.apStillThereWhyNot(l, [], NOW);
  ok(['', 'not Sarah\'s to chase'].indexOf(why(L('l0201'))) >= 0, 'quiet 3 days after our reply → candidate');
  ok(why(L('l0202', { agent: { stillThereAt: 'x' } })) === 'already asked', 'only once per chat');
  ok(why(L('l0203', { messages: [{ dir: 'in', text: 'brakes', t: NOW - 864e5 }] })) === 'they spoke last — Sarah answers that', 'they spoke last → no check-in');
  ok(why(L('l0204', { messages: [{ dir: 'in', text: 'brakes', t: NOW - 30 * 864e5 }, { dir: 'out', text: 'x', t: NOW - 29 * 864e5 }] })) === 'older than 21 days', 'old enquiries left alone');
  ok(why(L('l0205', { state: 'job' })) === 'already a job / closed', 'converted → no check-in');
  ok(why(L('l0206', { messages: [{ dir: 'in', text: 'brakes', t: NOW - 2 * 864e5 }, { dir: 'out', text: 'x', t: NOW - 864e5 }] })) === 'not quiet for 2 days yet', 'waits 2 days');
}
console.log('Item 64. Business / fleet enquiries get the fleet funnel link (1 Jan 2027)');
{
  const P = world({}).ctx.apFunnelPage;
  ok(P('we have 6 vans that need servicing') === 'fleet-quote', '6 vans → fleet funnel');
  ok(P('can I open a trade account') === 'fleet-quote', 'trade account → fleet funnel');
  ok(P('fleet servicing for our company cars') === 'fleet-quote', 'fleet → fleet funnel');
  ok(P('my van needs a service') === 'price-servicing', 'one van service stays on the servicing page');
  ok(P('bumper scratch') === 'price-bodywork', 'bodywork unchanged');
}
console.log('Item 65. The booking-check marks live in ONE Script Property (PB_SEEN), old PB_<number> ones are folded in (1 Jan 2027)');
{
  const w = world({}); const P = w.ctx.PropertiesService.getScriptProperties();
  const recent = (Date.now() - 864e5) + ':12', old = (Date.now() - 40 * 864e5) + ':5';
  P.setProperty('PB_447700900001', recent); P.setProperty('PB_447700900002', old);
  const seen = w.ctx.apPbSeen(P), all = P.getProperties();
  ok(!Object.keys(all).some(k => k.indexOf('PB_') === 0 && k !== 'PB_SEEN'), 'no PB_<number> properties left');
  ok(seen['447700900001'] === recent, 'recent mark kept');
  ok(!JSON.parse(all.PB_SEEN)['447700900002'], 'marks older than 30 days dropped');
}
console.log('\n' + (fail ? '✗ ' : '✓ ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
