# KITH Autopilot — WhatsApp that sends itself

**What it does:** every minute, with nobody logged in, it:

1. **Triages new inbox messages.** Retail mechanical enquiries get their instant price range. Everyone else gets a short "we've got your enquiry" reply, and the right person gets a WhatsApp ping. Anything ambiguous waits for Logan.
2. **Sends the instant range** for retail jobs typed in on the intake form.
3. **Sends everything waiting in the outbox.** That includes the quote you approve at sign-off, which goes with the KITH estimate PDF attached (never the TechMan one — that comes after booking).

**What it never does:**
- Send a range to trade, AA, warranty, insurance, fleet, comebacks, walk-ins, BMG, MOT-only, tyre-fit-only or recovery jobs.
- Send a range on a "diagnostic first" (safety) job, or when the Brain raises a safety concern.
- Send anything older than 24 hours.
- Reply twice: while it's running, the inbox page stands down.

The code is in `kith-autopilot.gs`, with 56 checks in `kith-autopilot.test.js`.

---

## The one switch

It's the Script property **`AUTOPILOT`** in the Apps Script project:

| Value | What happens |
|---|---|
| `test` *(default)* | It triages and works out ranges, but **nothing goes to a customer**. Job logs say "Autopilot (test mode) would send the range £X–£Y". |
| `on` | It sends for real. The inbox then shows "WhatsApp is live". |
| `off` | It does nothing. |

The inbox shows a banner telling you which mode it's in and when it last ran. If it ever stops, the banner goes red and the inbox page takes over again.

---

## Setting it up (one time)

### 1. Meta: the WhatsApp Business account (Logan)

1. Go to **business.facebook.com** and use the KITH business account (the one with the Facebook and Instagram pages).
2. Go to **developers.facebook.com**, then **My Apps → Create app**. Choose type **Business** and add the **WhatsApp** product.
3. Under **WhatsApp → API Setup → Add phone number**:
   - Use a number that is **not** on the WhatsApp app right now. Moving the current business number over takes it off the WhatsApp Business app.
   - Verify it by SMS or call, and set the display name to **KITH Cars**.
4. Copy the **Phone number ID** shown on that page. This is your `PHONE_ID`.
5. Make the access token:
   - Go to **Business settings → Users → System users → Add**, with the Admin role.
   - Choose **Assign assets** and give it the app and the WhatsApp account with full control.
   - Choose **Generate token**, pick the app, set expiry to **Never**, and tick `whatsapp_business_messaging` and `whatsapp_business_management`.
   - That token is your `META_TOKEN`.
6. In **WhatsApp Manager → Payment settings**, add a card. Meta charges a small amount per template message. Check the current UK rate there.
7. Do **Business verification** under Business settings → Security centre. Until it's done, Meta limits how many new customers you can message a day.

### 2. Submit the message templates (WhatsApp Manager → Message templates)

Settings for every template:
- Language: **English (UK)**
- Category: **Utility**
- Use the name exactly as written below.

A template is only used outside Meta's 24-hour window, for example for a website lead who hasn't messaged you on WhatsApp. Approval usually takes minutes to a day.

| Name | Body (copy exactly) | Sample values |
|---|---|---|
| `kith_price_range` | Hi {{1}}, thanks for getting in touch with KITH Cars. Jobs like this usually come to between £{{2}} and £{{3}} including VAT. If that works for you, just reply YES and we'll put together your exact quote. | Sam · 180 · 250 |
| `kith_estimate` | **Header: Document.** Body: Hi {{1}}, here is your estimate from KITH Cars for your {{2}}: {{3}}. Reply YES to book in, or reply with any questions. | Sam · Ford Focus (AB12CDE) · £412.50 including VAT |
| `kith_quote_ready` | Hi {{1}}, your quote from KITH Cars for your {{2}} is £{{3}} including VAT. Reply YES to book in, or reply with any questions. | Sam · Ford Focus (AB12CDE) · 412.50 |
| `kith_enquiry_received` | Hi {{1}}, thanks for getting in touch with KITH Cars. We've got your enquiry and one of the team will reply shortly. | Sam |
| `kith_staff_alert` | New enquiry for you in the KITH inbox: {{1}}. Open the inbox to pick it up. | WEBSITE · Sam · 07700 900123 · front brakes grinding |
| `kith_chase` | Hi {{1}}, KITH Cars here. Just checking our quote for your {{2}} came through OK. Reply YES to book in, or reply with any questions. | Sam · Ford Focus (AB12CDE) |
| `kith_job_assigned` | New job assigned to you in the KITH CRM: {{1}}, {{2}}. Open the CRM to start it. | AB12CDE · Front pads and discs |

