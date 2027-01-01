# Launch reminders: everything left behind

_Created 04/12/2026 at the owner's request: "keep it for when we finish the project". Review this list before the customer pilot (Phase 8) and tick items off as they are done. Details live in the linked documents; this page only makes sure nothing is forgotten._

## 1. Settings only the owner can change (no cost)

- [ ] **Supabase sign-in email templates still say "F&B Hub".** Supabase dashboard → project "Taventra Hub app (London)" → Authentication → Emails: replace "F&B Hub" with "Taventra Hub" in every template (confirm sign-up, invite, magic link, change email, reset password, reauthentication). Claude has no tool for these settings.
- [ ] **Email sender name** shows Supabase's default until our own email provider is connected (Authentication → SMTP settings). See §2, "Email sender".
- [ ] **Leaked-password protection** in Supabase Auth (security advisor warning; COMPLIANCE_CHECKLIST 2.7). Still open after the Phase 8B review. Supabase offers it on the Pro plan and above only; the organisation is on the Free plan (checked 05/12/2026). Either enable it after upgrading (Authentication → password settings → prevent leaked passwords) or approve the free in-app check described in DEPLOYMENT_VERIFICATION.md (issue 7).
- [ ] **`pg_net` extension in the public schema**: security advisor warning, to review before launch (Phase 8B left it: moving it is a Supabase setting).
- [ ] **Deleting people:** use Settings → People → "Delete this person", not the Supabase dashboard. Since 04/12/2026 deleting an account in Authentication → Users is refused while the person still belongs to a business (this protects their records). Check the privacy notice explains the 10-year retention (COMPLIANCE_CHECKLIST 5.11).
- [ ] **Old Ireland Supabase project** (paused 02/12/2026, restorable for 90 days): decide whether to delete it before about 02/03/2027.
- [ ] **Vercel**: London region (`lhr1`) is set in `vercel.json`; check it in the dashboard after the next deployment.

## 1a. Company details for the website (owner, 05/12/2026)

**Required before launch: company name, contact email, telephone, company number and ICO registration number are still missing.** The law asks for them on the website, and since 25/12/2026 nothing in the footer shows that they are missing: a missing detail is left out and appears by itself once it is filled in.

