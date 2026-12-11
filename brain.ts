// =============================================================================
// KITH BRAIN — main endpoint (v5 — photos → panels → SOP bodywork price, internal only;
//   v4 bodywork priced per panel from the SOP; v3 read SOP from kith_sop_config)
// =============================================================================
// Takes: { customer_type, vehicle, complaint, reg? }
// Returns: priced jobs with real SRTs from cache + AI estimates where cache missed
//
// Flow:
//   1. Load the live SOP from kith_sop_config (60s in-memory cache)
//   2. Claude identifies jobs + parts needed from the complaint
//   3. For each job, look up SRT cache + parts cache
//   4. For any cache miss, make ONE Claude fallback call to estimate everything
//      missing (SRT hours + parts net costs) in one batch
//   5. Apply SOP maths via the loaded config; flag is_firm=true only when ALL
//      inputs came from cache
//   6. Log the query
//
// Deploy: supabase functions deploy brain
// =============================================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MODEL = "claude-sonnet-4-6";

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-caller",
};

// ─── SOP LOADER (60s in-memory cache) ─────────────────────────────────────────
// The SOP lives in the kith_sop_config table (one row with id='current').
// We cache it for 60s so a burst of quotes doesn't hammer the DB, but a
// director save propagates within a minute.
let _sopCache: { data: any; version: number; at: number } | null = null;
async function loadSop(fresh = false) {
  if (!fresh && _sopCache && Date.now() - _sopCache.at < 60_000) return _sopCache;
  const { data, error } = await sb
    .from("kith_sop_config")
    .select("data,version")
    .eq("id", "current")
    .single();
  if (error || !data) {
    if (_sopCache) return _sopCache; // stale is better than nothing
    throw new Error("SOP config missing — run sop-schema.sql first");
  }
  _sopCache = { data: data.data, version: data.version, at: Date.now() };
  return _sopCache;
}

// ─── ENGINE (reads from the loaded SOP) ───────────────────────────────────────
// Builds the runtime CUSTOMERS shape from sop.customers + sop.rates, then
// applies labour and parts maths exactly as v8.0 specifies.

function buildCustomers(sop: any): Record<string, any> {
  const out: Record<string, any> = {};
  const baseRates = sop.rates || {};
  for (const [key, cc] of Object.entries(sop.customers || {}) as any) {
    if (cc.kind === "kith") {
      const rates: Record<string, number> = { BODY: baseRates.BODY };
      for (const t of (cc.tiers || [])) rates[t] = baseRates[t];
      out[key] = { rates, hasMed: (cc.tiers || []).includes("MED"), threshold: cc.threshold ?? 2.0, parts: "tiered", collapseMed: !!cc.collapseMed };
    } else {
      // A rate the SOP gives "inc VAT" (warranty) is stored ex VAT here, because
      // VAT is added to every total below.
      const incVat = /inc(l|lusive)?\.?\s*vat/i.test(String(cc.note || ""));
      const rates: Record<string, number> = { ALL: incVat ? cc.labourRate / 1.2 : cc.labourRate };
      if (cc.diagRate != null) rates.DIAG = cc.diagRate;
      if (cc.diagFixed != null) rates.DIAG = cc.diagFixed;
      out[key] = { rates, threshold: null, parts: "flat", flat: 1 + (cc.partsPct || 0), diagAuthMax: cc.diagAuthMax };
    }
  }
  return out;
}


// 10 Dec 2026 (Logan: "the pricing seems way off … much better estimates, especially mechanical").
// Quantity per part (spark plugs x6 were one £211 part); the ladder prices ONE unit, then × qty.
function partQty(p: any): number {
  const q = Number(p?.qty);
  if (Number.isFinite(q) && q > 0 && q <= 20) return Math.round(q * 10) / 10;
  const m = String(p?.part_label || "").match(/\bx\s?(\d{1,2})\b|\b(\d{1,2})\s?x\b/i);
  return m ? Number(m[1] || m[2]) : 1;
}
// LOW (£50 retail) is servicing and brakes only — anything else the AI marked LOW goes to TOP.
const LOW_OK = /oil|filter|service|spark|plug|brake|pad|disc|shoe|caliper|fluid|wiper|bulb/i;
function guardTier(job: any): string {
  const t = String(job?.tier || "").toUpperCase();
  if (t === "LOW" && !LOW_OK.test(`${job?.job_normalised || ""} ${job?.job_label || ""}`)) return "TOP";
  return t || "TOP";
}
// AI book-time guesses above the normal ceiling for common jobs are capped (never cached SRTs).
function srtCap(key: string, label: string): number | null {
  const t = `${key} ${label}`.toLowerCase();
  if (/oil.*filter|oil change|interim service/.test(t) && !/spark|plug|cambelt|timing/.test(t)) return 1.0;
  if (/full service/.test(t)) return 1.5;
  if (/air filter/.test(t) && !/service/.test(t)) return 0.4;
  if (/cabin|pollen/.test(t)) return 0.6;
  return null;
}
// 11 Dec 2026 (Logan: "the range must be very, very small — labour from Autodata / HaynesPro, parts from our suppliers; only
// widen it where it can't get the supplier price"). The range is built line by line: a confirmed Autodata time or a supplier
// price adds NOTHING to the range; a remembered (unconfirmed) figure adds a little; an AI guess adds most. Never wider than
// the SOP's instant range (−10% / +25%), never narrower than ±2%.
const SPREAD: Record<string, [number, number]> = { firm: [0, 0], memo: [-0.05, 0.10], ai: [-0.10, 0.25] };
function basisOfSrt(fromCache: boolean, source: string): string {
  return fromCache ? "firm" : /^same as last time/.test(String(source || "")) ? "memo" : "ai";
}
function basisOfPart(p: any): string { return p.from_cache ? "firm" : p._memo ? "memo" : "ai"; }
// [{amount, basis}] ex VAT → {lo, hi} inc VAT, capped by the SOP's instant range
function lineRange(lines: { amount: number; basis: string }[], capLo = 0.10, capHi = 0.25) {
  let mid = 0, lo = 0, hi = 0;
  for (const l of lines) { const s = SPREAD[l.basis] || SPREAD.ai, a = Math.max(0, Number(l.amount) || 0); mid += a; lo += a * (1 + s[0]); hi += a * (1 + s[1]); }
  if (mid <= 0) return { lo: 0, hi: 0, mid: 0 };
  lo = Math.max(lo, mid * (1 - capLo)); hi = Math.min(hi, mid * (1 + capHi));
  lo = Math.min(lo, mid * 0.98); hi = Math.max(hi, mid * 1.02);
  return { lo: Math.round(lo * 120) / 100, hi: Math.round(hi * 120) / 100, mid: Math.round(mid * 120) / 100 };
}
// a supplier price with several options (e.g. 4 brands listed) → the average of all of them, top to bottom
function supplierAverage(row: any): number | null {
  const opts = Array.isArray(row && row.options) ? row.options.map((o: any) => Number(o && typeof o === "object" ? (o.net ?? o.price) : o)).filter((n: number) => n > 0) : [];
  if (opts.length) return Math.round(opts.reduce((s: number, n: number) => s + n, 0) / opts.length * 100) / 100;
  const n = Number(row && row.net_cost); return n > 0 ? n : null;
}
function tierFor(tier: string, c: string, customers: Record<string, any>) {
  const cfg = customers[c];
  if (cfg && cfg.collapseMed && tier === "MED") return "TOP";
  return tier;
}
function multiplierFor(hours: number, alwaysDouble: boolean, c: string, sop: any, customers: Record<string, any>, ramp = false) {
  // the ramp-exempt set (SOP multiplier.ramp) when the job is ramp-exempt, as engine.js does
  const set = (ramp && sop.multiplier?.ramp) ? sop.multiplier.ramp : (sop.multiplier?.normal || {});
  if (alwaysDouble) { const cfg0 = customers[c]; if (!cfg0 || cfg0.threshold === null) return 1.0; return set.lower ?? 2.0; }
  const cfg = customers[c];
  if (!cfg || cfg.threshold === null) return 1.0;
  const lower = set.lower ?? 2.0;
  const upper = set.upper ?? 1.5;
  return hours < cfg.threshold ? lower : upper;
}
function rateFor(tier: string, c: string, customers: Record<string, any>) {
  const cfg = customers[c];
  if (!cfg) throw new Error(`Unknown customer type: ${c}`);
  if (cfg.rates.ALL != null) return cfg.rates.ALL;
  const t = tierFor(tier, c, customers);
  const rate = cfg.rates[t] ?? cfg.rates.TOP;
  if (rate == null) throw new Error(`No rate for tier ${tier} on customer ${c}`);
  return rate;
}
// Same order as engine.js labourLine(): the minimum applies to the BOOK hours
// (not after the multiplier), bulbs / tyres / wipers have no minimum, and
// the multiplier is chosen on the hours after the minimum. It used to apply
// the minimum after the multiplier, so a 0.3h job came out at £42 instead
// of £70 (and a 0.2h bulb at £35 instead of £28).
function labourFor(hours: number, tier: string, alwaysDouble: boolean, c: string, sop: any, customers: Record<string, any>, jobKey = "", ramp = false) {
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  const minHours = sop.minimums?.labourHours ?? 0.5;
  const exempt: string[] = sop.minimums?.exemptCategories ?? ["bulb", "tyre", "wiper"];
  const isBody = tier === "BODY";
  const noMin = isBody || exempt.some((x) => String(jobKey).toLowerCase().includes(x));
  const h = (!noMin && hours < minHours) ? minHours : hours;
  const mult = isBody ? 1 : multiplierFor(h, alwaysDouble, c, sop, customers, ramp);
  return h * mult * rateFor(tier, c, customers);
}
function partsFor(net: number, c: string, sop: any, customers: Record<string, any>) {
  const cfg = customers[c];
  if (!Number.isFinite(net) || net <= 0) return 0;
  const escalate = sop.partsEscalateAbove ?? 2000;
  const topMult = sop.partsLadder?.[sop.partsLadder.length - 1]?.mult ?? 1.3;
  if (net > escalate) return net * topMult;
  if (cfg && cfg.parts === "flat") return net * (cfg.flat || 1.2);
  // Walk the ladder — find the first band whose `to` is >= net
  const ladder = sop.partsLadder || [];
  for (const b of ladder) {
    if (net <= b.to) return Math.max(net * b.mult, b.minSell || 0);
  }
  return net * topMult;
}

