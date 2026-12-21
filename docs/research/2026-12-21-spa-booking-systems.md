# Spa booking systems in the UK — capability research

Date: 21/12/2026. Purpose: decide what a "complete" Spa module needs before planning the next Spa phase. Research only; no product decisions are made here.

## How this was researched (read first)

- Direct page fetches were **blocked** in this cloud session (the network allowlist does not include vendor sites such as premiersoftware.uk, book4time.com, zenoti.com, phorest.com). Facts were gathered with a web search tool that reads and summarises pages.
- **[V]** = the claim came from a search limited to the vendor's own domain (or an official regulator/government domain), and the URL is the vendor's or regulator's page. It was read through the search tool's extract, not opened in a browser. Spot-check before quoting externally.
- **[S]** = secondary source (trade press, review sites, partner pages) or a search that mixed vendor and third-party pages.
- **[A]** = my assumption or inference.
- "Unknown" means nothing was found. It does **not** mean the vendor lacks the feature.
- Vendor statistics (no-show reductions, revenue uplift, market share) are vendor marketing claims and are quoted only as claims.
- We describe capabilities only. Taventra must use its own design, names and wording.

## 1. What "complete" means in the UK market

From the vendors reviewed, a complete UK spa booking system does six things well:

1. **Books the whole visit, not one treatment.** Spa days and spa breaks (access + treatments + lunch/add-ons), couples and group bookings, with group members' details collected before arrival. Premier, Trybe, Zenoti, Book4Time and Booker all describe this [V/S, see matrix].
2. **Schedules therapist + room + equipment together**, with set-up/turnover time between appointments so rooms are not double-booked [V Booker; S Agilysys; V Zenoti].
3. **Protects revenue**: deposits or card-on-file, cancellation windows, no-show charges, waitlists, and (at the hotel end) yield/dynamic pricing by day, time and utilisation [V Fresha, Mindbody, Phorest, Zenoti; S/V Book4Time].
4. **Sells ahead**: gift vouchers (own and third-party: Buyagift, Red Letter Days, Spabreaks, Spafinder), memberships with recurring billing, and courses/packages [V Premier, Fresha, Booker, Book4Time, Trybe].
5. **Fits the hotel**: two-way PMS link (look up resident, charge to room, itemised breakdown back to the folio), plus POS/retail. In the UK this means Guestline Rezlynx, Oracle OPERA, Mews, Hotel Perfect, Protel and others [V Premier, Trybe, Book4Time].
6. **Handles health data properly**: online consultation/health forms before arrival, linked to treatments, signed, with contraindication flags — this is UK GDPR special category data needing an Article 9 condition [V ICO; V Phorest, Zenoti].

Plus the usual: email/SMS confirmations and reminders, utilisation and therapist productivity reporting, commissions.

**UK market shape [S/A]:** hotel and destination spas lean on Premier (UK-based, now part of Journey; it claims use by "70% of UK spas" [V premiersoftware.uk — vendor claim]), Book4Time and Agilysys (enterprise hotel groups), Zenoti and newer UK entrant Trybe. Day spas and salons lean on Phorest, Fresha, Treatwell and Mindbody/Booker. Distribution to consumers runs largely through Spabreaks.com, gift-experience sellers and marketplaces (Treatwell, Fresha).

## 2. Feature matrix

Key: ✓ found · partial = limited or plan-dependent · — = not offered (only where a source says so) · ? = unknown (nothing found). Numbers point to the sources list in §4.

Vendors: **Prem** Premier Software (Core / Online by Premier) · **B4T** Book4Time (Agilysys) · **AgS** Agilysys Spa · **RS** ResortSuite SPA · **OPC** Oracle OPERA Cloud Leisure · **Zen** Zenoti · **MB** Mindbody · **Bkr** Booker (Mindbody) · **Pho** Phorest · **Fre** Fresha · **TW** Treatwell Connect · **Try** Trybe.

### Booking

