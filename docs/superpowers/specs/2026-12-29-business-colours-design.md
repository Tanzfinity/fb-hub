# Business colours: each business chooses the colours of its own app

**Status:** approved by the owner on 29/12/2026. Built on `claude/business-colours`; not live.
**Plan:** `docs/superpowers/plans/2026-12-29-business-colours.md`.

## 1. Purpose

A business picks one of the owner's 17 palettes, or its own colours, and everyone in that business sees them when signed in. Sunrise stays the default and does not change for a business that chooses nothing.

**Only colours change.** The logo, layout, 3D cards, clicks and functions stay as they are.

**It has failed if** words become hard to read, a warning looks like decoration, one business sees another's colours, or a page flashes Sunrise first.

## 2. Approaches

| | What it means | Trade-off |
|---|---|---|
| A. 17 hand-written colour sheets | About 90 values, light and dark, for each palette | Thousands of values to keep right, and own colours still need something else |
| **B. One sum (recommended)** | One function turns a palette's few colours into every colour the app needs, light and dark, and proves the contrast. Palettes and own colours use the same function | The function needs careful tests; no palette is hand-tuned beyond its roles |
| C. Change the button colour only | Like the guest booking accent (`src/core/visitor/accent.ts`) | Smallest, but the app would still look like Sunrise |

## 3. What each palette does

The owner's colours are never altered. `*` marks a **derived** lighter or darker shade. Contrast is computed; 4.5 is the WCAG AA minimum for words. Page backgrounds, box strips, borders and all dark backgrounds are derived in every palette, so that words stay readable on them.

