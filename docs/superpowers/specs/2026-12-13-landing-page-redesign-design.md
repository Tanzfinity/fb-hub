# Landing page redesign: design

Date: 13/12/2026
Status: awaiting owner approval
Approved mock-up: design canvas (claude.ai artifact 8hzKd9empeVmLyvWn9vv8T), board **LP9-C**, version 48, approved by the owner on 13/12/2026.

## 1. Intent

The public landing page (`/`) is the first thing a hospitality manager sees. The owner wants it light, bright and photo-led, in the same family as BrightHR's site but with Taventra's own colours, layout and words. Through rounds 4 to 6 the owner settled on a light-blue page with cut-out photos of smiling hospitality staff, floating app cards, a feature slideshow and gentle motion. This design turns board LP9-C into the real page.

Success: the live `/` page looks like LP9-C on desktop. On a phone it keeps the same order and colours in one column. Every link and button does what today's page already does.

## 2. Goals, non-goals, anti-goals

**Goals**
- Rebuild `/` to match LP9-C: section order, copy, colours, photos, shadows, slideshow and motion.
- Keep the Taventra logo exactly as it is.
- Pass WCAG 2.2 AA with 0 axe violations, at 360 px and on desktop, with no sideways scrolling.

**Non-goals**
- No change to sign-in, sign-up, the request-access page, the demo, Help, Legal or Integrations pages. Sign-in A is a separate piece of work.
- No database, server action, permission or Edge Function change.
- No new vendor, paid service or analytics.

**Anti-goals** (a failure even if it works)
- Copying BrightHR's text, photos or exact layout.
- Any made-up claim: ratings, customer counts, customer logos, quotes or testimonials.
- Removing the line that the product does not guarantee compliance.
- These phrases must not appear: "Your records are stored in London", "No card details needed", "carry across", "Plan the week".
- Coloured glows behind photos. The owner had all of these removed in v47.

## 3. Constraints

- **Stack and copy:**
  - Next.js 16 App Router, Tailwind 4 and the existing `landing.module.css` pattern.
  - All copy goes in `src/messages/en-GB.json`, in British English.
  - The page stays a server component. Only the slideshow (and the form, if §7 Q1 is answered "embed") is a client component.
- **Honesty:**
  - The Manager Assistant is labelled "Early access".
  - Marketing, Finance and Spa are labelled "On our roadmap".
  - The AI never makes employment, money, legal or safety decisions on its own; a person approves.
- **Functionality:** must not change without the owner's approval (owner, 12/12/2026). Every button keeps its current destination:
  - "Request access" → `/request-access`
  - "Try the live demo" → `/demo?start=1`
  - "Sign in" → `/sign-in`
  - "Integrations" → `/integrations`
  - "Help Centre" → `/help`
  - footer links → the existing `/legal/*` and `/help` pages
- **Accessibility:**
  - Moving content that starts by itself and lasts more than 5 seconds needs a pause control (WCAG 2.2.2).
  - All motion stops under `prefers-reduced-motion`.

## 4. Approaches considered

1. **Rebuild the page from new section components (recommended, chosen).** Add new components under `src/components/marketing/` (hero, slideshow, department rows, platform, AI, form band, marketing row, venue band, checks band, talk-to-us band, closing CTA, footer). Retire the components the new page no longer uses (`HeroPreview`, `feature-screens`, `ModuleTabs` and the navy section styles), together with their tests.
   - Clean and matches the mock-up one to one.
   - Costs a larger diff and rewriting the landing tests.
2. **Restyle the existing sections.** This keeps today's structure (navy hero, tablet and phone screens, module tabs), but LP9-C has a different order and different content, so most sections would be rewritten anyway with leftovers mixed in.
3. **Ship the canvas HTML as a static page.** Fast, but it bypasses `next-intl`, the design tokens and the component tests. That breaks CLAUDE.md rules, so it was rejected.

## 5. The design

The page runs top to bottom as on LP9-C.

1. **Header**
   - A thin top bar with Help Centre and Sign in.
   - The navigation: logo, "Features ▾", "Who it's for ▾", Integrations, Help, "Try the live demo" and "Request access".
   - "Features" opens a small menu linking to the page's own sections (slideshow, platform, AI).
   - "Who it's for" opens a menu linking to the department rows (front desk, kitchen, bar and stock, people, events).
   - On a phone the navigation folds into one menu button.
