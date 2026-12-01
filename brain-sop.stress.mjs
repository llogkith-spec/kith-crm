// brain-photos.stress.mjs — stress test of the Brain's photo path, end to end.
// Loads the REAL brain.ts with a fake Deno, a fake Supabase and a fake Anthropic,
// then fires good, broken and hostile requests at the handler.
// Run: node brain-photos.stress.mjs
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";

const SOP = { bodywork: {
  panelBase: { "Roof": 400, "Boot / tailgate": 350, "Front bumper": 320, "Bonnet": 300, "Door (each)": 300, "Rear bumper": 275,
    "Front quarter panel": 275, "Rear quarter panel": 275, "Trim / moulding": 200, "Sliding door": 300 },
  panelUplift: { "5-seater": 0, "7-seater / SUV": 40, "9-seater van": 80, "Large van": 100 },
  multiPanelDiscount: 0.2, blend: { panel: 50, door: 100 }, scratchPct: 0.9,
  straightening: { shallowMin: 70, badMax: 300 }, vehicleAgeDiscount: { overYears: 10, pct: 0.25 } },
  instantRange: { lowerPct: 10, upperPct: 25 }, customers: { retail: { kind: "kith", tiers: ["LOW", "TOP"] } }, rates: { LOW: 50, TOP: 70, BODY: 90 } };

// ---- fakes ----
const W = globalThis;
W.__state = { aiReply: "{}", aiStatus: 200, aiStop: "end_turn", aiCalls: 0, aiBodies: [], logs: [], logFail: false, sopFail: false };
W.__sb = {
  from(t) {
    return {
      select() { return this; }, eq() { return this; }, limit() { return Promise.resolve({ data: [] }); },
      single() { return Promise.resolve(W.__state.sopFail ? { data: null, error: { message: "down" } } : { data: { data: SOP, version: 9 } }); },
      insert(row) { if (W.__state.logFail) return Promise.reject(new Error("db down")); W.__state.logs.push(row); return Promise.resolve({}); },
    };
  },
};
W.Deno = { env: { get: (k) => ({ ANTHROPIC_API_KEY: "k", SUPABASE_URL: "u", SUPABASE_SERVICE_ROLE_KEY: "s" }[k]) }, serve: (h) => { W.__handler = h; } };
W.fetch = async (url, init) => {
  if (!String(url).includes("anthropic")) throw new Error("unexpected fetch " + url);
  W.__state.aiCalls++; W.__state.aiBodies.push(JSON.parse(init.body));
  const s = W.__state;
  return { ok: s.aiStatus === 200, status: s.aiStatus, json: async () => ({ stop_reason: s.aiStop, content: [{ type: "text", text: typeof s.aiReply === "function" ? s.aiReply() : s.aiReply }] }) };
};

let src = readFileSync(new URL("./brain.ts", import.meta.url), "utf8");
src = src.replace(/^import .*$/gm, "").replace("createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)", "globalThis.__sb");
const dir = mkdtempSync(join(tmpdir(), "brainst-"));
writeFileSync(join(dir, "b.mjs"), stripTypeScriptTypes(src));
await import(join(dir, "b.mjs"));
const H = W.__handler;

// ---- helpers ----
const JPG = "/9j/4AAQSkZJRgABAQ" + "A".repeat(2000);
const photo = { media_type: "image/jpeg", data: JPG };
async function call(body, { caller = "sop-editor", raw, len } = {}) {
  const text = raw ?? JSON.stringify(body);
  const headers = new Map([["content-length", String(len ?? Buffer.byteLength(text))], ["x-caller", caller]]);
  const req = { method: "POST", headers: { get: (k) => headers.get(k.toLowerCase()) ?? null }, json: async () => JSON.parse(text) };
  const res = await H(req);
  return { status: res.status, body: JSON.parse(await res.text()) };
}
const reset = (reply) => Object.assign(W.__state, { aiReply: reply, aiStatus: 200, aiStop: "end_turn", aiCalls: 0, aiBodies: [], logs: [], logFail: false, sopFail: false });
const good = (extra = {}) => JSON.stringify({ vehicle: { make: "VW", model: "Golf", body_size: "medium" },
  panels: [{ panel: "rear-bumper", position: "rear", damage: "scuff", blend_likely: false }], strip_down_checks: ["sensors"], confidence: "high", ...extra });