Meta rejects templates that start or end with a {{ }} variable, so keep the wording as written.

### 3. The relay and the autopilot (one Apps Script project)

1. Go to **script.google.com → New project** and name it *KITH WhatsApp*.
2. Paste in `kith-relay.gs`. Then add a second file with **+ → Script**, name it `kith-autopilot`, and paste in `kith-autopilot.gs`.
3. Under **Project Settings → Script properties**, add:

   | Property | Value |
   |---|---|
   | `META_TOKEN` | the token from step 1.5 |
   | `PHONE_ID` | the Phone number ID from step 1.4 |
   | `VERIFY_TOKEN` | any word, for example `kithcars2026` |
   | `SHARED_SECRET` | a long random phrase |
   | `SB_URL` | `https://mxyrxyhvjndgjqupgstu.supabase.co` |
   | `SB_KEY` | the Supabase anon key (the one the CRM uses) |
   | `AUTOPILOT` | `test` |

4. Go to **Deploy → New deployment → Web app**, with Execute as **Me** and Who has access **Anyone**. Copy the `/exec` address.
5. In Meta, go to **developers.facebook.com → your app → WhatsApp → Configuration → Webhook**:
   - Callback URL: the `/exec` address
   - Verify token: your `VERIFY_TOKEN`
   - Subscribe to **messages**
6. In the editor, pick **`autopilotSetup`** from the function list and press **Run**. Approve the permissions. It adds the every-minute trigger and tells you if anything is missing.
7. In the CRM, open **⚙ Settings → Channels**. Paste the `/exec` address and the `SHARED_SECRET`, then press **Test the connection**. Every line should come back green.

### 4. Try it, then switch it on

1. Leave `AUTOPILOT` = `test` for a day. Then check:
   - New inbox enquiries get triaged and their replies wait on the Messages tab.
   - Intake jobs show "Autopilot (test mode) would send the range £X–£Y" in their log. Check the prices look right.
2. Send the business number a WhatsApp from your own phone. It should land in the inbox within seconds.
3. Set `AUTOPILOT` = `on`. The inbox banner turns green and says *Autopilot is on*.

---

## Text messages for customers without WhatsApp (Twilio, relay v4)

WhatsApp is always tried first. If the customer isn't on WhatsApp (Meta says
"not a valid WhatsApp user"), the same message goes as a **text** through Twilio.
The estimate PDF goes as a link in the text. Customers who text the Twilio
number land in the inbox like a WhatsApp, and Sarah answers them by text.

1. Make an account at **twilio.com** (Logan), and add a payment card under **Billing**.
2. **Phone Numbers → Buy a number**: a UK mobile number (+44 7…) with **SMS**.
   Twilio asks for a UK address and ID document for UK numbers ("Regulatory bundle") — use the Kith Cars Ltd details.
3. On that number: **Messaging configuration → A message comes in → Webhook**, paste the relay's `/exec` address, HTTP **POST**. Save.
4. Copy the **Account SID** and **Auth Token** from the Twilio console home page.
5. In the Apps Script project → Script properties, add:

   | Property | Value |
   |---|---|
   | `TWILIO_SID` | the Account SID (starts AC) |
   | `TWILIO_TOKEN` | the Auth Token |
   | `TWILIO_FROM` | the Twilio number, e.g. `+447…` (or a Messaging Service SID starting MG) |

6. Paste the new `kith-relay.gs` (v4) and `kith-autopilot.gs`, Save, then
   **Deploy → Manage deployments → ✏ → Version: New version → Deploy** (same `/exec` address).
7. CRM → **⚙ Settings → Channels → Test the connection**: "Text messages (Twilio)" goes green,
   and the lines underneath show whether the autopilot and Sarah are running and sending.

