# Budget

_Last updated: 01/12/2026 · Total budget: **£100** · Approved spend to date: **£0** · Actual spend to date: **£0**_

> No expenditure without explicit written approval from the owner. Prices below are indicative, quoted from vendor/secondary sources on the date above, and must be re-checked before any approval request. USD prices are not converted precisely; exchange rates vary.

## 1. Services in use

| Service | Purpose | Current plan | Est. cost | Actual | Free-tier limitations | Future upgrade requirement |
|---|---|---|---|---|---|---|
| GitHub | Code hosting, PRs, CI (Actions) | Free (private repo) | £0 | £0 | Actions minutes quota for private repos | Likely none for MVP |
| Supabase | Postgres, Auth, Storage, Realtime | **Free** (org "Taventra Hub") | £0 | £0 | 500 MB DB per project; 1 GB file storage; 5 GB egress; 50,000 MAU; **2 active projects max (both slots used)**; **pauses after ~1 week inactivity**; no paid backup features [verify]; built-in email sender is for testing only [verify] | **Pro (~US$25/month)** before real customer data (backups, no pausing). Exceeds £100 within ~4 months alone. |
| Google Fonts (Inter, Fraunces) | Typography | Free, OFL licence | £0 | £0 | — | — |
| shadcn/ui, Lucide, Tailwind, Next.js | UI/framework | Open source (MIT) | £0 | £0 | — | — |
| pdf-lib 1.17.1 | PDF report downloads (server) | Open source (MIT) | £0 | £0 | Standard fonts cover Western European characters only; others print as "?" | — |
| Claude Code | Development | Owner's existing subscription | Not part of this budget | — | — | — |
| Claude Code cloud environment "fb-hub" | Dev sessions able to reach the Supabase API | Included in existing subscription | £0 | £0 | — | — |

## 2. Services not activated (decisions needed later)

| Service | Purpose | Option | Indicative cost | Notes |
|---|---|---|---|---|
| Web hosting | Run the app for pilot users | Vercel **Hobby** | £0 | **Terms restrict Hobby to personal/non-commercial use.** In use since 01/12/2026 for the owner's own testing only (owner decision). Not suitable for a commercial pilot. |
| | | Vercel Pro | ~US$20/user/month | Commercial use permitted. |
| | | Alternatives (Cloudflare Pages/Workers, Netlify, Render) | Free tiers exist | Commercial-use terms and Next.js support must be verified per provider before use. |
| | | Local-only development | £0 | Phase 1–3 need no hosting at all. |
| Transactional email (invites, password reset) | Production auth emails | Resend / Postmark / Brevo / AWS SES | Free tiers exist for low volumes [verify terms] | Supabase's default sender is not for production. |
| Domain | `fbhub.co.uk` or similar | Registrar | ~£10–£15/year | Do not purchase without approval; check trademark/availability first. |
| Legal review | Terms, privacy notice, DPA, liability wording | Solicitor / template service | Unknown — likely exceeds budget | Required before commercial launch. |
| Stripe | Billing | Pay-as-you-go fees per transaction | No fixed fee | Prepared, not activated. |
| Stripe (spa bookings) | Guests' card payments to each business's own account | Paid by the business, not Taventra; check Stripe's Connect pricing before live mode | £0 in test mode | Built in test mode, not live (23/12/2026). |
| Translation API | Multilingual content | Various | Usage-based | Not permitted without approval. |
| Error monitoring | Sentry free tier | £0 | Verify commercial terms of free tier | Optional, Phase 8. |
| AI service (Anthropic API) | Live answers for the Assistant (Phase 8A) | Pay per use, by tokens | Not estimated here; re-check current prices before any request | **Not activated (04/12/2026).** The Assistant runs in practice mode at £0. Needs an approved monthly budget, an account with a spend limit and a key added by the owner. The in-app monthly limit (default 300 answers) caps use per business. |

## 3. Budget assessment

- **Phases 0–3 can be completed at £0** using local development and the existing free Supabase project.
- **A real customer pilot is the first point where money is required**: realistically Supabase Pro (~US$25/month) plus commercially-licensed hosting (~US$20/month on Vercel Pro, or a verified free alternative) plus a domain. That is roughly **£35–£40/month**, so **£100 funds about 2–3 months of a pilot**, with nothing left for legal review.
- Recommendation: keep spend at £0 until a pilot customer is committed; then request approval for a time-boxed pilot budget.

## 4. Spend log

| Date | Item | Approved by | Amount | Notes |
|---|---|---|---|---|
| — | — | — | £0 | No spend |
