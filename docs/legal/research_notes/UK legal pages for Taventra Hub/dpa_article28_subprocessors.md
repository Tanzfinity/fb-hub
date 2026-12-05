# UK DPA (Article 28 UK GDPR) and sub-processor facts for Taventra Hub

Research date: 05/12/2026. Researcher notes for the report writer.

**Evidence tags:** [V] = read on the primary source page in this session. [S] = taken from a search-engine result or summary of the page named (often the vendor's own page), but the page itself could not be opened. [A] = analysis or inference, or knowledge from before this session that was not re-checked.

**Access limits (important):** in this cloud session, direct fetches of ico.org.uk, supabase.com and vercel.com failed with DNS errors (host not on the session's network allow-list). I stopped fetching other vendor sites after that. A fetch of legislation.gov.uk Article 33 timed out. Only legislation.gov.uk Article 28 was read directly ([V]). Every vendor fact below therefore comes from web-search results and is tagged [S]. **Before publishing the DPA or sub-processor list, re-check each vendor fact on the vendor's own page** (the sites must be allowed in the session's network settings first). The tool would not reach dataprivacyframework.gov, firebase.google.com, developer.apple.com, Mozilla docs, anthropic.com or gov.uk either, so those were not tried directly.

## Article 28(2)–(4), 32, 33 UK GDPR mandatory terms and DUAA 2025 changes

### Takeaway
The processor contract must set out the details of processing plus eight mandatory processor obligations, Art 28(3)(a)–(h). The DUAA 2025 did not change the substance of Art 28(2)–(4). Sub-processors may be authorised generally, with notice of changes and a right to object (Art 28(2), based on the GDPR text), and the processor stays fully liable for them (Art 28(4)).

### Cited Findings
- Art 28(2): "The processor shall not engage another processor without prior specific or general written authorisation of the controller." No amendment is recorded. [V] — [legislation.gov.uk Art 28](https://www.legislation.gov.uk/eur/2016/679/article/28)
- Art 28(2), second sentence (general authorisation): the processor must tell the controller of any intended addition or replacement of other processors, so the controller can object. Not quoted in the fetch result; based on the standard text. [A] — [legislation.gov.uk Art 28](https://www.legislation.gov.uk/eur/2016/679/article/28)
- Art 28(3) requires a contract or other legal act that sets out the subject matter and duration, nature and purpose of processing, type of personal data, categories of data subjects, and the controller's obligations and rights. Its mandatory terms are [V] — [legislation.gov.uk Art 28](https://www.legislation.gov.uk/eur/2016/679/article/28):
  - (a) Process only on the controller's documented instructions, including on international transfers, unless domestic law requires otherwise. In that case, tell the controller first unless the law forbids it.
  - (b) Make sure authorised personnel are bound by confidentiality.
  - (c) Take all measures required under Art 32.
  - (d) Respect the conditions of Art 28(2) and (4) for engaging sub-processors.
  - (e) Help the controller, by appropriate technical and organisational measures, respond to data subject rights requests (Chapter III).
  - (f) Help the controller meet its Art 32–36 duties: security, breach notification to the ICO and to individuals, DPIAs, and prior consultation.
  - (g) At the controller's choice, delete or return all personal data when services end, and delete existing copies unless domestic law requires storage.
  - (h) Give the controller all information needed to show compliance, and allow for and contribute to audits, including inspections by the controller or its mandated auditor.
  - Final paragraph: immediately tell the controller if an instruction, in the processor's opinion, infringes the UK GDPR or other data protection law.
- Art 28(4): when engaging a sub-processor, the same data protection obligations must be imposed on it by contract. The initial processor "shall remain fully liable to the controller" for the sub-processor's performance. [V] — [legislation.gov.uk Art 28](https://www.legislation.gov.uk/eur/2016/679/article/28)
- Amendments to Art 28 recorded on legislation.gov.uk [V] — [legislation.gov.uk Art 28](https://www.legislation.gov.uk/eur/2016/679/article/28):
  - "domestic law" replaced EU/Member State law references (EU Exit Regulations 2019, effective 31/12/2020).
  - Art 28(5) wording "a means of demonstrating" substituted by DUAA 2025 s.142(1), Sch 11 para 9, effective 20/08/2025.
  - Art 28(8): the word "Commission" substituted, effective 30/09/2026, under the Data (Use and Access) Act 2025 (Consequential Amendments and Transitional Provision) Regulations 2026.
- Most DUAA Part 5 data protection changes, including the new "data protection test" for international transfers ("not materially lower" protection), came into force on 5 February 2026 under the Commencement No 6 Regulations (made 29/01/2026). [S] — [DLA Piper](https://privacymatters.dlapiper.com/2026/02/uk-commencement-of-the-data-protection-provisions-in-the-data-use-and-access-act/); [HSF Kramer](https://www.hsfkramer.com/en_US/notes/data/2026-posts/uk-data-protection-and-privacy-reform-goes-live-what-you-need-to-know)
- The data complaints regime (controllers must handle complaints) was reported to commence on 19/06/2026. [S] — [Faegre Drinker](https://www.faegredrinker.com/zh/insights/publications/2026/2/uk-data-use-and-access-act-2025-update-and-new-compliance-challenges)
- ICO updated its international transfers guidance to clarify controller/processor responsibilities, including onward transfers and processor-initiated transfers. [S] — [Burges Salmon](https://www.burges-salmon.com/articles/102mh1d/the-data-use-and-access-act-2025-key-implications-for-businesses-as-the-new-in/)
- Art 33(2): "The processor shall notify the controller without undue delay after becoming aware of a personal data breach." This is from pre-session knowledge; the legislation.gov.uk fetch timed out. The controller's own deadline to notify the ICO is 72 hours (Art 33(1)). [A] — [legislation.gov.uk Art 33](https://www.legislation.gov.uk/eur/2016/679/article/33)
- Art 32 (from pre-session knowledge, not re-fetched): security appropriate to the risk. It names pseudonymisation and encryption; ongoing confidentiality, integrity, availability and resilience; timely restoration of access after an incident; and regular testing and evaluation. It applies directly to processors. [A] — [legislation.gov.uk Art 32](https://www.legislation.gov.uk/eur/2016/679/article/32)

### Inferences
- Taventra's DPA should set a concrete processor breach-notice period alongside "without undue delay", for example "and in any event within 48 hours of becoming aware". That leaves the customer time to meet its own 72-hour deadline to the ICO. This is common market practice. [A]
- Changes to the DUAA transfer regime (the data protection test, plus transfer risk assessments that apply it) affect the DPA's transfer clause and TRA wording. I found no evidence of DUAA changes to the processor duties in Art 28(3). [A]
- The Art 28(8) amendment of 30/09/2026 relates to who may adopt standard clauses. Its effect should be checked before citing Art 28(8) in the DPA. [A]

### Gaps
- The full current text of Arts 32 and 33 was not re-verified (the fetch timed out). Re-fetch before final drafting.
- I could not confirm what Art 28(8) now says after the 30/09/2026 "Commission" substitution.

## ICO guidance on controller–processor contracts; standard clauses; description of processing

### Takeaway
ICO guidance, read through search results only, repeats the Art 28(3) list and has a contracts checklist. The ICO has power to issue standard controller–processor clauses (Art 28(8)), but I found no evidence that it has published any. Taventra must draft its own DPA.

### Cited Findings
- ICO page "What needs to be included in the contract?" covers the Art 28(3) details and terms, including the Art 32 security obligation, sub-processor authorisation, and audits by the controller or its appointed auditor. [S] — [ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/contracts-and-liabilities-between-controllers-and-processors-multi/what-needs-to-be-included-in-the-contract/)
- ICO guidance says the UK GDPR allows the ICO to issue standard clauses for controller–processor contracts. The search turned up no published set. [S] — [ICO search result, same page](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/contracts-and-liabilities-between-controllers-and-processors-multi/what-needs-to-be-included-in-the-contract/)
- An ICO "Controller and processor contracts checklist" exists. Its compulsory details include subject matter, duration, nature and purpose of processing, plus the processor's direct responsibilities. Only a third-party mirror was seen, which may be out of date. [S] — [DataGuidance mirror](https://www.dataguidance.com/sites/default/files/checklists_ico.pdf)
- Other ICO pages: "When is a contract needed" and "Responsibilities and liabilities for controllers using a processor". [S] — [ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/contracts-and-liabilities-between-controllers-and-processors-multi/when-is-a-contract-needed-and-why-is-it-important/); [ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/contracts-and-liabilities-between-controllers-and-processors-multi/responsibilities-and-liabilities-for-controllers-using-a-processor)
- The ICO Accountability Framework has a "contracts and data sharing" toolkit. [S] — [ICO](https://ico.org.uk/for-organisations/advice-and-services/audits/data-protection-audit-framework/toolkits/accountability/contracts-and-data-sharing)

### Inferences
Draft Annex 1 (Description of processing) for Taventra Hub as follows. This is analysis based on Art 28(3) and the product facts in the brief. [A]
- **Subject matter:** provision of the Taventra Hub operations workspace.
- **Duration:** the subscription term plus the deletion period.
- **Nature:** hosting, storage, organisation, retrieval, display, transmission (push), deletion.
- **Purpose:** to provide the service as the customer instructs. Covers rota, time and attendance, HR and pay, food safety and allergens, events, suppliers.
- **Data subject categories:** customer staff and applicants/invitees, event guests, supplier contacts, customer admin users.
- **Data types:**
  - identity and contact details;
  - rota, shifts and leave;
  - clock in/out times and location at clock-in only;
  - HR details, including bank details and pay (field-level encrypted, readable only with an aal2 session);
  - photos;
  - audit logs and device/push subscription data.
- **Special category / health data:** sickness absence records (staff health); event guests' dietary needs and allergies, which can reveal health or religious belief. These need Art 9 handling, to be flagged by the controller.
- **Location:** UK (London) for primary storage, plus the transfers listed below.

Also include: the controller's obligations and rights; a technical and organisational measures annex (the Art 32 measures already built, listed in the brief); and a sub-processor annex.

### Gaps
- The ICO pages could not be opened (DNS block), so their wording, last-updated date and any DUAA-era changes are unverified.
- I could not confirm whether the ICO has issued any Art 28(8) standard clauses as of 12/2026. Treat as "none found".

## International transfers: IDTA, UK Addendum, UK Extension to the DPF

### Takeaway
Restricted transfers from the UK need one of the following:
- adequacy / UK data bridge, for example the UK Extension to the EU-US DPF where the US importer is certified;
- the ICO's IDTA;
- the UK Addendum to the EU SCCs (2021/914).

Vercel is reported as certified under the UK Extension. Supabase and Anthropic are reported as **not** DPF participants and rely on SCCs (with the UK Addendum). Google, Apple and Mozilla status was not checked.

### Cited Findings
- The ICO issued two sets of Art 46 standard clauses: the IDTA (standalone), and the International Data Transfer Addendum to the EU SCCs (Decision 2021/914). Both rely on a "linked agreement" for the Art 28 terms. [S] — [ICO IDTA/Addendum page](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/international-transfers/appropriate-safeguards/what-are-standard-data-protection-clauses-the-uk-idta-and-the-addendum); [ICO Addendum PDF](https://ico.org.uk/media/for-%20organisations/documents/4019539/international-data-transfer-addendum.pdf)
- Legacy EU SCCs could be used only in contracts concluded on or before 21/09/2022, and only until 21/03/2024. That transitional period has ended. [S] — [Kennedys](https://kennedyslaw.com/en/uk-icos-new-data-transfer-agreements-in-force-today-21-march-2022); [Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/the-uks-new-approach-to-international-data-transfer-idta-addendum-and-transit-102hlwg)
- **Vercel Inc.** DPF participant page lists the EU-US DPF and the **UK Extension** as active. Certified 06/05/2024 (US 05/06/2024); next certification due 29/04/2027. [S] — [DPF participant 6847](https://www.dataprivacyframework.gov/participant/6847)
- **Supabase:** not on the DPF list. A 2026 GitHub PR states the contracting entity is Supabase Pte. Ltd (Singapore), not a DPF participant, relying on SCCs. A 2023 discussion said the same about the DPF list. [S] — [GitHub PR](https://github.com/OpenAdminOS/OpenAdminOS/pull/261); [Supabase discussion #2341](https://github.com/orgs/supabase/discussions/2341)
- **Anthropic:** a third-party analysis (updated 07/11/2026) found no record for Anthropic on the full DPF list. Anthropic's DPA relies on SCCs. [S] — [jazz.security](https://jazz.security/dlp-explained/dlp-basics/is-claude-gdpr-compliant/); [DPF list](https://www.dataprivacyframework.gov/list)

### Inferences
- Vercel: the UK Extension can be the transfer mechanism, assuming Vercel's DPA also has the UK Addendum as a fallback (unverified). [A]
- Supabase: primary data stays in London (eu-west-2). Transfers still happen through support access, Supabase's own global staff and its sub-processors (US/Singapore per its TIA). Rely on Supabase's SCCs + UK Addendum and its published TIA. [A]
- In Taventra's own DPA, the customer gives instructions that authorise these transfers. Taventra commits to use a valid mechanism (adequacy/UK Extension, IDTA or Addendum) and to keep the transfer risk assessment updated to the DUAA "data protection test". [A]

### Gaps
- Google LLC, Apple Inc. and Mozilla Corporation UK Extension status was not checked; the DPF site could not be reached directly.
- The Vercel and Supabase findings rest on search summaries of the participant pages, not a direct view.

## Supabase: DPA, sub-processors, security, data location

### Takeaway
Supabase publishes a self-service DPA, with dated versions up to 01/06/2026, and a dated sub-processor list (updates 01/06/2026 and 12/10/2026). Projects in a chosen AWS region keep the database, Auth, Storage and backups there. It holds SOC 2 Type 2, ISO 27001:2022 (announced April 2026) and a HIPAA add-on. The reports are available only on Team/Enterprise plans. Whether the DPA covers the Free plan was not confirmed.

### Cited Findings
- DPA page: [supabase.com/legal/dpa](https://supabase.com/legal/dpa) (also /legal/customer-resources/data-processing-addendum). Versions seen: [231211](https://supabase.com/downloads/docs/Supabase+DPA+231211.pdf), [250314](https://supabase.com/downloads/docs/Supabase+DPA+250314.pdf), [260317](https://supabase.com/downloads/docs/Supabase+DPA+260317.pdf), [260601](https://supabase.com/downloads/docs/Supabase+DPA+260601.pdf). [S]
- How it is executed: 2026 secondary sources say it is self-service and needs no separate signature. In 2022–2023 it was requested by ticket and signed via PandaDoc. No source confirmed Free-plan coverage. [S] — [complydog](https://complydog.com/blog/is-supabase-gdpr-compliant); [axonbuild](https://axonbuild.com/blog/is-supabase-gdpr-compliant/); [GitHub discussion](https://github.com/orgs/supabase/discussions/2341)
- Contracting entity: the Terms name Supabase, Inc. (Delaware). The Enterprise terms say Supabase Pte. Ltd (Singapore) unless the customer buys via AWS Marketplace. Earlier DPAs name Supabase, Inc., and a 2026 DPA reportedly names Supabase Pte. Ltd as the data importer. These sources conflict. [S] — [Terms](https://supabase.com/terms); [Enterprise terms](https://supabase.com/enterprise-terms); [complydog](https://complydog.com/blog/is-supabase-gdpr-compliant)
- Sub-processor list: [supabase.com/legal/subprocessors](https://supabase.com/legal/subprocessors) (also /legal/customer-resources/subprocessor-list). The list is a dated PDF, e.g. [June-1-2026.pdf](https://supabase.com/legal/subprocessor-list/June-1-2026.pdf); a 12/10/2026 update is also listed. You subscribe to change notices through a form. Contents were not seen. [S]
- Transfer impact assessments ([TIA 240510](https://supabase.com/downloads/docs/Supabase+TIA+240510.pdf), [241009](https://supabase.com/downloads/docs/Supabase+TIA+241009.pdf), [250314](https://supabase.com/downloads/docs/Supabase%2BTIA%2B250314.pdf)) name onward transfers to sub-processors in the US and Singapore. The 2024 TIA names AWS, Google and Fly.io. [S]
- Data residency FAQ: the database is hosted in the AWS region selected at creation. The PostgreSQL database, Auth and Storage objects are hosted in that region, along with backups. [S] — [Data Residency and Transfers FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq)
- SOC 2 Type 2: assessed annually; the report is downloadable from the dashboard Legal Documents section on Team/Enterprise plans. [S] — [SOC 2 docs](https://supabase.com/docs/guides/security/soc-2-compliance); [Compliance](https://supabase.com/docs/guides/platform/compliance)
- ISO/IEC 27001:2022 certified across the platform (blog, April 2026); the certificate is available to Team/Enterprise customers. [S] — [Supabase blog](https://supabase.com/blog/supabase-is-now-iso-27001-certified)
- HIPAA: SOC 2 Type 2 and HIPAA announced in 2023; a HIPAA add-on is available for ePHI projects. [S] — [Supabase blog](https://supabase.com/blog/supabase-soc2-hipaa); [HIPAA docs](https://supabase.com/docs/guides/security/hipaa-compliance)
- Trust centre (Vanta): security.supabase.com. Security page: supabase.com/security. [S] — [trustlists.org](https://trustlists.org/company/supabase/); [Supabase security](https://www.supabase.com/security)
- Shared responsibility model page. [S] — [Supabase](https://supabase.com/docs/guides/security/shared-responsibility-model)

### Inferences
- In Taventra's sub-processor annex, Supabase = database, authentication, file storage, Edge Functions (send-push). Hosted in AWS eu-west-2 (London). Entity to be confirmed from the current DPA, most likely Supabase Pte. Ltd. Mechanism: SCCs + UK Addendum. [A]
- Taventra's Free/Pro plan cannot download the SOC 2 report or ISO certificate (Team/Enterprise only). For the security annex, cite the attestations without attaching the reports. [A]
- AWS is Supabase's sub-processor (Taventra's sub-sub-processor). AWS keeps its own regional sub-processor list. [S] — [AWS sub-processors](https://aws.amazon.com/compliance/sub-processors/)

### Gaps
- Free-plan DPA coverage, the breach-notice period, the sub-processor change-notice period and objection right, audit rights and deletion timing in the current Supabase DPA were not read.
- Names and locations on the sub-processor PDF were not seen.

## Vercel: DPA, Hobby plan, sub-processors, certifications

### Takeaway
Vercel's current DPA (last updated 17/03/2026) is reported to apply only to **Pro and Enterprise** customers. The Hobby plan is for personal or non-commercial use only. Hobby/trial content may be used to train Vercel's AI models. **Vercel Hobby therefore cannot carry customers' personal data commercially under an Art 28 sub-processor chain.** Moving to Pro (a paid service, owner approval needed under the budget rule) is a prerequisite before real customer data goes live. This is consistent with CLAUDE.md, which already notes that Hobby is not for commercial use.

### Cited Findings
- DPA (last updated 17/03/2026) "applies to Vercel's Processing of Personal Data as a Processor … for Customers who are on Enterprise and Pro plans". [S] — [Vercel DPA](https://vercel.com/legal/dpa) / [dpa.md](https://vercel.com/legal/dpa.md); [Vercel DPA PDF](https://assets.vercel.com/image/upload/q_auto/front/legal/dpa/Vercel_Inc_-_Data_Processing_Addendum.pdf)
- Hobby is for "personal or non-commercial use" only. On Hobby or trial Pro, "we may use Your Content to train our AI and machine learning models". [S] — [Vercel Terms](https://vercel.com/legal/terms.md)
- A community thread asks whether the DPA covers Hobby (no answer seen). A third-party guide states the DPA covers Pro/Enterprise only. [S] — [Vercel community](https://community.vercel.com/t/does-the-vercel-data-processing-addendum-dpa-apply-to-the-hobby-plan/1000000496); [complydog](https://complydog.com/blog/is-vercel-gdpr-compliant-the-dpa-and-your-deployment)
- Sub-processor list, with functions and locations, is at security.vercel.com. Email privacy@vercel.com to subscribe to new-sub-processor notices. A recent addition is Baseten (AI inference). [S] — [Vercel DPA](https://vercel.com/legal/dpa.md); [Vercel Trust Center](https://security.vercel.com/)
- SOC 2 Type 2 (Security, Confidentiality, Availability). The 2026 report is by Schellman and covers 01/07/2025–30/06/2026. It is available to Pro/Enterprise in Team Settings > Compliance. [S] — [Vercel compliance docs](https://vercel.com/docs/security/compliance); [KB](https://vercel.com/kb/guide/is-vercel-soc-2-compliant); [Trust Center](https://security.vercel.com/)
- ISO 27001:2022 certified; the certificate is in Schellman's directory. Older posts refer to the 2013 edition. [S] — [Vercel compliance docs](https://vercel.com/docs/security/compliance); [KB](https://vercel.com/kb/guide/is-vercel-iso-27001-certified)
- Vercel Inc. is in the DPF with the UK Extension active (see transfers section). [S] — [DPF 6847](https://www.dataprivacyframework.gov/participant/6847)

### Inferences
- Annex entry once on Pro:
  - Entity: Vercel Inc. (US).
  - Role: application hosting, serverless functions (lhr1 London), global edge network/CDN (requests, including IP addresses and request metadata, may pass through edge locations worldwide), plus build and runtime logs.
  - Mechanism: UK Extension to the DPF, plus SCCs/UK Addendum if they are in the DPA.

  This is analysis; the edge and log locations were not verified. [A]

### Gaps
- Not verified: log retention periods and locations, build region, the DPA breach-notice period, and the objection mechanism.
- The sub-processor list contents were not seen.

## Web push gateways (FCM, APNs, Mozilla autopush)

### Takeaway
Under RFC 8291, push payloads are encrypted end to end between Taventra's server and the browser. The push service relays ciphertext it cannot read, but it does see metadata: the endpoint/subscription, timing, size, frequency, and the sending server's IP/VAPID key. Whether these services are sub-processors or conduits is a judgement call. The safer course is to list them in the sub-processor list as "push delivery services (encrypted content)".

### Cited Findings
- RFC 8291 provides confidentiality and integrity for messages from application server to user agent. Messages are "secured against inspection, modification, and forgery by a push service". It uses per-subscription P-256 ECDH keys, and browsers may forward only properly encrypted messages. [S] — [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)
- RFC 8291 protects content only, not metadata such as which subscription receives a message, when or how often. This is an inference in the search summary. [S/A] — [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)

### Inferences
- Push endpoints are unique per-device URLs held by the push service, and the browser vendor links them to the browser/device. The service can therefore link the endpoint to an individual, so this is arguably personal data processing, even if minimal. Listing Google LLC (FCM, for Chrome/Edge-on-Chromium/Android), Apple Inc. (APNs/Web Push, for Safari/iOS) and Mozilla Corporation (autopush, for Firefox) in the sub-processor list is the conservative choice. The DPA can explain that the content is encrypted so they cannot read it. [A]
- The ICO conduit idea (pure transmission) may apply in part. I found no ICO statement on web push specifically. [A]
- Keep notification text minimal. Payloads are encrypted, but the lock-screen display on the device is outside Taventra's control. [A]

### Gaps
- None of these were reviewed: Google, Apple or Mozilla push service terms, data retention for queued messages, server locations, or DPF status. The vendor sites were not reachable or not attempted because of network limits.

## Anthropic (future AI annex only)

### Takeaway
Anthropic's Commercial Terms (version effective 17/06/2025) incorporate a DPA (effective 24/02/2025) and state that Anthropic may not train models on Customer Content from the Services. Retention, sub-processor list and data location were not confirmed. Anthropic is reported not to be a DPF participant, so transfers would rely on SCCs plus the UK Addendum.

### Cited Findings
- Commercial Terms: data is handled under the DPA, incorporated by reference. "Anthropic may not train models on Customer Content from Services." The 2024 version said "from paid Services". [S] — [Commercial Terms](https://www.anthropic.com/legal/commercial-terms); [archived version](https://www.anthropic.com/legal/archive/c87a6bf8-106e-47d8-9b7b-47ae3a0fecbf)
- DPA (effective 24/02/2025) includes DPIA assistance and security appropriate to risk (Schedule 2). [S] — [Anthropic DPA](https://www.anthropic.com/legal/data-processing-addendum)
- Not found on the DPF list (third-party check, 07/11/2026); relies on SCCs. [S] — [jazz.security](https://jazz.security/dlp-explained/dlp-basics/is-claude-gdpr-compliant/)

### Inferences
- Add Anthropic to the sub-processor list only when live AI is switched on. Give customers notice and the chance to object at that point, under the general-authorisation clause. Add a DPIA note: no HR/pay or health data should be sent to the model. [A]

### Gaps
- Not confirmed: API retention period, zero-data-retention options, processing locations, sub-processor list URL, and trust centre certifications (SOC 2 / ISO 27001 / ISO 42001).

## Common DPA extras (audit, DSAR/DPIA help, deletion, liability, government access)

### Takeaway
Market DPAs add the following on top of the Art 28 minimum:
- defined audit mechanics (reports first, on-site audit only if needed, with notice and at the controller's cost);
- fixed timescales for DSAR and breach help;
- a deletion/return window, for example 30 days for export, then deletion within a further set period, with backup rollover;
- liability caps tied to the main agreement;
- notice of government access requests where lawful.

### Cited Findings
- Art 28(3)(e), (f), (g), (h) are the legal anchors for DSAR help, DPIA/breach help, deletion/return, and audits. [V] — [legislation.gov.uk Art 28](https://www.legislation.gov.uk/eur/2016/679/article/28)
- Anthropic's DPA includes DPIA assistance as an example of vendor practice. [S] — [Anthropic DPA](https://www.anthropic.com/legal/data-processing-addendum)
- Supabase's Free/Pro plans don't give access to its SOC 2 report or ISO certificate (Team/Enterprise only). That limits what Taventra can pass to customers for audit purposes. [S] — [Supabase SOC 2 docs](https://supabase.com/docs/guides/security/soc-2-compliance)

### Inferences
Suggested positions for Taventra at pilot stage. These are analysis, to be confirmed by a solicitor. [A]
1. **Audit:** Taventra answers reasonable written questionnaires once a year and provides summaries of its security measures and sub-processor attestations. On-site audits only after a breach or when the ICO requires one, with 30 days' notice and at the customer's cost.
2. **DSAR:** in-product export and delete tools, plus help on request within a set time, for example 10 working days.
3. **Breach:** notify the customer without undue delay, aiming for within 48 hours of confirmation, with Art 33(3) details as they become available.
4. **Deletion:** export available for 30 days after termination; then deletion from live systems, with backups expiring on the provider's rotation (the Supabase backup period is to be confirmed).
5. **Sub-processors:** general authorisation; public list URL; at least 30 days' notice of changes by email or in-app; the customer may object, and if the objection is not resolved, may terminate the affected service.
6. **Government access:** notify the customer unless prohibited, and challenge requests that are overbroad.
7. **Liability:** subject to the main agreement's cap. Art 82 still applies by law to processors that breach their direct duties.

### Gaps
- Standard UK market positions were not sourced from primary materials in this session. The items above are analysis only.
- The Art 82 processor liability text was not re-fetched.