// ─── CLAUDE PROMPTS ───────────────────────────────────────────────────────────

// ─── BODYWORK (per panel, from sop.bodywork) ──────────────────────────────────
// Bodywork is never hours. Each panel is priced off the SOP panel table:
//   paint      = panel base + vehicle-size uplift, 25% off if the car is over 10 years old
//   scratch    = paint x scratchPct (a scratch or scuff is 10% off the full panel price — Logan, 26 Nov 2026)
//   respray    = paint
//   dent       = paint + straightening (shallow £70 to bad £300)
//   blend      = £50 a side, £100 for a door, when the repair runs to the panel edge
//   more than 2 panels painted → multi-panel discount on the painting
// All figures ex VAT; VAT is added on the total like every other job.
const PANEL_NAMES: Record<string, string> = {
  "front-bumper": "Front bumper", "rear-bumper": "Rear bumper", "bonnet": "Bonnet", "roof": "Roof",
  "boot": "Boot / tailgate", "door": "Door (each)", "sliding-door": "Sliding door",
  "front-wing": "Front quarter panel", "rear-quarter": "Rear quarter panel", "trim": "Trim / moulding",
};
const SIZE_UPLIFT: Record<string, string> = {
  small: "5-seater", medium: "5-seater", prestige: "5-seater",
  large: "7-seater / SUV", smallvan: "Small van", "9-seater": "9-seater van", van: "Large van",
};
const SCRATCH_DAMAGE = ["smart", "scuff", "scratch"];
function panelBaseFor(bw: any, panel: string): number | null {
  const name = PANEL_NAMES[panel] || panel;
  const table = bw.panelBase || {};
  if (Number.isFinite(Number(table[name]))) return Number(table[name]);
  // tolerate the AI or an editor writing "Door" for "Door (each)", any case
  const k = Object.keys(table).find((x) => x.toLowerCase().startsWith(String(name).toLowerCase().split(" (")[0]));
  return k ? Number(table[k]) : null;
}
// The AI doesn't always give body_size; vans and SUVs must still get their uplift
const VAN_RE = /\b(van|transit|sprinter|vivaro|trafic|transporter|caddy|berlingo|partner|vito|crafter|ducato|boxer|relay|movano|master|proace|dispatch|doblo|combo|nv200|nv300|primastar|expert|hiace|pickup|pick-up|hilux|ranger|navara|l200|amarok|d-max)\b/i;
const LARGE_RE = /\b(suv|4x4|crossover|7[- ]?seat\w*|mpv|qashqai|sportage|tucson|kuga|tiguan|touareg|x1|x3|x5|x6|x7|q3|q5|q7|q8|xc40|xc60|xc90|rav4|cr-v|crv|santa fe|sorento|kodiaq|karoq|ateca|tarraco|evoque|discovery|range rover|velar|defender|freelander|sharan|alhambra|galaxy|s-max|touran|zafira|grand c4|c4 picasso|5008|3008|2008|juke|x-trail|outlander|cx-5|cx-30|cx-60|glc|gle|gla|glb|ml|gl|macan|cayenne|f-pace|e-pace|model x|model y|kona|niro|ev6|ioniq 5|enyaq|id\.4|id4|mokka|grandland|crossland|duster|captur|kadjar|arkana|puma|ecosport|tiguan|t-roc|t-cross|yeti|c-hr|chr|land cruiser|jeep|wrangler|compass|renegade)\b/i;
// Small vans (car-derived): £300 a panel, not the large-van £350 (Logan, 1 Dec 2026)
const SMALL_VAN_RE = /\b(caddy|berlingo|partner|combo|kangoo|citan|doblo|transit connect|connect|courier|proace city|townstar|nv200|rifter|tourneo connect|bipper|nemo|fiorino)\b/i;
function bodySize(aiSize: string, vehicle: string): string {
  const v = String(vehicle || "");
  if (SMALL_VAN_RE.test(v)) return "smallvan";
  if (VAN_RE.test(v)) return "van";
  if (LARGE_RE.test(v)) return "large";
  const a = String(aiSize || "").toLowerCase();
  return SIZE_UPLIFT[a] ? a : "medium";
}
function normDamage(d: string): string {
  const x = String(d || "scuff").toLowerCase();
  if (/crack|split|hole|crease|tear|dent|ding|buckle/.test(x)) return "dent";
  if (/scratch|scuff|smart|chip|key/.test(x)) return x.includes("chip") ? "respray" : "scratch";
  return x;
}
// Bodywork rulebook (Logan, 1 Dec 2026) — every figure comes from the SOP; these are only the
// fall-backs for settings an older SOP doesn't have yet:
//   dent on top of the panel: small £50, big (or creased / on an edge) £100 (bodywork.dent.soft / .crease)
//   trade: £50 off every panel (bodywork.trade.panelOff) · small painted parts £100 (bodywork.smallPart)
//   pearl / 3-coat +£50 a panel (bodywork.specialPaint) · paint & materials £30 a job (bodywork.paintPerJob)
//   broken part: £100 fitting each (bodywork.partFitting), part at cost +20% (bodywork.partsMarkup)
const BW_DEFAULTS = { dentSoft: 50, dentCrease: 100, tradeOff: 50, smallPart: 100, specialPaint: 50, paintPerJob: 30, partFitting: 100, partsMarkup: 0.2 };
function bwNum(v: any, d: number) { const n = Number(v); return v !== undefined && v !== null && v !== "" && Number.isFinite(n) ? n : d; }
function bodyworkLines(sop: any, panelsIn: any[], size: string, year: number | null, opts: { trade?: boolean; special?: boolean } = {}) {
  const bw = sop.bodywork || {};
  const alloy = bw.alloy || { min: 80, max: 120 };
  const special: any[] = [];
  // Whole-car respray: the SOP repaint table (Budget to Premium for the car's size), never panel by panel
  const full = panelsIn.find((p) => /^(full|full-car|whole|whole-car|car)$/i.test(String(p.panel)));
  if (full) {
    const key = size === "van" || size === "9-seater" ? "Large (9-seater +)" : size === "large" || size === "smallvan" ? "Medium (7-seater)" : "Small (5-seater)";
    const t = (bw.repaint || {})[key] || {};
    if (t.Budget && t.Premium) special.push({ job_normalised: "body_full_respray", job_label: String(full.label || "Full respray"), tier: "BODY", panel: "full-car", damage: "respray",
      lo_ex_vat: Number(t.Budget), hi_ex_vat: Number(t.Premium), working: `Full repaint ${key}: Budget £${t.Budget} – Standard £${t.Standard} – Premium £${t.Premium}` });
    else special.push({ job_label: String(full.label || "Full respray"), tier: "BODY", unpriced: true, reason: "no full-repaint price on the SOP" });
    return special;
  }
  // Alloy wheels: fixed price per wheel, no panel discounts
  for (const p of panelsIn.filter((x) => /alloy|wheel/i.test(String(x.panel)))) {
    special.push({ job_normalised: "body_alloy_refurb", job_label: String(p.label || "Alloy wheel refurbishment"), tier: "BODY", panel: "alloy", damage: "scratch",
      lo_ex_vat: Number(alloy.min ?? 80), hi_ex_vat: Number(alloy.max ?? 120), working: `Alloy refurb £${alloy.min ?? 80}–£${alloy.max ?? 120} per wheel` });
  }
  const panels = panelsIn.filter((x) => !/alloy|wheel/i.test(String(x.panel))).map((x) => ({ ...x, damage: normDamage(x.damage) }));
  const scratchPct = Number.isFinite(Number(bw.scratchPct)) ? Number(bw.scratchPct) : 1;   // 1 Dec: scratches are full price
  const upliftKey = SIZE_UPLIFT[size] || size || "5-seater";
  const uplift = Number((bw.panelUplift || {})[upliftKey]) || 0;
  const age = bw.vehicleAgeDiscount || { overYears: 10, pct: 0.25 };
  const thisYear = new Date().getFullYear();
  const old = Number.isFinite(Number(year)) && Number(year) > 1950 && (thisYear - Number(year)) > Number(age.overYears ?? 10);
  const dentCfg = bw.dent || {};
  const dentSoft = bwNum(dentCfg.soft, BW_DEFAULTS.dentSoft), dentCrease = bwNum(dentCfg.crease, BW_DEFAULTS.dentCrease);
  const tradeOff = opts.trade ? bwNum(bw.trade?.panelOff, BW_DEFAULTS.tradeOff) : 0;
  const smallPart = bwNum(bw.smallPart, BW_DEFAULTS.smallPart);
  const specialPaint = opts.special ? bwNum(bw.specialPaint, BW_DEFAULTS.specialPaint) : 0;
  const blend = bw.blend || { panel: 50, door: 50 };
  const painted = panels.filter((p) => panelBaseFor(bw, p.panel) != null).length;
  const multi = painted > 2 ? (Number(bw.multiPanelDiscount) || 0) : 0;
  const out: any[] = [];
  for (const p of panels) {
    const base = p.panel === "trim" ? smallPart : panelBaseFor(bw, p.panel);   // mirror covers, spoilers, sills, trims, handles
    const label = String(p.label || PANEL_NAMES[p.panel] || p.panel);
    if (base == null) { out.push({ job_label: label, tier: "BODY", unpriced: true, reason: "panel not on the SOP table" }); continue; }
    const small = p.panel === "trim";
    let paint = small ? base : Math.max(0, base + uplift - tradeOff) + specialPaint;
    paint *= old ? 1 - Number(age.pct ?? 0) : 1;
    paint *= 1 - multi;
    const dmg = String(p.damage || "scuff").toLowerCase();
    let lo: number, hi: number, what: string;
    if (SCRATCH_DAMAGE.includes(dmg)) { lo = hi = paint * scratchPct; what = "scratch / scuff repair"; }
    else if (dmg === "dent") {
      // small dent £50; big / creased / on an edge £100; not known → both ends (Logan, 1 Dec 2026)
      const kind = String(p.dent_kind || "").toLowerCase();
      lo = paint + (kind === "crease" ? dentCrease : dentSoft);
      hi = paint + (kind === "soft" ? dentSoft : dentCrease);
      what = kind === "crease" ? "big dent straightened and painted" : kind === "soft" ? "small dent straightened and painted" : "dent straightened and painted";
    }
    else { lo = hi = paint; what = "respray"; }
    const blendCost = p.panel === "door" || p.panel === "sliding-door" ? Number(blend.door ?? 50) : Number(blend.panel ?? 50);
    const nBlends = p.blend === true ? Math.min(4, Math.max(1, Math.round(Number(p.blends) || 1))) : 1;
    if (p.blend === true) { lo += blendCost * nBlends; hi += blendCost * nBlends; }
    else if (p.blend == null) hi += blendCost;         // not known: allow for it at the top only
    out.push({
      job_normalised: `body_${p.panel}_${dmg}`.replace(/[^a-z0-9_]/gi, "_"),
      job_label: `${label}: ${what}`, tier: "BODY", panel: p.panel, damage: dmg,
      lo_ex_vat: Math.round(lo * 100) / 100, hi_ex_vat: Math.round(hi * 100) / 100,
      working: [small ? `small part £${base}` : `${PANEL_NAMES[p.panel] || p.panel} £${base}`, !small && uplift ? `+£${uplift} ${upliftKey}` : "", !small && tradeOff ? `-£${tradeOff} trade` : "",
                !small && specialPaint ? `+£${specialPaint} pearl / 3-coat` : "", old ? `-${Math.round(Number(age.pct ?? 0) * 100)}% over ${age.overYears ?? 10} years` : "",
                multi ? `-${Math.round(multi * 100)}% multi-panel` : "", SCRATCH_DAMAGE.includes(dmg) ? (scratchPct === 1 ? "scratch = full respray" : `x${scratchPct} scratch`) : "",
                dmg === "dent" ? (String(p.dent_kind) === "crease" ? `+£${dentCrease} big dent` : String(p.dent_kind) === "soft" ? `+£${dentSoft} small dent` : `+£${dentSoft}–£${dentCrease} dent (small to big)`) : "",
                p.blend === true ? `+£${blendCost * nBlends} blend${p._blendNote ? ` into ${p._blendNote}` : nBlends > 1 ? ` (${nBlends} panels)` : ""}` : p.blend == null ? `up to +£${blendCost} blend` : ""].filter(Boolean).join(", "),
    });
  }
  // paint & materials: once per job that has any painting
  const paintPerJob = bwNum(bw.paintPerJob, BW_DEFAULTS.paintPerJob);
  if (paintPerJob > 0 && out.some((l) => !l.unpriced)) out.push({ job_normalised: "body_paint_materials", job_label: "Paint & materials", tier: "BODY", panel: "paint", damage: "",
    lo_ex_vat: paintPerJob, hi_ex_vat: paintPerJob, working: `£${paintPerJob} per job` });
  return special.concat(out);
}
function roundDown5(n: number) { return Math.floor(n / 5) * 5; }
function roundUp5(n: number) { return Math.ceil(n / 5) * 5; }
// Bodywork range: the rate card is the floor (a scratch is already 10% off, so no further
// discount downward); the top allows for prep and blending, +25% or the job's own spread.
function bodyworkRange(lines: any[], sop: any) {
  const up = (sop.instantRange?.upperPct ?? 25) / 100;
  const lo = lines.reduce((s, l) => s + (l.lo_ex_vat || 0), 0) * 1.2;
  const hi = lines.reduce((s, l) => s + (l.hi_ex_vat || 0), 0) * 1.2;
  return { lo: roundDown5(lo), hi: roundUp5(Math.max(hi, lo * (1 + up))) };
}