| Capability | Prem | B4T | AgS | RS | OPC | Zen | MB | Bkr | Pho | Fre | TW | Try |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Online booking widget / site | ✓ [S]1,2 | ✓ [S]8 | ✓ [S]14 | ✓ [S]17 | ? | ✓ [V]22 | ✓ [V]28 | ✓ [V]31 | ✓ [V]35 | ✓ [V]40 | ✓ [V]45 | ✓ [V]48 |
| Spa days / day passes / packages (access + treatments + lunch) | ✓ [S]1 | ✓ [V]9 | ? | ✓ [S]17 | partial [V]20 | ✓ [V]23 | ? | ✓ packages [V]31 | ? | ✓ packages [V]41 | ? | ✓ [V]48 |
| Overnight spa breaks (room + spa) | partial via PMS [V]3 | ? | ✓ spa + hotel same session [S]15 | ✓ single cart [S]18 | ✓ [V]20 | ? | ? | ? | — [A] | — [A] | — [A] | ✓ [V]49 |
| Couples / group bookings | ✓ groups, details before arrival [S]1 | ✓ [V]9 | ? | ? | ? | ✓ [V]23 | ? | ✓ [V]31 | ? | ? | ? | ? |
| Book for non-residents (walk-in / day guests) | ✓ [V]3 | ? | ? | ? | ✓ [V]20 | ✓ [A] | ✓ [A] | ✓ [A] | ✓ [A] | ✓ [A] | ✓ [A] | ✓ [V]48 |
| Choose therapist online | ✓ [S]1 | ✓ [S]8 | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| Restrict online availability by day/time | ✓ [S]1 | ✓ yield [S]8 | ✓ "best use" times, min gap [S]15 | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| Waitlist | ? | partial: turn-away tracking [V]9 | ? | ? | ? | ✓ auto-notify [V]24 | ✓ plan-dependent [V]29 | ? | ✓ [V]36 | ✓ [V]41 | ? | ? |
| Rebooking prompts | ? | ? | ? | ? | ? | ? | ? | ? | ✓ rebooking SMS [V]37 | ? | ? | ? |
| Marketplace / discovery listing | ✓ via Spabreaks [V]6 | ? | ? | ? | — | ✓ Google/Instagram booking [V]22 | ✓ Mindbody app [V]31 | ✓ Mindbody app [V]31 | ? | ✓ [V]43 | ✓ [V]45 | ? |
| Open API / webhooks for custom booking | ? | ✓ API booking site [S]8 | ? | ? | ? | ? | ? | ? | ? | ? | ? | ✓ [V]50 |

### Scheduling & resources

| Capability | Prem | B4T | AgS | RS | OPC | Zen | MB | Bkr | Pho | Fre | TW | Try |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Therapist + room + equipment checked together | ? | ✓ auto room/equipment assignment [V]11 | ? | ? | ✓ resources [V]20 | ✓ [V]23 | partial: higher plans [V]28 | ? | ? | partial: Premium plan [V]41 | ? | ? |
| Set-up / turnover / buffer time | ? | ? | ✓ set-up & breakdown times [S]14 | ? | ? | ? | ? | ✓ non-bookable time for turnover [V]32 | ✓ gap optimisation [V]36 | ? | ? | ? |
| Couples rooms optimisation | ? | ✓ [V]9 | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| Booking statuses (held, checked in, checked out, cancelled) | ? | ? | ? | ? | ✓ [V]20 | ? | ✓ auto no-show after 10 min [V]29 | ? | ? | ? | ? | ? |
| Yield / dynamic pricing | ? | ✓ by day, time, practitioner, utilisation [S]8 | ✓ predictive "best use" slots [S]15 | ? | ✓ pricing set-up [V]20 | ✓ peak/off-peak [V]23 | ? | ? | ? | ? | ? | ? |

### Guest & health forms

