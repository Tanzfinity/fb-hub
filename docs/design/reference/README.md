# Approved design reference (navy and turquoise)

These are the four boards the owner approved on 08/12/2026 as the master design for the signed-in app. The design spec is `docs/superpowers/specs/2026-12-08-navy-redesign-design.md` and the plan is `docs/superpowers/plans/2026-12-08-navy-redesign.md`. Do not edit these files: later stages are compared against them.

| File | Board | Size (rendered at 2×) |
|---|---|---|
| `desktop-light.png` | Desktop Overview, light | 1440 × 1000 |
| `desktop-dark.png` | Desktop Overview, dark | 1440 × 1000 |
| `phone-light.png` | Phone Overview, light | 390 × 900 |
| `phone-dark.png` | Phone Overview, dark | 390 × 900 |
| `boards/` | Board sources from the design canvas (claude.ai artifact D7hg4yzFJGo88RJ3xA3ZY7) | – |
| `logo-concept-owner.png` | The owner's Taventra Hub logo concept, as supplied (dark background with a glow) | 2172 × 724 |

Rendering details:
- The PNGs were rendered on 08/12/2026 from the board sources in headless Chromium at deviceScaleFactor 2.
- They use the canvas's own runtime and Plus Jakarta Sans loaded from Google Fonts.

## What the boards do not decide

- **Figures.** Every figure on the boards is a sample. This includes 92%, 12 arrivals, 138 covers, 8/10 on shift and the badge of 13. The app shows only real data, or "Not connected", "Unavailable" or "No data" (owner requirement 5).
- **Covers chart.** The covers chart on the desktop boards has an hourly axis. The app shows covers per day, which is what the data supports (owner requirement 6).
- **Logo.** The leaf mark and the "Taventra" wordmark on the boards are stand-ins.
  - The product name is Taventra Hub, and "Hub" is always shown.
  - The owner's concept (`logo-concept-owner.png`) is to be redrawn as a production SVG with a transparent background, in a later task.
  - The current app logo stays until then.
- **Operational Health.** The health ring and the area bars are the approved design only. The calculation is a separate proposal awaiting approval (`docs/superpowers/specs/2026-12-08-operational-health-score.md`). Until then the app shows "Not calculated yet".
- **Microphone.** The microphone on the phone Assistant card appears only where the browser can transcribe on the device. Otherwise the Assistant is text only (owner decision, option B).
