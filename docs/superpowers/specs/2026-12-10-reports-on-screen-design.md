# Reports on screen, explicit and with problems in red — design

Approved by the owner on 10/12/2026 (mockup `docs/design/mockups/reports-hub-and-report.html`).

## Why
The Reports hub's "Open" went to working pages (rota board, timesheets, people), only 4 of 9 cards
used the chosen period, and most reports were missing or buried in the Operations summary. Owner:
managers and anyone with access should open a report, read it on screen for the period they
choose, and download it; every report, written so anyone reading or printing it understands it;
anything outside its limits in red (app and downloads); correct values unchanged.

## Decisions (owner, 10/12/2026)
- One report screen for every report: `/reports/<key>` with period (this week, last week, this
  month, last month, custom) and property, figures and tables on screen, Print, and Download
  (Excel, CSV, PDF). The screen and the file are built by the same code, so they always match.
  Downloads are recorded in the export audit log as before.
- Every report reads on its own: header (business, property, departments, period written out,
  produced by and when), "What this report shows", key findings as sentences, columns with units,
  totals, "No records in this period", and "How to read this report" (glossary, what is excluded).
- Problems are red text, with the problem also written as a word (WCAG 1.4.1, black-and-white
  print). Excel: red font. PDF: red text. CSV cannot hold colour: the "Problem" column names it.
  Key findings count the problems. Correct values keep the normal colour.
- Red rules: checklists missed or late; clock-in more than 5 min late, missed clock-in, early
  leave, no clock-out; break more than 5 min over the rota's planned break; temperature outside
  range; delivery rejected; cleaning not done; tasks/issues/maintenance/corrective actions overdue
  or open past due; audit failed items or below pass mark; certificates expired or missing;
  labour over budget; waste or stocktake differences; sickness and unauthorised absence.
  The 5-minute grace is the default (a later setting).
- Reports hub full width, cards filling the screen, each card showing its problem count for the
  chosen period in red, or "No problems in this period" in normal text.
- Access unchanged: each report keeps its permission key and module; department and property
  limits come from RLS; Pay stays `pay.manage` + aal2.
- 24 reports (Operations 10, Food safety 6, People 3, Rota and time 3, Pay 2).

## Stages
1. Shared report model (explanations, totals, red cells) in all formats; report screen and
   download route; the existing 9 reports moved onto it with their red rules; full-width hub.
2. The other 15 reports in batches. New report kinds need `log_export` to accept them: a small
   migration, applied to live only with the owner's permission.

## My calls
- Hub problem counts stream in per card (Suspense) so the page appears at once.
- Old download URLs keep working; the hub links to the new screen.
- Allergen chart and Certificates and skills show the current state (no period), and say so.
