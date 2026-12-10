// =====================================================================
// 📒 EVERYTHING — the whole business on one page, for any period.
// 🏖 HOLIDAYS  — days off per person, allowance left, holiday pay.
// 🚗 CARS      — every car bought and sold, with the profit on each.
//
// Loaded by accounts.html after its main script, so it uses that page's
// helpers (sales, invs, POs, SOs, bankTx, cashLedger, _moneyFor, _bkData,
// fetchStaff, fetchShiftsBetween, _wageSummary, sbAll, sbUp, sbDel …).
// Holidays and cars are stored in kith_bank_tx (HOL-… / CAR-…), the same
// table the payroll rates already use, so no new database table is needed.
// =====================================================================

// ---------- Income streams ----------
// Logan's streams (9 Dec 2026): B2B mechanical, B2B bodywork, retail
// mechanical, retail bodywork, accident management, buying & selling,
// rental — with mechanical broken down into servicing, service + MOT, MOT,
// repairs, … and cosmetic work (starlights and the like) on its own.
var EV_STREAMS = ['Retail mechanical','Retail bodywork','B2B mechanical','B2B bodywork',
                  'Accident management','Buying & selling','Rental','Own cars (prep)'];
var EV_B2B_NAMES = null;   // company names from the pipeline's B2B list

function evSaleText(s) {
  return [s.work, s.desc, s.labourDesc, s.service].join(' ').toLowerCase();
}
function evIsB2B(s) {
  var t = String(s.custType || '').toLowerCase();
  if (/internal|stock/.test(t)) return false;
  if (s.fleetAccount || /b2b|trade|fleet|\baa\b|account|garage|dealer|^yes$|insur|warrant/.test(t)) return true;
  if (/^(no|b2c|retail|walk ?in.*)$/.test(t)) return false;
  var n = String(s.customer || '').toLowerCase();
  return !!(n && EV_B2B_NAMES && EV_B2B_NAMES.some(function(c){ return c && (n.indexOf(c) > -1 || c.indexOf(n) > -1); }));
}
function evIsOwnCar(s) { return /internal|stock/i.test(String(s.custType || '')) || s.jobType === 'consumables' && false; }
function evIsBodywork(s) {
  if (/bodywork/i.test(s.service || '')) return true;
  if (/mechanical|tyres|tuning/i.test(s.service || '')) return false;
  if (typeof saleService === 'function') return saleService(s) === 'Bodywork';
  return /bumper|panel|respray|paint|dent|scratch|scuff|wing|bonnet|quarter/.test(evSaleText(s));
}
function evIsRental(s) { return /courtesy car|hire car|car hire|rental|courtesy vehicle/.test(evSaleText(s)); }
function evStream(s) {
  if (s._carSale) return 'Buying & selling';
  if (s.accident || /non.?fault|insurance claim|accident management/.test(evSaleText(s))) return 'Accident management';
  if (evIsOwnCar(s)) return 'Own cars (prep)';
  if (evIsRental(s)) return 'Rental';
  var b2b = evIsB2B(s), body = evIsBodywork(s);
  return (b2b ? 'B2B ' : 'Retail ') + (body ? 'bodywork' : 'mechanical');
}

// What the work was. First rule that matches wins.
var EV_WORK_RULES = [
  ['Cosmetic & accessories', /starlight|star light|headliner|ambient|tint|wrap\b|vinyl|body ?kit|spoiler|splitter|diffuser|ppf|ceramic|valet|detail|led upgrade|light bar|debadge|carbon/],
  ['Recovery',               /recover|\btow\b|towing|jump ?start|breakdown/],
  ['Service + MOT',          /servic.*\bmot\b|\bmot\b.*servic/],
  ['Servicing',              /\bservic|oil change|oil & filter|oil and filter/],
  ['MOT',                    /\bmot\b/],
  ['Diagnostics',            /diagnos|fault code|scan|warning light|investigat/],
  ['Tyres',                  /tyre|tire|puncture|alignment|tracking|balanc/],
  ['Tuning & remaps',        /remap|tuning|stage ?[123]|dyno|egr delete|dpf delete/],
  ['Exhaust',                /exhaust|catalytic|\bcat\b|\bdpf\b|back box|silencer/],
  ['Alloy wheels',           /alloy|wheel refurb|refurb/],
  ['Panels & paint',         /bumper|panel|respray|paint|door|wing|bonnet|quarter|scratch|dent|scuff|lacquer|smart repair/],
  ['Air con',                /air ?con|a\/c|aircon|re-?gas/],
  ['Electrics & battery',    /battery|alternator|starter|electric|wiring|bulb|headlight|lamp/],
  ['Brakes',                 /brake|disc|pad|caliper/],
  ['Suspension & steering',  /suspension|shock|spring|arm|bush|steering|drop link|ball joint|track rod/],
  ['Clutch & gearbox',       /clutch|gearbox|flywheel|dmf/],
  ['Engine & timing',        /timing|cambelt|water pump|engine|head gasket|turbo|injector|coolant|radiator/]
];
function evWorkType(s) {
  var t = evSaleText(s);
  for (var i = 0; i < EV_WORK_RULES.length; i++) if (EV_WORK_RULES[i][1].test(t)) return EV_WORK_RULES[i][0];
  return evIsBodywork(s) ? 'Bodywork — other' : 'Other repairs';
}

// ---------- Period ----------
var evPeriod = 'month', evAnchor = null;
function evRange() {
  var a = evAnchor || _bkToday(), d = new Date(a + 'T00:00:00');
  if (evPeriod === 'all') return {start:'0000-01-01', end:'9999-12-31', label:'Since the beginning'};
  if (evPeriod === 'quarter') {
    var q = Math.floor(d.getMonth()/3);
    var s = _ymdL(new Date(d.getFullYear(), q*3, 1)), e = _ymdL(new Date(d.getFullYear(), q*3+3, 0));
    return {start:s, end:e, label:'Q'+(q+1)+' '+d.getFullYear()+' ('+new Date(s+'T00:00:00').toLocaleDateString('en-GB',{month:'short'})+'–'+new Date(e+'T00:00:00').toLocaleDateString('en-GB',{month:'short'})+')'};
  }
  return _mnRange(a, evPeriod);
}
function evSet(p) { evPeriod = p; rEverything(); }
function evShift(n) {
  var d = new Date((evAnchor || _bkToday()) + 'T00:00:00');
  if (evPeriod === 'day') d.setDate(d.getDate() + n);
  else if (evPeriod === 'week') d.setDate(d.getDate() + 7*n);
  else if (evPeriod === 'month') d = new Date(d.getFullYear(), d.getMonth() + n, 1);
  else if (evPeriod === 'quarter') d = new Date(d.getFullYear(), d.getMonth() + 3*n, 1);
  else if (evPeriod === 'year') d = new Date(d.getFullYear() + n, 0, 1);
  evAnchor = _ymdL(d); rEverything();
}
function evNow() { evAnchor = null; rEverything(); }

// ---------- Small table helpers ----------
function evTable(title, sub, head, rows, foot, opts) {
  opts = opts || {};
  var num = function(i){ return i >= (opts.textCols || 1); };
  var cell = function(c, i, st){ return '<td style="padding:8px 10px;border-bottom:1px solid #f0f0f0;font-size:13px;vertical-align:top'+(num(i)?';text-align:right;white-space:nowrap':'')+(st||'')+'">'+c+'</td>'; };
  var body = rows.length ? rows.map(function(r){ return '<tr>'+r.map(function(c,i){ return cell(c,i); }).join('')+'</tr>'; }).join('')
                         : '<tr><td colspan="'+head.length+'" style="padding:14px;text-align:center;color:#999;font-size:13px">'+(opts.empty||'Nothing in this period.')+'</td></tr>';
  var f = foot ? '<tr style="background:#f7f7f9">'+foot.map(function(c,i){ return cell('<strong>'+c+'</strong>', i); }).join('')+'</tr>' : '';
  return '<div id="'+(opts.id||'')+'" style="'+cardStyle()+'padding:0;margin-bottom:14px;overflow-x:auto">'+
    '<div style="padding:14px 14px 8px"><div style="'+stitle()+'margin:0">'+title+'</div>'+(sub?'<div style="font-size:11px;color:#999;margin-top:3px">'+sub+'</div>':'')+'</div>'+
    '<table style="width:100%;border-collapse:collapse"><thead><tr>'+head.map(function(h,i){ return '<th style="padding:8px 10px;background:#fafafa;font-size:11px;color:#666;text-transform:uppercase;letter-spacing:.03em;border-bottom:1px solid #eee;'+(num(i)?'text-align:right':'text-align:left')+'">'+h+'</th>'; }).join('')+'</tr></thead>'+
    '<tbody>'+body+f+'</tbody></table></div>';
}
function evMoney(v, col) { return v ? '<span style="color:'+(col||'inherit')+'">'+_gbp(v)+'</span>' : '<span style="color:#ccc">—</span>'; }
function evPct(v, t) { return t ? Math.round(v/t*100) + '%' : '—'; }

