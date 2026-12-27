/* 27 Dec 2026 (Logan): BCA max-bid calculator. Works backwards from what the car will sell for:
   sale price − prep (£800–£1,000 + extra for the faults on the BCA report) − recovery from the BCA site
   − ads, storage and other fixed costs − margin (aim £1,000, never under £500) = most we can pay in total,
   then takes off the BCA buyer fee to give the hammer bid. Only hot sellers (sell within 14 days). */
(function (root) {
  var DEFAULTS = {
    prepBase: 900,                    // Logan: £800–£1,000 on average
    labourRate: 40,                   // Logan 27 Dec (later): bought cars, mechanical labour fixed at £40 an hour
    panelCost: 150,                   // Logan 27 Dec (later): bought cars, £150 a panel to break even (customers pay £250)
    marginTarget: 1000, marginMin: 500,
    ads: 50, storagePerDay: 0, daysToSellMax: 14, otherFixed: 100,
    // what the recovery company charges US (recovery.html): £120 ≤5 mi, £150 ≤8, £180 over 8 — plus a per-mile rate for long BCA runs
    recovery: { bands: [[5, 120], [8, 150]], over: 180, perMileOver: 2, overFrom: 20 },
    /* BCA buyer fee by hammer price, inc VAT — KITH is a GOLD account (Logan 27 Dec 2026). BCA publishes only the Blue
       (standard) table (April 2026 PDF); Gold pays less than half of that, so each band = 50% of Blue + the Gold BCA Assured
       report (£52 + VAT). The morning bot reads the exact Gold fee from the signed-in lot and that replaces this. */
    bcaFees: [[2999, 377], [3249, 438], [3499, 444], [3749, 451], [3999, 457], [4249, 460], [4499, 464], [4749, 470], [4999, 474], [5249, 476], [5499, 482], [5749, 486], [5999, 492], [6249, 498], [6499, 502], [6749, 509], [6999, 514], [7249, 518], [7499, 525], [7749, 530], [7999, 534], [8249, 546], [8499, 552], [8749, 556], [8999, 560], [9249, 566], [9499, 572], [9749, 577], [9999, 584], [Infinity, 584]],
    /* 27 Dec 2026 (Logan): "for each thing BCA lists, look at the worst possible issue" — coolant issue = head gasket,
       engine tapping = a whole engine. £ = our worst-case cost (parts + labour). 4th value = % off the sale price.
       'q' = priced per panel / per wheel. FIRST SETTINGS — change them in Settings. */
    faults: [
      ['coolant', 'Coolant loss / overheating', 1200, 0, 'Head gasket'],
      ['engine', 'Engine noise / tapping / knocking', 3000, 0, 'Replacement engine'],
      ['chain', 'Timing chain rattle', 1200, 0, 'Timing chain kit'],
      ['smoke', 'Smoke from exhaust', 1200, 0, 'Turbo'],
      ['eml', 'Engine warning light', 900, 0, 'DPF / EGR / injectors'],
      ['gearbox', 'Gearbox noise / jumping gear / DSG fault', 2500, 0, 'Replacement gearbox'],
      ['clutch', 'Clutch slipping / judder', 900, 0, 'Clutch + flywheel'],
      ['susp', 'Suspension knock / noise', 500, 0, 'Shocks, springs, arms'],
      ['steer', 'Steering fault / warning', 800, 0, 'Steering rack'],
      ['elec', 'Electrical fault / warning lights', 600, 0, 'Module or wiring'],
      ['ac', 'Air con not working', 600, 0, 'Compressor'],
      ['nonrun', 'Non-runner / won\u2019t start', 3000, 0, 'Treat as engine'],
      ['panel', 'Scratches / scuffs (per panel)', 150, 0, 'Panel respray (our cost)', 'q'],
      ['dent', 'Dents (per panel)', 150, 0, 'Straighten + paint (our cost)', 'q'],
      ['rust', 'Rust / corrosion', 600, 0, 'Weld + paint'],
      ['alloy', 'Kerbed alloys (per wheel)', 120, 0, 'Refurb', 'q'],
      ['screen', 'Windscreen chip / crack', 300, 0, 'New screen'],
      ['keys', 'Only one key', 250, 0, 'Spare key'],
      ['interior', 'Interior damage / burns / stains', 300, 0, 'Valet + repair'],
      ['history', 'No service history', 0, 0.05, '5% off the sale price'],
      ['catn', 'Cat N', 0, 0.15, '15% off the sale price'],
      ['cats', 'Cat S', 0, 0.25, '25% off the sale price']
    ],
    sites: [['blackbushe', 'BCA Blackbushe', 40], ['brighton', 'BCA Brighton', 50], ['bedford', 'BCA Bedford', 70], ['peterborough', 'BCA Peterborough', 100],
      ['measham', 'BCA Measham', 120], ['nottingham', 'BCA Nottingham', 130], ['haydock', 'BCA Haydock', 200], ['bellevue', 'BCA Manchester', 200]]
  };
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/[£,\s]/g, '')); return isNaN(n) ? 0 : n; }
  function recoveryCost(cfg, miles) {
    var R = cfg.recovery, m = num(miles);
    for (var i = 0; i < R.bands.length; i++) if (m <= R.bands[i][0]) return R.bands[i][1];
    return R.over + Math.max(0, m - R.overFrom) * R.perMileOver;
  }
  function bcaFee(cfg, hammer) { var b = cfg.bcaFees; for (var i = 0; i < b.length; i++) if (hammer <= b[i][0]) return b[i][1]; return b[b.length - 1][1]; }
  // highest hammer h with h + fee(h) <= cap
  function hammerFor(cfg, cap) {
    if (cap <= 0) return 0;
    var best = 0;
    cfg.bcaFees.forEach(function (b, i) {
      var lo = i ? cfg.bcaFees[i - 1][0] + 1 : 0, hi = b[0], h = Math.min(hi, cap - b[1]);
      if (h >= lo && h > best) best = h;
    });
    return Math.floor(best / 10) * 10;   // bid in £10s
  }
  function calc(input, cfg) {
    cfg = cfg || DEFAULTS;
    if (input.bcaFees && input.bcaFees.length) cfg = Object.assign({}, cfg, { bcaFees: input.bcaFees.map(function (b) { return [b[0] == null ? Infinity : b[0], b[1]]; }) });
    var sale = num(input.salePrice || input.marketValue), faults = input.faults || {}, extra = 0, valueCut = 0, lines = [];
    cfg.faults.forEach(function (f) {
      var on = faults[f[0]]; if (!on) return;
      var qty = f[5] === 'q' ? Math.max(1, num(on)) : 1;
      if (f[2]) { extra += f[2] * qty; lines.push([f[1] + (qty > 1 ? ' ×' + qty : '') + (f[4] ? ' → ' + f[4] : ''), f[2] * qty]); }
      if (f[3]) valueCut += f[3];
    });
    (input.repairs || []).forEach(function (r) { var c = num(r.parts) + num(r.labour); extra += c; lines.push([(r.fault || '') + (r.job ? ' → ' + r.job : '') + (r.parts != null ? ' (parts £' + Math.round(num(r.parts)) + ' + labour £' + Math.round(num(r.labour)) + ')' : ''), c]); });
    var saleAfter = Math.round(sale * (1 - valueCut));
    var prep = num(input.prepBase != null && input.prepBase !== '' ? input.prepBase : cfg.prepBase) + extra;
    var recovery = input.recovery != null && input.recovery !== '' ? num(input.recovery) : recoveryCost(cfg, input.miles);
    var days = Math.min(num(input.daysToSell) || cfg.daysToSellMax, 30);
    var fixed = num(input.ads != null ? input.ads : cfg.ads) + cfg.storagePerDay * days + num(input.otherFixed != null ? input.otherFixed : cfg.otherFixed);
    var costs = prep + recovery + fixed;
    var capTarget = saleAfter - costs - cfg.marginTarget, capMin = saleAfter - costs - cfg.marginMin;
    var bid = hammerFor(cfg, capTarget), walk = hammerFor(cfg, capMin);
    var warn = [];
    if (num(input.daysToSell) > cfg.daysToSellMax) warn.push('Not a hot seller — AutoTrader says ' + num(input.daysToSell) + ' days to sell (we only buy ' + cfg.daysToSellMax + ' days or less).');
    var cap = num(input.capClean);
    if (cap && walk > cap * 1.15) warn.push('Walk-away bid is more than 15% over CAP clean (£' + cap + ').');
    if (!bid) warn.push('No bid leaves a £' + cfg.marginTarget + ' margin at this sale price.');
    if (!walk) warn.push('Even at £' + cfg.marginMin + ' margin it does not work — leave it.');
    return { sale: sale, saleAfter: saleAfter, valueCut: valueCut, prep: prep, faultLines: lines, recovery: recovery, fixed: fixed, costs: costs,
             bid: bid, bidFee: bid ? bcaFee(cfg, bid) : 0, walk: walk, walkFee: walk ? bcaFee(cfg, walk) : 0,
             profitAtBid: bid ? saleAfter - costs - bid - bcaFee(cfg, bid) : 0, warn: warn };
  }
  var api = { DEFAULTS: DEFAULTS, calc: calc, bcaFee: bcaFee, recoveryCost: recoveryCost, hammerFor: hammerFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KithBid = api;
})(this);
