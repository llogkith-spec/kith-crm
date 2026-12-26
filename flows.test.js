// Service flows board (flows.html): jobs land on the right board and no open job drops out of sight.
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync(__dirname + '/flows.html', 'utf8');
const src = html.slice(html.indexOf("'use strict';"), html.indexOf('</script>\n</body>'));
const el = () => ({ appendChild() {}, style: {}, innerHTML: '', textContent: '' });
const KITHLines = require('./kith-lines.js');
const { FLOWS, lineOf, colOf, isOpen, laterOf, card } = new Function('KithCore', 'KITHLines', 'document', 'localStorage', 'location', 'setInterval',
  src + '\n;return { FLOWS, lineOf, colOf, isOpen, laterOf, card };')({ URL: '', KEY: '', staff: () => [], BOSS: '' }, KITHLines,
  { getElementById: el, createElement: el }, { getItem: () => null }, { search: '' }, () => 0);
let n = 0; const ok = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const line = (work, x) => lineOf(Object.assign({ id: 'J1', work }, x));
ok(line('Front shocks and wheel alignment'), 'mechanical', 'alignment after a repair stays with the repair');
ok(line('4 wheel alignment'), 'sub', 'alignment on its own');
ok(line('Stage 1 remap'), 'sub'); ok(line('AdBlue solution'), 'sub');
ok(line('Front brakes', { notes: 'customer asked about tracking' }), 'mechanical', 'a note does not move the job');
ok(line('DPF clean', { line: 'mechanical', sub: 'repairs' }), 'mechanical', 'set by hand wins');
ok(line('MOT', { line: 'bodywork' }), 'bodywork', 'set by hand wins');
ok(line('Full service and MOT'), 'service'); ok(line('Rear bumper respray'), 'bodywork');
ok(line('2 tyres'), 'tyres'); ok(line('Back box'), 'exhaust'); ok(line('Full service', { isB2B: 'true' }), 'fleet');
const LIVE = ['intake', 'range', 'labour', 'parts', 'financial', 'signoff', 'contact', 'contacted', 'waiting', 'waiting2', 'ready', 'booked', 'po', 'raised', 'so', 'soraised', 'checkin', 'authwait', 'inprog', 'done', 'accounts', 'receivable', 'review', 'followup'];
for (const [k, f] of Object.entries(FLOWS)) {
  for (const s of LIVE) ok(colOf(f, { stage: s }) >= 0, true, k + ' shows ' + s);
  for (const s of ['accounts', 'receivable']) ok(isOpen(f, { stage: s }), true, k + ' ' + s + ' is still open until paid');
  ok(isOpen(f, { stage: 'review' }), false, k + ' paid is closed');
  ok(laterOf(f, [{ stage: 'later' }]) + (colOf(f, { stage: 'later' }) >= 0 ? 1 : 0), 1, k + ' counts call-back-later jobs');
  const c = colOf(f, { stage: 'receivable' });
  ok(/Not paid yet/.test(card({ id: 'J1', stage: 'receivable', stageAt: 1 }, f, c)), true, k + ' says not paid');
}
// 26 Dec: a website quote with no work line goes to its own board, not Mechanical
ok(lineOf({ id: 'web-1', service: 'Bodywork', jobs: [{ name: 'Front bumper' }] }), 'bodywork'); ok(lineOf({ id: 'web-2', service: 'Tyres', jobs: [{ name: '4 × 205/55 R16' }] }), 'tyres');
ok(lineOf({ id: 'web-3', line: 'tuning', work: 'Tuning: Stage 1 remap' }), 'sub'); ok(lineOf({ id: 'web-4', service: 'Mechanical', jobs: [{ name: 'Full service' }] }), 'service');
console.log('✓ ' + n + ' passed');
