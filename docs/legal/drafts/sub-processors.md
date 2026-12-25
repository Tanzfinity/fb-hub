> **Pilot version 1.0** · Last updated 25/12/2026

# Taventra Hub sub-processors

When your business uses Taventra Hub, your business is the controller of the personal data in your workspace, and Taventra Hub (**Taventra**) is its processor. To run the service, we use a small number of companies, called **sub-processors**. This page lists them, what they do, what data they handle, where, and how that data is protected when it leaves the UK.

Our [Data Processing Agreement](/legal/data-processing-agreement) (DPA) sets out the rules, including your right to object to changes. Our [privacy notice](/legal/privacy-notice) explains how we use personal data for our own purposes, such as your account and billing details.

## How we tell you about changes

- We give at least **30 days' notice** before we add or replace a sub-processor. The notice goes by email to your account owner, and we update this page at the same time.
- You can object on reasonable data protection grounds within **14 days**, by emailing {{EMAIL}}. We will discuss your concerns with you and look for an alternative. If we cannot resolve your objection, you can end the affected service (DPA clause 6.4).
- In an emergency (to protect your data, to keep the service running if a provider fails, or to comply with the law), we may have to make a change on shorter notice. We will then tell you as soon as we reasonably can, and in any event within 5 working days, and you keep your right to object (DPA clause 6.5).
- Our sub-processors use their own suppliers, which are listed on their websites (links below). We pass on changes that matter to your data (DPA clause 6.6).
- To receive notices at another address, email {{EMAIL}}.

## Sub-processors in use

### Supabase

