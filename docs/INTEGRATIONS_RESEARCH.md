# Integrations research (Phase 7E)

Research only: no accounts, sign-ups, contact with vendors or spend. Nothing here is a decision; any build or spend needs owner approval (docs/BUDGET.md).

**Checked on 04/12/2026.** Read-only research. No accounts, sign-ups or contact with anyone.

## How much of this is verified

The session's network blocked direct page fetches. Every vendor developer site I tried failed to resolve: developer.squareup.com, developer.zettle.com, developer.xero.com and developer.eposnowhq.com. I could only use web search, which returns summaries and short extracts of pages, not the pages themselves. So **nothing below meets the strict [V] bar** (opened and read on the vendor's own page). Tags used:

- **[S-vendor]**: the source is the vendor's own domain (URL given), but I saw it only through a search summary, not by opening it. Treat it as close to verified, but re-check before any decision.
- **[S]**: a third-party source (integration aggregator, blog, reseller help centre).
- **[A]**: my assumption or inference.

Any price marked [S] or [A] needs confirming on the vendor's page before spending anything. To get true [V] checks, the hosts above need to be allowed in the session's network settings.

---

## (a) Tables by category

### 1. EPOS / till systems

| Vendor | Public API? | How a partner gets access | Cost / terms | Useful data | Evidence |
|---|---|---|---|---|---|
| **Square** | Yes | Self-serve developer account. Venues connect through OAuth. Listing on the App Marketplace is a separate review. | APIs are free to developers; sellers pay only card-processing fees. Marketplace requirements include Labor API rules (added 08/2024). | Orders API (sales, items sold). Labor API: timecards (hours actually worked) and scheduled shifts (beta). Team API. Note: the old "Shift" endpoints were deprecated 21/05/2025 and due to retire 21/05/2026 (use Timecards). | [S-vendor] https://developer.squareup.com/gb/en ; https://developer.squareup.com/docs/app-marketplace/requirements/general ; https://developer.squareup.com/docs/changelog/connect-logs/2025-05-21 ; https://developer.squareup.com/docs/labor-api/scheduling |
| **Zettle (PayPal)** | Yes | Self-serve developer portal, OAuth 2.0. Three app types: self-hosted, partner-hosted, SDK. For self-hosted apps the venue creates an API key in its own account and picks scopes such as READ:PURCHASE. | Fees not found. Could not open the developer portal to check. | Purchases (sales), products, inventory | [S-vendor] https://developer.zettle.com/docs/get-started/user-guides/sign-up-for-a-developer-account ; https://developer.zettle.com/docs/get-started/concepts/types-of-apps ; https://github.com/iZettle/api-documentation/blob/master/authorization.md |
| **SumUp (payments)** | Yes | API key for a single merchant, or OAuth for apps serving many merchants (apps registered in merchant settings). | No developer fee seen. Not verified. | Transaction history with `changes_since` sync (scopes `transactions.history` / `transactions.read`). These are card payments, not itemised sales. | [S-vendor] https://developer.sumup.com/api/transactions ; https://developer.sumup.com/tools/authorization/oauth |
| **SumUp POS (formerly Goodtill)** | Yes (separate API from SumUp payments) | "All SumUp POS stores have access to our API." Demo account available from their customer success team. Webhooks for new sales. The External Sale API needs a Vendor-Id token from pos.support.uk.ie@sumup.com. Each customer needs its own set of credentials. | Not published | Itemised sales, which suits stock depletion and labour % | [S-vendor] https://support.thegoodtill.com/support/api ; https://support.thegoodtill.com/access-goodeats-sales-via-api ; https://support.thegoodtill.com/support/external-sale |
| **Epos Now** | Yes (REST, V1/V2) | Self-serve developer sign-up, credentials sent by email. Venue creates an "API Device" in its Back Office (Web Integrations). Uses an access token in a Basic auth header, not OAuth. Large products are pointed to a partner route. | The venue may need a paid "API module" add-on from Epos Now [S]. Rotaready says Epos Now "may apply a cost to facilitate their API" [S]. No price published. | Transactions, products, stock | [S-vendor] https://developer.eposnowhq.com/Docs/SignUp ; https://developer.eposnowhq.com/Docs/Authentication ; [S] https://help.rotaready.com/en/articles/6292386-epos-now ; https://support.haddock.app/en/article/epos-now-connect-pos-1fxk1vv/ |
| **Lightspeed Restaurant (K-Series)** | Yes, gated | Apply to the partner programme, get approved, then request API access through a separate form and work with a Partner Manager. Building your own integration directly is for Lightspeed customers only. | "No fee to apply; commercial terms vary" [S]. Lightspeed says API costs "vary significantly" and that it has several API plans (prices not published) [S-vendor]. Custom API access for a merchant is priced per location [S]. | Sales, items, staff (details are behind the partner portal) | [S-vendor] https://www.lightspeedhq.com/uk/partners/integrate/ ; https://www.lightspeedhq.com/au/pos/restaurant/api/ ; [S] https://docs.codat.io/integrations/commerce/lightspeed-k/commerce-lightspeed-k-setup ; https://partner-program-directory.partnerfleet.io/partners/lightspeed-integration-partners-program |
| **Toast (UK)** | Yes, gated | Formal partner application: sign the API documentation licence, complete the full application, then certification. Some venues need a "Partner Connect" subscription. | Partner fees not published. A 2019 report of a 30% revenue share is unverified and out of date [S]. | Orders, labour, menus | [S-vendor] https://doc.toasttab.com/doc/devguide/integrationDevProcess.html ; https://pos.toasttab.com/partners/integration-partner-application ; [S] https://www.katalystos.com/blog/pos-api-access-and-what-integrations-cost |
| **Tevalis** | No public docs found | Partner integrations only. Workforce.com and Harri have rota integrations that pull Tevalis sales. | Unknown | Sales for demand-based rotas (as used by partners) | [S] https://www.workforce.com/uk/integrations/tevalis ; Tevalis brochures on issuu (marketing) |
| **Zonal** | No public developer docs found | 100+ "strategic technology partners". S4labour is its listed labour partner. | Unknown | Unknown | [S-vendor] https://www.zonal.co.uk/integrations ; [S] https://www.7shifts.com/integrations/zonal |
| **Vita Mojo** | Partner-gated (aggregator listing only) | Reporting API reportedly partner-gated. Could not reach Vita Mojo's own docs. | Unknown | Orders (QSR chains) | [S] https://apis.io/providers/vita-mojo-international/ |

