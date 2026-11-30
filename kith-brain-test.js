/* KITH Brain — bodywork stress test (30 Nov 2026)
   Two kinds of case:
   A. STRUCTURED — panels given (the website car diagram / CRM damage picker).
      Pure SOP arithmetic, no AI: the Brain must match the SOP to the pound.
   B. FREE TEXT — how a customer or adviser would describe the damage. The AI
      must pick the right panels and damage, give NO labour hours for bodywork,
      and the price must equal the SOP price for those panels.
   Expected prices are worked out here from Logan's rules, independently of the
   Brain's code, using the live SOP numbers (kith_sop_config).
   Used by kith-brain-test.html; also runnable from a console. */
(function (root) {
  'use strict';

  var PANEL_NAMES = {
    'front-bumper': 'Front bumper', 'rear-bumper': 'Rear bumper', 'bonnet': 'Bonnet', 'roof': 'Roof',
    'boot': 'Boot / tailgate', 'door': 'Door (each)', 'sliding-door': 'Sliding door',
    'front-wing': 'Front quarter panel', 'rear-quarter': 'Rear quarter panel', 'trim': 'Trim / moulding'
  };
  var SIZE_KEY = { small: '5-seater', medium: '5-seater', large: '7-seater / SUV', van: 'Large van', '9-seater': '9-seater van' };

  // Logan's bodywork rules (SOP v8): per panel, ex VAT
  //   panel price = base + size uplift; -25% if the car is over 10 years old; -20% each when 3+ panels are painted
  //   scratch / scuff = 90% of the panel price · respray = panel price · dent = panel price + £70 (shallow) to £300 (bad)
  //   blend: unknown → allow £50 (£100 door) at the top only
  //   range: low = total x 1.2 (VAT) rounded down to £5; high = max(top x 1.2, low x 1.25) rounded up to £5
  function expected(sop, panels, size, year) {
    var bw = sop.bodywork || {}, base = bw.panelBase || {}, upl = bw.panelUplift || {};
    var uplift = Number(upl[SIZE_KEY[size] || '5-seater']) || 0;
    var age = bw.vehicleAgeDiscount || { overYears: 10, pct: 0.25 };
    var old = year && (new Date().getFullYear() - year) > (age.overYears || 10);
    var straight = bw.straightening || { shallowMin: 70, badMax: 300 };
    var blend = bw.blend || { panel: 50, door: 100 };
    var scratch = Number.isFinite(Number(bw.scratchPct)) ? Number(bw.scratchPct) : 0.9;
    var alloy = bw.alloy || { min: 80, max: 120 }, aLo = 0, aHi = 0;
    panels.filter(function (p) { return p.panel === 'alloy'; }).forEach(function () { aLo += alloy.min; aHi += alloy.max; });
    var priced = panels.filter(function (p) { return base[PANEL_NAMES[p.panel]] != null; });
    var multi = priced.length > 2 ? (Number(bw.multiPanelDiscount) || 0) : 0;
    var lo = aLo, hi = aHi;
    priced.forEach(function (p) {
      var paint = (base[PANEL_NAMES[p.panel]] + uplift) * (old ? 1 - age.pct : 1) * (1 - multi);
      var l, h;
      if (/scratch|scuff|smart/.test(p.damage)) { l = h = paint * scratch; }
      else if (p.damage === 'dent') { l = paint + straight.shallowMin; h = paint + straight.badMax; }
      else { l = h = paint; }
      var b = /door/.test(p.panel) ? blend.door : blend.panel;
      if (p.blend === true) { l += b; h += b; } else if (p.blend == null) h += b;
      lo += l; hi += h;
    });
    var up = ((sop.instantRange || {}).upperPct || 25) / 100;
    return { lo: Math.floor(lo * 1.2 / 5) * 5, hi: Math.ceil(Math.max(hi * 1.2, lo * 1.2 * (1 + up)) / 5) * 5, panels: priced.length + (aLo ? 1 : 0) };
  }

  var Y = new Date().getFullYear();
  // A. structured — exact SOP arithmetic
  var STRUCTURED = [
    { name: 'Rear bumper scuff, small car', size: 'small', year: Y - 3, panels: [{ panel: 'rear-bumper', damage: 'scuff' }] },
    { name: 'Front bumper respray, small car', size: 'small', year: Y - 3, panels: [{ panel: 'front-bumper', damage: 'respray' }] },
    { name: 'Door dent (range £70–£300 straightening)', size: 'small', year: Y - 3, panels: [{ panel: 'door', damage: 'dent' }] },
    { name: 'Bonnet respray, SUV (+£40)', size: 'large', year: Y - 2, panels: [{ panel: 'bonnet', damage: 'respray' }] },
    { name: 'Sliding door scratch, van (+£100)', size: 'van', year: Y - 4, panels: [{ panel: 'sliding-door', damage: 'scratch' }] },
    { name: 'Roof respray, 14-year-old car (-25%)', size: 'small', year: Y - 14, panels: [{ panel: 'roof', damage: 'respray' }] },
    { name: 'Exactly 10 years old — no age discount', size: 'small', year: Y - 10, panels: [{ panel: 'roof', damage: 'respray' }] },
    { name: '2 panels — no multi-panel discount', size: 'small', year: Y - 3, panels: [{ panel: 'front-bumper', damage: 'scuff' }, { panel: 'rear-bumper', damage: 'scuff' }] },
    { name: '3 panels — 20% multi-panel discount', size: 'small', year: Y - 3, panels: [{ panel: 'door', damage: 'scratch' }, { panel: 'door', damage: 'scratch' }, { panel: 'front-wing', damage: 'scratch' }] },
    { name: 'Blend known (+£50 both ends)', size: 'small', year: Y - 3, panels: [{ panel: 'rear-quarter', damage: 'respray', blend: true }] },
    { name: 'No blend needed', size: 'small', year: Y - 3, panels: [{ panel: 'boot', damage: 'respray', blend: false }] },
    { name: 'Old SUV, 4 panels, dent + scratches', size: 'large', year: Y - 12, panels: [{ panel: 'door', damage: 'dent' }, { panel: 'door', damage: 'scratch' }, { panel: 'rear-quarter', damage: 'scratch' }, { panel: 'rear-bumper', damage: 'scuff' }] },
    { name: 'Trim / moulding scratch', size: 'small', year: Y - 3, panels: [{ panel: 'trim', damage: 'scratch' }] },
    { name: 'Unknown panel (headlight) is left unpriced', size: 'small', year: Y - 3, panels: [{ panel: 'headlight', damage: 'crack' }, { panel: 'rear-bumper', damage: 'scuff' }], unpriced: 1 }
  ];

  // B. free text — the AI has to work out the panels. `want` = panels it must find.
  var FREE = [
    { name: 'Scratch on rear bumper', vehicle: '2019 Volkswagen Golf', size: 'small', year: 2019, complaint: 'Scratch on my rear bumper, can you fix it?', want: [['rear-bumper', 'scratch']] },
    { name: 'Driver door dent', vehicle: '2020 Ford Focus', size: 'small', year: 2020, complaint: 'Someone dented my driver side door in a car park', want: [['door', 'dent']] },
    { name: 'Keyed down one side (4 panels)', vehicle: '2018 BMW 3 Series', size: 'small', year: 2018, complaint: 'My car has been keyed all down the passenger side - front wing, both doors and the rear quarter', want: [['front-wing', 'scratch'], ['door', 'scratch'], ['door', 'scratch'], ['rear-quarter', 'scratch']] },
    { name: 'Cracked front bumper', vehicle: '2017 Audi A3', size: 'small', year: 2017, complaint: 'Front bumper is cracked and needs repairing and painting', want: [['front-bumper', 'dent']] },
    { name: 'Bonnet stone chips respray', vehicle: '2016 Mercedes C-Class', size: 'small', year: 2016, complaint: 'Bonnet has loads of stone chips, I want it resprayed', want: [['bonnet', 'respray']] },
    { name: 'Hail dents on roof, old car', vehicle: '2014 Toyota Prius', size: 'small', year: 2014, complaint: 'Hail damage, lots of small dents on the roof', want: [['roof', 'dent']] },
    { name: 'Tailgate dent on SUV', vehicle: '2021 Nissan Qashqai', size: 'large', year: 2021, complaint: 'Reversed into a post, dent in the tailgate', want: [['boot', 'dent']] },
    { name: 'Van sliding door scratch', vehicle: '2019 Ford Transit Custom', size: 'van', year: 2019, complaint: 'Long scratch along the sliding door', want: [['sliding-door', 'scratch']] },
    { name: 'Both bumpers scuffed', vehicle: '2018 Ford Fiesta', size: 'small', year: 2018, complaint: 'Both front and rear bumpers are scuffed on the corners', want: [['front-bumper', 'scratch'], ['rear-bumper', 'scratch']] },
    { name: 'Wing + bumper dent from bollard', vehicle: '2019 Kia Sportage', size: 'large', year: 2019, complaint: 'Hit a bollard, dent in the nearside front wing and the front bumper', want: [['front-wing', 'dent'], ['front-bumper', 'dent']] },
    { name: 'Peeling lacquer rear bumper', vehicle: '2015 Honda Civic', size: 'small', year: 2015, complaint: 'Lacquer is peeling off the rear bumper', want: [['rear-bumper', 'respray']] },
    { name: 'Whole side scraped (6 panels)', vehicle: '2020 Skoda Octavia', size: 'small', year: 2020, complaint: 'Scraped the whole driver side along a wall - front bumper, front wing, both doors, rear quarter and rear bumper', want: [['front-bumper', 'scratch'], ['front-wing', 'scratch'], ['door', 'scratch'], ['door', 'scratch'], ['rear-quarter', 'scratch'], ['rear-bumper', 'scratch']] },
    { name: 'Crease in rear quarter, old car', vehicle: '2012 Vauxhall Corsa', size: 'small', year: 2012, complaint: 'There is a crease in the rear quarter panel', want: [['rear-quarter', 'dent']] },
    { name: 'Asks for PDR (we straighten + paint)', vehicle: '2022 Toyota Yaris', size: 'small', year: 2022, complaint: 'Small ding in the passenger door, can you do paintless dent removal?', want: [['door', 'dent']] },
    { name: 'Tesla bonnet scratch', vehicle: '2024 Tesla Model 3', size: 'small', year: 2024, complaint: 'Scratch on the bonnet', want: [['bonnet', 'scratch']] },
    { name: '7-seater sliding door dent', vehicle: '2017 Volkswagen Sharan', size: 'large', year: 2017, complaint: 'Dent in the sliding door', want: [['sliding-door', 'dent']] },
    { name: 'Mixed: bumper scuff + service', vehicle: '2019 Volkswagen Golf 1.5 TSI', size: 'small', year: 2019, complaint: 'Rear bumper scuffed and it is also due a full service', want: [['rear-bumper', 'scratch']], mechanical: true },
    { name: 'Door mirror cover scratched', vehicle: '2019 Audi A4', size: 'small', year: 2019, complaint: 'Wing mirror cover is scratched', want: 'any', note: 'Not on the panel table — should be trim or left for the estimator' },
    { name: 'Four alloys scuffed', vehicle: '2019 BMW 1 Series', size: 'small', year: 2019, complaint: 'All 4 alloy wheels are scuffed and need refurbishing', want: [['alloy', 'scratch'], ['alloy', 'scratch'], ['alloy', 'scratch'], ['alloy', 'scratch']], note: 'Alloys are £80–£120 + VAT each, not a body panel' },
    { name: 'Full respray / colour change', vehicle: '2019 Volkswagen Golf', size: 'small', year: 2019, complaint: 'I want a full respray of the whole car, colour change', want: 'repaint', note: 'SOP has a full-repaint table (small car £1,650–£2,460) — should not be added up panel by panel' },
    { name: 'Cracked headlight', vehicle: '2018 Ford Focus', size: 'small', year: 2018, complaint: 'Headlight lens is cracked', want: 'none', note: 'A part, not paintwork' },
    { name: 'Sprinter rear door scuff', vehicle: '2020 Mercedes Sprinter van', size: 'van', year: 2020, complaint: 'Rear door of my van is scuffed', want: [['door', 'scratch']] }
  ];

  function norm(d) { d = String(d || '').toLowerCase(); return /scratch|scuff|smart/.test(d) ? 'scratch' : d; }
  function sig(list) { return list.map(function (x) { return x[0] + ':' + norm(x[1]); }).sort().join(','); }

  async function call(url, key, body) {
    var r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key, 'x-caller': 'brain-bodywork-test' }, body: JSON.stringify(body) });
    var t = await r.text(); var j; try { j = JSON.parse(t); } catch (e) { j = { error: t.slice(0, 200) }; }
    if (!r.ok && !j.error) j.error = 'HTTP ' + r.status;
    return j;
  }

  async function run(opt) {
    var base = opt.url.replace(/\/$/, ''), key = opt.key, out = [], emit = opt.onResult || function () {};
    var sopRow = await fetch(base + '/rest/v1/kith_sop_config?id=eq.current&select=data,version', { headers: { apikey: key, Authorization: 'Bearer ' + key } }).then(function (r) { return r.json(); });
    var sop = sopRow[0].data, brain = base + '/functions/v1/brain';
    for (var i = 0; i < STRUCTURED.length; i++) {
      var c = STRUCTURED[i], exp = expected(sop, c.panels, c.size, c.year);
      var res = await call(brain, key, { customer_type: 'retail', vehicle: 'test', bodywork: { panels: c.panels, size: c.size, year: c.year } });
      var got = res.total_range || {}, unp = (res.jobs || []).filter(function (j) { return j.unpriced; }).length;
      var ok = !res.error && got.lo === exp.lo && got.hi === exp.hi && unp === (c.unpriced || 0);
      var r1 = { kind: 'A', name: c.name, ok: ok, expected: '£' + exp.lo + '–£' + exp.hi, got: res.error ? 'ERROR ' + res.error : '£' + got.lo + '–£' + got.hi + (unp ? ' (' + unp + ' unpriced)' : ''),
        detail: (res.jobs || []).map(function (j) { return j.job_label + (j.working ? ' [' + j.working + ']' : ''); }).join(' | ') };
      out.push(r1); emit(r1);
    }
    for (var k = 0; k < FREE.length; k++) {
      var f = FREE[k], t0 = Date.now();
      var res2 = await call(brain, key, { customer_type: 'retail', vehicle: f.vehicle, complaint: f.complaint });
      var body = (res2.jobs || []).filter(function (j) { return String(j.tier).toUpperCase() === 'BODY'; });
      var bodyHours = body.some(function (j) { return Number(j.srt_hours) > 0; });
      var gotSig = sig(body.filter(function (j) { return !j.unpriced; }).map(function (j) { return [j.panel, j.damage]; }));
      var mech = (res2.jobs || []).filter(function (j) { return String(j.tier).toUpperCase() !== 'BODY'; });
      var ok2, exp2 = '', why = [];
      if (res2.error) { ok2 = false; why.push('error'); }
      else if (Array.isArray(f.want)) {
        var e2 = expected(sop, f.want.map(function (w) { return { panel: w[0], damage: norm(w[1]) === 'scratch' ? 'scratch' : w[1] }; }), f.size, f.year);
        exp2 = sig(f.want) + ' → £' + e2.lo + '–£' + e2.hi;
        var panelsOk = gotSig === sig(f.want);
        var bodyRange = body.length ? (function () { var bs = body.filter(function (j) { return !j.unpriced; }); var lo = 0, hi = 0; bs.forEach(function (j) { lo += j.lo_ex_vat || 0; hi += j.hi_ex_vat || 0; }); return { lo: Math.floor(lo * 1.2 / 5) * 5, hi: Math.ceil(Math.max(hi * 1.2, lo * 1.2 * 1.25) / 5) * 5 }; })() : { lo: 0, hi: 0 };
        var priceOk = !f.mechanical ? (res2.total_range || {}).lo === e2.lo && (res2.total_range || {}).hi === e2.hi : bodyRange.lo === e2.lo && bodyRange.hi === e2.hi;
        if (!panelsOk) why.push('panels/damage differ');
        if (panelsOk && !priceOk) why.push('price differs (size or age read differently)');
        if (bodyHours) why.push('gave labour hours for bodywork');
        if (f.mechanical && !mech.length) why.push('missed the mechanical job');
        ok2 = panelsOk && priceOk && !bodyHours && !(f.mechanical && !mech.length);
      } else if (f.want === 'none') { exp2 = 'no body panel priced'; ok2 = !body.filter(function (j) { return !j.unpriced; }).length; if (!ok2) why.push('priced as a body panel'); }
      else if (f.want === 'repaint') { exp2 = 'full repaint price (£1,650+ small car)'; var lo3 = (res2.total_range || {}).lo || 0; ok2 = lo3 >= 1650 * 1.2 * 0.9; if (!ok2) why.push('added up panel by panel'); }
      else { exp2 = 'trim or left for estimator'; ok2 = !bodyHours && !res2.error; }
      var r2 = { kind: 'B', name: f.name, ok: ok2, expected: exp2, got: res2.error ? 'ERROR ' + res2.error : (gotSig || '(no body panels)') + ' → £' + (res2.total_range || {}).lo + '–£' + (res2.total_range || {}).hi + ' · ' + res2.confidence,
        why: why.join('; '), note: f.note || '', secs: Math.round((Date.now() - t0) / 100) / 10,
        size: res2.vehicle && (res2.vehicle.body_size || ''), year: res2.vehicle && res2.vehicle.year,
        detail: (res2.jobs || []).map(function (j) { return j.job_label + (j.srt_hours ? ' ' + j.srt_hours + 'h' : '') + (j.working ? ' [' + j.working + ']' : ''); }).join(' | ') };
      out.push(r2); emit(r2);
    }
    return out;
  }

  var api = { run: run, expected: expected, STRUCTURED: STRUCTURED, FREE: FREE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KithBrainTest = api;
})(typeof window !== 'undefined' ? window : globalThis);
