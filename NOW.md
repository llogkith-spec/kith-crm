# NOW — where KITH systems stand (shared by every Claude chat)

Read this first. Update it when you finish. Newest first. No customer details (public repo).

## Waiting on Logan (manual steps Claude can't do)
- [ ] **Apps Script — paste and redeploy.** In the Apps Script project paste the latest
      `kith-relay.gs`, `kith-autopilot.gs` and `kith-manager.gs` from this repo, Save, then
      Deploy → Manage deployments → ✏ → Version: New version → Deploy (same /exec address).
      Fixes: WhatsApp photos not saving (old relay drops them — 40+ lost on 1 Dec),
      every WhatsApp customer going into the CRM, Joseph/Aisha answering properly.
      Check: CRM ⚙ Settings → Channels → Test the connection → "Customer photos saved" green;
      the red banner in KITH Chats goes.
- [ ] **Apps Script → Project Settings → Script properties → add `ANTHROPIC_API_KEY`**
      (same key Sarah uses in Supabase). Without it Joseph and Aisha only use fixed rules.
- [ ] **Joseph & Aisha page → "Waiting for Logan" tab:** clear the waiting items; and add
      mobile numbers to the 4 jobs Joseph lists as "no mobile number".
- [ ] **Supabase:** paste the updated `adviser.ts` (Sarah) if not done yet (from the
      Joseph/Aisha chat).

## Decisions (standing rules)
- 1 Dec: **Percentage discounts over 5% are bodywork only** (the 30% offer). The CRM now
  only takes them off bodywork lines. A % discount Logan approves on a mechanical job is
  marked `approvedBy` and kept.
- 1 Dec: **Sarah never says she's a real person.** She says she's KITH's assistant and a
  named adviser (Logan or Elvis) follows up. Logan / staff speak as themselves.
- 1 Dec: **Every WhatsApp customer Sarah hands to sales (adviser/estimator) becomes a CRM
  job**, even with no reg (flagged "get the reg"). Parts/accounts/director handovers and
  staff numbers never make jobs. (autopilot, needs the Apps Script paste)
- 1 Dec: **No book-in offer for account customers** (B2B / trade / fleet / insurance /
  warranty). Retail book-in offer: £50 off, £20 off servicing, off the final bill.
- 1 Dec: **Bookings follow the CRM**: price on the job → book on the calendar → booking
  confirmation + T&Cs (with the price) sent. Never confirm a booking with no price.
- 1 Dec: "No answer" on a call → Sarah WhatsApps "we tried to call you" straight away.

## Done today (1 Dec 2026)
- KITH Chats (`kith-chats.html`): 📞 Log call / notes (spoke / no answer / messaged / note,
  written to the CRM job), sales script beside it (price from the job, offer, objections),
  "Not contacted" tab, "→ Put in CRM" / "Not a job", photos onto the job's Customer Photos,
  red banner when photos aren't being saved. Intake-form copies and staff numbers
  (chats with Joseph/Aisha) are no longer shown as chats.
- Joseph & Aisha (`kith-manager.gs`): AI replies (needs the API key), a question sent
  after a chase isn't swallowed as the answer, "Hi Aisha, …" counts as talking to her.
- Relay reports version 6 / media; CRM Channels test shows "Customer photos saved".
- Pricing (other chats): v26.5–v26.9 bulbs £20 fixed, rockers 4h, TechMan retired (v26.8),
  insurer-layout estimates/invoices.

## Which chat does what (so requests go to one place)
- **KITH Chats / inbox / Sarah's chat handling** — "KITH Chats" chat
- **Joseph & Aisha (manager bot)** — "Workshop manager AI bot" chat
- **Pricing brain / SOP / photo pricing** — "Uploading photos for pricing" chat