const IDENTIFY_PROMPT = (vehicle: string, complaint: string, customerType: string) => `You help KITH Cars estimators turn a plain-English complaint into priced-ready job tickets.

CUSTOMER TYPE: ${customerType}
VEHICLE: ${vehicle}
COMPLAINT: ${complaint}

RULES:
- Break the complaint into specific jobs ("service and brakes" = 2 jobs)
- Classify each with normalised job key (snake_case) + tier (LOW/MED/TOP/BODY) + always_double flag
- If complaint is too vague, return jobs:[] and follow_up with 1-2 non-mechanical questions
- Safety signals (warning lights, grinding, smoke) → safety_concern

KITH SERVICE DEFINITIONS (follow exactly — 18 Nov 2026):
- Interim service: engine oil, oil filter, sump plug washer.
- Full service: engine oil, oil filter, sump plug washer, air filter.
- Major service: engine oil, oil filter, sump plug washer, air filter, cabin (pollen) filter.
- Spark plugs, fuel filter and brake fluid are NEVER part of a service. Only list them (as their own job) if the complaint asks for them.
- Never add wiper blades, bulbs, coolant or screenwash unless the complaint asks for them.
- Petrol cars never get a fuel filter. Diesels never get spark plugs. Electric cars have no engine oil, oil/air/fuel filters or spark plugs.
- List each part once (one cabin/pollen filter, never both names).

QUANTITIES (10 Dec 2026, Logan — a V6 quote had "spark plugs x6" as ONE part at £211): every part has "qty" = how many units the job uses, and is priced PER UNIT. Spark plugs: qty = number of cylinders (a V6 = 6, a 4-cyl = 4). Engine oil: qty = litres the engine takes (with filter). Brake pads / discs: qty 1 per axle set. Never write "x6" in a label — use qty.

ENGINE OIL SPEC (10 Dec 2026 — a 2009 Insignia was quoted Stellantis FPW9.55535/03 oil; it needs GM dexos2): name the oil by the MAKER'S spec for that make, engine and year in part_label, e.g. "Engine oil 5W-30 GM dexos2". Vauxhall/Opel built before the PSA era (most pre-2018 models, and any GM engine) use GM dexos specs (dexos2 diesel/petrol, dexos1 Gen2/3 for some petrols); Stellantis/PSA specs (B71 2290, B71 2312, FPW9.55535) are only for PSA-based Vauxhalls (Corsa F, Mokka B, Grandland, Crossland, Astra L, Vivaro from 2019…) and Peugeot / Citroën / DS / Fiat. VW group: VW 504/507 (long-life) or 502/505; BMW LL-01/LL-04; Mercedes 229.5/229.51/229.52; Ford WSS-M2C913-D/948-B; Renault RN0700/0710/17; Toyota/Honda/Mazda 0W-20 or 5W-30 to their spec. If unsure, say "to the maker's spec — check" rather than guessing.

LABOUR TIER: LOW is ONLY for servicing (oil, filters, spark plugs) and brakes. Every other mechanical job is TOP for retail (induction kits, exhaust, suspension, clutch, cooling, electrical, diagnostics…).

TURBO: a turbocharger replacement ALWAYS comes with an oil and filter change — list it as its own job ("Oil and filter change", tier LOW) with engine oil, oil filter and sump plug washer.

BODYWORK: bodywork is NEVER hours. It is priced per panel from the SOP (ex VAT), so for any paint / respray / dent / scratch / scuff / blend job give ONE job per panel, named by the panel ("Rear bumper respray", "Nearside rear door dent and paint", "Rear panel repaint"), tier "BODY", srt_hours 0. Never invent SRT hours for bodywork. For every BODY job also give "panel" (one of: front-bumper, rear-bumper, bonnet, roof, boot, door, sliding-door, front-wing, rear-quarter, trim) and "damage" (scratch for any scratch or scuff, dent for a dent, crack or crease, respray for a full repaint of the panel), and ALWAYS give "body_size" on the vehicle (small, medium, large for any SUV / crossover / 4x4 / 7-seater / MPV, van for any panel van or pickup). Alloy wheel refurbishment is BODY with panel "alloy" (one job per wheel, damage "scratch"). A full respray / colour change of the whole car is ONE BODY job with panel "full-car", damage "respray" — never panel by panel. A crack, split, hole or crease is damage "dent".
BRAKES: never split a brake job into left and right. Pads, discs and shoes are one job per axle ("Rear brake pads replacement"), never "rear left" + "rear right".

For each job, also list the main parts needed with normalised keys (e.g. front_brake_pads, front_brake_discs). The brain will look up prices separately.

Return ONLY JSON, no fences:

{
  "vehicle": { "make":"", "model":"", "engine_variant":"", "year":2015 },
  "jobs": [
    {
      "job_normalised": "rear_brake_pads_discs",
      "job_label": "Rear brake pads and discs replacement",
      "tier": "LOW",
      "is_always_double": false,
      "parts_needed": [
        { "part_normalised": "rear_brake_pads", "part_label": "Rear brake pads set", "qty": 1 },
        { "part_normalised": "rear_brake_discs", "part_label": "Rear brake discs pair", "qty": 1 }
      ]
    }
  ],
  "follow_up": "",
  "safety_concern": "",
  "confidence": "high|medium|low"
}`;

const ESTIMATE_PROMPT = (vehicle: any, srtMisses: any[], partMisses: any[]) => `You are estimating labour hours (SRT = Standard Repair Time from HaynesPro/Autodata) and UK trade-net parts costs for a ${vehicle.make || ''} ${vehicle.model || ''} ${vehicle.engine_variant || ''} ${vehicle.year || ''}.

Give realistic UK garage estimates — the TRUE book time, not padded (the SOP multiplier is added afterwards, so never inflate the hours yourself). Typical book times for a car: oil and filter change 0.4–0.8 h; spark plugs 0.5–1.0 h on a 4-cylinder, 1.2–2.2 h on a V6 where the rear bank needs the plenum off; air filter 0.1–0.3 h; front pads 0.6–0.9 h. Parts net costs are PER UNIT (one plug, one litre of oil, one filter, one axle set of pads).

${srtMisses.length > 0 ? `LABOUR HOURS NEEDED (SRT estimates for this vehicle):
${srtMisses.map(j => `- ${j.job_normalised}: ${j.job_label}`).join('\n')}` : ''}

${partMisses.length > 0 ? `PARTS NET COSTS NEEDED (what a garage pays trade, EXCLUDING VAT, for mid-market OE-equivalent brand — e.g. TRW, Bosch, Delphi — in £):
${partMisses.map(p => `- ${p.part_normalised}: ${p.part_label}`).join('\n')}` : ''}

Return ONLY JSON, no fences:
{
  "srts": [
    { "job_normalised": "rear_brake_pads_discs", "estimated_hours": 1.1, "notes": "typical for this make/model" }
  ],
  "parts": [
    { "part_normalised": "rear_brake_pads", "estimated_net_cost": 28, "brand": "TRW", "notes": "mid-range, per unit" }
  ]
}`;

