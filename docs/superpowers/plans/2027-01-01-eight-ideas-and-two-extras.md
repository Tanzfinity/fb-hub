# Eight small ideas and two extras

**Approved by the owner on 01/01/2027** ("Yes build all the ideas", "New-starter check-ins - Yes", "Right-to-work papers - Yes"). Built on side branches, joined on `claude/ideas-1`. Nothing goes live without the owner's yes.

**Limits:** the approved look stays (Sunrise, soft 3D cards, each business's own colours). No page takes more clicks. No function is taken away. Words are British English and plain. Every string is in `src/messages/en-GB.json`. WCAG 2.2 AA; 320, 360, 768 and 1280 px; light and dark.

| Stream | Branch | Work |
|---|---|---|
| A | `claude/ideas-a` | 1. Days of earlier months that nobody signed show in My work, on the Finance overview and on the Daily close page, with a link to the day. 9. Each business chooses how long new-starter check-ins are kept (today's time is the default). 10. A reminder before right-to-work papers that nobody checked are deleted. |
| B | `claude/ideas-b` | 3. One way to move between dates. 4. One way back on a computer. |
| C | `claude/ideas-c` | 5. One row of tabs for staff on a phone in food safety and stock. 6. The phone's bottom bar lights the right button. 7. Main buttons and Download look the same everywhere. |
| D | `claude/ideas-d` | 2. One word per action. 8. Clear messages for an owner, and no technical model names. |

**Decisions**
- 1: a day counts only where the daily close is switched on and the day is over; only people who may sign see it. No new notice on a phone or by email.
- 2: "Report an issue", "Record a temperature", "Shift handover". "Set-up" is the first-time guide, "Settings" is everything changed later. The two report pages get different names.
- 3: one shared part: previous, the date or period (opens the date box), next, and "Today" or "This week" when somewhere else.
- 4: on a computer the path at the top; on a phone the one back link. Never both, never none.
- 6: nothing lights when the page belongs to none of the buttons.
- 7: the main button of a page is the business's main colour; Download is the plain second button.
- 8: somebody who can change the access themselves is told where; anyone else is told to ask their manager.
- 9: 3 to 72 months, or the nearest limits the current rules allow. A hold still keeps everything.
- 10: in the Action Centre, for people who may see those papers, from 14 days before; it names no document details.

**Tests:** first the failing test for A (SQL suites: roles, other businesses, days, limits, holds) and for the pure logic of B, C and D (Vitest). The full set runs once on the joined branch, then an independent review and pictures for the owner.
