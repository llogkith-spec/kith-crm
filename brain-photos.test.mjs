// brain-photos.test.mjs — tests the photo → panel → SOP price path in brain.ts
// Runs the SHIPPING code: it cuts the pure functions straight out of brain.ts.
// Run: node brain-photos.test.mjs
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";

const src = readFileSync(new URL("./brain.ts", import.meta.url), "utf8");
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error("marker missing: " + from); return src.slice(a, b); };
let code = cut("const PANEL_NAMES", "const IDENTIFY_PROMPT") + cut("const PHOTO_MAX", "function parseJson");
code = code.replace(/async function callClaudeVision[\s\S]*?\n}\n/, "");
code += "\nexport { bodyworkLines, bodyworkRange, panelsFromRead, cleanPhotos, PHOTO_PROMPT, brokenParts };\n";
const dir = mkdtempSync(join(tmpdir(), "brainph-"));
const file = join(dir, "m.mjs");
writeFileSync(file, stripTypeScriptTypes(code));
const M = await import(file);

const SOP = { bodywork: {
  panelBase: { "Roof": 400, "Boot / tailgate": 350, "Front bumper": 320, "Bonnet": 300, "Door (each)": 300, "Rear bumper": 275,
    "Front quarter panel": 275, "Rear quarter panel": 275, "Trim / moulding": 200, "Sliding door": 300 },
  panelUplift: { "5-seater": 0, "7-seater / SUV": 40, "9-seater van": 80, "Large van": 100 },
  multiPanelDiscount: 0.2, blend: { panel: 50, door: 100 }, scratchPct: 0.9,
  straightening: { shallowMin: 70, badMax: 300 }, vehicleAgeDiscount: { overYears: 10, pct: 0.25 } },
  instantRange: { lowerPct: 10, upperPct: 25 } };

let pass = 0, fail = 0;
const t = (name, ok, extra = "") => { ok ? pass++ : (fail++, console.log("FAIL", name, extra)); };
const near = (a, b) => Math.abs(a - b) < 0.01;

// 1. A clean photo read: rear-quarter scratch + nearside rear door dent
const read1 = { vehicle: { make: "VW", model: "Golf", body_size: "medium", year_guess: 2012 },
  panels: [
    { panel: "rear-bumper", position: "rear", damage: "scuff", blend_likely: false, what_you_see: "scuff on corner", confidence: "high" },
    { panel: "door", position: "nearside rear", damage: "crease", blend_likely: true, replace_likely: false },
  ] };
const p1 = M.panelsFromRead(read1, {});
t("scuff maps to scratch", p1.panels[0].damage === "scratch");
t("crease maps to dent", p1.panels[1].damage === "dent");
t("label carries the side", p1.panels[1].label === "Nearside rear door", p1.panels[1].label);
t("no doubled words", p1.panels[0].label === "Rear bumper", p1.panels[0].label);
t("AI year guess is NOT used for the age discount", p1.year === null);
t("AI body size used when staff gave none", p1.size === "medium");
const l1 = M.bodyworkLines(SOP, p1.panels, p1.size, p1.year);
t("rear bumper scratch = 275 x 0.9 = 247.50", near(l1[0].lo_ex_vat, 247.5) && near(l1[0].hi_ex_vat, 247.5), JSON.stringify(l1[0]));
t("door dent = 300 + £50..£100 dent + £100 old-SOP door blend", near(l1[1].lo_ex_vat, 450) && near(l1[1].hi_ex_vat, 500), JSON.stringify(l1[1]));
t("paint & materials £30 added once", l1.filter((l) => l.panel === "paint").length === 1 && l1.at(-1).lo_ex_vat === 30);
const r1 = M.bodyworkRange(l1, SOP);
t("range floor is the rate card inc VAT", r1.lo === Math.floor((247.5 + 450 + 30) * 1.2 / 5) * 5, JSON.stringify(r1));
t("range top >= floor", r1.hi >= r1.lo);

// 2. Staff year beats AI; over 10 years gets 25% off painting
const p2 = M.panelsFromRead(read1, { year: new Date().getFullYear() - 12, size: "large" });
t("staff size beats AI", p2.size === "large");
const l2 = M.bodyworkLines(SOP, p2.panels, p2.size, p2.year);
t("old SUV bumper scratch = (275+40) x .75 x .9", near(l2[0].lo_ex_vat, 212.63) || near(l2[0].lo_ex_vat, 212.62), String(l2[0].lo_ex_vat));

