# Vendor (sub-processor) verification for Taventra Hub: Supabase, Vercel, web push services, Anthropic

Research and access date: 05/12/2026. Facts are as of that date.

**Evidence tags.** [V] means I read it on the vendor's own page in this session (fetched with curl and read as text). [S] means it comes from a search summary or a third-party page. [A] means my own analysis.

**What this file corrects in the earlier notes.** It replaces the [S] vendor facts in `dpa_article28_subprocessors.md` and `ai_assistant_legal.md`. The corrections that matter most:
1. **Anthropic contracting entity.** For UK customers the contracting party is **Anthropic Ireland, Limited**, not Anthropic, PBC. The governing law is Irish, and disputes go to arbitration in Dublin.
2. **Anthropic API retention.** Two Anthropic pages disagree. privacy.claude.com says API inputs and outputs are deleted within 30 days. The platform docs say conversation content is not retained by default.
3. **Supabase DPA.** The DPA is incorporated into the standard Terms of Service, so it applies on the Free plan too, with no separate signature. The contracting entity is **Supabase Pte. Ltd. (Singapore)**.
4. **Vercel DPA.** The DPA says it applies to **Pro and Enterprise plans only**. Vercel's transfer schedule for UK data uses SCCs plus the ICO Addendum (Vercel calls it "UK IDTA"). Vercel *also* states that it participates in the DPF, including the UK Extension.
5. **Supabase breach notice.** The window is 48 hours where feasible. Sub-processor change notice is 30 days, but only if you subscribe, and you then have 5 days to object.

**Hosts I could not reach.** The session proxy returned "403 no rule or network setting allows this host" (or a DNS failure) for these hosts, each tried at least twice:
- security.vercel.com (Vercel Trust Center and sub-processor list)
- trust.anthropic.com (Anthropic sub-processor list and certifications)
- all mozilla.org hosts and mozilla-services.readthedocs.io
- www.apple.com/legal/privacy
- policies.google.com

**www.dataprivacyframework.gov** loaded, but it is a JavaScript-only single-page app. The HTML has no participant data, and the list cannot be read without a browser. I did not query its back-end API. **So no DPF status below is [V] from the DPF list itself.** Where a status is given, it is what the vendor says on its own page about itself, tagged [V-vendor-claim], or a search finding, tagged [S].

---

## Summary table (for the DPA sub-processor annex, privacy notice and AI notice)