// ---------- Loading the extra records ----------
var evHolidays = [], evCars = [], evClaims = [], evExtraLoaded = false;
async function evLoadExtra(force) {
  if (evExtraLoaded && !force) return;
  try {
    var got = await Promise.all([
      sbAll('kith_bank_tx?select=id,data&id=like.HOL-*&order=id.asc'),
      sbAll('kith_bank_tx?select=id,data&id=like.CAR-*&order=id.asc'),
      fetch(SB+'/rest/v1/jobs?id=in.(__amc__,__b2b_accounts__,__companies__)&select=id,data', {headers:SH}).then(function(r){ return r.ok ? r.json() : []; })
    ]);
    evHolidays = got[0].map(function(r){ return r.data; }).filter(function(d){ return d && d.kind === 'holiday'; });
    evCars = got[1].map(function(r){ return r.data; }).filter(function(d){ return d && d.kind === 'car'; });
    var names = [];
    (got[2] || []).forEach(function(r){
      var d = r.data || {};
      if (r.id === '__amc__') evClaims = Array.isArray(d.claims) ? d.claims : [];
      if (r.id === '__b2b_accounts__') (d.accounts || []).forEach(function(a){ if (a.company) names.push(a.company); (a.contacts||[]).forEach(function(c){ if (c.name) names.push(c.name); }); });
      if (r.id === '__companies__') (d.companies || []).forEach(function(c){ if (c.name) names.push(c.name); (c.aliases||[]).forEach(function(a){ names.push(a); }); });
    });
    EV_B2B_NAMES = names.map(function(n){ return String(n).toLowerCase().replace(/^(mr|mrs|ms|miss)\.?\s+/, '').trim(); }).filter(function(n){ return n.length > 2; });
    evExtraLoaded = true;
  } catch(e) { console.warn('evLoadExtra', e); }
}

// ---------- Holidays ----------
var EV_HOL_DEFAULT = 28;   // UK statutory minimum for a full-time week (5.6 weeks), bank holidays included
function _weekdaysBetween(a, b) {
  var n = 0, d = new Date(a + 'T00:00:00'), e = new Date(b + 'T00:00:00');
  while (d <= e) { var w = d.getDay(); if (w !== 0 && w !== 6) n++; d.setDate(d.getDate() + 1); }
  return n;
}
// Days of a holiday that fall inside [start, end] (pro rata on weekdays)
function _holDaysIn(h, start, end) {
  if (!h.from) return 0;
  var to = h.to || h.from;
  if (to < start || h.from > end) return 0;
  var all = _weekdaysBetween(h.from, to) || 1;
  var s = h.from < start ? start : h.from, e = to > end ? end : to;
  var part = _weekdaysBetween(s, e);
  return (+h.days || all) * (all ? part / all : 1);
}
function _holAllowance(staff) { var r = staff && staff.holiday_days; return r ? +r : EV_HOL_DEFAULT; }
function _holDayPay(p, avgHoursPerDay) {
  if (p.pay_by === 'day' || p.payBy === 'day') return parseFloat(p.day_rate || p.dayRate) || 0;
  return (parseFloat(p.hourly_rate || p.rate) || 0) * (avgHoursPerDay || 8);
}
// Average hours a person works per day they come in (last 12 weeks); 8 if unknown
var _avgHoursCache = {at:0, map:{}};
async function evAvgHours() {
  if (Date.now() - _avgHoursCache.at < 10*60*1000) return _avgHoursCache.map;
  var y = new Date(), s = new Date(); s.setDate(s.getDate() - 84);
  var shifts = await fetchShiftsBetween(_ymdL(s), _ymdL(y));
  var by = {};
  shifts.forEach(function(sh){
    if (!sh.clock_out) return;
    var b = by[sh.staff_id] = by[sh.staff_id] || {mins:0, days:{}};
    b.mins += Math.max(0, (new Date(sh.clock_out) - new Date(sh.clock_in)) / 60000);
    b.days[_ymdL(new Date(sh.clock_in))] = 1;
  });
  var map = {};
  Object.keys(by).forEach(function(k){ var n = Object.keys(by[k].days).length; map[k] = n ? by[k].mins / 60 / n : 8; });
  _avgHoursCache = {at:Date.now(), map:map};
  return map;
}

async function openHolidays() {
  _checkModal('<div style="padding:30px;text-align:center;color:#888">Loading holidays…</div>');
  await evLoadExtra(true);
  var staff = (await fetchStaff()).filter(function(s){ return s.active !== false; });
  var avg = await evAvgHours();
  var yr = String(new Date().getFullYear()), ys = yr + '-01-01', ye = yr + '-12-31', today = _bkToday();
  var rows = staff.map(function(s){
    var mine = evHolidays.filter(function(h){ return String(h.staffId) === String(s.id) && h.type !== 'sick'; });
    var paidH = mine.filter(function(h){ return h.type !== 'unpaid'; });
    var taken = paidH.reduce(function(t,h){ return t + _holDaysIn(h, ys, today < ye ? today : ye); }, 0);
    var booked = paidH.reduce(function(t,h){ return t + _holDaysIn(h, today > ys ? shiftDate(today,1) : ys, ye); }, 0);
    var sick = evHolidays.filter(function(h){ return String(h.staffId) === String(s.id) && h.type === 'sick'; }).reduce(function(t,h){ return t + _holDaysIn(h, ys, ye); }, 0);
    var unpaid = mine.filter(function(h){ return h.type === 'unpaid'; }).reduce(function(t,h){ return t + _holDaysIn(h, ys, ye); }, 0);
    var allow = _holAllowance(s), left = allow - taken - booked;
    var dayPay = _holDayPay(s, avg[s.id]);
    return '<tr>'+td('<strong>'+escapeHtml(s.name)+'</strong><div style="font-size:11px;color:#888">'+escapeHtml(s.role||'')+'</div>')+
      td('<span onclick="editHolAllowance(\''+escapeHtml(String(s.id))+'\')" style="cursor:pointer;color:#1565c0;text-decoration:underline">'+allow+'</span>')+
      td('<strong>'+_fmtDays(taken)+'</strong>')+td(_fmtDays(booked))+
      td('<strong style="color:'+(left<0?'#c62828':'#2e7d32')+'">'+_fmtDays(left)+'</strong>')+
      td(sick ? _fmtDays(sick) : '<span style="color:#ccc">—</span>')+td(unpaid ? _fmtDays(unpaid) : '<span style="color:#ccc">—</span>')+
      td(dayPay ? _gbp(dayPay)+'<div style="font-size:10px;color:#888">a day</div>' : '<span style="color:#c62828;font-size:11px">set pay rate</span>')+
      td(dayPay ? '<strong>'+_gbp(taken*dayPay)+'</strong>' : '—')+'</tr>';
  }).join('');
  var list = evHolidays.slice().sort(function(a,b){ return String(b.from).localeCompare(String(a.from)); }).slice(0, 60).map(function(h){
    var who = staff.filter(function(s){ return String(s.id) === String(h.staffId); })[0];
    return '<tr>'+td(escapeHtml(who ? who.name : (h.staffName||'?')))+td(escapeHtml(prettyYmd(h.from))+(h.to && h.to !== h.from ? ' – '+escapeHtml(prettyYmd(h.to)) : ''))+
      td(_fmtDays(+h.days||0))+td({paid:'Holiday (paid)', unpaid:'Unpaid leave', sick:'Sick'}[h.type||'paid'] || h.type)+td(escapeHtml(h.note||''))+
      td('<a onclick="deleteHoliday(\''+escapeHtml(h.id)+'\')" style="color:#bbb;cursor:pointer;font-size:12px">✕</a>')+'</tr>';
  }).join('');
  _checkModal('<div style="display:flex;justify-content:space-between;align-items:center"><h3 style="font-size:17px;font-weight:800">🏖 Holidays '+yr+'</h3>'+
    '<button onclick="closeBillCheck()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#888">✕</button></div>'+
    '<div style="font-size:12px;color:#888;margin:4px 0 10px">Holiday year January–December. Allowance is 28 days unless you change it (tap the number) — that\'s the legal minimum for a full-time week, bank holidays included. '+
      'Holiday pay = days × their day rate, or hourly rate × the hours they usually do in a day. Paid holiday is added to that month\'s payroll.</div>'+
    '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">'+th(['Name','Allowance','Taken','Booked','Left','Sick','Unpaid','Holiday pay','Paid so far'])+'<tbody>'+(rows||'')+'</tbody></table></div>'+
    '<button onclick="openHolidayForm()" style="'+btnStyle('#1a1a2e','#fff')+'margin-top:12px">+ Add holiday / time off</button>'+
    (list ? '<div style="'+stitle()+'margin:18px 0 6px">All time off</div><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">'+th(['Who','Dates','Days','Type','Note',''])+'<tbody>'+list+'</tbody></table></div>' : ''));
}
function _fmtDays(n) { n = Math.round(n*2)/2; return (n % 1 ? n.toFixed(1) : String(n)) + ' day' + (Math.abs(n) === 1 ? '' : 's'); }

