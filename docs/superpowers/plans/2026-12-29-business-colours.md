# Business colours: plan

Spec: `docs/superpowers/specs/2026-12-29-business-colours-design.md`. Local only until the owner releases it. Tests are written before the code they check.

## 1. The colour function (`src/core/business-colours/`)

- `palettes.ts`: the 17 palettes with the owner's values. `maths.ts`: colour sums. `theme.ts`: `themeTokens(choice, mode)`. `choice.ts`: reads a stored value; anything unknown or damaged is Sunrise. `style.ts`: the CSS text, or `null` for Sunrise.
- Tests: contrast of every pair in both modes; own-colour sweep; owner's values unaltered; a fixed list of tokens, the same in light and dark; every Sunrise colour is either written or on the "never" list; buttons, links and chart bars far enough from danger red; nothing stored reaches the CSS.
- Fixes from the spec: Bordo's and Wine and Peach's bars come from their cream and peach; Golden Amber's button gets a darker edge.

## 2. Database

- Migration `20270114100010_business_colours`: `organisations.app_colours jsonb`, a check on its shape, a check that a demo has none, `grant update (app_colours)`. The row rule (`org.manage`) and the audit trigger exist.
- `supabase/tests/business_colours_test.sql`, then `workspace_context_test`, `catalogue_test`, `table_grants_test` and the demo suites, on the local harness.

## 3. In the page

- The workspace layout adds one `<style>` and a `data-colours` marker beside `data-look="sunrise"`, only when a business has chosen. The marker makes the rules stronger than Sunrise's and ties them to the workspace, so account pages and sign-in stay Taventra's.
- Three blocks, like Sunrise: light, dark, and dark by device. Screens only.
- Browser bar colour through `generateViewport`, only when a business has chosen.

## 4. Exceptions

- Tokens for the shadow and backdrop of the phone sheet and the help panel, with today's values.

## 5. Settings, Colours

- Tab after Organisation for `org.manage`; the jump box finds it. Palettes, own colours, live preview in light and dark, back to Sunrise. Action through `run()` with Zod; demo refused.
- Help guide step and route.

## 6. Checks and docs

- Browser: all palettes, no flash, switching business, sign-out, same as device, 360 px, dialogs, hover, allergens, spa diary, axe.
- CHANGELOG, ARCHITECTURE, DATABASE_SCHEMA, DESIGN_SYSTEM, ROADMAP.
- Merge `claude/organise-modules` again; format, lint, types, Vitest, build.
