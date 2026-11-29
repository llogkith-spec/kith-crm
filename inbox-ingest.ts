// =============================================================================
// KITH INBOX INGEST — the single door for leads from every channel
// =============================================================================
// Every platform (website, WhatsApp, IG, FB, email, phone, BMG, GBP, etc.)
// POSTs to this endpoint. It:
//   1. Normalises the payload to the shape kith-inbox.html expects
//   2. Looks for a recent matching lead to avoid duplicates
//   3. Creates a new lead or appends the incoming message to the existing one
//   4. Writes the __leads__ row with optimistic-concurrency retry
//   5. Returns the lead_id + the normalised lead so the caller can confirm
//
// 29 Nov 2026 — ONE INBOX. Every way an enquiry reaches KITH now comes through
// here, including the ones staff type in (intake form, + New Job, the Google
// Form import) and the website quote that also writes its own CRM job. Extra
// fields it now keeps:
//   source_detail  where exactly it came from ("Facebook lead form", "Walk-in")
//   context        small object of extra facts (page, utm, accident answers…)
//   intent / confirmation_text / context_hints   from the website quote
//   job_id         the CRM job this enquiry already became (website quote,
//                  intake form). taken_in:true means staff already dealt with
//                  it, so it is filed straight away as "In the CRM".
// A message from someone whose recent lead was already sent to the CRM starts
// a NEW lead marked as a returning customer, instead of vanishing into the
// old one. no_auto:true (taken in, or moved from the old inbox) stores
// lead.noAuto: no automatic replies, AI adviser, triage or staff pings.
//
// Triage + range + staff pings are left to kith-inbox.html's background logic
// (fires on the next inbox view — usually within seconds). A later
// round will add an inline=true flag that calls triage + brain synchronously
// so a website form can show the price range right on the page.
//
// Deploy: supabase functions deploy inbox-ingest
// =============================================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const INGEST_VERSION = 2;   // 2 = keeps job links, taken_in, source_detail and context

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-caller",
};

// Channels we recognise. Anything else becomes 'other'.
const CHANNELS = new Set([
  "website","whatsapp","instagram","facebook","tiktok",
  "email","phone","bmg","gbp","sms","walkin","other"
]);
const ALIASES: Record<string, string> = { webform: "website", web: "website", "walk-in": "walkin", walk_in: "walkin",
  call: "phone", "phone call": "phone", google: "gbp", bookmygarage: "bmg", text: "sms", fb: "facebook", ig: "instagram" };

function normaliseReg(s: string) {
  return String(s || "").toUpperCase().replace(/\s+/g, "").trim();
}
function cleanPhone(s: string) {
  if (!s) return "";
  const d = String(s).replace(/[^\d+]/g, "");
  if (!d) return "";
  if (d.startsWith("+")) return d;
  if (d.startsWith("00")) return "+" + d.slice(2);
  if (d.startsWith("07") && d.length === 11) return "+44" + d.slice(1);
  if (d.startsWith("447")) return "+" + d;
  return d.startsWith("+") ? d : d;
}
function now() { return new Date(); }
function ts(d?: Date) { return (d || now()).toISOString(); }
function fmtRelative(d: Date) {
  const diff = Math.round((Date.now() - d.getTime()) / 60000);
  if (diff < 1) return "just now";
  if (diff < 60) return diff + "m ago";
  if (diff < 1440) return Math.round(diff / 60) + "h ago";
  return Math.round(diff / 1440) + "d ago";
}
function newLeadId() {
  // Match the "LD<ms>" shape kith-bot's makeLead() uses, plus a short random
  // suffix so two ingests in the same millisecond don't collide.
  return "LD" + Date.now() + Math.random().toString(36).slice(2, 5);
}

// Is a lead a plausible match for the incoming message? Same phone, email or
// handle, and under 48 hours old.
function isMatch(lead: any, b: any) {
  if (!lead) return false;
  const ageMs = Date.now() - (lead.t || 0);
  if (ageMs > 48 * 3600 * 1000) return false;
  const ph = cleanPhone(lead.phone || "");
  const bp = cleanPhone(b.sender_phone || "");
  if (ph && bp && ph === bp) return true;
  const em = String(lead.email || "").toLowerCase();
  const be = String(b.sender_email || "").toLowerCase();
  if (em && be && em === be) return true;
  const h1 = String(lead.handle || "").toLowerCase();
  const h2 = String(b.sender_handle || "").toLowerCase();
  if (h1 && h2 && h1 === h2) return true;
  return false;
}