async function openHolidayForm() {
  var staff = (await fetchStaff()).filter(function(s){ return s.active !== false; });
  var today = _bkToday();
  closeBillCheck();
  _cashModal('<div style="display:flex;justify-content:space-between;align-items:center"><h3 style="font-size:17px;font-weight:800">🏖 Add time off</h3>'+
    '<button onclick="closeCashForm();openHolidays()" style="background:none;border:none;font-size:20px;cursor:pointer;color:#888">✕</button></div>'+
    _fLabel('Who') + '<select id="hol-who" style="'+_fIn+'">'+staff.map(function(s){ return '<option value="'+escapeHtml(String(s.id))+'">'+escapeHtml(s.name)+'</option>'; }).join('')+'</select>'+
    _fLabel('Type') + '<select id="hol-type" style="'+_fIn+'"><option value="paid">Holiday (paid)</option><option value="unpaid">Unpaid leave</option><option value="sick">Sick</option></select>'+
    _fLabel('From') + '<input id="hol-from" type="date" value="'+today+'" style="'+_fIn+'" onchange="holCalcDays()">'+
    _fLabel('To (same day for one day)') + '<input id="hol-to" type="date" value="'+today+'" style="'+_fIn+'" onchange="holCalcDays()">'+
    _fLabel('Days (weekdays worked out for you — change for half days or Saturdays)') + '<input id="hol-days" inputmode="decimal" value="1" style="'+_fIn+'">'+
    _fLabel('Note') + '<input id="hol-note" placeholder="optional" style="'+_fIn+'">'+
    '<div id="hol-err" style="color:#c62828;font-size:13px;margin-top:10px"></div>'+
    '<button id="hol-save" onclick="saveHoliday()" style="'+btnStyle('#2e7d32','#fff')+'width:100%;margin-top:14px;padding:12px;font-size:15px">Save</button>');
  holCalcDays();
}
function holCalcDays() {
  var a = document.getElementById('hol-from').value, b = document.getElementById('hol-to').value || a;
  if (a && b && b >= a) document.getElementById('hol-days').value = _weekdaysBetween(a, b) || 1;
}
async function saveHoliday() {
  var err = function(m){ document.getElementById('hol-err').textContent = m; };
  var who = document.getElementById('hol-who').value, from = document.getElementById('hol-from').value, to = document.getElementById('hol-to').value || from;
  var days = parseFloat(document.getElementById('hol-days').value);
  if (!from) return err('Pick the first day.');
  if (to < from) return err('The last day is before the first day.');
  if (!(days > 0) || days > 60) return err('Days must be between 0.5 and 60.');
  var btn = document.getElementById('hol-save'); btn.disabled = true; btn.textContent = 'Saving…';
  var id = 'HOL-' + who + '-' + from + '-' + Date.now().toString(36);
  var sel = document.getElementById('hol-who');
  var d = {kind:'holiday', id:id, staffId:who, staffName: sel.options[sel.selectedIndex].text, from:from, to:to, days:days,
           type:document.getElementById('hol-type').value, note:document.getElementById('hol-note').value.trim(), by:user||'', at:ts()};
  try { await sbUp('kith_bank_tx', {id:id, data:d, updated_at:new Date().toISOString()}); }
  catch(e) { btn.disabled = false; btn.textContent = 'Save'; return err('Save failed: ' + e.message); }
  evHolidays.push(d);
  closeCashForm();
  openHolidays();
  if (_curTab() === 'payroll') rPayroll();
}
async function deleteHoliday(id) {
  if (!confirm('Delete this time off?')) return;
  await sbDel('kith_bank_tx', id);
  evHolidays = evHolidays.filter(function(h){ return h.id !== id; });
  openHolidays();
  if (_curTab() === 'payroll') rPayroll();
}
function editHolAllowance(staffId) {
  var cur = prompt('Holiday allowance for the year (days, bank holidays included):', '28');
  if (cur === null) return;
  var n = parseFloat(cur);
  if (!(n >= 0 && n <= 60)) { alert('Enter a number of days, e.g. 28'); return; }
  // stored on the person's pay record next to their rates
  (async function(){
    var rows = await sbAll('kith_bank_tx?select=id,data&id=eq.RATE-' + encodeURIComponent(staffId));
    var d = (rows[0] && rows[0].data) || {kind:'rate', staffId:staffId, payBy:'hour', rate:0, dayRate:0};
    d.holidayDays = n; d.at = ts(); d.by = user || '';
    await sbUp('kith_bank_tx', {id:'RATE-'+staffId, data:d, updated_at:new Date().toISOString()});
    if (typeof _rateCache !== 'undefined') _rateCache = null;
    openHolidays();
  })();
}

// Paid holiday days and pay for one person in one month — used by payroll
function evHolidayFor(staffId, month, dayPay) {
  var s = month + '-01', e = _ymdL(new Date(+month.slice(0,4), +month.slice(5,7), 0));
  var days = evHolidays.filter(function(h){ return String(h.staffId) === String(staffId) && (h.type || 'paid') === 'paid'; })
                       .reduce(function(t,h){ return t + _holDaysIn(h, s, e); }, 0);
  return {days: days, pay: +(days * (dayPay || 0)).toFixed(2)};
}

