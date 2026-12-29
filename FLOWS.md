# KITH — how every service flows (agreed with Logan, 24 Dec 2026)

Every Claude chat working on the pipeline, Service CRMs (`flows.html`), Sarah, Joseph, Aisha or the website
follows these flows. Change them only when Logan says so, and add the change here with the date.

## The front end every retail service shares (steps 1–5)

1. **Enquiry, any channel** — email, social, ads, WhatsApp, website, phone.
2. **Sarah sends the link to that service's website page** and keeps nudging until they use it.
   - **Not used within 30 minutes → "call pile"**: lands in Leads Breakdown marked *didn't use the link*; Logan calls and resends it.
3. **Customer fills in the page** (what each service asks is below) and sees a **price** — fixed where the job allows, otherwise a range. If parts are needed, they are already priced in.
4. **Watches the VSL** for that service.
5. **"Happy with this price?"** — yes / no (+ reason) is saved.
   - **Not happy → "not happy pile"**: reason saved, Logan calls.
6. **Lands in Leads Breakdown** with the service, price and happy / not happy → Logan calls (speed targets below).

**In the Inbox, Sarah gets them to fill in the form (26 Dec, Logan).** Retail enquiry → she sends that service's link instead of a price in the chat; not used → once more with her next answer; still not → a person rings them. Not for trade, claims, recovery, complaints or returning jobs.
**The form fills in the job itself (26 Dec, Logan).** It goes on the pipeline as soon as their details are in and updates at each answer. The link carries the job (`ref`), so it fills in that card and never makes a second one. After "yes" to the price it asks the rest of the intake questions (who's paying, mileage, warning signs, MOT vehicle type, insurance, day, notes, code) — all optional.

**Yes to the price → final estimate → then Logan rings (29 Dec, Logan).** Nobody rings a "yes" with the range again. Yes on the website → straight to 2 · Labour Estimate (bodywork needs photos first; MOT-only is a fixed price) → parts → sign-off → customer told "your final price is ready, Logan will call in about 15 minutes, is that okay for you?" → 15 min later Logan's phone rings, he hears the final price, presses 1 and holds while theirs rings. They ask for another time → he isn't rung, the job says when. He misses it → one more try after 5 min. One call at a time, opening hours only.

Phone-call and trade jobs never get a price range — straight to the final estimate.

## Website funnel links (26 Dec 2026) — send every enquiry to its service's page
servicing → kithcars.com/price-servicing · MOT → /price-mot · repairs → /price-repairs · bodywork → /price-bodywork ·
tyres → /price-tyres · tuning (Stage 1 / 2) → /price-tuning · cosmetic (coilovers, springs, starlight, alloys, body kits) → /price-cosmetic · exhaust → /price-exhaust · recovery → /price-recovery ·
accident → /price-accident · hire → /price-hire · trade account → /trade-account · we buy your car → /we-buy-your-car.
Add `?reg=…&name=…&phone=…` and the page fills them in. "Send link" on a job / Leads card does this and sets `linkSentAt`.

## 1. Servicing & MOT — call within 10 min
- Page asks: **reg only** → fixed price for that car (SOP prices; website = SOP).
- Add-ons on the page: **MOT £21 with a full / major service**, brake fluid, aircon regas, collection & delivery (priced high).
- Steps after the call: book day + deposit → parts ordered (oil, filters, arrive day before) → car in, checked in (mileage, photos)
  → **MOT done outside: car taken for its MOT and back** → service + **health check every time → advisories priced and sold there and then**
  (no's saved to Reminders) → invoiced (with mileage) → paid, collected, Google review → **reminder in 11 months** (MOT / service due).

## 2. Mechanical repairs — call within 15 min
- **Set jobs only**: timing belt + water pump, wet belt, front / rear pads or pads & discs, clutch (3-piece kit), shocks & springs,
  drop links / ARB bushes, battery, glow plugs. Page: reg + pick the job → labour + parts, fixed or tight range.
- **Fault not known → diagnostic £140 + VAT** (not pushed; trade customers aren't charged for diagnostics).
- After the call: final estimate + Logan sign-off (PDF; chasing = 1 call + 1 text) → yes = deposit + day on the calendar
  → PO, GSF, arrive day before → **on the ramp + health check every time → advisories sold there and then** → done, invoiced, paid, review.

## 3. Bodywork — call within 15 min
- Page: reg + photos + tap each damaged panel → **price range per panel** (two marks on one panel = one price). Parts priced in before it lands.
- Range and PDF both say: **hidden damage found once a panel is off is quoted separately (supplementary) before we do it.**
- **Priced from the photos; only crash damage needs an inspection at the garage first.**
- Not their fault → Accident management (flow 8). No paintless dent repair. Alloys only if scuffed / kerbed.
- After the call: final estimate + Logan sign-off (PDF with damage photos) → yes →
  **deposit (retail): parts needed = 100% of the parts before ordering; no parts = £20 slot deposit; insurance jobs = no deposit**
  (non-refundable on cancellation; £20 kept as credit; the £20 slot is bodywork only — 26 Dec) → **panels, parts AND paint ordered** (Part Panel, SVA, Panel Direct)
  → prep → paint booth → refit (**hidden damage → supplementary estimate with photos, nothing extra done until yes**)
  → clean + QC (after photos, colour match) → invoiced, paid, collected → review + referral.

## 4. Tyres — call within 10 min
- Page: reg + size + how many + budget / mid / premium → fixed price = Croydon Pearly Tyres price + **£24 fitting each (£20 + VAT)**.
- **Deposit: none, unless the tyres cost over £100 → the tyre cost before ordering from Pearly** (26 Dec).
- Fitted + health check (upsell alignment, brakes, service) → paid, review → reminder at 20 months (check tread).

## 5. Tuning, DPF, AdBlue, coding, alignment (subcontractors) — call within 10 min
- Page: reg + pick the job → fixed price (sub's price + our margin from the SOP).
- No deposit; book a day the sub is free → SO raised to the sub. **Lowering springs and coilovers are fitted by us, not the sub** (26 Dec).
- **DPF, coding, remaps, AdBlue: the sub comes to our garage. Alignment: car taken out and back.**
- We do a health check and upsell → paid, sub paid, review → reminder (stage 1 → offer stage 2; DPF yearly).

## 6. Exhaust — call within 10 min
- Page: reg + which part (back box, middle, cat, full system) → fixed price (part + fitting).
- **Custom work → waiting list** until the bending machine arrives.
- **Deposit: none unless the part is over £100 → the part cost up front** (26 Dec). Part from GSF, arrives day before → fitted + health check → paid, review.

## 7. Fleet & trade — call within 30 min
- Website link is only for the **trade account form** (company, managers, vehicles, billing).
- **Job requests come by email or phone → staff fill in the manual intake form** (company, reg, work, which manager asked) → Leads Breakdown.
- No range, no deposit, free diagnostics. Estimate to every manager (PDF, email or WhatsApp group); not approved → reason saved, Logan calls.
- Approved → booked, parts ordered → work + health check (extras sent to the manager) → invoice, **14-day terms** → Aisha chases overdue
  → monthly check-in (vehicles due MOT / service).

## 8. Accident management
### Non-fault (with Qdos)
1. Enquiry → **Logan calls straight away**, then sends kithcars.com/accident-claim (not used in 30 min → call pile).
2. Claim form: other party + photos (VIN, odometer, all four sides).
3. Customer told it's received; check they've told their own insurer.
4. Sent to Qdos (their form + documents).
5. **Car not roadworthy → hire car within 24 h (licence 6+ months) or we pay £50, and the car is recovered to the garage.
   Roadworthy → customer keeps driving it until the repair day.**
6. Qdos decides liability. Write-off → offer to buy the car back for the customer.
7. **Qdos gives us the repair figure** → repair at that figure (hidden damage → supplementary to Qdos) → bodyshop steps → car returned.
8. Invoice → Qdos pays within 24 h less 8%. Customer pays nothing.
### At-fault (no Qdos)
Enquiry → call + at-fault link → claim form + photos → **we deal with the customer's own insurer ourselves**
→ **repair estimate built to Audatex** → insurer approves → repair (hidden damage → supplementary to the insurer)
→ invoice to the insurer; **customer pays their excess** to us. **Car can't be driven → hire car, but the customer pays for it** (no £50 promise) (26 Dec).

## 9. Recovery (subcontracted) — no website step, it's urgent
Call / message (area numbers, Google profile, 24/7) → Logan answers or calls back now (where, reg, what's wrong, where to;
accident → flow 8; jump start / puncture → roadside fix) → **price: £120 for the first 5 miles, then £10 a mile** (same in London and for rush jobs)
→ **£50 deposit before the truck goes out**, rest on drop-off → job sent to the recovery sub → customer given the arrival time
→ car recovered (to KITH or their address) → at KITH = offer the repair (mechanical flow) → paid, sub paid, review.

## 10. Buying & selling cars
### a. Buying stock (BCA)
Bot searches BCA daily (VW Group, £5–7k, ≤7 years, <100k miles, sells within 14 days) → shortlist + max bid (BCA, WBAC, Auto Trader)
→ Usman + Harith make the buy call and bid range → won, transported in → **photos + listed straight away** (website, Auto Trader, social)
→ **export team (behind the scenes) offers it to dealers abroad** → **mechanical check first: over the £1,000 prep budget → back to BCA**
→ within budget → prep (mechanical, then tyres, bodywork) → 7 videos in the first 7 days.
### b. Selling stock
Enquiry → **that car's own video sent** (walkround, history, work done, perks) → Leads Breakdown, Logan calls → viewing with Usman
(test drive, part-ex) → deal (finance or cash, deposit) → paid, Warrantywise, 3 months' cover, London delivery
→ handover → Servicing CRM (free first service / MOT).
**Time limit: not sold in 14 days → wholesale trade group at a discount; not sold by day 20 → back to BCA or another way out.**
### c. Buying from customers ("we buy your car", scrap or damaged too)
Enquiry → valuation link (call pile at 30 min) → page: reg, mileage, photos, faults → offer range from the calculator (WBAC floor, faults off)
→ "happy with this offer?" (not happy pile) → Leads Breakdown, Logan calls, books an inspection → KITH inspection (laid out like BCA's)
→ final offer → paid by bank transfer, V5 + keys → joins stock at the mechanical check (prep, BCA or export).

## 11. Rentals (vans and cars)
Enquiry (trades, businesses, public) → hire link (call pile) → page: dates + vehicle type → day / weekly rate shown → happy? (not happy pile)
→ Leads Breakdown, Logan calls → licence + ID checked, hire agreement signed, paid upfront (no deposit; hirer pays fuel and fines)
→ collected (photos, fuel, mileage) → returned + checked (damage, fuel, fines charged) → closed, review, rebook (regulars → weekly deal).
**Vans not on hire are used by the courier side** — the courier business gets its own flow when it starts.

## Not built yet (needs Logan's go-ahead)
- Website pages per service with the "happy with this price?" question and VSL; Sarah sending those links; the 30-minute call pile.
  WhatsApp is paused and Twilio is stopped — don't switch either on to do this.
