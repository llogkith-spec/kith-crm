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
async function loadSop() {
  if (_sopCache && Date.now() - _sopCache.at < 60_000) return _sopCache;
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
  large: "7-seater / SUV", "9-seater": "9-seater van", van: "Large van",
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
function bodySize(aiSize: string, vehicle: string): string {
  const v = String(vehicle || "");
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
function bodyworkLines(sop: any, panelsIn: any[], size: string, year: number | null) {
  const bw = sop.bodywork || {};
  const alloy = bw.alloy || { min: 80, max: 120 };
  const special: any[] = [];
  // Whole-car respray: the SOP repaint table (Budget to Premium for the car's size), never panel by panel
  const full = panelsIn.find((p) => /^(full|full-car|whole|whole-car|car)$/i.test(String(p.panel)));
  if (full) {
    const key = size === "van" || size === "9-seater" ? "Large (9-seater +)" : size === "large" ? "Medium (7-seater)" : "Small (5-seater)";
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
  const scratchPct = Number.isFinite(Number(bw.scratchPct)) ? Number(bw.scratchPct) : 0.9;
  const upliftKey = SIZE_UPLIFT[size] || size || "5-seater";
  const uplift = Number((bw.panelUplift || {})[upliftKey]) || 0;
  const age = bw.vehicleAgeDiscount || { overYears: 10, pct: 0.25 };
  const thisYear = new Date().getFullYear();
  const old = Number.isFinite(Number(year)) && Number(year) > 1950 && (thisYear - Number(year)) > Number(age.overYears ?? 10);
  const straight = bw.straightening || { shallowMin: 70, badMax: 300 };
  const blend = bw.blend || { panel: 50, door: 100 };
  const painted = panels.filter((p) => panelBaseFor(bw, p.panel) != null).length;
  const multi = painted > 2 ? (Number(bw.multiPanelDiscount) || 0) : 0;
  const out: any[] = [];
  for (const p of panels) {
    const base = panelBaseFor(bw, p.panel);
    const label = String(p.label || PANEL_NAMES[p.panel] || p.panel);
    if (base == null) { out.push({ job_label: label, tier: "BODY", unpriced: true, reason: "panel not on the SOP table" }); continue; }
    let paint = (base + uplift) * (old ? 1 - Number(age.pct ?? 0.25) : 1);
    paint *= 1 - multi;
    const dmg = String(p.damage || "scuff").toLowerCase();
    let lo: number, hi: number, what: string;
    if (SCRATCH_DAMAGE.includes(dmg)) { lo = hi = paint * scratchPct; what = "scratch / scuff repair"; }
    else if (dmg === "dent") { lo = paint + Number(straight.shallowMin ?? 70); hi = paint + Number(straight.badMax ?? 300); what = "dent straightened and painted"; }
    else { lo = hi = paint; what = "respray"; }
    const blendCost = p.panel === "door" || p.panel === "sliding-door" ? Number(blend.door ?? 100) : Number(blend.panel ?? 50);
    if (p.blend === true) { lo += blendCost; hi += blendCost; }
    else if (p.blend == null) hi += blendCost;         // not known: allow for it at the top only
    out.push({
      job_normalised: `body_${p.panel}_${dmg}`.replace(/[^a-z0-9_]/gi, "_"),
      job_label: `${label}: ${what}`, tier: "BODY", panel: p.panel, damage: dmg,
      lo_ex_vat: Math.round(lo * 100) / 100, hi_ex_vat: Math.round(hi * 100) / 100,
      working: [`${PANEL_NAMES[p.panel] || p.panel} £${base}`, uplift ? `+£${uplift} ${upliftKey}` : "", old ? `-${Math.round(Number(age.pct ?? 0.25) * 100)}% over ${age.overYears ?? 10} years` : "",
                multi ? `-${Math.round(multi * 100)}% multi-panel` : "", SCRATCH_DAMAGE.includes(dmg) ? `x${scratchPct} scratch` : "",
                dmg === "dent" ? `+£${straight.shallowMin ?? 70}-£${straight.badMax ?? 300} straightening` : "",
                p.blend === true ? `+£${blendCost} blend` : p.blend == null ? `up to +£${blendCost} blend` : ""].filter(Boolean).join(", "),
    });
  }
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
        { "part_normalised": "rear_brake_pads", "part_label": "Rear brake pads set" },
        { "part_normalised": "rear_brake_discs", "part_label": "Rear brake discs pair" }
      ]
    }
  ],
  "follow_up": "",
  "safety_concern": "",
  "confidence": "high|medium|low"
}`;

const ESTIMATE_PROMPT = (vehicle: any, srtMisses: any[], partMisses: any[]) => `You are estimating labour hours (SRT = Standard Repair Time from HaynesPro/Autodata) and UK trade-net parts costs for a ${vehicle.make || ''} ${vehicle.model || ''} ${vehicle.engine_variant || ''} ${vehicle.year || ''}.

