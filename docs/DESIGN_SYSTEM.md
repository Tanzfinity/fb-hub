# Design System

_Last updated: 01/12/2026 · Status: **provisional**_

> **Reference status:** The brief names glowsince.com as the primary visual reference. It could not be reviewed in Phase 0 because this development environment's network policy blocks the site. The direction below is an **original** proposal built from the brief's stated qualities — *premium, clean, modern, elegant, intuitive* — and must be reconciled with the reference once it can be reviewed (owner to allow the host, or share screenshots). No Glowsince assets, copy or layouts are used.

## 1. Principles

1. **Calm over busy.** Generous whitespace, few colours, one primary action per screen.
2. **Readable at a glance in a kitchen.** Large touch targets (≥ 44 px, 48 px on employee flows), high contrast, short labels.
3. **Status is never colour-only.** Every state pairs colour with an icon and words.
4. **Two densities.** *Comfortable* for employees on phones; *Compact* for managers on desktop tables.
5. **Premium through restraint.** Refined type, soft surfaces, subtle motion — not gradients and decoration.

## 2. Colour tokens

Defined as CSS variables (HSL for shadcn/ui compatibility) in `src/styles/tokens.css`, with a dark theme. Values are a starting point; all text/background pairs must pass **WCAG 2.2 AA** (4.5:1 body, 3:1 large text & UI).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | `#FAF8F5` warm off-white | `#141312` | App canvas |
| `--surface` | `#FFFFFF` | `#1C1B19` | Cards, sheets |
| `--surface-muted` | `#F2EFEA` | `#24221F` | Secondary panels, table stripes |
| `--border` | `#E6E1D9` | `#34312C` | Hairlines |
| `--foreground` | `#1D1B18` ink | `#F3F0EA` | Primary text |
| `--muted-foreground` | `#6B655C` | `#A8A196` | Secondary text |
| `--primary` | `#24463A` deep evergreen | `#7FB89F` | Primary actions, focus, brand |
| `--primary-foreground` | `#FFFFFF` | `#0F1F19` | Text on primary |
| `--accent` | `#B4813F` warm brass | `#D6A866` | Highlights, selected nav, sparing use |
| `--success` | `#2E7D4F` | `#5CC28A` | Completed, in range |
| `--warning` | `#A86200` | `#F0B254` | Due soon, needs review |
| `--danger` | `#B3261E` | `#F2867E` | Overdue, out of range, destructive |
| `--info` | `#2F5D8A` | `#86B4E0` | Neutral notices |

Chart palette (max 6 series): evergreen, brass, slate blue, terracotta `#B5583A`, sage `#8BA888`, plum `#6E4B6B`. Charts are secondary to the action-first UI.

## 3. Typography

Free Google Fonts (self-hosted via `next/font`, no runtime cost):

- **Display:** *Fraunces* (soft serif, optical sizing) — marketing headings and page titles only, weights 400–600.
- **UI/body:** *Inter* — everything else, weights 400/500/600; tabular numerals for temperatures, times and tables.

| Token | Size / line height | Use |
|---|---|---|
| `display-xl` | 56/60, -1.5% tracking | Marketing hero |
| `display-l` | 40/46 | Marketing sections |
| `h1` | 28/34 | Page title |
| `h2` | 22/28 | Section |
| `h3` | 18/24 | Card title |
| `body` | 16/24 | Default (never smaller on employee flows) |
| `body-sm` | 14/20 | Manager tables, meta |
| `caption` | 12/16 | Labels, timestamps |

## 4. Spacing, radius, elevation

- **Spacing scale (px):** 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96. Page gutter 16 (mobile) / 32 (desktop). Max content width 1200.
- **Radius:** `sm` 8 (inputs, chips) · `md` 12 (buttons, small cards) · `lg` 16 (cards, sheets) · `xl` 24 (marketing panels) · `full` (avatars, pills).
- **Shadows:** soft and low. `shadow-sm: 0 1px 2px rgb(29 27 24 / 0.06)`; `shadow-md: 0 4px 16px rgb(29 27 24 / 0.08)`; `shadow-lg: 0 12px 32px rgb(29 27 24 / 0.10)`. Dark theme uses borders rather than shadows.
- **Motion:** 150–200 ms ease-out; respects `prefers-reduced-motion`.

