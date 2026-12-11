// 10 Dec 2026 — brain mechanical estimates: per-unit parts × qty, LOW tier guard, book-time caps, prompt rules.
// Run: node brain-mech.test.mjs
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";

const src = readFileSync(new URL("./brain.ts", import.meta.url), "utf8");
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error("marker missing: " + from); return src.slice(a, b); };
let code = cut("// 10 Dec 2026 (Logan: \"the pricing seems way off", "function tierFor(") + cut("function partsFor(", "// ─── CLAUDE PROMPTS")
  + cut("const TWO_WORD_MODELS", "const MEMO_ROW") + cut("// engine keyed by its size", "async function knownOps");
code += "\nexport { partQty, guardTier, srtCap, partsFor, carKey, memoKey, lineRange, supplierAverage, basisOfSrt };\n";
const dir = mkdtempSync(join(tmpdir(), "brainmech-"));
const file = join(dir, "m.mjs");
writeFileSync(file, stripTypeScriptTypes(code));
const M = await import(file);

let pass = 0, fail = 0;
const t = (name, ok, extra = "") => { ok ? pass++ : (fail++, console.log("FAIL", name, extra)); };
const near = (a, b) => Math.abs(a - b) < 0.01;

// 10 Dec: same car + same job → same key, however the AI spells it
t("car key: case and trim", JSON.stringify(M.carKey("vauxhall", "Insignia SRi Nav")) === JSON.stringify({ make: "VAUXHALL", model: "INSIGNIA" }));
t("car key: two-word models", M.carKey("Ford", "Transit Custom 290").model === "TRANSIT CUSTOM" && M.carKey("Land Rover", "Range Rover Sport").model === "RANGE ROVER");
t("car key: Mercedes-Benz = Mercedes", M.carKey("MERCEDES-BENZ", "C220").make === "MERCEDES");
t("memo key: engine by size only", M.memoKey(M.carKey("VW", "Golf"), "2.0 TDI 150 BlueMotion", "x") === M.memoKey(M.carKey("Volkswagen", "GOLF GTD"), "2.0 TDI", "x"));
t("qty from the field", M.partQty({ qty: 6 }) === 6);
t("qty from a 'x6' label", M.partQty({ part_label: "Spark plugs x6" }) === 6);
t("qty defaults to 1", M.partQty({ part_label: "Oil filter" }) === 1);
t("silly qty ignored", M.partQty({ qty: 400, part_label: "Bolt" }) === 1);

t("induction kit marked LOW → TOP", M.guardTier({ tier: "LOW", job_label: "Fit induction kit" }) === "TOP");
t("oil and filter stays LOW", M.guardTier({ tier: "LOW", job_normalised: "oil_filter_change" }) === "LOW");
t("brakes stay LOW", M.guardTier({ tier: "LOW", job_label: "Front brake pads replacement" }) === "LOW");
t("TOP untouched", M.guardTier({ tier: "TOP", job_label: "Clutch" }) === "TOP");

t("oil change capped at 1.0 h", M.srtCap("oil_filter_change", "Oil and filter change") === 1.0);
t("spark plugs not capped", M.srtCap("spark_plugs", "Renew all spark plugs") === null);

// the ladder prices one unit; × qty happens in the caller — 6 plugs at £12 net must cost far less than one "£88 part"
const sop = { partsLadder: [{ to: 10, mult: 2, minSell: 0 }, { to: 25, mult: 1.6, minSell: 20 }, { to: 60, mult: 1.45, minSell: 36 }, { to: 150, mult: 1.35, minSell: 48 }, { to: 2000, mult: 1.3, minSell: 56 }] };
const perUnit = M.partsFor(12, "retail", sop, {}) * 6, asOne = M.partsFor(72, "retail", sop, {});
t("plugs per unit × 6 is priced per plug", near(perUnit, 6 * Math.max(12 * 1.6, 20)), String(perUnit));

const prompt = src.slice(src.indexOf("const IDENTIFY_PROMPT"), src.indexOf("const ESTIMATE_PROMPT"));
t("prompt: GM dexos for older Vauxhall", /dexos2/.test(prompt) && /Stellantis\/PSA specs .* only for PSA-based Vauxhalls/.test(prompt));
t("prompt: qty per part", /"qty": 1/.test(prompt) && /Spark plugs: qty = number of cylinders/.test(prompt));
t("estimate prompt: true book time, per unit", /never inflate the hours yourself/.test(src) && /PER UNIT/.test(src));


// 11 Dec 2026: tight range — firm lines add nothing, guesses widen only their share; supplier options averaged
{ const r = M.lineRange([{ amount: 100, basis: "firm" }, { amount: 50, basis: "firm" }]);
  t("all firm → ±2% only", near(r.lo, 150 * 1.2 * 0.98) && near(r.hi, 150 * 1.2 * 1.02), JSON.stringify(r)); }
{ const r = M.lineRange([{ amount: 100, basis: "firm" }, { amount: 100, basis: "ai" }]);
  t("AI part widens only its share", near(r.lo, (100 + 90) * 1.2) && near(r.hi, (100 + 125) * 1.2), JSON.stringify(r)); }
{ const r = M.lineRange([{ amount: 200, basis: "ai" }]);
  t("all AI → the old −10% / +25%", near(r.lo, 200 * 1.2 * 0.9) && near(r.hi, 200 * 1.2 * 1.25), JSON.stringify(r)); }
{ const r = M.lineRange([{ amount: 100, basis: "memo" }]);
  t("remembered figure → −5% / +10%", near(r.lo, 114) && near(r.hi, 132), JSON.stringify(r)); }
t("supplier options averaged top to bottom", M.supplierAverage({ options: [20, 30, 40, 50], net_cost: 20 }) === 35);
t("supplier options as objects", M.supplierAverage({ options: [{ net: 10 }, { price: 30 }] }) === 20);
t("one price → that price", M.supplierAverage({ net_cost: 42.5 }) === 42.5);
t("Autodata time = firm", M.basisOfSrt(true, "autodata") === "firm" && M.basisOfSrt(false, "same as last time for this car") === "memo" && M.basisOfSrt(false, "ai_estimate") === "ai");
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
