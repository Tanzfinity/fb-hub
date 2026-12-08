# Navy redesign: Stage N8 report (reports, settings and standalone pages)

**Date:** 08/12/2026
**Branch:** `agent/design`, commit `e3353f1`
**Status:** built and checked. Signed-out pages were checked in a real browser on a local build; signed-in pages are pending (no database available).

## 1. What changed

| Area | Change |
|---|---|
| Settings (all 10 pages) | `SettingsNav` moves from the ink rectangle to the section-tab pill: turquoise with navy text for the current section, 44 px on phones (`settings-nav.test.tsx`). Role and person names drop extra-bold. Location row link buttons are 44 px on phones. |
| `/reports` | The This property / All properties switch is `LinkTabs`, named by the new key `redesign.reportsScope` ("Which properties to include"). Report figures drop extra-bold. |
| Auth pages, onboarding, invite, verify, suspended, account security and terms | Titles use the board page title: 26 px on phones, 30 px from 640 px, semibold (were 24–30 px extra-bold). The auth brand panel is already navy `#102C40` (`--panel`) and is kept. |
| Admin | Figure tiles use the card look; figures bold. |
| Kiosk | Title bold instead of extra-bold; the large touch targets are unchanged. |
| MFA set-up | The QR plate uses the light `.paper` scope instead of raw white. |

No data, action, permission or route changed. `/app` (business picker) and `/clock/[code]` needed no change in this pass.

## 2. Plan step 1 and browser checks

`e2e/auth-reflow.spec.ts` (new; needs no test accounts, only a running app):
- "sign-in page has no sideways scroll at 360 px in dark", and the same for sign-up, forgot-password and request-access, in dark and light: no sideways scroll, title 26 px, **0 axe violations** (WCAG 2.0/2.1 A and AA, 2.2 AA).
- "print uses the light tokens in the dark theme": on screen the text is the dark theme's `#EAF4F2`; under print media it is `#102C40`.

**Result: 9/9 pass** against a local production build (`pnpm build` and `pnpm start` with placeholder public Supabase values; no database is reached by these pages). The spec was written with the change, not run before it.

Screenshots of `/sign-in` and `/request-access` at 1440 and 390, light and dark, are in the agent scratchpad (`visual/n8/`), not committed.

## 3. Checks

| Check | Result |
|---|---|
| `pnpm format:check`, `lint`, `typecheck` | Pass |
| `pnpm test` | Pass: 148 files, 1,322 tests |
| `rm -rf .next && pnpm build` (placeholder public env values) | Pass, 82/82 |
| `e2e/auth-reflow.spec.ts` on a local build | 9/9 pass |
| Leak check | 0 |
| **Signed-in screenshots and axe for reports, settings, admin, kiosk; e2e `access`, `phase2`, `module-plans`, `platform-admin`** | **Pending: no database** |

## 4. For the lead

- One new message key: `redesign.reportsScope` (new top-level namespace, add-only).
- `legal-markdown.tsx` still has an extra-bold `h1`; it is shared with the public legal pages (out of scope), so it was left.
- Data changes needed: none.