| | **Supabase** | **Vercel** | **Google FCM (Chrome push)** | **Apple Push (Safari web push)** | **Mozilla autopush (Firefox)** | **Anthropic (Claude API, future)** |
|---|---|---|---|---|---|---|
| Contracting entity and address | Supabase Pte. Ltd., 65 Chulia Street #38-02/03, OCBC Centre, Singapore 049513. Supabase, Inc. (3500 S. DuPont Highway, Dover, DE 19901) only for AWS Marketplace purchases [V] | Vercel Inc., a Delaware corporation. Address in the DPA's IDTA table: 440 N Barranca Ave #4133, Covina, CA 91723, USA [V] | No contract: Taventra uses standard VAPID web push, not a Firebase project. If Firebase terms applied, the party would be "Google LLC, Google Ireland Limited, Google Asia Pacific Pte. Ltd. … (as applicable)" [V]. [A] for the no-contract point | No contract: "You don't need to join the Apple Developer Program to send web push notifications" [V]. Apple Inc. runs the service [A] | No contract; Mozilla Corporation runs the service [A]. Mozilla pages unreachable | Anthropic Ireland, Limited (UK/EEA/Swiss customers), 6th Floor, South Bank House, Barrow Street, Dublin 4, D04 TR29, Ireland [V] |
| Role | Processor (sub-processor to Taventra) for Customer Data. Controller for account, billing and telemetry data [V] | Processor for Customer Data. Controller for "Service-Generated Data" and Contact Data [V] (but see the plan issue) | Push relay; arguably an independent service for the browser user rather than Taventra's processor [A] | As FCM [A] | As FCM [A] | Processor: "Customer is the controller and Anthropic is Customer's processor" [V] |
| Data received | Whole application database, Auth users, Storage files and Edge Function traffic, including the `send-push` function [A from setup]. Also backups, logs and support records, which the DPA counts as "Covered Data" [V] | All HTTP requests and responses to the Next.js app: IP address, headers, cookies or session tokens, page data rendered server-side; runtime logs; build source [A]. The DPA names "IP address and system configuration information" as examples [V] | Push subscription endpoint, encrypted payload (RFC 8291), TTL/urgency/topic headers, VAPID JWT and public key, sending server IP, timing and size [A, from the Apple spec text and RFC] | Same. The server must send TTL, Authorization (VAPID JWT + key), Content-Encoding, optional Topic and Urgency [V Apple] | Same [A] | Prompts and outputs (assistant questions plus the records retrieved for context) [A] |
| Processing and storage location | DB, Auth, Storage and backups in the chosen region (eu-west-2 London). Outside that region: account data; global support staff; telemetry and logs ("ingested and stored at EU-based data centers"); CDN for Storage [V]. Sub-processors mostly in the US, one in Hungary [V] | Functions in lhr1 (London; Hobby allows a single function region). The default for new projects is iad1 (Washington, D.C.), so the project setting must be lhr1 [V]. Routing Middleware (Next.js `proxy.ts`) "deploys to all regions by default"; Hobby uses fewer regions [V]. Static content is cached at the global CDN [V]. "Vercel's primary processing facilities are in the United States" [V] | Google infrastructure; location not stated for web push [gap] | Apple; it may store an undeliverable notification "for 30 days or fewer, depending on the value you specify" [V] | Unknown [gap] | Inference: `global` (default, "any available geography") or `us` only. Data at rest ("workspace geo"): **only `us` is available** [V]. No UK or EU option |
| Transfer mechanism (UK → third country) | EU SCCs (2021/914) + ICO UK Addendum B.1.0, deemed signed on acceptance of the Agreement. Transfers to Singapore and the US are under SCCs, with a published TIA [V]. Not on the DPF (the FAQ relies on SCCs only) [V/A] | DPA Schedule 3: "UK IDTA" (Schedule 5 is the ICO Addendum text) + 2021 SCCs, deemed signed on entering the Agreement [V]. Also claims the EU-US DPF + UK Extension + Swiss DPF [V-vendor-claim, privacy notice] | Google LLC claims the EU-US DPF, Swiss DPF and the **UK Extension** [V-vendor-claim, Firebase privacy page] | Not verified (apple.com blocked) [gap] | Not verified [gap] | SCCs Module 2/3 + ICO UK Addendum B.1.0, "deemed to have been executed" [V]. Privacy policy relies on SCCs [V]. Not found on the DPF list per a third-party check [S] |
| DPA URL and how it is accepted | supabase.com/legal/dpa (redirects to /legal/customer-resources/data-processing-addendum). ToS s.7(b): "The Parties agree to comply with the Data Processing Addendum, which is incorporated into this Agreement." Applies on click-through acceptance or use; no signature [V] | vercel.com/legal/dpa (lastUpdated 17/03/2026, effectiveDate 31/03/2026). "Applies … for Customers who are on Enterprise and Pro plans"; binding on entering the Agreement [V]. The ToS also says personal data is processed "in accordance with Vercel's DPA … incorporated by reference" [V] | Firebase DPST at firebase.google.com/terms/data-processing-terms (last modified 21/08/2024), accepted with Firebase terms [V]. Not relevant if no Firebase project | None | None | anthropic.com/legal/data-processing-addendum (effective 24/02/2025), incorporated by reference into the Commercial Terms (effective 17/06/2025) [V] |
| Plan covered? | **Yes, Free included.** The DPA is part of the general ToS, with no plan carve-out found. Audit reports (SOC 2, ISO certificate) only "where Customer's subscription plan includes access" (Team/Enterprise) [V] | **No for Hobby.** The DPA text limits processor coverage to Pro/Enterprise [V] | n/a | n/a | n/a | Any Commercial Terms (API) customer [V] |
| Sub-processor list URL and date | supabase.com/legal/subprocessors → /legal/customer-resources/subprocessor-list. Current PDF dated **12/10/2026** (earlier 01/06/2026) [V] | security.vercel.com (Trust Center), not reachable [gap] | firebase.google.com/terms/subprocessors (exists; not analysed) | n/a | n/a | DPA Schedule 4 points to anthropic.com/subprocessors, which redirects to trust.anthropic.com (not reachable) [gap] |
| Certifications | SOC 2 Type 2 (annual), ISO 27001, HIPAA add-on [V]. Reports and certificate for Team/Enterprise only [V] | SOC 2 Type 2 (Security, Confidentiality, Availability); ISO 27001:2022 (Schellman cert 1868222-4); ISO 42001:2023 (cert 1929712-1); PCI DSS AOC; HIPAA BAA for Pro/Enterprise [V] | Firebase services: ISO 27001/27017/27018, SOC 1/2/3; FCM listed [V] | Not verified | Not verified | "Audited annually"; SOC 2 report on written request [V]. Other certifications not verified (trust site blocked) |
| Key terms | Breach notice: without undue delay, where feasible within 48h. Sub-processor change: 30 days' notice if subscribed, 5 days to object. Deletion: 30 days after project/account deletion, but backups and logs up to 365 days. Free plan: no Supabase-managed daily backups. SCCs: Irish law [V] | **Hobby is "personal or non-commercial use" only. Hobby/trial Pro content may be used for "Model Training" and shared with third parties for their AI training** [V]. Sub-processor notice: subscribe by email to privacy@vercel.com; 5 days to object [V]. Breach notice: "without undue delay" [V]. Hobby runtime logs: 1 hour [V] | FCM installation IDs retained until deleted via API, then removed within 180 days (for Firebase SDK use, not VAPID web push) [V] | Notifications stored offline ≤30 days per TTL; no developer account needed [V] | — | No training on Customer Content [V]. Breach notice ≤48h [V]. Sub-processor objection within 15 days [V]. Deletion within 30 days of termination [V]. Retention: see conflict below. Flagged content kept up to 2 years [V] |