// ---------- Cars bought & sold ----------
async function rCars() {
  var el = document.getElementById('v-cars'); if (!el) return;
  if (!evExtraLoaded) { el.innerHTML = '<div style="padding:40px;text-align:center;color:#888">Loading cars…</div>'; await evLoadExtra(); }
  var cars = evCars.slice().sort(function(a,b){ return String(b.boughtOn||'').localeCompare(String(a.boughtOn||'')); });
  var sold = cars.filter(function(c){ return c.soldPrice > 0; }), stock = cars.filter(function(c){ return !(c.soldPrice > 0); });
  var cost = function(c){ return (+c.buyPrice||0) + (+c.buyFees||0) + (+c.prepCost||0); };
  var profit = function(c){ return (+c.soldPrice||0) - cost(c); };
  var totProfit = sold.reduce(function(t,c){ return t + profit(c); }, 0);
  var tied = stock.reduce(function(t,c){ return t + cost(c); }, 0);
  var prepHint = function(c){
    var reg = String(c.reg||'').replace(/\s/g,'').toUpperCase(); if (!reg) return 0;
    return sales.filter(function(s){ return String(s.reg||'').replace(/\s/g,'').toUpperCase() === reg && evIsOwnCar(s); })
                .reduce(function(t,s){ return t + (typeof saleNet === 'function' ? saleNet(s) : (+s.amount||0)/1.2); }, 0);
  };
  var rows = cars.map(function(c){
    var hint = prepHint(c), days = c.soldOn && c.boughtOn ? daysBetween(c.boughtOn, c.soldOn) : (c.boughtOn ? daysBetween(c.boughtOn, _bkToday()) : null);
    return '<tr>'+td('<strong style="font-family:monospace">'+escapeHtml(c.reg||'—')+'</strong><div style="font-size:11px;color:#888">'+escapeHtml(c.makeModel||'')+'</div>')+
      td(escapeHtml(c.boughtOn ? prettyYmd(c.boughtOn) : '—')+'<div style="font-size:11px;color:#888">'+escapeHtml(c.boughtFrom||'')+'</div>')+
      td(_gbp(c.buyPrice)+(c.buyFees?'<div style="font-size:10px;color:#888">+ '+_gbp(c.buyFees)+' fees/transport</div>':''))+
      td(_gbp(c.prepCost||0)+(hint && Math.abs(hint-(+c.prepCost||0))>1 ? '<div style="font-size:10px;color:#e65100">pipeline prep jobs: '+_gbp(hint)+'</div>' : ''))+
      td(c.soldPrice ? '<strong>'+_gbp(c.soldPrice)+'</strong><div style="font-size:11px;color:#888">'+escapeHtml(c.soldOn?prettyYmd(c.soldOn):'')+'</div>' : '<span style="color:#1565c0;font-weight:700">In stock</span>')+
      td(c.soldPrice ? '<strong style="color:'+(profit(c)>=0?'#2e7d32':'#c62828')+'">'+_gbp(profit(c))+'</strong>' : '<span style="color:#ccc">—</span>')+
      td(days !== null ? days + ' days' : '—')+
      td('<button onclick="openCarForm(\''+escapeHtml(c.id)+'\')" style="'+btnStyle('#fff','#1a1a2e',true)+'padding:3px 9px;font-size:11px">Edit</button>')+'</tr>';
  }).join('');
  var unlinked = invs.filter(function(i){ return i.cat === 'Vehicle stock purchases' && !cars.some(function(c){ return (c.billIds||[]).indexOf(i.id) > -1; }); });
  el.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px">'+
      '<div><h2 style="font-size:20px;font-weight:800">🚗 Cars bought & sold</h2><div style="font-size:12px;color:#888">Every stock car: what it cost (price, fees, prep), what it sold for, the profit and how long it took.</div></div>'+
      '<button onclick="openCarForm()" style="'+btnStyle('#1a1a2e','#fff')+'">+ Add a car</button></div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:14px">'+
      sc('Cars bought', String(cars.length), '#1a1a2e')+sc('Cars sold', String(sold.length), '#2e7d32')+sc('In stock now', String(stock.length), '#1565c0')+
      sc('Money tied up in stock', _gbp(tied), '#e65100')+sc('Profit on cars sold', _gbp(totProfit), totProfit>=0?'#2e7d32':'#c62828')+
      sc('Average profit a car', sold.length ? _gbp(totProfit/sold.length) : '—', '#555')+
    '</div>'+
    (unlinked.length ? '<div style="background:#fff8e1;border:1px solid #ffe082;border-radius:10px;padding:12px 14px;margin-bottom:14px;font-size:13px">'+
      '<strong>'+unlinked.length+' stock-car bill'+(unlinked.length===1?'':'s')+' not on a car yet</strong> (bills sorted as "Vehicle stock purchases"): '+
      unlinked.slice(0,6).map(function(i){ return '<a onclick="openCarForm(null,\''+i.id+'\')" style="color:#1565c0;cursor:pointer;text-decoration:underline">'+escapeHtml(i.supplier||'?')+' '+_gbp((+i.net||0)+(+i.vat||0))+'</a>'; }).join(' · ')+
      ' — tap one to make it a car.</div>' : '')+
    '<div style="'+cardStyle()+'padding:0;overflow-x:auto">'+
      (rows ? '<table style="width:100%;border-collapse:collapse">'+th(['Car','Bought','Paid','Prep','Sold','Profit','Days',''])+'<tbody>'+rows+'</tbody></table>'
            : '<div style="padding:30px;text-align:center;color:#888">No cars yet. Add the first one with + Add a car.</div>')+
    '</div>';
}
function openCarForm(id, fromBill) {
  var c = id ? evCars.filter(function(x){ return x.id === id; })[0] : null;
  var bill = fromBill ? invs.filter(function(i){ return i.id === fromBill; })[0] : null;
  c = c || {reg:'', makeModel:'', boughtOn: bill ? (bill.date||'') : _bkToday(), boughtFrom: bill ? (bill.supplier||'') : '', buyPrice: bill ? +(((+bill.net||0)+(+bill.vat||0)).toFixed(2)) : '',
            buyFees:'', prepCost:'', soldOn:'', soldTo:'', soldPrice:'', note:'', financeDays:'', financePaidOn:'', billIds: bill ? [bill.id] : []};
  var f = function(k, label, type, ph){ return _fLabel(label) + '<input id="car-'+k+'" '+(type?'type="'+type+'" ':'')+(type==='number'||/Price|Fees|Cost/.test(k)?'inputmode="decimal" ':'')+'value="'+escapeHtml(c[k]==null?'':String(c[k]))+'" placeholder="'+(ph||'')+'" style="'+_fIn+'">'; };
  _cashModal('<div style="display:flex;justify-content:space-between;align-items:center"><h3 style="font-size:17px;font-weight:800">🚗 '+(id?'Edit car':'Add a car')+'</h3>'+
    '<button onclick="closeCashForm()" style="background:none;border:none;font-size:20px;cursor:pointer;color:#888">✕</button></div>'+
    f('reg','Reg','', 'AB12 CDE')+f('makeModel','Make and model','', 'e.g. Audi A3 2016')+
    '<div style="font-weight:800;margin-top:14px">Bought</div>'+
    f('boughtOn','Date bought','date')+f('boughtFrom','Bought from','', 'BCA, Copart, a customer…')+
    f('buyPrice','Price paid £')+f('buyFees','Auction fees + transport £','', '0')+f('prepCost','Prep cost — parts, labour, MOT £','', '0')+
    f('financeDays','On finance? Days to pay it back (e.g. 90 for BCA finance — blank if paid outright)','number','')+f('financePaidOn','Finance paid off on','date')+
    '<div style="font-weight:800;margin-top:14px">Sold <span style="font-weight:400;color:#888;font-size:12px">(leave blank while it\'s in stock)</span></div>'+
    f('soldOn','Date sold','date')+f('soldTo','Sold to','', 'name / trade')+f('soldPrice','Sold for £')+
    f('note','Note')+
    '<div id="car-err" style="color:#c62828;font-size:13px;margin-top:10px"></div>'+
    '<button id="car-save" onclick="saveCar(\''+(id?escapeHtml(id):'')+'\')" style="'+btnStyle('#2e7d32','#fff')+'width:100%;margin-top:14px;padding:12px;font-size:15px">Save</button>'+
    (id ? '<button onclick="deleteCar(\''+escapeHtml(id)+'\')" style="'+btnStyle('#fff','#c62828',true)+'width:100%;margin-top:8px">Delete this car</button>' : ''));
  window._carBillIds = c.billIds || [];
}
async function saveCar(id) {
  var err = function(m){ document.getElementById('car-err').textContent = m; };
  var g = function(k){ return document.getElementById('car-'+k).value.trim(); };
  var money = function(k){ var v = g(k); if (!v) return 0; var n = parseMoney(v); return isNaN(n) ? NaN : n; };
  var d = {kind:'car', id: id || ('CAR-' + Date.now().toString(36)), reg: g('reg').toUpperCase(), makeModel:g('makeModel'),
    boughtOn:g('boughtOn'), boughtFrom:g('boughtFrom'), buyPrice:money('buyPrice'), buyFees:money('buyFees'), prepCost:money('prepCost'),
    soldOn:g('soldOn'), soldTo:g('soldTo'), soldPrice:money('soldPrice'), note:g('note'), financeDays: parseInt(g('financeDays'), 10) || 0, financePaidOn: g('financePaidOn'), billIds: window._carBillIds || [], by:user||'', at:ts()};
  if (!d.reg && !d.makeModel) return err('Enter the reg or the make and model.');
  if ([d.buyPrice, d.buyFees, d.prepCost, d.soldPrice].some(isNaN)) return err('Money boxes must be numbers, e.g. 4500 or 4,500.00');
  if (d.soldPrice && !d.soldOn) d.soldOn = _bkToday();
  var btn = document.getElementById('car-save'); btn.disabled = true; btn.textContent = 'Saving…';
  try { await sbUp('kith_bank_tx', {id:d.id, data:d, updated_at:new Date().toISOString()}); }
  catch(e) { btn.disabled = false; btn.textContent = 'Save'; return err('Save failed: ' + e.message); }
  evCars = evCars.filter(function(x){ return x.id !== d.id; }).concat([d]);
  closeCashForm();
  if (_curTab() === 'cars') rCars(); else if (_curTab() === 'everything') rEverything();
}
async function deleteCar(id) {
  if (!confirm('Delete this car from the register?')) return;
  await sbDel('kith_bank_tx', id);
  evCars = evCars.filter(function(x){ return x.id !== id; });
  closeCashForm(); rCars();
}

function carsSoldP(R) {
  return evCars.filter(function(c){ return c.soldPrice > 0 && c.soldOn && c.soldOn >= R.start && c.soldOn <= R.end; })
               .reduce(function(t,c){ return t + (+c.soldPrice||0) - (+c.buyPrice||0) - (+c.buyFees||0) - (+c.prepCost||0); }, 0);
}