| Palette (owner's colours) | Button, contrast of its words | Links, on the page | Words, on the page | Page | Three box strips | Dark: button, words |
|---|---|---|---|---|---|---|
| **Wine and Peach** `#59171B` `#FED7B8` | `#59171b` 13.4 | `#59171b` 12.8 | `#59171b` 12.8 | `#fef9f5`* | `#fed7b8` `#fadfdd`* `#fdede0`* | `#fed7b8` 13.6 |
| **Pearl Winter** `#D8D2C8` `#B8C4C9` `#879BA7` `#F2EEE7` `#A99C91` | `#5b717e`* 5.1 | `#455a67`* 6.7 | `#182932`* 13.9 | `#f9f6f1`* | `#ddd7cd`* `#cdd9de`* `#f2eee7` | `#a8cade`* 10.5 |
| **Mulled Wine** `#4C172A` `#70283C` `#934A4D` `#B98A70` `#E1CDB7` | `#70283c` 10.2 | `#70283c` 9.7 | `#4c172a` 13.7 | `#fdf9f5`* | `#e9d5bf`* `#efd8d7`* `#f9e3d6`* | `#e1cdb7` 11.8 |
| **Ocean Breeze** `#DFF7FF` `#7FCDFF` | `#2375a3`* 5.1 | `#005f8b`* 6.7 | `#0a2a3c`* 14.3 | `#f5fbfd`* | `#dff7ff` `#b7e1fe`* `#d8f0f8`* | `#88cdfb`* 10.5 |
| **Pearl Mauve** `#FDFCFB` `#D8BFD8` | `#886289`* 5.1 | `#704b71`* 7.0 | `#321f32`* 14.9 | `#fdfcfb` | `#ead1ea`* `#f1e2f1`* `#e7d3e7`* | `#ddb5dd`* 10.2 |
| **Eucalyptus Glow** `#F4EFE6` `#A7C4A0` | `#587651`* 5.1 | `#425f3b`* 6.8 | `#192c14`* 14.0 | `#fbf8f3`* | `#c2e0bb`* `#f4efe6` `#d1e5cc`* | `#a4d499`* 10.7 |
| **Dreamy Periwinkle** `#E7D8FF` `#B8C0FF` | `#646aa3`* 5.1 | `#4e538a`* 6.9 | `#21233e`* 14.6 | `#fbf9fe`* | `#e7d8ff` `#d0d6ff`* `#f0e9fb`* | `#b7bffe`* 10.3 |
| **Mint Lagoon** `#DFF6F0` `#6DD5C4` | `#087d70`* 5.0 | `#01655a`* 6.7 | `#012e28`* 14.2 | `#f5fcfa`* | `#dff6f0` `#afe8dd`* `#d9efe9`* | `#78d9c8`* 10.8 |
| **Elite Blue** `#0251B0` `#D1FF42` `#C7D1DD` | `#0251b0` 7.5 | `#0251b0` 7.2 | `#16273f`* 14.4 | `#f7faff`* | `#cfd9e5`* `#e7f9c1`* `#dbe9fe`* | `#a0c6fe`* 10.4 |
| **Bordo** `#6C151E` `#0F3D3A` `#F5DABF` | `#6c151e` 11.9 | `#6c151e` 11.4 | `#0f3d3a` 11.5 | `#fdf9f5`* | `#f5dabf` `#c9e5e2`* `#fbeee1`* | `#f5dabf` 13.6 |
| **Dutch White** `#F7E5C1` `#B8A85D` `#1C393F` | `#1c393f` 12.3 | `#1c393f` 11.8 | `#1c393f` 11.8 | `#fcfaf5`* | `#f7e5c1` `#e2d8ab`* `#d6e8ec`* | `#f7e5c1` 14.5 |
| **Deep Green** `#30360E` `#787F56` `#E2D4B9` | `#30360e` 12.7 | `#30360e` 12.1 | `#30360e` 12.1 | `#fcfaf5`* | `#e4d6bb`* `#d5dcba`* `#f1e9d9`* | `#e2d4b9` 12.3 |
| **Mushroom Brown** `#705A4C` `#A38F82` | `#705a4c` 6.5 | `#6f594b`* 6.3 | `#342215`* 14.5 | `#fef9f6`* | `#e4d4ca`* `#f1e5de`* `#f0dbcd`* | `#dbc6b8`* 11.1 |
| **Dark Merlot** `#462B30` `#9B5F6E` | `#462b30` 12.7 | `#462b30` 12.2 | `#462b30` 12.2 | `#fff8f9`* | `#f2cfd6`* `#f7e4e8`* `#ebd9db`* | `#e6c8ce`* 11.7 |
| **Smoky Grey** `#BBC4CB` `#676662` | `#3e3d39`* 10.9 | `#3e3d39`* 10.4 | `#252421`* 14.9 | `#f6fbfe`* | `#d0d9e0`* `#dfded9`* `#e1e9ef`* | `#c6c4bc`* 10.4 |
| **Cocoa Brown** `#6F512F` `#D0C7B6` | `#6f512f` 7.3 | `#6f512f` 7.0 | `#362107`* 14.6 | `#fcfaf5`* | `#dfd6c4`* `#f1dec9`* `#efe9de`* | `#d0c7b6` 10.9 |
| **Golden Amber** `#F8B936` `#C39F85` | `#f8b936` 9.5 | `#795438`* 6.4 | `#38200b`* 14.6 | `#fdfaf5`* | `#ffdca0`* `#f1ddce`* `#fef0d8`* | `#f8b936` 9.5 |

**Pale palettes (4 to 8).** White words cannot be read on them, so the button is a darker shade of the palette's strongest colour. The pale colours themselves are in Home's band. Pearl Winter and Smoky Grey also have a darker button: `#676662` as a button looks switched off.

**Notes on the owner's list**
- Palette 1 has no name. It is called "Wine and Peach".
- Palette 13's picture also prints 7DAB9E, which is a green. The colour drawn is brown `#705A4C`, so the green is treated as a misprint.
- Palette 15 is spelt "Smoky Grey" in the app.

**Weaker palettes**
- **Mint Lagoon, Eucalyptus Glow:** the brand green is close to the "done" green (colour difference 11 and 17 in light, 16 and 11 in dark; above about 25 is easy to tell apart). Every status also has a word, and "information" turns slate.
- **Bordo, Wine and Peach:** chart bars come out rose-red and can read as "bad". At build, take Bordo's bars from its cream or green, and Wine and Peach's from its peach.
- **Wine and Peach, dark:** the peach button is near the amber warning words (difference 17). Buttons are filled and warnings are words, so they still read apart.
- **Golden Amber:** the words on the button are clear (9.5), but the amber button has a faint edge against a white page (about 1.7). Give it a darker edge at build.
- **Smoky Grey, Pearl Winter, Mushroom Brown, Cocoa Brown:** calm, with little difference between boxes.
- **Dark Merlot:** its light version looks pinker than the name suggests.

## 4. What may change and what never does

**May change (the function writes these, nothing else)**
- Page: `background ground frame surface` (dark only) `surface-muted table-head card-edge border input mist sky shadow-md shadow-lg band strip-1…4 icon-disc hero* hero-wash gradient-word sea-glass`
- Header and boxes: `header header-foreground home-band box-peach box-mauve box-cream sidebar* search-hint raise-shade raise-into`
- Words and buttons: `foreground muted-foreground accent-text primary* cta* accent* highlight tint* ink* ring info neutral-tint neutral-foreground ai-* glass-* panel-glass-*`
- Charts and rota frame: `chart-line chart-highlight chart-track rota-head rota-today rota-mark`
- Phone: `phone-*`

**Never changes**
- Status: `success* warning* danger* count*`, so errors, warnings and allergens
- Categories: `dept-* area-* leave meal-* wx-* diary-* chart-covers`
- The logo, all sizes and corners, print and paper, and guest-page tokens `panel marker`

**Delete stays different.** Delete is a white button with red words; an ordinary button is filled. Bordo is the closest case, with a colour difference of 38 from danger red. For own colours, a main colour within 25 of danger red is made darker until it is not.

**Chart meaning** stays: the same series keep the same order, shape and legend.

## 5. Colours that ignore the shared colour list

The app is already well prepared. These are the exceptions in signed-in screens:

| Where | What | Do |
|---|---|---|
| `src/components/app-shell/bottom-sheet.tsx:48`, `src/components/help/page-help.tsx:54` | Plum shadow and backdrop | Move to a token |
| `src/app/layout.tsx:42-43` | Browser bar colour, 2 values | Set per business in the workspace layout |
| `public/phone-icons/{light,dark}/*.webp` | 3D phone icons with plum and copper parts | Turned silver by a colour filter when a palette is chosen (section 9) |
| `src/app/globals.css:1147, 1155` | `.gloss-regulatory`, `.gloss-assistant` | Nothing: no screen uses them |
| `src/components/app-shell/header-areas.ts:39-46` | 21 values for 7 areas | Keep: categories |
| `src/components/charts/gauge.tsx:76,121,186`, `frame.tsx:106-107` | White shading | Keep |
| `src/app/app/[orgSlug]/rota/print/page.tsx:248` | White paper | Keep |
| `online-settings.tsx` in Events (`:25`) and Spa (`:14`), `src/core/visitor/accent.ts:4-5` | Guest booking colours | Keep: a separate setting |
| `src/lib/report-file/pdf.ts:57-62`, `xlsx.ts:5` | Export colours | Keep |

Four places need work (the first row is two files). White words on photographs (`_home/band.tsx:171`, `_dashboard/coming-up-list.tsx:95`) and black dialog backdrops are fine.

## 6. Where it is kept and who may change it

- **Stored:** one new column, `organisations.app_colours jsonb`, empty for Sunrise. Either `{"palette":"mulled-wine"}` or `{"main":"#0f5c6e","support":"#f3c9a5"}`, with a `"page"` colour if one was given. A database check allows only known palette names and six-digit colours. No CSS is ever stored.
- **No extra database call:** `workspace_context()` already returns the whole organisation row.
- **Who:** people with the existing `org.manage` permission ("Edit the organisation profile and settings"). By default those are the business's Owner and Admin roles. The row rule, the per-column grant and the audit trigger on `organisations` exist already, so no new permission is needed. Taventra's own staff do not choose for a business.
- **Where:** Settings, new tab "Colours", using the `run()` action wrapper with a Zod check.
- **No flash:** the workspace layout writes the colours into the page on the server as one `<style>`, built only from checked colours. The content security policy already allows inline styles (`src/lib/csp.ts:25`). Sunrise writes nothing.

## 7. Where the colours appear

| Place | Colours |
|---|---|
| Signed-in app, computer and phone, managers and staff | The business's |
| Kiosk clock-in | Sunrise in this version: it is not signed in, and its database function would have to return the colours |
| Sign-in, account pages, admin, help, legal, public site | Taventra |
| Guest booking pages | Their own accent setting, unchanged |
| Emails, PDF and Excel files, printed rotas | Unchanged, neutral |

## 8. Edge cases

- **Awkward own colours** (white, black, yellow, danger red): the function moves to the nearest readable shade, and the picker shows the result before saving. Tried with 4,000 colour pairs in light and dark: none fell below AA.
- **Someone in two businesses:** the colours change with the business.
- **A person's own Home photo or background** still wins over Home's band.
- **Light, dark and "same as device"** stay each person's choice; every palette has both.
- **A palette later removed, or a damaged value:** falls back to Sunrise.
- **An open page** keeps its colours until the next page load.
- **Demo business:** visitors share it, so a visitor's choice shows to others until the demo is reset. Decided: preview only there, refused by the screen, the server action and the database.
- **High contrast mode and printing:** unchanged.

## 9. What the owner decided (29/12/2026)

1. **Palette 1** is called "Wine and Peach".
2. **Phone icons** turn silver whenever a palette is chosen; Sunrise keeps its own.
3. **Kiosk** stays Sunrise for now.
4. **Demo business:** preview only.

## 10. Tests

- **Function (Vitest):** every palette in light and dark, all word and background pairs at least 4.5 and control edges at least 3; own-colour sweep; owner's values unchanged; only the allowed tokens written; light and dark write the same list; button and links at least 25 from danger red.
- **Sunrise unchanged:** no output when nothing is chosen; existing Sunrise and contrast tests still pass.
- **Database suite (test first):** another business cannot read or change it; staff without `org.manage` cannot; bad names and colours are refused; the change is audited; anon has nothing.
- **Action:** permission, validation, back to Sunrise.
- **Browser:** no flash on first load; switching business; phone at 360 px; "same as device" dark; axe on Home, rota, finance, a report, spa diary, allergens and Settings.

## 11. Build steps

| Step | Size |
|---|---|
| 1. Colour function and its tests | Medium |
| 2. Column, check, grant, database suite | Small |
| 3. Server-side style in the workspace layout, browser bar colour | Small |
| 4. Fix the exceptions in section 5 and the three palette points in section 3 | Small |
| 5. Settings tab: palettes, own colours, preview, back to Sunrise | Medium |
| 6. Browser checks for all palettes, help text, docs, changelog | Medium |

No new vendor, spend or personal data.

## 12. What was checked for this design

- 3,638 colour pairs across 17 palettes, light and dark: none below AA.
- axe (WCAG 2.2 AA) on Home, rota, finance and one report for all 17 in light and dark, and phone Home: 0 violations.
- **Built version, 29/12/2026:** 440 page loads (Sunrise, 17 palettes, two awkward own colours; light and dark; Home, rota, finance, a report, spa diary, allergens, Settings; three of them at 360 px): 0 axe violations, no sideways scrolling. Hover, menus and dialogs in four palettes.
- **Not checked in a browser:** the kiosk, emails and exports (read in code only).