// 3. Unknown panels / damage fall the safe way
const read3 = { panels: [
  { panel: "headlamp", damage: "crack" },
  { panel: "bonnet", damage: "something odd" },
  { panel: "ROOF", damage: "respray" },
] };
const p3 = M.panelsFromRead(read3, {});
t("non-panel goes to skipped, not priced", p3.panels.length === 2 && p3.skipped.length === 1);
t("unknown damage takes the dearer dent reading", p3.panels[0].damage === "dent");
t("panel key case tolerated", p3.panels[1].panel === "roof");
t("blend unknown stays null (allowed at the top only)", p3.panels[0].blend === null);
const l3 = M.bodyworkLines(SOP, p3.panels, "medium", null);
t("bonnet dent, kind and blend unknown: 300+50 .. 300+100+50", near(l3[0].lo_ex_vat, 350) && near(l3[0].hi_ex_vat, 450), JSON.stringify(l3[0]));

// 4. Multi-panel discount kicks in above 2 panels
const read4 = { panels: ["door", "door", "front-wing"].map((p) => ({ panel: p, damage: "scratch", blend_likely: false })) };
const p4 = M.panelsFromRead(read4, {});
const l4 = M.bodyworkLines(SOP, p4.panels, "medium", null);
t("3 panels get 20% off: door scratch 300 x .8 x .9 = 216", near(l4[0].lo_ex_vat, 216), String(l4[0].lo_ex_vat));

// 5. Junk reads
t("no panels → empty", M.panelsFromRead({}, {}).panels.length === 0);
t("panels capped at 20", M.panelsFromRead({ panels: Array(30).fill({ panel: "door", damage: "dent" }) }, {}).panels.length === 20);

// 6. Photo validation
const ok = { media_type: "image/jpeg", data: "QUJD" };
t("good photo passes", !M.cleanPhotos([ok]).error);
t("data URL prefix stripped", M.cleanPhotos([{ ...ok, data: "data:image/jpeg;base64,QUJD" }]).photos[0].data === "QUJD");
t("no photos refused", !!M.cleanPhotos([]).error);
t("9 photos refused", !!M.cleanPhotos(Array(9).fill(ok)).error);
t("gif refused", !!M.cleanPhotos([{ media_type: "image/gif", data: "QUJD" }]).error);
t("oversize refused", !!M.cleanPhotos([{ media_type: "image/jpeg", data: "A".repeat(2_000_001) }]).error);
t("non-base64 refused", !!M.cleanPhotos([{ media_type: "image/jpeg", data: "<script>" }]).error);

// 7. Prompt guards
const pr = M.PHOTO_PROMPT("Golf", "");
t("prompt forbids pricing", /do NOT price/i.test(pr));
t("prompt forbids PDR", /paintless dent removal/i.test(pr));
t("prompt asks for strip-down checks", /strip_down_checks/.test(pr));

// 8. Broken parts first, then panels (Logan, 1 Dec 2026)
t("prompt checks broken parts before panels", pr.indexOf("BROKEN PARTS AND SHARP EDGES FIRST") > 0 && pr.indexOf("BROKEN PARTS AND SHARP EDGES FIRST") < pr.indexOf("COUNT THE PANELS"));
const bp = M.brokenParts({ broken_parts: [
  { part: "rear light bar", position: "tailgate", what_you_see: "piece missing", sharp_edge: true, action: "replace" },
  { part: "grille", action: "maybe" }, null, "lamp", { part: "" }, { part: "trim", action: "REPAIR" },
] });
t("broken parts: junk dropped", bp.length === 3, JSON.stringify(bp));
t("broken parts: sharp edge kept", bp[0].sharp_edge === true && bp[1].sharp_edge === false);
t("broken parts: unsure action → replace", bp[1].action === "replace");
t("broken parts: repair kept", bp[2].action === "repair");
t("broken parts: price stripped", M.brokenParts({ broken_parts: [{ part: "lamp", what_you_see: "cracked. About £180 new." }] })[0].what_you_see === "cracked.");

// 9. The Kia EV6 FE23 YKC job (1 Dec 2026): flat £250 panels, £50 blends, SUV +£40
const SOP250 = JSON.parse(JSON.stringify(SOP));
for (const k of Object.keys(SOP250.bodywork.panelBase)) SOP250.bodywork.panelBase[k] = 250;
SOP250.bodywork.blend = { panel: 50, door: 50 };
const kia = M.panelsFromRead({ vehicle: { make: "Kia", model: "EV6 GT-Line S", body_size: "medium" }, panels: [
  { panel: "front-bumper", position: "front", damage: "scuff", blend_likely: true },
  { panel: "boot", position: "tailgate", damage: "crease", blend_likely: null },
] }, { year: 2023, vehicle: "Kia Ev6 Gt-Line S" });
t("EV6 priced as an SUV even when the AI says medium", kia.size === "large", kia.size);
const kl = M.bodyworkLines(SOP250, kia.panels, kia.size, kia.year);
t("EV6 front bumper scratch (250+40)x0.9 + one £50 blend = 311", Math.abs(kl[0].lo_ex_vat - 311) < 0.01, JSON.stringify(kl[0]));
t("EV6 tailgate dent 290+50 .. 290+100+50", Math.abs(kl[1].lo_ex_vat - 340) < 0.01 && Math.abs(kl[1].hi_ex_vat - 440) < 0.01, JSON.stringify(kl[1]));