How relevant each is [A]:
- **Small independents** (cafés, small restaurants, B&B bars): Square, Zettle, SumUp and Epos Now matter most.
- **Pub groups and multi-site operators**: Tevalis, Zonal and Lightspeed are more common.
- **Chains / fast service**: Toast and Vita Mojo lean that way.

I found no market-share data to back this up.

### 2. Accounting

| Vendor | API? | Access route | Cost / terms | Useful data | Evidence |
|---|---|---|---|---|---|
| **Xero** | Yes, OAuth 2.0 | Self-serve developer account | Tiered plans since 02/03/2026:<br>• Starter: free, up to 5 connections<br>• Core: AUD 35 a month, 50 connections, 10 GB data out a month, AUD 2.40 per extra GB<br>• Plus: about AUD 245 a month [S], 1,000 connections<br>• Advanced: about AUD 1,445 a month [S], 10,000 connections<br><br>App Partner certification is mandatory from Plus upwards and for an App Store listing; not needed on Starter or Core. Premium APIs (e.g. Journals) need Advanced plus a security assessment. A card on file is needed to move from Starter to Core. | Bills (supplier invoices for stock and maintenance costs), contacts, tracking categories; also Payroll UK (see section 3) | [S-vendor] https://developer.xero.com/pricing ; https://developer.xero.com/faq/pricing-and-policy-updates ; https://developer.xero.com/documentation/guides/oauth2/tenants/ ; [S] https://apideck.com/blog/xero-api-pricing-and-the-app-partner-program ; https://www.chift.eu/blog/xero-march-2026-changes-guide-for-third-party-developers |
| **QuickBooks Online** | Yes, OAuth 2.0 | Self-serve developer account. **Every** app connecting to real QuickBooks companies must pass an App Assessment questionnaire (about 30 minutes, then reviewed by Intuit) before production keys are released. | Intuit App Partner Program:<br>• Builder: free, up to 500,000 "CorePlus" API credits a month, no premium APIs<br>• Silver: USD 300 a month (Intuit blog figure)<br>• Gold: about USD 1,700 a month [S]<br>• Platinum: about USD 4,500 a month [S]<br><br>Fees started 28/07/2025. Intuit also says the API and App Store listing are free. | Bills, suppliers, accounts | [S-vendor] https://developer.intuit.com/app/developer/qbo/docs/get-started/partner-faq ; https://developer.intuit.com/app/developer/qbo/docs/learn/premium-apis ; https://developer.intuit.com/app/developer/qbo/docs/go-live/publish-app ; [S] https://www.apideck.com/blog/quickbooks-api-pricing-and-the-intuit-app-partner-program |
| **Sage Accounting (cloud, UK/IE)** | Yes (v3.1), OAuth | Free developer registration; trial businesses available for UK testing. Separate "Partner Journey" to list on the marketplace (terms not found). | API described as free. Partner or listing fees not found. | Purchase invoices, contacts | [S-vendor] https://developer.sage.com/accounting/guides/concepts/overview ; https://developer.sage.com/accounting/quick-start/set-up-the-basics ; https://developer.sage.com/accounting/journey ; [S] https://developers.apideck.com/apis/accounting/sage-business-cloud-accounting/overview |
| Sage 50 (desktop) | No open API for third parties found (see payroll) | | | | [S] Sage community, see section 3 |

