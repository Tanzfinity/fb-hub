# Security

_Last updated: 01/12/2026_

## 1. Environment assessment (Phase 0 inspection, 01/12/2026)

| Check | Result |
|---|---|
| GitHub repository `Tanzfinity/fb-hub` | Private ✔. Empty (no commits on any branch). |
| Secrets in repository | None (repository empty). `.gitignore` now excludes `.env*` except `.env.example`. |
| Supabase project "F&B Hub app" | Healthy, Postgres 17, region **eu-west-1 (Ireland)**. Empty `public` schema, no migrations, no storage buckets. |
| Supabase security advisors | No findings (nothing to lint yet). |
| Supabase plan | **Free** — no paid features (e.g. automated daily backups, point-in-time recovery, no-pause guarantee) **[verify current terms]**. |
| Supabase credentials in dev environment | None present. Phase 1 local development uses a local Supabase stack or, with approval, the remote project's **publishable/anon key only**. |
| Supabase ↔ GitHub integration | Reported as connected by the owner. **Not inspectable from here.** If "deploy migrations on push to production branch" is enabled, merging `supabase/migrations` into `main` will change the live database. Confirm settings before the first merge. |
| Second Supabase project "ai-act-ready" in same organisation | Unrelated to F&B Hub; occupies the second free-tier project slot. |

## 2. Rules (mandatory)

1. **Never** commit secrets. Only `.env.example` with placeholder names is committed.
2. The Supabase **service-role / secret key never reaches the browser** and is not needed in Phase 1–3. If ever required (e.g. Stripe webhook), it lives only in server-only modules (`import 'server-only'`) and hosting env vars.
3. **RLS enabled on every table** in exposed schemas, with explicit policies. A table without policies is a failed review.
4. **Explicit grants** in migrations (`grant select, insert ... to authenticated`); `anon` gets nothing unless deliberately public.
5. **Security-definer functions** set `search_path = ''` and fully qualify objects; they check `auth.uid()` membership themselves.
6. **Server-side checks** on every mutation: authenticate → resolve organisation from URL → verify membership, permission and module → validate input with Zod → act. UI hiding is never a control.
7. **No trust in client-supplied `organisation_id`** without membership verification (RLS enforces it again).
8. **Storage**: private buckets only, org-prefixed paths, storage RLS, signed URLs with short expiry, MIME/size validation.
9. **Audit trail** for auth events, role/permission changes, module changes, publish/approve actions, and edits to regulated records.
10. **Dependencies**: lockfile committed, Dependabot/`npm audit` in CI, minimal dependencies.
11. **Headers**: CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (camera allowed for evidence capture only on app origin).
12. **Auth**: email confirmation on, password minimum 10 characters + breached-password check where available, rate limits on auth endpoints, MFA offered to Owner/Admin roles (Phase 6+), session refresh in middleware.
13. **Tests**: every tenant table gets RLS tests proving user A cannot read/write org B, and lower roles cannot perform higher-role actions.

## 3. UK GDPR / DPA 2018 considerations

| Topic | Approach |
|---|---|
| Roles | Customer (hospitality business) = **controller** of employee data; F&B Hub = **processor**. Needs a Data Processing Agreement and privacy notice before any pilot. |
| Data location | eu-west-1 (Ireland). EU→UK transfers are covered by UK adequacy regulations for the EU **[verify status at pilot time]**. Supabase sub-processors to be listed in our privacy notice. A London region (eu-west-2) would avoid the question entirely but requires a new project; decision recorded in PROJECT_PLAN outstanding decisions. |
| Minimisation | No national insurance numbers, bank details, health data or right-to-work documents in MVP. Employee documents module (later) needs a DPIA first. |
| Retention | Configurable per organisation; defaults documented before pilot (food safety records often kept for a defined period by policy). |
| Data subject rights | Export and erasure procedures; audit logs pseudonymise actor on erasure rather than deleting records needed for food safety evidence (legal basis assessment required). |
| Breach | Incident response runbook before pilot (72-hour ICO notification where required). |
| Children | Under-18 staff are common in hospitality; no special-category data processed; review in DPIA. |

## 4. Product liability wording

- F&B Hub supports record-keeping; it **does not guarantee** food safety, allergen accuracy or legal compliance.
- Allergen information is shown as **approved by [named manager] on [date]**; the system never states a dish is safe for an allergic customer.
- Starter templates are labelled as examples to be adapted and approved by the business.
- Wording to be reviewed by a qualified adviser before commercial launch (cost not yet approved).

## 5. Known risks

| Risk | Mitigation |
|---|---|
| Free-tier project pauses after ~1 week of inactivity | Acceptable in development; must move to a paid plan (approval needed) before real customer data. |
| No automated backups on Free plan [verify] | Do not store real customer data on Free tier; manual `pg_dump` exports during pilot preparation. |
| GitHub integration auto-applying migrations | Confirm settings; use branch protection and PR review on `main`. |
| Offline data on shared devices | Clear IndexedDB on sign-out; per-user outbox; short session lifetime on shared kiosks. |
