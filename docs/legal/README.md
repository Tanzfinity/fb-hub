# Legal drafts (Phase 8E)

_Prepared 05/12/2026. **Published on the website 05/12/2026 at the owner's request** (pilot version 1.0, linked from the landing page footer, at `/legal`). The site shows each file up to its "Drafting notes", which stay internal. A solicitor review is still recommended before launch. This is not legal advice._

- **Research:** [`reports/UK legal pages for Taventra Hub.md`](reports/UK%20legal%20pages%20for%20Taventra%20Hub.md), built from the notes in `research_notes/UK legal pages for Taventra Hub/`. The two `verification_*.md` files were checked on primary sources (legislation.gov.uk, ico.org.uk, vendors' own pages). Where they differ from the earlier notes, the verification files win.
- **Evidence tags** in each draft's closing "Drafting notes": [V] read on a primary source on 05/12/2026 · [S] secondary source · [A] assumption still to check.
- **Placeholders** in `[ALL CAPS]` stand for details not yet known: company name, number and address, phone, ICO registration, cap amounts, notice periods. Nothing is invented.

## The drafts (`drafts/`)

| Document | Who it is for | Where it would go |
|---|---|---|
| [company-information.md](drafts/company-information.md) | Everyone. Company details are required on the website by law | Footer of every public page, plus a Legal / Contact page |
| [website-terms-of-use.md](drafts/website-terms-of-use.md) | Website visitors, request-access form, demo | `/legal/website-terms` |
| [terms-of-service.md](drafts/terms-of-service.md) | Business customers | `/legal/terms`, accepted at sign-up |
| [pilot-terms.md](drafts/pilot-terms.md) | Pilot customers (free pilot addendum) | Sent with each pilot |
| [acceptable-use-policy.md](drafts/acceptable-use-policy.md) | Every user, including customers' staff | `/legal/acceptable-use`, accepted at first sign-in |
| [privacy-notice.md](drafts/privacy-notice.md) | People whose data Taventra controls: enquirers, account admins, sign-in and security data | `/legal/privacy` |
| [staff-privacy-notice-template.md](drafts/staff-privacy-notice-template.md) | Customers (employers) to adapt and give their staff | Download in Settings and the Help Centre |
| [cookie-notice.md](drafts/cookie-notice.md) | Everyone. Lists each cookie and browser storage item in the code | `/legal/cookies` |
| [data-processing-agreement.md](drafts/data-processing-agreement.md) | Business customers (Article 28 UK GDPR) | `/legal/dpa`, accepted with the terms |
| [sub-processors.md](drafts/sub-processors.md) | Customers and the public | `/legal/sub-processors` |
| [ai-assistant-notice.md](drafts/ai-assistant-notice.md) | Users of the Assistant | `/legal/ai-assistant`, linked from the Assistant |
| [accessibility-statement.md](drafts/accessibility-statement.md) | Everyone (voluntary) | `/accessibility` |
| [complaints.md](drafts/complaints.md) | Customers and individuals (service and data protection complaints) | `/legal/complaints` |

## Must be settled before any real customer data (owner decisions)

1. **Vercel Hobby cannot be used for real data.** Vercel's data processing agreement covers only its Pro and Enterprise plans. Hobby is for personal or non-commercial use, and Hobby content may be used to train Vercel's AI. A paid plan needs approval (BUDGET.md).
2. **ICO data protection fee**: £52 a year for tier 1, or £47 by direct debit. Paid spend needs approval. The registration number then goes into the notices.
3. **Company details**: the company must be incorporated, with a registered office (not a PO box), a contact email, a postal address and a **telephone number** (Provision of Services Regulations 2009).
4. **Sign-in cookie lasts 400 days** (Supabase default). The ICO's example of an exempt login cookie lasts only for the visit. Choose one: keep it, with the prominent explanation and a recorded reason; shorten it (for example to 30–90 days); or add a "keep me signed in" choice.
5. **Liability cap amounts** for the terms and the pilot. The cap is never £0.
6. **Online Safety Act**: get a written assessment of whether Taventra or each customer counts as the "provider" of the staff features.
7. **Solicitor review** (paid, needs approval).

## Built into the product (05/12/2026, owner: "build points 1–5")

- Company details and legal links in the footer of every public page.
- Terms of service, DPA and acceptable use policy accepted when creating a workspace; acceptable use policy accepted once by everyone else (`/account/terms`). Date and version recorded (`LEGAL_VERSION`, `src/legal/version.ts`).
- Privacy notice line on the request-access form; "Legal and privacy" links in the app; AI notice linked from the Assistant; staff privacy notice template offered in Settings → People.

## Things the drafts show still need building (not done in 8E)

- **Choices for preferences:** a way to object for the rota stats panel preference (`rota.statsOpen`) and the property cookie, and a "don't remember my display settings" switch.
- **Complaints:** a complaint form and a log, to show the 30-day acknowledgement is met.
- **Whole-business data:** a full export and self-service deletion at the end of a contract. Today these would be done by hand.
- **Demo clean-up:** built 26/12/2026, not live yet: a job four times an hour deletes demos that have passed 24 hours (migration `20270106100060`). Until it is live, clean-up runs only when a new demo starts.
- **Retention:** deletion jobs for access requests, complaints and the platform audit log. The 10-year keep period for deleted people should be the customer's choice.
- **Clocking without location:** a fallback for clocking in on a phone when location is refused.
- **Live AI location:** pin it to `"us"` in `src/modules/assistant/live.ts`, or change the AI notice wording. Live AI stays off until the owner approves it.