Conversion note [A]: AUD 35 is roughly £17–19 a month at current exchange rates. I did not check the exchange rate.

### 3. Payroll: pushing hours from a rota / time app

| Vendor | API for hours? | Access / cost | Notes | Evidence |
|---|---|---|---|---|
| **Xero Payroll UK** | Yes: Payroll UK API with Timesheets (scope `payroll.timesheets`) | Same developer account and pricing tiers as Xero accounting | Approved timesheets flow into the pay run automatically. Best real API route for small venues. I could not see the full list of timesheet endpoints. | [S-vendor] https://xeroapi.github.io/xero-node/payroll-uk/index.html (SDK docs) ; https://blog.xero.com/product-updates/timesheets-for-employees-added-to-payroll-uk-nz |
| **Sage Payroll (cloud)** | Yes: `POST /api/v1/companies/{id}/hourly_compensations` | Developer reference exists. Partner terms not found. Developer docs still use the old product name, so the endpoint may not be current. | Sage HR has a native timesheet link to it. | [S-vendor] https://developer.sage.com/payroll/reference/api-calls/ ; https://developer.sage.com/api/payroll/sub_api_reference |
| **Sage 50 Payroll (desktop)** | **No open API** (Sage UK community) | Free file import: "Timesheet Payments" template under File > Advanced Data Import | Deputy, Workforce.com, TimeDock and others all export files for this import rather than using an API. | [S] https://communityhub.sage.com/gb/sage-50-payroll/f/online-services/264329/api/633242 ; https://help.deputy.com/hc/en-au/articles/4694965046031 ; https://help.workforce.com/en/articles/6992690-sage-50-uk |
| **Staffology (IRIS)** | Yes: full REST API; pay lines can be set from hours | Pricing is per payslip (roughly £39–43 a month for 1–19 payslips per third-party sites, which disagree). API-specific pricing and how keys are issued: not found. | Also has a built-in "import time worked" screen for connected time and attendance services. | [S-vendor] https://www.staffology.co.uk/?p=605 ; https://app.staffology.co.uk/api/docs/models/payline ; https://help.staffology.co.uk/payroll/administration/connected-services/time-attendance/import-time-worked.htm ; [S] https://www.g2.com/products/iris-software-group-staffology-payroll/pricing |
| **BrightPay (UK)** | No API found | Free CSV import: Payroll > Import > Hourly Payments (also daily payments, additions, deductions, notes). Header-row matching and saved column mapping. | Fields: normal hours; overtime at 1.5x, 2x, 3x (and other multipliers); rate; department; tax/NIC/pension/holiday flags. | [S-vendor] https://www.brightpay.co.uk/docs/bpol/importing-pay-data-using-csv-file/importing-hourly-payments-using-csv-file/ ; https://brightpay.co.uk/docs/21-22/importing-pay-data-using-csv-file/importing-hourly-payments-using-csv-file |
| **Moneysoft Payroll Manager** | No API found | CSV import: Pay > Pay Details > Import CSV. Employees matched on Works Number; hours mapped to rate columns. | Could not find Moneysoft's own documentation; the mappings come from time-app vendors. | [S] https://help.timekeeper.co.uk/en/article/importing-into-moneysoft-1befrwz ; https://help.workforce.com/en/articles/6992675-moneysoft-integration-uk |
| **IRIS Payroll Business** | No API found | Clock-in file import, can be comma-separated. Quirks: payment number + 10000, hours ×100, rate ID ×100. | Full column layout not seen. | [S-vendor] https://www.iris.co.uk/support/knowledgebase/kb/11674/ |
| QuickBooks Payroll UK | Not researched in depth | QuickBooks UK help shows timesheet imports for "Online Advanced Payroll" | [A] Treat as CSV-only until checked | [S-vendor] https://quickbooks.intuit.com/learn-support/en-uk/help-article/time-tracking/importing-timesheets-quickbooks-online-advanced/L5RR0QwSw_GB_en_GB |