| Capability | Prem | B4T | AgS | RS | OPC | Zen | MB | Bkr | Pho | Fre | TW | Try |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Online consultation / health form before arrival | partial: online medical questionnaires mentioned [V]7 | ✓ contactless intake [V]12 | partial: customer quote only [V]13 | ? | ? | ✓ [V]26 | ✓ [V]28 | ? | ✓ [V]34 | ✓ [V]42 | ? | ? |
| Forms linked to specific treatments | ? | ? | ? | ? | ? | ✓ [V]26 | ? | ? | ✓ [V]34 | ? | ? | ? |
| Digital signature | ? | ? | ? | ? | ? | ? | partial: waivers [V]29 | ? | ✓ [V]34 | ? | ? | ? |
| Contraindication alerts | ? | ? | ? | ? | ? | ✓ (aesthetics product) [V]26 | ? | ? | ? | ? | ? | ? |
| Patch-test requests | ? | ? | ? | ? | ? | ? | ? | ? | ? | ✓ [V]42 | ? | ? |
| Group members' details before arrival | ✓ [S]1 | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? |

### Payments, deposits, vouchers, memberships

| Capability | Prem | B4T | AgS | RS | OPC | Zen | MB | Bkr | Pho | Fre | TW | Try |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Deposits / prepayment | ? | ✓ integrated payments [V]9 | ? | ? | ? | ✓ [V]22 | partial: card on file [V]28 | ✓ [V]31 | ✓ online, phone, in person; levels by client [V]35 | ✓ [V]39 | ✓ prepay fee 2.5% + VAT [V]46 | ✓ [V]48 |
| Cancellation window + late-cancel fee | ? | ? | ? | ? | ? | ? | ✓ by service category; Accelerate plan+ [V]29 | ? | ? | ✓ per service, client group, value [V]39 | ? | ? |
| No-show charging | ? | ? | ? | ? | ? | ✓ [V]22 | ✓ needs Mindbody Payments [V]29 | ? | partial [V]37 | ✓ % of value [V]39 | ? | ? |
| Stricter policy for repeat no-shows | ? | ? | ? | ? | ? | ? | ? | ? | ? | ✓ [V]39 | ? | ? |
| Own gift vouchers online (e-voucher / branded card) | ✓ [V]4 | ✓ multi-site programme [V]9 | ? | ✓ [S]17 | ? | ? | ? | ✓ [V]31 | ✓ [V]36 | ✓ up to 5 presets [V]41 | ? | ? |
| Third-party voucher redemption (Buyagift, Red Letter Days) | ✓ [V]5 | ? | ? | ? | ? | ? | ? | ? | ? | ✓ Fresha universal cards [V]41 | ? | ? |
| Memberships with recurring billing | ✓ tiered; online sign-up costs extra [V]4 | ✓ [V]9 | ? | ✓ loyalty [S]17 | ? | ✓ sign-up to renewal [V]22 | ✓ [A] | ✓ [V]31 | ? | ✓ [V]43 | ? | ✓ incl. access control [V]48 |
| Courses / prepaid packages | ? | ✓ [V]9 | ? | ? | ? | ✓ [V]22 | ? | ✓ concurrent packages [V]31 | ? | ✓ [V]41 | ? | ? |

### Hotel / PMS & POS

| Capability | Prem | B4T | AgS | RS | OPC | Zen | MB | Bkr | Pho | Fre | TW | Try |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Look up resident and charge to room | ✓ Rezlynx [V]3 | ✓ Infor, Marriott FS-PMS, OPERA [V]10 | ✓ OPERA, Agilysys PMS [V]13 | ✓ own PMS [S]18 | ✓ native [V]20 | ✓ hotel/resort page [V]23 | ? | ? | — [A] | — [A] | — [A] | ✓ Stayntouch, Rezcontrol, Mews, Guestline [V]49 |
| Itemised breakdown back to folio at check-out | ✓ [V]3 | ✓ immediate success/fail [V]10 | ? | ? | ✓ [A] | ? | ? | ? | — | — | — | ✓ end-of-day sync (Rezcontrol) [V]49 |
| Package booked in PMS appears in spa diary | ✓ Rezlynx two-way [V]3 | ? | ? | ? | ✓ [V]20 | ? | ? | ? | — | — | — | ✓ [V]49 |
| UK PMSs named | Rezlynx, Hotel Perfect, OPERA [V]3 | OPERA, Infor, Agilysys [V]10 | OPERA [V]13 | own | own | ? | ? | ? | — | — | — | Guestline, Mews, Protel, Profitroom, Rezcontrol, Stayntouch [V]49 |
| POS / retail / stock | ✓ Guestline EPoS link [V]3 | ✓ [S]8 | ? | ✓ [S]17 | ? | ? | ? | ✓ inventory [V]31 | ? | ? | ? | ? |
| Restaurant booking link (spa lunch) | ✓ EPoS posts to spa account [V]3 | ? | ? | ✓ dining in cart [S]18 | ? | ? | ? | ? | — | — | — | ✓ ResDiary [V]49 |