// ─── SAME JOB, SAME HOURS (10 Dec 2026, Logan: "even if we do 10, 15 jobs the same thing, the AI estimator gives
// the exact same labour hours") ─────────────────────────────────────────────────────────────────────────────
// 1. The car is keyed the same way every time (make upper-case, model = its base name), not however the AI wrote it.
// 2. The AI picks the operation from the list of operations we already know, so the same job gets the same key.
// 3. Hours come from real data first (Autodata times the estimators confirm → kith_srt_cache). If there is none,
//    the AI's first answer for that car + operation is remembered (jobs row __brain_memo__) and reused for ever,
//    until an estimator confirms the Autodata time — which then wins every time. Parts net costs the same way.
const TWO_WORD_MODELS = /^(RANGE ROVER|GRAND C4|GRAND SCENIC|TRANSIT (CUSTOM|CONNECT|COURIER)|C4 (PICASSO|CACTUS)|LAND CRUISER|MODEL [3SXY]|ID\.?\s?\d|ALFA ROMEO|SANTA FE|C-?MAX|S-?MAX|B-?MAX|CX-?\d+|X-?TRAIL|GRAND VITARA)\b/;
function carKey(make: any, model: any) {
  const mk = String(make || "").toUpperCase().replace(/[^A-Z0-9 -]/g, "").replace(/\s+/g, " ").trim()
    .replace(/^MERCEDES(-| )BENZ$/, "MERCEDES").replace(/^VW$/, "VOLKSWAGEN").replace(/^OPEL$/, "VAUXHALL");
  const m = String(model || "").toUpperCase().replace(/[^A-Z0-9 .-]/g, "").replace(/\s+/g, " ").trim();
  const two = m.match(TWO_WORD_MODELS);
  return { make: mk, model: two ? two[0] : (m.split(" ")[0] || "") };
}
const MEMO_ROW = "__brain_memo__";
let _memo: any = null, _memoAt = 0;
async function memoLoad() {
  if (_memo && Date.now() - _memoAt < 60_000) return _memo;
  try { const { data } = await sb.from("jobs").select("data").eq("id", MEMO_ROW).limit(1); _memo = (data && data[0] && data[0].data) || {}; }
  catch { _memo = _memo || {}; }
  _memo.srt = _memo.srt || {}; _memo.parts = _memo.parts || {}; _memo.ops = _memo.ops || {}; _memoAt = Date.now();
  return _memo;
}
async function memoSave(add: { srt?: any; parts?: any; ops?: any }) {
  try {
    const { data } = await sb.from("jobs").select("data").eq("id", MEMO_ROW).limit(1);
    const cur: any = (data && data[0] && data[0].data) || {};
    for (const k of ["srt", "parts", "ops"]) cur[k] = Object.assign({}, cur[k] || {}, (add as any)[k] || {});
    await sb.from("jobs").upsert({ id: MEMO_ROW, data: cur, updated_at: new Date().toISOString() });
    _memo = cur; _memoAt = Date.now();
  } catch (e) { console.error("memo save", (e as Error).message); }
}
// engine keyed by its size only ("2.0 TDI 150 BlueMotion" and "2.0 TDI" are the same engine for book time)
const engKey = (variant: any) => ((String(variant || "").match(/\d\.\d/) || [""])[0]);
const memoKey = (car: any, variant: any, key: string) => [car.make, car.model, engKey(variant), key].join("|");
async function knownOps(): Promise<string> {
  const ops: Record<string, string> = {};
  try { const { data } = await sb.from("kith_srt_cache").select("job_normalised,job_label").limit(2000);
    (data || []).forEach((r: any) => { if (r.job_normalised && !ops[r.job_normalised]) ops[r.job_normalised] = r.job_label || ""; }); } catch { /* none */ }
  const m = await memoLoad(); Object.keys(m.ops || {}).forEach((k) => { if (!ops[k]) ops[k] = m.ops[k]; });
  const keys = Object.keys(ops).sort().slice(0, 400);
  return keys.length ? `\n\nKNOWN OPERATIONS — if the job is one of these, use EXACTLY this job_normalised (same work = same key, every time). Only make a new key if none of these is the same work:\n${keys.map((k) => `- ${k}${ops[k] ? ": " + String(ops[k]).slice(0, 60) : ""}`).join("\n")}` : "";
}

// ─── CACHE LOOKUPS ────────────────────────────────────────────────────────────

async function lookupSrt(make: string, model: string, variant: string | null, jobNormalised: string) {
  let { data } = await sb
    .from("kith_srt_latest")
    .select("*")
    .ilike("make", carKey(make, model).make)
    .ilike("model", carKey(make, model).model + "%")
    .eq("job_normalised", jobNormalised)
    .ilike("engine_variant", String(variant || ""))
    .limit(1);
  if (data && data.length) return { ...data[0], match: "exact" };

  ({ data } = await sb
    .from("kith_srt_latest")
    .select("*")
    .ilike("make", carKey(make, model).make)
    .ilike("model", carKey(make, model).model + "%")
    .eq("job_normalised", jobNormalised)
    .limit(1));
  if (data && data.length) return { ...data[0], match: "model_only" };

  return null;
}

async function lookupPart(make: string, model: string, variant: string | null, partNormalised: string) {
  let { data } = await sb
    .from("kith_parts_latest")
    .select("*")
    .ilike("make", carKey(make, model).make)
    .ilike("model", carKey(make, model).model + "%")
    .eq("part_normalised", partNormalised)
    .ilike("engine_variant", String(variant || ""))
    .limit(1);
  if (data && data.length) return { ...data[0], match: "exact" };

  ({ data } = await sb
    .from("kith_parts_latest")
    .select("*")
    .ilike("make", carKey(make, model).make)
    .ilike("model", carKey(make, model).model + "%")
    .eq("part_normalised", partNormalised)
    .limit(1));
  if (data && data.length) return { ...data[0], match: "model_only" };

  return null;
}

async function callClaude(prompt: string, maxTokens = 1500): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      temperature: 0,   // 10 Dec: same question → same answer
      messages: [{ role: "user", content: prompt }]
    })
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const data = await res.json();
  return data.content.map((i: any) => i.text || "").join("");
}

// ─── PHOTOS → PANELS (v5, 30 Nov 2026) ────────────────────────────────────────
// Staff send photos; Claude reads the damage panel by panel; the SOP prices it with
// bodyworkLines() exactly as the website's car diagram does. The AI never sets a price.
// RULE (Logan, 29 Nov 2026): no price goes to a customer from photos. The customer is
// called in and the car is stripped first. So this answer is INTERNAL and PROVISIONAL.
const PHOTO_MAX = 8;
const PHOTO_MAX_B64 = 2_000_000;            // per photo, after the page has shrunk it
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PANEL_KEYS = Object.keys(PANEL_NAMES);

const PHOTO_PROMPT = (vehicle: string, notes: string) => `You are the bodywork assessor for KITH Cars, a UK body shop. Look at the photos of ONE vehicle and list the visible damage panel by panel. You do NOT price anything — the shop's rate card does that from your list.

VEHICLE (from staff, may be blank): ${vehicle || "not given"}
STAFF NOTES (may be blank): ${notes || "none"}

WORK IN THIS ORDER (Logan's rule):
STEP 1 — BROKEN PARTS AND SHARP EDGES FIRST. Before anything else, go over every photo for anything broken: cracked, split, torn, snapped or missing pieces, hanging or loose parts, broken clips, and any jagged or sharp edge (split plastic, torn metal, broken lamp lenses, snapped trims). Lights, light bars, grilles, badges, mirrors, sensors, cameras, trims and mouldings all count. List each one in broken_parts. "sharp_edge": true if someone could cut themselves on it. "action": "replace" if it is broken, cracked through or has a piece missing; "repair" only if it is intact and just scuffed or bent. A broken part is never just paint.
HOW THE PHOTOS ARE TAKEN: customers send ONE FAR shot, ONE CLOSE-UP and (for dents) ONE AT AN ANGLE of each damaged area. So several photos are usually the SAME panel. Before counting:
- Use the far / wide shot to work out which panels are damaged and where the car is (wheel arches, door shut lines, lights, fuel flap, bumper edges).
- Place every close-up onto that wide shot. A close-up of scratches with no wheel, light, handle or shut line in view is the SAME panel as the nearest damage in the wide shot — never a new panel.
- Only list a panel you can actually identify. If you can't tell which panel a close-up shows, assume it is one already listed, and say so in photo_problems.
- Never list the same panel twice. When in doubt, count FEWER panels and ask for a wider photo in more_photos_needed — the strip-down finds anything extra.

STEP 2 — THEN COUNT THE PANELS. List every painted panel that needs work, one entry per panel. A panel that also has a broken part on it is still listed here for its paint.

RULES:
- One entry per damaged panel. Each door is its own entry. Say which side (nearside = passenger/left, offside = driver/right on a UK car) and front/rear where it matters.
- "panel" must be one of: ${PANEL_KEYS.join(", ")}. A front wing is "front-wing"; a rear wing / quarter is "rear-quarter"; a tailgate is "boot"; mirrors, sills trims and mouldings are "trim". Anything else (glass, lights, wheels, mirror glass, grilles, sensors) is not a panel: if it is broken it goes in broken_parts, otherwise in not_on_rate_card.
- "damage": "scratch" for any scratch, scuff or paint chip that has not deformed the metal/plastic; "dent" for a dent, crease, crack, split or any deformation; "respray" only where the whole panel needs refinishing with no deformation (e.g. peeling lacquer, fade).
- KITH does NOT do paintless dent removal. Never suggest it.
- For a dent, "dent_kind": "soft" for a SMALL dent (about palm-sized or smaller, no sharp crease) or a small repairable crack in a plastic bumper; "crease" for a BIG dent (bigger than a palm), a sharp crease, or a dent on an edge, swage / body line or panel join. Leave it out if you can't tell.
- Rust or holes needing welding: put them in not_on_rate_card ("rust — priced by the hour after a look"), not in panels.
- "replace_likely": true if the panel looks beyond repair (torn, heavily creased, split bumper with missing pieces).
- "blend_likely": true if the damage runs to the panel edge so the next panel will need blending, false if it is clearly central, null if you can't tell. "blend_into": the neighbouring panels that need blending, using the same panel names (e.g. ["front-bumper"], or ["front-wing", "front-wing"] for a bumper damaged at both corners). Never list a neighbour that is itself in your panels list — it is being painted anyway, so it needs no blend.
- Only list what you can actually see. If a photo is too dark, too far, blurred or the panel is out of shot, say so in photo_problems and list the angles you need in more_photos_needed.
- strip_down_checks: hidden damage the workshop must check when the car is stripped, based on where it was hit (e.g. front hit → bumper reinforcement/crash bar, brackets, radiator and condenser, parking sensors, headlamp mounts, chassis legs). Be thorough — this list is what stops us under-quoting.
- If the damage looks structural (pillars, sills, chassis legs, airbags deployed, wheel out of line), set structural_concern with a short reason.

Return ONLY JSON, no fences:
{
  "vehicle": { "make": "", "model": "", "colour": "", "body_size": "small|medium|large|van", "year_guess": null },
  "broken_parts": [
    { "part": "rear light bar", "position": "tailgate centre", "what_you_see": "cracked through, piece missing at the nearside end", "sharp_edge": true, "action": "replace" }
  ],
  "panels": [
    { "panel": "door", "position": "nearside rear", "damage": "dent", "dent_kind": "crease", "severity": "light|moderate|heavy", "replace_likely": false, "blend_likely": true, "what_you_see": "crease along the swage line, paint cracked", "confidence": "high|medium|low" }
  ],
  "not_on_rate_card": [ { "item": "nearside headlamp", "why": "lens cracked" } ],
  "strip_down_checks": [ "" ],
  "structural_concern": "",
  "photo_problems": [ "" ],
  "more_photos_needed": [ "" ],
  "confidence": "high|medium|low"
}`;