Give realistic UK garage estimates. Be conservative — err slightly high rather than low. These numbers will be used to price customer quotes.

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
    { "part_normalised": "rear_brake_pads", "estimated_net_cost": 28, "brand": "TRW", "notes": "mid-range" }
  ]
}`;

// ─── CACHE LOOKUPS ────────────────────────────────────────────────────────────

async function lookupSrt(make: string, model: string, variant: string | null, jobNormalised: string) {
  let { data } = await sb
    .from("kith_srt_latest")
    .select("*")
    .eq("make", make)
    .eq("model", model)
    .eq("job_normalised", jobNormalised)
    .eq("engine_variant", variant)
    .limit(1);
  if (data && data.length) return { ...data[0], match: "exact" };

  ({ data } = await sb
    .from("kith_srt_latest")
    .select("*")
    .eq("make", make)
    .eq("model", model)
    .eq("job_normalised", jobNormalised)
    .limit(1));
  if (data && data.length) return { ...data[0], match: "model_only" };

  return null;
}

async function lookupPart(make: string, model: string, variant: string | null, partNormalised: string) {
  let { data } = await sb
    .from("kith_parts_latest")
    .select("*")
    .eq("make", make)
    .eq("model", model)
    .eq("part_normalised", partNormalised)
    .eq("engine_variant", variant)
    .limit(1);
  if (data && data.length) return { ...data[0], match: "exact" };

  ({ data } = await sb
    .from("kith_parts_latest")
    .select("*")
    .eq("make", make)
    .eq("model", model)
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

RULES:
- One entry per damaged panel. Each door is its own entry. Say which side (nearside = passenger/left, offside = driver/right on a UK car) and front/rear where it matters.
- "panel" must be one of: ${PANEL_KEYS.join(", ")}. A front wing is "front-wing"; a rear wing / quarter is "rear-quarter"; a tailgate is "boot"; mirrors, sills trims and mouldings are "trim". Anything else (glass, lights, wheels, mirrors glass, grilles, sensors) goes in not_on_rate_card, not in panels.
- "damage": "scratch" for any scratch, scuff or paint chip that has not deformed the metal/plastic; "dent" for a dent, crease, crack, split or any deformation; "respray" only where the whole panel needs refinishing with no deformation (e.g. peeling lacquer, fade).
- KITH does NOT do paintless dent removal. Never suggest it.
- "replace_likely": true if the panel looks beyond repair (torn, heavily creased, split bumper with missing pieces).
- "blend_likely": true if the damage runs to the panel edge so the next panel will need blending, false if it is clearly central, null if you can't tell.
- Only list what you can actually see. If a photo is too dark, too far, blurred or the panel is out of shot, say so in photo_problems and list the angles you need in more_photos_needed.
- strip_down_checks: hidden damage the workshop must check when the car is stripped, based on where it was hit (e.g. front hit → bumper reinforcement/crash bar, brackets, radiator and condenser, parking sensors, headlamp mounts, chassis legs). Be thorough — this list is what stops us under-quoting.
- If the damage looks structural (pillars, sills, chassis legs, airbags deployed, wheel out of line), set structural_concern with a short reason.

Return ONLY JSON, no fences:
{
  "vehicle": { "make": "", "model": "", "colour": "", "body_size": "small|medium|large|van", "year_guess": null },
  "panels": [
    { "panel": "door", "position": "nearside rear", "damage": "dent", "severity": "light|moderate|heavy", "replace_likely": false, "blend_likely": true, "what_you_see": "crease along the swage line, paint cracked", "confidence": "high|medium|low" }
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
function panelsFromRead(read: any, given: { size?: string; year?: number | null }) {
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
      _seen: aiText(p.what_you_see, 300),
      _severity: ["light", "moderate", "heavy"].includes(String(p.severity).toLowerCase()) ? String(p.severity).toLowerCase() : "",
      _replace: p.replace_likely === true, _confidence: aiConfidence(p.confidence),
    });
  }
  const sizeIn = String(given.size || "").toLowerCase();
  const size = ["small", "medium", "large", "van", "9-seater", "prestige"].includes(sizeIn) ? sizeIn
    : ["small", "medium", "large", "van"].includes(String(read?.vehicle?.body_size || "")) ? String(read.vehicle.body_size) : "medium";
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
  if (!body?.photos && len > 20000) return json({ error: "too large" }, 413);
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
    const lines = bodyworkLines(sop, bwPanels, bodywork.size ? String(bodywork.size) : bodySize("", String(vehicle)), Number(bodywork.year) || null);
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
    try { identified = parseJson(await callClaude(IDENTIFY_PROMPT(vehicle, complaint, customer_type), 3000)); }
    catch { identified = parseJson(await callClaude(IDENTIFY_PROMPT(vehicle, complaint, customer_type) + "\n\nReturn ONE JSON object only, nothing after it.", 3000)); }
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
        bodySize(v.body_size, `${vehicle} ${v.make || ""} ${v.model || ""}`), Number(v.year) || null)
    : [];
  for (const job of identified.jobs) {
    if (String(job.tier).toUpperCase() === "BODY") continue;   // priced per panel below, never by hours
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
      srtMisses++;
    }

    const partsLines: any[] = [];
    for (const p of job.parts_needed || []) {
      const partHit = await lookupPart(make, model, variant, p.part_normalised);
      if (partHit) {
        partsLines.push({
          part_normalised: p.part_normalised,
          part_label: p.part_label,
          net: Number(partHit.net_cost),
          source: `${partHit.source} (${partHit.match})`,
          brand: partHit.part_brand,
          from_cache: true,
        });
        partsHits++;
      } else {
        partsLines.push({
          part_normalised: p.part_normalised,
          part_label: p.part_label,
          net: null,
          source: "no_data_available",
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
    if (!j._srt_from_cache) {
      missedSrts.push({ job_normalised: j.job_normalised, job_label: j.job_label });
    }
    j.parts_lines.forEach((p: any) => {
      if (!p.from_cache) {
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
          job.srt_hours = Number(est.estimated_hours);
          job.srt_source = `ai_estimate${est.notes ? ' — ' + est.notes : ''}`;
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
      .reduce((s: number, l: any) => s + partsFor(l.net, customer_type, sop, customers), 0);

    const totalExVat = labour + partsCharge;
    const totalIncVat = totalExVat * 1.20;

    j.labour_ex_vat = Math.round(labour * 100) / 100;
    j.parts_charge_ex_vat = Math.round(partsCharge * 100) / 100;
    j.total_ex_vat = Math.round(totalExVat * 100) / 100;
    j.total_inc_vat = Math.round(totalIncVat * 100) / 100;
    j.is_firm = j._srt_from_cache && j.parts_lines.every((p: any) => p.from_cache);

    delete j._tier_raw;
    delete j._is_always_double;
    delete j._srt_from_cache;
    j.parts_lines.forEach((p: any) => delete p.from_cache);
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
    totalLo = Math.round(total * (1 - retailLow)  * 100) / 100;
    totalHi = Math.round(total * (1 + retailHigh) * 100) / 100;
  } else {
    const spread = usedAiFallback ? 0.20 : 0.10;
    totalLo = Math.round(total * (1 - spread / 2) * 100) / 100;
    totalHi = Math.round(total * (1 + spread / 2) * 100) / 100;
  }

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

  const { panels, skipped, size, year } = panelsFromRead(read, { size: body.size, year: body.year });
  const lines = bodyworkLines(sop, panels, size, year).map((l, i) => ({
    ...l, what_you_see: panels[i]._seen, severity: panels[i]._severity,
    replace_likely: panels[i]._replace, confidence: panels[i]._confidence,
  }));
  const priced = lines.filter((l) => !l.unpriced);
  const r = priced.length ? bodyworkRange(priced, sop) : { lo: 0, hi: 0 };
  const notOnCard = [...aiItems(read.not_on_rate_card), ...skipped]
    .concat(lines.filter((l) => l.replace_likely).map((l) => ({ item: l.job_label, why: "may need replacing — part price not included" })))
    .slice(0, 30);
  const structural = aiText(read.structural_concern, 300);
  const v = read.vehicle && typeof read.vehicle === "object" ? read.vehicle : {};

  // A failed log write must never lose the quote the estimator is waiting for.
  try {
    await sb.from("kith_brain_queries").insert({
      caller, customer_type: "retail", reg, vehicle: vehicle || [aiText(v.make, 40), aiText(v.model, 40)].filter(Boolean).join(" "),
      complaint: `photos (${photos.length}): ` + priced.map((l) => l.job_label).join(", "),
      jobs_requested: panels.map(({ _seen, _severity, _replace, _confidence, ...p }) => p),
      srt_hits: 0, srt_misses: 0, parts_hits: 0, parts_misses: 0, total_quoted_lo: r.lo, total_quoted_hi: r.hi,
    });
  } catch (e) { console.error("photo log failed:", (e as Error).message); }

  return json({
    kind: "bodywork_photos",
    internal_only: true, provisional: true,
    rule: "No price from photos goes to the customer. Call them in, strip the car, then give the final estimate.",
    vehicle: { make: aiText(v.make, 40), model: aiText(v.model, 60), colour: aiText(v.colour, 30), size_used: size, year_used: year },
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
