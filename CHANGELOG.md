# Changelog

All notable changes to this project are documented here. Dates are DD/MM/YYYY.

## [Unreleased]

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