async function callClaudeVision(prompt: string, photos: any[], maxTokens = 3000): Promise<string> {
  const content: any[] = photos.map((p) => ({ type: "image", source: { type: "base64", media_type: p.media_type, data: p.data } }));
  content.push({ type: "text", text: prompt });
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages: [{ role: "user", content }] }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const data = await res.json();
  if (data.stop_reason === "max_tokens") throw new Error("the photo read was cut off — try fewer photos");
  return data.content.map((i: any) => i.text || "").join("");
}

function cleanPhotos(raw: any): { photos: any[]; error?: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { photos: [], error: "no photos" };
  if (raw.length > PHOTO_MAX) return { photos: [], error: `send ${PHOTO_MAX} photos or fewer` };
  const photos: any[] = [];
  for (const p of raw) {
    const mt = String(p?.media_type || "");
    const data = String(p?.data || "").replace(/^data:[^,]+,/, "");
    if (!PHOTO_TYPES.includes(mt)) return { photos: [], error: "photos must be JPEG, PNG or WebP" };
    if (!data || data.length > PHOTO_MAX_B64) return { photos: [], error: "a photo is empty or too big — the page shrinks them, so send from the photo page" };
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { photos: [], error: "a photo is not valid image data" };
    photos.push({ media_type: mt, data });
  }
  return { photos };
}

// ── Cleaning what the AI wrote ──
// Its words go on a staff page, so: plain text only, short, no money, no PDR.
// A sentence carrying a price is dropped (the rate card is the only thing that prices);
// a sentence suggesting PDR is dropped (KITH does not do it).
const MONEY_RE = /£\s?\d|\$\s?\d|\b\d[\d,.]*\s?(gbp|pounds?|quid|k)\b|\bcost(s|ing)?\b[^.]*\d/i;
const PDR_RE = /paintless|\bPDR\b|dent remov/i;
function aiText(s: any, max = 300): string {
  if (typeof s !== "string" && typeof s !== "number") return "";
  const kept = String(s).replace(/[\u0000-\u001f]+/g, " ").split(/(?<=[.!?;])\s+|\s+[—–-]\s+/)
    .filter((x) => !MONEY_RE.test(x) && !PDR_RE.test(x)).join(" ").replace(/\s+/g, " ").trim();
  return kept.length > max ? kept.slice(0, max - 1).trimEnd() + "…" : kept;
}
function aiList(a: any, max = 20, len = 200): string[] {
  const arr = Array.isArray(a) ? a : (typeof a === "string" ? [a] : []);
  return [...new Set(arr.map((x) => aiText(x, len)).filter(Boolean))].slice(0, max);
}
function aiItems(a: any, max = 20): { item: string; why: string }[] {
  const arr = Array.isArray(a) ? a : (typeof a === "string" ? [a] : []);
  return arr.map((x) => typeof x === "string" ? { item: aiText(x, 120), why: "" }
      : x && typeof x === "object" ? { item: aiText(x.item, 120), why: aiText(x.why, 200) } : { item: "", why: "" })
    .filter((x) => x.item).slice(0, max);
}
function aiConfidence(c: any): "high" | "medium" | "low" {
  const s = String(typeof c === "string" ? c : "").toLowerCase().trim();
  return s === "high" || s === "low" ? s : "medium";
}
// Takes the JSON out of whatever the AI wrote, even with chat round it.
function parseLooseJson(text: string): any {
  const s = String(text || "").replace(/```json/gi, "").replace(/```/g, "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("the photo read came back without an answer");
  const v = JSON.parse(s.slice(a, b + 1));
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("the photo read came back in the wrong shape");
  return v;
}

// Turns the photo read into the panel list bodyworkLines() takes. Exported shape is
// tested in brain-photos.test.ts. Staff-entered year / size always beat the AI's guess.
// Step 1 of the photo read: broken parts and sharp edges, cleaned for the staff page.
function brokenParts(read: any) {
  const arr = Array.isArray(read?.broken_parts) ? read.broken_parts : [];
  return arr.filter((b: any) => b && typeof b === "object").map((b: any) => ({
    part: aiText(b.part, 80),
    position: aiText(b.position, 60),
    what_you_see: aiText(b.what_you_see, 200),
    sharp_edge: b.sharp_edge === true,
    action: String(b.action).toLowerCase().trim() === "repair" ? "repair" : "replace",   // unsure → replace, the dearer reading
  })).filter((b: any) => b.part).slice(0, 20);
}

function panelsFromRead(read: any, given: { size?: string; year?: number | null; vehicle?: string }) {
  const panels: any[] = [];
  const skipped: any[] = [];
  for (const p of Array.isArray(read?.panels) ? read.panels.slice(0, 20) : []) {
    if (!p || typeof p !== "object") continue;                 // junk entry: nothing to price, nothing to list
    const key = String(typeof p.panel === "string" ? p.panel : "").toLowerCase().trim();
    if (!PANEL_KEYS.includes(key)) {
      const item = aiText([p.position, p.panel].filter((x) => typeof x === "string").join(" "), 120);
      if (item) skipped.push({ item, why: "not a panel on the rate card" });
      continue;
    }
    let dmg = String(p?.damage || "").toLowerCase().trim();
    if (["scuff", "chip", "scratch"].includes(dmg)) dmg = "scratch";
    else if (["crack", "crease", "split", "dent"].includes(dmg)) dmg = "dent";
    else if (dmg !== "respray") dmg = "dent";                 // unknown → the dearer reading, never the cheaper
    const name = (PANEL_NAMES[key]?.replace(" (each)", "") || key).toLowerCase();
    // drop words the panel name already says ("rear" + "rear bumper" → "rear bumper")
    const pos = aiText(p.position, 40).replace(/[^a-z \-]/gi, "").trim().split(/\s+/).filter((w) => w && !name.split(/[\s/]+/).includes(w.toLowerCase())).join(" ");
    const label = [pos, name].filter(Boolean).join(" ");
    panels.push({
      panel: key, damage: dmg, label: label.charAt(0).toUpperCase() + label.slice(1),
      blend: p?.blend_likely === true ? true : p?.blend_likely === false ? false : null,
      blends: Number.isFinite(Number(p.blends)) && Number(p.blends) > 0 ? Math.min(4, Math.round(Number(p.blends))) : undefined,
      _blendInto: Array.isArray(p.blend_into) ? p.blend_into.slice(0, 6).map((x: any) => String(x).toLowerCase().trim()).filter((x: string) => PANEL_KEYS.includes(x)) : undefined,
      dent_kind: ["soft", "crease"].includes(String(p.dent_kind).toLowerCase()) ? String(p.dent_kind).toLowerCase() : undefined,
      _seen: aiText(p.what_you_see, 300),
      _severity: ["light", "moderate", "heavy"].includes(String(p.severity).toLowerCase()) ? String(p.severity).toLowerCase() : "",
      _replace: p.replace_likely === true, _confidence: aiConfidence(p.confidence),
    });
  }
  // A blend into a panel that is being painted anyway is not a blend — never charge it (Logan, 1 Dec 2026)
  const painted = new Set(panels.map((p) => p.panel));
  for (const p of panels) {
    if (!Array.isArray(p._blendInto)) continue;
    const real = p._blendInto.filter((k: string) => !painted.has(k));
    if (real.length) { p.blend = true; p.blends = Math.min(4, real.length); p._blendNote = real.map((k: string) => (PANEL_NAMES[k] || k).replace(" (each)", "").toLowerCase()).join(", "); }
    else if (p._blendInto.length) { p.blend = false; p.blends = undefined; }
  }
  const sizeIn = String(given.size || "").toLowerCase();
  const size = ["small", "medium", "large", "van", "9-seater", "prestige"].includes(sizeIn) ? sizeIn
    // no size from staff: the model name decides (an EV6 is an SUV) before the AI's guess
    : bodySize(String(read?.vehicle?.body_size || ""), [given.vehicle, read?.vehicle?.make, read?.vehicle?.model].filter((x) => typeof x === "string").join(" "));
  const yearIn = Number(given.year);
  // never take an age discount off an AI guess; a year in the future is a typo, so ignore it
  const year = Number.isInteger(yearIn) && yearIn > 1950 && yearIn <= new Date().getFullYear() + 1 ? yearIn : null;
  return { panels, skipped, size, year };
}

function parseJson(text: string): any {
  const t = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  try { return JSON.parse(t); } catch { /* fall through: take the first complete {...} */ }
  const start = t.indexOf("{");
  if (start < 0) throw new Error("no JSON in the answer");
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(t.slice(start, i + 1));
  }
  throw new Error("answer was cut off before the JSON finished");
}