### Communications

| Capability | Prem | B4T | AgS | RS | OPC | Zen | MB | Bkr | Pho | Fre | TW | Try |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Email/SMS confirmations and reminders | ✓ [V]7 | partial: via CRM tools [V]12 | ? | ? | ? | ✓ confirm, 48 h, day-of [V]24 | ? | ✓ AI texting [V]31 | ✓ [V]37 | ✓ [A] | ? | ? |
| Membership renewal / failed-payment messages | ✓ [V]7 | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| Review requests | ? | ? | ? | ? | ? | ? | ? | ? | ✓ [V]37 | ? | ? | ? |
| Guest app / self-service | ✓ "Premier Mobile" [S]2 | ✓ mobile, in-room tablet [V]13 | ✓ mobile app [S]14 | ✓ branded app [S]17 | ? | ✓ [V]24 | ✓ [A] | ? | ? | ? | ? | ✓ [V]48 |

### Reporting

| Capability | Prem | B4T | AgS | RS | OPC | Zen | MB | Bkr | Pho | Fre | TW | Try |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Scheduled/custom reports | ✓ [V]7 | ✓ [V]11 | ? | ✓ KPI dashboard [V]19 | ? | ? | ? | ? | ✓ [V]38 | ? | ? | ? |
| Utilisation | ? | ✓ [V]11 | ? | ? | ? | ✓ [V]23 | ? | ? | ? | ? | ? | ? |
| Turn-away (lost demand) tracking | ? | ✓ [V]9 | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| Commission rules | ? | ✓ [V]11 | ? | ? | ? | ? | ? | ✓ tiered [V]31 | ✓ incl. voucher face-value option [V]38 | ? | ? | ? |
| Therapist time tracking / productivity | ? | ✓ [V]11 | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? |

### Compliance / privacy

| Capability | Prem | B4T | AgS | RS | OPC | Zen | MB | Bkr | Pho | Fre | TW | Try |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| States UK GDPR handling for forms | ? | ? | ? | ? | ? | ✓ UK offering under UK GDPR [V]27 | ? | ? | ✓ "GDPR-compliant" forms (vendor claim) [V]34 | ? | ? | ? |
| Marketing opt-in controls | ? | ? | ? | ? | ? | ✓ [V]27 | ? | ? | ? | ? | ? | ? |

### Distribution partners (not booking systems)

- **Spabreaks.com** — UK spa day and break agent. Live package availability and bookings flow straight into Premier Core; staff are alerted to schedule package treatments [V]6 [S]51. Partner count conflicts between sources (600+ in 2022 vs 1,300+) [S]51,52. Commission and payment terms not public — unknown.
- **Buyagift / Red Letter Days** — redeemed vouchers flow into Premier Core as bookings [V]5.
- **Spafinder (UK)** — consumer redeems at participating spas; unused balance becomes credit at that spa [S]53. Partner fees and payment schedule: only a US page found, which mentions a redemption fee without figures [V]54. UK terms unknown.
- **Treatwell marketplace** — 35% + VAT on a new client's first marketplace booking; no commission on repeat/direct clients; a client lapsed 12 months counts as new [V]45,46.
- **Fresha marketplace** — one-off fee on new marketplace clients (20%, minimum $6 on the US-dollar page; UK rate not confirmed) [V]44.
- **Guestline Rezlynx** has no native spa module found; it relies on partners such as Premier and Trybe [V]3,49 [S]55.
- **SpaSoft** — no current source found. Unknown whether it is still sold or under which owner. Agilysys bought Book4Time (closed 20/08/2024, about US$150m) [V]16 [S]56, and a ResortSuite page refers to Agilysys [V]19.

