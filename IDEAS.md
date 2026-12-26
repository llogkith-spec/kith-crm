# Ideas to make the KITH system better (24 Dec 2026, for Logan to pick from)

Ordered by what makes money soonest. Nothing here is built yet — Logan picks, then we build.
Rules for every idea: follows FLOWS.md, no messages sent while WhatsApp is paused / Twilio is stopped.

## A. Get more leads to a call, faster (biggest win)
1. **One website page per service** (servicing, repairs, bodywork, tyres, tuning/DPF, exhaust, we-buy, hire): reg lookup → price → VSL → "Happy with this price?" → lands in Leads Breakdown. Saves `happy`, `happyReason`, `linkSentAt`, `formDoneAt` on the job.
2. **30-minute call pile** in Leads Breakdown: anyone sent a link who hasn't finished it shows in red with a Call button.
3. **"Not happy" reasons report**: weekly count per service (too dear, too slow, just looking) → tells you where prices are wrong.
4. **Speed alarm**: a lead past its call target (10 / 15 / 30 min) pings you once — important only, no spam.
5. **Lead source on every job** (Google ad, Facebook, TikTok, Google profile, referral) so the marketing dashboard shows cost per booked job per service.
6. **Service picked at the start** (dropdown on intake and website) so every job lands on the right board first time — no guessing from the words.

## B. Close more of the calls
7. **Deposit worked out for you** on each job: bodywork parts deposit or £20 slot; tyres / exhaust booking deposit or part deposit over £100; recovery £50; fleet none. One tap sends the Stripe link (when messaging is back on).
8. **Supplementary-damage line printed on every bodywork estimate** automatically.
9. **Chase limit enforced**: after 1 call + 1 text the job asks "Lost or contact in a month?" so nothing rots in Waiting.
10. **Lost reason must be picked** (price, went elsewhere, no reply, timing) — feeds the win-back list.
11. **Call script per service** on the Leads card (what to say, the upsells for that service, the deposit to take).

## C. Workshop runs itself
12. **Health check must be done before a servicing / mechanical / tyres / exhaust / sub job can go to Done.** Advisories go straight to that customer's Reminders.
13. **Upsell-on-the-ramp screen** for the mechanic: found → priced by the Brain → customer yes / no → added to the job.
14. **"Out and back" tracker** for MOTs and alignment: taken out / back in, with the time, so you know where every car is.
15. **Before / after photos required** at bodywork Prep and Clean + QC.
16. **Parts-arrive-the-day-before check**: Joseph flags any car booked tomorrow whose parts aren't in.
17. **Capacity calendar**: 2 ramps, 3 body bays, 1 paint booth — stops over-booking and shows free slots to offer on the call.

## D. Money in, nothing missed
18. **Margin per job**: what the sub / parts cost vs what we charged (SO cost on every subcontract job).
19. **Fleet 14-day clock** on every trade invoice, Aisha chases on day 15.
20. **Qdos money tracker**: claim → paid within 24 h less 8% → flags anything late.
21. **Daily 8 am report to you**: leads per service, calls made in time, jobs booked, money taken, money owed, stuck jobs.

## E. Accident management
22. **Hire car 24-hour clock** (and the £50 promise) on every not-roadworthy claim.
23. **At-fault claims board** next to the Qdos board: insurer, Audatex estimate, approval, excess paid.
24. **Audatex estimate export** for at-fault jobs.

## F. Recovery
25. **Recovery price calculator**: postcode → miles → £120 + £10 a mile, £50 deposit link, sub's cost shown so the margin is clear.
26. **Driver arrival updates** logged on the job.

## G. Buying & selling
27. **Days-in-stock counter** on every car: day 14 → wholesale trade group at a discount, day 20 → BCA / export. Alerts to you.
28. **Prep budget tracker**: £1,000 per car; the mechanical check shows "over budget → back to BCA".
29. **Export dealer list** + one-tap "offer this car abroad".
30. **Video for every stock car** sent automatically to anyone who asks about it.
31. **We-buy-your-car valuation page** using the buying calculator (WBAC floor, faults off).

## H. Rentals → courier
32. **Fleet calendar** (who has which van, when), e-signed hire agreement, licence check, fines log.
33. **Idle vans offered to the courier side**, and regular hirers offered courier work.

## I. Keep customers coming back
34. **Reminder campaigns** from the Service CRMs (MOT due, service due, tyres at 20 months, stage 2, DPF yearly) — ready to send once messaging is back on.
35. **Review + referral ask** after every paid job, with a referral code that comes off their next bill.

## Answered 26 Dec
- £20 slot = bodywork only · recovery same price in London / rush · at-fault hire car yes, customer pays · retail bodywork parts deposit 100% (insurance none) · lowering / coilovers fitted by us.

## Questions still open from the flow chat (old)
- Recovery: do London / rush jobs cost more?
- At-fault accidents: does the customer get a hire car if their car can't be driven?
- Bodywork parts deposit: 50% of parts (current) or 100%?
- Lowering springs / coilovers: fitted in-house or by the sub?
- Old item: merge the duplicate "chasing update" card into its job (needs your OK).