## Card payment links (Stripe, relay v5)

The CRM's **💳 Send a card payment link** button (deposit box before booking, and the
balance box in Accounts Receivable) makes a Stripe link for that job and sends it on
WhatsApp. When the customer pays, Stripe tells the relay and the payment appears on the
job by itself (deposit marked received, balance updated, a line in the job log).

1. **dashboard.stripe.com** → finish account activation (Kith Cars Ltd, bank account for payouts).
2. **Developers → API keys → Create restricted key**, named *KITH relay*, with:
   Payment Links **Write** · Prices **Write** · Products **Write** · Checkout Sessions **Read** · Events **Read**.
3. Copy the key (`rk_live_…`) into the Apps Script property **`STRIPE_KEY`**.
4. **Developers → Webhooks → Add endpoint**: the relay's `/exec` address, event **checkout.session.completed**.
5. Paste `kith-relay.gs` **v5**, Save, **Deploy → Manage deployments → ✏ → New version**.
6. CRM → Settings → Channels → **Test the connection** — "Card payment links (Stripe)" goes green.

## Still sent by a person for now

- **Email.** Email-only messages stay on the Messages tab, one tap each. (Texts go by themselves once Twilio is set up — see above.)
- **Bot questions asking a website lead for missing details** (reg, number) when the customer has never messaged us on WhatsApp. These need their own template, which comes in the next round.
- **Booking confirmations, day-before reminders and the chase calls.** These are next on the build list, and will use this same autopilot.

## AI adviser on WhatsApp (v1.1)

Step 0 of the autopilot. Every new WhatsApp message (after a 30-second pause so
quick bursts get one reply) goes to the Supabase function **adviser**
(`adviser.ts`), which writes the next reply as KITH's receptionist / service
adviser / salesperson. It:

- asks one question at a time for what's missing (name, reg, the job) and fills them in on the lead
- answers from KITH's real terms only (hours, address, warranty, what we don't do, Payment Assist, courtesy car)
- for retail mechanical work, asks the Brain for the range and drops it in — it never writes a price itself; if the Brain can't price it, the customer gets a holding reply and a person is pinged
- hands over (WhatsApp ping to the role with a summary, then goes quiet) on YES / booking / complaint / haggling / bodywork photos / trade / anything it's unsure of; after 12 replies it hands over anyway
- stops on STOP, on **Take over** in the inbox, or as soon as a person replies by hand
- if the adviser function fails 3 times on a message, the normal triage reply is used instead

In **test** mode replies are saved in the chat as `draft` — nothing goes to the customer.
`AP_AGENT = off` switches this step off (triage then works as before).

Deploy: Supabase → Edge Functions → new function `adviser` → paste `adviser.ts` → Deploy (uses the existing `ANTHROPIC_API_KEY`).

## One inbox — every lead in one place (29 Nov 2026)

Every enquiry now ends up in the Lead Inbox (`kith-inbox.html`), whichever way it came in:

| Way in | How it reaches the inbox |
|---|---|
| Website instant quote | inbox-ingest, linked to the CRM job the website also writes ("Already in the CRM as web-…", **Open in the CRM** / **Dealt with**) |
| Website short form, accident claim form | inbox-ingest (claims tagged "Accident claim form", email kept) |
| WhatsApp | the relay; if that write fails, inbox-ingest; the old `kith_leads` table only as a last resort |
| Facebook / Instagram / TikTok / Meta lead-form **email alerts** | the email reader (`kith-feeds.gs`), see below |
| Email, Book My Garage | the email reader |
| Intake form, CRM "+ New Job", Google Form import | logged in the inbox already filed as "In the CRM" and linked to the job |
| Phone calls, walk-ins | **+ New enquiry** in the inbox, or the intake form |
| The CRM's old 📨 Inbox | closed — the tab opens the Lead Inbox; anything still open there is moved across automatically |

### Switching on the email reader (Logan, once)

1. In Apps Script, signed in as **kithcarsinfo@gmail.com**, paste the new `kith-feeds.gs`.
2. Script properties: `SUPABASE_URL`, `SUPABASE_KEY` (service role), `FEEDS_SECRET`.
3. Run `setup()` once. Gmail is then read every 5 minutes.