// ─── HANDLER ──────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const len = Number(req.headers.get("content-length") || 0);
  // photo requests are big; everything else stays capped at 20 KB
  if (len > PHOTO_MAX * PHOTO_MAX_B64 + 20000) return json({ error: "too large" }, 413);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "invalid JSON" }, 400); }
  if (!body?.photos && !body?.sop_change?.images && len > 20000) return json({ error: "too large" }, 413);
  if (body?.sop_change) return sopChange(req, body.sop_change);
  const { customer_type = "retail", vehicle = "", complaint, reg = "", ramp_exempt = false, bodywork = null } = body;
  if (body?.photos) return photoQuote(req, body);
  const ramp = !!ramp_exempt;
  // Structured bodywork (the website's car diagram): panels are already known, so this is
  // pure SOP arithmetic — no AI call, no cost, answers in well under a second.
  const bwPanels = bodywork && Array.isArray(bodywork.panels) ? bodywork.panels.slice(0, 20) : null;
  // Each call goes to the AI and costs money; anyone with the public key can
  // call this, so the text sent on is capped.
  if (!bwPanels && (typeof complaint !== "string" || complaint.length > 3000)) return json({ error: "complaint must be text under 3000 characters" }, 413);
  if (String(vehicle).length > 200 || String(reg).length > 20) return json({ error: "vehicle / reg too long" }, 413);
  if (!complaint && !bwPanels) return json({ error: "complaint or bodywork required" }, 400);

  const caller = req.headers.get("x-caller") || "unknown";

  // ─── Step 0: load SOP + build runtime customers ─────────────────────────────
  let sopEntry;
  let customers: Record<string, any>;
  try {
    sopEntry = await loadSop();
    customers = buildCustomers(sopEntry.data);
  } catch (e) {
    return json({ error: `sop load failed: ${(e as Error).message}` }, 500);
  }
  if (!customers[customer_type]) return json({ error: `unknown customer type: ${customer_type}` }, 400);
  const sop = sopEntry.data;

  if (bwPanels) {
    const lines = bodyworkLines(sop, bwPanels, bodywork.size ? String(bodywork.size) : bodySize("", String(vehicle)), Number(bodywork.year) || null,
      { trade: customer_type === "trade", special: bodywork.special_paint === true });
    const priced = lines.filter((l) => !l.unpriced);
    const r = bodyworkRange(priced, sop);
    const mid = priced.reduce((s, l) => s + (l.lo_ex_vat || 0), 0) * 1.2;
    await sb.from("kith_brain_queries").insert({
      caller, customer_type, reg, vehicle: String(vehicle), complaint: "bodywork: " + priced.map((l) => l.job_label).join(", "),
      jobs_requested: bwPanels, srt_hits: 0, srt_misses: 0, parts_hits: 0, parts_misses: 0,
      total_quoted_lo: r.lo, total_quoted_hi: r.hi,
    });
    return json({
      vehicle: { description: String(vehicle) }, jobs: lines, kind: "bodywork",
      confidence: lines.some((l) => l.damage === "dent") ? "medium" : "high",
      total_inc_vat: Math.round(mid * 100) / 100, total_range: r,
      cache_stats: { srt_hits: 0, srt_misses: 0, parts_hits: 0, parts_misses: 0 },
      used_ai_fallback: false, sop_version: sopEntry.version,
      all_firm: priced.length === lines.length && !lines.some((l) => l.damage === "dent"),
      safety_concern: "", follow_up: "",
    });
  }

  // ─── Step 1: identify jobs from the complaint ───────────────────────────────
  let identified: any;
  try {
    const ops = await knownOps();
    try { identified = parseJson(await callClaude(IDENTIFY_PROMPT(vehicle, complaint, customer_type) + ops, 3000)); }
    catch { identified = parseJson(await callClaude(IDENTIFY_PROMPT(vehicle, complaint, customer_type) + ops + "\n\nReturn ONE JSON object only, nothing after it.", 3000)); }
  } catch (e) {
    return json({ error: `identify failed: ${(e as Error).message}` }, 502);
  }

  if (!identified.jobs || identified.jobs.length === 0) {
    return json({
      vehicle: identified.vehicle,
      jobs: [],
      follow_up: identified.follow_up || "Please tell us a bit more about what you need.",
      safety_concern: identified.safety_concern || "",
      confidence: identified.confidence || "low",
      total_inc_vat: 0,
      total_range: { lo: 0, hi: 0 },
      cache_stats: { srt_hits: 0, srt_misses: 0, parts_hits: 0, parts_misses: 0 },
      sop_version: sopEntry.version,
      all_firm: false,
    });
  }

  const v = identified.vehicle || {};
  const make = v.make || "";
  const model = v.model || "";
  const variant = v.engine_variant || null;

  // ─── Step 2: cache lookups ──────────────────────────────────────────────────
  let srtHits = 0, srtMisses = 0, partsHits = 0, partsMisses = 0;
  const pricedJobs: any[] = [];

  const bodyJobs = identified.jobs.filter((j: any) => String(j.tier).toUpperCase() === "BODY");
  const bodyPriced = bodyJobs.length
    ? bodyworkLines(sop, bodyJobs.map((j: any) => ({ panel: j.panel, damage: j.damage, label: j.job_label, blend: null })),
        bodySize(v.body_size, `${vehicle} ${v.make || ""} ${v.model || ""}`), Number(v.year) || null, { trade: customer_type === "trade" })
    : [];
  for (const job of identified.jobs) {
    if (String(job.tier).toUpperCase() === "BODY") continue;
    job.tier = guardTier(job);   // 10 Dec: LOW is servicing and brakes only   // priced per panel below, never by hours
    const srtHit = await lookupSrt(make, model, variant, job.job_normalised);
    let srtHours: number | null = null;
    let srtSource = "no_data_available";
    let srtFromCache = false;

    if (srtHit) {
      srtHours = Number(srtHit.srt_hours);
      srtSource = `cache (${srtHit.match}, ${srtHit.sample_count} samples)`;
      srtFromCache = true;
      srtHits++;
    } else {
      const mm = (await memoLoad()).srt[memoKey(carKey(make, model), variant, job.job_normalised)];
      if (mm && Number(mm.h) > 0) { srtHours = Number(mm.h); srtSource = `same as last time for this car (${mm.at}) — confirm the Autodata time to make it firm`; }
      srtMisses++;
    }

    const partsLines: any[] = [];
    for (const p of job.parts_needed || []) {
      const partHit = await lookupPart(make, model, variant, p.part_normalised);
      if (partHit) {
        partsLines.push({
          part_normalised: p.part_normalised,
          part_label: p.part_label,
          qty: partQty(p),
          net: supplierAverage(partHit) ?? Number(partHit.net_cost),
          source: `${partHit.source} (${partHit.match})${Array.isArray(partHit.options) && partHit.options.length > 1 ? ` — average of ${partHit.options.length} options` : ''}`,
          brand: partHit.part_brand,
          from_cache: true,
        });
        partsHits++;
      } else {
        const pm = (await memoLoad()).parts[memoKey(carKey(make, model), variant, p.part_normalised)];
        partsLines.push({
          part_normalised: p.part_normalised,
          part_label: p.part_label,
          qty: partQty(p),
          net: pm && Number(pm.net) > 0 ? Number(pm.net) : null,
          _memo: !!(pm && Number(pm.net) > 0),
          source: pm && Number(pm.net) > 0 ? `same as last time (${pm.at}) — confirm with the supplier` : "no_data_available",
          brand: pm && Number(pm.net) > 0 ? (pm.brand || "") : undefined,
          from_cache: false,
        });
        partsMisses++;
      }
    }

    pricedJobs.push({
      job_normalised: job.job_normalised,
      job_label: job.job_label,
      tier: tierFor(job.tier, customer_type, customers),
      _tier_raw: job.tier,
      _is_always_double: job.is_always_double,
      srt_hours: srtHours,
      srt_source: srtSource,
      _srt_from_cache: srtFromCache,
      parts_lines: partsLines,
    });
  }

  // ─── Step 3: AI fallback for anything missed ────────────────────────────────
  const missedSrts: any[] = [];
  const missedParts: any[] = [];
  pricedJobs.forEach((j) => {
    if (!j._srt_from_cache && !(j.srt_hours > 0)) {
      missedSrts.push({ job_normalised: j.job_normalised, job_label: j.job_label });
    }
    j.parts_lines.forEach((p: any) => {
      if (!p.from_cache && !p._memo) {
        missedParts.push({ part_normalised: p.part_normalised, part_label: p.part_label });
      }
    });
  });

  let usedAiFallback = false;
  if (missedSrts.length > 0 || missedParts.length > 0) {
    try {
      const estText = await callClaude(ESTIMATE_PROMPT(v, missedSrts, missedParts));
      const estimates = parseJson(estText);
      usedAiFallback = true;

      for (const est of estimates.srts || []) {
        const job = pricedJobs.find(j => j.job_normalised === est.job_normalised);
        if (job && Number.isFinite(Number(est.estimated_hours)) && est.estimated_hours > 0) {
          const cap = srtCap(job.job_normalised, job.job_label);
          job.srt_hours = cap && Number(est.estimated_hours) > cap ? cap : Number(est.estimated_hours);
          job.srt_source = `ai_estimate${est.notes ? ' — ' + est.notes : ''}${cap && Number(est.estimated_hours) > cap ? ` (capped at ${cap} h — typical book time)` : ''}`;
        }
      }

      for (const est of estimates.parts || []) {
        for (const j of pricedJobs) {
          const p = j.parts_lines.find((x: any) => x.part_normalised === est.part_normalised);
          if (p && !p.from_cache && Number.isFinite(Number(est.estimated_net_cost)) && est.estimated_net_cost > 0) {
            p.net = Number(est.estimated_net_cost);
            p.source = `ai_estimate${est.brand ? ' (' + est.brand + ')' : ''}`;
            p.brand = est.brand || p.brand;
          }
        }
      }
      // remember the AI's answers for this car so the next quote for the same job is identical
      const ck = carKey(make, model), today = new Date().toISOString().slice(0, 10), add: any = { srt: {}, parts: {}, ops: {} };
      for (const j of pricedJobs) {
        if (missedSrts.some((m) => m.job_normalised === j.job_normalised) && j.srt_hours > 0) add.srt[memoKey(ck, variant, j.job_normalised)] = { h: j.srt_hours, at: today };
        if (j.job_normalised) add.ops[j.job_normalised] = j.job_label || "";
        for (const p of j.parts_lines) if (!p.from_cache && !p._memo && p.net > 0) add.parts[memoKey(ck, variant, p.part_normalised)] = { net: p.net, brand: p.brand || "", at: today };
      }
      if (ck.make && ck.model) await memoSave(add);
    } catch (e) {
      console.error("AI fallback failed:", (e as Error).message);
    }
  }

  // ─── Step 4: apply SOP maths ────────────────────────────────────────────────
  for (const j of pricedJobs) {
    const labour = (j.srt_hours && j.srt_hours > 0)
      ? labourFor(j.srt_hours, j._tier_raw, j._is_always_double, customer_type, sop, customers, j.job_normalised || "", ramp)
      : 0;

    const partsCharge = j.parts_lines
      .filter((l: any) => l.net != null && l.net > 0)
      .reduce((s: number, l: any) => s + partsFor(l.net, customer_type, sop, customers) * (l.qty || 1), 0);   // 10 Dec: ladder per UNIT × qty

    const totalExVat = labour + partsCharge;
    const totalIncVat = totalExVat * 1.20;

    j.labour_ex_vat = Math.round(labour * 100) / 100;
    j.parts_charge_ex_vat = Math.round(partsCharge * 100) / 100;
    j.total_ex_vat = Math.round(totalExVat * 100) / 100;
    j.total_inc_vat = Math.round(totalIncVat * 100) / 100;
    j.is_firm = j._srt_from_cache && j.parts_lines.every((p: any) => p.from_cache);
    j._rangeLines = [{ amount: labour, basis: basisOfSrt(!!j._srt_from_cache, j.srt_source) }]
      .concat(j.parts_lines.filter((l: any) => l.net != null && l.net > 0).map((l: any) => ({ amount: partsFor(l.net, customer_type, sop, customers) * (l.qty || 1), basis: basisOfPart(l) })));
    j.price_basis = j.is_firm ? "firm" : j._rangeLines.some((x: any) => x.basis === "ai") ? "includes AI guesses" : "includes remembered figures";

    delete j._tier_raw;
    delete j._is_always_double;
    delete j._srt_from_cache;
    j.parts_lines.forEach((p: any) => { delete p.from_cache; delete p._memo; });
  }

  // ─── Step 5: totals + logging ───────────────────────────────────────────────
  const bodyOk = bodyPriced.filter((l) => !l.unpriced);
  const bodyR = bodyOk.length ? bodyworkRange(bodyOk, sop) : { lo: 0, hi: 0 };
  for (const l of bodyPriced) pricedJobs.push({ ...l, srt_hours: 0, srt_source: "bodywork panel price", parts_lines: [],
    total_ex_vat: l.lo_ex_vat ?? null, total_inc_vat: l.lo_ex_vat != null ? Math.round(l.lo_ex_vat * 120) / 100 : null, is_firm: !l.unpriced && l.damage !== "dent" });
  const total = pricedJobs.filter((j) => j.tier !== "BODY").reduce((s, j) => s + (j.total_inc_vat || 0), 0);
  // Range from SOP (retail-instant-range widens it; otherwise the fallback-aware default)
  const retailLow  = (sop.instantRange?.lowerPct ?? 10) / 100;
  const retailHigh = (sop.instantRange?.upperPct ?? 25) / 100;
  const isRetail = customer_type === "retail";
  let totalLo: number, totalHi: number;
  if (isRetail) {
    // 11 Dec 2026: line by line — confirmed hours and supplier prices don't widen it
    const lr = lineRange(pricedJobs.filter((j) => j.tier !== "BODY").flatMap((j) => j._rangeLines || []), retailLow, retailHigh);
    totalLo = lr.lo; totalHi = lr.hi;
  } else {
    const spread = usedAiFallback ? 0.20 : 0.10;
    totalLo = Math.round(total * (1 - spread / 2) * 100) / 100;
    totalHi = Math.round(total * (1 + spread / 2) * 100) / 100;
  }

  pricedJobs.forEach((j) => { delete j._rangeLines; });
  // Bodywork carries its own range (card price is the floor) and is added on after.
  totalLo = Math.round((totalLo + bodyR.lo) * 100) / 100;
  totalHi = Math.round((totalHi + bodyR.hi) * 100) / 100;

  let confidence = identified.confidence || "medium";
  if (usedAiFallback) confidence = pricedJobs.some(j => j.is_firm) ? "medium" : "low";

  await sb.from("kith_brain_queries").insert({
    caller,
    customer_type,
    reg,
    vehicle: `${make} ${model} ${variant || ""}`.trim(),
    complaint,
    jobs_requested: identified.jobs,
    srt_hits: srtHits,
    srt_misses: srtMisses,
    parts_hits: partsHits,
    parts_misses: partsMisses,
    total_quoted_lo: totalLo,
    total_quoted_hi: totalHi,
  });

  return json({
    vehicle: identified.vehicle,
    jobs: pricedJobs,
    safety_concern: identified.safety_concern || "",
    follow_up: identified.follow_up || "",
    confidence,
    total_inc_vat: Math.round((total + bodyOk.reduce((s, l) => s + l.lo_ex_vat * 1.2, 0)) * 100) / 100,
    total_range: { lo: totalLo, hi: totalHi },
    cache_stats: { srt_hits: srtHits, srt_misses: srtMisses, parts_hits: partsHits, parts_misses: partsMisses },
    used_ai_fallback: usedAiFallback,
    sop_version: sopEntry.version,
    all_firm: pricedJobs.every(j => j.is_firm),
  });
});