### UK-specific rules found

- **VAT on vouchers.** A single-purpose voucher (one type of service at one VAT rate) is taxed at sale; a multi-purpose voucher is taxed on redemption. HMRC's Notice 700/7 uses a health-spa voucher example [V]57. A 2017 HMRC consultation said a spa voucher covering treatments with different VAT liabilities would be multi-purpose, and a prepaid account spendable only on spa treatments is not a voucher [V]58. **Taventra needs the voucher type recorded per voucher** [A].
- **Gift voucher expiry.** No UK statutory minimum expiry found; expiry should be clear at purchase [S]59,60. Whether keeping unspent balances is fair under the Consumer Rights Act 2015 is argued but not settled [S]59.
- **Deposits and cancellation charges.** GOV.UK guidance: prepayments non-refundable whatever the reason are unlikely to be fair; charges should reflect a genuine estimate of loss; a small deposit can be kept if it is clear when it becomes non-refundable [V]61. CMA unfair terms guidance was re-issued on 22/07/2026 [V]62.
- **Health data.** Consultation answers are special category data. A business needs a lawful basis plus an Article 9 condition; explicit consent must be specific and cannot be inferred from actions; consent forced as a condition of service when not necessary is invalid; collect only what is needed [V]63,64.

## 3. Ranked capabilities a UK hotel/day spa most needs

Ranking is my judgement [A], based on how often the capability appears across vendors above and how directly it protects revenue or meets a legal duty. **£** = needs a paid third-party service and therefore the owner's approval and budget (CLAUDE.md: £100 total; record in docs/BUDGET.md).

