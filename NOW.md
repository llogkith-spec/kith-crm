# NOW — where KITH systems stand (shared by every Claude chat)

Read this first. Update it when you finish. Newest first. No customer details (public repo).

## Waiting on Logan (manual steps Claude can't do)
- **Sarah on the phone (7 Dec):** in Twilio, buy/use a UK number → Voice "A call comes in" → Webhook POST `https://script.google.com/macros/s/<relay deployment>/exec?voice=1`; then on the Fairfield line set *forward on no answer (after ~20 s) and when busy* to that Twilio number. Needs TWILIO_SID / TWILIO_TOKEN and OPENAI_API_KEY in the relay's Script Properties (optional RELAY_URL).
- Mechanics on the Manager page's staff list with their WhatsApp (Usman, Abu, Janaka) so they get Joseph's 17:00 list; optional `mechSkills` if someone shouldn't get bodywork (7 Dec).
- Who is the accident management rental team (name + WhatsApp)? Hire-car requests on claims go to workshop + directors until then (7 Dec).
- **Paste `adviser.ts` into Supabase** (Edge Functions → adviser) so Sarah reads the customer's file (7 Dec). Until then she gets it but ignores it. Price adjustments work without the paste.
- Deposit links: check `STRIPE_KEY` is set in the relay's Script Properties (else the team is told to take deposits by phone). Outside WhatsApp's 24-hour window the link only sends once a `deposit_request` template is approved in Meta.
- **Courtesy car agreement — check the draft terms** (courtesy.html): **£500 damage excess** (my guess), fuel at cost + £10, £15 admin on fines, driver 25+ with 2 years' licence. Tell Claude what to change. Optional: Script Property `COURTESY_SECRET` (any word) for the link codes.
- **Vehicle documents → Google Drive (Logan's plan, 5 Dec):** an AI agent reads kithcarsinfo@gmail.com (scan reports and other vehicle documents) and files each into that vehicle's own Google Drive folder. Drive layout confirmed: **one folder per car, named by reg** (Logan, 5 Dec). Still needs one example scan email (Logan will forward it). To be built in the Google Apps Script that runs as kithcarsinfo@gmail.com (kith-feeds).
- **Diagnostic scan reports** are emailed by the scan machine to **kithcarsinfo@gmail.com** (Logan, 5 Dec). To attach them to jobs automatically, forward Claude one example scan email (so the sender / reg / PDF format is known); the Gmail reader in `kith-feeds.gs` (runs as kithcarsinfo@gmail.com) is the place to do it. Fairfield's missed-call emails can go to the same inbox.
- **Bank statements:** upload the Metro and Revolut statements to the accounts app → Bank tab (weekly is enough) so Aisha can ask Sudha about each payment out.
- **Christmas campaign:** create the Meta template `kith_christmas_miss_you` (Marketing): "Hi {{1}}, Merry Christmas from all of us at KITH Cars! 🎄 We haven't seen your {{2}} for a while — if it needs anything before the new year, just reply here. As a thank-you for coming back: £20 off your next job if you book before 31 January. Reply STOP to opt out." Once approved, text Joseph "start the christmas campaign".
- **Missed calls:** Fairfield Telecom (0333 222 6664) can email missed-call alerts to us. Ask them to send each alert to one inbox, then forward Claude one example email (with the caller's number in it) and say which inbox it lands in — Claude wires Sarah's text-back to it. (A webhook `<relay URL>?missed={caller}&key=<MISSED_CALL_KEY>` also works if they offer one.)
- **Meta → Message templates** (so reminders reach people outside 24 h): `kith_mot_reminder` (Utility) "Hi {{1}}, just a heads-up — the MOT on {{2}} is due soon. Want us to book it in at KITH Cars? Reply with a day that suits." · `kith_service_reminder` (Utility) "Hi {{1}}, it's nearly a year since we serviced your {{2}}, so it's due again soon. Want us to book it in? Reply with a day that suits." · `kith_we_miss_you` (Marketing) "Hi {{1}}, it's been a while since we saw your {{2}} at KITH Cars. If it needs anything, reply here — £20 off your next job if you book before the end of next month." · `kith_missed_call` (Utility, no variables) "Sorry we missed your call at KITH Cars! How can we help? Reply here and we'll get straight back to you."
- Prize draw dates (draft: closes 24 Dec, drawn 28 Dec, prize used by 30 Jun 2027) — Logan thinking about it.
- Merge kithcars-v2 PR #15 (landing pages); prize-draw dates still open (below).
- [ ] **Voice notes for Joseph (3 Dec):** Apps Script → KITH whatsapp → Project Settings → Script properties → add `OPENAI_API_KEY` (an OpenAI API key, platform.openai.com → API keys; costs pennies a month). Until then voice notes are saved but not read — iPhone keyboard dictation works now.
- [ ] **Open/refresh the CRM once (Logan or Sudha)** so the oil sweep runs on paid + receivable jobs — a toast says how many changed. Paid jobs whose total went up: the customer may owe the difference (or a credit note if down).
- [ ] **Re-make + resend 10 invoices after the oil change (3 Dec):** KC-1997, KC-1983, KC-3033, KC-2025, KC-1745, KC-1872, KC-1989, KC-1879, KC-1981, KC-1988 — open each, Make PDF, send again (Sudha can do it).
- [ ] **WhatsApp Joseph the two invoice fixes (2 Dec 23:4x)** — the exact messages are in Logan's chat (not here: public repo). Then Make PDF and resend for the second job.
- [ ] **Bad total on old job J032899 (stress test 2 Dec 14:4x):** Joseph's wrong-job change (#354 bug) left it at **£559,734** quote / £466,423 labour, a wiper-blade line, and moved it from Booked to Quote sent. Only Logan was messaged — the customer got the right bumper quote. Undo: quote £108, labour £90, remove the wiper line, back to Booked. Needs Logan's OK (a chat's live write was blocked) — or fix it in the CRM.
- [x] 2 Dec 23:56 Logan: **the Brain is back up.** Don't re-ask.
- [ ] **Sign off the job the adviser asked about at 11:23 (2 Dec)** — reply YES <reg> to Joseph, or Approve on the Sign-Off stage. Then the customer has to OK the quote before the PO stage.
- [ ] **Paste the latest `kith-manager.gs`** (Raw: https://github.com/llogkith-spec/kith-crm/blob/main/kith-manager.gs) — estimate + invoice edits by WhatsApp, the fix for a YES approving the wrong sign-off, and "which job?" when a reg has two open jobs.
- [x] 2 Dec 00:10 Logan pasted `kith-manager.gs` (v3.3 + invoice changes with no CRM open, #347). Don't re-ask.
- [ ] **Test it:** WhatsApp Joseph a reg at the invoice stage + "mileage 12345" → "invoice changed" within a minute; then set the real mileage back.
Tidied 1 Dec 23:5x: five separate "paste" items merged into one (the GitHub files always hold everything).

**Done 2 Dec 00:00 (Logan):** project has only the 5 right files (test.gs is fine — two small test functions), all four
pasted from Raw (manager v3.3), relay redeployed, `autopilotSetup` run → "trigger added (every minute). Mode: on. All
properties present." Don't re-ask for this paste.
- [ ] Confirm Executions shows autopilotRun "Completed" each minute (00:02 onwards).
- [ ] Put `kith-feeds.gs` in its OWN Apps Script project (not urgent).

**Next few days:**
- [ ] **Joseph & Aisha page → "Waiting for Logan":** sign-offs waiting (YES/NO). Some may clear by themselves
      (retail mechanical ≤ £300 inc VAT now auto-sends).
- [ ] **CRM: delete / merge the reg-less duplicates Sarah made before the fix** (two examples in the KITH Chats chat; Elvis spotted them).
- [ ] **Paul, Ali, Elvis:** each send any WhatsApp to the KITH number, then refresh the CRM page.
- [ ] **Staff & hours:** add the mechanic whose mobile is in the AI-team handover (role mechanic), and press "Not a job" on his chat.
- [ ] **Tomorrow when shifts start:** check staff get Joseph's messages (relay v8 template-language fallback, untested live).
- [ ] **KITH Chats:** "📱 Answered on the phone" / "✓ Spoken to them" on chats handled on the phone before 1 Dec evening.
- [ ] **Team: log every call** with 📞 Log call / notes so chats show as contacted.
- [ ] **Meta → Message templates → Create** `kith_review_request`, Utility, English (UK), body:
      `Hi {{1}}, thank you for choosing KITH Cars for your {{2}}. If you're happy with the work, a quick Google review would really help us: https://g.page/r/ — paste KITH's review link — Thank you, KITH Cars`
      (samples: John / BMW X3). Until approved, review requests only reach customers inside the 24 h window.
      (`kith_quote_follow_up` is already submitted — just waiting for Meta.)
- [ ] **Check-in tidy via Joseph:** once kith-manager.gs is pasted, Joseph WhatsApps Logan the old check-in cars 10 at a time (A–J). Reply "all gone" / "A C here, rest gone" / "B lost".
- [ ] **Export from TechMan before access ends** (CSV/Excel): customers, vehicles, every invoice (no., date, reg,
      net, VAT, total, paid), outstanding invoices one line each, job history → "Pricing/CRM" chat to import.
- [ ] **Open the funnel page:** https://llogkith-spec.github.io/kith-crm/kith-funnel.html (director PIN).

Already done today (don't re-ask): `smb_message_echoes` subscribed, `adviser.ts` deployed (21:43), phone sync verified,
courtesy car £40 + VAT fixed (#313), bulb re-pricing finished (#303), trade contacts set, quote follow-up template submitted.
**Uploads: don't upload NOW.md from a chat; let the chat push it** (uploads at 20:42 and 21:54 put back old lists).

## Requests waiting for a chat
- **Brain (labour + parts AI) — Logan 3 Dec 23:01:** "the first estimate needs to be better — better understanding what parts are needed… ask me 100 questions and update the brain". Do a question round with Logan (job by job: what parts always go with what) and write the answers into the Brain's rules.
- **For the Joseph/manager chat (live KC-1963, 3 Dec 20:35):** one WhatsApp from Logan got THREE replies — "couldn't make this change" twice (20:34, 20:35) plus "estimate changed" (20:35). One message should get one reply, with anything not done listed inside it. Also "add labour and parts for vacuum pump costs us 118.65" added the part but silently skipped the labour (no hours given) — Joseph should ask "how many hours?" (or use the Brain) instead of dropping it. And the plain parser (no-AI path) matched "coolant pipe 107.74" onto the existing "Coolant / antifreeze" line — a new part name must never overwrite a different part.
- **LIVE 2 Dec 13:4x — ALL Supabase edge functions time out (504 after 150 s), checked from the CRM page + Supabase logs:** `brain` and `adviser` (Sarah) — every call since at least 12:47, even the browser's OPTIONS preflight. Each function boots in ~20 ms, then never answers. The database itself answers in 0.2 s; status.supabase.com shows no incident. Not a code change (CRM + brain.ts unchanged today). So: CRM labour Brain = "Failed to fetch", and Sarah's AI replies are not going out. Next: Supabase support ticket (Pro plan) + try redeploying one function from the dashboard; until then staff answer WhatsApp leads by hand.
- **2 Dec 13:4x — checked live (this chat, read-only):** (1) **autopilot + Joseph stopped at 13:29** (heartbeat not updated
  since; Logan to check Executions/Triggers). (2) **Sudha says Joseph doesn't work.** Her requests today came as a **photo** of
  an invoice + a **TechMan invoice number** ("add DPF solutions and delete pricing, invoice K…"), then a reg on its own.
  Joseph can't read photos or invoice numbers, and the change and the reg came in separate messages. **To build (manager chat):**
  (a) Joseph reads photos staff send (Claude vision) — invoice/estimate screenshots → which job + what to change;
  (b) DONE 13:5x — invoice numbers find the job;
  (c) a request and the reg sent in the next message(s) within ~10 min are one request;
  (d) "Hi Joseph, I have some invoices to amend" gets an instant friendly reply saying how to send them.
- **For the "Uploading photos for pricing" (Brain) chat — live 2 Dec 13:16:** the CRM's labour Brain shows "No AI estimate — the Brain could not reach it (Failed to fetch)" for an adviser (job: catalytic converter + both oxygen sensors). "Failed to fetch" = the browser got no answer with CORS headers: usually the `brain` function timing out / hitting a resource limit / failing to boot after the 1 Dec 22:55 deploy, or the adviser's network. Check Supabase → Edge Functions → brain → Logs around 13:16 UK; if every call fails, redeploy the last good `brain.ts`. Also: the CRM page could say the HTTP status / "timed out" instead of "Failed to fetch".
- **DONE 2 Dec 00:5x (this chat, #KC):** one reg, several open jobs → Joseph asks which. Joseph now knows the CRM's KC numbers
  (`__jobnos__`); "KC-1674" or the job id in a message picks that exact job; a reg-first invoice change on a reg with
  several jobs is never guessed (only if exactly one is in accounts); the AI is told to list "KC-… · work · stage · £"
  and wait. Notes / moves / messages from the AI carry "job":"KC-…". Test 46. The holding / "1"/"2" answer / 2-hour reminder part was
  then finished by the manager chat (02:3x).
- ✅ **One reg, several open jobs → Joseph ASKS which** — DONE 2 Dec 02:3x, see Done. Next for this chat: #6 Aisha on the bank + VAT.
- ✅ **The same WhatsApp edits on the ESTIMATE** — DONE 2 Dec 01:45, see Done. Next for this chat: #6 Aisha on the bank + VAT.
- ✅ **Invoice changes answered within seconds** — DONE 2 Dec 01:15, see Done. Next for this chat: #6 Aisha on the bank + VAT.
- ✅ **Full invoice edits by WhatsApp (no CRM open)** — DONE 2 Dec 00:55, see Done. Next for this chat: #6 Aisha on the bank + VAT.
- **Build queue from Logan's answers (1 Dec 23:5x), in this order:**
  1. ✅ **Joseph makes WhatsApp invoice changes with NO CRM page open** — DONE 2 Dec 00:30 (`mgInvoiceServer` in
     kith-manager.gs; needs the paste). Parts added/removed still need an open CRM (markup rules live there).
  2. **Handover routing (Sarah)** — see the new rule under Decisions. → "KITH Chats" chat.
  3. **One page for everything** — chats, jobs, chases, sign-offs, all three agents in one view. → "KITH Chats" chat.
  4. **Sarah on Facebook / Instagram / email.** → "KITH Chats" chat.
  5. **Phone deletes / edits synced into KITH Chats** (needs a relay paste). → "KITH Chats" chat.
  6. **Aisha on the bank (Metro) + VAT** (payroll later). → "Workshop manager AI bot" chat.
- **Runs stopped 23:26** — fixed 2 Dec 00:00 (clean re-paste of all four + autopilotSetup). Relay + feeds in one project
  = "Identifier 'GRAPH' has already been declared"; keep them apart.

## Current rule where older handovers disagree (1 Dec 23:5x)
- Invoice changes on WhatsApp: **Joseph applies them himself, straight away, no CRM** — fields, hours, labour, parts (cost + markup), jobs (Brain). Only discounts, the MOT fee line and odd totals go to "Use this".
- Joseph **does move stages when Logan or Sudha says so**; he still can't approve, take payment or message customers.
- Sarah: **adds to the customer's open job (same mobile)**; a new job (reg or not) only when there's no open one.
- Relay is **v8** (old header said v6 — fixed). Joseph is **v3.2** (old header said v2.0 — fixed).

## Decisions (standing rules)
- Courtesy car (ours, £40+VAT/day, signed agreement, 25+) is ONLY for jobs not going through insurance. Accident/insurance claims → accident management rental team (7 Dec, Logan).
- **Fewer buttons (6 Dec, Logan: "can't be too many buttons, users get confused" — picked 5 + a More menu):** pipeline top bar shows only 📆 Today · All Jobs · 📨 Inbox · ⚡ Needs Action · 🚗 Check-In + **⋯ More**; accounts shows Dashboard · Money In/Out · To Pay · To Collect · Bills + **⋯ More**. **New views/tabs/links go in ⋯ More, never on the bar.** On the pipeline, a tab without one of the 5 names is auto-hidden and listed in More (class `.more-only`, the real button is clicked, role hiding still respected). In a job, the rare fixes (wrong reg, private plate, back to estimator/intake, hold, delete) are under ⋯ More actions; WhatsApp + Mark Lost stay out.
- **Two new CRMs (6 Dec, Logan):** `amc.html` = **Accident Management CRM** (claims only — its own board, row `__amc__`); `customers.html` = **Customers** (bodywork + mechanical customer database built from the jobs; notes/tags/don't-contact in row `__customers__`). The repair itself is still a pipeline job — a claim links to it. Both rows are skipped by the pipeline.
- **Win-back offer (5 Dec, my pick — Logan can change `MG_WINBACK_OFFER`):** £20 off the next job if booked before the end of next month. **Courtesy car guarantee: 24 h or we pay £50 (Logan).**
- **Sales CRM = `crm.html` (5 Dec, Logan):** for Logan, Joe, Elvis to call and convert. A card appears once Sarah has sent a price range or the job is at a calling stage (sign-off → contacted → deposit, still interested). Each card: what they want, price, their last message, "waiting on us" in red first, a sales script by service line (with the current offers), and call results — Won (books the job), Call back, No answer, Lost (reason) — saved on the chat (`lead.agent.crm`) + job log. 📞 CRM button on the pipeline. Offers: bodywork 20% off (Christmas), starlights 15%, full service 20% (Christmas gift voucher), accident management free + courtesy car in 24 h or we pay. Landing pages + raffle answers in HANDBOOK.md.
- **Referrals are £20 each way (5 Dec, Logan):** a customer's referral code gives the friend £20 off (pipeline discount box, fixed £20); once the friend's job is paid, Joseph puts £20 credit on the referrer's record (`refCredit`), Sarah thanks them, Logan is told (`mgReferralCredits`). Review message wording updated.
- **Spin-the-wheel thank-you (5 Dec, Logan):** `spin.html` — retail customers get a SEPARATE message 3 h after the review request (prize never tied to a review: Google rules + UK law). 1 in 10 wins a £10 Amazon voucher, fixed by the job id (`mgSpinResult` / `apSpinResult` / page agree). "WIN <code>" reply → checked → Logan told to send the voucher, customer congratulated.
- **Logan's handbooks (5 Dec, voice interview) — `HANDBOOK.md`:** how Sarah, Joseph and Aisha should work, fed to the AIs (`MG_HANDBOOK`, `AP_SARAH_HANDBOOK`). Read it before changing how any of them behave. Its "Still to build" list is the agreed backlog.
- **Words (5 Dec, Logan): the job board is THE PIPELINE, not a CRM** — Sales pipeline (sales-crm.html / ?view=sales) and Workshop pipeline (index.html). "CRM" now means a future customer database for Logan (every customer, won/lost, details) to convert more — not built yet.
- **House rules — the AIs learn from corrections (4 Dec, Logan):** Logan/Sudha correct Joseph or Sarah in normal words (or "rule: …") → saved in row `__lessons__` (agent joseph/sarah/both). Joseph's brain + invoice reader get them every message; Sarah gets them as `lead.house_rules` in the adviser call. "rules" lists, "delete rule 3" removes. Only Logan/Sudha can set rules.
- **Sarah's price follow-ups ask first (4 Dec, Logan: "she's got to ask us if it's done before sending"):** no follow-up if ANY job on that number is booked / in the workshop / done or paid in the last 30 days. If a person has been in the chat (last 21 days), Sarah doesn't chase on her own — she asks advisers + Logan; "chase <reg>" sends it, "done <reg>" or no answer = leave it (asks again after 3 days).
- **Customer says they've paid (4 Dec, Logan):** any customer chat saying they've paid/sent/transferred with an amount or reference → Sudha + Logan get "💷 Payment news" (what they said, amounts, reference, screenshots, job), it's logged on the job (`paymentClaims`), and the customer gets one thank-you unless a person already replied. Once per message.
- **Joseph's "didn't get it" replies are short (4 Dec, Logan: "too long — quick and sharp"):** one line of what was said, one line of what's on the job, one example. No "Why:" paragraph.
- **"new job" on WhatsApp makes a NEW job (4 Dec, Logan):** Logan/Sudha: "<reg> new job … <work>" → Joseph creates it at 1 · Intake with the customer + car copied from that reg's latest job, the work from the message, a KC number straight away (written to `__jobnos__`), and marks it here if they say it's come in. Never asks which old job.
- **"I'm here" counts (4 Dec):** if the customer says on WhatsApp they're here / arrived / dropped it off, no "we were expecting you" goes and Sudha is told to check the car in; "on my way / running late" also stops it. Checked in apStepOnWay and again at the send step.
- **Sales CRM is separate from the CRM (4 Dec, Logan):** `sales-crm.html` (= `index.html?view=sales`) shows Intake → Price Range → Labour/Parts Estimate → Sign-Off → Service Adviser → Contacted → Awaiting → Deposit & Booking, plus Still interested and Lost. `index.html` (the CRM) shows Booked onwards: POs/SOs, check-in, workshop, accounts, aftercare. Same jobs, same logins; a search hints when the match is in the other one; button top-left switches. (`SALES_VIEW_STAGES`, `stageInView`)
- **Work list to confirm once booked (4 Dec, Logan):** a priced job booked from 4 Dec 12:30 gets ONE WhatsApp from Sarah: numbered work list, parts, price broken down (labour + parts + VAT = total), "NOT included (not confirmed, not part of this price)" — things the customer mentioned / sent photos of that aren't priced (AI reads the chat) — and "reply YES to confirm". Estimate PDF attached if up to date. YES → `scopeConfirmedAt` on the job + Sudha told; any other reply → advisers told. 08–20 only, 3 per run. (`mgScopeStep`)
- **A customer never gets the same automatic text twice in 12 h (4 Dec, after the repeated booking confirmation):** apStepSend cancels the copy, whatever queued it. Team messages and ones a person sends (message/quote/estimate/invoice/receipt) are not affected.
- **Bookings agreed in a chat a person is having (4 Dec, Logan):** Sarah still stays out of chats typed from the KITH phone, but once the customer answers a day/time the team offered and nobody has replied for 5 min, the AI reads the chat; if a day AND time are agreed (incl. the customer giving their own time on the offered day) she books it on the CRM calendar, confirms it to the customer in one line (`booking_confirm`) and tells advisers + workshop. Day full / job already in the workshop / unclear → no booking, the team is told.
- **Last check before sending (4 Dec, Logan: "don't make this mistake"):** apStepSend reads the WhatsApp chat before ANY automatic booking/chase message (reminder, on-the-way, not-arrived, follow-up, range, triage) — if the customer cancelled, it's cancelled in the outbox, whatever step queued it.
- **No booking message to anyone who cancelled (4 Dec):** the day-before reminder, the morning "on your way?" and the "we were expecting you" message all read the WhatsApp chat first; a cancellation (or Sarah noting one) → nothing goes to the customer and workshop + director are told once that day to move the job to Lost. Saying "cancelled" again never counts as re-booking.
- 3 Dec (Logan): **Logan answers Joseph with a plain YES or NO** — never has to type a reg or KC number to answer what Joseph just asked.
- **Joseph is everyone's personal workshop manager — tasks (3 Dec, Logan):** anyone tells Joseph what needs doing; the AI makes a task (T1, T2…) for the person named, or the right role (parts → parts, pricing → estimator, customer calls → Elvis, floor/cars/on-site money → Sudha, sign-offs/money decisions → Logan). Joseph sends it, chases at the due time then every 3 h (08–20, not Sunday), tells the asker when it's done ("T1 done" or in their own words), flags it after 3 chases, stops after 6. "Remind me at 4…" = one reminder. Open tasks are in the 10/13/17 reports. State: `__manager__.tasks`.
- **Talk to Joseph like a person (3 Dec, Logan: "I don't want to talk like a robot to it"):** a follow-up with no job number goes on the job Joseph's last receipt/answer was about (20 min); the AI is shown the job's recent changes and Joseph's last messages, so "this is wrong", "take it off", "make it 13.75" are understood and wrong changes are fixed.
- 3 Dec (Logan): **Ford Tourneo with the full wet belt kit takes 10 litres of oil.**
- **Joseph holds ANY WhatsApp change that takes more than £250 / 25% off, and every labour-rate change, until re-sent with CONFIRM (3 Dec, after KC-1893 lost £1,000 to a "£12 per litre" read as a labour rate).** A £/litre price is never a labour rate.
- **Joseph reads invoice changes with the AI first (3 Dec, Logan: "make him AI smarter"):** `mgIjAi` turns the message into plain commands using the job's own line names; the rules then make the change with every guard (CONFIRM hold, sanity checks). AI down → message read as sent. If the AI can't tell, Joseph asks one question.
- **"no markup" / "at cost" / "that's the selling price"** on a part price = that figure is the selling price (part saved with noMarkup).
- 3 Dec (Logan): **Engine oil is £12 per litre ex VAT on every job** — done, pending, or not yet paid get amended too.
- **Joseph holds big removals (3 Dec):** if a WhatsApp change would remove parts/labour worth more than £250 or 25% of the job, Joseph changes nothing and asks Logan to send the same message again with CONFIRM at the end.
- 3 Dec (Logan): **Sarah never sends a booking reminder to someone who cancelled on WhatsApp** — the chat is checked first; the workshop + director are told to move the job to Lost.
- 3 Dec (Logan): **Sudha moves jobs from stage 5 (Sign-Off) to 18 (Accounts)** in the CRM, permanently. Approving a sign-off is still Logan's.
- 3 Dec (Logan): **bulb replacement = the CRM's fixed bulb supply & fit price** (SOP fixedPrices.bulbInc, £20 inc VAT each) — one line, no separate labour, bulb not charged again. Joseph applies it too. (Logan said "£20"; inc vs ex VAT being confirmed.)
- 3 Dec (Logan): **closed jobs (invoiced / paid / done) can be amended from WhatsApp** — Joseph reads the job by its KC number even off the live board.
- 3 Dec (Logan): **Joseph never passes an invoice change to the estimators** — anything he can't do, he asks the person who sent it (with the job's line names).
- 3 Dec (Logan): **customers set to get estimates by email get them by email** (PDF attached) — also when Logan approves on WhatsApp. Same rule as the CRM's sendPref(): its named-company list, the job's "send estimate by", or email + no mobile.
- 3 Dec (Logan): **a price for a part that isn't on the job → ADD it** (cost + markup), don't refuse. "plus markup" / "cost" always means a part, never a labour line.
- 3 Dec (Logan): **every £ figure Joseph/Aisha/Sarah send staff says inc VAT or ex VAT** — never a bare amount. Receipts lead with the KC number.
- 3 Dec (Logan): **Sarah's follow-up with no reply → Joseph has Elvis call the customer, same day.** **A car already in the garage must never sit in labour / parts estimating or sign-off** — Joseph lists them to Sudha (and Logan for sign-offs).
- 2 Dec 23:5x (Logan): **Range first, full estimate only after the customer says YES to the range.** No labour/parts estimating on a lead that hasn't said yes. Settled 23:59:
  - **Range first:** retail mechanical AND retail bodywork. A customer who doesn't say it's warranty is treated as retail.
  - **No range, straight to labour + parts estimate:** trade, fleet (same as trade), insurance, warranty (when the customer says it's warranty), accident management (straight onto the pipeline).
  - **Diagnostic-only:** no range and no labour/parts estimate — straight to booking.
  - **Bodywork ranges from photos go to the customer automatically** — but only once the Brain's photo pricing has been stress-tested and is accurate. Logan will answer as many questions as needed (he offered ~100) to make photo pricing right.
  - Joseph must not chase estimators on a range-first job before the YES.
- 2 Dec (Logan): **the AI agents must understand typos, poor grammar and second-language English** — staff text fast. Fix words only when one word is clearly meant; a reg typo only when one open car matches.
- 2 Dec (Logan): **Sudha has the same rights as Logan** to move jobs, change invoices/estimates and undo Joseph's changes. Only sign-offs are Logan's.
- 2 Dec (Logan): **a part price given to Joseph is always the COST** ("brake grease to £2", "add part … £12") — markup goes on top. A labour line "to £N" is the final ex-VAT price.
- 2 Dec: the "not signed off" stage block stays for everyone but Logan. Instead of a dead end, staff get "Ask Logan now" (Joseph sends it urgently). No PO before Logan's sign-off and the customer's OK.
- 2 Dec 00:38 (Logan): **Joseph never guesses between jobs.** Same reg on 2+ open jobs → he asks which (numbered list), then does it.
- 2 Dec 00:3x (Logan): **WhatsApp edits work on whichever is live** — estimate/quote before accounts, invoice in accounts.
  "YES <reg> + a change" applies the change, then approves the new total.
- 2 Dec 00:1x (Logan): **WhatsApp invoice changes cover everything** — hours, add/remove jobs (Brain hours), add/remove
  parts. Applied straight away, Joseph reports back. Part prices given on WhatsApp are cost; markup added by Joseph.
- 1 Dec (Logan): **Every customer goes on the CRM straight away.** Any customer enquiry on any channel becomes a CRM job
  at 1 · Intake from the first message (`apStepToCrm`, switch `AP_TOCRM`), or is linked to their open job (same mobile).
  Sarah keeps the chat; the job carries her range and is marked `sarahLead` — Joseph doesn't chase estimators on it until
  Sarah hands over (`aiHandover`). Out: staff, suppliers/trade contacts, "Not a job", parts/accounts/director chats,
  ambiguous/spam with nothing to price, chats quiet over 7 days. Up to 6 a minute (the last 7 days fill in first).
- 1 Dec 23:5x (Logan): **Who gets a handover depends on the job.** Complaints → Logan straight away (🚨, as now).
  Everything else → the advisers (Elvis / Paul / Ali) in their hours; if nobody picks it up in **15 min** → Logan.
  Outside advisers' hours (evenings / Sundays) → Logan, as now. **Joseph's chasing stays as it is** (chase, again
  after 20 min, then Logan's report). **Logan wants one page** showing everything the agents do (not more WhatsApp summaries).
  Not built yet — build queue above.
- 1 Dec 23:3x: **The "KITH whatsapp" Apps Script project holds ONLY** KITH WhatsApp relay.gs, kith-autopilot.gs,
  kith-manager.gs, kith-sop-joseph.gs, test.gs. `kith-feeds.gs` (and kith-range.gs / kith-sales.gs) go in their OWN
  project — together with the relay they fail ("Identifier 'GRAPH' has already been declared") and stop Sarah/Joseph.
  Runs stopped 23:26 after a paste — suspected this.
- 1 Dec: **Sign-off reminders to Logan: 8am–8pm only, spaced 30 min → 1 h → 2 h → every 4 h** (was every 30 min, day and night). Reports still list what's waiting.
- 1 Dec 23:3x (Logan): **Joseph/Aisha answer within a minute.** The relay runs a fast pass (`mgFastReply`) the moment a
  staff WhatsApp is saved — named messages ("Joseph, …"), YES/NO, "12 …" answers. Same `ap-running` marker as the
  minute run, so never both at once. Unnamed follow-ups still wait for the minute run (they may be chase answers).
- 1 Dec (Logan): **Joseph moves jobs on the CRM when Logan or Sudha (director/workshop role) tells him** ("move AB12CDE
  to accounts"); logged on the job. Others are told to ask Sudha or Logan.
- 1 Dec: Handed-over / non-WhatsApp / taken-over chats reach Logan only as "📨 #N" (Sarah asks Logan, complaints first
  with 🚨); the old "💬 Needs you" ping now only covers WhatsApp chats nobody answered for 5 min.
- 1 Dec (Logan, "do it all now"): **Joseph auto-sends small quotes.** Retail mechanical quotes up to **£300 inc VAT**
  (`autoSendLimit`, 0 = off; margin ≥ 20% `autoSendMinMarginPct`) are approved by Joseph and sent by Sarah without Logan's
  sign-off. Still to Logan: bodywork, trade/fleet/insurance/warranty, total outside the range given, a part with no price,
  a job Logan sent back before, or sat in sign-off over 7 days.
- 1 Dec: **Review + referral is automatic.** The day after a job is paid (≥18 h, Mon–Sat 10am–6pm) Sarah sends the Google
  review link and, for retail, the customer's referral code. Once per job (`reviewSentAt`); skipped if the job mentions a
  complaint/comeback/refund, warranty, or STJ. Joseph no longer asks the adviser about review links once it's sent.
- 1 Dec: **Day-14 win-back.** Quiet priced chats get a third and last follow-up 7 days after the second (≈ day 14):
  retail gets the standing book-in offer (£50 off, £20 off a service); account customers get a plain last check-in.
- 1 Dec 23:1x (Logan): **Joseph makes WhatsApp invoice changes himself** (replaces "wait for one tap" for Logan/Sudha).
  An open CRM (first name A–Z of whoever has it open, last 3 min) applies the change with the "Ask Joseph" rules;
  Joseph then WhatsApps what changed + new total + the job link ("press Make PDF, then send it"). Anything it can't
  parse stays under "Ask Joseph to change the invoice" and Joseph says so. Needs a CRM open somewhere.
- 1 Dec (Elvis/Logan): **Sarah never makes a second job for a customer who already has an open one.**
  Handover/booking looks up an open job by the same mobile (or the lead's returning job) and adds the note there.
  Same in KITH Chats ("Put in CRM", Log call) and the old inbox: same mobile + open job → linked, no new card.
- 1 Dec 22:55: **Sarah never chases STJ's bills** (Logan's own company) — no payment reminders for STJ / Mrs Nava jobs.
- 1 Dec (Logan): **Chats that need a person come to Logan on WhatsApp**, one at a time, 07:00–23:00:
  "📨 #12 name · reg · waiting … They said … Why it's with you …". He replies "12 what to tell them" →
  Sarah words it (only what he said, prices + VAT) and sends it, it goes in the chat, chat marked spoken
  to. "12 skip" = dealt with. No answer in 15 min → the next one comes. State: `askLogan` in `__manager__`.
- 1 Dec (Logan): **Sarah follows up quiet quotes.** A customer given a price (range/quote/estimate) who goes quiet
  gets a WhatsApp nudge from Sarah after **2 days**, and a last one **5 days later** — then stops. Never: trade
  contacts, suppliers, opted out, won/lost, booked-or-later jobs, or a chat with their question still waiting.
  Mon–Sat 9am–6pm. Outside the 24h window it uses template `kith_quote_follow_up` (Logan to create in Meta).
- 1 Dec (Logan): **No replies to suppliers** (Reliance, Croydon Autocolours, Capital Colour, Recovery Uncle,
  Croydon & Purley Tyres, or anyone marked Trade contact / customer type Supplier): Sarah says nothing and no
  automatic messages go; the chat still goes to accounts / adviser.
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
- 8 Dec (Logan: "missed call texts … into the sales CRM"): `apStepCallEmails` — every 4 min the project's Gmail is searched for missed-call alert emails (CircleLoop `notifications@circleloop.com` "You missed a call from …" / "Caller hung up early: …", and Fairfield if it sends any); the caller's number goes to `missedCallSave` → Sarah's text-back + Missed calls list. Own lines (020 4629 9469, 020 8064 2xxx, 07923 688259) and staff ignored; each email once; alerts older than 36 h skipped. Only works if the KITH whatsapp project runs as the Gmail getting the alerts (CircleLoop alerts go to llogkith@gmail.com).
- 8 Dec: Gmail (llogkith@gmail.com) connected — claim-form emails arrive there from web3forms ("ACCIDENT CLAIM: <reg> · <name>"). KN15HTV's 27 Nov form email read in and put on AMC-0001 (72 answers, claimant/insurer/accident/third party/witness filled); AMC-0002 filled from its pipeline job. Fixed a crash when pasting an email onto a claim with no linked job.
- 7 Dec (Logan: "review push"): `mgReviewPush` from 8 Dec — up to 15 a day (11–17, Mon–Sat) of retail customers paid in the last 6 months who were never asked (no complaint/comeback/warranty, not own company) get the Google review ask + referral code; anyone asked 4–30 days ago with no "★ They left one" (`reviewLeftAt`, referrals page) gets one gentle reminder. Outside 24 h it needs the `kith_review_request` template.
- 7 Dec (Logan: "Sarah handles calls"): relay `voiceCall` — a Twilio number's Voice webhook set to `<relay URL>?voice=1` → Sarah answers ("Hi, you've reached KITH Cars, this is Sarah…", Polly Amy, change with VOICE_TTS / VOICE_GREETING), records up to 2 min, OpenAI turns it into words, it lands in the chats as the caller's message "📞 Voicemail: …" so Sarah replies on WhatsApp/SMS; `apStepVoicemails` tells advisers + Logan what they said and adds it to Missed calls. Silence / hang-up → the normal missed-call text. Only our Twilio account.
- 7 Dec (Logan: "Sarah takes payment so collection doesn't wait"): the car-ready message (`mgCarReady`) now carries the balance and a Stripe card link (kind balance, webhook marks it paid) for retail jobs with money to pay — not fleet/trade, own company, insurance claims or warranty. No Stripe → says the balance to pay on collection. Free booking days were already live (`apFreeDays` → Sarah offers 2–3 real days).
- 7 Dec (Logan: "Aisha does month-end"): `aiMonthEnd` — 1st of the month 09:30 to Logan + accounts: last month's sales invoiced (gross/net/VAT), costs from the accounts app's bills (`kith_invs` net + VAT, biggest suppliers), wages from clock-ins × Wages rates (names anyone with no rate), rough profit, VAT out − in (month + quarter so far, marked estimate), parts returns still waiting for a credit (parts person asked to chase). Any time: **"month end"**, **"month end november"**, **"month end last"** (`aiMonthCommand`).
- 7 Dec (Logan: "shared memory between the three"): `apCustFlags` reads a customer's past jobs (same phone/reg) once for all agents — **slow payer** (paid 21+ days after invoice, owing 30+ days, or Aisha chased 3+ times), **came back with a problem** (comeback / warranty / complaint note), **loyal** (3+ paid, no problems). Sarah sees the flags at the top of the customer's file (deposit first for slow payers, extra care for comebacks, thank loyal ones); `mgDepositNeeded` always asks a slow payer for the 50% deposit even under £200; Joseph's 17:00 plan marks cars that came back before.
- 7 Dec (Logan: "all" — making the agents better): **Joseph plans tomorrow** (`mgPlanTomorrow`, 17:00 Mon–Sat for the next working day): each booked car without a mechanic gets one (who did that car last, else most free hours; bodywork only to mechanics marked for it in settings `mechSkills`, day = `mechHours` 8), saved on the job as `mechanic` ("Joseph (tomorrow's plan)"); parts not in / POs not raised flagged; each mechanic on the staff list with WhatsApp gets their list; Sudha + Logan get the whole plan + warnings. **Monday boss report**: the 09:00 scorecard now adds invoiced (gross/net), parts cost → what's left, quote conversion (2 weeks), owed (and over 30 days), mechanics' cars finished + hours billed, and AI "3 things this week".
- 7 Dec (Logan: "all this information should be filled from kithcars.com/accident-claim"): claims sent before the website wrote form answers onto the pipeline (before 1 Dec 22:40 — e.g. KN15HTV, which only reached the CRM as a WhatsApp) exist only in the claim email. Each claim in `amc.html` now has **📋 Paste the claim email** — paste the email (or just its Qdos-form link) and it reads the answers back (website question list copied from kithcars-v2 `CSTEPS`, 7 Dec) and fills the claim the same way.
- 7 Dec (Logan: "where are all the details he put in the accident management intake form"): the website claim form's answers (`j.accidentClaim.answers` on the acc-… job) now fill the claim in `amc.html` — claimant, address, insurer + policy, DOB, injured, car, condition, where it is, accident date/time/place, CCTV, what happened, third party name/reg/vehicle/insurer/policy, liability admitted, Qdos + sent date. Only empty boxes are filled (nothing typed is overwritten); existing claims filled once on next load. Each claim shows **📝 Claim form** with the Qdos form link and all answers.
- 7 Dec (Logan: "Sarah's whole chat brain"): the 19:30 review is now **📌 Sarah's day** (`mgSarahDay` + `mgTeamLessons`): counts today's chats and bookings, lists customers left waiting (their message last, 30+ min), and the AI reads up to 20 of today's chats + the team's corrections → where she slipped (price, promise, unanswered question, no push to book, asked twice, tone, missed upsell) + up to 3 rules; "learn 1 2" saves them. Can't read live chats from the build sandbox, so this runs inside Joseph every evening instead.
- 7 Dec (Logan: "Joseph's chasing smarter"): `mgMoving` — before a first chase, if a person logged work on the job since it reached the stage (not an agent line), or on waiting/authorise stages the customer messaged since, Joseph waits from then (max twice per stage, noted on the job). `mgResp` counts every chase + answer per person (14 days): owners who answer more are asked first (`mgByReply`); someone answering under 30% of 10+ chases isn't asked twice — chase 2 goes to the next person. Monday 12:30 problem check shows reply rates.
- 7 Dec (Logan: "Aisha's accounts smarter"): `aiBankMatch` — hourly 08–20 every money-IN bank line (60 days, unmatched) is scored against jobs owing / with an unlinked payment: reg, KC no, surname in the reference + amount = balance / bill / 50% deposit / a payment typed on the job. Clear winner → payment recorded on the job as Bank transfer (or the typed one linked), Paid / Part paid set, bank line gets `matchJob` + KC. 17:30 Mon–Sat **Bank check** to Sudha + Logan: matched today, maybes, money in nobody can place (3+ days), payments typed as bank transfer that aren't on the statement, customers who say they paid with nothing on the bank. Reply **"£120 is KC-1234"** to place a line (`aiBankCommand`).
- 7 Dec (Logan: "make it smarter" — courtesy/hire car): a job counts as a claim if it's `acc-…`, linked to a claim in Accident Management (`__amc__` jobId), or says non-fault/insurance/claim. A plain "accident" job is **unknown** → when the customer asks for a car Sarah first asks "insurance claim or paying yourself?"; claim → rental team (no agreement), self-pay → our agreement with the 25+ rule. Age / new-licence messages ("I'm only 20", "passed 6 months ago") are now answered: claim → "ignore our agreement, the rental team will check"; our car → "sorry, 25+ with 2 years' licence", team told. Reminder offer is neutral when unknown.
- 7 Dec (Logan: "how do I move this"): `amc.html` cards have **Next → <stage>** (one tap, logged) and **←** back one; the stage dropdown in the claim still works. Auto-made claims now start the 24 h courtesy-car clock from when the claim-form job came in, not when the page made the claim.
- 7 Dec (Logan: "where's the two that came through"): `amc.html` now turns every claim-form intake job into a claim at **New claim** by itself when the page loads (no Make a claim press); one CAS write, re-checked against the fresh row so two screens can't double up. Not a claim still keeps a job out.
- 7 Dec (Logan: "accident management only — jobs through the accident management intake must come"): `amc.html` → From the pipeline now lists only intake jobs (claim-form `acc-…` ids, source accident claim, or the "I've just submitted my accident claim" WhatsApp). Jobs that just mention accident/claim/insurer (e.g. an AA EML report) no longer show.
- 7 Dec (live — an accident-claim customer aged 20 got our courtesy agreement. Logan: "this is just for non-insurance courtesy cars; if not, the accident management rental team deals with it"): `apIsClaimJob` (acc-… jobs, or accident / non-fault / insurance / claim on the job). On a claim: the reminder offers a hire car via the rental team, a customer asking gets "the rental team will be in touch" (no agreement link), the team gets "🚗 HIRE CAR on a claim — pass to the rental team", Joseph's day-before agreement resend skips claims. Sarah's handbook: our car is non-insurance only, 25+ with 2 yrs' licence; never yes/no on age for a claim.
- 7 Dec (Logan: "Joseph spots problems"): `mgProblems` — 12:30 and 16:30 Mon–Sat, Logan + Sudha get NEW patterns only: a mechanic's in-progress cars well over book time; someone who hasn't answered 3+ of Joseph's chases today; a supplier late on 2+ POs; 4+ jobs over time in one stage; finished jobs not invoiced after a day; at 16:30 tomorrow's diary over capacity or under 40% booked (weekdays).
- 7 Dec (Logan: "learn from your corrections"): `mgTeamLessons` — 19:30 Mon–Sat Joseph finds today's chats where a person replied within 3 h of Sarah (KITH phone / inbox), the AI reads customer / Sarah / team and suggests up to 3 general rules. Logan gets them numbered; **"learn 1 2"** saves them as Sarah house rules (same `__lessons__` list as "rule: …"). Nothing sent if nobody stepped in.
- 7 Dec (Logan: "make them smarter"): **Sarah knows the customer** — `apCustomerHistory` sends her every job on their number/reg (date, car, work, total, paid/owing, complaint/comeback, the job open now). adviser.ts tells her to greet returning customers, not re-ask details, never quote old prices as today's, never mention money owed or complaints (hand over instead). **Sarah's prices** — `mgPriceCheck` daily matches each finished job to the range Sarah sent (`__pricecheck__` row, per kind of job: MOT, service, brakes, clutch, bumper…); a kind with 4+ jobs invoiced 15%+ off her range on average moves her next range by that much (capped ±40%, `apPriceAdjust`, noted as brain.adj on the chat). Logan gets the report Mondays 08:40.
- 7 Dec (Logan: "Aisha — I need her to know everything accounts tomorrow"): `aiBook` — every time Logan/Sudha messages Aisha her AI gets the full live accounts book: money in today / this week / last week / this month / last month / this year by method; invoiced with net + VAT; every customer who owes us (balance, days since invoice, part paid / plan / promise / says paid) with an age split; deposits held; supplier bills to pay, parts spend per supplier, supplier credit terms, returns; bank in/out, biggest payees, lines with no reason, last 40 lines. She answers with figures + one line of working and says what's missing (wages, VAT return, till). No AI → still answers VAT / takings / bank from the book. **Bug fixed:** Aisha saved payments as `amt` but the CRM, accounts app and Stripe use `amount` — her recorded payments showed as £0 there. She now writes both and every page reads either.
- 6 Dec (Logan: "simplify the CRM"): pipeline top bar 28 buttons → 5 + ⋯ More (grouped: Jobs to chase, Calendar, Parts & work, Office, Other pages incl. Customers + Accident Mgmt, Tools); Sync / List / Sales pipeline / Sales CRM / Referrals moved in too. Job screen admin row folded into ⋯ More actions. Accounts 16 tabs → 5 + ⋯ More (the More button shows which hidden tab is open). Mobile More sheet gained Customers + Accident Mgmt.
- 6 Dec (Logan: "must have a customer's history section where you can see the history of vehicle repairs"): `customers.html` customer panel now has **📜 Vehicle & repair history** — one block per car (reg, make, visits, spend, last mileage, what the last health check found that's still to sell), then every visit newest first: date, bodywork/mechanical, done/lost/open, KC + invoice no, mileage, work; tap a visit for labour lines + hours, parts fitted, MOT result + advisories, health-check reds/ambers, notes, link to the job. `customers.html?reg=AB12CDE` / `?phone=` opens straight to that customer. Pipeline job panel has a **📜 Car & customer history** link above the check-in.
- 6 Dec (Logan: "a CRM separate for bodywork/mechanical and one on its own for accident management"): **`amc.html`** — claims board New claim → Liability → Sent to Qdos → Insurer notified → Repair approved → In repair → Repaired → Submitted → Paid/Closed (+ Rejected). Each claim: claimant, car, accident, third party + insurer + liability, partner ref, courtesy car (24 h / £50 promise flagged), recovery + storage days, linked pipeline job, money (repair + hire + storage + recovery + fees = claim total, payments in, still owed). Tabs: Board, List, Money owed, From the pipeline (accident jobs → one tap makes a claim). **`customers.html`** — one row per customer (by mobile): cars, jobs, booked/lost/open, spend, last seen, bodywork/mechanical/trade tags, next thing to offer (MOT/service due, cross-sell, win-back); filters for each; notes + tags + don't contact. Same staff PIN login.
- 6 Dec (Logan: "all the suppliers must be on the CRM equal … every portal"): one supplier list everywhere = the CRM **Directory** (`__directory__`). Pipeline, accounts, parts and stock already read it; now the **estimator** and **AI Brain** supplier boxes do too (`KithCore.suppliers()` / `fillSupplierList`). Add or switch off a supplier once in Directory and every portal follows.
- 6 Dec (Logan: "chase up bookings or take a deposit for the booking slot … deposit for parts"): `mgDepositStep` — for jobs booked from tonight where a deposit is due (same rule as the CRM: mechanical £200+ → 50%; bodywork only when parts must be ordered; never fleet/comeback/switched off), Sarah sends a Stripe card link (9–19h, not Sundays), reminds after 24 h, then after 48 h or the day before, advisers + Logan get "Deposit NOT paid … ring them". Stripe webhook already marks it paid. No Stripe key → team told to take it by phone.
- 6 Dec (Logan: "if Sarah's replied to a customer, inform me what the customer wants … once it's booked in, send it to me"): **bookings** Sarah makes (AI chat or agreed by phone in a chat) now ping the directors too, not just advisers/workshop. **Digest** (`apFeed` / `apStepLoganFeed`): every 30 min, 08:00–21:00, Logan gets ONE WhatsApp — one line per chat Sarah answered: name · reg — wants: … [intent], plus her last reply. Nothing sent if Sarah replied to no one.
- 6 Dec (Logan: "a flow for courtesy cars … ask them if they want one … they must sign our terms and conditions"): **courtesy car flow**. (1) Day-before reminder offers one on bodywork / accident / 3 h+ jobs (£40 + VAT a day, free on a non-fault claim). (2) Customer says they want one → Sarah sends `courtesy.html?j=&t=` (agreement: £40+VAT/day, 25+ & 2 yrs licence, £500 damage excess, fuel, fines + £15 admin, no smoking/pets/towing, return within 24 h of ready; full name, DOB, licence photo, tick) and Sudha + Logan get "🚗 courtesy car wanted". (3) Signed → `__courtesy__` row → checked by code (`apCourtesyToken`) → on the job (`courtesy.signedAt/signedName/licence`), team told. Joseph: unsigned at 17:00 the day before → link again; on the day 08:00 → workshop told "signed ✓ / NOT signed — no keys". CRM job shows the courtesy status.
- 5 Dec: CRM job screen (Intake · job card · workshop box) now shows the **walk-round video** and **diagnostic scan** (report links, or "emailed from the machine"), amber when missing.
- 5 Dec (Logan): **workshop app language per mechanic** — on sign-in Abu → Tamil, Janaka → English (changed from Sinhala, Logan 14:08), Usman → English (`WS_LANG` in kith-healthcheck.html; the language button still overrides); and a link can set it: `kith-healthcheck.html?lang=si` / `?lang=ta` (works with `&demo=1`).
- 5 Dec (Logan asked if Aisha picked up a customer's parts deposit): payment news now also catches "paid / sent / transferred the deposit (balance, money, payment)" — before, only "I've sent…", "deposit sent" and "sent £…" counted.
- 5 Dec (Logan: missed calls "must be texted, and sent to us … or into the sales CRM"): every missed call is also listed in row `__missed__`; **crm.html shows "📞 Missed calls" at the top of To call** (last 7 days, one per number) with Call / Spoke to them / No answer / Spam. The caller text + WhatsApp to advisers + Logan stay as before. Still needs the Fairfield feed switched on to start.
- 5 Dec (Logan: "if it's urgent make them take a picture"): tapping **Urgent** on a health-check item with no photo opens the camera straight away and shows "📷 Urgent — a photo is needed"; Finish was already blocked until every Urgent item has a photo + note.
- 5 Dec (Logan, walking through the workshop app on his phone): **intake** = one dash photo + one **walk-round video** (replaces the 4–6 photos; up to 50 MB ≈ 30–40 s, upload progress shown) + **diagnostic scan** (upload the machine's report as PDF/photo, or tick "Emailed from the machine") — missing video/scan asks before letting them finish. **Job card**: the paper-style job sheet is gone (no double entry) — left "Service facts": last service, timing belt last done (+ Due?), consumables used; mileage shown from check-in, technician = who's signed in. **Health check level is set by the adviser** on the CRM job screen ("Health check: 20/40/60", `j.hcLevel`, amber until set); the mechanic app shows just that check (not set → 20-point), mileage from check-in, only advisers/directors see "Upgrade". Practice cars have levels set.
- 5 Dec (Logan, testing the workshop app): **(1) one dash photo** — intake starts with "Take one photo of the dash"; the AI photo reader (same `AI_PROXY` as the CRM's invoice scanner) fills mileage, fuel and warning lights, the mechanic just checks them; photo saved as the dash photo. Can't be tested from Claude's sandbox (proxy unreachable) — check the first real one. **(2) Locking wheel nut + service book removed from the mechanics' intake.** Sarah asks the customer in the day-before reminder instead (`apBringText`): wheel/tyre/brake/suspension or service work → bring the locking wheel nut key; service/MOT → also the service book; bodywork → neither.
- 5 Dec (Logan: set Usman's PIN in Accounts → Staff, workshop app said wrong): workshop app now re-reads the staff list once on a wrong PIN (a PIN changed after the page opened works without closing it); Accounts staff save now asks for the row back and shows an error if the database stored nothing (0 rows) instead of looking saved.
- 5 Dec (Logan, phone screenshot "Broken"): **accounts.html on a phone** — page was wider than the screen (two-column grids + wide tables), so the header stopped halfway and Log Out sat on white. Phone CSS: header wraps (search full width), 2-col grids stack, 3–5-col tiles go 2 across, wide tables scroll inside their card.
- 5 Dec: **Workshop app practice mode** — `kith-healthcheck.html?demo=1` (`kith-ws-demo.js`): four made-up cars (booked Focus for check-in, Golf at check-in for diagnosis, BMW in progress with a job card, Corsa awaiting authority with extra work) so Logan can walk mechanics through check-in, job cards and the health check. Real sign-in/PINs; every job read/write stays in the page, photos and notifications aren't sent; yellow banner; reload = start again.
- 5 Dec (live, Logan's WhatsApp): the first bank question went to **Logan** on a Saturday about a £5,000 move to *kith cars Ltd* (Metro Instant Access). Fixed: bank questions go only to accounts staff who aren't directors (Sudha), only on their shift; transfers to/from KITH's own accounts are skipped; a reply like "Can you check Sudha" passes it to Sudha instead of being saved as the reason (and an already-saved one like that is ignored).
- 5 Dec: **Joseph's labour check** (`mgLabourCheck`, handbook): every sign-off Logan gets has a "🔍 labour check" line, and the estimator who priced it gets the same list at the same time — same line twice, a line with no hours, charged under book time / over 1.5× book, overlaps both charged in full (water pump + timing belt, flywheel + clutch, pads + discs, etc.), a part with no labour to fit it, parts but no labour.
- 5 Dec (live: a supplier's WhatsApp Business greeting "Thank you for contacting … please let us know how we can help" became a job with a price range): a chat that **opens with a business auto-greeting** is treated as a supplier (`apIsBizAutoReply`) — no job, no automatic messages, people only. Jobs the Autopilot already made from such chats at Intake / Price range / Labour go to **Lost — "Not a job — supplier"** (`apStepSupplierJobs`, every 10 min). Certified Plates added to the supplier names.
- 5 Dec: **Subcontractor "Ahmed MOTs"** (MOT testing station) added to the supplier & subcontractor directory — CRM defaults + Joseph adds it once to the shared `__directory__` row (`mgSeedDirectory`). Cars going to Ahmed for MOT: raise a Subcontractor booking (SO) on the job and pick Ahmed MOTs; Joseph already chases booking / day before / did it happen.
- 5 Dec (Logan: "build all four"), all start **6 Dec**: (1) **Morning voice briefing** `mgVoiceBrief` — Mon–Sat 07:45 (setting `voiceBrief`, "off" to stop) a ~1-min voice note to Logan via OpenAI text-to-speech (uses OPENAI_API_KEY; `TTS_VOICE` / `TTS_MODEL` optional) + the same words as text: today's bookings, workshop, ready to collect, sign-offs, money owed. Relay sends `document.audio` as a WhatsApp audio message. (2) **Photo check-in** `mgArrivalAsk` / `mgArrivalPhotos` — car checked in → workshop asked for mileage + dashboard/4-corner photos; photos/mileage sent back are saved on the job (`arrivalPhotos`, `mileageIn`, AI damage note `arrivalDamage`). (3) **Parts list on booking** `mgPartsDraft` — parts get every part on the job with qty/part no, grouped by the supplier we last bought it from; nothing is sent to suppliers automatically. (4) **Weekly scorecard** on by default Monday 09:00 with business numbers (`mgBizWeek`): new leads vs last week, booked %, paid jobs + average value, median speed to lead, invoices owed.
- 5 Dec (Logan: "chase Sudha comparing the statements — why is this money going out?"): **Aisha's bank check** (`aiBankWhy` / `aiBankAnswer`). Every payment OUT on the uploaded bank statements (accounts app → Bank tab, `kith_bank_tx`) from the last 45 days that isn't matched to a bill/receipt and has no reason → Aisha asks accounts (Sudha), one at a time, 09:30–18:30 Mon–Sat: "£250 went out on 28 Nov to EURO CAR PARTS (Metro) — what was it for?". Her reply (swipe or plain, "no idea" included) is saved on the line (`why`, `whyBy`, `whyAt`, `kc`) and shows in the Bank tab (💬 reason / ❓ no reason yet). "Don't know" or no answer after 3 asks → Logan told. The 6pm money summary counts money out with no reason. **Only works for statements uploaded to the Bank tab.**
- 5 Dec: **Christmas "we miss you" campaign** (`mgXmas`, row `__xmas__`): Logan texts Joseph "start the christmas campaign" (optional "300 a day"), "christmas campaign status", "stop the christmas campaign". Past retail customers (one per mobile, most recent first), 250 a day by default, 10:30–16:30 Mon–Sat until 23 Dec, £20 off if booked before 31 Jan, "Reply STOP to opt out". Skips open jobs, trade, complaints, opted out, cars gone, staff, anyone Sarah messaged in the last 14 days; never twice. **Pauses itself if over 3% reply STOP** (WhatsApp quality). Win-back/reminders skip anyone who got it in the last 30 days. Only customers in the pipeline's jobs are included — the old TechMan customer list isn't imported yet.
- 5 Dec (Logan: "I want to reply to 'has this customer paid?' … cash, bank transfer, not paid, part paid, payment plan … we must record it"): Aisha's per-job question now lists the answers; Sudha/Logan just reply (swipe or with the reg). `aiPayAnswer` records it on the job — `payStatus` (Paid / Part paid / Payment plan / Not paid / Disputed), `payMethod`, `payments[]` {amt, method, at, by}, `payBalance`, `payPromise`, `payPlan`, `payNotes[]` — and asks what's missing (how they paid, how much, when the rest is due, plan details). Paid → Review once the method is known. Reminders skip plans, disputes (Logan told) and promised dates; they go only after Sudha was asked about that job today. The 10am list is gone. Money summary uses recorded payments (by method) and lists payment plans.
- 5 Dec: **Joseph, from the handbook:** (1) a job reaching Booked → Sudha + parts get "📅 Booked in: KC · car · day/time · work" once (`mgBookedNews`). (2) "KC-2041 also needs rear pads" / "GX66OFU tyres worn" from staff → saved as an **upsell** on the job (`job.upsells`), Logan told, and it shows in the **Sales CRM → 💡 Upsells** tab with a call script; "Yes — add it" there → Joseph tells Sudha + the estimator to price it (`mgUpsellYes`).
- 5 Dec: **Aisha, from Logan's handbook:** (10am list replaced the same day — see above); from 12:00 Sarah sends friendly reminders only to the ones still unpaid (retail daily from day 1, **trade every 14 days**; nothing on a day Sudha wasn't asked; nobody who told Sarah they've paid in the last 3 days). "KC-1234 paid" / "PY1 paid bank" (or "paid" in answer to her chase) marks the job paid and moves it to Review. **18:00 Mon–Sat money summary** to Logan + Sudha: in today, invoiced, still owed (oldest), suppliers to pay, "say they've paid" to check.
- 5 Dec: **MOT / service reminders + 6-month win-back** (`mgLifecycle`, Joseph's run, once a day 11:00–17:00 Mon–Sat, max 25): MOT 330–345 days after one we did, service 335–350 days, win-back 180–240 days after the last paid job with £20 off if booked by end of next month. Skips open jobs, trade, complaints, opted out, cars marked gone; skips any automation already switched on in the Campaigns screen. Logan gets a one-line count.
- 5 Dec: **Missed-call text-back** (`missedCallFrom` in the relay → `apStepMissedCalls`): caller gets one text within a minute (once per 2 h), advisers + Logan told to ring back; landlines/foreign numbers just go to the team. Accident page + CRM script: courtesy car in 24 h **or we pay you £50**.
- 5 Dec: **referrals.html** (🎁 Referrals on the pipeline): codes sent, codes used, friends paid, credit owed (with 'Mark £20 used'), review requests sent + '★ They left one' tick, spin winners / claimed / voucher sent. Sarah now logs `spinClaimedAt` on the winning job.
- 5 Dec: four Christmas landing pages built in kithcars-v2 (PR #15, not merged yet): /christmas-service (20% off service voucher + free prize draw), /christmas-bodywork (20%), /starlight-offer (15%), /accident-management-offer (courtesy car in 24h).
- 4 Dec 23:xx: house rules / learning from corrections (Joseph live; Sarah after the adviser.ts paste). Test 88.
- 4 Dec 13:5x: live fixes — KC-3033 "oil 10L" was blocked by the self-check (renamed oil line looked like a removal); payment news fired on a customer weighing up a price — now only "I've paid / sent £… / all sent / payment made". Test 87.
- 4 Dec 13:3x: Joseph makes new jobs from WhatsApp (mgNewJob). Test 86.
- 4 Dec 13:2x: check-in tidy list shows KC numbers instead of TechMan numbers.
- 4 Dec 13:2x: Joseph changes part quantities ("oil quantity to 9 litres", "oil 9L", "oil filter qty 2"); "oil" = the engine oil, not the filter. Test 85.
- 4 Dec 12:4x: CRM split — Sales CRM page + CRM shows booked onwards only.
- 4 Dec 12:1x: live — Sarah answered photos with "voice notes don't play". Now she only mentions a voice note if one was actually sent; photos → "got the photos, passed to the team" + handover.
- 4 Dec 12:xx: mgScopeStep — work list + breakdown + not-included → customer YES. Test 84.
- 4 Dec 11:2x HOTFIX: the phone-chat booking confirmation repeated every minute (live, 11:14–11:2x). Now once per customer message (Script Property PB_<number>) and the job remembers the booking it confirmed (pbConfirmed).
- 4 Dec 11:xx: apStepPhoneBookings — books what the team agreed in a phone chat (live: "bring it tomorrow 9" → "I'll bring it at 10:30" sat unbooked).
- 4 Dec 10:4x: live — a customer who cancelled Wed (and again after the reminder) got "on your way?" + "we were expecting you". Fixed: apHeldForCancel in apStepOnWay; re-book check tightened; Sarah's "noted your cancellation" counts.
- 3 Dec 23:3x CRM **💷 Breakdown** on every job's estimate/invoice panel (`invBreakdownH`, internal, folded): labour per line — book hours, multiplier, charged hours, rate, total; parts — qty, cost each, markup (or rule: oil £/L, no markup), sell each, total; parts cost → profit; sub-total, VAT, total; warns if the job total ≠ the lines (adjustment).
- 3 Dec 23:3x **Plain YES / NO to Joseph — no codes** (Logan: "I don't want to be writing codes… just say yes or no"): a bare yes/ok/👍 or no answers what Joseph asked LAST — a read-back ("Reply YES to do it, or NO to leave it"; NO leaves it and says so) or a sign-off / "is it done?" (several waiting → the one he asked last). Single-job messages no longer say "Reply YES <reg>"; lists of several still name them. Tests pass.
- 3 Dec 23:xx: Joseph tasks (mgTaskDo / mgTaskStep), routed by role, chased, reported back; in the reports. Test 83.
- 3 Dec 23:2x **Joseph: read back, self-check, photos, voice notes, Lost** (Logan picked all four): (1) big invoice changes (£200+ off, £150+ off with a line removed, £500+ added, any rate change) are READ BACK with the whole new invoice (every line + total) and done on "CONFIRM KC-…" (no need to resend the message); every receipt now lists the whole invoice; (2) `mgSelfCheck` before saving — nothing put on twice, nothing taken off that wasn't asked, no labour line with no hours — else nothing saved and he says why; (3) photos staff send are LOOKED AT by Joseph's AI (`mgWithImages`, up to 3); (4) relay v9: voice notes turned into text (needs OPENAI_API_KEY — see Waiting); (5) Logan/Sudha can have a job moved to Lost (duplicate / not going ahead) — no customer messages after. Tests: manager 457, relay 29, autopilot 180.
- 3 Dec 22:4x **Joseph better at invoice edits (Logan: "Joseph needs to be better")** (kith-manager.gs + index.html): (1) "remove X in/from the description" / "rename labour X to Y" RENAMES the line — never removes it (live KC-1969 lost its whole timing belt labour this way); (2) AI rules: every request becomes a change or a question, never silently dropped ("labour for X" with no hours → priced by the Brain; "under warranty" → labour only); engine oil always in litres; "remove discount / adjustment" are commands; (3) when the total and the lines don't match, Joseph's reply warns the invoice will show an adjustment line and how to drop it ("KC-… remove adjustment"); (4) the invoice gap line below the lines now says "Agreed price adjustment" (was "Discount" — never was one). Tests 452. Not changed: Joseph still keeps a hand-set total by default (that's another chat's rule; changing it broke 11 tests) — ask Logan if every Joseph change should reset the total to the lines.
- 3 Dec 21:1x Invoice fixes by hand (Logan's asks, Claude in the CRM): KC-1969 timing belt labour 9h; KC-1893 camshaft carrier labour 4h; KC-1939 → Lost as a duplicate of KC-1969 (its invoice INV-1014 not to be used); KC-1872 / KC-1963 / KC-1969 labour lines rebuilt, adjustment lines gone. All need Make PDF again. Joseph back up 21:09.
- 3 Dec 21:0x **Joseph was down 20:46–21:0x** — `mgAnswers` crashed every run on Logan's multi-line WhatsApps (sign-off check regex used `.` which doesn't cross a line break → null → "Cannot read properties of null (reading '2')"). Fixed (`[\s\S]*`), test added (450). The autopilot heartbeat now records Joseph's error (`__msgcfg__.autopilot.last.managerError`) so this shows straight away. Logan's 20:48–20:54 messages for KC-1883/1882 (both Lost) and KC-1872 will now be read — KC-1872 was already done by hand (Claude): timing belt 12h, battery 1h, oil service 1h, vacuum pump 1.6h (warranty, labour only), £2,114.81, no adjustment.
- 3 Dec 21:0x Joseph (live KC-1872): (1) **adding labour to a job whose labour is one lump** (old TechMan: "Renew the timing belt kit: 12H", no lines) — the lump is kept as its own line first; before, the CRM put ALL the labour on the new line (0.5h battery showed £875 and the timing belt labour vanished from the invoice). (2) **"remove the agreed price adjustment"** understood — total becomes what the lines add up to. KC-1872 fixed by hand: timing belt 12h £840 + battery 0.5h £35 at £70/h, adjustment gone, total £1,889.69 → £1,854.41 (needs Make PDF). Tests 449.
- 3 Dec 20:5x Joseph: **engine oil added by WhatsApp goes on in litres** from the message at £12/L ("add oil, 10 litres at 12 per litre" had gone on as 1 L, live KC-1963); no litres → asked, not guessed. Live KC-1963 fixed by hand: oil 10 L, empty discount removed, and its total set to the line-by-line estimate (£1,507.83 → £1,867.33) — the old total was out of step with the lines after several WhatsApp changes, so the invoice would have shown an adjustment.
- 3 Dec 20:5x Joseph (kith-manager.gs, auto-deployed): **"remove the discount" is understood** (also take off / clear / no discount) — the discount comes off and the total goes back to the undiscounted price; a job with no discount gets "there was no discount". A trailing "And update" isn't read as a change. Live KC-1963 had come back "can't find 'remove the discount. And update'". Test added (444 pass).
- 3 Dec 20:0x **Oil rules now cover PAID and receivable jobs too** (Logan 19:55): `oilRuleSweep()` runs with the reprice sweep (on load + every 5 min) in Logan's or Sudha's CRM — every job except Lost / Later / stock orders: oil lines → £12/L ex VAT (whole fills → litres), Ford Tourneo wet belt → 10 L, total moved by the oil difference, logged ("job already paid" noted). Idempotent. `tourneoOilFix` no longer skips paid jobs. Runs the first time Logan or Sudha opens the CRM (this chat's browser link was offline).
- 3 Dec: Joseph follow-ups without a KC number, AI sees recent history, "remove part <exact name>" removes only that line (garbled duplicate lines). Test 82.
- 3 Dec 19:5x **Ford Tourneo + wet belt kit → 10 L oil** (`tourneoWetBelt`, `oilLitres`, `tourneoOilFix` on job open): any oil line on a Tourneo job whose work / parts / Brain lines mention a wet belt (or timing/cam belt kit) becomes "Engine oil — 10 L"; total moved by the difference at £12/L; paid / lost jobs left alone; logged.
- 3 Dec 19:5x Invoice/estimate PDF (`estDocData`): an engine-oil line with no cost typed is no longer dropped from the document — it shows as "Engine oil … — N L" × £12, matching the total (was: total charged it, PDF left it out → adjustment line).
- 3 Dec: labour rate only from "labour rate / per hour" (never litres/oil); big-drop + rate hold; swipe-reply [job] tag stripped; same message twice in 15 min = one note; job answers skip old question notes. Test 81.
- 3 Dec: Joseph AI-first reading of invoice changes (test 79); "no markup" parts; "inc vat" on an added part is turned into ex VAT; "KC-#### send me the pdf" → Joseph sends the latest invoice/estimate PDF as a WhatsApp document, or says Make PDF if it's out of date (test 80).
- 3 Dec 19:5x **Oil re-price run (live, Logan asked):** 93 unpaid jobs with engine oil (every stage except Lost / Later / Paid; stock orders and 20 L barrels left out) — oil lines set to £12/L ex VAT (whole-fill lines turned into litres from the name or engine size), totals moved by the oil difference: 76 totals changed, net +£722 inc VAT (biggest +£62, biggest −£19). Each job logged "🛢 Engine oil set to £12 a litre" + `oilRepricedAt`. Server checked: 93/93.
- 3 Dec: Joseph reads the remove word at the end ("water pump part and labour remove"), "X part and labour" = both, ignores "not changed" complaints, ignores (brackets) in line names when matching; "add hours X 2" makes a line called X. Test 78.
- 3 Dec 19:4x **Engine oil = £12 a litre ex VAT, always** (`oilPerLitre()` in index.html `applyMarkup`, `mgOilPerLitre()` in kith-manager.gs `mgMarkup`): whatever cost is typed, every customer type; price-list tap fills £12; Cost column says "Oil · £12/L". Override: `KITH_SOP.oilPerLitre`. Existing jobs re-priced live in the same session (see next line).
- 3 Dec: Joseph answers questions about a job ("KC-#### has this been updated?", "what's the total?") — says if the last change went in, what's on the job, total inc + ex VAT — instead of "couldn't make this change". Test 77.
- 3 Dec: Joseph reads "we don't need (parts of) X", "X isn't needed", "no need for X", "didn't use X" as remove X (live KC message wasn't understood).
- 3 Dec: Joseph now holds any removal that takes more than £250 / 25% off a job until the sender re-sends with CONFIRM (after a part was wrongly removed earlier). Test 76.
- 3 Dec 18:5x Joseph reads misspelt change words ("ammed/ammend" → amend, "reduse", "chnage") and "amend/adjust … labour … to 9 hours from 6" (live KC-1969). Tests 408.
- 3 Dec 18:5x Joseph bulbs: the number of bulbs comes from the message ("2 bulbs", "both"), default ONE — never from how many bulb part lines are on the job (KC-1922 showed ×3); duplicate bulb lines trimmed; a job that already has the bulb line + another "add bulb" → "is this a SECOND bulb?" question, nothing changed; "price is wrong" ignored. Exact £20/£40. Tests 407.
- 3 Dec 18:3x **Reminder to a customer who'd cancelled** (live): apStepReminders now reads the WhatsApp chat (apCancelledInChat) — a customer cancellation, or KITH replying as if it's off ("if you need us for the future"), since the booking → no reminder, job logged "🔕 move to Lost", Sudha + Logan pinged. Re-booked after cancelling → reminder still goes. Autopilot tests 180.
- 3 Dec 17:3x Joseph: ANY change naming a bulb (a price, "add bulb replacement", "fixed price") = the fixed bulb supply & fit line (£20 inc VAT each), bulb not charged again; never cost + markup (Logan: "just add bulb replacement"). Idempotent. Tests 404.
- 3 Dec 17:3x CRM `sudhaRange`: **Sudha can move any job from Sign-Off (5) up to 18 · Accounts**, to any stage up to Accounts, back, or Lost. Sign-off / customer-approval checks are a warning for her (OK = move anyway), like Logan. Green "→ Move to 18 · Accounts" button on those jobs. Replaces the expired one-night rule.
- 3 Dec 17:3x Joseph: a remove for something he already took off (seen in the job's past change results) says "ℹ️ already removed earlier, nothing to do" instead of "Couldn't do" (live KC-1893 resend). Tests 399.
- 3 Dec 17:3x Joseph (live KC-1969: "…on the labour description" removed the WHOLE timing belt + water pump line, −£594): wording edits are never removals; a remove that only partly matches a long labour line asks "remove that WHOLE line?"; "undo KC-xxxx" on a closed job undoes that job (was: the last live one). Bulbs follow the £20 inc VAT supply & fit rule (one fixed line, bulb inFixedPrice). Tests 397.
- 3 Dec 17:2x Joseph hours changes: every key word must be in the line ("timing belt" never lands on "…wet belt service"; generic words like "replacement" don't pick a line); hours for a line the job hasn't got → "there's no 'X' labour on this job — to add it send 'add 8h X'". Tests 388.
- 3 Dec 17:1x Joseph amends closed jobs by KC number (reads the row on its own); a KC-named message always gets a reply ("couldn't — why" if unreadable). Reads "need to add X 28 ex vat and Y 24.17 ex vat", "4 pounds a litre plus vat", "add X 136.12 ex vat, <next change>", "labour hours reduce from 11 to 8". Tests 385, phrases ok.
- 3 Dec 15:5x Joseph (live: KC-1745 got one junk labour line "…but reduce the timing belt hours to — 10h" +£840 — Logan told to send "undo"): "but" splits changes; "add X for labour and parts" = a Brain-priced job; "X can be 4 hours" sets the hours of the line being added in the same message; a line name holding another instruction (reduce/but/to N) is never added. Tests 381.
- 3 Dec 15:5x Joseph (live KC miss): "remove the vaccum pump" no longer also removes the water pump (typo-tolerant word match; several lines matching only the same common word = a "which one?" question); "to 4 hours from 7 hours" reads the 4; misses say "Couldn't do … Labour on the job: … Reply with the line name" instead of "passed to the estimator". Tests 378.
- 3 Dec 15:4x **Joseph: long invoice messages** (live misses): removals no longer shift the lines under an hours/price change (was "labour line not found" and nothing done); split on ", then" / "then" / ", reduce|adjust|remove…"; "plus vat" = ex VAT; "unit price"; fillers ("it wasn't done so", "make sure it's updated too") ignored; a KC number for a closed job (paid/done/lost — not on the live board) now gets "it's closed, open it in the CRM" instead of silence. Tests 374.
- 3 Dec 15:2x **Sarah emails estimates** (mgSendByEmail + apSendEmail): on Logan's YES an email-preference customer gets an email from the KITH Gmail with the estimate PDF attached, total ex + inc VAT; job marked quoteSentVia=email; no email on the job → Logan told. Everyone else still WhatsApp. Tests 370 / 173.
- 3 Dec 15:1x Joseph adds a missing part when given a price ("bulb to 15 plus markup" on a job with no bulb part → bulb added; with "both labour and the bulb, fixed price" its fitting labour comes off). Only for real prices ("to"/"="/£/markup) — never "called him at 3". Tests 366, phrases ok.
- 3 Dec 15:0x When Joseph can't make an invoice change he now says WHY and lists the job's parts and labour lines (with an example using the KC number), instead of "couldn't work out the invoice change" (Logan: a bulb change on a job with no part called 'bulb').
- 3 Dec 15:0x Joseph receipts: part/labour lines say ex VAT, the total line always shows (inc VAT and ex VAT); AI told never to write a bare £. Tests 362.
- 3 Dec 15:0x **Joseph receipts lead with the KC number** ("KC-1870 · reg", no make/model — make field had junk like a company name) (Logan). **Fitted price on a job with one lump of labour (no lines)** now takes the labour to £0; with lines that don't name the part he asks which to remove instead of staying silent (live: two bulb jobs kept their labour). Tests 360.
- 3 Dec 14:5x **Old chases no longer grab replies** (live: a reg Logan never mentioned got "Standard markup"): a reply that doesn't name the car (or swipe onto the chase) only counts as a chase's answer within 2 h and if Joseph hasn't sent that person anything newer since; naming the reg always works. Tests 357.
- 3 Dec 14:5x **Joseph: fitted price + swipe-replies** (live): "both labour and the bulb, it's a fixed price" / "fitting included" / "no labour" with a part price = the part price is the whole price, so that part's fitting labour line comes off (Logan: "15 plus markup is the whole price for the bulb and the fitting"). A swipe-reply to a Joseph message that isn't about a job ("Standard markup" onto his question) is never filed as the answer to a chase on another car. Tests 354.
- 3 Dec 14:5x **Joseph reads "bulb price change 15 plus markup get the invoice amended"** (live miss): "plus/with/+ (the usual) markup" and "get/amend the invoice" are taken out before reading (part price is always cost + markup); "price change 15" = "to 15"; sentences and " - " split into separate changes so one unclear bit doesn't lose the rest; the AI never asks which markup. Tests 351.
- 3 Dec 14:4x **Joseph no longer guesses the job** (live bug: "Joseph I need invoices amended" was filed on a car he'd chased Logan about). Requests to Joseph ("I need…", "get the…", "amend the invoice…") are never taken as a chase answer, and the AI asks "Which job? Send the KC number or the reg" instead of guessing. Tests 347.
- 3 Dec 10:4x **Two Joseph chases (Logan, voice)** (kith-manager.gs, auto-deployed): (A) `mgCallStep` — every lead Sarah followed up ("still interested?") with no reply since goes to **Elvis** (else first adviser) as a numbered call list with name, reg, car, KC, number and price given; each follow-up asked about once; Mon–Sat 8–5, a list at most every 2 h; his answers ("1 booking Friday") are filed on the job by the AI. (B) `mgGarageStep` — jobs at Intake/Range/Labour/Parts/Sign-off whose car is already here (arrived, mechanic, additional work, or same reg in check-in/in progress) go to **Sudha** as a list to push on (again after 3 h if still stuck); sign-offs among them also go to Logan. Tests 344 / phrases / 173.
- 2 Dec 23:5x **Joseph understands typos and poor grammar** (kith-manager.gs, auto-deployed): `mgFixWords` puts misspelt words right against his own words + that job's line/part names before reading a change ("remoev the brake grese", "milage", "invoce number", "take of the diagnostc"); `mgJobsForReg` finds a car from a reg one slip off (O/0, I/1, a letter missed/swapped) only when exactly one open car is that close; the AI is told to expect typos / second-language English / voice typing, and writes invoice notes in the standard phrases so they always apply. Tests 334 / 30 / 163.
- 2 Dec 23:4x **Two Joseph fixes so the last hand-fixes go by WhatsApp** (kith-manager.gs, auto-deployed): (1) "invoice number to KI…" now works when it was wrongly typed K1… (was treated as the same number and ignored); (2) "<line> N hours" on a labour line that was wrongly set to a fixed £ puts it back to hours at the job's rate (was refused as "a fixed price"). Tests 321 / 30 / 163 pass.
- 2 Dec 18:3x **Auto-deploy is live** — run #1 green (code pushed), `DEPLOYMENT_ID` secret added 18:38. **Logan never pastes Apps Script again**; every "paste kith-manager.gs" item in this file is now done by the merge itself. CLAUDE.md rule 7 updated.
- 2 Dec 18:4x **Auto-deploy to Apps Script** (`.github/workflows/apps-script-deploy.yml`, `tools/apps-script-sync.js`,
  `apps-script.json`): every merge to main that touches the relay / autopilot / manager / sop-joseph files runs the tests,
  pulls the "KITH whatsapp" project, swaps in the 4 repo files by name, refuses if anything else is in there (e.g. kith-feeds)
  or the files clash, pushes, then gives the relay web app a new version. Logan set up clasp + the `CLASPRC` secret 18:31.
  The relay web app's Deployment ID lives in the `DEPLOYMENT_ID` secret (not in the public repo — it's the WhatsApp webhook address).
- 2 Dec 17:2x **Sudha's undo + repeat replies** (kith-manager.gs): "Joseph i want you to undo this job number: KC-…" wasn't
  seen as an undo, and Joseph's AI told her "only Logan can undo/move jobs" — 3 times (16:42, 16:46, 16:56). Now any short
  message from Logan or Sudha with "undo" is an undo; the AI is told Sudha has the same rights as Logan (moves, invoice and
  estimate changes, undo; only sign-offs are Logan's); and a message Joseph has answered is marked used at once so it's never
  answered again. Test 56. Needs the `kith-manager.gs` paste.
- 2 Dec 15:4x **"undo" for Joseph's invoice / estimate changes** (kith-manager.gs `mgUndoStep`, Logan: "can we not just say undo"):
  every WhatsApp change now saves the job's lines, parts, totals and invoice fields first (`ijUndo`); "undo", "KC-… undo" or a
  swipe-reply "undo" from Logan or Sudha within 24 h puts them back and says so (Make PDF again). A plain "undo" from Logan
  right after a check-in tidy answer still undoes the check-in batch (whichever was newer). Changes made BEFORE this paste
  have no saved copy — those are fixed by hand. Test 55. Needs the `kith-manager.gs` paste.
- 2 Dec 15:3x **Stress test of Joseph's message reader — 109 real-world phrasings** (new `kith-phrases.test.js`, run it
  with the others). Found and fixed 17: "brake grease should be £2" / "make the brake grease £2" / "brake grease £2" /
  "pads cost £35" / "diagnostic should be 45" were read as the WHOLE TOTAL or missed — now a message naming one part or
  labour line + a price sets that line; "… please" at the end broke it; "oil to 25" (oil filter or engine oil?) is now
  asked, not guessed; "5W30 oil £28" lost the 5W30; "pads to £35 and discs to £80" now does both; "take the engine oil
  off" now removes; **"KC -1985" (Sudha's spacing) wasn't recognised**; **a bare "done", "ok" or "yes" during a check-in
  batch cleared all 10 cars** — now it must name letters / all / rest ("gone", "here", "lost" alone still work).
  Kept as designed: "remove the brake pads" removes the part AND its labour line. Needs the `kith-manager.gs` paste.
- 2 Dec 15:1x **Live bug fixed — "brake grease to £2" set the brake LABOUR to £2** (kith-manager.gs `mgIjParse`/`mgIjApply`):
  "X to £N" only looked at labour lines. Now parts are matched too and the better match wins (tie → the part, unless the
  message says labour). A part price given this way is the COST; Joseph adds the markup (Logan). Test 54. Needs the
  `kith-manager.gs` paste. The job's labour has to be put back by hand in the CRM (old value is in Joseph's change message / job log).
- 2 Dec 14:37 **Logan pasted `kith-manager.gs`** (matches main at #370: name lookup, Sudha's invoice fixes, KC-not-a-chase-reply). Don't re-ask. Staff guide + video for Sudha/Elvis made (Claude doc "Using Sarah, Joseph and Aisha").
- 2 Dec 14:4x Stress test (read-only): all 8 test suites pass (≈2,200 checks + 1,482 stress); every page and Apps Script file builds; CRM loads 2,022 jobs; no duplicate invoice numbers (next INV-1006); Joseph v3.3 + autopilot running (14:27 / 14:22). Found: Brain down (see Waiting), J032899 bad total, check-in tidy batch waiting on Logan since 01:04, 48 open jobs with no reg, 232 open with no customer type, 4 bookings in the past not checked in.
- 2 Dec 14:3x CRM: when the Brain doesn't answer, the job says "the Brain is not answering (down on Supabase, not your internet) — tell Logan; price by hand" instead of "Failed to fetch" (job panel + Ask-the-Brain line).
- 2 Dec 14:0x **"Joseph move KC-… to accounts" was filed on another car** (kith-manager.gs `mgReplyAfter`): Logan's message was
  taken as his answer to an open chase on a different reg. Now a message that names another job by KC number, job id, invoice
  number or swipe-reply is never that chase's answer. Checked live: KC numbers are unique (2,021 jobs, no duplicates) and each
  points at the right job. Test 53. Needs the `kith-manager.gs` paste.
- 2 Dec 13:5x **Sudha's invoice request fixed** (kith-manager.gs `mgIjParse`): "Please add DPF solutions …" wasn't read (polite
  lead-ins now dropped); "Invoice number : K1…" given as a REFERENCE was written over the job's invoice number (now only changes
  with a change word, and K1…/KI… count as the same); an invoice number (KI…, K1…, INV-…) now finds its job like a reg/KC/name;
  anything not understood ("delete pricing") is reported back, not guessed. Test 52. Needs the `kith-manager.gs` paste.
  **One job's invoice number was overwritten this morning** — Logan/Sudha to set it back (instructions in chat, not here).
- 2 Dec 13:0x **Staff roles follow the staff list** (`index.html`, live): the saved login kept the roles a person had when they first logged in on that device, so a role added later never reached them. Now refreshed from the staff list on every load. Checked: Elvis (adviser + parts + estimator) can raise/edit POs and SOs and move POs to Raise / SOs / Raised. Moving a job INTO POs to Raise still needs Logan's sign-off and the customer's OK (by design).
- 2 Dec 11:4x **"Not signed off" block → one tap asks Logan** (`index.html` live; `kith-manager.gs` needs the paste). Live: an adviser couldn't move a job past Sign-off to raise the PO (parts already ordered) and had to screenshot it to Logan; the popup told him to press Approve, which only Logan can. Now the block asks "Ask Logan now? Why is it urgent?" → `j.signoffAsk` → Joseph WhatsApps Logan the full sign-off within a minute (7am–10pm), headed "⚡ <name> is waiting on this sign-off — <why>", once per ask (no repeat for 30 min). Logan's YES/NO → the asker is told straight away. The block itself stays (no PO before sign-off + customer OK). Test 51.
- 2 Dec 01:1x **Swipe-reply to Joseph = that job** (Logan: "just reply to the message saying done"). Relay keeps `replyTo` (Meta
  `context.id`); autopilot keeps WhatsApp id → job in row `__waref__` (newest 800; CRM skips it); Joseph adds "[job <id>]" to a
  reply that quotes one of his job messages, so "done", "mileage 4321", "move to accounts" act on that job. "Needs you" pings are
  now sent about their job. Test 49. **Pasted + deployed by Logan 2 Dec 01:10** (relay, autopilot, manager) — don't re-ask.
  Only works for messages Joseph sends from now on.
- 2 Dec 01:0x **Live misfire fixed — check-in tidy** (kith-manager.gs `ciParse`/`ciStep`): Logan replied "Job is done and complete" to a
  "Needs you" ping and Joseph took it as "all gone" → 10 old check-in cars moved to Work complete. Now a check-in answer may only
  use check-in words (letters A–J, here/gone/lost/all/rest…); anything else goes to Joseph's normal reply. **"undo"** puts the last
  answered batch back in check-in and asks again. "Needs you" pings now carry the reg + KC number so "job is done" can be tied to the
  job. Test 48. Needs the `kith-manager.gs` paste. Swipe-replies: done 01:1x (below).
- 2 Dec 02:3x **One reg, several open jobs → Joseph asks which** (`kith-manager.gs`, needs the paste). Invoice/estimate changes, YES/NO sign-offs, moves and notes: if the reg matches 2+ open jobs he never guesses — "🧭 <reg> has 2 open jobs — which one? 1) KC-… what · stage · £…" and holds it. Reply "1"/"2"/the KC number → done on that job (fast pass). A KC number in the first message skips the question. No answer in 2 h → one reminder; dropped after 24 h. Also: a reg-first invoice change now works whether Logan last spoke to Joseph or Aisha, and one message is never handled twice. Test 45; manager 266 ✓, stress 1 481 ✓.
- 2 Dec 00:5x **Joseph no longer waits a whole extra minute** (kith-manager.gs `mgFastReply` + kith-autopilot.gs `apJosephQuick`): runs take 50–100 s, so a staff WhatsApp that landed mid-run was skipped by the fast pass and waited for the next run. Now it leaves a flag and the run answers it first thing (before Sarah's AI work) and again at the end. Test 47. Needs the `kith-manager.gs` AND `kith-autopilot.gs` paste.
- 2 Dec 00:5x **Joseph knows KC numbers** (kith-manager.gs): live bug — Logan gave a KC number and Joseph only knew internal job ids and listed 6 jobs. Now KC numbers are in his context, a KC number in a message picks that job, and he never guesses between jobs on one reg. Needs the `kith-manager.gs` paste.
- 2 Dec 00:4x **Live bug fixed (kith-manager.gs `mgIjParse`):** Joseph read a job number in his own note ("approved quote … J400001") as "total £400,001" → asked for £559,734 inc VAT (the typo guard stopped it; nothing changed). Letter+digit codes (job nos, regs) are never money now, and an "approved quote" line is ignored. Test 44. Needs the `kith-manager.gs` paste.
- 2 Dec 01:45 **WhatsApp edits on the ESTIMATE** (`kith-manager.gs` + one regex in `index.html`; manager needs the paste).
  "YES <reg> + a change" (e.g. "Yes AB12CDE add wiper blades it costs 12 pounds") → Joseph makes the change on the estimate
  FIRST, then approves the NEW total; reply shows old → new. "NO <reg> + a change" / "<reg> + a change" on a job in sign-off →
  changed, Logan asked YES again at the new total. Jobs before accounts (booked etc.) → "estimate changed" (+ "the customer was
  already sent £X — let them know" when it went out); jobs in accounts → the invoice, as before. Same rules (hours, parts at
  cost + markup, Brain jobs, typo guard); Logan / Sudha only; a failed change approves nothing.
  **Sarah never sends a stale PDF now:** an estimate PDF only counts if its total matches the quote (`mgFreshEstDoc`) —
  otherwise the approved quote waits and the estimator is asked to remake it.
  **Two bugs fixed:** (1) **a YES for one sign-off could approve ANOTHER waiting sign-off a minute later** (the reply was re-read
  next run and the "only one waiting" shortcut took it) — sign-off replies are now single-use across runs; (2) "12 **po**unds" was
  read as PO number "unds" — PO rule fixed in Joseph AND the CRM's "Ask Joseph" box. Tests 254 ✓, stress 1 481 ✓.
- 2 Dec 01:15 **WhatsApp invoice changes answered within seconds** (`kith-manager.gs`, needs the paste). From Logan / Sudha a
  message that starts with a reg ("AB12CDE total 450 inc vat", "AB12 CDE add part bulb £4.50") and reads as an invoice change
  goes straight to the invoice editor — no "Joseph," needed, no AI round trip — and the instant (relay) pass changes it and
  replies. Invoice notes made while Joseph answers other messages are applied + reported in the same pass (`mgInvoiceNow`),
  not the next minute. Anyone else's "reg + total" isn't an invoice change; "reg + looks good" isn't taken as one. Tests 244 ✓.
- 2 Dec 00:55 **Full WhatsApp invoice edits, no CRM open** (`kith-manager.gs`, needs the paste). On top of #347, Joseph now also:
  changes a job's hours ("clutch 4 hours" — at the job's own hourly rate), removes a job or part ("remove the brake pads" —
  same matching as the CRM), adds a part at COST with KITH's markup (CRM rules moved server-side: ladder from the live SOP
  `kith_sop_config`, AA/warranty/insurance %, oils/tyres/MOT at cost), adds labour with hours ("add 1.5h wheel alignment"),
  adds a job priced by the Brain + SOP ("add a timing belt" — hours, labour and its parts). New total = old total + the CRM
  price difference (keeps a hand-set total). Applied straight away; Logan/Sudha get the new lines + old → new total + link.
  Not understood → told straight away with examples. Still left for "Use this": discount on the job, MOT fee line, totals
  < ⅕ or > 5× (typo guard), hours > 40, parts > £5,000, Brain can't price it. Bug fixed on the way: removing an hourly line
  on a job with no stored hours total took off ALL the labour. Tests 238 ✓, stress 1 481 ✓ (incl. 300 random requests).
- 2 Dec 00:30 **Build queue #1: Joseph changes invoices with no CRM open** (`mgInvoiceServer`, kith-manager.gs). From Logan/Sudha's
  WhatsApp notes he now does himself: mileage, PO / order number, payment terms, invoice number, invoice note, labour rate,
  a labour line's price, "total £X (inc/ex VAT)" — same rules as the CRM box, total = quote ± labour change × VAT, PDF marked
  to remake, the person told what changed + new total. Left for an open CRM ("Use this") and the person told why: parts
  added/removed, a job with a discount, the MOT fee line, a new total under 20% / over 5× the old one. Tests 230 ✓, stress ✓.
- 23:55 **Every customer on the CRM** (`kith-autopilot.gs` apStepToCrm + `kith-manager.gs` intake check): Sarah was selling
  to people who never reached the CRM. Tests: autopilot 163, manager 201, agents stress 2308 ✓. Auto-send also skips jobs with
  no mobile (on top of the 00:10 once-per-job fix). Needs the manager + autopilot paste.
- 23:5x Logan's answers recorded: handover routing rule (Decisions) + build queue in order (Requests).
- 23:5x Joseph v3.3 `ciStep` (+ `noCustomerMsg` guard in mgCustomerOk) (kith-manager.gs): check-in tidy — the ~71 cars in check-in before 2 Dec go to Logan 10 at a time; gone → Work complete (no customer message, Sudha invoices), here → kept + never asked again, lost → Lost. Runs until 20 Dec. Tests 218 pass. Needs manager paste.
- 23:5x Handover tidy: line 1 of each Apps Script file names it (RELAY / AUTOPILOT / MANAGER / SOP-JOSEPH / FEEDS = own project); relay + manager version headers corrected (comments only, no paste needed for this alone); Waiting list de-duplicated; contradictions between the three handovers settled above.
- 00:10 Stress test round 2 (`kith-agents.stress.js` sections 6–15) found and fixed in `kith-manager.gs`:
  **one waiting sign-off messaged Logan every 30 min all night (48 a day)** → now 8am–8pm only, reminders 30 min / 1 h / 2 h / then every 4 h (6 a day);
  **auto-approved quote with no mobile told Logan every minute** → once per job, no retry;
  **a failed read of Joseph's memory made him run blank and resend things** → he skips that minute;
  **WhatsApp sign-off edits accepted silly numbers** (£0, 9999 hours, £10m) → refused with a "looks wrong" reply;
  a run whose state save failed no longer resends what it already sent. Manager tests 202 ✓, stress ✓. Needs the `kith-manager.gs` paste.
- 23:3x Joseph v3.2 (kith-manager.gs) + relay fast-pass hook (kith-relay.gs). Tests: manager 201, relay 29.
- 23:35 **Fix-the-leaks pack** (growth-pack): Joseph auto-approves retail mechanical quotes ≤ £300 (`kith-manager.gs`);
  Sarah's day-after-payment review + referral message (`mgReviewAsk`, template `kith_review_request` mapped in `kith-autopilot.gs`);
  day-14 win-back follow-up (`AP_FOLLOWUP_DAYS` [2,5,7]); new **kith-funnel.html** (director PIN): leads → reply (median time) →
  priced → CRM → booked → paid, biggest leaks, by channel, by week, plus sign-off backlog £. Tests: manager 195, autopilot 153,
  agents stress 2254 ✓. Needs the manager + autopilot paste.
- 23:55 Stress test round 2 (`kith-agents.stress.js`, now 2 308 checks): reports exactly once per slot (missed minutes, double runs), random database failures, clashing runs, who gets asked (Sudha/Logan/weekends), 200 waiting chats, regs/emoji/other alphabets, AI context size with 3 000 jobs — all held. Found and fixed: **WhatsApp sign-off edits accepted silly numbers** ("price £0", "labour 9999 hours", "£9,999,999") — now refused with a "looks wrong, change it in the CRM" reply. Needs the `kith-manager.gs` paste.
- 23:2x Workshop app v2.2 — 'To check' only shows cars in the workshop (check-in, waiting on customer, in progress) or booked for today; stock/consumables orders never show to mechanics.
- 23:2x `josephInvoiceWorker` (index.html, live) + `mgInvoiceNews` (kith-manager.gs). Tests 179 pass.
- 23:45 Stress test round 2 (with the new "👍 Got it" receipts): **one staff reply could answer several jobs' chases, one per run, each with its own receipt** — replies are now single-use across runs (`usedMsgs`); a reply picked up later than 30 min gets no receipt (no 3am "Got it"). `kith-agents.stress.js` 2 254 ✓, manager tests 175 ✓. Needs the `kith-manager.gs` paste.
- 23:1x Joseph/Aisha: a message taken as the answer to a chase now gets a receipt naming the job
  ("👍 Got it — REG: "…" is on the job. If that was about a different car, send it again with the reg").
  Logan's 23:01–23:02 messages were taken as chase answers silently — looked like Joseph ignoring him.
  Also: Joseph's 22:56 reply to Logan failed at Meta with (#131000) Something went wrong (one-off).
- 23:1x KITH Chats + old inbox: "Put in CRM" / Log call link to the customer's open job (same mobile)
  instead of making a new card. Live on GitHub Pages.
- 23:30 **Stress test for Joseph & Aisha** (`node kith-agents.stress.js`, 2 119 checks): busy week (250 jobs, every 10 min, random staff replies), broken/hostile AI, sign-offs from the wrong person/reg, Aisha with garbage data, 2 500 jobs. Found and fixed: **one job with a bad booked time (e.g. "25:99") crashed Joseph for everyone** — now skipped and noted; "you've missed messages" warnings only during the person's hours; AI replies capped at WhatsApp size; junk/very long customer names → "Hi there". Needs the paste of `kith-manager.gs` + `kith-autopilot.gs`.
- 23:0x Autopilot: `apOpenJobFor()` — handovers and bookings use the customer's open job (same mobile,
  not done/lost/merged) instead of a new reg-less `JL…` job. Tests 151 pass. Needs autopilot paste.
- 22:55 Pricing brain + bodywork rulebook deployed by Logan. STJ no-chase rule in `kith-manager.gs` (pasted 22:57). Tests 174 ✓.
- 22:48 Logan pasted the latest `kith-autopilot.gs` + `kith-manager.gs` and submitted the Meta template `kith_quote_follow_up` (Utility, English UK) — follow-ups, no supplier replies, one conversation per number now live; follow-ups outside 24h start once Meta approves.
- 22:45 **Website (kithcars-v2) PR 12 + 13 merged.** Accident claim form → CRM job at 1 · Intake + Qdos PDF from the claim email. Bodywork quote asks about the next panel and charges blends; website fallback prices set to the 1 Dec rulebook (panels £250, bonnet/roof/boot/rear quarter £300, scratches full price, dents +£50/+£100, SUV +£20, trim £100, blends £50). Website tests pass. kith-crm PR #222 (Meta lead emails) is superseded — main's kith-feeds.gs already reads Meta alerts.
- 22:5x Joseph/manager: "Sarah asks Logan" (`alStep` at the end of kith-manager.gs). Tests 170 pass. Needs manager paste.
- 22:55 **Joseph/Aisha follow the conversation:** the AI now sees what Joseph/Aisha last sent that person (outbox, 48 h)
  and the jobs in it, so "make this clearer / what does each involve" is answered about those jobs, never "which job?".
  **Invoice changes on WhatsApp** (Sudha/Logan → Joseph/Aisha) are saved as `accountsNotes` on the job and show under
  "🧭 Ask Joseph to change the invoice" in the CRM with **Use this** (fills + previews → one-tap change, marked done) or
  Dismiss. `kith-manager.gs` (pasted by Logan 22:50, running clean) + `index.html` (live). Tests: manager 163 ✓.
- 22:40 Sarah replied over Logan's phone message because the customer had **two chat records** for one number (echo saved on one, the customer's reply on the other). `kith-autopilot.gs`: Sarah now reads all records for a number as one conversation (phone stop, staff check and her context). Needs the autopilot paste.
- 22:35 `kith-autopilot.gs`: Sarah's 2-day / +5-day follow-ups on quiet priced chats; suppliers never get a Sarah reply. Needs the autopilot paste + the Meta template.
- 22:20 Trade contacts set in KITH Chats (the B2B garage manager, a supplier, the STJ contact) — Sarah and the
  automatic messages stay out. Mobiles added to 2 of the 4 "no mobile" jobs from those customers' earlier jobs.
  Relay v8 pasted by Logan.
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