---

## 1. Supabase: DPA on the Free plan, execution, entity, transfers, data location

### Takeaway
Supabase's DPA is incorporated into its standard Terms of Service, so it binds Free-plan customers on click-through acceptance, with no signature step. The contracting party is Supabase Pte. Ltd. (Singapore). UK transfers rely on the 2021 EU SCCs plus the ICO UK Addendum, both deemed signed. The database, Auth, Storage and backups stay in eu-west-2. Supabase says expressly that it does **not** guarantee data never leaves the region: support staff are global, telemetry and logs are stored at EU data centres, the CDN is global, and sub-processors are mostly US-based.

### Cited Findings
- ToS s.7(b): "The Parties agree to comply with the Data Processing Addendum, which is incorporated into this Agreement." The ToS takes effect "WHEN YOU CLICK THE 'I ACCEPT' BUTTON … OR BY ACCESSING OR USING THE SERVICES". I found no plan restriction. [V] — [Supabase Terms of Service](https://supabase.com/terms)
- "Supabase" means **Supabase Pte. Ltd.**, 65 Chulia Street #38-02/03, OCBC Centre, Singapore 049513. The contracting entity is Supabase, Inc. (3500 S. DuPont Highway, Dover, Kent County, DE 19901) only for AWS Marketplace purchases. [V] — [Supabase Terms](https://supabase.com/terms)
- Other ToS terms: governed by California law; ICC arbitration seated in London for customers in Europe; a 30-day arbitration opt-out by email to legal@supabase.io. [V] — [Supabase Terms](https://supabase.com/terms)
- DPA execution: "acceptance of the Agreement shall have the same effect as signing the SCCs" (s.12.2). "acceptance of this DPA shall have the same effect as signing the Approved Addendum" (Sch. 2 para 2.3). [V] — [Supabase DPA](https://supabase.com/legal/dpa)
- DPA UK Addendum: it is "version B.1.0 issued by the UK Information Commissioner … laid before the UK Parliament on 2 February 2022" and applies where UK law applies to the exporter. In Table 4, neither party may terminate the Addendum. [V] — [Supabase DPA](https://supabase.com/legal/dpa)
- SCC elections: Clause 7 docking does not apply; Clause 17 governing law is Irish; Clause 18 forum is the Irish courts. The importer's contact is privacy@supabase.io. [V] — [Supabase DPA](https://supabase.com/legal/dpa)
- The DPA page shows a "Version" selector. The current version's date could not be read from the static HTML. [V/gap]
- "Covered Data" includes "copies of such Personal Data contained in backups, system logs and support records". Account, billing, telemetry and marketing data are processed by Supabase as controller. [V] — [Supabase DPA](https://supabase.com/legal/dpa)
- Sub-processors are under general authorisation, with Supabase remaining liable. Supabase gives at least 30 days' notice of changes, **only if the customer subscribes**. The customer has **5 days** to object, then a good-faith resolution period of up to 30 days, after which it may terminate the affected services. [V] — [Supabase DPA s.6](https://supabase.com/legal/dpa)
- Security incidents: Supabase notifies "without undue delay, and where feasible, within forty-eight (48) hours". [V] — [Supabase DPA s.10](https://supabase.com/legal/dpa)
- Deletion: Supabase deletes within 30 days of a project or account deletion. Covered Data in "backups and system logs" may be kept "not exceeding 365 days from the Deletion Event". Return is satisfied by self-service export while the project is active. [V] — [Supabase DPA s.11](https://supabase.com/legal/dpa)
- Audit reports (SOC 2 Type 2, ISO 27001) are available "where Customer's subscription plan includes access to them". [V] — [Supabase DPA s.9.2](https://supabase.com/legal/dpa). SOC 2 report: "you must be a Enterprise or Team Plan Supabase customer". [V] — [Supabase SOC 2 docs](https://supabase.com/docs/guides/security/soc-2-compliance). ISO 27001 certificate: Enterprise and Team only. [V] — [Supabase security/compliance docs](https://supabase.com/docs/guides/security)
- TOMs (Schedule 1): AES-256 encryption at rest, including backups; TLS 1.2; least privilege; a breach response plan. [V] — [Supabase DPA](https://supabase.com/legal/dpa)
- Data Residency and Transfers FAQ ("Version 1 — October 6, 2026"):
  - "Your PostgreSQL database, as well as Auth service and Storage objects are hosted in that region, alongside backups."
  - Asked whether it guarantees data never leaves the region: **"No."** Four exceptions:
    - account information, as controller;
    - support access by a team "located globally", acting as processor, with access logged;
    - usage information: "Telemetry, logs, and service metadata are processed outside your region … Logs are ingested and stored at EU-based data centers";
    - a CDN for Storage content.
  [V] — [Supabase Data Residency FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq)
- The same FAQ on entities and transfers:
  - "Supabase Pte. Ltd. (Singapore) is the primary data processor under our agreements. Supabase, Inc. (United States) provides technical support and operational services."
  - "Supabase transfers data to Singapore and to the US under the Standard Contractual Clauses (SCCs), as incorporated in our DPA." It cites a TIA covering FISA 702, EO 12333 and EO 14086.
  - Encryption keys are per project, held in FIPS 140-2 HSMs.
  [V] — [Supabase Data Residency FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq)
- Edge Functions: "You can choose to execute your Edge Functions from the same region as your database." [V] — [Supabase Data Residency FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq)
- Region list: "West Europe (London) eu-west-2". [V] — [Supabase regions docs](https://supabase.com/docs/guides/platform/regions)
- GDPR guide: "Backups, logs, data exported to external systems, Edge Function execution, and sub-processors can affect your data residency and international transfer analysis." [V] — [Supabase GDPR guide](https://supabase.com/docs/guides/platform/gdpr)
- Backups: Supabase automatically backs up "all Pro, Team, and Enterprise Plan projects on a daily basis". Pro keeps 7 days, Team 14, Enterprise up to 30. Supabase recommends "that free tier plan projects regularly export their data using the Supabase CLI db dump command". [V] — [Supabase backups docs](https://supabase.com/docs/guides/platform/backups)
- Log retention (API and database logs) on the Free plan: 7 days. Higher tiers keep 28 or 90 days. [V] — [Supabase logs docs](https://supabase.com/docs/guides/observability/logs)
- Sub-processor list page: "Updated October 12, 2026" (and June 1, 2026), with an email subscription form. [V] — [Supabase sub-processor list](https://supabase.com/legal/customer-resources/subprocessor-list)
- Sub-processor PDF "As of October 12, 2026". All entries are US-based except where noted:
  - Supabase, Inc. — support
  - Supabase Pte. Ltd. (Singapore) — marketplace support
  - ActiveCampaign (Postmark)
  - **Amazon Web Services, Inc** — hosting
  - Braintrust Data — monitoring and tracing
  - Clay Labs — customer insight
  - Clazar — marketplace
  - **Cloudflare, Inc** — hosting and CDN
  - ConfigCat Kft. (Hungary) — feature flags
  - FrontApp
  - Functional Software (Sentry) — error monitoring
  - GitHub — authentication
  - **Google, LLC** — hosting
  - Hex Technologies — analytics
  - HubSpot
  - Latacora — managed security
  - Notion Labs
  - **OpenAI, LLC** — natural language processing
  - Slack
  - Sublime Security — email security
  - Upstash — serverless data hosting
  - **Vercel, Inc** — hosting

  [V] — [Supabase Subprocessors PDF 12/10/2026](https://supabase.com/legal/subprocessor-list/October-12-2026.pdf)
- Supabase's site footer shows "SOC2 Type 2 Certified", "HIPAA Compliant" and "ISO 27001 Certified". [V] — [Supabase security page](https://supabase.com/security)

### Inferences
- **Free plan:** Taventra has a binding Art 28 DPA with Supabase Pte. Ltd. through ToS acceptance. Keep a dated PDF or screenshot of the ToS and DPA as evidence. [A]
- The earlier note that "Free-plan coverage is unconfirmed" is now answered: covered. The earlier conflict over the entity is also resolved: Pte. Ltd. for direct sign-ups. [A]
- **Annex wording:** "Supabase Pte. Ltd. (Singapore) — database, authentication, file storage, server functions (including push sending). Primary storage and backups in AWS eu-west-2 London. Support access may come from Supabase staff worldwide (including Supabase, Inc., USA). Service logs are held in EU data centres. Transfers protected by EU SCCs with the UK Addendum." [A]
- **Customer-facing DPA terms:** Taventra must flow down a notice period of 5 days or longer, given Supabase's 5-day objection window. Subscribe to the Supabase change notices now. [A]
- **Retention after deletion:** say "up to 12 months in backups and logs at our hosting provider". [A]
- **Free plan backups:** the Free plan has no Supabase-managed daily backups available to the customer. Taventra's security and resilience statements must not promise provider backups unless it is on Pro or runs its own exports. [A]
- **Supabase's own sub-processors:** OpenAI is listed for natural language processing. That most likely relates to Supabase's dashboard AI features rather than project data, but this is not confirmed. Note it in the sub-sub-processor chain only if asked. [A]

### Gaps
- The date of the current DPA version (the selector is not readable in static HTML).
- The TIA documents were not re-read.
- Whether Supabase support staff access UK projects from Singapore or the US, in practice.

---

## 2. Vercel: DPA coverage, Hobby restrictions, AI training, sub-processors, regions and logs

### Takeaway
Vercel's DPA states that it applies to its processing as processor "for Customers who are on Enterprise and Pro plans". Its ToS limits Hobby to "personal or non-commercial use" and allows Vercel to use Hobby content for AI Model Training and to share it with third parties for their training. A Hobby deployment carrying customers' personal data therefore has no Art 28 processor terms, breaches the non-commercial restriction, and exposes the data to training use. It is acceptable only for owner testing with dummy or demo data. Before any pilot customer data goes onto Vercel, move to Pro (paid, so it needs owner approval) and set function region lhr1. For transfers, Vercel uses SCCs plus the ICO Addendum and also says it participates in the DPF with the UK Extension.

### Cited Findings
- DPA front matter: `lastUpdated: 2026-03-17`, `effectiveDate: 2026-03-31`. [V] — [Vercel DPA (markdown)](https://vercel.com/legal/dpa.md)
- The DPA "forms part of Vercel Enterprise Terms and Conditions or other agreement … and is by and between **Vercel Inc., a Delaware corporation**". It "applies to Vercel's Processing of Personal Data as a Processor under the Agreement for Customers who are on Enterprise and Pro plans". It becomes "legally binding upon Customer entering into the Agreement or upon execution of this Addendum". [V] — [Vercel DPA](https://vercel.com/legal/dpa)
- s.4: "with regard to the Processing of Customer Data for Customers who are on Enterprise or Pro plans, Customer acts as a Controller … and Vercel is a Processor." Service-Generated Data and Contact Data are processed by Vercel as controller. [V] — [Vercel DPA](https://vercel.com/legal/dpa)
- The ToS (lastUpdated 19/10/2026) says Vercel processes personal information "in accordance with Vercel's Data Processing Addendum … which is incorporated by reference". The DPA text itself, however, limits processor coverage to Pro/Enterprise. [V] — [Vercel ToS](https://vercel.com/legal/terms)
- Hobby (ToS s.4): "You shall only use the Services under a Hobby plan for your personal or non-commercial use." Vercel may disable or remove Hobby deployments "with or without notice". [V] — [Vercel ToS](https://vercel.com/legal/terms)
- AI training (ToS s.3), quoted in full:
  > "if you are on a Hobby plan or trial Pro plan, you agree that we may use Your Content to train our artificial intelligence ('AI') and machine learning models, and we may share Your Content with third parties for the purpose of developing and improving their products, including training … ('Model Training'). If you are on a paid Pro plan, Model Training is not enabled by default … You may opt-out of Model Training at any time by adjusting your Team account settings or by upgrading to an Enterprise plan."

  "Your Content" covers all "software, code, data, information … that you upload, post, deliver, provide or otherwise transmit or store". [V] — [Vercel ToS](https://vercel.com/legal/terms)
- Sub-processors: a list "including their functions and locations, is available at https://security.vercel.com". To get notices, subscribe by emailing privacy@vercel.com. The customer has 5 calendar days to object; the sole remedy is termination with no refund. [V] — [Vercel DPA s.7](https://vercel.com/legal/dpa)
- Security incidents: notice "without undue delay" after a *confirmed* incident, "to the extent required by Applicable Data Protection Laws". No fixed hours. [V] — [Vercel DPA](https://vercel.com/legal/dpa)
- Deletion: termination "serves as instruction for Vercel to delete all Customer Data within a commercially reasonable timeframe". [V] — [Vercel DPA s.12](https://vercel.com/legal/dpa)
- Location: "Vercel's primary processing facilities are in the United States"; Vercel may process "anywhere else in the world where Vercel or its Subprocessors maintain data processing operations". [V] — [Vercel DPA s.13](https://vercel.com/legal/dpa)
- Transfers (Schedule 3): "For data transfers from the United Kingdom, the UK IDTA will be deemed entered into … together with the Standard Contractual Clauses". Schedule 5, headed "UK IDTA", reproduces the ICO's Addendum ("This Addendum has been issued by the Information Commissioner for Parties making Restricted Transfers"). The SCCs are deemed signed by entering the Agreement. Data importer: Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723. [V] — [Vercel DPA Schedules 3 and 5](https://vercel.com/legal/dpa)
- Vercel's compliance docs: Vercel will "Rely on the EU Standard Contractual Clauses and the UK Addendum as valid data transfer mechanisms" and "Vercel is certified under the EU-U.S. Data Privacy Framework". [V] — [Vercel compliance docs](https://vercel.com/docs/security/compliance)
- Privacy notice (lastUpdated 01/06/2026): "Vercel complies with the EU-U.S. Data Privacy Framework (EU-U.S. DPF), the **UK Extension to the EU-U.S. DPF**, and the Swiss-U.S. Data Privacy Framework". VeraSafe is its dispute resolution body and the FTC has jurisdiction. [V-vendor-claim] — [Vercel Privacy Notice](https://vercel.com/legal/privacy-policy.md)
- Earlier search finding: DPF participant 6847 for Vercel Inc., with the UK Extension active and recertification due 29/04/2027. Not re-read (the DPF site is a JavaScript app). [S] — [DPF participant 6847](https://www.dataprivacyframework.gov/participant/6847)
- Certifications:
  - SOC 2 Type 2 (Security, Confidentiality, Availability)
  - ISO 27001:2022 (Schellman certificate 1868222-4)
  - ISO 42001:2023 (certificate 1929712-1)
  - PCI DSS SAQ-D/SAQ-A AOCs via the Trust Center
  - HIPAA BAAs for "eligible Pro and Enterprise customers"

  [V] — [Vercel compliance docs](https://vercel.com/docs/security/compliance)
- Function region: "By default, Vercel Functions execute in Washington, D.C., USA (iad1) for all new projects". Hobby is limited to a "Single region"; Pro allows 5. "Vercel deploys Routing Middleware to all regions by default, regardless of your region settings. On the Hobby plan, Routing Middleware runs in fewer regions." [V] — [Vercel function regions docs](https://vercel.com/docs/functions/configuring-functions/region)
- The region list includes `lhr1 | eu-west-2 | London, United Kingdom`. The CDN caches static content globally, through PoPs in front of 19 compute regions. [V] — [Vercel regions docs](https://vercel.com/docs/regions)
- Runtime log retention: Hobby 1 hour; Pro 1 day; 30 days with Observability Plus. [V] — [Vercel runtime logs docs](https://vercel.com/docs/logs/runtime)

### Inferences
- On Hobby, Vercel is not contractually Taventra's processor. The pilot with real customer data must not run on Hobby. This matches the project's own CLAUDE.md note and the earlier [S] finding, now [V]. [A]
- On paid Pro, Model Training is off by default, so no opt-out is needed. Still, record a periodic check that the Team setting stays off. [A]
- **Annex wording (once on Pro):** "Vercel Inc. (USA) — web application hosting and server functions (London, lhr1), global content delivery network and edge routing (requests may be handled at the nearest Vercel location worldwide), application logs. Transfers: UK Extension to the EU-US Data Privacy Framework, with EU SCCs + UK Addendum in Vercel's DPA." [A]
- Next.js `src/proxy.ts` runs as Routing Middleware. Under Vercel's docs that is deployed to all regions, so request metadata and cookies may be processed outside London at the edge. The privacy notice should not say "all processing in the UK". [A]
- Vercel's 5-day objection window again means Taventra's own notice period to customers needs to be longer, and Taventra should subscribe by emailing privacy@vercel.com. [A]

### Gaps
- Contents and date of the Vercel sub-processor list: security.vercel.com is blocked by the session proxy.
- Where builds run and where build logs are stored (not stated in the docs read).
- Whether the "Team account settings" opt-out from Model Training is available on Hobby. The wording is ambiguous.

---

## 3. DPF participant list status (UK Extension)

### Takeaway
The DPF list could not be read directly: it is a JavaScript single-page app, and I did not query its back-end. On their own pages, Vercel and Google LLC each say they participate in the UK Extension. Supabase and Anthropic rely on SCCs and make no DPF claim; a third-party check says Anthropic is not listed. Apple and Mozilla were not verified.

### Cited Findings
- **Vercel Inc.** claims the EU-US DPF, the UK Extension and the Swiss DPF. [V-vendor-claim] — [Vercel Privacy Notice](https://vercel.com/legal/privacy-policy.md)
- **Google LLC** claims the EU-US DPF, the Swiss DPF and the "UK Extension to the EU-U.S. DPF". This covers Google LLC "and its wholly-owned US subsidiaries unless explicitly excluded". [V-vendor-claim] — [Firebase privacy page](https://firebase.google.com/support/privacy). The Firebase DPST says: "Google has certified under the Data Privacy Framework … The Data Privacy Framework will apply to any Restricted European Transfer to a certified Google entity in the US." [V] — [Firebase DPST s.10.6](https://firebase.google.com/terms/data-processing-terms)
- **Supabase:** the residency FAQ names SCCs only, for transfers to Singapore and the US. [V] — [Supabase FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq). I found no DPF claim. Its primary processor is a Singapore company, which the DPF cannot cover. [A]
- **Anthropic:** the privacy policy relies on standard contractual clauses for transfers. [V] — [Anthropic Privacy Policy](https://www.anthropic.com/legal/privacy). A third-party check of the official list on 18/11/2026 says "Not listed". [S] — [sonomos.ai](https://sonomos.ai/blog/anthropic-openai-google-dpf-sccs-2026/)
- **Apple Inc., Mozilla Corporation:** nothing found. The search returned no DPF status for Mozilla. [S] — [search, no result]. apple.com and mozilla.org are blocked in this session.
- ICO guidance: to rely on the Extension, check that the US organisation is active on the DPF List *and* has signed up to the UK Extension. [S] — [ICO: UK Extension](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/international-transfers/adequacy-regulations/how-does-the-uk-extension-to-the-eu-us-data-privacy-framework-work)

### Inferences
- Before publishing, the owner should open dataprivacyframework.gov/list in a browser and screenshot the Vercel and Google LLC entries (UK Extension "Active"). Until then, cite the vendors' own statements and the SCC/Addendum fallback in their DPAs. [A]

### Gaps
- No direct reading of the DPF list for any of the six organisations.

---

## 4. Web push services (FCM, Apple Push, Mozilla autopush)

### Takeaway
Taventra sends standard Web Push (VAPID, RFC 8030/8291) from the Supabase `send-push` Edge Function to the endpoint each browser supplies. Apple says no developer account is needed. Taventra therefore has no contract, and no DPA, with Apple, Mozilla or (for VAPID push) Google. The Firebase DPST only applies to a Firebase project, which Taventra does not have [A, based on setup]. The push services receive the endpoint URL, the encrypted payload, delivery headers, the VAPID JWT and public key, and connection metadata. They may queue a message for up to its TTL (Apple: 30 days or fewer).

### Cited Findings
- Apple: "You don't need to join the Apple Developer Program to send web push notifications." The server stores "the push notification subscription endpoint and encryption keys together with the user's account information", encrypts the payload and sends it to the endpoint. The allowed host is `*.push.apple.com`. [V] — [Apple: Sending web push notifications](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
- Apple, required and optional headers:
  - `TTL`: "If the push service can't deliver a notification immediately, it may store the notification for 30 days or fewer, depending on the value you specify … If the push service can't deliver the notification, the push service removes the notification from storage permanently."
  - `Authorization`: the VAPID JWT and public key.
  - `Content-Encoding`: the encryption method.
  - Optional `Topic` and `Urgency`.

  The response includes an `apns-id`. [V] — [Apple: Sending web push notifications](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
- Firebase DPST parties: "Google LLC …, Google Ireland Limited, Google Asia Pacific Pte. Ltd., or any other entity … (as applicable)". Last modified 21/08/2024. The Terms Effective Date is when the customer accepted. Sub-processors are listed at firebase.google.com/terms/subprocessors. [V] — [Firebase DPST](https://firebase.google.com/terms/data-processing-terms)
- Firebase privacy page (last modified 16/11/2026):
  - Google is "generally a data processor" for Firebase customers.
  - FCM uses Firebase installation IDs, retained "until the Firebase customer makes an API call to delete the ID. After the call, data is removed from live and backup systems within 180 days".
  - FCM appears in the ISO/SOC certification table.

  [V] — [Firebase privacy page](https://firebase.google.com/support/privacy)
- RFC 8291 encrypts the payload so it is "secured against inspection, modification, and forgery by a push service". [S, from earlier notes] — [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)
- Mozilla push service documentation and privacy notice: not reachable (proxy 403). [gap]

### Inferences
- Firebase installation IDs belong to the Firebase SDK. Chrome's web push endpoints (`fcm.googleapis.com/...`) are issued by the browser and governed by Google and Chrome terms between Google and the user. Treat Google, Apple and Mozilla as **independent push delivery services chosen by the user's browser**, not appointed sub-processors. Still, disclose them in the privacy notice and the sub-processor page as "browser push services (receive only encrypted notification content and delivery data)", for transparency. [A]
- Keep notification payloads minimal: no names, pay or health details. The text is shown on the lock screen, and the push service holds the ciphertext for up to the TTL. Set a short TTL (for example 24 hours). [A]
- **Transfer note for the privacy notice:** Google LLC claims the UK Extension. Apple and Mozilla are unverified. Because Taventra does not choose the service (the user's browser does), state that the endpoint and encrypted payload go to the browser vendor's push service, which may be outside the UK. [A]

### Gaps
- Server locations and retention of FCM web push and Mozilla autopush.
- The DPF status of Apple and Mozilla.

---

## 5. Anthropic (Claude API): entity, DPA, training, retention, residency, sub-processors

### Takeaway
For a UK customer the contracting party is **Anthropic Ireland, Limited** (Dublin). Disputes are governed by Irish law and go to Dublin arbitration. The DPA is incorporated by reference, makes Anthropic the processor, and uses the SCCs plus the ICO UK Addendum, deemed executed. Anthropic "may not train models on Customer Content". Data at rest is stored in the US (workspace geo is "us" only). Inference can be "global" (default) or "us"; there is no UK or EU option.

Retention: Anthropic's privacy centre says API inputs and outputs are deleted within 30 days. The newer platform doc says conversation content is "not retained by default", except for Covered Models (30 days). Flagged content is kept up to 2 years; trust-and-safety classification scores up to 7 years. Disclose "up to 30 days" as the safe figure.

### Cited Findings
- Commercial Terms (effective 17/06/2025): "'Anthropic' means **Anthropic Ireland, Limited** if Customer resides in the European Economic Area ('EEA'), Switzerland or UK, and Anthropic, PBC if Customer resides anywhere else." [V] — [Anthropic Commercial Terms](https://www.anthropic.com/legal/commercial-terms)
- Commercial Terms on disputes: for UK customers, governing law is "the Laws of Ireland" and the venue is the courts of Ireland (M.7). Disputes go to a sole arbitrator in Dublin under the UNCITRAL Rules (J.2.a). Terms updates take effect 30 days after posting (M.3). [V] — [Anthropic Commercial Terms](https://www.anthropic.com/legal/commercial-terms)
- Address: "Anthropic Ireland, Limited with a registered address at 6th Floor, South Bank House, Barrow Street, Dublin 4, D04 TR29 (Ireland)". Anthropic PBC: 548 Market St, PMB 90375, San Francisco, CA 94104. Privacy Policy effective 10/09/2026. [V] — [Anthropic Privacy Policy](https://www.anthropic.com/legal/privacy)
- Training: "Anthropic may not train models on Customer Content from Services." (s.B) [V] — [Anthropic Commercial Terms](https://www.anthropic.com/legal/commercial-terms)
- Privacy centre: "By default, we will not use your inputs or outputs from our commercial products (e.g. … Anthropic API …) to train our models", unless the customer gives feedback or opts in. Feedback data is kept 5 years. [V] — [Is my data used for model training?](https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training)
- "Data submitted through the Services will be processed in accordance with the Anthropic Data Processing Addendum ('DPA'), which is incorporated into these Terms by reference." [V] — [Anthropic Commercial Terms](https://www.anthropic.com/legal/commercial-terms)
- DPA (effective 24/02/2025), role and transfers:
  - "Customer is the controller and Anthropic is Customer's processor." (B.1)
  - The data importer is "the Anthropic entity that executed the Agreement".
  - SCCs Module 2/3 are "deemed to have been executed" (I.1).
  - The UK Addendum is the ICO Approved Addendum B.1.0 and applies to processing subject to the UK GDPR (Sch. 3 B).
  - Anthropic gives TIA information on request (I.4).

  [V] — [Anthropic DPA](https://www.anthropic.com/legal/data-processing-addendum)
- DPA, other terms:
  - Sub-processors: general authorisation; "reasonable notice" before a new one; objection within 15 days (C.3).
  - The list is "available at https://www.anthropic.com/subprocessors" (Sch. 4).
  - Breach notice "without undue delay, but in any event within 48 hours" (G.1).
  - Within 30 days of termination, return on request and delete, except where law requires, for disputes, or "to combat harmful use" (H.1).
  - Annual external audits; SOC 2 report on written request (F.1).
  - Special categories of data in Sch. 1: "None".

  [V] — [Anthropic DPA](https://www.anthropic.com/legal/data-processing-addendum)
- Retention, privacy centre (article updated 01/07/2026):
  - "For Anthropic API users, we automatically delete inputs and outputs on our backend within 30 days of receipt or generation". The exceptions are longer-retention services (Files API), a ZDR agreement, or Usage Policy enforcement.
  - "We retain inputs and outputs for up to 2 years and trust and safety classification scores for up to 7 years if your chat is flagged".

  [V] — [How long do you store my organization's data?](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)
- Retention, platform docs, **conflicting with the privacy centre:**
  - "Conversation content (your prompts and Claude's outputs) is not retained by default; the exception is Covered Models, which require 30-day retention."
  - "Retained data is never used for model training without your express permission."
  - Covered Models are Claude Fable 5/5.1/5.2 and Mythos 5/5.1/5.2.
  - Batch API: 29-day retention. Code execution containers: up to 30 days.
  - Flagged content: up to 2 years, even under ZDR.
  - Three arrangements: Legacy ZDR, HIPAA readiness and EFS ZDR (beta).

  [V] — [API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)
- Residency:
  - "Inference geo: Only 'us' and 'global' are available."
  - "Workspace geo: Controls where data is stored at rest … Only 'us' is currently available. Workspace geo can't be changed after workspace creation."
  - US-only inference costs 1.1x for Claude 4.6 and later models.

  [V] — [Data residency](https://platform.claude.com/docs/en/manage-claude/data-residency)
- Sub-processor list: anthropic.com/subprocessors redirects to trust.anthropic.com, which is not reachable in this session. [gap]
- DPF: not listed, per a third-party check. [S] — [sonomos.ai](https://sonomos.ai/blog/anthropic-openai-google-dpf-sccs-2026/)
- The Usage Policy (anthropic.com/legal/aup) was fetched, but I relied on the earlier [V] notes in ai_assistant_legal.md (effective 12/11/2026: employment uses are high-risk; AI disclosure is required) and did not re-analyse it. [V, earlier notes]

### Inferences
- **Change for the AI notice and DPA annex:** name "Anthropic Ireland, Limited (Ireland), with processing and storage by its US affiliate Anthropic, PBC in the United States". The UK→Ireland leg is covered by UK adequacy regulations for the EEA [A, not re-verified this session]. Onward transfer to the US uses SCCs plus the UK Addendum. [A]
- **Retention wording:** "Our AI provider deletes prompts and answers within 30 days, unless they are flagged for misuse (kept up to 2 years)". This is conservative, and it is consistent with both Anthropic pages if Taventra avoids Covered Models and the Batch and Files APIs. [A]
- **Residency wording:** do not promise UK or EU processing for the AI assistant. Choose `inference_geo: "us"` for a single, describable destination, or disclose "global". [A]
- Before go-live, retrieve the sub-processor list from trust.anthropic.com in a browser and record its date. [A]

### Gaps
- The Anthropic sub-processor list and its date.
- Certifications beyond SOC 2 (ISO 27001 / ISO 42001): trust site blocked.
- Which of the two retention statements Anthropic treats as binding. Ask Anthropic, or rely on the DPA (which sets no period) plus the more conservative 30 days.