## 5. Components (built on shadcn/ui, themed)

| Component | Notes |
|---|---|
| Button | Variants: primary, secondary (outline), ghost, destructive. Sizes sm/md/lg; employee flows default to lg. One primary per view. |
| Card | Surface + `lg` radius + `shadow-sm`; header, body, footer slots. |
| Navigation | Desktop: left sidebar (collapsible) grouped *Today · Operations · People · Knowledge · Settings*. Mobile: bottom tab bar (max 5: Today, Tasks, Knowledge, Handover, More). Employees see only what their permissions and enabled modules allow. |
| Location switcher | Top bar; remembers last location. |
| Tables | Compact density, sticky header, row actions in a menu, empty/loading states, responsive collapse to cards on mobile. |
| Forms | Label above field, helper text, inline Zod errors, required marker, large inputs on mobile, numeric keypad for temperatures. |
| Status badge | Icon + label + colour: Completed, Due, Overdue, Out of range, Awaiting approval, Draft, Published. |
| Action item | Severity bar, title, context (site · due time), primary "Fix" button deep-linking to the task. |
| Checklist runner | One item per row, big tap targets, photo capture, out-of-range prompts corrective action, sticky progress bar, offline indicator. |
| Notifications | Toasts for confirmations (auto-dismiss), inline banners for persistent issues, bell inbox for in-app notifications. |
| Empty states | Short sentence + one action + optional illustration (simple line icons; no stock imagery). |
| Loading | Skeletons matching layout; never spinners over full pages. |
| Errors | Plain English, what happened + what to do, retry button; never raw error codes to employees. |
| Offline banner | "You're offline. Your work is saved on this device and will sync automatically." |

**Icons:** Lucide (MIT, already used by shadcn/ui), 1.5 px stroke, 20/24 px.

## 6. Writing style

British English (organisation, colour, licence, prioritise). DD/MM/YYYY, 24-hour times (`14:30`), °C, £. Sentence case. Verbs on buttons ("Complete check", "Publish version"). Avoid jargon for employees ("procedure" may read better than "SOP" in employee views — to validate).

## 7. Accessibility

WCAG 2.2 AA target: keyboard navigation, visible focus ring (`--primary`, 2 px offset), semantic HTML, labelled form controls, ARIA live regions for sync status and toasts, 200% zoom without loss, no information by colour alone.

## 8. Reference review: glowsince.com (01/12/2026)

Reviewed with a headless browser (desktop 1440 px and iPhone 13) once the host was allowed. Principles observed — **to be applied as inspiration only, never copied** (no assets, copy, logo, layouts or exact colours):

| Principle | Observed | Proposed F&B Hub interpretation |
|---|---|---|
| Mood | Calm, private, premium; deep ink hero, airy light sections | Keep the warm light canvas for the app (kitchen legibility); use a **deep ink/evergreen hero** on the marketing site |
| Headlines | Very large, **light-weight (300) sans**, tight negative tracking; one word set in an **italic serif accent colour** | Use Inter 300–400 at display sizes with −2% tracking; reserve Fraunces *italic* for a single accent word per headline (e.g. "Every shift, run to *your* standard.") |
| Eyebrows | Small uppercase label with wide letter-spacing in an accent colour | Adopt for marketing sections and page intros |
| Buttons | **Pill-shaped** (fully rounded), soft glow/shadow on primary, outlined secondary | Move buttons to `radius-full`; keep 48 px+ height on employee screens |
| Colour | Cool ink (#10191E-ish) and slate text, teal primary, soft lime highlight | Keep our own evergreen + brass identity, shift text to a slightly cooler ink; add a soft highlight tint for accents. Not adopting their teal/lime |
| Sections | Curved/wavy section transitions, generous vertical rhythm | Marketing site only; the app stays clean and flat |
| Body text | ~17 px, relaxed line height (~1.55), muted slate secondary text | Raise app body line height to 1.55 |

**Status:** proposal awaiting owner approval; would be implemented at the start of Phase 2 (small token and component changes, no structural rework).

## 9. Open items

- ~~Review glowsince.com~~ — done 01/12/2026, see §8; owner to approve the proposed adjustments.
- Create logo/wordmark (original; no paid assets).
- Validate the employee mobile flows with real staff in Phase 3.