2. **Hero:** headline "Rotas, food safety and daily checks in one workspace", the kicker, the intro, the two buttons and three small proof points. The headline fades in once on load.
3. **Feature slideshow** ("Everything your shift runs on, in one place"):
   - 6 cards: Rota and time, Food safety, Daily checks, Approvals, Allergens and Reports. Each card has a cut-out photo and floating app cards.
   - Controls: previous and next buttons, dots, and a **pause/play button** (required by WCAG 2.2.2).
   - It moves on every 4.5 seconds and loops. It stops on hover and keyboard focus, and never moves by itself under reduced motion.
   - On a phone it shows one card at a time and can be swiped.
4. **Departments, part 1** ("Built for the way each department works"): Front desk and reception, then Kitchen and food safety. Each row has a photo on a blue circle with app cards, alternating left and right.
5. **The whole platform at a glance:**
   - Three white cards, one line per area, each with its status.
   - No status key in the corner; the owner removed it.
   - A card underneath, "More modules, ready when your venue is", with 11 pills naming modules the app has today.
6. **Departments, part 2:** Tills, bar and stock; People, rota and pay.
7. **AI section:**
   - Light blue, with the "Early access" chip and "AI that works alongside your managers".
   - The three steps (it recommends, it prepares, you decide), the people-stay-in-charge line, the Manager Assistant example panel and six white feature cards.
8. **Departments, part 3:** Events and functions.
9. **"See Taventra in action":** the request-access card (see §7 Q1).
10. **Marketing that fills your quiet days:** labelled "On our roadmap", with the line that roadmap items are plans.
11. **"Your whole venue, one sign-in away":** a blue curved band with a photo.
12. **"Checks built from published UK guidance":** keeps the does-not-guarantee-compliance line.
13. **"Talk to us about your venue":** a blue band with the steps and the request-access card.
14. **"Calmer shifts start here":** a navy closing CTA.
15. **Footer:** logo and four link columns. Every link goes to a real page or a section of this page.

**Look**
- Light blue `#DDEFF9` leads. Sections fade into each other with no hard line between white and light blue.
- The greys of the old page become light blue.
- Navy `#14263D` is for text. Primary blue is `#1F6BB8` and teal `#0E9F8E`. CTA buttons are `#0A7266` with white text.
- White cards have soft light-blue shadows. Teal buttons have a soft teal glow, and blue icons a soft blue glow.
- **No glow or coloured shadow behind any photo.**
- These colours become tokens scoped to the landing page in `landing.module.css`, not one-off values.

**Motion**
- Sections and headings rise gently into view once.
- Floating app cards drift slowly for the first 5 seconds and then stop, so they need no pause control.
- Buttons lift slightly on hover.
- Everything is off under reduced motion.

**Photos**
- The 11 cleaned cut-outs (WebP, about 36–300 KB each), saved under `public/marketing/people/`.
- Shown with `next/image` at sizes that fit their slots.
- Empty `alt`, because they are decorative and the text beside them carries the meaning.

**Copy notes**
- The slideshow note on the mock-up says "Names and figures shown are from our Oakmere demo workspace".
- Not all of those figures can be checked against the demo, so the built page will say **"Example names and figures."** (my call).

## 6. What is left to the builder

- Component boundaries inside `src/components/marketing/` and the CSS class names.
- Image sizes and `priority` loading for the first two slideshow photos.
- The exact breakpoints for the phone layout, within these rules: one column at 360 px, no sideways scroll, and tap targets of at least 44 px.

## 7. Questions for the owner

**Q1. Request-access form on the page.** The mock-up shows the form inside the page twice, with first name, last name, business, work email and phone. Today's real form, at `/request-access`, has business name, your name, email, phone and a message, and is protected by a hidden anti-spam field and a proof-of-work challenge. Putting a form on the landing page is a change of behaviour, so it needs your yes.

Options:
- **(a) Recommended: embed the real form**, unchanged, in both places. It uses the same fields as today (so "Your name", not first and last name) and the same anti-spam protection. Nothing changes on the server.
- **(b) Keep the card look but swap the fields for a single button** to `/request-access`. This adds nothing new.
- **(c) Add first and last name fields.** This changes the server action and the database, so it needs a separate plan.

**Q2. Phone layout.** The approved boards are desktop only. Do you want me to draw phone boards (360 px) on the canvas before building, or build the phone layout from §5 and show you screenshots?

## 8. Compliance notes

- The photos come from Unsplash. The Unsplash licence permits free commercial use without attribution [S].
- It gives no model release, and the people shown must not be presented as customers or as endorsing Taventra [A].
- Before launch, add a COMPLIANCE_CHECKLIST item with the licence evidence [V].