// ─── SOP CHANGES IN PLAIN WORDS (1 Dec 2026) ──────────────────────────────────
// Logan says what to change (typed, a screenshot, or a WhatsApp to Joseph). The AI turns it
// into exact edits; this code checks every edit against the LIVE SOP; nothing is saved here.
// The SOP editor saves after Logan ticks and presses Save; Joseph saves after "YES SOP".
const SOP_CALLERS = ["sop-editor", "autopilot"];
const SOP_PROMPT = (sopJson: string, instruction: string) => `You keep KITH Cars' pricing SOP up to date. The SOP is the JSON below. Logan (the owner) has said what to change, in his own words — maybe with a screenshot. Turn it into exact edits.

RULES:
- Change ONLY what he asked. Never touch anything else.
- Each edit: "path" = the list of keys from the top of the JSON down to the value, spelt EXACTLY as in the JSON (spaces, brackets and all; a number for a list position). "new" = the new value. "why" = a few words quoting what he said.
- Prices in the SOP are ex VAT. "+ VAT" or "plus VAT" means ex VAT: use the number as it is. If he says "inc VAT" or "including VAT", divide by 1.2, round to the penny, and say so in "why".
- If he names a group ("every panel", "all blends", "the rest"), give one edit per matching key.
- An extra per vehicle size (e.g. "SUVs are 270 a panel" when panels are 250) is the size extra, not every panel price: change the extra (20).
- You may add a NEW price only inside an existing list of prices (e.g. a new fixed price): set "new_item": true.
- Unsure what he means (which item, ex or inc VAT, which vehicle size, a number missing)? Do NOT guess: ask in "questions" and leave that edit out.
- If the SOP has no setting for what he describes, put it in "not_possible" with a short reason.

Return ONLY JSON, no fences:
{"edits":[{"path":["bodywork","panelBase","Bonnet"],"new":300,"why":"bonnets 300 + VAT"}],"questions":[],"not_possible":[],"summary":"one short line"}

THE SOP NOW:
${sopJson}

WHAT LOGAN SAID:
${instruction || "(see the screenshot)"}`;

// "bodywork › panelBase › Roof" → "Roof — panel price": what Logan reads on the page and on WhatsApp
const SOP_GROUP_NAMES: Record<string, string> = {
  panelBase: "panel price", panelUplift: "size extra", blend: "blend", straightening: "dent straightening", vehicleAgeDiscount: "age discount",
  rates: "labour rate", mot: "MOT", diagnostics: "diagnostic", inspections: "inspection", tuning: "tuning price", recovery: "recovery",
  collection: "collection", fluids: "fluid price", instantRange: "instant range", minimums: "minimum", multiplier: "multiplier", repaint: "full repaint",
  alloy: "alloy refurb", customers: "customer type", partsLadder: "parts ladder",
};
function sopLabel(path: any[]): string {
  const last = String(path[path.length - 1]);
  const group = path.slice(0, -1).reverse().map((k) => SOP_GROUP_NAMES[String(k)]).find(Boolean);
  if (path.length === 2 && path[0] === "bodywork") return { multiPanelDiscount: "Multi-panel discount", scratchPct: "Scratch / scuff (× panel price)" }[last] || last;
  return group ? `${last} — ${group}` : path.join(" › ");
}

function sopGet(obj: any, path: any[]): { parent: any; key: any; exists: boolean; value: any } | null {
  let cur = obj;
  for (let i = 0; i < path.length - 1; i++) {
    if (cur == null || typeof cur !== "object") return null;
    cur = cur[path[i]];
  }
  if (cur == null || typeof cur !== "object") return null;
  const key = path[path.length - 1];
  if (Array.isArray(cur) && (typeof key !== "number" || key < 0 || key >= cur.length)) return null;
  return { parent: cur, key, exists: Object.prototype.hasOwnProperty.call(cur, key), value: cur[key] };
}