### 4. Hotel PMS (B&Bs / hotels)

| Vendor | API? | Access route | Cost / terms | Use for rotas / housekeeping | Evidence |
|---|---|---|---|---|---|
| **Mews** | Yes: Connector API | Open documentation and demo environment. Certification: run the integration for 48 hours on the demo environment, then a review, then a 2-week pilot if you want a Marketplace listing. A private integration is also possible. | Mews says the API is "open and free to build against". Any fees sit in the "Integration Specific Terms" of its Marketplace Terms (v2.0, effective 01/10/2026), which I did not find. | Reservations, arrivals/departures, occupancy-type data [A], useful for housekeeping lists | [S-vendor] https://docs.mews.com/connector-api/your-journey/certification ; https://docs.mews.com/connector-api/your-journey/private-integration ; https://www.mews.com/en/legal/mews-marketplace-terms |
| **Cloudbeds** | Yes | Partner request form (sometimes an NDA), then sandbox, then certification before connecting live venues | API is included in Premium and Enterprise plans, otherwise a paid add-on for the venue. Usage limits can lead to suspension. | Reservations and occupancy [A]; I found nothing specific on housekeeping endpoints | [S-vendor] https://developers.cloudbeds.com/docs/getting-started-as-a-partner-in-5-steps ; https://developers.cloudbeds.com/docs/property-and-group-account-api-access ; https://www.cloudbeds.com/terms/api/ |
| **Little Hotelier / SiteMinder** | Partner-only, through SiteMinder Exchange; each integration certified separately | Partner application. Third-party report says it can take weeks before sandbox access [S]. | Not published | Reservations only. Availability and rates are **not** available for Little Hotelier properties. | [S-vendor] https://developer.siteminder.com/siteminder-apis/apps/introduction/siteminder-exchange/getting-started ; https://developer.siteminder.com/get-started/integration-types/application ; [S] https://supergood.ai/api-report-card/little-hotelier |
| **Guestline (Access Group)** | API exists. **Updated 06/12/2026:** a public developer portal does exist (https://developers.guestline.com/); see §4a | Contact Guestline support for credentials (Interface ID, Site ID, username, password) | Unknown | Check-ins, check-outs, guest movements | [S] https://docs.cyclr.com/guestline-connector ; https://altexsoft.com/blog/pms-data-integration |

### 4a. Guestline RezLynx API (read 06/12/2026, for the RezLynx connection)

Read on Guestline's developer portal on 06/12/2026 ([V], https://developers.guestline.com/ and its "Rezlynx API" details page). This supersedes the 04/12/2026 Guestline row above, which found no portal. Design: docs/superpowers/specs/2026-12-06-pms-rezlynx-rooms-guests-design.md §2.

| Topic | Finding | Evidence |
|---|---|---|
| Protocol | SOAP (XML). Endpoint pattern `https://developers.azure-api.net/rezlynx-web-service/?soapAction=http://tempuri.org/RLXSOAP19/RLXSOAP19/<method>`. The portal says simpler REST endpoints are planned. The production endpoint is not stated; it comes with the credentials. | [V] portal, 06/12/2026 |
| Sign-in | `LogIn` with SiteID, InterfaceID, OperatorCode and Password: "These credentials will be supplied by your Guestline representative. … only certain API methods will be available, based on your InterfaceID." It returns a SessionID; sessions expire after inactivity (error 7007). `LogOut` exists. | [V] portal, 06/12/2026 |
| `pmsbkg_BookingSearch` | Filters include BookingStatus (PreArrival, Resident, Cancelled, CheckedOut, NoShow), ArrivalDate, DepartureDate, BookingType, Limit ("default 200"), ReturnAllGuestsInNameSearches and IncludeMasterBookings. Replies carry BookRef, RoomPickID, BookingType (Bedroom, Function, Nra, Master), BookingStatus, RoomTypeCode, Arrival, Departure, a Guests object, and contact, company and cost fields. | [V] portal, 06/12/2026 |
| `pmscfg_RoomTypeList` | Room types with RoomTypeClass (Bedroom, FunctionRoom, Other) and Pax. No room count per type is documented, so Taventra Hub asks the manager for "Rooms to sell". | [V] portal, 06/12/2026 |
| Not found | Webhooks or push notifications (so we poll hourly), fees, a public test environment, certification steps, rate limits, the largest allowed Limit, and a ready-made occupancy report. Open questions for Guestline are in LAUNCH_REMINDERS §3. | [V] absence on the pages read, 06/12/2026 |
| What we built | Counts only (arrivals, departures, in house, occupancy) for today and the next 13 days; live mode is unproven until a hotel provides credentials. Practice mode needs no Guestline contact. | [V] this repository (`supabase/functions/pms-sync`, `supabase/functions/_shared/rezlynx`) |

### 5. Supplier ordering / stock

| Vendor | Integration route | Realistic for us? | Evidence |
|---|---|---|---|
| **Bidfood / Brakes / Booker** | No public REST APIs found. Trading is through **EDI** (AS2, TRADACOMS/EANCOM/EDIFACT) set up via EDI providers, about 4 weeks onboarding for Brakes [S]. Ordering is through their own portals (e.g. Bidfood Direct, free to Bidfood customers). | **Not realistic now.** EDI is supplier-by-supplier onboarding work and usually needs a paid EDI provider [A]. | [S] https://xedi.com/partners/brakes-edi ; https://www.truecommerce.com/uk-en/trading-partner/brake-brothers-foodservice ; https://www.b2be.com/resource-centre/trading-partner/booker-group-plc/ ; https://www.sybycegedim.co.uk/?p=1670 |
| **Procure Wizard (Access)** | Partner integrations. Most EPOS links are a **daily file transfer**. Labelling-provider links requested via support ticket. | Only through partnership with Access | [S-vendor] https://www.theaccessgroup.com/en-gb/our-brands/procurewizard/integrations/ |
| **Kitchen CUT** | Has an API, but you must request it (sent as a Postman collection). EPOS marketplace; PLU-to-recipe mapping. | Possible but gated | [S-vendor] https://kitchencut.com/api-documentation/ ; https://support.kitchencut.com/how-to-connect-to-your-epos |
| **Apicbase** | Public developer docs (outlets, procurement, recipes, stock APIs) | Possible; API reportedly included with the venue's subscription [S]. Pricing is sales-led. | [S] https://apis.io/providers/apicbase/ ; https://www.xpay.sh/saas-pricing/apicbase-food-management/ |
| **Nory** | Published APIs (inventory, employee punch, etc.); access terms not found | Unclear; Nory is also a competitor in rota and stock | [S] https://apis.io/providers/nory/ ; [S-vendor] https://support.toasttab.com/en/article/Get-Started-with-the-Nory-Integration |

**Conclusion [A]:** for small venues, supplier data arrives as PDF/email invoices, portal downloads or CSV. CSV or invoice upload is the norm, and live supplier integration only makes sense at group scale.

### 6. File-import formats that give value with no partnership

| Target | Format | Key rules | Evidence |
|---|---|---|---|
| Xero bills | Xero's CSV template (Bills > New Bill dropdown > Import from CSV) | Keep the template headers; * columns are required; UK VAT names such as "20% (VAT on Expenses)"; you choose whether amounts include VAT | [S] https://www.saasant.com/blog/import-bills-xero/ ; https://fastlane-global.com/hk/blog/how-to-import-bills-into-xero |
| QuickBooks Online UK bills | CSV (Settings > Import data > Bills) | Required columns: Bill no., Supplier, Bill Date, Due Date, Account, Line Amount, Line Tax Code. D/M/YYYY dates. No more than 100 bills per import. No credit notes. | [S-vendor] https://quickbooks.intuit.com/learn-support/en-uk/help-article/import-transactions/import-bills-quickbooks-online/L4Q6QWsRw_GB_en_GB |
| BrightPay | Hourly / daily / additions / deductions CSV | See section 3 | as above |
| Sage 50 Payroll | Timesheet Payments import template | See section 3 | as above |
| Moneysoft | Pay Details CSV | Works Number plus rate columns | as above |
| IRIS Payroll Business | CLOCKIN comma-separated file | Number offsets and ×100 scaling as described in section 3 | as above |
| Xero Payroll UK timesheets via CSV | **Not found natively.** EasyCSV (a paid Xero app) can create pay runs and time entries from CSV. | [S-vendor] https://apps.xero.com/uk/function/time-tracking/app/easycsv |

---

## (b) Recommended shortlist for a small UK venue (build in this order)

1. **Payroll CSV export pack (BrightPay, Sage 50 Payroll, Moneysoft, IRIS, plus a generic CSV).** No partner, no fee, no approval, and it covers the most widely used desktop payroll products. It builds directly on the existing payroll export. This is the pattern Deputy, Workforce.com, TimeKeeper and TimeDock all use [S].
   - **Owner needs:** nothing paid. Ideally a sample export from a real or trial copy of each product to test column mapping (BrightPay and Sage 50 are desktop products; using a trial is the owner's call).

2. **Xero: accounting bills plus Payroll UK timesheets, one OAuth connection.** One integration covers both supplier costs (stock and maintenance spend) and pushing approved hours into the pay run.
   - **Free** on Starter for up to 5 connected businesses, which is enough for owner testing and a pilot.
   - Core costs AUD 35 a month for 50 connections. No certification needed until Plus or an App Store listing.
   - **Owner needs:** a free Xero developer account and a demo company. Approval for any move to Core (card on file, record in BUDGET.md). Check the Xero Developer Platform Commercial Terms for commercial use (https://developer.xero.com/xero-developer-platform-commercial-terms, not read).

3. **Square (sales by hour for labour %; items sold for stock depletion; optionally timecards).** Free APIs, self-serve, OAuth, no partner approval needed to connect your own customers. A Marketplace listing is optional and comes later.
   - **Owner needs:** a free Square developer account (sandbox). Agreeing to Square's developer terms (not read here).

4. **One more mass-market small-venue till: SumUp POS or Epos Now (Zettle as an alternative).** Choose based on what pilot venues actually use [A].
   - SumUp POS: API is open to all its stores, with webhooks.
   - Epos Now: self-serve, but the venue may pay for an API add-on (price unknown).
   - **Owner needs:** a developer sign-up and a demo account from the vendor. Confirm any venue-side fee before promising the feature.

5. **(Hotels / B&Bs, later) Mews Connector API.** The only PMS with openly documented, self-serve, free-to-build access.
   - Cloudbeds and SiteMinder/Little Hotelier need a partner application, and Little Hotelier exposes only reservations.
   - **Owner needs:** a Mews demo environment, certification time, and a read of the Marketplace "Integration Specific Terms" for any fees.

**Defer:**
- QuickBooks Online: free Builder tier, but Intuit's app assessment is needed even for private use. Do after Xero.
- Sage cloud payroll: endpoint may be out of date.
- Staffology API: pricing unclear.
- Lightspeed, Toast and Zonal: partner applications with unpublished commercial terms; worth it only once there are paying multi-site customers.
- All supplier EDI.

Unified-API aggregators (Codat, Chift, Apideck) exist and cover Lightspeed K-Series, Zettle, Xero and others [S], but they are paid services and I did not check their pricing. They would need budget approval.

## (c) What free CSV import/export covers in the meantime

- **Hours to payroll:** BrightPay, Sage 50 Payroll, Moneysoft and IRIS all accept hours files. Xero Payroll UK does not natively (it needs the API or a paid CSV app).
- **Supplier costs to accounting:** CSV bills for Xero and QuickBooks UK. For example, maintenance contractor invoices and stock purchases logged in Taventra exported as bills.
- **Sales into Taventra:** every till listed can export sales reports to CSV/Excel from its back office [A, not checked per vendor]. A daily or weekly sales CSV upload, with a column-mapping screen, would give labour % against sales, and item-level depletion once PLUs are mapped to stock items (the same mapping Kitchen CUT asks for).
- **Supplier price lists / invoices:** CSV upload of supplier invoices or price lists, which matches how small venues actually work with Bidfood, Brakes and Booker.
- **PMS occupancy:** a daily arrivals/departures CSV from the PMS to drive housekeeping lists and rota demand [A: export features not checked per PMS].

## Gaps and caveats

- No Square, Zettle, Xero, Epos Now or Toast developer **terms of use** were read in full. Commercial-use clauses, data retention rules and restrictions on competing products all still need reading.
- Not found or not reachable:
  - Vita Mojo's own developer docs
  - Zonal and Tevalis developer docs
  - Lightspeed, Toast and Epos Now fee schedules
  - Staffology API pricing
  - Xero Payroll UK full timesheet endpoint list

## Logo sources for /integrations (06/12/2026)

Owner, 06/12/2026: official logos on the public `/integrations` page, accepting the trademark risk (LAUNCH_REMINDERS §3). Rules (spec §8.4): the vendor's own file only (press or brand kit first, then its website), no third-party logo sites, shape and colour unchanged. An entry with no usable official file shows a lettermark in design tokens. Fetched read-only (curl, or headless Chromium for pages that build the header in script); no forms, no sign-ins. Every SVG is checked by `integrations.test.ts`: no script, foreignObject, image, links, event handlers, `data:`/`javascript:` URLs or outside references.

| Key | File | Source URL | Fetched | Changes made | Licence or brand-guideline note |
|---|---|---|---|---|---|
| `mews` | `mews.svg` | Press kit: https://www.mews.com/api/media/file/Mews%20Media%20KIt-2026.zip (`1. Logo/SVG/MEWS_WORDMARK_BLACK.svg`), linked as "Download media kit" from https://www.mews.com/en/press | 06/12/2026 | Transparent padding trimmed (1920×1080 canvas → viewBox `423 461.187 1073 155.954`); paths and colour untouched | No usage terms in the kit or on the press page. The kit marks its pink files "[MERCH ONLY]" (not used). |
| `cloudbeds` | `cloudbeds.svg` | Media kit: https://www.cloudbeds.com/wp-content/uploads/2025/11/Cloudbeds-Media-kit.zip (`Cloudbeds Logos/SVG/cloudbeds_logo.svg`), linked from https://www.cloudbeds.com/newsroom/ | 06/12/2026 | Illustrator `<metadata>` block (editor data, not drawn) removed | Newsroom: "Our brand guidelines include proper and approved ways to use the Cloudbeds brand and logo." The guidelines PDF in the kit is image-only (no text could be extracted), so its rules were not read. |
| `opera_cloud` | `opera_cloud.svg` | https://www.oracle.com/hospitality/hotel-property-management/hotel-pms-software/ (header `<svg class="u38-oicn">`, byte for byte from the page source; brand-kit downloads need an Oracle account) | 06/12/2026 | None | Oracle corporate mark, so the alt text is "Oracle logo". https://www.oracle.com/legal/logos/: "Remember that you are generally not able to use Oracle logos unless you are specifically licensed or authorized to use them." and "You must have Oracle's written authorization to use the Oracle logo or O Tag." Request route: trademar_us@oracle.com. |
| `apaleo` | `apaleo.png` | https://apaleo.com/apaleo-logo-dark.png (the site header logo, alt "Apaleo logo"; no press kit found on apaleo.com) | 06/12/2026 | None (PNG, 829×210) | None seen. |
| `square` | `square.svg` | https://squareup.com/gb/en (header `<svg class="LogoLockup">`, present in the page source). The logo kit (https://squareup.com/gb/en/logo → assets.ctfassets.net) is on a blocked host. | 06/12/2026 | None | https://squareup.com/gb/en/logo: "The Square logos, assets and media resources are for editorial purposes only. For non-editorial uses, please request permission at press@squareup.com." |
| `zettle` | `zettle.svg` | https://www.zettle.com/gb (header home-link `<svg aria-label="Home">`, present in the page source). It is PayPal's "P" mark ("Zettle by PayPal"), so the alt text is "PayPal logo". | 06/12/2026 | None | None seen on the page; PayPal's own brand terms were not read (www.paypal.com not allowed). |
| `sumup`, `sumup_pos` | `sumup.svg` | https://www.sumup.com/en-gb/ (header `<svg class="style_logo__bavOe" aria-label="SumUp">`, present in the page source). The logo kit (https://www.sumup.com/en-gb/press/ → assets.ctfassets.net) is on a blocked host. | 06/12/2026 | None (drawn in `currentColor`, which renders black, as on the site) | https://www.sumup.com/en-gb/press/: "The SumUp logos and media assets provided here are intended solely for editorial purposes. For non-editorial purposes, kindly seek permission by contacting press@sumup.com." |
| `lightspeed` | `lightspeed.svg` | https://www.lightspeedhq.com/uk/ (header logo SVG, read from the page). The brand toolkit (brand.lightspeedhq.com) and assets.lightspeedhq.com are blocked. | 06/12/2026 | `xmlns` added (an inline SVG needs it to work as a file). The site colours it with CSS (#191513); as a file it draws in default black. | Toolkit not reachable, so not read. |
| `zonal` | `zonal.svg` | https://www.zonal.co.uk/ (header `<svg id="zonal-logo">`, colours in its own `<style>`) | 06/12/2026 | None | None seen. |
| `xero` | `xero.svg` | https://www.xero.com/content/dam/xero/pilot-images/admin/icons/favicon/favicon.svg (the site's SVG icon: the Xero logo in its blue badge). The header wordmark is coloured by CSS, and brand.xero.com is not allowed. | 06/12/2026 | None | Site footer: "'Xero', 'Beautiful business' and 'Your business supercharged' are trademarks of Xero Limited." |

Lettermarks:

| Key | Why |
|---|---|
| `rezlynx` | www.guestline.com redirects to https://www.theaccessgroup.com/en-gb/our-brands/guestline/. That page shows only the Access Group mark (white, for dark backgrounds) and product icons; no Guestline or RezLynx logo was found. |
| `little_hotelier` | www.littlehotelier.com and www.siteminder.com answer 403 with a Cloudflare challenge; challenges.cloudflare.com is blocked. |
| `eviivo` | www.eviivo.com redirects to eviivo.com, which is blocked. |
| `newbook` | www.newbook.cloud publishes only white-on-transparent logos (`logo-transparent.png`, served as WebP: "Storable RV & Camping"; `logo-transparent-int.png`: white mark with "Newbook"). On the light plate they would be unreadable, and recolouring is not allowed. |
| `epos_now` | The logo is served from assets.eposnow.com (blocked); the press page has no kit on an allowed host. |
| `toast` | www.toasttab.com redirects to pos.toasttab.com (blocked). |
| `tevalis` | www.tevalis.com redirects to website.tevalis.com (blocked). |
| `vita_mojo` | vitamojo.com redirects to www.vitamojo.com (blocked). |
| `quickbooks` | quickbooks.intuit.com not allowed. |
| `sage_accounting` | www.sage.com answers 403 to automated browsers. |
| `payroll_csv` | A file export for several products, so a lettermark by design. |

Blocked hosts that hold logos or brand kits: assets.ctfassets.net (Square, SumUp kits), brand.lightspeedhq.com, assets.lightspeedhq.com, assets.eposnow.com, challenges.cloudflare.com (Little Hotelier, SiteMinder), eviivo.com, pos.toasttab.com, website.tevalis.com, www.vitamojo.com, quickbooks.intuit.com, brand.xero.com, www.paypal.com (not tried; PayPal brand terms).
