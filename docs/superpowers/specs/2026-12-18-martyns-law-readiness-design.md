# Martyn's Law readiness pack — design

Status: approved by the owner on 18/12/2026, standard tier only.

## Why

The Terrorism (Protection of Premises) Act 2025, known as Martyn's Law, will give qualifying UK premises new public protection duties. The duties are expected in spring 2027 at the earliest. Venues need a simple way to get ready: know their likely tier, have the four procedures, make staff aware of them, and practise. Most hospitality venues that qualify will be **standard tier**.

## Evidence

[V] = verified against an official page on 18/12/2026.

- [V] The GOV.UK factsheets (overarching and standard duty, updated 24/07/2026) say:
  - 200–799 people expected, staff included, means standard tier; 800 or more means enhanced tier.
  - Standard duty is to notify the SIA, and to have evacuation, invacuation, lockdown and communication procedures "so far as is reasonably practicable".
  - Workers must be made aware of the procedures and their role.
  - The Act requires no training, no physical changes and no equipment. It does not require written procedures.
  - Royal Assent was on 3 April 2025. The duties are not yet in force, and the implementation period is expected to be at least 24 months.
- The Act's own text and the SIA's guidance were not readable from this session. They are to be checked before launch.

## Goals

For each site with the Regulatory Intelligence module, a "Martyn's Law" page that:

1. **Capacity check.** The manager records the most people expected at once (staff included) and the reason. The page shows a likely tier:
   - below 200: likely not in scope;
   - 200–799: likely standard tier;
   - 800 or more: enhanced tier, which this pack does not cover; take specialist advice.

   It is always labelled as a guide, not legal advice. Events function-room capacities show as a hint only.
2. **Procedures.** One button creates four draft SOPs (evacuation, invacuation, lockdown, communication) from templates. They are published through the normal SOP approval, and acknowledgement is required.
3. **Staff awareness.** The page shows, per procedure, how many people at the site have acknowledged the current published version.
4. **Drills.** The same button creates four on-demand drill checklists (date, number of people taking part, how it went, what to improve). The manager sets how often drills are due: every 3, 6 or 12 months, default 6. The page shows the last completed drill per procedure. An overdue drill raises an Action Centre item (`mlaw_drill_due`).
5. **SIA notification log.** The manager records the date they told the SIA and the reason (became responsible, details changed, no longer responsible), with an optional short note. The app never contacts the SIA.
6. **Readiness list.** For example: procedures published 4/4, staff aware 12/18, last drill date, SIA notified. Wording rule: never "compliant", "complies" or "meets the law". Always "steps you have recorded".
7. **Status line:** "Not yet in force. Expected spring 2027 at the earliest; the date is not confirmed."
8. If the business has the Act as an obligation in Regulatory Intelligence, creating the pack links the SOPs and drill checklists to it as controls.

## Non-goals and anti-goals

- No enhanced tier features: no security plan, no physical measures, no designated senior individual.
- No training courses (training/LMS is out of scope).
- No contact with the SIA.
- Never claims compliance. Never gives legal advice.
- No new personal data: drills record a count of people, not names. The person who completes a checklist is recorded as for any checklist.

## Approaches

1. **Chosen: a small new area on top of the existing SOPs, checklists and Action Centre.** It adds one table per site plus a notification log. Least new code; staff already know these screens.
2. Its own procedure editor and drill log. Rejected: it duplicates SOP approval and acknowledgement, and the checklist runner.
3. Regulatory Intelligence obligation and controls only. Rejected: no capacity check, awareness count or drill cadence.

## Decisions

- **Module:** Regulatory Intelligence (`regulatory_intelligence`).
- **New permission `regulatory.protect`:** owner, admin, general manager and manager.
- **Creating the pack** needs `sops.edit` and `checklists.manage` as well. The pack's SOPs and checklists are created as the signed-in user through the existing paths, so the existing RLS checks them.
- **Templates:** short British English text based on the factsheet definitions. Each says "Adapt this to your venue".

## Left to the builder

The exact template wording, the page layout within the design system, and the help guide text.
