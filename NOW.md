# NOW — where KITH systems stand (shared by every Claude chat)

Read this first. Update it when you finish. Newest first. No customer details (public repo).

## Waiting on Logan (manual steps Claude can't do)
- [ ] **KITH Chats:** press "🤝 Trade contact" on the Wallington Cars manager's chat (and any other trade contacts).
- [ ] **Paste the latest `kith-autopilot.gs`** (Raw: https://github.com/llogkith-spec/kith-crm/blob/main/kith-autopilot.gs)
      into the Apps Script file **kith-autopilot.gs** (line 1 must say AUTOPILOT), Save — Sarah stops when
      someone types on the phone, and trade contacts get no automatic messages. Works once the relay v7 steps below are done too.
- [ ] **Messages you type on the KITH WhatsApp app → KITH Chats** (2 steps):
      1. Paste the latest `kith-relay.gs` (Raw: https://github.com/llogkith-spec/kith-crm/blob/main/kith-relay.gs)
         into the Apps Script file **KITH WhatsApp relay.gs**, Save, then Deploy → Manage deployments → ✏ → New version → Deploy.
      2. developers.facebook.com → your app → WhatsApp → Configuration → Webhook fields → **Subscribe `smb_message_echoes`**.
      Check: reply to a customer from the phone → it shows in KITH Chats within a minute.
- [ ] **Paste the latest `kith-manager.gs`** (Raw: https://github.com/llogkith-spec/kith-crm/blob/main/kith-manager.gs)
      into the Apps Script file **kith-manager.gs** (check line 1 says MANAGER, not RELAY), Save.
      Gives: one job at a time per person + what the job is in every chase.
- [ ] **Joseph & Aisha page → "Waiting for Logan" tab:** clear the waiting items; and add
      mobile numbers to the 4 jobs Joseph lists as "no mobile number".
- [ ] **Supabase:** paste the latest `adviser.ts` (Raw: https://github.com/llogkith-spec/kith-crm/blob/main/adviser.ts)
      into Edge Functions → adviser → Code, Deploy. Gives: warranty wording + Sarah never turns away
      suspension (or anything not on her "don't do" list).

- [ ] **Meta → WhatsApp Manager → Message templates → `kith_staff_alert`:** add an
      **English (UK)** language version with the same wording (Meta error #132001 "Template
      name does not exist in the translation" — the relay sends `en_GB`). Until then staff
      only get Joseph's messages if they messaged the KITH number in the last 24 h.
- [ ] **Paul, Ali, Elvis:** each send any WhatsApp to the KITH number (opens their window),
      and refresh the CRM page so it shows them as logged in.

- [ ] **Export from TechMan before access ends** (CSV/Excel): customers, vehicles, every
      invoice (no., date, reg, net, VAT, total, paid), outstanding invoices one line each,
      job history. Send to the "Pricing/CRM" chat to import.
- [ ] **Bulb re-pricing:** decide the bulb invoices that would go *up* to £20 (old ones
      charged less) and the bulb parts sitting inside bigger jobs — list is in that chat.

- [ ] **Pricing brain + bodywork rulebook ("Uploading photos for pricing" chat, 1 Dec evening).** Files sent in that chat:
      upload `brain.ts`, `kith-sop.html`, `kith-photo-quote.html`, `kith-sop-joseph.gs`, `kith-manager.gs`, the test files
      and this NOW.md to GitHub. Supabase → Edge Functions → brain → paste `brain.ts` → Deploy. Apps Script: paste
      `kith-manager.gs`; + → Script → `kith-sop-joseph` → paste; Save; New version → Deploy.
      Then SOP editor → Bodywork → **"Set the 1 Dec rulebook prices"** → Save & publish.
- [ ] **Courtesy car is £40 + VAT a day** (Logan, 1 Dec). Sarah told a customer "£40 a day" and the business terms
      still say £30 + VAT — KITH Chats / Sarah chat to fix.

## Requests waiting for a chat
- **Autopilot stopped 16:13 — CAUSE FOUND (KITH Chats chat, 17:25):** Logan's screenshot shows the
  Apps Script file `kith-autopilot.gs` contains the **relay** code (line 1 "KITH WHATSAPP … RELAY v6"),
  so `autopilotRun` no longer exists and the 1-minute trigger fails. **FIXED 17:32** (re-pasted + autopilotSetup). Sarah, triage and Joseph/Aisha
  are all down until fixed. Nothing wrong in the repo code (all 3 files parse together).

## Decisions (standing rules)
- 1 Dec (Logan): **KITH Chats has a Closing tab.** "✓ Spoken to them" (calls, KITH phone) takes a chat
  off Needs you and puts it in Closing. Closing = spoken to, not won or lost yet. ✅ Won / ❌ Lost takes
  it off every list until the customer writes again; ⏰ Chase in 2 days puts it back on top then.
- 1 Dec: **Sarah reads the chat in context.** Messages a person typed (phone, inbox, CRM) are shown to
  her as "KITH TEAM (a person)" — she follows their lead and never restarts the script; a customer
  answering a person, or any money figure (insurance payout, budget), → one-line "I'll pass that on" +
  hand to adviser. Never re-asks for photos/reg already given.
- 1 Dec: **Bodywork rulebook (Logan).** Panels £250 + VAT; bonnet, roof, boot/tailgate, rear quarter £300. SUV +£20,
  small van +£50, large van +£100. Trade/fleet £50 less a panel. Scratches FULL price (tell them it's a full respray,
  not a smart repair). Dent on top: small dent +£50, big / creased / on an edge +£100 (changed 21:15). Blends £50
  (doors too). Paint & materials £30 a job. Small painted parts £100. Pearl/3-coat +£50 a panel. Broken parts: £100
  fitting each, part at cost +20%. No multi-panel or age discount. Full respray £2,050. Alloys £90–£120. Rust: hours ×
  body rate. Black Friday 30% off the whole bodywork bill, retail only, to 7 Dec. Brain shows the exact sum; Logan rounds.
  Strip-down is part of the job; hidden damage extra at the same prices with customer approval. Deposit 50% of parts.
  Quotes valid 14 days. No customer-supplied parts. No price from photos to the customer.
- 1 Dec: **SOP changes in plain words** — SOP editor "Update the SOP" box (pictures + words → Save), or WhatsApp Joseph
  "SOP: …" then "YES SOP". Only Logan. SOP messages are taken before sign-offs, so "YES SOP" never approves a quote.
- 1 Dec: **Photo quotes** check broken parts / sharp edges first, then count panels, then price. Internal only.
- 1 Dec: **The 3pm same-day cut-off is mechanical only.** Bodywork drop-off any time we're open
  (Mon–Fri to 8pm, Sat 9–5). Sarah never turns a bodywork date/time down: she notes it and hands to
  the adviser to confirm. "Will the price/offer still stand later?" → handed to a person, no promise.
- 1 Dec: **KITH does suspension work — all of it** (shocks, springs, coilovers, struts, arms, bushes,
  drop links, upgrades for a smoother ride / lowering). Sarah may only turn work away if it's on
  her "don't do" list; unsure → price it up (estimator). (`adviser.ts`, needs the Supabase paste)
- 1 Dec: **Trade / known contacts aren't over-contacted** (e.g. another garage's manager). KITH Chats →
  "🤝 Trade contact" on the chat: Sarah never replies to that number and no automatic messages
  (acks, ranges, reminders, car ready, progress…) go to it — only messages a person sends and
  approved quotes/estimates/invoices.
- 1 Dec: **Anyone typing on the KITH phone's WhatsApp app = a person has that chat.** Sarah
  stays out of it for good (no 10-min step-back) until "Let Sarah reply" is pressed in KITH
  Chats; a Sarah reply already queued is cancelled if the team replied from the phone first.
  Needs relay v7 + `smb_message_echoes` (so the phone's messages reach the system).
- 1 Dec (Logan): **Joseph/Aisha talk one job at a time per person.** A chase about the next
  job only goes once that person has answered the last one (or after 20 min with no answer,
  which still escalates as before). Every chase says what the job is (customer · work).
  Urgent pings (safety, customer waiting, reports, answers) are never held.
- 1 Dec: **TechMan is retired.** The CRM is the only record — no TechMan number or handoff;
  bookings use the CRM job number (KC-…). New invoices are numbered in one unbroken run
  **INV-1001…** (row `__invnos__`); invoices already sent keep their KI… number.
- 1 Dec: **Standard bulbs = £20 inc VAT each, supply & fit**, retail and trade (one fixed
  line; the bulb stays on the parts list to order but isn't charged). Xenon/HID/LED units,
  headlamp units and bulb fault-finding are priced normally.
- 1 Dec: **Rockers / rocker arms / shaft (+ lifters, lash adjusters, tappets, followers) =
  one line, 4 hours** at the line's rate — no minimum, no multiplier. Rocker cover gasket
  is separate.
- 1 Dec: **Sarah books as many as possible.** The daily car limit no longer blocks a day —
  she offers the soonest working days (Mon–Sat, today until 3pm), busy or not. Joseph still
  warns Logan when a day goes over its labour hours. (`kith-autopilot.gs`, needs the paste)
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
- 22:1x KITH Chats: Closing tab (Won / Lost / Chase in 2 days); "Answered on the phone" button renamed
  "✓ Spoken to them" (covers calls). Live on GitHub Pages — refresh the page.
- Photo quotes (21:20): photos are read as far + close + angle of the SAME damage (Brain was counting 5 panels on a
  2-panel job); dents now small +£50 / big +£100. SOP editor labels + rulebook button updated to match.
- Photo quotes (21:15): no blend is charged into a panel that is being painted anyway (Brain names where each blend goes);
  "multi-panel discount applies" label only shows if that discount is on. Needs `brain.ts` pasted into Supabase again.
- 21:10 Sarah asked a customer for photos again after Logan had replied from the phone (20:34, a minute before relay v7 went live). Fixed: `adviser.ts` context rules + `kith-autopilot.gs` tells her which lines a person wrote and whether photos are in. Needs: Supabase paste of `adviser.ts` + Apps Script paste of `kith-autopilot.gs`.
- Pricing brain (`brain.ts`, waiting for upload): bodywork rulebook above (dent soft/crease, trade, small vans, pearl,
  small parts, paint per job, part fitting, multiple blends per panel, retail offer + terms on photo quotes);
  `sop_change` action (words/pictures → checked SOP edits, never saves itself). Tests: brain-photos.test.mjs (61),
  brain-photos.stress.mjs (294), brain-sop.stress.mjs (31).
- SOP editor (`kith-sop.html`): "Update the SOP" box; Bodywork tab shows the new settings + one-tap rulebook button;
  fixed: refresh after PIN broke the page.
- Joseph (`kith-sop-joseph.gs` + 2 lines in `kith-manager.gs`): "SOP: …" → list → YES SOP saves a new version.
  Tests: kith-sop-joseph.test.js (29), kith-manager.test.js (159).
- 19:00 KITH Chats: "📱 Answered on the phone" on every Needs-you chat — clears chats the team already answered on the phone before the phone sync (Meta never sends old phone messages). Marks contacted + Sarah off that chat.
- 18:55 Sarah applied the mechanical 3pm rule to a bodywork customer — fixed in `adviser.ts` (same Supabase paste).
- 18:50 Sarah wrongly told a customer (30 Nov) we don't do suspension. `adviser.ts`: suspension spelled out as work we do; never turn away anything not on the "don't do" list.
- 18:45 "🤝 Trade contact" switch in KITH Chats (`kith-chats.html`, live) + autopilot respects it (`kith-autopilot.gs`, needs the paste).
- 18:35 Sarah no longer talks over the team: phone-typed messages stop her on that chat (`kith-autopilot.gs`). Cause of the 18:18 clash: relay v7 / echoes not live yet, so Sarah couldn't see Logan's phone replies.
- 17:5x Relay v7: messages sent from the WhatsApp Business app on the KITH phone (Meta
  `smb_message_echoes`) are saved into that customer's chat as staff messages (`fromPhone`),
  so KITH Chats shows them and clears "Needs you". Tests 27 pass. Needs relay paste + webhook field.
- 17:4x Joseph/Aisha: one-job-at-a-time chasing per person (`openAsk` in `__manager__`), chase
  text = "REG (model) — question" + "Job: customer · work". Tests 159 pass. Needs the manager paste.
- 17:32 Logan re-pasted `kith-autopilot.gs` (latest) and ran autopilotSetup: trigger back (every minute, mode on, all properties). Sarah/Joseph/Aisha running again; Sarah's "book as many as possible" now live.
- 17:25 **WhatsApp photos now save** (relay v6 live — first saved 17:05). Photos before the fix are
  lost. KITH Chats banner now only counts unsaved photos newer than the last saved one.
- 16:30 Open bulb jobs/invoices that come *down* re-priced to the £20 bulb price (16 jobs,
  run from the CRM page; the laptop dropped off mid-run — check each has a "💡 Re-priced
  to the fixed bulb price" log line). Ones that would go up are held for Logan.
- 16:30 Sarah always has days to offer: soonest working days, no daily car limit (was showing "none — the calendar looks full").
- 16:17 Logan pasted the latest kith-relay / kith-autopilot / kith-manager, redeployed, and added ANTHROPIC_API_KEY — Joseph & Aisha AI replies and photo saving should now be live.
- Joseph/Aisha (Workshop-manager chat, #274–#282): template first when a staff window is
  closed (and the refusal reason saved on the outbox message); remote (non-UK) staff only
  chased while the CRM shows them logged in (CRM writes `__seen__<name>` every 2 min);
  Sudha/any staff can ask or send notes ("Aisha, … REG …" → job history); run budgets
  (jobs 2.5 min, sending 4 min) so runs never hit the 6-min Apps Script limit.
  Known side effect: no-reply warnings counted messages the failing template never
  delivered (one wrong warning to Elvis at 15:54).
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