// Small, safe copy of the extra facts a caller sends (never huge, never functions)
function extras(b: any) {
  const out: any = {};
  const pick = (k: string, n: number) => { if (b[k] != null && b[k] !== "") out[k] = typeof b[k] === "string" ? b[k].slice(0, n) : b[k]; };
  pick("intent", 60); pick("confirmation_text", 1500); pick("subject", 300);
  if (b.context_hints && typeof b.context_hints === "object") out.context_hints = b.context_hints;
  else if (typeof b.context_hints === "string" && b.context_hints) out.context_hints = b.context_hints.slice(0, 1500);
  if (b.context && typeof b.context === "object") out.context = b.context;
  const j = JSON.stringify(out);
  return j.length > 6000 ? { note: "extra details too long to keep", subject: out.subject } : out;
}
function applyLinks(lead: any, b: any) {
  const jobId = String(b.job_id || "").slice(0, 80);
  if (jobId) {
    // staff taking it in decides which job it is; otherwise keep the first link
    lead.jobId = b.taken_in ? jobId : (lead.jobId || jobId);
    lead.jobIds = Array.from(new Set([...(lead.jobIds || []), jobId])).slice(-10);
    lead.linkedJob = true;                       // the job exists already: inbox shows "Open in CRM", never "Send to the CRM"
    if (b.taken_in) { lead.state = "job"; lead.jobBy = String(b.taken_by || lead.jobBy || "intake").slice(0, 60); lead.jobAt = lead.jobAt || Date.now(); }
  }
  // Staff already dealt with it (taken in), or it came over from the old inbox:
  // no automatic replies, no AI adviser, no triage, no staff pings.
  if (b.taken_in || b.no_auto) lead.noAuto = true;
  else if (String(b.message_text || "").trim()) lead.noAuto = false;   // the customer has written again: handle it normally
  const sd = String(b.source_detail || "").slice(0, 120);
  if (sd && !lead.sourceDetail) lead.sourceDetail = sd;
  if (b.intent === "booking_confirmation") lead.booked = String(b.confirmation_text || "Booked on the website").slice(0, 600);
  const x = extras(b);
  if (Object.keys(x).length) lead.extra = Object.assign({}, lead.extra || {}, x);
  if (b.urgent === true || (b.context && b.context.priority === "urgent")) lead.urgent = true;
  return lead;
}

function mergeLead(lead: any, b: any, channel: string, msgAt: Date): any {
  const merged = { ...lead };
  merged.name    = merged.name    || String(b.sender_name  || "").trim();
  merged.phone   = merged.phone   || cleanPhone(b.sender_phone || "");
  merged.email   = merged.email   || String(b.sender_email || "").trim();
  merged.handle  = merged.handle  || String(b.sender_handle|| "").trim();
  if (!merged.reg && b.reg)   merged.reg   = normaliseReg(b.reg);
  if (!merged.year && b.year) merged.year  = Number(b.year) || null;
  if (!merged.make && b.make) merged.make  = String(b.make);
  if (!merged.model && b.model) merged.model = String(b.model);
  const text = String(b.message_text || "").trim();
  const last = (merged.messages || []).slice(-1)[0];
  if (text && !(last && last.dir === "in" && last.text === text)) {   // the same words twice (e.g. details then booking) are kept once
    if (!merged.what) merged.what = text;
    merged.messages = (merged.messages || []).concat([{
      dir: "in", channel, at: fmtRelative(msgAt),
      t: msgAt.getTime(), text, via: String(b.source_detail || "").slice(0, 120) || undefined,
    }]);
    if (merged.messages.length > 100) merged.messages = merged.messages.slice(-100);
  }
  merged.t  = Math.max(merged.t || 0, msgAt.getTime());
  merged.at = fmtRelative(msgAt);
  // Force a re-triage by clearing the text_hash — kith-inbox.html picks it up
  if (merged.triage && text) merged.triage = Object.assign({}, merged.triage, { text_hash: undefined });
  return applyLinks(merged, b);
}

function newLead(b: any, channel: string, msgAt: Date) {
  const text  = String(b.message_text || "").trim();
  const phone = cleanPhone(b.sender_phone || "");
  const email = String(b.sender_email || "").trim();
  const handle = String(b.sender_handle || "").trim() || phone || email || "";
  // Shape matches kith-bot.js's makeLead() so kith-inbox.html treats it the
  // same as any manually-entered lead.
  return applyLinks({
    id: newLeadId(),
    channel,
    handle,
    name:  String(b.sender_name || "").trim(),
    phone, email,
    reg:   b.reg ? normaliseReg(b.reg) : "",
    year:  b.year  ? Number(b.year) || null : null,
    make:  b.make  ? String(b.make)  : "",
    model: b.model ? String(b.model) : "",
    what:  text,
    state: "new",   // leadState() will recompute on the client
    jobId: "",
    notes: "",
    by:    "ingest/" + channel,
    at:    fmtRelative(msgAt),
    t:     msgAt.getTime(),
    source: channel,
    messages: text ? [{
      dir: "in", channel, at: fmtRelative(msgAt), t: msgAt.getTime(), text,
      via: String(b.source_detail || "").slice(0, 120) || undefined,
    }] : [],
  }, b);
}

