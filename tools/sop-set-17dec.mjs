// One-off (17 Dec 2026, Logan by voice: "Yes" to: servicing and brakes labour £60 + VAT/hr,
// collection & delivery £100 / £150 / £200 + VAT (up to 3 / 5 / 10 miles), tyre fitting £20 + VAT).
// Reads the live SOP, changes only those, saves version+1 only if nobody saved in between, writes history.
const URL = 'https://mxyrxyhvjndgjqupgstu.supabase.co', KEY = process.env.SB_KEY;
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', Prefer: 'return=representation' };
const r = await fetch(URL + '/rest/v1/kith_sop_config?id=eq.current&select=data,version', { headers: H });
const row = (await r.json())[0]; if (!row) throw new Error('no SOP row ' + r.status);
const sop = row.data, before = JSON.stringify({ rates: sop.rates, collection: sop.collection, tyreFitEach: sop.tyreFitEach });
sop.rates = sop.rates || {}; sop.rates.LOW = 60;
sop.collection = [{ toMiles: 3, price: 100 }, { toMiles: 5, price: 150 }, { toMiles: 10, price: 200 }];
sop.tyreFitEach = 20;
console.log('BEFORE v' + row.version, before);
console.log('AFTER ', JSON.stringify({ rates: sop.rates, collection: sop.collection, tyreFitEach: sop.tyreFitEach }));
const next = row.version + 1, note = 'Logan 17 Dec: servicing + brakes £60/hr, collection & delivery £100/£150/£200, tyre fit £20 (all + VAT)';
const w = await fetch(URL + '/rest/v1/kith_sop_config?id=eq.current&version=eq.' + row.version, { method: 'PATCH', headers: H,
  body: JSON.stringify({ data: sop, version: next, updated_at: new Date().toISOString(), updated_by: 'Logan (via Claude)', note }) });
const out = await w.json().catch(() => []);
if (!w.ok || !Array.isArray(out) || !out.length) throw new Error('save failed ' + w.status + ' ' + JSON.stringify(out).slice(0, 300));
await fetch(URL + '/rest/v1/kith_sop_history', { method: 'POST', headers: H, body: JSON.stringify({ version: next, data: sop, changed_by: 'Logan (via Claude)', note }) });
console.log('SAVED v' + next);