| | |
|---|---|
| **Legal entity** | Supabase Pte. Ltd., 65 Chulia Street #38-02/03, OCBC Centre, Singapore 049513. Its affiliate Supabase, Inc. (USA) provides technical support and operational services. |
| **What it does for us** | Database, user sign-in, file storage (for example evidence photos and spec sheets), and server functions, including the function that sends push notifications. |
| **Data** | All the data stored in your Taventra Hub workspace (see Annex 1 of the DPA). |
| **Location** | Database, sign-in, file storage and backups: Amazon Web Services, London, UK (eu-west-2). Supabase's support staff may access data from anywhere in the world, and Supabase logs that access. Service logs and telemetry are held in EU data centres. Stored files may be delivered through a global content delivery network. |
| **Transfer safeguard** | EU standard contractual clauses with the UK International Data Transfer Addendum, in Supabase's DPA. |
| **Terms** | [Terms of Service](https://supabase.com/terms) · [Data Processing Addendum](https://supabase.com/legal/dpa) · [Supabase's own sub-processors](https://supabase.com/legal/subprocessors) · [Data residency FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq) |

### Vercel

| | |
|---|---|
| **Legal entity** | Vercel Inc., a Delaware corporation, USA. |
| **What it does for us** | Hosts the Taventra Hub web application, runs its server functions, routes requests, delivers static files and keeps short-term application logs. |
| **Data** | The traffic between your users' browsers and Taventra Hub: IP address, browser details, sign-in session cookies, and the pages and data shown; application logs. |
| **Location** | Server functions run in London, UK. Each request first reaches Vercel's nearest network location, which may be outside the UK, for routing and for cached static files. Vercel's primary processing facilities are in the USA. |
| **Transfer safeguard** | The UK Extension to the EU-US Data Privacy Framework (Vercel states that it participates). EU standard contractual clauses with the UK Addendum also apply, in Vercel's DPA. |
| **Terms** | [Terms of Service](https://vercel.com/legal/terms) · [Data Processing Addendum](https://vercel.com/legal/dpa) · [Privacy notice](https://vercel.com/legal/privacy-policy) · Vercel's own sub-processors: [security.vercel.com](https://security.vercel.com) |

## Browser push services

If a user turns on notifications on a phone or computer, their **web browser** chooses a push service run by the browser's maker. That service delivers our notifications to the device. We do not choose these services and have no contract with them, so they are not sub-processors we appoint. We list them so that you know where notification data goes.

| Service | Used by | Data | Location | Terms |
|---|---|---|---|---|
| Google (Firebase Cloud Messaging) | Chrome and other Chromium-based browsers, Android | The device's push address; the notification, encrypted so that the push service cannot read it; delivery information | Chosen by Google; may be outside the UK. Google LLC states that it participates in the UK Extension to the EU-US Data Privacy Framework. | [Google privacy policy](https://policies.google.com/privacy) |
| Apple Push Notification service | Safari on Mac, iPhone and iPad | As above | Chosen by Apple; may be outside the UK | [Apple privacy policy](https://www.apple.com/legal/privacy/) |
| Mozilla push service | Firefox | As above | Chosen by Mozilla; may be outside the UK | [Mozilla privacy notice](https://www.mozilla.org/privacy/firefox/) |
| Other browsers' push services | Other browsers, for example Microsoft Edge | As above | Chosen by the browser's maker; may be outside the UK | See the browser maker's privacy notice |

**What we send:** each notification contains only a short title and a link into Taventra Hub. It is encrypted on our server so that only the user's device can read it. The push service also sees delivery information: the device's push address, when the notification was sent, its size and urgency, and our server's identity. If a device is offline, the push service may hold the encrypted notification for up to **6 hours** before discarding it. Notification text can appear on a phone's lock screen, so we keep it short and leave out personal details.

A user can turn notifications off at any time in Taventra Hub or in their browser settings.

## Not active: AI provider for live Assistant answers

The Taventra Hub Assistant currently runs in **practice mode**: it answers from your own records inside Taventra Hub, and **no data is sent to any AI provider.** We have no account with an AI provider.

If we offer live AI answers in future, we expect to use the provider below. We would add it to this list with at least 30 days' notice first. It would receive data only for businesses where an authorised manager switches live answers on. See our [AI Assistant notice](/legal/ai-assistant-notice).

| | |
|---|---|
| **Legal entity** | Anthropic Ireland, Limited, 6th Floor, South Bank House, Barrow Street, Dublin 4, D04 TR29, Ireland. Processing and storage by its affiliate Anthropic, PBC in the USA. |
| **What it would do** | Generate answers to questions asked in the Assistant. |
| **Data** | The question asked, plus extracts of the business's own records needed to answer it (published procedures, or a summary of today's tasks, alerts, events, stock and shift numbers). Record titles may include staff names. Never HR & Pay data. Never questions about whether food is safe for someone with an allergy. |
| **Location** | United States. Anthropic offers no UK or EU option. |
| **Transfer safeguard** | EU standard contractual clauses with the UK Addendum, in Anthropic's DPA. |
| **Training and retention** | Anthropic's commercial terms say it may not train its models on customer content. Anthropic says it deletes inputs and outputs within 30 days, except for content flagged for misuse, which it may keep for up to 2 years. |
| **Terms** | [Commercial Terms](https://www.anthropic.com/legal/commercial-terms) · [Data Processing Addendum](https://www.anthropic.com/legal/data-processing-addendum) · [Anthropic's sub-processors](https://www.anthropic.com/subprocessors) |
| **Status** | **Not active.** |

## Change log

| Date | Change |
|---|---|
| 05/12/2026 | First version. |

## Contact

Questions about this list: email {{EMAIL}}, or write to Taventra Hub, Inglewood, Llanwddyn, SY10 0LX, United Kingdom.

---

## Drafting notes (remove before publishing)

### Precondition

- **Do not publish the Vercel entry while the project is on Vercel Hobby.** Vercel's DPA applies only to Pro and Enterprise customers, and Hobby is for "personal or non-commercial use" only. Hobby content may also be used for Vercel's AI model training. Move to a paid Vercel plan (owner approval and a BUDGET.md entry) before any real customer data, then check that Model Training is off in the Team settings. [V] [Vercel DPA](https://vercel.com/legal/dpa); [V] [Vercel Terms](https://vercel.com/legal/terms); COMPLIANCE_CHECKLIST 7.1.

### Sources

- **Supabase:** entity and address; DPA incorporated into the ToS; SCCs plus UK Addendum B.1.0; region, global support access, EU logs and CDN; Supabase, Inc. support role; sub-processor list dated 12/10/2026, with notice only for subscribers and 5 days to object: [V] [Supabase Terms](https://supabase.com/terms), [V] [Supabase DPA](https://supabase.com/legal/dpa), [V] [Data Residency FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq), [V] [Sub-processor list](https://supabase.com/legal/customer-resources/subprocessor-list). Push sending runs in the Supabase `send-push` Edge Function [V, repository].
- **Vercel:** Vercel Inc., Delaware; the DPA covers Pro and Enterprise only; Schedule 3 "UK IDTA" (the ICO Addendum) plus SCCs; "primary processing facilities are in the United States"; Routing Middleware "deploys to all regions by default"; static content cached globally: [V] [Vercel DPA](https://vercel.com/legal/dpa), [V] [Vercel function regions](https://vercel.com/docs/functions/configuring-functions/region), [V] [Vercel regions](https://vercel.com/docs/regions). Functions are pinned to `lhr1` in `vercel.json` [V, repository]. DPF and UK Extension: [V-vendor-claim] [Vercel Privacy Notice](https://vercel.com/legal/privacy-policy.md); [S] [DPF participant 6847](https://www.dataprivacyframework.gov/participant/6847). The sub-processor list at security.vercel.com was **not reachable** in research [gap].
- **Push services:** Apple needs no developer account and keeps undelivered notifications for up to the TTL: [V] [Apple developer docs](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers). Google LLC's UK Extension claim: [V-vendor-claim] [Firebase privacy page](https://firebase.google.com/support/privacy). Encryption of the payload against the push service: [S] [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291). Payload (title and link only), TTL 6 hours and urgency come from `supabase/functions/send-push` and SECURITY.md §1g [V, repository]. The Google, Apple and Mozilla privacy-policy links were **not opened** (hosts blocked in research), so check that they resolve. Mozilla's location and DPF status are unknown [gap]. Treating these services as independent rather than appointed is [A].
- **Anthropic:** entity and address; DPA incorporated into the Commercial Terms; no training on Customer Content; SCCs plus UK Addendum; workspace storage "us" only; 30-day deletion and up to 2 years for flagged content: [V] [Commercial Terms](https://www.anthropic.com/legal/commercial-terms), [V] [DPA](https://www.anthropic.com/legal/data-processing-addendum), [V] [Data residency](https://platform.claude.com/docs/en/manage-claude/data-residency), [V] [Retention article](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data). The data sent is as built in `src/modules/assistant/live.ts` and `records.ts` [V, repository].
- **Notice period and objection:** see DPA clauses 6.3–6.6. Article 28(2): [V] [legislation.gov.uk](https://www.legislation.gov.uk/eur/2016/679/article/28).

### Open points

1. **Owner actions** (from verification_vendors.md): subscribe to Supabase change notices (form) and Vercel's (email privacy@vercel.com); screenshot the DPF list entries for Vercel Inc. and Google LLC showing the UK Extension "Active"; retrieve and date the Vercel sub-processor list (security.vercel.com) and the Anthropic list (trust.anthropic.com) in a browser; save dated copies of each vendor's terms and DPA.
2. **Notice period:** [30] days, while the vendors give us only 5 days to object to their changes. Keep the emergency and pass-through wording, and have the solicitor confirm it.
3. **Microsoft Edge:** verify whether Edge uses Microsoft's push service (Windows Push Notification Services) [A], and fill in or delete that row.
4. **Anthropic processing location:** `src/modules/assistant/live.ts` does not set `inference_geo`, so Anthropic's default ("global", "any available geography") would apply. Either set `inference_geo: "us"` before going live, which costs about 1.1 times as much for Claude 4.6 and later models [V] [Data residency](https://platform.claude.com/docs/en/manage-claude/data-residency), or change "United States" to "United States and other countries where Anthropic operates".
5. **Anthropic retention conflict:** the privacy centre says API data is deleted within 30 days, but the platform docs say it is "not retained by default" except for Covered Models. The page uses the conservative 30 days. The configured models (claude-haiku-5-5, claude-sonnet-5-5) are not Covered Models (Fable or Mythos). Avoid the Batch and Files APIs. [V] [API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention).
6. **Whether to list Anthropic at all before activation.** Listing it as "not active" is transparent. Some solicitors prefer to list only active sub-processors, with notice when one is added.
7. **Delivery of notices:** decide on email only or also in-app, and who receives them (account owner, or a named privacy contact).

**Decisions applied 05/12/2026 (owner)**

- 05/12/2026: Processor named as Tanzfinity LTD (defined as "Taventra"); postal address Inglewood, Llanwddyn, SY10 0LX, United Kingdom; privacy email replaced with {{EMAIL}}.
- 05/12/2026: Sub-processor change notice set at 30 days, objection window 14 days, emergency notice within 5 working days (matching DPA clauses 6.3–6.5). Notices go by email only (bracketed "and in the app" removed, open point 7). The optional "another address" line is kept as plain text.
- 05/12/2026: The unverified Microsoft row was replaced with a generic "Other browsers' push services (for example Microsoft Edge)" row that claims nothing about Microsoft's service (open point 3 remains: verify and add a specific row if wanted).
- 05/12/2026: Change log entry no longer says "(draft)"; links to the DPA, privacy notice and AI Assistant notice use the final site paths. Header changed to the website version line.
- 25/12/2026: The owner confirmed that Tanzfinity LTD is **not registered yet**, so the page names only Taventra Hub: no company name, number, "registered in England and Wales" or registered office. The address stays as a postal address. When the company is incorporated, put its details back (`docs/LAUNCH_REMINDERS.md` §1a; earlier wording in git before this date).