// Compare-and-swap write to the __leads__ row.
async function upsertLead(b: any, channel: string, msgAt: Date) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { data: rows, error: readErr } = await sb
      .from("jobs").select("data,updated_at").eq("id", "__leads__").limit(1);
    if (readErr) throw new Error("read __leads__ failed: " + readErr.message);

    const existing = (rows && rows[0]) || null;
    const data = (existing && existing.data) || { leads: [] };
    const leads: any[] = Array.isArray(data.leads) ? data.leads.slice() : [];

    // The same CRM job reported twice (website details, then booking) is one lead
    const jobIdIn = String(b.job_id || "");
    let matchIdx = jobIdIn ? leads.findIndex((l) => l && l.jobId === jobIdIn) : -1;
    if (matchIdx < 0) matchIdx = leads.findIndex((l) => isMatch(l, b));
    let lead: any;
    let created = false;
    const old = matchIdx >= 0 ? leads[matchIdx] : null;
    // Already sent to the CRM and this is NOT about that same job: a fresh lead,
    // marked as a returning customer, so it can't vanish into the closed one.
    // Not when the AI adviser handed it over (it waits for staff on that lead),
    // not for "Not a job" senders (they stay put aside), and not for a second
    // job typed in on the same visit (it joins the first).
    const sameJob = !!(jobIdIn && old && (old.jobIds || [old.jobId]).includes(jobIdIn));
    const startNew = old && old.state === "job" && !sameJob &&
      !(old.agent && old.agent.handedOverAt) && !(b.taken_in && old.noAuto);
    if (startNew) {
      lead = newLead(b, channel, msgAt);
      if (old.jobId) lead.returningJobId = old.jobId;
      const hist = (old.messages || []).slice(-6).map((m: any) => ({ ...m, earlier: true }));
      if (hist.length) lead.messages = hist.concat(lead.messages || []);
      leads.unshift(lead);
      created = true;
    } else if (matchIdx >= 0) {
      lead = mergeLead(leads[matchIdx], b, channel, msgAt);
      leads[matchIdx] = lead;
    } else {
      lead = newLead(b, channel, msgAt);
      leads.unshift(lead);
      created = true;
    }

    const newData = { ...data, leads };
    const newStamp = new Date().toISOString();

    let writeRes;
    if (!existing) {
      // No row yet — INSERT
      writeRes = await sb
        .from("jobs")
        .insert({ id: "__leads__", data: newData, updated_at: newStamp });
    } else {
      // PATCH only if updated_at hasn't changed since we read
      const cond = sb.from("jobs").update({ data: newData, updated_at: newStamp }).eq("id", "__leads__");
      writeRes = await (existing.updated_at == null ? cond.is("updated_at", null) : cond.eq("updated_at", existing.updated_at));
    }
    if (!writeRes.error) {
      // Supabase .update does not surface "0 rows matched" as an error — read back to verify
      const { data: back } = await sb.from("jobs").select("updated_at").eq("id", "__leads__").limit(1);
      if (back && back[0] && back[0].updated_at === newStamp) {
        return { lead, created };
      }
      // Stamp didn't take — someone else saved in between, retry
    } else {
      // On a hard error, bail
      throw new Error("write __leads__ failed: " + writeRes.error.message);
    }
    await new Promise(r => setTimeout(r, 150 * (attempt + 1)));
  }
  throw new Error("Too many writers on __leads__ — try again");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // Anyone with the public key can call this, so keep requests small.
  const len = Number(req.headers.get("content-length") || 0);
  if (len > 24000) return json({ error: "too large" }, 413);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "invalid JSON" }, 400); }
  if (!body || typeof body !== "object") return json({ error: "invalid JSON" }, 400);
  // Callers that log jobs already taken in check this first: an older deploy
  // would treat them as brand-new enquiries and message the customer.
  if (body.ping === true) return json({ ok: true, version: INGEST_VERSION });
  // long fields are cut, not rejected, so a real customer's message still lands
  const cap = (v: unknown, n: number) => String(v ?? "").slice(0, n);
  for (const k of ["sender_name", "sender_phone", "sender_email", "sender_handle", "reg", "channel", "wa_message_id", "received_at", "source_detail", "job_id", "taken_by", "intent"]) {
    if (body[k] != null) body[k] = cap(body[k], 200);
  }
  if (body.message_text != null) body.message_text = cap(body.message_text, 4000);

  const rawChannel = String(body.channel || "").toLowerCase().trim();
  const aliased = ALIASES[rawChannel] || rawChannel;
  const channel = CHANNELS.has(aliased) ? aliased : "other";
  const text = String(body.message_text || "").trim();
  if (!text && !body.sender_name && !body.sender_phone && !body.sender_email) {
    return json({ error: "need at least a message, name, phone, or email" }, 400);
  }

  const msgAt = body.received_at ? new Date(body.received_at) : now();

  try {
    const { lead, created } = await upsertLead(body, channel, msgAt);
    // 22 Nov 2026: the reply no longer carries the lead's name, phone, email,
    // reg and request, or whether this person already had a lead: anyone could
    // post a phone number and read back who it belonged to. The callers only
    // use ok and lead_id.
    void created;
    return json({ ok: true, lead_id: lead.id, channel });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    headers: { ...CORS, "Content-Type": "application/json" },
    status,
  });
}