Shown in the footer of every public page and in the legal pages, from `src/legal/company.ts`. In the legal pages, a table row or list line that only gives a missing detail is left out too; sentences that need it still say "to be added before launch".
- [ ] **Company name** (required before launch): the owner confirmed on 25/12/2026 that **Tanzfinity LTD is not registered yet**, so the footer and legal pages name only Taventra Hub. Once it is incorporated, set `legalName`, `companyNumber` and `registeredOffice` (planned: Inglewood, Llanwddyn, SY10 0LX, United Kingdom) in `src/legal/company.ts`, put the company back in the legal pages (each one's drafting notes say what changed), and raise `LEGAL_VERSION`, because the other party to the contract changes. A test stops the pages claiming a company while `legalName` is empty.
- [ ] **Who is behind Taventra Hub until then:** a business trading under a name that is not the owner's own must show the owner's name and an address for documents on its website and to customers (Companies Act 2006 Part 41, SI 2015/17; `docs/legal/drafts/company-information.md`, open point 1). Not shown: the owner asked for Taventra Hub only. Settle it with the solicitor before any real business signs up. No contract can be signed in the company's name before it exists.
- [x] Not registered for VAT, so no VAT number is shown.
- [ ] **Contact email** (required before launch): Set `email` in `src/legal/company.ts`; the `{{EMAIL}}` token fills every legal page.
- [ ] **Telephone number** (required before launch): required by the Provision of Services Regulations 2009. Set `telephone` in the same file.
- [ ] **Company number** (required before launch): once the company is incorporated, set `companyNumber`. It shows only together with the company name.
- [ ] **ICO registration number** (required before launch): after paying the fee (§2), set `icoNumber`.
- [x] Company details on **every public page**: done 05/12/2026 (owner: "build points 1–5"). The shared footer is on sign-in, request access, the demo, the Help Centre and invitation pages, and the landing and legal pages keep theirs. Once the details above are filled in, they show everywhere.
- [ ] **When a legal page changes:** update its "Pilot version" line. If the terms of service, DPA or acceptable use policy change in a way people must accept again, raise `LEGAL_VERSION` in `src/legal/version.ts`. Everyone is then asked to accept the acceptable use policy again. Businesses do not yet re-accept the terms of service and DPA in the app, so send the change notice the terms describe.

## 2. Paid decisions (each needs approval and an entry in BUDGET.md)

From PROGRESS.md §8 and COMPLIANCE_CHECKLIST §7:
- **Hosting decision (owner, 10/12/2026): stay on Supabase and Vercel, no VPS.** Upgrade both together the week before the first real business starts using the app, not before. Prices checked 09/12/2026 on supabase.com/pricing [S]: Supabase Pro US$25/month including US$10 compute credit (covers one project on Nano or Micro), daily backups kept 7 days, 100 GB file storage, 8 GB disk, 250 GB egress; point-in-time recovery is an extra US$100/month (not needed yet). A self-hosted VPS was ruled out: the app relies on Supabase Auth, RLS, Vault, Storage, Edge Functions and pg_cron, and self-hosting drops managed backups and leaves patching, backups and monitoring to us [S: Supabase self-hosting docs]. Before paying: re-check Supabase Pro, compute add-on and Vercel Pro prices, the pound amount and VAT, and record the spend in BUDGET.md.
- [ ] **Hosting that allows commercial use.** Vercel Hobby is personal and non-commercial only (7.1). Its data processing agreement covers only Pro and Enterprise, and Hobby content may be used for AI training (Phase 8E research). **Owner, 05/12/2026: pay at launch**, before any real customer data.
- [ ] **Supabase Pro**, for backups, no pausing and point-in-time recovery (7.2).
- [ ] **Choose the backups before launch (owner, 01/01/2027: "I will do it before launch, remind me").** Plan A (about US$125 + €3 a month, at most about 2 minutes lost; recommended) or plan B (about US$25 + €3, at most 6 hours lost). Details: `docs/superpowers/plans/2027-01-01-data-safety-and-backups.md`. No real business may start before this is set up.
- [ ] **Database size (compute).** On 05/12/2026 pages slowed to 10–30 seconds after a day of heavy testing. Each page view's queries were fast on their own, but even small lookups took 5–8 seconds, so the database's CPU was starved. Supabase's smaller sizes share CPU and can only run at full speed for short bursts [S: Supabase compute docs]; that this caused the slowdown is our reading [A]. Check the CPU graph in the Supabase dashboard (Reports → Database). Choose a size before real customers arrive. Run e2e tests against a separate development project, not the live one.
- [ ] **Email sender** for invitations and password resets. Supabase's built-in sender is for testing only.
- [ ] **Domain.**
- [ ] **Legal review**: terms, privacy policy, DPA, cookie statement, allergen and food safety wording (7.3, 1.2, 1.4).
- [ ] **Penetration test** before scale (2.9). Phase 8B was an internal review only (SECURITY.md §1ab).
- [x] **Spam check on the request-access form**: done 05/12/2026 without an outside service (a browser proof-of-work check, SECURITY.md §1ab). If spam still fills the 100-a-day limit, consider a third-party CAPTCHA such as Turnstile (new sub-processor and privacy notice change).
- [ ] **AI budget and switching on live answers** (Phase 8A built in practice mode). Steps: approve a monthly AI budget and record it in BUDGET.md; open an Anthropic API account and set a spend limit there; accept its commercial terms and DPA (add Anthropic as a sub-processor, COMPLIANCE 12.2); add `ANTHROPIC_API_KEY` in Vercel (server only, never committed); re-check model prices and the models in `src/modules/assistant/live.ts`; then a business manager chooses AI answers in Assistant → Settings. Test with the monthly limit set low first.
- [ ] **AI answers when the main model is busy or declines:** today a declined or failed live answer is logged and the person is told to try again; consider a fallback model before launch.

## 3. Legal and compliance (COMPLIANCE_CHECKLIST.md)

Must be done before real customer or staff data:
- [ ] ICO data protection fee (1.3): £52 a year for tier 1, or £47 by direct debit. **Owner, 05/12/2026: pay at launch**, then add the registration number (§1a).
- [ ] Data Processing Agreement (1.2).
- [ ] Privacy notice, and a staff privacy notice template (1.4).
- [ ] Sub-processors listed (1.13).
- [ ] Record of processing (1.5).
- [ ] DPIA covering clock-in location and clock-in photos, HR and pay data, and sick leave (1.6, 1.7, 5.12, 19.3).
- [ ] Clock-in photos: legitimate interests assessment and a paragraph in the staff privacy notice template (19.2).
- [ ] Article 9 condition and policy document for sickness absence records (1.8, 5.1).
- [ ] Retention schedule with automatic deletion; this needs a scheduled job and owner permission (1.9, 5.10).
- [ ] Data subject request procedures (1.10).
- [ ] Breach runbook, tested (1.11).
- [ ] Leavers' access and record deletion (5.11).

Employment records:
- [x] Young-worker checks (3.3). Built 09/12/2026; confirmed 15/12/2026.
- [ ] Irregular-hours holiday at 12.07% (3.5). Built 10/12/2026; left: a payroll professional checks the assumptions in 17.3 (rounding, the cap, pricing per hour rather than per week).
- [ ] Record retention periods confirmed against legislation (3.6–3.10).

Food:
- [ ] Re-check the allergen sources before launch (4.6), including:
  - the UK–EU SPS Agreement (applies from 01/03/2028);
  - the outcome of Food Standards Scotland's 2026 allergen consultation.
- [ ] Final wording review: the product never claims to guarantee safety or compliance (4.1).

Accessibility:
- [ ] Full WCAG 2.2 AA audit (6.1). The automated scan and keyboard checks were done in Phase 8C (DESIGN_SYSTEM.md §8.1). Still needed: manual testing with NVDA, VoiceOver and TalkBack; a manual keyboard review of rota drag and drop; charts with a screen reader; PDF and Excel exports; testing with disabled users if possible.

Trademarks:
- [ ] Vendor logos are shown without permission (owner's choice, 06/12/2026). Ask each vendor for permission or partner status before launch. Replace a logo with a lettermark at once if a vendor objects. Usage lines seen on 06/12/2026 (sources in docs/INTEGRATIONS_RESEARCH.md, "Logo sources"):
  - Oracle (https://www.oracle.com/legal/logos/): "You must have Oracle's written authorization to use the Oracle logo or O Tag." Shown for Oracle OPERA Cloud.
  - Square (https://squareup.com/gb/en/logo): "The Square logos, assets and media resources are for editorial purposes only. For non-editorial uses, please request permission at press@squareup.com."
  - SumUp (https://www.sumup.com/en-gb/press/): "The SumUp logos and media assets provided here are intended solely for editorial purposes. For non-editorial purposes, kindly seek permission by contacting press@sumup.com."
  - Cloudbeds (https://www.cloudbeds.com/newsroom/): "Our brand guidelines include proper and approved ways to use the Cloudbeds brand and logo." The guidelines PDF could not be read as text; read it before launch.
  - Zettle shows PayPal's mark; PayPal's brand terms were not read.
  - Lightspeed's and Xero's brand pages (brand.lightspeedhq.com, brand.xero.com) were not reachable.
  - No usage terms seen: Mews (none in its press kit or on its press page), apaleo (site header logo; no press kit found), Zonal (site header logo; none on the site), Xero (brand page not reachable; the site footer says only "'Xero', 'Beautiful business' and 'Your business supercharged' are trademarks of Xero Limited.").
  - 11 entries are still lettermarks (blocked hosts, or no usable official file); see INTEGRATIONS_RESEARCH.md.
  - Hosts still blocked in Claude's cloud environment, so the remaining logos and brand kits could not be fetched (06/12/2026). If the owner allows them, the logos can be fetched: assets.ctfassets.net, brand.lightspeedhq.com, assets.lightspeedhq.com, assets.eposnow.com, eviivo.com, pos.toasttab.com, website.tevalis.com, www.vitamojo.com, quickbooks.intuit.com, brand.xero.com, www.paypal.com. Little Hotelier and SiteMinder sit behind a Cloudflare challenge (www.littlehotelier.com and www.siteminder.com answer 403 to automated browsers), so allowing a host will not help there; their logos need to come from the vendor directly.

Hotel PMS, Guestline RezLynx (06/12/2026; COMPLIANCE_CHECKLIST §13):
- [ ] Ask Guestline for an interface and test credentials; confirm fees and certification. This is the owner's or a hotel's action (no sign-up or spend without approval). Live mode stays "unproven" until a hotel's credentials have worked.
- [ ] Questions for Guestline (spec §10, plus two from the build):
  1. How does a hotel request an Interface ID for a third-party system, and is there a fee?
  2. Is there a test site?
  3. Is certification required?
  4. What are the production endpoint and the rate limits? A new endpoint changes three places, which must stay in step: `private.pms_endpoints` (a migration), `ENDPOINT_KEYS` in `src/modules/pms/schemas.ts`, and `ALLOWED_HOST` in `supabase/functions/_shared/rezlynx/run.ts`; then redeploy `pms-sync`.
  5. What is the largest `Limit` allowed in `pmsbkg_BookingSearch`?
  6. Does the API gateway (developers.azure-api.net) need a subscription-key header? The `pms-sync` function sends none today.
  7. For very large hotels, how long do the booking searches take? The function caps a sync at 2 minutes and replies at 5 MB; Edge Function CPU time on the Supabase plan may also limit a large site, so check it with the first big hotel.
- [ ] Bring the DPA and sub-processor wording up to date before any live hotel connects (COMPLIANCE 13.2).
- [ ] The April 2027 minimum wage rates are in migration `20270116200010` (29/12/2026; live 30/12/2026). Before 01/04/2027, check on legislation.gov.uk that the regulations were made with the same figures (COMPLIANCE 3.12).

## 4. Owner reviews still pending

- [ ] Rota R1–R6 and the 03/12/2026 fixes: approved, but the owner will check them all again and may come back with changes.
- [ ] Known gaps G1–G6 and the 04/12/2026 follow-ups: awaiting the owner's review.
- [ ] Phase 7A Maintenance: approved 04/12/2026, but the owner will check it again and may come back with changes. Small gaps: urgent-fault push notifications are not marked urgent on the phone (send-push only knows older urgent kinds); fault photos have no retention period yet.
- [ ] Phase 7B Audits: approved 04/12/2026, owner will re-check it before launch. Gaps: audit photos have no retention period yet (9.2); a "don't photograph people" hint for audit and fault photos; the food hygiene example's wording to check against FSA guidance (9.1); audits are not yet on the dashboard "Audits" widget (it still shows the placeholder).
- [ ] Phase 7C Stock: approved 04/12/2026, owner will re-check it before launch. Gaps by design for now: no till/POS link (sales are not taken off), no purchase orders or emailing suppliers (the order list is print-only), no recipe costing or transfers between properties as a single step (use an adjustment at each), counts apply as soon as a stocktake is submitted (sign-off is a review, not a gate). Privacy notice to cover supplier contacts and staff names on stock records (10.4).
- [ ] Phase 7D Events & banqueting: approved 04/12/2026 ("I approve 7D for now but we will come back to it later before launch"); re-check before launch. Gaps by design for now: no payments taken (they are recorded only), no link to the rota for event staffing or to stock for ordering, no menu packages or costing beyond priced sheet lines, no emails to organisers. Before launch: privacy notice for organisers and guests' dietary needs, including the Article 9 condition for health data and a retention period (11.2, 11.3).
- [ ] Customer interviews: 8–12 operator conversations (still open).

- [ ] Phase 8A Assistant: approved 04/12/2026, owner will re-check it before launch. Live AI answers are off until the steps in §2 are done.
- [ ] Phase 8B security and performance review: approved 05/12/2026, owner will re-check it before launch. Inline scripts are now blocked by a per-request nonce (05/12/2026). Left open: the `glob` advisory reached through `exceljs` (no fix yet, the vulnerable part is not used).
- [ ] Phase 8C mobile and accessibility: approved 05/12/2026. Manual screen reader testing still open (§3, 6.1).
- [ ] Phase 8D help guides and test scripts: approved 05/12/2026; the owner will come back to it. Before the pilot:
  - Run docs/UAT_TEST_SCRIPTS.md with real testers in a test business.
  - The Help Centre was completed on 25/12/2026: every page of the app has a guide, and a test fails when a new page has none. Every page with a guide has its "?" button (Home, the staff Home, the rota and the rota print page since 25/12/2026); the pictures of Home and the rota were taken before that and do not show it. When a screen changes, retake its pictures from the local app (how to: top of `scripts/help-screenshots.mjs`).
  - Read the website instructions again before launch (WordPress, Wix, Squarespace): those companies rename things, and the codes were tried on plain pages only.
- [ ] Phase 8E legal drafts (05/12/2026), awaiting the owner's approval. Before any page goes on the website:
  - fill in the placeholders;
  - make the decisions listed in docs/legal/README.md (Vercel plan, ICO fee, phone number, sign-in cookie length, liability caps, Online Safety Act assessment);
  - get the solicitor review.

  Build items the drafts rely on:
  - a complaint form and log;
  - a way to object to stored preferences;
  - a whole-business export and deletion;
  - a demo clean-up job (built 26/12/2026, migration `20270106100060`, live);
  - retention jobs;
  - a fallback for clocking without location;
  - pinning the live AI location.

  Owner checks in a browser:
  - the DPF list entries for Vercel and Google;
  - the Vercel and Anthropic sub-processor lists;
  - subscribing to Supabase and Vercel sub-processor notices.
- [ ] Load test before the pilot. While 40-odd screenshots were taken quickly in a row, the free database briefly timed out on the Action Centre and approvals count, which normally take 0.2–1 s. Once, a report also showed "no earlier period" because one of its queries failed. Check behaviour with several managers at once, and decide whether the paid database tier is needed (needs approval, BUDGET.md).

- [ ] Module plans (05/12/2026): set the base plan's modules and price (Admin → Plans; the base plan starts empty), then move each business's launch grants (one manual grant per module, note "Granted at launch of plans, 05/12/2026") onto its contract plan, ending the extras it does not pay for. New businesses get no modules until their plan is granted. Customer terms need wording for plans, extras and what happens when a module ends (COMPLIANCE 7.7). Running the e2e specs now needs the owner test account to be a platform admin for the whole run (`E2E_PLATFORM_ADMIN=1`).

## 5. Deferred features (not started; each needs approval)

From PROGRESS.md §7:
- **Phases still to come:**
  - Phase 6: management intelligence.
  - Phase 7: more modules.
  - Phase 8: pilot and launch.
  - AI Stages F–G.
- **Better reports** (owner request, 04/12/2026): today's reports (Workforce reports, rota stats, timesheets, payroll export, food safety inspection pack) work but are basic. Review what operators need and design clearer, more useful reports. Overlaps with Phase 6, management intelligence. **Partly done in Phase 6C (04/12/2026):** trends against the previous period, properties side by side, labour against budget and forecast sales, and a food safety summary on the Reports page. Still open: Workforce reports, timesheets and the payroll export as they were; actual sales from a till system (needs an integration).
- **HR:**
  - staff documents;
  - tips;
  - minimum-wage age checks.
- **Rota:**
  - shift reminders (need a scheduled job);
  - holiday pay for irregular hours.
- **Leave:**
  - document uploads;
  - different hours or team for each day of one leave.
- **Allergens:**
  - customer allergen requirements;
  - menus and PPDS labels;
  - free-from claims.
- **Food safety:**
  - probe and sensor integrations (paid hardware);
  - HACCP plan builder;
  - supplier approval;
  - optionally, a dedicated cooking and reheating log. Today these are temperature questions in Daily Operations checklists.

- **Large businesses (over 1,000 people):** a few reads still load one row per member and would need paging (SECURITY.md §1ab):
  - staff profiles, rota people, leave requests and shift claims on the rota;
  - memberships on the staff reports;
  - the stock item cap in the Assistant;
  - maintenance asset lists.

## 6. Housekeeping

- [ ] **Clock-in photo storage.** Photos are about 30–80 KB each and kept 60 days. A 50-person business clocking 4 times a day stores roughly 1 GB over 60 days; the free Supabase plan includes 1 GB of storage in total [S] (to confirm on the pricing page). Check usage before onboarding real businesses (Supabase pricing page) and decide on a paid plan or a shorter period (owner approval, BUDGET.md).

- [ ] The showcase demo (Oakmere) is rebuilt only when the owner asks (last rebuilt 22/12/2026; wedding menu re-uploaded and sheet re-issued 17/12/2026). Rebuild it before demos to customers, then upload the wedding menu again and re-issue that sheet (docs/PROGRESS.md §4).
- [ ] **Hotel PMS in the Oakmere demo needs a rebuild the owner asks for.** The builder's step 24 (`private.demo_pms`, 06/12/2026) adds practice hotel figures for Oakmere House, but the current demo was built before it, so it shows no hotel figures until the next rebuild. New /demo sandboxes already get them.
- [ ] Delete leftover `e2e-` test businesses before handing over.

## 7. Spa & Wellness

- [ ] **Processor terms for health data.** Before any business switches spa consultations on, Taventra's data processing terms must say that it holds special category health data (consultation answers and decision notes) for the business, encrypted and reached only by people the business gives `spa.consult`. Get the DPA wording checked (owner; legal advice may cost money, so BUDGET.md first).
- [ ] **Guest privacy notice.** Each business's own guest privacy notice must mention spa consultations, why they are kept and for how long. Point businesses to `docs/legal/spa-dpia-template.md`, which they complete and sign off before switching consultations on.
- [ ] **Spa export and erase buttons.** The functions exist and are tested; the appointment page needs buttons for `spa.consult` holders (download the answers, clear them) before any business switches consultations on.
- [ ] **Before any real business puts online booking or the events enquiry form on its website, or sends a proposal, contract or invoice:** commercial hosting (Vercel Hobby does not allow it), a rate limit for each visitor on `/book/*`, `/enquire/*`, `/embed/*` and `/event-document` in the hosting firewall, and a check of the business's privacy notice.
- [ ] **Try the codes in real website builders.** Squarespace, Wix and WordPress.com have only been read about; test pages were plain HTML.
- [ ] **Spa in the Oakmere demo needs a rebuild the owner asks for.** Builder step 35 (`private.demo_spa`) adds therapists, rooms, treatments and today's diary (consultations stay off, no health answers). The current demo was built before it.
