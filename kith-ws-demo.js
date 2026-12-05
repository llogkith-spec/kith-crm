/* KITH Workshop — practice mode (5 Dec 2026, Logan: "put example vehicles on these screens so I can run through VHC
   and job sheets"). Open kith-healthcheck.html?demo=1 — the app shows four made-up cars instead of the real ones.
   Everything works as normal (check-in, photos, the health check, job sheet, extra work, finishing a job), but nothing
   reaches the CRM: reads and writes of jobs go to this in-memory copy, photo uploads and notifications are dropped.
   Sign-in still uses the real staff list, so mechanics practise with their own name and PIN. Reload = start again.
   Loaded BEFORE kith-core.js so every fetch the app makes goes through here. */
(function () {
  if (!/[?&]demo=1\b/.test(location.search)) return;
  window.KITH_DEMO = true;
  var today = new Date(), ymd = function (d) { return d.toISOString().slice(0, 10); };
  var t = ymd(today), now = new Date().toISOString(), at = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  var ROWS = {
    'DEMO-1': { reg: 'KD17 DEM', make: 'Ford', model: 'Focus 1.0 EcoBoost', year: '2017', fuel: 'Petrol', mileage: '', hcLevel: 40, name: 'Demo customer — Sam Taylor', phone: '07700900000',
      stage: 'booked', bookedFor: t, bookedTime: '09:00', work: 'Full service + front brake pads (customer says squeal when braking)',
      srtLines: [{ op: 'Full service', book: 1.5, charged: 1.5 }, { op: 'Front brake pads — replace', book: 0.8, charged: 0.8 }],
      parts: [{ name: 'Oil filter', qty: 1 }, { name: 'Engine oil 5W-20 4.5L', qty: 1 }, { name: 'Air filter', qty: 1 }, { name: 'Front brake pads', qty: 1 }] },
    'DEMO-2': { reg: 'KD15 VHC', make: 'Volkswagen', model: 'Golf 2.0 TDI', year: '2015', fuel: 'Diesel', mileage: 98450, name: 'Demo customer — Priya Shah', phone: '07700900001',
      stage: 'checkin', hcLevel: 40, bookedFor: t, bookedTime: '08:30', work: 'Engine management light on, loss of power. Diagnose and report.',
      srtLines: [{ op: 'Diagnostic — fault codes and live data', book: 1, charged: 1 }], parts: [] },
    'DEMO-3': { reg: 'KD19 JOB', make: 'BMW', model: '320d M Sport', year: '2019', fuel: 'Diesel', mileage: 61200, name: 'Demo customer — Tom Hughes', phone: '07700900002',
      stage: 'inprog', hcLevel: 20, bookedFor: t, bookedTime: '08:00', mechanic: '', workStartedAt: at, work: 'Front discs and pads, rear pads, wiper blades',
      checkIn: { done: true, mileage: 61200, fuel: '1/2', by: 'Demo', at: at, photos: {}, damage: '' },
      srtLines: [{ op: 'Front discs and pads — replace', book: 1.4, charged: 1.4 }, { op: 'Rear brake pads — replace', book: 0.8, charged: 0.8 }, { op: 'Wiper blades — front pair', book: 0.1, charged: 0.1 }],
      parts: [{ name: 'Front brake discs (pair)', qty: 1 }, { name: 'Front brake pads', qty: 1 }, { name: 'Rear brake pads', qty: 1 }, { name: 'Wiper blade set', qty: 1 }] },
    'DEMO-4': { reg: 'KD68 MOT', make: 'Vauxhall', model: 'Corsa 1.4', year: '2018', fuel: 'Petrol', mileage: 44010, name: 'Demo customer — Grace Bello', phone: '07700900003',
      stage: 'authwait', hcLevel: 60, bookedFor: t, bookedTime: '10:00', work: 'MOT prep — check over before MOT',
      checkIn: { done: true, mileage: 44010, fuel: '1/4', by: 'Demo', at: at, photos: {}, damage: '' },
      srtLines: [{ op: 'Pre-MOT check', book: 0.5, charged: 0.5 }], parts: [],
      extraWork: [{ what: 'Nearside rear tyre 1.8 mm — needs replacing before MOT', price: null, by: 'Demo', at: at, status: 'Found by mechanic — office to price and ask the customer' }] }
  };
  try { Object.keys(localStorage).forEach(function (k) { if (/DEMO-/.test(k)) localStorage.removeItem(k); }); } catch (e) {}   // a fresh start each time
  var STAMP = {}; Object.keys(ROWS).forEach(function (k) { ROWS[k].id = k; ROWS[k].demo = true; STAMP[k] = now; });
  var real = window.fetch.bind(window);
  var ok = function (body, status) { return Promise.resolve(new Response(body == null ? '' : JSON.stringify(body), { status: status || 200, headers: { 'Content-Type': 'application/json' } })); };
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '', method = String((init && init.method) || 'GET').toUpperCase();
    if (!/supabase\.co|\/rest\/v1\/|\/storage\/v1\//.test(url)) return real(input, init);
    if (/\/storage\/v1\//.test(url)) return method === 'GET' ? real(input, init) : ok({ Key: 'demo' });          // photos: not uploaded
    var m = url.match(/\/rest\/v1\/([a-z_]+)/), table = m ? m[1] : '';
    if (table !== 'jobs') return method === 'GET' ? real(input, init) : ok([]);                                // staff list etc. read for real; writes dropped
    var idm = url.match(/[?&]id=eq\.([^&]+)/), id = idm ? decodeURIComponent(idm[1]) : '';
    if (id && id.indexOf('__') === 0) return ok(method === 'GET' ? [] : []);                                  // __notifs__ etc.
    if (method === 'GET') {
      if (id) return ok(ROWS[id] ? [{ id: id, data: JSON.parse(JSON.stringify(ROWS[id])), updated_at: STAMP[id] }] : []);
      return ok(Object.keys(ROWS).map(function (k) { return { id: k, data: JSON.parse(JSON.stringify(ROWS[k])), updated_at: STAMP[k] }; }));
    }
    if ((method === 'PATCH') && id && ROWS[id]) {
      var body = {}; try { body = JSON.parse((init && init.body) || '{}'); } catch (e) {}
      if (body.data) ROWS[id] = body.data; STAMP[id] = body.updated_at || new Date().toISOString();
      return ok([{ id: id, data: ROWS[id], updated_at: STAMP[id] }]);
    }
    return ok([]);
  };
  document.addEventListener('DOMContentLoaded', function () {
    var b = document.createElement('div');
    b.style.cssText = 'position:sticky;top:0;z-index:9999;background:#ffd400;color:#111;font:700 13px/1.3 system-ui,sans-serif;padding:8px 12px;text-align:center';
    b.innerHTML = '🧪 PRACTICE MODE — made-up cars, nothing is saved to the CRM. <a href="kith-healthcheck.html" style="color:#111">Leave practice</a> · <a href="#" onclick="location.reload();return false" style="color:#111">Start again</a>';
    document.body.insertBefore(b, document.body.firstChild);
  });
})();
