# Changelog

All notable changes to this project are documented here. Dates are DD/MM/YYYY.

## [Unreleased]

### Added — 01/12/2026 · Phase 2 (Onboarding and modules)
- Invitations as secure single-use links (email-bound, 7-day expiry, withdrawable) with a public acceptance page and sign-up/sign-in pass-through.
- People: member list, role changes limited to roles you fully hold, location assignment, suspend/restore access.
- Locations: add/edit/archive sites, departments and outlets.
- Organisation: business profile editing and dashboard widget selection with a recommended set per business type.
- Roles: custom roles (optionally copied from another role) and a permission editor that never lets you grant what you don't hold; archive/restore.
- Modules: catalogue grouped by category with recommendations, dependency notes and the switch on/off mechanism (enforced in the database).
- Dashboard rendered from the organisation's widgets, including a live Departments card.
- Database: 2 migrations; 14-check Phase 2 security suite; core suite updated and re-run (17/17).
- Committed Playwright end-to-end test (`pnpm e2e`).

### Changed — 01/12/2026 · New visual identity "Linen & Ink"
- Original blend of five owner-selected references (glowsince, Sirvoy, HopSoftware, Elina PMS, FuseMetrix) — see DESIGN_SYSTEM.md.
- New palette (linen, ink, harbour teal, saffron, paprika), fonts (Plus Jakarta Sans, Inter, Instrument Serif italic), pill buttons, softer tinted shadows.
- Redesigned landing page (dark hero, saffron ribbon, live Action Centre preview, wave divider, module pills, CTA band), split-screen auth pages, dark app sidebar, mixed-weight headings, updated logo wordmark and app icon.
- Fixed horizontal overflow on phones.

### Decisions — 01/12/2026 (later)
- Licence confirmed as proprietary, all rights reserved (`LICENSE`, `package.json` `UNLICENSED`).
- glowsince.com reviewed; design adjustments proposed in DESIGN_SYSTEM.md §8 (awaiting approval).

### Added — 01/12/2026 · Phase 1 (Foundation)
- Next.js 16 + React 19 + TypeScript (strict) + Tailwind CSS 4 app with design tokens (light/dark), Inter + Fraunces fonts, base UI components and en-GB messages (next-intl).
- Supabase: 10 core migrations (tenancy, roles & permissions, entitlements, audit log, notifications, `create_organisation` RPC) with RLS and explicit grants; 17-check RLS test suite.
- Auth: sign-up with email confirmation, sign-in, forgotten/reset password, sign-out, email-link handler, session-refreshing proxy.
- Onboarding: create organisation with business types, workspace address and first location.
- App shell: responsive sidebar / bottom navigation driven by permissions, organisation switcher, dashboard with Action Centre placeholder, settings overview with module catalogue.
- Marketing landing page, PWA manifest and icon, security headers, CI workflow.
- Personal cloud environment "fb-hub" (allows only the project's Supabase API host).

### Decisions — 01/12/2026
- Phase 0 approved by owner.
- Supabase project "F&B Hub app" (`rsunrzmqwyklcxfbjdlz`) confirmed as the only project F&B Hub uses.

### Added — 01/12/2026 · Phase 0
- Environment inspection of GitHub repository and Supabase project (read-only).
- Market research, competitor analysis, product opportunities and MVP priority matrix.
- Architecture, database schema design, security policy, provisional design system, budget and project plan.
- `CLAUDE.md` permanent project rules, `README.md`, `.gitignore`.
