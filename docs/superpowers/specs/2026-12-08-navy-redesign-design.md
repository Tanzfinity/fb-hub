# Navy and turquoise redesign: design

**Status:** visual direction approved by the owner on 08/12/2026 (four boards). The implementation plan is `docs/superpowers/plans/2026-12-08-navy-redesign.md`.

**Master reference:** the design canvas "Taventra Hub navy redesign" (claude.ai artifact D7hg4yzFJGo88RJ3xA3ZY7), four boards:
- Desktop Overview, light (1440 × 1000)
- Desktop Overview, dark
- Phone Overview, light (390 × 900)
- Phone Overview, dark

The boards reproduce the owner's reference image. Where this document and the boards differ, the boards win, except for the eight requirements in section 2, which win over both.

## 1. Intent

One consistent look across the whole signed-in app: deep navy sidebar, turquoise for the active item and key actions, a soft mint page ground, white cards, Plus Jakarta Sans. Every existing page and workflow stays; only the look and the menu grouping change.

**Non-goals:**
- New features.
- New tables, migrations, server actions or services. The one exception is the health score, which waits for its own approval: `docs/superpowers/specs/2026-12-08-operational-health-score.md`.
- Changes to the public website, which keeps its approved navy look for now (owner, 08/12/2026).

**Anti-goals:**
- An invented figure anywhere.
- An invented or substituted logo.
- A page or workflow that becomes harder to reach.

## 2. Owner requirements (08/12/2026), binding

1. **Name.** The product name stays **Taventra Hub**. The logo may emphasise "Taventra", but "Hub" is always shown.
2. **Logo.** Use the owner's original Taventra Hub logo file: turquoise leaf mark, "Taventra" in white or navy, "Hub" in turquoise. The leaf drawn on the boards is a stand-in and is not shipped. Until the original file is in the repository, the current app logo stays unchanged. No new mark is drawn.
3. **Overview illustration.** The lake-and-hills illustration appears only in the Overview greeting. It is either a refined abstract illustration made for this product or a properly licensed image. There is no landscape imagery anywhere else.
4. **Assistant on phones.** On phones the Manager Assistant takes typed questions and, optionally, voice. Voice needs a separate decision: see section 6.
5. **No invented data.** If the PMS or another source is not connected or not available, the tile says "Not connected" or "Unavailable". It never shows an invented figure or a misleading 0.
6. **Covers.** The covers chart uses the granularity the data has. Today that is daily forecast covers from the rota demand forecast. There is no hourly chart.
7. **Scalable menu.** The menu takes new modules without losing any existing page (section 4).
8. **Every page.** The design system is applied to every module and route in the signed-in app (route inventory in the plan).

## 3. Tokens (from the boards)

| Role | Light | Dark |
|---|---|---|
| Page ground | #E8F7F3 | #0A1C2A |
| Sidebar | #102C40 | #06141F |
| Card | #FFFFFF | #112C40 |
| Text | #102C40 | #EAF4F2 |
| Muted text | #4F6676 | #A9C0CB |
| Lines | #E6EFED | #21425A |
| Soft fill | #EEF5F4 | #173B53 |
| Link and small turquoise text | #0B7A6C | #3FE3CC |
| Accent (active item, key action, ring) | #20D6BE with navy #102C40 text | #20D6BE with navy text |
| Good (fill / text) | #D7F6EC / #0B6B4F | #123F3A / #6FF0DA |
| Warning (fill / text) | #FFF1D6 / #B26A00 | #4A3714 / #FFD27A |
| Danger (fill / text) | #FDECEC / #C42B23 | #4A1F24 / #FFB3B6 |
| Neutral chip (fill / text) | #EEF2F4 / #102C40 | #1A3E58 / #CFE3EA |

Accessibility rules:
- Turquoise #20D6BE never carries white text, because the contrast is too low. Text on turquoise is always navy.
- Red, amber and green are used only for status, and always with a word.

**Shape:**
- Cards: 20 px radius.
- Buttons, chips and active menu items: full pill.
- Light card shadow `0 1px 2px rgba(16,44,64,.05), 0 10px 28px rgba(16,44,64,.08)`.
- Dark cards: a 1 px #1D3D55 edge in place of the shadow.

**Type:** Plus Jakarta Sans.
- Page title: 30 px (26 px on phones).
- Card title: 17–18 px.
- Body: 14–15 px.
- Small text: 12–13 px.
- Phone inputs: 16 px.

**Sidebar:** 262 px wide.

## 4. Menu (approved grouping)

- **Overview**
- **Briefing:** Today, Briefings, Manager Assistant
- **Operations:** Checklists, Handovers, Issues, Action Centre, SOPs
- **People:** Rota, Clock in, Timesheets, Team
- **F&B:** Allergens and recipes, Stock, Events and function sheets
- **Rooms:** Maintenance, plus room figures from the PMS when it is connected
- **Safety & Compliance:** Food safety, Audits
- **Tasks**, **Approvals** and **Reports**: single items
- At the foot: Properties, Settings, Help, then the signed-in person's name and role

How the menu scales:
- Groups appear only when they hold a page the person can open.
- A group with one page becomes a plain link.
- Each module declares its own group, so a new module adds one entry to the data, not to the layout.
- The menu area scrolls while the foot stays fixed.
- Between 768 and 1279 px the sidebar collapses to an icon rail, with group fly-outs.
- On phones the bottom bar has five fixed tabs: Overview, Briefing, Tasks, Approvals, More. **More** lists every page in the menu, grouped as above, with search.

## 5. Approaches considered

- **Restyle in place, keeping the token names (chosen).** The colours change through the existing CSS variables, so most of the 105 files that use tokens need no edit. Shared components are reshaped once, then each area is checked page by page. This is the lowest risk to working features.
- **A parallel "v2" component set, switched per page.** Rejected: it doubles the components to maintain and leaves pages mixed for weeks.
- **Rebuild every page from the boards.** Rejected: it would rewrite working forms and flows, which the owner's brief forbids.

## 6. Decisions still open

- **V1, Assistant voice.** Browser speech recognition is free, but in some browsers the audio is sent to the browser maker's servers for transcription [A — to verify per browser before any build]. Options:
  - (a) Text only now, and decide voice later.
  - (b) Voice only where the browser can transcribe on the device; otherwise the microphone button is hidden.
  - (c) Voice in any browser that offers it, with a notice in the privacy policy that audio may go to the browser maker.

  Recommendation: (b). In every case voice only fills the question box, the person sees the text before sending, and the assistant stays in Practice mode.
- **L1, Logo file.** The owner supplies the original as SVG (preferred) or a transparent PNG at least 1024 px wide. The image shared in chat has a dark background and a glow, so it cannot be used on light surfaces.
- **H1, Health score.** See its own spec.
- **P1, Public website.** It stays out of scope until the owner asks for it.