// 10. Logan's bodywork rulebook (1 Dec 2026) — the SOP as it will be once he saves it
const RB = JSON.parse(JSON.stringify(SOP));
Object.assign(RB.bodywork, { scratchPct: 1, multiPanelDiscount: 0, vehicleAgeDiscount: { overYears: 10, pct: 0 }, blend: { panel: 50, door: 50 },
  dent: { min: 50, max: 500, soft: 50, crease: 100 }, trade: { panelOff: 50 }, smallPart: 100, specialPaint: 50, paintPerJob: 30, partFitting: 100, partsMarkup: 0.2 });
for (const k of Object.keys(RB.bodywork.panelBase)) RB.bodywork.panelBase[k] = 250;
for (const k of ["Bonnet", "Roof", "Boot / tailgate", "Rear quarter panel"]) RB.bodywork.panelBase[k] = 300;
RB.bodywork.panelUplift = { "5-seater": 0, "7-seater / SUV": 20, "Small van": 50, "9-seater van": 80, "Large van": 100 };
const sum = (ls) => ls.reduce((a, l) => [a[0] + l.lo_ex_vat, a[1] + l.hi_ex_vat], [0, 0]);
const P = (panel, damage, extra = {}) => ({ panel, damage, blend: false, ...extra });

// the Kia EV6 job: bumper scratches + 2 wing blends, creased tailgate, blend maybe
const ev = M.bodyworkLines(RB, [P("front-bumper", "scuff", { blend: true }), P("front-wing", "scuff", { blend: false }), P("boot", "dent", { dent_kind: "crease", blend: null })].slice(0, 1).concat([P("boot", "dent", { dent_kind: "crease", blend: null })]), "large", 2023);
t("rulebook: EV6 bumper scratch full price £270 + £50 blend", near(ev[0].lo_ex_vat, 320), JSON.stringify(ev[0]));
t("rulebook: EV6 big tailgate dent £320 + £100, +£50 blend at the top", near(ev[1].lo_ex_vat, 420) && near(ev[1].hi_ex_vat, 470), JSON.stringify(ev[1]));
t("rulebook: EV6 total 320+420+30 .. 320+470+30", near(sum(ev)[0], 770) && near(sum(ev)[1], 820), JSON.stringify(sum(ev)));
// no multi-panel / no age discount
const four = M.bodyworkLines(RB, ["door", "door", "front-wing", "rear-bumper"].map((x) => P(x, "respray")), "medium", 2008);
t("rulebook: 4 panels on a 2008 car = 4 x £250 + £30, no discounts", near(sum(four)[0], 1030), JSON.stringify(sum(four)));
// trade
const tr = M.bodyworkLines(RB, [P("door", "respray"), P("bonnet", "respray")], "large", null, { trade: true });
t("rulebook: trade door £200 + £20 SUV", near(tr[0].lo_ex_vat, 220), JSON.stringify(tr[0]));
t("rulebook: trade bonnet £250 + £20 SUV", near(tr[1].lo_ex_vat, 270), JSON.stringify(tr[1]));
// vans
t("rulebook: small van panel £300", near(M.bodyworkLines(RB, [P("door", "respray")], "smallvan", null)[0].lo_ex_vat, 300));
t("rulebook: large van panel £350", near(M.bodyworkLines(RB, [P("door", "respray")], "van", null)[0].lo_ex_vat, 350));
t("rulebook: large van bonnet £400", near(M.bodyworkLines(RB, [P("bonnet", "respray")], "van", null)[0].lo_ex_vat, 400));
t("rulebook: trade small van panel £250", near(M.bodyworkLines(RB, [P("door", "respray")], "smallvan", null, { trade: true })[0].lo_ex_vat, 250));
// pearl, small parts, dents
t("rulebook: pearl +£50 a panel", near(M.bodyworkLines(RB, [P("door", "respray")], "medium", null, { special: true })[0].lo_ex_vat, 300));
t("rulebook: small part (mirror cover / trim) £100, no SUV or pearl extra", near(M.bodyworkLines(RB, [P("trim", "respray")], "large", null, { special: true })[0].lo_ex_vat, 100));
t("rulebook: small dent +£50", near(M.bodyworkLines(RB, [P("door", "dent", { dent_kind: "soft" })], "medium", null)[0].lo_ex_vat, 300));
t("rulebook: big dent +£100", near(M.bodyworkLines(RB, [P("door", "dent", { dent_kind: "crease" })], "medium", null)[0].lo_ex_vat, 350));
t("rulebook: unknown dent £300..£350", (() => { const l = M.bodyworkLines(RB, [P("door", "dent")], "medium", null)[0]; return near(l.lo_ex_vat, 300) && near(l.hi_ex_vat, 350); })());
t("rulebook: door blend £50", near(M.bodyworkLines(RB, [P("door", "respray", { blend: true })], "medium", null)[0].lo_ex_vat, 300));
t("rulebook: no paint line when nothing painted", M.bodyworkLines(RB, [P("headlamp", "crack")], "medium", null).every((l) => l.panel !== "paint"));
// small vans recognised by name
const sv = M.panelsFromRead({ vehicle: { make: "Ford", model: "Transit Connect" }, panels: [P("door", "respray")] }, { vehicle: "Ford Transit Connect" });
t("Transit Connect is a small van", sv.size === "smallvan", sv.size);
const lv = M.panelsFromRead({ vehicle: { make: "VW", model: "Crafter" }, panels: [] }, { vehicle: "VW Crafter" });
t("Crafter is a large van", lv.size === "van", lv.size);
const dk = M.panelsFromRead({ panels: [{ panel: "door", damage: "dent", dent_kind: "CREASE" }, { panel: "bonnet", damage: "dent", dent_kind: "huge" }] }, {});
t("dent kind kept, junk dropped", dk.panels[0].dent_kind === "crease" && dk.panels[1].dent_kind === undefined);