// Every edit is checked against the live SOP: the path must exist (or be a new price inside an
// existing price list), the type must match, prices can't go negative or silly. Big jumps are flagged.
function checkSopEdits(sop: any, edits: any): { changes: any[]; rejected: any[] } {
  const changes: any[] = [], rejected: any[] = [], seen = new Set<string>();
  for (const e of Array.isArray(edits) ? edits.slice(0, 80) : []) {
    if (!e || typeof e !== "object" || !Array.isArray(e.path) || e.path.length < 1 || e.path.length > 6) { rejected.push({ path: "?", why: "could not read that change" }); continue; }
    const path = e.path.map((k: any) => (typeof k === "number" ? k : String(k)));
    const label = sopLabel(path);
    if (path.some((k: any) => typeof k === "string" && (k === "__proto__" || k === "constructor" || k === "prototype" || !k.length || k.length > 120))) { rejected.push({ path: label, why: "not a real setting" }); continue; }
    const pkey = JSON.stringify(path);
    if (seen.has(pkey)) continue;
    const at = sopGet(sop, path);
    if (!at) { rejected.push({ path: label, why: "no such setting in the SOP" }); continue; }
    let nv = e.new;
    if (typeof nv === "string" && /^\s*£?\s*-?[\d,]+(\.\d+)?\s*$/.test(nv)) nv = Number(nv.replace(/[£,\s]/g, ""));
    if (at.exists) {
      const ov = at.value;
      if (ov !== null && typeof ov === "object") { rejected.push({ path: label, why: "that is a group, not a single value — name the item" }); continue; }
      if (typeof ov === "number") {
        if (typeof nv !== "number" || !Number.isFinite(nv)) { rejected.push({ path: label, why: "needs a number" }); continue; }
        if (nv < 0 || nv > 100000) { rejected.push({ path: label, why: "number out of range" }); continue; }
        nv = Math.round(nv * 10000) / 10000;
      } else if (typeof ov === "string") {
        if (typeof nv !== "string" || nv.length > 300) { rejected.push({ path: label, why: "needs text" }); continue; }
      } else if (typeof ov === "boolean") {
        if (typeof nv !== "boolean") { rejected.push({ path: label, why: "needs yes or no" }); continue; }
      } else { rejected.push({ path: label, why: "that setting can't be changed here" }); continue; }
      if (nv === ov) continue;
      const big = typeof ov === "number" && ov > 0 && (nv / ov > 3 || nv / ov < 1 / 3);
      changes.push({ path, label, old: ov, new: nv, why: aiText(e.why, 160), new_item: false,
        warning: big ? `big change: ${ov} → ${nv}` : "" });
    } else {
      // a new price, only inside an existing list of prices
      const vals = Object.values(at.parent);
      const priceList = !Array.isArray(at.parent) && vals.length > 0 && vals.filter((v) => typeof v === "number").length >= vals.length / 2;
      if (e.new_item !== true || !priceList || typeof nv !== "number" || !Number.isFinite(nv) || nv < 0 || nv > 100000 || typeof at.key !== "string") {
        rejected.push({ path: label, why: "no such setting in the SOP" }); continue;
      }
      changes.push({ path, label, old: null, new: Math.round(nv * 10000) / 10000, why: aiText(e.why, 160), new_item: true, warning: "new item" });
    }
    seen.add(pkey);
  }
  return { changes, rejected };
}

async function sopChange(req: Request, sc: any) {
  const caller = req.headers.get("x-caller") || "unknown";
  if (!SOP_CALLERS.includes(caller)) return json({ error: "SOP changes are for the SOP editor and Joseph only" }, 403);
  const instruction = String(sc?.instruction || "").slice(0, 3000).trim();
  let images: any[] = [];
  if (sc?.images) {
    const c = cleanPhotos(sc.images);
    if (c.error) return json({ error: c.error }, 400);
    images = c.photos;
  }
  if (!instruction && !images.length) return json({ error: "say what to change, or add a screenshot" }, 400);

  let sopEntry;
  try { sopEntry = await loadSop(true); } catch (e) { return json({ error: `sop load failed: ${(e as Error).message}` }, 500); }
  const prompt = SOP_PROMPT(JSON.stringify(sopEntry.data), instruction);
  let out: any;
  try {
    const text = images.length ? await callClaudeVision(prompt, images, 4000) : await callClaude(prompt, 4000);
    out = parseLooseJson(text);
  } catch (e) { return json({ error: `could not work out the change: ${(e as Error).message}` }, 502); }

  const { changes, rejected } = checkSopEdits(sopEntry.data, out.edits);
  return json({
    kind: "sop_change",
    base_version: sopEntry.version,
    summary: aiText(out.summary, 200),
    changes,
    rejected,
    questions: aiList(out.questions, 8, 200),
    not_possible: aiList(out.not_possible, 8, 200),
    saved: false,   // this endpoint never saves — the editor or Joseph does, after Logan says yes
  });
}

// ─── PHOTO QUOTE HANDLER ──────────────────────────────────────────────────────
async function photoQuote(req: Request, body: any) {
  const caller = req.headers.get("x-caller") || "unknown";
  // Internal pages only. (x-caller is a label, not a lock — the website never sends photos.)
  if (!["photo-desk", "crm", "estimator"].includes(caller)) return json({ error: "photo pricing is for KITH staff pages only" }, 403);
  const { photos, error } = cleanPhotos(body.photos);
  if (error) return json({ error }, 400);
  const vehicle = String(body.vehicle || "").slice(0, 200);
  const notes = String(body.notes || "").slice(0, 1000);
  const reg = String(body.reg || "").slice(0, 20);

  let sopEntry;
  try { sopEntry = await loadSop(); } catch (e) { return json({ error: `sop load failed: ${(e as Error).message}` }, 500); }
  const sop = sopEntry.data;

  let read: any;
  try { read = parseLooseJson(await callClaudeVision(PHOTO_PROMPT(vehicle, notes), photos)); }
  catch (e) { return json({ error: `photo read failed: ${(e as Error).message}` }, 502); }

  const { panels, skipped, size, year } = panelsFromRead(read, { size: body.size, year: body.year, vehicle });
  const broken = brokenParts(read);
  const trade = String(body.customer_type || "").toLowerCase() === "trade";
  const bw = sop.bodywork || {};
  const panelLines = bodyworkLines(sop, panels, size, year, { trade, special: body.special_paint === true });
  // panel lines come back in the same order as the panels (paint & materials is added at the end)
  let pi = 0;
  const lines: any[] = panelLines.map((l) => {
    if (l.panel === "paint" || pi >= panels.length) return l;
    const p = panels[pi++];
    return { ...l, what_you_see: p._seen, severity: p._severity, replace_likely: p._replace, confidence: p._confidence };
  });
  // Broken parts to replace: £100 fitting each (part priced separately at cost + markup). A panel that
  // looks beyond repair gets the same, unless it's already in the broken list.
  const fit = bwNum(bw.partFitting, BW_DEFAULTS.partFitting), markup = bwNum(bw.partsMarkup, BW_DEFAULTS.partsMarkup);
  const toFit = broken.filter((b: any) => b.action === "replace").map((b: any) => b.part);
  for (const l of lines) if (l.replace_likely && !toFit.some((n: string) => l.panel && n.toLowerCase().includes(String(PANEL_NAMES[l.panel] || l.panel).toLowerCase().split(" ")[0]))) toFit.push(String(l.job_label).split(":")[0]);
  for (const name of toFit.slice(0, 15)) lines.push({ job_normalised: "body_part_fitting", job_label: `Fit new ${name}`, tier: "BODY", panel: "fitting", damage: "",
    lo_ex_vat: fit, hi_ex_vat: fit, working: `£${fit} fitting · part extra at cost +${Math.round(markup * 100)}%` });
  const priced = lines.filter((l) => !l.unpriced);
  const r = priced.length ? bodyworkRange(priced, sop) : { lo: 0, hi: 0 };
  const notOnCard = [...aiItems(read.not_on_rate_card), ...skipped]
    .concat(toFit.map((n: string) => ({ item: n, why: `part to price — cost +${Math.round(markup * 100)}%` })))
    .slice(0, 30);
  // Retail offer (Black Friday: 30% off the whole bodywork bill, retail only, to 7 Dec 2026)
  const offerCfg = bw.offer && typeof bw.offer === "object" ? bw.offer : { pct: 0.3, until: "2026-12-07", name: "Black Friday" };
  const offerOn = !trade && Number(offerCfg.pct) > 0 && (!offerCfg.until || new Date().toISOString().slice(0, 10) <= String(offerCfg.until));
  const structural = aiText(read.structural_concern, 300);
  const v = read.vehicle && typeof read.vehicle === "object" ? read.vehicle : {};

  // A failed log write must never lose the quote the estimator is waiting for.
  try {
    await sb.from("kith_brain_queries").insert({
      caller, customer_type: trade ? "trade" : "retail", reg, vehicle: vehicle || [aiText(v.make, 40), aiText(v.model, 40)].filter(Boolean).join(" "),
      complaint: `photos (${photos.length}): ` + priced.map((l) => l.job_label).join(", ") + (broken.length ? ` | broken: ${broken.map((b: any) => b.part).join(", ")}` : ""),
      jobs_requested: panels.map(({ _seen, _severity, _replace, _confidence, ...p }) => p),
      srt_hits: 0, srt_misses: 0, parts_hits: 0, parts_misses: 0, total_quoted_lo: r.lo, total_quoted_hi: r.hi,
    });
  } catch (e) { console.error("photo log failed:", (e as Error).message); }

  return json({
    kind: "bodywork_photos",
    internal_only: true, provisional: true,
    rule: "No price from photos goes to the customer. Call them in, strip the car, then give the final estimate.",
    vehicle: { make: aiText(v.make, 40), model: aiText(v.model, 60), colour: aiText(v.colour, 30), size_used: size, year_used: year },
    // the order Logan works in: broken parts and sharp edges first, then the panel count, then the price
    broken_parts: broken,
    sharp_edges: broken.filter((b: any) => b.sharp_edge).length,
    panel_count: { painted: priced.filter((l) => l.panel && !["paint", "fitting"].includes(l.panel)).length,
      blends: panels.filter((p) => p.blend === true).reduce((n, p) => n + (p.blends || 1), 0), blends_possible: panels.filter((p) => p.blend == null).length,
      multi_discount: Number(bw.multiPanelDiscount) > 0 && priced.filter((l) => l.panel && !["paint", "fitting"].includes(l.panel)).length > 2 },
    customer_type: trade ? "trade" : "retail",
    offer: offerOn ? { name: String(offerCfg.name || "Offer"), pct: Number(offerCfg.pct), until: String(offerCfg.until || ""),
      range_after: { lo: roundDown5(r.lo * (1 - Number(offerCfg.pct))), hi: roundUp5(r.hi * (1 - Number(offerCfg.pct))) } } : null,
    terms: ["Strip-down is part of the job. Hidden damage found once stripped is extra, at the same prices, and the customer approves it first.",
            "Deposit: 50% of the parts when we order them.", "Quote valid 14 days.", "We don't fit customer-supplied parts."],
    jobs: lines,
    not_on_rate_card: notOnCard,
    strip_down_checks: aiList(read.strip_down_checks, 25),
    structural_concern: structural,
    photo_problems: aiList(read.photo_problems, 10),
    more_photos_needed: aiList(read.more_photos_needed, 10),
    confidence: structural ? "low" : aiConfidence(read.confidence),
    total_ex_vat: Math.round(priced.reduce((s, l) => s + l.lo_ex_vat, 0) * 100) / 100,
    total_range: r,
    sop_version: sopEntry.version,
    all_firm: false,
  });
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    headers: { ...CORS, "Content-Type": "application/json" },
    status,
  });
}