// Savings and cash-flow pointers worked out from the figures — not advice,
// just where to look first. Market research and lender comparisons are done
// separately (ask Claude); these are the facts to take into that.
function evMoneyTips(R, M, D, cats, stTot, co) {
  var tips = [];
  // the same length of time just before this period, to see what's grown
  var len = Math.max(1, daysBetween(R.start, R.end > _bkToday() ? _bkToday() : R.end) + 1);
  var prevEnd = shiftDate(R.start, -1), prevStart = shiftDate(R.start, -len);
  if (R.start !== '0000-01-01') {
    var prev = {};
    invs.forEach(function(b){ var d = _bkDay(b.date || b.createdAt); if (d && d >= prevStart && d <= prevEnd) { var c = b.cat || 'Not categorised'; prev[c] = (prev[c]||0) + (+b.net||0) + (+b.vat||0); } });
    Object.keys(cats).forEach(function(c){
      var now = cats[c].billed, was = prev[c] || 0;
      if (was > 50 && now > was * 1.25 && now - was > 100) tips.push({ic:'📈', t:'<strong>'+escapeHtml(c)+'</strong> is up '+Math.round((now/was-1)*100)+'% on the period before ('+_gbp(was)+' → '+_gbp(now)+'). Worth asking why.'});
    });
  }
  var subs = Object.keys(M.payees).filter(function(k){ return /software|subscription/i.test(M.payees[k].cat||''); });
  if (subs.length) tips.push({ic:'🔁', t:'<strong>'+subs.length+' subscriptions</strong> paid this period ('+_gbp(subs.reduce(function(t,k){ return t + M.payees[k].amt; }, 0))+'): '+subs.slice(0,6).map(escapeHtml).join(', ')+'. Cancel any nobody uses.'});
  var util = cats['Utilities'];
  if (util && util.billed > 0) tips.push({ic:'⚡', t:'Utilities came to <strong>'+_gbp(util.billed)+'</strong>. Business energy and phone contracts can be compared when each one ends — a broker can look at the whole lot at once.'});
  var supTop = Object.keys(D.bySup).sort(function(a,b){ return D.bySup[b].amt - D.bySup[a].amt; }).slice(0,3).map(function(k){ return D.bySup[k]; }).filter(function(x){ return x.amt > 500; });
  if (supTop.length) tips.push({ic:'🤝', t:'Biggest suppliers: '+supTop.map(function(x){ return '<strong>'+escapeHtml(x.name)+'</strong> '+_gbp(x.amt); }).join(', ')+'. At that spend it\'s worth asking each for a better trade discount or longer credit terms.'});
  if (M.uncatOutN) tips.push({ic:'❓', t:'<strong>'+M.uncatOutN+' payments out</strong> ('+_gbp(M.uncatOut)+') aren\'t sorted into a type yet — sort them in the 🏦 Bank tab so you can see what they were.'});
  if (stTot.o > 500) {
    var b2bOwed = Object.keys(co).reduce(function(t,k){ return t + co[k].owed; }, 0);
    tips.push({ic:'💷', t:'Customers owe <strong>'+_gbp(stTot.o)+'</strong> for work done in this period'+(b2bOwed > 0 ? ', '+_gbp(b2bOwed)+' of it from B2B accounts' : '')+'. Collecting that is the cheapest cash there is — see 💰 To Collect.'});
    if (b2bOwed > 2000) tips.push({ic:'🏦', t:'With '+_gbp(b2bOwed)+' tied up in B2B invoices, <strong>invoice finance</strong> (a lender pays most of an invoice up front) is one option to look at. Others: a business overdraft, a revolving credit line, or asset finance for equipment. Compare the full cost of each and talk to your accountant first.'});
  }
  return tips;
}

// Quick answers: type a word ("electricity", a reg, a supplier) and see
// every bill, bank payment and job that matches, with its VAT.
function evSearch(q) {
  var box = document.getElementById('ev-search-out'); if (!box) return;
  q = String(q || '').trim().toLowerCase();
  if (q.length < 2) { box.innerHTML = ''; return; }
  var has = function(){ return [].slice.call(arguments).join(' ').toLowerCase().indexOf(q) > -1; };
  var rows = [];
  invs.forEach(function(b){ if (has(b.supplier, b.num, b.cat, b.div, (b.items||[]).map(function(i){ return i.description; }).join(' '), b.notes))
    rows.push({d:_bkDay(b.date||b.createdAt), what:'🧾 Bill', who:escapeHtml(b.supplier||'')+' '+escapeHtml(b.num||''), cat:b.cat||'', net:+b.net||0, vat:+b.vat||0, tot:(+b.net||0)+(+b.vat||0), note: b.status === 'paid' ? 'paid' : 'unpaid'}); });
  (bankTx||[]).forEach(function(t){ if (has(t.payee, t.desc, t.ref, t.cat))
    rows.push({d:t.date, what:'🏦 '+(t.dir==='in'?'In':'Out')+' · '+escapeHtml(t.acct||t.bank||''), who:escapeHtml(t.payee||t.desc||''), cat:t.cat||'', net:null, vat:null, tot:t.amount*(t.dir==='in'?1:-1), note: t.billId ? 'matched to a bill' : ''}); });
  sales.forEach(function(s){ if (has(s.customer, s.reg, s.desc, s.work, s.ref))
    rows.push({d:_bkDay(s.date||s.createdAt), what:'🔧 Job', who:(s._crm ? jobLink(s.id, (s.reg||'')+' '+(s.customer||'')) : escapeHtml((s.reg||'')+' '+(s.customer||''))), cat:evStream(s), net:typeof saleNet==='function'?saleNet(s):null, vat:typeof saleNet==='function'?(+s.amount||0)-saleNet(s):null, tot:+s.amount||0, note: s.paid ? 'paid' : 'owes '+_gbp(s.balance)}); });
  rows.sort(function(a,b){ return String(b.d).localeCompare(String(a.d)); });
  var tot = rows.reduce(function(a,r){ a.net += r.net||0; a.vat += r.vat||0; return a; }, {net:0, vat:0});
  box.innerHTML = rows.length
    ? '<div style="font-size:12px;color:#555;margin:6px 0">'+rows.length+' found'+(tot.vat ? ' · VAT on these: <strong>'+_gbp(tot.vat)+'</strong>' : '')+'</div>'+
      '<div style="overflow-x:auto;max-height:360px;overflow-y:auto"><table style="width:100%;border-collapse:collapse">'+th(['Date','What','Who','Type','ex VAT','VAT','Total',''])+'<tbody>'+
      rows.slice(0,200).map(function(r){ return '<tr>'+td('<span style="font-size:12px;white-space:nowrap">'+escapeHtml(r.d?prettyYmd(r.d):'—')+'</span>')+td('<span style="font-size:12px">'+r.what+'</span>')+td(r.who)+td('<span style="font-size:11px;color:#888">'+escapeHtml(r.cat)+'</span>')+
        td(r.net!=null?_gbp(r.net):'')+td(r.vat!=null?(r.vat?'<strong>'+_gbp(r.vat)+'</strong>':'<span style="color:#c62828;font-size:11px">no VAT</span>'):'')+td('<strong>'+_gbp(r.tot)+'</strong>')+td('<span style="font-size:11px;color:#888">'+escapeHtml(r.note)+'</span>')+'</tr>'; }).join('')+
      '</tbody></table></div>'
    : '<div style="font-size:13px;color:#888;margin-top:6px">Nothing matches "'+escapeHtml(q)+'".</div>';
}

