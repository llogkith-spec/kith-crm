// kith-sop-joseph.test.js — Joseph's SOP changes by WhatsApp, with fake WhatsApp, Brain and Supabase.
// Loads the REAL kith-sop-joseph.gs, plus the guard line from kith-manager.gs.  Run: node kith-sop-joseph.test.js
const fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0; const fails = [];
const t = (n, ok, x = '') => { ok ? pass++ : (fail++, fails.push(n + (x ? ' → ' + x : ''))); };

function world(opts = {}) {
  const W = {
    sop: { version: 9, data: { bodywork: { panelBase: { Bonnet: 300, Roof: 400 }, panelUplift: { '7-seater / SUV': 40 } } } },
    row: opts.row || null, brain: opts.brain, patches: [], history: [], said: [], acts: [], brainCalls: 0,
  };
  const ctx = {
    console, JSON, Math, Object, Array, String, Date, RegExp,
    apSafe: (fn, d) => { try { return fn(); } catch (e) { W.err = e; return d; } },
    apOneLine: (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n || 200),
    apGetRow: (id) => ({ data: id === '__sop_joseph__' ? W.row : null }),
    apCasRow: (id, fn) => { W.row = fn(W.row); return W.row; },
    apBrain: (body) => { W.brainCalls++; W.brainBody = body; return typeof W.brain === 'function' ? W.brain(body) : W.brain; },
    apSb: (path, o = {}) => {
      if (/^kith_sop_config\?id=eq\.current&select/.test(path)) return { code: 200, data: [JSON.parse(JSON.stringify(W.sop))] };
      if (/^kith_sop_config\?id=eq\.current&version=eq\.(\d+)/.test(path) && o.method === 'patch') {
        const v = +path.match(/version=eq\.(\d+)/)[1];
        W.patches.push({ path, body: o.body });
        if (W.failPatch) return { code: 500, data: null };
        if (v !== W.sop.version) return { code: 200, data: [] };
        W.sop = { version: o.body.version, data: o.body.data };
        return { code: 200, data: [W.sop] };
      }
      if (path === 'kith_sop_history') { W.history.push(o.body); return { code: 201, data: null }; }
      throw new Error('unexpected apSb ' + path);
    },
    mgAct: (R, k, j, n, text, l, body) => W.acts.push({ k, text, body }),
    mgT: () => '',
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/kith-sop-joseph.gs', 'utf8'), ctx);
  const logan = { name: 'Logan', wa: '447000000001', roles: ['director'] };
  const sudha = { name: 'Sudha', wa: '447000000002', roles: ['workshop'] };
  W.run = (msgs, { live = true, handled, now = 1e12 } = {}) => {
    const inbox = { Joseph: {}, Aisha: {} };
    msgs.forEach(m => { const ag = m.agent || 'Joseph'; (inbox[ag][m.wa || logan.wa] = inbox[ag][m.wa || logan.wa] || []).push({ t: m.t, text: m.text, named: false }); });
    const R = { now, live, logan, staff: [logan, sudha], inbox, handled: handled || { ['sop:' + logan.wa]: 0 },
      sayNow: (p, text) => { W.said.push({ to: p.name, text }); return true; } };
    W.R = R; ctx.mgSop(R); return R;
  };
  return W;
}
const good = { ok: true, data: { kind: 'sop_change', base_version: 9, summary: 'x',
  changes: [{ path: ['bodywork', 'panelBase', 'Roof'], label: 'bodywork › panelBase › Roof', old: 400, new: 300, why: 'roof 300', warning: '' },
            { path: ['bodywork', 'panelUplift', '7-seater / SUV'], label: 'bodywork › panelUplift › 7-seater / SUV', old: 40, new: 20, why: 'SUV 270', warning: '' }],
  rejected: [], questions: [], not_possible: [] } };

// 1. ask → list, nothing saved
let W = world({ brain: good });
let R = W.run([{ t: 1e12 - 5000, text: 'SOP: roofs 300 + VAT and SUVs 270' }]);
t('ask: Brain called with his words (SOP: stripped)', W.brainBody && W.brainBody.sop_change.instruction === 'roofs 300 + VAT and SUVs 270', JSON.stringify(W.brainBody));
t('ask: Logan gets the list', W.said.length === 1 && /Roof: 400 → 300/.test(W.said[0].text) && /YES SOP/.test(W.said[0].text), W.said[0] && W.said[0].text);
t('ask: nothing saved yet', W.patches.length === 0 && W.sop.data.bodywork.panelBase.Roof === 400);
t('ask: pending kept', W.row && W.row.pending && W.row.pending.base_version === 9 && W.row.pending.changes.length === 2);
t('ask: message marked used (sign-offs never see it)', R.inbox.Joseph[R.logan.wa][0].used === true);

// 2. YES SOP → saved as v10 with history
R = W.run([{ t: 1e12 + 1000, text: 'YES SOP' }], { now: 1e12 + 5000, handled: { ['sop:' + '447000000001']: 1e12 - 5000 } });
t('yes: saved', W.sop.version === 10 && W.sop.data.bodywork.panelBase.Roof === 300 && W.sop.data.bodywork.panelUplift['7-seater / SUV'] === 20, JSON.stringify(W.sop));
t('yes: only if version unchanged (version in the filter)', /version=eq\.9/.test(W.patches[0].path));
t('yes: named Logan (via Joseph)', W.patches[0].body.updated_by === 'Logan (via Joseph)' && /Asked Joseph/.test(W.patches[0].body.note));
t('yes: history written', W.history.length === 1 && W.history[0].version === 10);
t('yes: told it saved', /Saved — SOP is now v10/.test(W.said.at(-1).text), W.said.at(-1).text);
t('yes: pending cleared', W.row.pending === null);
t('yes: other prices untouched', W.sop.data.bodywork.panelBase.Bonnet === 300);

// 3. YES SOP again → nothing waiting
R = W.run([{ t: 1e12 + 9000, text: 'yes sop' }], { now: 1e12 + 10000, handled: { ['sop:447000000001']: 1e12 + 1000 } });
t('yes twice: nothing waiting, no second save', W.patches.length === 1 && /no SOP change waiting/.test(W.said.at(-1).text));

// 4. someone else saved in between → refused
W = world({ brain: good }); W.run([{ t: 1e12 - 5000, text: 'SOP roofs 300' }]);
W.sop.version = 10;
W.run([{ t: 1e12 + 1000, text: 'Yes SOP' }], { now: 1e12 + 5000, handled: { 'sop:447000000001': 1e12 - 5000 } });
t('version moved: nothing saved', W.patches.length === 0 && /changed by someone else/.test(W.said.at(-1).text), W.said.at(-1).text);

// 5. value changed since (same version, e.g. hand edit without version bump) → refused
W = world({ brain: good }); W.run([{ t: 1e12 - 5000, text: 'SOP roofs 300' }]);
W.sop.data.bodywork.panelBase.Roof = 350;
W.run([{ t: 1e12 + 1000, text: 'YES SOP' }], { now: 1e12 + 5000, handled: { 'sop:447000000001': 1e12 - 5000 } });
t('value moved: nothing saved', W.patches.length === 0 && /changed since/.test(W.said.at(-1).text));

// 6. NO SOP
W = world({ brain: good }); W.run([{ t: 1e12 - 5000, text: 'SOP roofs 300' }]);
W.run([{ t: 1e12 + 1000, text: 'no sop' }], { now: 1e12 + 5000, handled: { 'sop:447000000001': 1e12 - 5000 } });
t('no: nothing saved, pending cleared', W.patches.length === 0 && W.row.pending === null && /left the SOP/.test(W.said.at(-1).text));

// 7. stale pending (over 24 h) not saved
W = world({ brain: good }); W.run([{ t: 1e12 - 5000, text: 'SOP roofs 300' }]);
W.run([{ t: 1e12 + 25 * 3600e3, text: 'YES SOP' }], { now: 1e12 + 25 * 3600e3 + 1000, handled: { 'sop:447000000001': 1e12 - 5000 } });
t('over 24 h: not saved', W.patches.length === 0);

// 8. only Logan
W = world({ brain: good });
const R8 = W.run([{ t: 1e12 - 5000, text: 'SOP make bonnets 1000', wa: '447000000002' }]);
t('Sudha cannot change the SOP', W.brainCalls === 0 && W.said.length === 0 && !R8.inbox.Joseph['447000000002'][0].used);

// 9. plain YES (a sign-off answer) is left alone
W = world({ brain: good }); const R9 = W.run([{ t: 1e12 - 5000, text: 'YES AB12CDE' }, { t: 1e12 - 4000, text: 'yes' }]);
t('plain YES not taken', W.brainCalls === 0 && W.said.length === 0 && !R9.inbox.Joseph[R9.logan.wa][0].used && !R9.inbox.Joseph[R9.logan.wa][1].used);

// 10. first run doesn't act on old messages
W = world({ brain: good });
const ctxW = world({ brain: good });
// call mgSop directly with an empty handled map
ctxW.run([{ t: 1e12 - 100, text: 'SOP roofs 300' }], { handled: {} });
t('first run: no action on the backlog', ctxW.brainCalls === 0 && ctxW.said.length === 0);

// 11. test mode never saves
W = world({ brain: good }); W.run([{ t: 1e12 - 5000, text: 'SOP roofs 300' }]);
W.row = { pending: { t: 1e12, base_version: 9, changes: good.data.changes, instruction: 'x' } };
W.run([{ t: 1e12 + 1000, text: 'YES SOP' }], { live: false, now: 1e12 + 5000, handled: { 'sop:447000000001': 1e12 - 5000 } });
t('test mode: nothing saved', W.patches.length === 0 && /test mode/.test(W.said.at(-1).text));

// 12. Brain down / nothing found / questions
W = world({ brain: { ok: false, error: 'HTTP 502' } }); W.run([{ t: 1e12 - 5000, text: 'SOP roofs 300' }]);
t('Brain down: clear message, nothing pending', /couldn't work that SOP change out/.test(W.said[0].text) && !W.row.pending);
W = world({ brain: { ok: true, data: { base_version: 9, changes: [], rejected: [], questions: ['Inc or ex VAT?'], not_possible: [] } } });
W.run([{ t: 1e12 - 5000, text: 'SOP roofs 300' }]);
t('question asked back, nothing pending', /Inc or ex VAT\?/.test(W.said[0].text) && !W.row.pending && !/YES SOP/.test(W.said[0].text));

// 13. patch fails → told, nothing claimed
W = world({ brain: good }); W.run([{ t: 1e12 - 5000, text: 'SOP roofs 300' }]); W.failPatch = true;
W.run([{ t: 1e12 + 1000, text: 'YES SOP' }], { now: 1e12 + 5000, handled: { 'sop:447000000001': 1e12 - 5000 } });
t('save failed: says so', /didn't go through/.test(W.said.at(-1).text) && W.history.length === 0);

// 14. message to Aisha's inbox still handled
W = world({ brain: good }); W.run([{ t: 1e12 - 5000, text: 'Aisha, SOP roofs 300', agent: 'Aisha' }]);
t('works from Aisha thread too', W.brainCalls === 1 && /Roof/.test(W.said[0].text));

// 15. the guard line in kith-manager.gs: any SOP message from Logan is closed before sign-offs
const gs = fs.readFileSync(__dirname + '/kith-manager.gs', 'utf8');
const line = gs.split('\n').find(l => /SOP messages never answer a sign-off/.test(l));
t('guard line present before mgAnswers', line && gs.indexOf(line) < gs.indexOf('  mgAnswers(R);'));
const Rg = { logan: { wa: 'L' }, inbox: { Joseph: { L: [{ text: 'YES SOP' }, { text: 'YES AB12CDE' }], S: [{ text: 'sop' }] }, Aisha: { L: [{ text: 'rate card update' }] } } };
vm.runInNewContext(line.replace(/^\s+/, ''), { R: Rg });
t('guard: YES SOP closed', Rg.inbox.Joseph.L[0].used === true && Rg.inbox.Aisha.L[0].used === true);
t('guard: sign-off YES untouched', !Rg.inbox.Joseph.L[1].used);
t('guard: other staff untouched', !Rg.inbox.Joseph.S[0].used);

console.log(`${pass} passed, ${fail} failed`);
fails.forEach(f => console.log('  FAIL', f));
if (fail) process.exit(1);
