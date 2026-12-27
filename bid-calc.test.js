// node bid-calc.test.js
const assert = require('assert'); const B = require('./bid-calc.js'); let n = 0; const t = (s, f) => { f(); n++; };
const C = B.DEFAULTS;
t('recovery bands', () => { assert.strictEqual(B.recoveryCost(C, 4), 120); assert.strictEqual(B.recoveryCost(C, 8), 150); assert.strictEqual(B.recoveryCost(C, 40), 220); });
t('fee by band (Gold ≈ half of Blue + Assured)', () => { assert.strictEqual(B.bcaFee(C, 5000), 476); assert.strictEqual(B.bcaFee(C, 7000), 518); });
t('hammer + fee never over the cap', () => { [3000, 5519, 5520, 6000, 9999].forEach(cap => { const h = B.hammerFor(C, cap); assert.ok(h + B.bcaFee(C, h) <= cap, cap); }); });
t('worked example: £9,000 car, Blackbushe, no faults', () => {
  const r = B.calc({ salePrice: 9000, miles: 40, daysToSell: 10 });
  assert.strictEqual(r.costs, 1270); assert.ok(r.bid + r.bidFee <= 6730 && r.bid + r.bidFee > 6600); assert.ok(r.walk + r.walkFee <= 7230); assert.ok(r.profitAtBid >= 1000 && r.profitAtBid < 1010); assert.strictEqual(r.warn.length, 0); });
t('faults raise prep and cut value', () => { const r = B.calc({ salePrice: 9000, miles: 40, faults: { panel: 2, catn: true } }); assert.strictEqual(r.prep, 900 + 2 * 150); assert.strictEqual(r.saleAfter, 7650); });
t('worst case: coolant = head gasket, tapping = engine', () => { const r = B.calc({ salePrice: 9000, miles: 40, faults: { coolant: true, engine: true } }); assert.strictEqual(r.prep, 900 + 1200 + 3000); });
t('slow seller warned', () => assert.ok(B.calc({ salePrice: 9000, daysToSell: 30 }).warn.some(w => /hot seller/.test(w))));
t('bot repairs (parts + labour) and real BCA fee table', () => {
  const r = B.calc({ salePrice: 9000, recovery: 200, prepBase: 700, repairs: [{ fault: 'Coolant loss', job: 'Head gasket', parts: 220, labour: 300 }], bcaFees: [[null, 600]] });
  assert.strictEqual(r.prep, 1220); assert.strictEqual(r.bidFee, 600); assert.strictEqual(r.bid + 600, Math.floor((9000 - 1220 - 200 - 150 - 1000 - 600) / 10) * 10 + 600); });
console.log('✓ ' + n + ' passed');