const MONEY = /£\s?\d|\d+\s?(gbp|pounds)\b/i;

let pass = 0, fail = 0; const fails = [];
const t = (name, ok, extra = "") => { ok ? pass++ : (fail++, fails.push(name + (extra ? " → " + extra : ""))); };
async function scenario(name, fn) { try { await fn(); } catch (e) { fail++; fails.push(name + " → THREW " + e.message); } }


const edits = (e, extra = {}) => JSON.stringify({ edits: e, questions: [], not_possible: [], summary: "test", ...extra });
const ask = (reply, instruction = "bonnets 300 + VAT", opts) => { reset(reply); return call({ sop_change: { instruction } }, opts); };

await scenario("good edits", async () => {
  const r = await ask(edits([
    { path: ["bodywork", "panelBase", "Roof"], new: 300, why: "roof 300" },
    { path: ["bodywork", "panelBase", "Door (each)"], new: 250, why: "doors 250" },
    { path: ["bodywork", "panelUplift", "7-seater / SUV"], new: 20, why: "SUV 270" },
    { path: ["bodywork", "blend", "door"], new: "50", why: "blends 50" },
  ]));
  t("200 + kind", r.status === 200 && r.body.kind === "sop_change", JSON.stringify(r.body).slice(0, 200));
  t("never saves", r.body.saved === false);
  t("base_version returned", r.body.base_version === 9);
  t("4 changes kept", r.body.changes.length === 4, JSON.stringify(r.body.changes));
  t("old values from the live SOP", r.body.changes[0].old === 400 && r.body.changes[1].old === 300 && r.body.changes[3].old === 100);
  t("text number '50' becomes 50", r.body.changes[3].new === 50);
  t("SOP got to the AI", /"panelBase"/.test(W.__state.aiBodies[0].messages[0].content));
  t("nothing written to the DB", W.__state.logs.length === 0);
});
await scenario("no-op dropped", async () => {
  const r = await ask(edits([{ path: ["bodywork", "panelBase", "Bonnet"], new: 300 }]));
  t("same value → no change", r.body.changes.length === 0);
});
await scenario("bad paths", async () => {
  const r = await ask(edits([
    { path: ["bodywork", "panelBase", "Spoiler"], new: 100 },                   // not there, not new_item
    { path: ["__proto__", "polluted"], new: 1 },
    { path: ["bodywork", "constructor", "x"], new: 1 },
    { path: ["bodywork", "panelBase"], new: 250 },                              // a group
    { path: ["nope", "nope", "nope"], new: 1 },
    { path: "bodywork.panelBase.Bonnet", new: 1 },                              // not a list
    { path: [], new: 1 }, null, 5,
    { path: ["a", "b", "c", "d", "e", "f", "g"], new: 1 },
  ]));
  t("all refused", r.body.changes.length === 0, JSON.stringify(r.body.changes));
  t("each one explained", r.body.rejected.length === 10, JSON.stringify(r.body.rejected));
  t("no prototype pollution", ({}).polluted === undefined);
});
await scenario("bad values", async () => {
  const r = await ask(edits([
    { path: ["bodywork", "panelBase", "Bonnet"], new: -50 },
    { path: ["bodywork", "panelBase", "Roof"], new: "lots" },
    { path: ["bodywork", "panelBase", "Door (each)"], new: 1e9 },
    { path: ["bodywork", "panelBase", "Rear bumper"], new: null },
    { path: ["bodywork", "panelBase", "Front bumper"], new: { a: 1 } },
    { path: ["bodywork", "scratchPct"], new: NaN },
  ]));
  t("bad values refused", r.body.changes.length === 0 && r.body.rejected.length === 6, JSON.stringify(r.body));
});
await scenario("big change flagged", async () => {
  const r = await ask(edits([{ path: ["bodywork", "panelBase", "Roof"], new: 4000 }, { path: ["bodywork", "panelBase", "Bonnet"], new: 50 }]));
  t("10x flagged", /big change/.test(r.body.changes[0].warning) && /big change/.test(r.body.changes[1].warning));
});
await scenario("new item", async () => {
  const r = await ask(edits([
    { path: ["bodywork", "panelBase", "Spoiler"], new: 150, new_item: true },
    { path: ["bodywork", "brandNewGroup"], new: 5, new_item: true },           // bodywork is not a price list
    { path: ["bodywork", "panelBase", "Tailgate glass"], new: "x", new_item: true },
  ]));
  t("new price inside a price list allowed", r.body.changes.length === 1 && r.body.changes[0].old === null && r.body.changes[0].new_item === true, JSON.stringify(r.body));
  t("new group / bad value refused", r.body.rejected.length === 2);
});
await scenario("duplicates", async () => {
  const r = await ask(edits([{ path: ["bodywork", "panelBase", "Roof"], new: 250 }, { path: ["bodywork", "panelBase", "Roof"], new: 260 }]));
  t("one change per setting", r.body.changes.length === 1 && r.body.changes[0].new === 250);
});
await scenario("questions + not possible + money stripped", async () => {
  const r = await ask(edits([], { questions: ["Is that inc or ex VAT?", null, 5], not_possible: ["There's no setting for colour-coded bumpers"], summary: "x" }));
  t("questions passed through, junk dropped", r.body.questions.length === 2 && r.body.not_possible.length === 1, JSON.stringify(r.body));
});
await scenario("chatty AI", async () => {
  const r = await ask("Sure! " + edits([{ path: ["bodywork", "panelBase", "Roof"], new: 250 }]) + " Hope that helps.");
  t("JSON found inside chat", r.status === 200 && r.body.changes.length === 1);
});
await scenario("AI fails", async () => {
  reset("I can't do that"); const r = await call({ sop_change: { instruction: "x" } });
  t("no JSON → clean 502", r.status === 502);
  reset(edits([])); W.__state.aiStatus = 529; const r2 = await call({ sop_change: { instruction: "x" } });
  t("AI down → clean 502", r2.status === 502);
});
await scenario("who may ask", async () => {
  for (const c of ["photo-desk", "website", "", "crm"]) { const r = await ask(edits([]), "x", { caller: c }); t(`caller "${c}" refused`, r.status === 403 && W.__state.aiCalls === 0); }
  const r = await ask(edits([]), "x", { caller: "autopilot" }); t("Joseph (autopilot) allowed", r.status === 200);
});
await scenario("empty", async () => {
  reset(edits([])); const r = await call({ sop_change: { instruction: "   " } });
  t("nothing said → 400, no AI", r.status === 400 && W.__state.aiCalls === 0);
});
await scenario("screenshot", async () => {
  reset(edits([{ path: ["bodywork", "panelBase", "Roof"], new: 250 }]));
  const r = await call({ sop_change: { instruction: "", images: [photo] } });
  t("screenshot alone works, sent as an image", r.status === 200 && W.__state.aiBodies[0].messages[0].content[0].type === "image");
  reset(edits([])); const r2 = await call({ sop_change: { instruction: "x", images: [{ media_type: "image/gif", data: "QUJD" }] } });
  t("bad screenshot refused before AI", r2.status === 400 && W.__state.aiCalls === 0);
  reset(edits([])); const r3 = await call({ sop_change: { instruction: "x".repeat(25000) } });
  t("huge text without screenshot capped", r3.status === 413);
});
await scenario("photo path untouched", async () => {
  reset(JSON.stringify({ panels: [{ panel: "door", damage: "dent", blend_likely: false }] }));
  const r = await call({ photos: [photo] }, { caller: "photo-desk" });
  t("photo quotes still work", r.status === 200 && r.body.kind === "bodywork_photos");
});

console.log(`${pass} passed, ${fail} failed`);
for (const f of fails) console.log("  FAIL", f);
if (fail) process.exit(1);
