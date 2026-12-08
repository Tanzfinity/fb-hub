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

## Review fixes (08/12/2026)
Coordinator review of `agent/design`: no Critical findings. What changed:
1. **44 px phone targets.** The report periods and the rota Week/Day/Fortnight/Month switch now use `LinkTabs`. The hrefs and active rules are the same as before; Fortnight and Month are never active, and the link names "Week" and "Day" are kept for `stage-h-views.spec.ts`. The custom-dates summary matches the chips (`min-h-11 sm:min-h-9`). These are now `h-11` on phones, `h-9`/`h-10` from 640 px: the reports custom-date fields, the rota department picker, the Group and Sort selects, the staff-report dates, the assign-open-shift select, the rota-board Grid/List mode toggles and spotlight select, and the department colour select in Settings › Locations. A scan of all N5–N8 files gave 50 `size="sm"` buttons the phone height `h-11 sm:h-9`. Left as they are: the two inline "Sync now" text links inside alerts (checklist and audit runners). They are inline text links, which WCAG 2.5.8 exempts.
2. **Print tests.**
   - `src/lib/print-theme.test.ts` has been rewritten. It now models the cascade of `globals.css`: `:root` rules, their media queries and specificity. It checks that in print, with the dark theme switch, the dark system setting or the light theme, every token the dark theme changes resolves to its light value. It also checks the model sees the dark values on screen. Mutation check: changing one dark block from `@media screen` to `@media all` makes 2 tests fail.
   - New `e2e/print-dark.spec.ts`. It covers the allergen chart and an issued function sheet, in the dark theme, under `emulateMedia({ media: "print" })`. It checks that no visible element inside `main`/`article` has a dark background, and that all text is at least 4.5:1 on white. **Not run: it needs E2E_OWNER_* accounts** (it skipped locally). Its minimal event (no template, no lines) has never been tried against a real database.
   - `dept-colours.test.ts` passed on its first run. It is a regression test, not a failing-first one.
3. **`.paper`.** It now restates the light value of every token the dark theme changes: 79, including `--ring` `#102c40`. It sits in `@layer components` under its own comment, so Tailwind utilities on the same element win. The department comment is back above `.dept-teal`. Browser check in dark on a local build:
   - inside `.paper`, `--ring` resolves to `rgb(16, 44, 64)` on a white/`#eef5f4` surface (about 13:1);
   - `bg-surface-muted` on the same element beat `.paper`'s background.
4. **SettingsNav.**
   - The `ul` has `py-1.5` (6 px, for the 3 px outline at 2 px offset). The nav has `sm:-mx-1.5 sm:px-1.5`, so the first and last rings aren't clipped on desktop.
   - The active pill's focus outline uses `--foreground`, not turquoise.
   - Two tests were added.
5. **Poster at 360 px.** The QR is `w-full max-w-80` with the SVG scaled, padding is `p-4 sm:p-8`, and the heading is `text-3xl sm:text-4xl`. Not seen in a browser: the page needs a database.
6. **Docs and copy.**
   - The DESIGN_SYSTEM.md ink line now lists the remaining `bg-ink` uses. The stale "Issues keeps the ink segmented switch" line was corrected.
   - `redesign.reportsScope` moved to `reports.scopeLabel`, and the `redesign` namespace was removed.
   - The ListRow test was renamed to "shows a status word as a visible pill, so tone is not the only signal". Its comment now says the page, not ListRow, puts "Overdue" first.
   - `auth-reflow.spec.ts` names the `--foreground` tokens behind its rgb values.
- **Not done (optional):** pulling the repeated card and page-title class strings into a shared class.

### Checks
`pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (148 files, 1322 tests) and `rm -rf .next && pnpm build` (placeholder public env) all passed. `e2e/auth-reflow.spec.ts` passed 9/9 against a local build. `e2e/print-dark.spec.ts` skipped (no accounts). Signed-in pages at 360 px, in dark and with axe: **Pending: no database**.

### CHANGELOG-ready text
- Design: report periods and the rota view switch use the shared pill switch. Phone tap targets on reports, rota and settings controls are 44 px.
- Design: print previews (`.paper`) restate every light token, including the focus ring. The settings tabs' focus ring is no longer clipped. The clock-in poster fits a 360 px phone.
- Tests: the print cascade is checked in `print-theme.test.ts`. There is a new print-media e2e spec for the allergen chart and the function sheet (needs test accounts).