// ---------- 📒 EVERYTHING ----------
var _evToken = 0;
async function rEverything() {
  var el = document.getElementById('v-everything'); if (!el) return;
  var token = ++_evToken;
  if (!evExtraLoaded || !bankLoaded || !cashLoaded) {
    el.innerHTML = '<div style="padding:40px;text-align:center;color:#888">Pulling everything together…</div>';
    await Promise.all([evLoadExtra(), bankLoaded ? null : loadBank(), loadCash(), (typeof supAcctsLoaded !== 'undefined' && !supAcctsLoaded) ? loadSupAccts() : null]);
  }
  bankTx.forEach(function(t){ if (!t.confirmed && !t.cat) classifyBankTx(t); });
  var R = evRange();
  var inR = function(d){ return d && d >= R.start && d <= R.end; };

  // --- sales in the period (job date), plus cars sold ---
  var S = sales.filter(function(s){ return inR(_bkDay(s.date || s.createdAt)); });
  evCars.forEach(function(c){
    if (c.soldPrice > 0 && inR(c.soldOn)) S.push({_carSale:true, paid:true, customer:c.soldTo||'', reg:c.reg, desc:c.makeModel, amount:+c.soldPrice, received:+c.soldPrice, balance:0, outsideVat:+c.soldPrice});
  });
  var gross = function(s){ return parseFloat(s.amount)||0; };
  var owed = function(s){ return s._crm ? Math.max(0, parseFloat(s.balance)||0) : (s.paid ? 0 : gross(s)); };
  var paid = function(s){ return Math.max(0, gross(s) - owed(s)); };
  var totInv = S.reduce(function(t,s){ return t + gross(s); }, 0);
  var cashJobs = [];

  // streams
  var cashOf = function(s){ return s._carSale ? 0 : Math.max(0, parseFloat(s.cash) || (s.byMethod && s.byMethod.Cash) || 0); };
  var st = {}; EV_STREAMS.forEach(function(k){ st[k] = {jobs:0, inv:0, paid:0, owed:0, cash:0}; });
  S.forEach(function(s){ var k = evStream(s); var x = st[k] = st[k] || {jobs:0, inv:0, paid:0, owed:0, cash:0}; x.jobs++; x.inv += gross(s); x.paid += paid(s); x.owed += owed(s); x.cash += cashOf(s); });
  var stRows = Object.keys(st).filter(function(k){ return st[k].jobs; }).sort(function(a,b){ return st[b].inv - st[a].inv; }).map(function(k){
    var x = st[k]; return ['<strong>'+k+'</strong>', String(x.jobs), _gbp(x.inv), evPct(x.inv, totInv), evMoney(x.paid,'#2e7d32'), evMoney(x.cash,'#f57f17'), evMoney(x.paid - x.cash,'#2e7d32'), evMoney(x.owed,'#c62828'), x.jobs ? _gbp(x.inv/x.jobs) : '—'];
  });
  cashJobs = S.filter(function(s){ return cashOf(s) > 0.005; }).sort(function(a,b){ return cashOf(b) - cashOf(a); });
  var stTot = Object.keys(st).reduce(function(a,k){ a.j += st[k].jobs; a.p += st[k].paid; a.o += st[k].owed; a.c += st[k].cash; return a; }, {j:0,p:0,o:0,c:0});

  // work types, split B2B / retail
  var wt = {};
  S.forEach(function(s){
    if (s._carSale) return;
    var k = evWorkType(s), side = evIsB2B(s) ? 'b2b' : 'retail';
    var x = wt[k] = wt[k] || {jobs:0, inv:0, b2b:0, retail:0};
    x.jobs++; x.inv += gross(s); x[side] += gross(s);
  });
  var wtRows = Object.keys(wt).sort(function(a,b){ return wt[b].inv - wt[a].inv; }).map(function(k){
    var x = wt[k]; return ['<strong>'+k+'</strong>', String(x.jobs), evMoney(x.retail), evMoney(x.b2b), '<strong>'+_gbp(x.inv)+'</strong>', x.jobs ? _gbp(x.inv/x.jobs) : '—'];
  });

  // B2B companies
  var co = {};
  S.forEach(function(s){
    if (s._carSale || !evIsB2B(s)) return;
    var name = String(s.customer || '(no name)').trim(), k = name.toLowerCase();
    var x = co[k] = co[k] || {name:name, jobs:0, inv:0, paid:0, owed:0, body:0, mech:0};
    x.jobs++; x.inv += gross(s); x.paid += paid(s); x.owed += owed(s); x[evIsBodywork(s) ? 'body' : 'mech'] += gross(s);
  });
  var coRows = Object.keys(co).sort(function(a,b){ return co[b].inv - co[a].inv; }).map(function(k){
    var x = co[k]; return ['<strong>'+escapeHtml(x.name)+'</strong>', String(x.jobs), evMoney(x.mech), evMoney(x.body), '<strong>'+_gbp(x.inv)+'</strong>', evMoney(x.paid,'#2e7d32'), evMoney(x.owed,'#c62828')];
  });

  // accident management claims (the claims board)
  var claimsIn = evClaims.filter(function(c){ var d = _bkDay((c.log && c.log[0] && c.log[0].t) || c.created || c.at); return evPeriod === 'all' || inR(d); });
  var byStage = {}; claimsIn.forEach(function(c){ var k = c.stage || c.status || 'Open'; byStage[k] = (byStage[k]||0) + 1; });

  // --- money in and out (bank statements + cash tin + job payments) ---
  var M = _moneyFor(R, cashLedger());
  var D = _bkData({start:R.start, end:R.end, label:R.label, ym:R.start.slice(0,7)});

  // costs: what you were billed (bills) next to what actually left (bank + cash)
  var cats = {};
  D.mBills.forEach(function(b){ var c = b.cat || 'Not categorised'; var x = cats[c] = cats[c] || {billed:0, vat:0, n:0, out:0}; x.billed += (+b.net||0)+(+b.vat||0); x.vat += +b.vat||0; x.n++; });
  Object.keys(M.out).forEach(function(c){ if (/transfer|sent to revolut|cash withdrawn/i.test(c)) return; var x = cats[c] = cats[c] || {billed:0, vat:0, n:0, out:0}; x.out += M.out[c].bank + M.out[c].cash; x.bank = (x.bank||0) + M.out[c].bank; x.cash = (x.cash||0) + M.out[c].cash; });
  var catRows = Object.keys(cats).sort(function(a,b){ return Math.max(cats[b].billed, cats[b].out) - Math.max(cats[a].billed, cats[a].out); }).map(function(c){
    var x = cats[c]; return ['<strong>'+escapeHtml(c)+'</strong>', evMoney(x.billed), evMoney(x.vat,'#888'), evMoney(x.bank,'#c62828'), evMoney(x.cash,'#f57f17'), '<strong>'+evMoney(x.out,'#c62828')+'</strong>'];
  });
  var catTot = Object.keys(cats).reduce(function(a,c){ a.b += cats[c].billed; a.v += cats[c].vat; a.o += cats[c].out; a.bk += cats[c].bank||0; a.c += cats[c].cash||0; return a; }, {b:0,v:0,o:0,bk:0,c:0});

  // suppliers
  var supRows = Object.keys(D.bySup).sort(function(a,b){ return (D.bySup[b].amt + D.bySup[b].poAmt) - (D.bySup[a].amt + D.bySup[a].poAmt); }).map(function(k){
    var x = D.bySup[k]; return ['<strong>'+escapeHtml(x.name)+'</strong>', String(x.bills), _gbp(x.amt), evMoney(x.unpaid,'#c62828'), String(x.poN), evMoney(x.poAmt)];
  });
  // biggest payees on the bank statements (anyone, not just suppliers)
  var payRows = Object.keys(M.payees).sort(function(a,b){ return M.payees[b].amt - M.payees[a].amt; }).slice(0, 25).map(function(k){
    var x = M.payees[k]; return [escapeHtml(k), escapeHtml(x.cat||''), String(x.n), '<strong>'+_gbp(x.amt)+'</strong>'];
  });

  // VAT
  var outVat = D.invoiced - D.invoicedNet;
  var inVat = D.mBills.reduce(function(t,b){ return t + (+b.vat||0); }, 0);
  var vatPaid = M.out['VAT paid to HMRC'] ? M.out['VAT paid to HMRC'].bank + M.out['VAT paid to HMRC'].cash : 0;

  // refunds
  var refGiven = 0, refGivenN = 0;
  sales.forEach(function(s){ (s.payments||[]).forEach(function(p){ var a = parseFloat(p.amount != null ? p.amount : p.amt)||0; if ((a < 0 || /refund/i.test(p.method||'')) && inR(_bkDay(p.ts||p.at))) { refGiven += Math.abs(a); refGivenN++; } }); });
  var refOut = M.out['Customer refunds'] ? M.out['Customer refunds'].bank + M.out['Customer refunds'].cash : 0;
  var refIn = M.otherIn['Refund received'] || 0;
  var returns = POs.filter(function(p){ return /return/i.test(p.status||'') && inR(_bkDay(p.returnedAt || p.updatedAt || p.createdAt)); });
  var returnsVal = returns.reduce(function(t,p){ return t + (parseFloat(p.gross)||parseFloat(p.price)||0); }, 0);

  // payroll — earned from the sign-in sheets, paid from bank + cash, HMRC
  var W = null;
  try { var staff = await fetchStaff(); W = _wageSummary(staff, await fetchShiftsBetween(R.start, R.end > _bkToday() ? _bkToday() : R.end)); W.staff = staff; } catch(e) {}
  if (token !== _evToken) return;
  var avg = await evAvgHours();
  var holRows = [], holDaysTot = 0, holPayTot = 0;
  if (W) W.staff.forEach(function(s){
    var days = evHolidays.filter(function(h){ return String(h.staffId) === String(s.id) && (h.type||'paid') === 'paid'; }).reduce(function(t,h){ return t + _holDaysIn(h, R.start, R.end); }, 0);
    var sick = evHolidays.filter(function(h){ return String(h.staffId) === String(s.id) && h.type === 'sick'; }).reduce(function(t,h){ return t + _holDaysIn(h, R.start, R.end); }, 0);
    var pay = days * _holDayPay(s, avg[s.id]);
    var w = W.list.filter(function(x){ return String(x.id) === String(s.id); })[0] || {hours:0, cost:0, days:0};
    if (!w.hours && !days && !sick) return;
    holDaysTot += days; holPayTot += pay;
    holRows.push(['<strong>'+escapeHtml(s.name)+'</strong>', w.hours ? w.hours.toFixed(1)+'h' : '—', String(w.days||0), evMoney(w.cost), days ? _fmtDays(days) : '—', evMoney(pay), sick ? _fmtDays(sick) : '—', '<strong>'+_gbp(w.cost + pay)+'</strong>']);
  });
  var wagesPaid = M.out['Wages'] ? M.out['Wages'].bank + M.out['Wages'].cash : 0;
  var paye = M.out['PAYE / NI (HMRC)'] ? M.out['PAYE / NI (HMRC)'].bank + M.out['PAYE / NI (HMRC)'].cash : 0;
  var pension = M.out['Pension'] ? M.out['Pension'].bank + M.out['Pension'].cash : 0;

  // cars
  var carsBought = evCars.filter(function(c){ return inR(c.boughtOn); }), carsSold = evCars.filter(function(c){ return c.soldPrice > 0 && inR(c.soldOn); });
  var carCost = function(c){ return (+c.buyPrice||0)+(+c.buyFees||0)+(+c.prepCost||0); };

  // --- profit for the period (all ex VAT) ---
  var NOT_COST = ['Vehicle stock purchases','Customer refunds','VAT paid to HMRC','Corporation tax','Loan / finance repayment','Transfer (own account)'];
  var salesNet = S.filter(function(s){ return !s._carSale; }).reduce(function(t,s){ return t + (typeof saleNet === 'function' ? saleNet(s) : gross(s)/1.2); }, 0);
  var carProfit = carsSoldP(R);
  var costsNet = D.mBills.filter(function(b){ return NOT_COST.indexOf(b.cat) < 0; }).reduce(function(t,b){ return t + (+b.net||0); }, 0);
  var cashCosts = Object.keys(M.out).filter(function(c){ return NOT_COST.indexOf(c) < 0 && c !== 'Wages' && !/transfer|revolut|withdrawn|director/i.test(c); })
                       .reduce(function(t,c){ return t + M.out[c].cash; }, 0);   // receipts paid from the tin that never became a bill
  var wagesCost = (W ? W.cost : 0) + holPayTot;
  var profit = salesNet + carProfit - costsNet - cashCosts - wagesCost;

  // --- bodywork: how many days each job took and what it made a day ---
  var bw = S.filter(function(s){ return !s._carSale && evIsBodywork(s) && s.inDay && s.doneDay; }).map(function(s){
    var d = Math.max(1, daysBetween(s.inDay, s.doneDay) + 1);
    return {s:s, days:d, net:(typeof saleNet === 'function' ? saleNet(s) : gross(s)/1.2)};
  }).sort(function(a,b){ return b.days - a.days; });
  var bwDays = bw.reduce(function(t,x){ return t + x.days; }, 0), bwNet = bw.reduce(function(t,x){ return t + x.net; }, 0);

  // --- next 30 days: what should come in and go out ---
  var t0 = _bkToday(), t30 = shiftDate(t0, 30);
  var dueIn = sales.filter(function(s){ return !s._carSale && (s._crm ? s.workDone : true) && owed(s) > 0.005; }).reduce(function(t,s){ return t + owed(s); }, 0);
  var billsDue = invs.filter(function(i){ return i.status !== 'paid' && (typeof billDue === 'function' ? (billDue(i) || t0) : t0) <= t30; })
                     .reduce(function(t,i){ return t + (typeof _billLeft === 'function' ? _billLeft(i) : (+i.net||0)+(+i.vat||0)); }, 0);
  var recurDue = (typeof _recurringDue === 'function' ? _recurringDue(t0, t30) : []).reduce(function(t,r){ return t + (r.amt||0); }, 0);
  var wagesNext = 0; try { var rr = await wageRunRate(); wagesNext = (rr.weekly || 0) * 30/7; } catch(e) {}
  if (token !== _evToken) return;

  // --- ways to save money and free up cash, from your own figures ---
  var tips = evMoneyTips(R, M, D, cats, stTot, co);

  var cov = _stmtCoverage(), covTxt = Object.keys(cov).sort().map(function(a){ var to = typeof cov[a] === 'string' ? cov[a] : (cov[a] && (cov[a].to || cov[a].last)) || ''; return escapeHtml(a)+(to ? ' to '+escapeHtml(prettyYmd(to)) : ''); }).join(' · ');
  var chip = function(p, l){ return _periodChip(evPeriod === p, l, 'evSet(\''+p+'\')'); };
  var sec = function(t){ return '<div style="font-size:15px;font-weight:800;margin:22px 0 10px;color:#1a1a2e">'+t+'</div>'; };

  el.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px;margin-bottom:12px">'+
      '<div><h2 style="font-size:20px;font-weight:800">📒 Everything</h2>'+
      '<div style="font-size:12px;color:#888">The whole business for the period you pick — what came in and from where, what went out and to whom, VAT, wages, holidays, refunds and cars.</div></div>'+
      '<button onclick="window.print()" style="'+btnStyle('#fff','#1a1a2e',true)+'">🖨 Print</button></div>'+
    '<div style="display:flex;justify-content:center;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">'+
      chip('day','Today')+chip('week','Week')+chip('month','Month')+chip('quarter','Quarter')+chip('year','Year')+chip('all','All time')+'</div>'+
    (evPeriod !== 'all' ? '<div style="display:flex;justify-content:center;align-items:center;gap:8px;margin-bottom:16px">'+
      '<button onclick="evShift(-1)" style="'+btnStyle('#fff','#1a1a2e',true)+'padding:7px 13px">←</button>'+
      '<div style="font-size:17px;font-weight:800;min-width:200px;text-align:center">'+escapeHtml(R.label)+'</div>'+
      '<button onclick="evShift(1)" style="'+btnStyle('#fff','#1a1a2e',true)+'padding:7px 13px">→</button>'+
      (evAnchor ? '<button onclick="evNow()" style="'+btnStyle('#fff','#888',true)+'padding:7px 12px;font-size:12px">Now</button>' : '')+'</div>'
      : '<div style="text-align:center;font-size:17px;font-weight:800;margin-bottom:16px">Since the beginning</div>')+

    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:8px">'+
      sc('Work invoiced ('+S.length+' jobs)', _gbp(totInv), '#1a1a2e')+
      sc('Money in', _gbp(M.totIn), '#2e7d32')+
      sc('Money out', _gbp(M.totOut), '#c62828')+
      sc('Customers still owe', _gbp(stTot.o), '#e65100')+
      sc('VAT on sales − VAT on bills', _gbp(outVat - inVat), '#555')+
      sc('Wages earned', W ? _gbp(W.cost + holPayTot) : '—', '#1565c0')+
    '</div>'+
    '<div style="font-size:11px;color:#999;text-align:center;margin-bottom:6px">Money in/out come from the bank statements uploaded'+(covTxt ? ' ('+covTxt+')' : ' (none yet — 🏦 Bank tab)')+', the cash tin and payments taken on jobs.</div>'+

    '<div style="'+cardStyle()+'margin:10px 0 4px">'+
      '<input id="ev-q" oninput="evSearch(this.value)" placeholder="🔍 Look anything up — electricity, a supplier, a reg, a customer…" style="width:100%;padding:11px 14px;border:1.5px solid #ddd;border-radius:10px;font-size:15px">'+
      '<div id="ev-search-out"></div></div>'+

    sec('📈 Turnover and profit — '+escapeHtml(R.label))+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:6px">'+
      sc('Turnover (inc VAT)', _gbp(totInv), '#1a1a2e')+
      sc('Turnover (ex VAT)', _gbp(salesNet + S.filter(function(x){ return x._carSale; }).reduce(function(t,x){ return t + gross(x); }, 0)), '#1a1a2e')+
      sc('Costs (ex VAT)', _gbp(costsNet + cashCosts), '#c62828')+
      sc('Wages + holiday pay', _gbp(wagesCost), '#c62828')+
      (carProfit ? sc('Profit on cars sold', _gbp(carProfit), '#1565c0') : '')+
      sc('Profit', _gbp(profit), profit >= 0 ? '#2e7d32' : '#c62828')+
      sc('Margin', salesNet ? Math.round(profit/salesNet*100)+'%' : '—', '#555')+
    '</div>'+
    '<div style="font-size:11px;color:#999;margin-bottom:6px">Profit = work done (ex VAT) + car profit − bills dated in the period (ex VAT, not counting car purchases, refunds or tax) − cash spent from the tin − wages and holiday pay earned. Before corporation tax. A bill for a whole quarter counts in the period it\'s dated, so a single day can look worse or better than it is.</div>'+

    sec('💰 Where the work comes from')+
    evTable('Income streams', 'By the date the job was done. Paid / still owed is as of now.',
      ['Stream','Jobs','Invoiced','Share','Paid','of which cash','by card / bank','Still owed','Average job'], stRows,
      ['Total', String(stTot.j), _gbp(totInv), '100%', _gbp(stTot.p), _gbp(stTot.c), _gbp(stTot.p - stTot.c), _gbp(stTot.o), stTot.j ? _gbp(totInv/stTot.j) : '—'])+
    evTable('What the work was', 'Read from the job description — servicing, MOTs, repairs, cosmetic work like starlights, and so on.',
      ['Work','Jobs','Retail','B2B','Total','Average job'], wtRows)+
    evTable('B2B companies — what each has been charged and paid', 'Paid and still owed is per job, as of now.',
      ['Company','Jobs','Mechanical','Bodywork','Invoiced','Paid','Still owed'], coRows, null, {empty:'No B2B work in this period.'})+
    (claimsIn.length ? evTable('Accident management claims', 'From the claims board.', ['Stage','Claims'], Object.keys(byStage).map(function(k){ return [escapeHtml(k), String(byStage[k])]; }), ['Total', String(claimsIn.length)]) : '')+

    evTable('Bodywork — days each job took', 'From the day the car arrived (or was booked in) to the day the work was done. Bodywork is priced by the day, so this is what each day earned (ex VAT).',
      ['Job','Customer','Days','Earned (ex VAT)','Per day'],
      bw.map(function(x){ var s = x.s; return [(s._crm ? jobLink(s.id, s.reg || 'job') : escapeHtml(s.reg||'—')), escapeHtml(s.customer||''), String(x.days), _gbp(x.net), '<strong>'+_gbp(x.net/x.days)+'</strong>']; }),
      bw.length ? ['Total / average', bw.length+' jobs', String(bwDays)+' (avg '+(bwDays/bw.length).toFixed(1)+')', _gbp(bwNet), _gbp(bwDays ? bwNet/bwDays : 0)] : null,
      {textCols:2, empty:'No finished bodywork jobs with an arrival date in this period.'})+

    sec('💵 Cash — kept separate')+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:8px">'+
      sc('Cash taken on jobs', _gbp(M.inMethods.Cash ? M.inMethods.Cash.amt : 0), '#f57f17')+
      sc('Other cash in', _gbp(Object.keys(M.otherIn).filter(function(k){ return /cash/i.test(k); }).reduce(function(t,k){ return t + M.otherIn[k]; }, 0)), '#f57f17')+
      sc('Cash spent', _gbp(Object.keys(M.out).reduce(function(t,k){ return t + M.out[k].cash; }, 0)), '#c62828')+
      sc('Cash paid into the bank', _gbp(M.cashBanked), '#555')+
      sc('Cash jobs', String(cashJobs.length), '#555')+
    '</div>'+
    evTable('Jobs paid in cash', 'Every job in the period with a cash payment on it.', ['Job','Customer','Stream','Job total','Paid in cash','Paid other ways','Still owed'],
      cashJobs.map(function(s){ var c = cashOf(s); return [(s._crm ? jobLink(s.id, s.reg || s.ref || 'job') : escapeHtml(s.reg || s.ref || '—')), escapeHtml(s.customer||''), escapeHtml(evStream(s)), _gbp(gross(s)), '<strong style="color:#f57f17">'+_gbp(c)+'</strong>', evMoney(paid(s) - c), evMoney(owed(s),'#c62828')]; }),
      cashJobs.length ? ['Total', '', '', _gbp(cashJobs.reduce(function(t,s){ return t + gross(s); }, 0)), _gbp(cashJobs.reduce(function(t,s){ return t + cashOf(s); }, 0)), '', ''] : null,
      {textCols:3, empty:'No cash jobs in this period.'})+
    '<div style="font-size:11px;color:#999;margin:-6px 0 6px">Cash spent and the cash book live in the 💵 Cash Tin tab.</div>'+

    sec('💳 Where the money goes')+
    evTable('Costs by type', 'Billed = bills and receipts dated in the period. Paid out = what left the bank and the cash tin (transfers between your own accounts left out).',
      ['Type','Billed','of which VAT','Paid by bank','Paid in cash','Paid out'], catRows, ['Total', _gbp(catTot.b), _gbp(catTot.v), _gbp(catTot.bk), _gbp(catTot.c), _gbp(catTot.o)])+
    evTable('Spend with each supplier', 'Bills received and parts ordered (POs / subcontract orders) in the period.',
      ['Supplier','Bills','Billed','Unpaid','Orders','Ordered'], supRows, null, {empty:'No supplier bills or orders in this period.'})+
    evTable('Biggest payments out (bank + cash tin)', 'Everyone money went to, largest first.', ['Paid to','Type','Payments','Total'], payRows, null, {textCols:2, empty:'No payments out found — upload bank statements in the 🏦 Bank tab.'})+

    sec('🧾 VAT')+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:14px">'+
      sc('VAT charged on sales', _gbp(outVat), '#1a1a2e')+sc('VAT paid on bills', _gbp(inVat), '#888')+
      sc(outVat - inVat >= 0 ? 'VAT to pay for this period' : 'VAT to reclaim', _gbp(Math.abs(outVat - inVat)), outVat - inVat >= 0 ? '#c62828' : '#2e7d32')+
      sc('VAT paid to HMRC (bank)', _gbp(vatPaid), '#555')+
    '</div>'+
    '<div style="font-size:11px;color:#999;margin:-6px 0 6px">For your accountant — VAT on sales assumes 20% inside every job total except MOT fees and car sales. The 📊 Reports → VAT Return has the box-by-box view.</div>'+

    sec('👷 Wages, tax, NI and holidays')+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:14px">'+
      sc('Wages earned (sheets × rates)', W ? _gbp(W.cost) : '—', '#1565c0')+
      sc('Holiday pay ('+_fmtDays(holDaysTot)+')', _gbp(holPayTot), '#1565c0')+
      sc('Wages paid out (bank + cash)', _gbp(wagesPaid), '#c62828')+
      sc('PAYE / NI paid to HMRC', _gbp(paye), '#c62828')+
      sc('Pension', _gbp(pension), '#c62828')+
    '</div>'+
    evTable('Per person', '<a onclick="openHolidays()" style="color:#1565c0;cursor:pointer;text-decoration:underline">🏖 Holidays — add time off, see days left</a>',
      ['Name','Hours','Days in','Earned','Holiday','Holiday pay','Sick','Total'], holRows, null, {empty:'No hours or holidays in this period.'})+
    '<div style="font-size:11px;color:#999;margin:-6px 0 6px">Employer NI and tax are worked out by your payroll software — here you see what was actually paid to HMRC, read from the bank statements (payments to HMRC are sorted as PAYE / NI automatically).</div>'+

    sec('↩ Refunds')+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:14px">'+
      sc('Refunds given on jobs ('+refGivenN+')', _gbp(refGiven), '#c62828')+
      sc('Customer refunds paid (bank / cash)', _gbp(refOut), '#c62828')+
      sc('Refunds received', _gbp(refIn), '#2e7d32')+
      sc('Parts returned to suppliers ('+returns.length+')', _gbp(returnsVal), '#555')+
    '</div>'+

    sec('🔮 Next 30 days')+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:6px">'+
      sc('Customers owe us (work done)', _gbp(dueIn), '#2e7d32')+
      sc('Bills due', _gbp(billsDue), '#c62828')+
      sc('Overheads due', _gbp(recurDue), '#c62828')+
      sc('Wages (at the recent rate)', _gbp(wagesNext), '#c62828')+
      sc('If all of it happens', _gbp(dueIn - billsDue - recurDue - wagesNext), dueIn - billsDue - recurDue - wagesNext >= 0 ? '#2e7d32' : '#c62828')+
    '</div>'+
    '<div style="font-size:12px;margin-bottom:6px"><a onclick="showTab(\'reports\');setReport(\'forecast\')" style="color:#1565c0;cursor:pointer;text-decoration:underline">Week-by-week cash flow forecast →</a> · '+
      '<a onclick="showTab(\'reports\');setReport(\'plforecast\')" style="color:#1565c0;cursor:pointer;text-decoration:underline">12-month profit forecast →</a></div>'+

    sec('💡 Saving money and freeing up cash')+
    '<div style="'+cardStyle()+'margin-bottom:6px">'+
      (tips.length ? tips.map(function(x){ return '<div style="font-size:13px;padding:7px 0;border-bottom:1px solid #f5f5f5">'+x.ic+' '+x.t+'</div>'; }).join('')
                   : '<div style="font-size:13px;color:#888">Nothing stands out in this period.</div>')+
      '<div style="font-size:11px;color:#999;margin-top:8px">Worked out from your own figures. These are pointers, not financial advice — check costs and terms with your accountant before taking on credit.</div>'+
    '</div>'+

    sec('🚗 Cars bought & sold')+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:6px">'+
      sc('Cars bought', String(carsBought.length), '#1a1a2e')+
      sc('Spent buying + prepping', _gbp(carsBought.reduce(function(t,c){ return t + carCost(c); }, 0)), '#c62828')+
      sc('Cars sold', String(carsSold.length), '#2e7d32')+
      sc('Sold for', _gbp(carsSold.reduce(function(t,c){ return t + (+c.soldPrice||0); }, 0)), '#2e7d32')+
      sc('Profit on cars sold', _gbp(carsSold.reduce(function(t,c){ return t + (+c.soldPrice||0) - carCost(c); }, 0)), '#1565c0')+
    '</div>'+
    '<div style="font-size:12px;margin-bottom:20px"><a onclick="showTab(\'cars\')" style="color:#1565c0;cursor:pointer;text-decoration:underline">Open the cars register →</a></div>';
}