| # | Capability | Why | Paid service? |
|---|---|---|---|
| 1 | Diary scheduling therapist + room + equipment with set-up/turnover time and no double-booking | Core of every product | No |
| 2 | Treatment catalogue with durations, prices (pence), room types, required equipment and therapist skills | Needed for #1 and online booking | No |
| 3 | Consultation/health forms linked to treatments, sent before arrival, signed, with "do not treat" flags and retention rules | Safety + UK GDPR special category duties [V]63 | No (email link: see #9) |
| 4 | Spa days and packages (access, treatments, lunch, add-ons) and group/couples bookings with each guest's details | How UK spas sell; Spabreaks distribution assumes packages | No |
| 5 | Hotel link: look up resident, charge to room, itemised posting back | Defines hotel spa software in the UK | Possibly £ — PMS vendors may charge for API/partner access [A]; owner to check per PMS |
| 6 | Online booking for guests (own widget) with rules on which slots show online | 24/7 sales; all vendors have it | No for the widget itself |
| 7 | Deposits, card-on-file, cancellation windows and no-show charges, with fair-terms wording | Revenue protection; must follow GOV.UK/CMA guidance [V]61 | **£ payment gateway** (e.g. card processing fees) |
| 8 | Gift vouchers (own sale, e-voucher, balance, expiry shown at purchase, single/multi-purpose VAT flag) and third-party voucher redemption | Big UK revenue line; VAT rules [V]57 | **£ payment gateway** for online sale; free to record vouchers sold in person |
| 9 | Confirmations and reminders | Cuts no-shows | Email: may fit a free tier, check commercial terms [A]; **SMS is £** per message |
| 10 | Waitlist with offer-on-cancellation | Fills gaps | No (notifications via #9) |
| 11 | Reporting: utilisation, revenue per treatment hour, therapist productivity, turn-aways, no-show rate | Standard for hotel spas | No |
| 12 | Memberships and courses/series with recurring billing | Day spas and leisure clubs | **£ payment gateway** with recurring billing |
| 13 | Commission rules for therapists | Common, links to Taventra pay data | No |
| 14 | POS / retail with stock | Most vendors; Taventra already has Stock | Card terminal hardware/processing **£** if taking card payments |
| 15 | Yield / dynamic pricing by day, time, utilisation | Enterprise hotel feature (Book4Time, Zenoti, Agilysys) | No |
| 16 | Channel distribution (Spabreaks, Buyagift/Red Letter Days, marketplaces) | Volume, but partner contracts and commissions | Partner agreements; commissions **£** per booking |
| 17 | Guest self-service (manage/cancel booking, rebook) and review requests | Nice to have | No (uses #9) |

**Where Taventra stands today [A, from reading the repo, not tested]:** the Spa module already has a diary with rooms and treatments, booking statuses (booked, checked in, completed, cancelled, no-show), consultation questions with a go-ahead / with changes / do-not-treat decision, a purge job for consultation data, import and report export (`supabase/migrations/20261216100*_spa_*.sql`, `src/modules/spa/`). Gaps against the list: equipment, therapist skills and turnover time (#1–2 partly), packages/spa days and groups (#4), PMS charge to room (#5 — Taventra has a PMS framework, `pms_*` tables), public online booking (#6), payments (#7, #8, #12), reminders (#9), waitlist (#10), utilisation reports (#11), commissions (#13), yield (#15), channels (#16).

## 4. Sources

Vendor and official pages were read through a search tool's extract (direct fetch blocked). Dates of pages vary; several vendor pages are 2–6 years old.

1. [S] Health Club Management, Online booking feature — https://www.healthclubmanagement.co.uk/health-club-management-features/Online-booking/31912 ; Premier site https://premiersoftware.uk/more-bookings-with-less-effort
2. [S] Premier web booking and Premier Mobile — https://online.premiersoftware.co.uk/Book-OnlineV2/index.php
3. [V] Premier: Core integrates with Guestline PMS and EPoS — https://premiersoftware.uk/core-integrates-with-guestline-pms-and-epos/ ; Guestline partner page https://premiersoftware.uk/about-us/partners/guestline/ ; Hotel Perfect https://premiersoftware.uk/about-us/partners/hotel-perfect/ ; home page (Journey acquisition, OPERA testimonial, "70% of UK spas" claim) https://premiersoftware.uk/
4. [V] Online by Premier Software — https://premiersoftware.uk/support/online-by-premier/ ; memberships/loyalty https://premiersoftware.uk/spa-loyalty-schemes-and-why-you-need-them/
5. [V] Buyagift and Red Letter Days integration — https://premiersoftware.uk/about-us/partners/buyagift-and-redletterdays-integration/
6. [V] Spabreaks.com integration — https://premiersoftware.uk/?p=15748
7. [V] Why Core — https://premiersoftware.uk/why-core-is-the-perfect-solution-for-your-business/ ; membership retention email/SMS https://premiersoftware.uk/how-to-maximise-membership-retention-with-email-and-sms/ ; SMS marketing https://www.premiersoftware.uk/sms-marketing-why-now-is-the-perfect-time-to-use-it/
8. [S] Book4Time yield/online booking — https://www.hospitalitynet.org/news/4117086/book4time-advanced-yield-management-and-payment-solutions-for-hotels-and-spas ; https://book4time.com/?p=26090 ; Mews marketplace listing https://mews.com/en/products/marketplace/book4time-spa-solution
9. [V] Book4Time Pay — https://book4time.com/book4time-pay/ ; marketing & retention https://book4time.com/marketing-retention/
10. [V] Book4Time PMS integrations — https://book4time.com/hotel-pms-integration ; https://book4time.com/infor-hms ; https://book4time.com/fs-pms
11. [V] Book4Time product features — https://book4time.com/product-features/ ; reporting https://book4time.com/reporting/
12. [V] Agilysys Book4Time — https://www.agilysys.com/en/products/book4time/ ; integrations https://www.agilysys.com/en/products/book4time/book4time-software-integrations/
13. [V] Agilysys Spa — https://www.agilysys.com/en/products/spa/ ; online booking https://www.agilysys.com/en/products/book4time/appointment-booking-software/
14. [S] Agilysys Spa listings — https://www.capterra.com/p/206277/Agilysys-Spa/ ; https://www.sourceforge.net/software/product/Agilysys-Spa
15. [S] Spa Business, Agilysys Spa launch 2023 — https://www.spabusiness.com/wellness-products-and-services/New-spa-software-Agilysys-Spa-launches-at-2023-ISPA-Conference/351279
16. [V] Agilysys acquisition of Book4Time — https://www.agilysys.com/en/news/agilysys-announces-strategic-acquisition-of-book4time-spa-management-saas-solution-leader-2/
17. [S] ResortSuite SPA (Software Advice) — https://www.softwareadvice.co.uk/software/79878/resortsuite-spa ; Spa Business GuestEx feature https://www.spabusiness.com/spa-business-magazine/Promotional-feature-ResortSuite-ResortSuites-GuestEx-Enhancing-guest-engagement/33297
18. [S] ResortSuite destination spas — https://www.leisureopportunities.co.uk/news/ResortSuite-delivers-a-seamless-spa-software-management-system-for-destination-spas/303975
19. [V] ResortSuite — https://www.resortsuite.com/spas/ ; real-time reporting https://www.resortsuite.com/2011/02/27/699/
20. [V] Oracle OPERA Cloud 26.4 feature summary (Leisure Management) — https://docs.oracle.com/en/industries/hospitality/opera-cloud/26.4/oprnc/c_feature_summary.htm ; external leisure integration https://docs.oracle.com/en/industries/hospitality/opera-cloud/24.3/ocsuh/t_managing_reservations_scheduled_activities.htm
21. (unused)
22. [V] Zenoti online booking — https://www.zenoti.com/spa-management-software/online-booking ; spa software https://www.zenoti.com/spa-management-software
23. [V] Zenoti hotel & resort spa — https://www.zenoti.com/spa-management-software/hotel-resort-spa-software ; UK resort spa https://www.zenoti.com/en-uk/spa-management-software/resort-spa
24. [V] Zenoti spa appointment app — https://www.zenoti.com/spa-management-software/spa-appointment-app
25. (unused)
26. [V] Zenoti forms & charting — https://www.zenoti.com/platform/forms-and-charting ; aesthetic software https://www.zenoti.com/medical-spa-software/aesthetic-software
27. [V] Zenoti and compliance — https://help.zenoti.com/en/admin/zenoti-and-compliance.html (older GDPR blog relies on Privacy Shield; treat as out of date)
28. [V] Mindbody pricing (spa) — https://www.mindbodyonline.com/business/pricing?industry=spa ; spa booking blog https://www.mindbodyonline.com/business/education/blog/booking-and-scheduling-software-spas
29. [V] Mindbody fees help — https://support.mindbodyonline.com/s/article/203274043-How-do-I-create-a-termination-cancellation-fee?language=en_US ; scheduling https://www.mindbodyonline.com/business/scheduling
30. (unused)
31. [V] Booker spa software — https://www.booker.com/spa-software ; https://www.mindbodyonline.com/business/booker
32. [V] Booker hotel spa software — https://www.booker.com/hotel-spa-software
33. (unused)
34. [V] Phorest digital consultation forms — https://www.phorest.com/features/digital-consultation-forms/
35. [V] Phorest deposits by phone/in person — https://phorest.com/gb/updates/over-the-phone-booking-deposits
36. [V] Phorest features — https://www.phorest.com/features/
37. [V] Phorest SMS — https://support.phorest.com/hc/en-us/articles/360017457159-What-SMS-can-I-send-from-Phorest
38. [V] Phorest voucher commission — https://support.phorest.com/hc/en-us/articles/360019226919-How-do-promotional-Gift-Cards-Vouchers-affect-staff-commission ; pricing (SMS 5c beyond allowance, US page) https://www.phorest.com/us/pricing/
39. [V] Fresha payment policies — https://www.fresha.com/help-center/knowledge-base/payments/613-payments-policies-overview ; no-show fees https://www.fresha.com/help-center/knowledge-base/payments/617-charge-no-show-and-cancellation-fees ; set up https://www.fresha.com/help-center/knowledge-base/payments/101660-set-up-payment-policies
40. [V] Fresha scheduling — https://www.fresha.com/for-business/features/scheduling
41. [V] Fresha features — https://www.fresha.com/for-business/features ; gift cards https://www.fresha.com/help-center/knowledge-base/packages-memberships-and-gift-cards/72-set-up-gift-cards ; spa guide https://www.fresha.com/for-business/spa-and-sauna/best-spa-management-software
42. [V] Fresha consultation forms / patch tests — https://www.fresha.com/for-business/features
43. [V] Fresha marketplace (en-GB) — https://www.fresha.com/en-GB/for-business/features/marketplace
44. [V] Fresha new client fees — https://www.fresha.com/help-center/knowledge-base/billing-and-fees/101357-marketplace-new-client-fees ; pricing https://www.fresha.com/pricing
45. [V] Treatwell Connect pricing — https://www.treatwell.co.uk/partners/pricing/ ; partners https://www.treatwell.co.uk/partners/
46. [V] Treatwell commission help — https://help.treatwell.co.uk/connect/1000304-how-does-treatwell-s-commission-work ; new/regular clients https://help.treatwell.co.uk/pro/1000013-new-and-regular-customers-how-to-identify-them
47. (unused)
48. [V] Trybe hotel spa & leisure — https://try.be/hotel-spa-leisure
49. [V] Trybe overnights — https://try.be/trybe-overnight-stays ; Rezcontrol https://try.be/us/blog/trybe-and-rezcontrol-partner ; Stayntouch https://try.be/blog/trybe-stayntouch ; Protel https://try.be/integrations/protel ; Profitroom https://try.be/us/blog/profitroom
50. [V] Trybe API & integrations — https://try.be/us/api-integrations
51. [S] Spa Business, Spabreaks with Core — https://www.spabusiness.com/wellness-products-and-services/Maximise-spa-breaks-with-Core-by-Premier-Software/349825
52. [S] Spabreaks Trustpilot — https://uk.trustpilot.com/review/www.spabreaks.com
53. [S] Spafinder UK terms reproduced — https://www.cardly.net/gift-cards/united-states/spafinder-gift-card
54. [V] Spafinder partner redemption (US) — https://www.spafinder.com/pages/partner/how-to-redeem-cards
55. [S] Guestline API portal — https://developers.guestline.com/
56. [S] Hospitality Net, Agilysys acquires Book4Time — https://www.hospitalitynet.org/news/4123369/agilysys-announces-strategic-acquisition-of-book4time-a-spa-management-saas-solution-leader ; SEC 10-Q https://www.sec.gov/Archives/edgar/data/78749/000095017025007222/agys-20241231.htm
57. [V] HMRC VAT Notice 700/7 Business promotions — https://www.gov.uk/guidance/business-promotions-and-vat-notice-7007
58. [V] HMRC VAT and vouchers consultation (2017) — https://assets.publishing.service.gov.uk/government/uploads/system/uploads/attachment_data/file/664160/VAT_and_Vouchers_-_consultation.pdf
59. [S] Which?, gift voucher rights — https://www.which.co.uk/consumer-rights/advice/what-are-my-rights-with-gift-vouchers-and-cards-aCgOF7w7505Z ; Which? Conversation https://conversation.which.co.uk/money/unspent-gift-cards-vouchers-expired/
60. [S] NI Direct, shopping — https://www.nidirect.gov.uk/articles/shopping
61. [V] GOV.UK, Writing a fair contract for customers — https://www.gov.uk/guidance/writing-a-fair-contract-for-customers
62. [V] CMA unfair contract terms guidance (2026) — https://assets.publishing.service.gov.uk/media/6a609329b00f3323bf1a23f3/unfair_contract_terms_guidance.pdf
63. [V] ICO, conditions for processing special category data — https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/special-category-data/what-are-the-conditions-for-processing/ ; rules https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/special-category-data/what-are-the-rules-on-special-category-data/
64. [V] ICO, when is consent appropriate — https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/consent/when-is-consent-appropriate/

## Open questions for the owner

- Allow vendor domains in the session network if direct page checks are wanted before planning (blocked this time).
- Which payment gateway and SMS provider (if any) to price up — both need budget approval.
- Which PMSs matter first for the pilot (Taventra's PMS framework, Guestline, Mews, OPERA?) and whether their partner/API terms cost money.
- Whether to pursue Spabreaks / voucher-company feeds — these need partner agreements, not just code.