const tw = M.panelsFromRead({ panels: [{ panel: "front-bumper", damage: "scuff", blend_likely: true, blends: 2 }, { panel: "door", damage: "scuff", blend_likely: true, blends: 99 }] }, {});
const twl = M.bodyworkLines(RB, tw.panels, "large", null);
t("rulebook: bumper blended into both wings = £270 + 2 x £50", near(twl[0].lo_ex_vat, 370), JSON.stringify(twl[0]));
t("blends capped at 4", tw.panels[1].blends === 4);

// 11. The Mercedes C-Class sideswipe (1 Dec 2026): blends into panels being painted anyway are not charged
const merc = M.panelsFromRead({ vehicle: { make: "Mercedes-Benz", model: "C-Class" }, panels: [
  { panel: "front-wing", position: "nearside", damage: "scratch", blend_likely: true, blend_into: ["front-bumper"] },
  { panel: "door", position: "nearside front", damage: "dent", dent_kind: "crease", blend_likely: true, blend_into: ["front-wing", "door"] },
  { panel: "door", position: "nearside rear", damage: "scratch", blend_likely: true, blend_into: ["door", "rear-quarter"] },
  { panel: "rear-quarter", position: "nearside", damage: "scratch", blend_likely: true, blend_into: ["rear-bumper"] },
] }, { vehicle: "Mercedes-Benz C-Class" });
const ml = M.bodyworkLines(RB, merc.panels, merc.size, null);
t("merc: front wing blends into the bumper (not painted) = £250 + £50", near(ml[0].lo_ex_vat, 300), JSON.stringify(ml[0]));
t("merc: front door's neighbours are both painted → no blend", near(ml[1].lo_ex_vat, 350) && near(ml[1].hi_ex_vat, 350), JSON.stringify(ml[1]));
t("merc: rear door blend into door dropped, but not into... rear quarter is painted too → no blend", near(ml[2].lo_ex_vat, 250), JSON.stringify(ml[2]));
t("merc: rear quarter £300 + blend into rear bumper", near(ml[3].lo_ex_vat, 350), JSON.stringify(ml[3]));
t("merc: working says where the blend goes", /into front bumper/.test(ml[0].working), ml[0].working);
t("merc: total 300+350+250+350+30 = £1,280 ex VAT", near(sum(ml)[0], 1280), JSON.stringify(sum(ml)));
const old = M.panelsFromRead({ panels: [{ panel: "door", damage: "scratch", blend_likely: true, blends: 2 }] }, {});
t("older answers without blend_into still work", near(M.bodyworkLines(RB, old.panels, "medium", null)[0].lo_ex_vat, 350));

t("prompt: photos are far + close + angle of the same damage", /usually the SAME panel/.test(pr) && /count FEWER panels/.test(pr));

// 12. Logan's real quote for this car (KM24, 1 Dec): rear wing small dent + paint, rear bumper respray, blend into rear door
const real = M.bodyworkLines(RB, [{ panel: "rear-quarter", damage: "dent", dent_kind: "soft", blend: true }, { panel: "rear-bumper", damage: "respray", blend: false }], "medium", null);
t("real quote: rear wing £300 + £50 small dent + £50 blend", near(real[0].lo_ex_vat, 400), JSON.stringify(real[0]));
t("real quote: rear bumper £250", near(real[1].lo_ex_vat, 250));
t("real quote: total £680 ex VAT (Logan said £650 with a £100 blend and the dent in the wing price)", near(sum(real)[0], 680), JSON.stringify(sum(real)));

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