It reads two things: people writing to the inbox, and lead alerts from Facebook, Instagram,
Meta lead forms, TikTok, Book My Garage and Google Business Profile wherever Gmail filed them
(Social, Updates, a label). Logins, ad bills, reach reports and the like are ignored.

**If the Meta alerts go to a different address** (e.g. Logan's own Gmail): in that Gmail,
Settings → Filters → *from:(facebookmail.com OR instagram.com OR meta.com OR tiktok.com)* →
**Forward to kithcarsinfo@gmail.com**. Forwarded alerts are unwrapped and read as the original.

Leads from an email alert can't be answered from the inbox — the card says "reply in the
Facebook / Instagram / TikTok app". Connecting the Meta webhooks (README-sales.md §4) brings the
messages in directly, with replies from the inbox.

## Joseph and Aisha: the AI managers (kith-manager.gs, 30 Nov 2026)

Sarah talks to customers. **Joseph** (workshop and garage manager) and **Aisha** (accounts) talk to staff, one to one, from Sarah's WhatsApp number. Both run inside the autopilot every minute. Everything they do is listed on **🧭 Joseph & Aisha** (`kith-manager.html`) and written in each job's log.

**Joseph watches every stage of the CRM.** Each stage has an owner (the person named on the job first, then anyone with that role who is on shift) and a time limit:

| Stage | Asks | After |
|---|---|---|
| Intake, price range, labour | estimator (Elvis / Logan) | 1 h |
| Parts estimate | parts | 1 h |
| Sign-off | **Logan gets the whole job**: work, labour hours, parts at cost, total, the range we gave, who priced it. `YES <reg>` approves it and Sarah sends the quote. `NO <reg> <what to change>` sends it back to the estimator with the note. Reminder at 30 min | straight away |
| Quote sent (not gone out) | adviser | 30 min |
| Awaiting day 1 / day 2, Deposit & T&Cs | adviser | 1 day |
| Booked | workshop: "is the car in?" `IN` → Check-In; `NOT HERE` → Sarah asks the customer if they're still coming | car's time + 1 h |
| POs / SOs to raise | parts | 2 h |
| POs / SOs raised | parts / workshop | 1 day |
| Vehicle check-in | workshop | 30 min |
| Awaiting authority | adviser | 1 h |
| In progress | workshop: `DONE` → **Work Complete**, and Sarah tells the customer it's ready. Sudha's (or Logan's) word is enough. Anyone else saying done gets checked with the workshop manager first | 4 h |
| Work complete | workshop: job sheet, invoice with mileage, photos, collected? | 1 h |
| Accounts / Receivable | **Aisha** asks accounts: invoiced? customer chased? | 1 day / 7 days |
| Review, Follow-up call | adviser | 1 day / 2 days |

- **Chasing:** no reply in 20 min → asked once more. If the person's shift has ended, it goes to whoever is on now. Still nothing 20 min later → Logan's next report. Every answer is logged on the job: who said what and when.
- **Handover:** workshop and accounts questions go to **Sudha 08:00–14:00**, then **Logan 14:00–20:00**. After 20:00 they wait for the morning.
- **Sudha's checks** at 08:10, 12:00 and 13:45: "any cars in that aren't on the CRM?" (13:45: "is everything on before you go?").
- **Subcontractors:** an SO with no date → Sudha is asked to book it in and put the date on. Booked ones get a reminder the day before, and "did it happen?" the day after.
- **Leads:** a new enquiry unanswered for 5 min, or a customer on a live job unanswered for 60 min → the on-shift adviser. Still waiting → Logan's report. Out of hours Sarah holds the fort.
- **Ask Joseph:** Logan WhatsApps `Joseph, AB12CDE` (or `Joseph, the Golf`, `Joseph, status`) and gets the whole picture: stage, whose step, last answer, booking, every PO with supplier, items and ETA, SOs, and the link.
- **Reports** go to Logan at 10:00, 13:00 and 17:00.

**Aisha (accounts)** chases Sudha on accounts work: jobs not invoiced, unpaid invoices, and **return orders**. Three days after a part goes back, she asks whether the refund is in the bank or the credit is on the account. A reply of `CREDIT` or `REFUND` marks it received on the PO. She also sends a 09:00 list of suppliers waiting to be paid. Logan can ask `Aisha, what do we owe?`, `Aisha, who owes us?` or `Aisha, returns`. **Not built yet:** bank reconciliation, payroll from the sign-in sheet, VAT figures and forecasts, and email (reading the inbox and drafting replies for Logan to approve). She needs bank, payroll and email access for those.

**Replies:** start with `Joseph` or `Aisha` to pick who you're answering. With no name, the reply goes to whichever of them messaged you last. A reply naming a reg answers that job.

**Switching them on**
1. Apps Script → **+ → Script** → name it `kith-manager` → paste `kith-manager.gs`. Also paste the updated `kith-autopilot.gs`. **Save.**
2. Script property **`MANAGER`** = `test` (the default) works everything out and lists it as *TEST — not sent*, but sends nothing and changes no stages. `on` makes it real (and `AUTOPILOT` must be `on`). `off` stops both agents.
3. **🧭 Joseph & Aisha → Staff & hours:** add everyone's WhatsApp number, roles, days, hours and time zone. **Logan's number goes on the director row**, since that's where sign-offs, "is it done?" questions and reports go.
4. Everyone (Logan included) sends Sarah's number a "hi" once. Outside WhatsApp's 24-hour window, staff messages are cut down to the one-line `kith_staff_alert` template.
5. Leave it on `test` for a day, read the Activity list, then set `MANAGER = on`.

Tests: `node kith-manager.test.js`.

### v3 (30 Nov 2026): from Logan's 100 answers
- **Sign-off:** the message now shows parts sell, markup %, margin £ and %, a warning if the total is outside the range given, safety items and photo links. Logan gets a reminder **every 30 minutes** until he answers.
- **Changing a quote by message:** reply `labour 2 hours` or `total £400` (add the reg if more than one job is waiting). Joseph changes it on the job, re-totals it and sends it back for YES. Anything bigger goes back to the estimator with `NO <reg> …`.
- **No PDF, no quote:** if Logan says YES but there's no estimate PDF on the job, the quote is held and the estimator is asked to make the PDF. It goes the moment the PDF is there. Logan is told if it's still missing after an hour.
- **Instant alerts to Logan:**
  - a safety item on a new job
  - a PO whose ETA is after the booking, or has passed
  - a day booked over **24 mechanical labour hours**
  - complaints in KITH Chats, marked 🚨
- **Parts:** POs are chased after **1 hour**. A PO with no ETA gets the parts person asked straight away.
- **In progress** is checked once the job's labour hours are up (at least 1 hour).
- **Through Sarah:**
  - a no-show message 30 minutes after the booked time, then an offer to rebook after 2 hours with no answer
  - a progress update every 3 hours, with the first at half the job's labour time
  - collection reminders after 1 free day, with **£20 a day** parking shown
  - daily payment reminders to **retail** customers with an unpaid invoice (B2B are left to their terms)
  - all of these only Mon–Sat, 08:00–18:00
- **Accounts:** invoicing is chased the same day, and unpaid invoices are asked about daily.
- **Reports:** reports go out at 10:00, 13:00, 17:00 and **19:30**, each with a booked-labour line. Logan gets a **19:30 end-of-day check**. **Monday 09:00 scorecards** cover each person (asked, replied, ignored) and each estimator (jobs priced, average time, sent back).
- All of these settings are on **Joseph & Aisha → Settings**.


### Joseph & Aisha talk like real managers (1 Dec 2026)
- Add Script property `ANTHROPIC_API_KEY` (same key as Sarah's). Optional `JOSEPH_MODEL` (default `claude-sonnet-4-6`).
- Any WhatsApp message from staff/Logan to Sarah's number goes to whoever they last spoke to (Joseph or Aisha) — no need to start with "Joseph". Messages used by sign-off YES/NO or a chase reply are not answered twice.
- The AI gets the live CRM (every job, what's stuck, what's waiting, the chat so far) and replies like a person. It can note things on jobs and message staff (e.g. ask Paul for an ETA), and passes the answer back to whoever asked. It can't move stages, approve, mark done, pay, or message customers.
- No key or an AI error → the old keyword replies. Max 4 AI replies a minute.
