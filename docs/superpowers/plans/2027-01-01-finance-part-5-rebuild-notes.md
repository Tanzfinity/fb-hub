# Finance Part 5 (Xero): notes for the rebuild

The first build (31/12/2026) passed its checks but was kept only on a cloud machine and was lost when the session moved. The owner approved building it again on 01/01/2027. The plan is unchanged: `2026-12-31-finance-part-5-xero.md`. This file holds what the first build and its independent reviews taught us. Every fault below gets a test from the start.

**Rule for everybody, agents included: commit in small steps and push each commit to `origin claude/finance-xero` at once. Nothing may exist only on the machine.** Pushing to this side branch publishes nothing. Never push to another branch, never force-push.

## Shape that worked

| Migration | Holds |
|---|---|
| `20270211100010_fin_links.sql` | `private.fin_links`, `fin_link_starts`; providers `xero` and `mock_xero` (both `enabled` false); one Vault key per company link, none for practice |
| `20270211100020_fin_link_reads.sql` | `fin_link_reads`; a read becomes an import whose source is `link` through the existing import path |
| `20270211100030_fin_link_cash.sql` | bank balances, `fin_link_bills`, cash flow |
| `20270211100040_fin_link_sends.sql` | `fin_link_sends`, `fin_link_tax`; drafts out, what happened in Xero back |
| `20270211100050_demo_finance_xero.sql` | the practice Xero of the example demo, only where the practice is switched on |
| `20270201100060_integrations_shared_demo.sql` | already live, already in this branch |

Each with a rollback in `docs/rollback/` that gives back functions, grants, columns, constraints and triggers exactly, and a suite: `fin_links`, `fin_link_reads`, `fin_link_cash`, `fin_link_sends`, `fin_example_xero`, `fin_link_quiet`. Code: `src/core/integrations/accounts/` (`provider.ts` with a `BUILT` list that shows only what works, `xero.ts`, `send.ts`), `supabase/functions/fin-accounts` and `_shared/fin-accounts`, `src/modules/finance/` (`link-send`, `link-waiting`, `bill-send-actions`, `components/bill-in-xero*`).

- Every new `private` table: RLS on, no grants, trigger `aa_shared_demo`. Kill switch, practice switch and provider switch are all checked, at send time too. A demo reaches only the practice; a real business never does.
- The function `fin-accounts` is not put live and its schedules are not created; the commands go in ACTIVATION §9. The send schedule must be written so that `cron_spread_test` can read it: `0,15,30,40,50 * * * *`.
- Facts about Xero: 60 calls a minute and 1,000 a day per organisation, access 30 minutes, refresh 60 days and rotating (30 minutes of grace), idempotency keys 6 minutes, granular permissions. No Xero figure goes to the Manager Assistant, a briefing or search.

## Connecting (5A)

- The sign-in state works once, only for its person and business; only its hash is kept; the return address is fixed; no open redirect.
- The off switch and "disconnect" are refused in the shared demo. `fin_links_switch` checks it itself.
- A "check now" has a limit of 20 a day and a refusal that says the real reason.
- Ending a link is possible with Finance switched off. Keys go on disconnecting, and when a person or business is deleted.

## Reading, matching, bank and bills kept in Xero (5B)

- Automatic use never writes over a property's own spreadsheet.
- After moving back from Xero, its bills no longer count. One Xero bill cancels one typed monthly cost, never several equal ones; a monthly cost that is matched is taken off gross for gross and net for net; an unmatched one is never taken off; a bill due next month still matches.
- A month with no accounts in Xero is "Missing", never £0.00, and a corrected month that has none can still be used. A bank balance that Xero does not send is "no balance", never £0, and never stays stuck.
- "Add your unpaid bills" clears after disconnecting. An undated payment keeps its first-seen day. The notice about unmatched accounts shows only when it matters.
- Supplier credit notes are not read yet: say so as a gap. With several companies the comparison says "Not like for like".
- One bill without a date is skipped and counted as a gap; it never fails the read.
- The accounts of a month are unpacked once: 14 months of 400 accounts in under 2 seconds (0.9 s in the first build).
- Nobody without pay access learns a wage total from figures, gaps, unmatched accounts or messages.

## Bills out (5C)

- Drafts only, only approved bills, from a start date the business chooses. Taventra Hub looks in Xero before every try, the first included; after a lost answer it only looks for 10 minutes, then "Needs you". HTTP 408 and 409 are not certain refusals. A bill edited here after an unanswered send is looked for as it went.
- Ask a person, never send, when a bill in Xero could be the same: same supplier with the number written differently ("INV-4821" and "4821"), another supplier name with the same number, date and total, or no number with the same supplier and day. This holds for matched, unmatched, pay and unknown accounts. Keep it as a table of cases in a test.
- A bill in Xero that is on a wage account, an unmatched one, or whose lines are unknown is never described to somebody without pay access (supplier, number, date, amount), in any read, and they can't join it or press "I have looked at it": SQL refuses. They see only that somebody who sees pay has to check. Known limit for SECURITY.md: the question itself tells them that a similar bill exists, never an amount.
- Pay words (one shared list) apply only to unmatched accounts; matching decides first. Hidden: PAYE, payrolls, gross pay, net pay, tronc, overtime, directors fees, holiday pay, salaried or casual staff, labour, tips. Not hidden: payment processing fees, repayments, payroll software, no claims bonus, employer branding.
- Photo pages are frozen when the bill is claimed; a page added later goes only after a new approval. A photo that can never go (over 10 MB, wrong kind) says "add it in Xero yourself" and can be closed.
- Between claim and start, every switch stops a bill: platform, provider, module, the business's own, sending off, ended, archived. Asked again between bills, before a second try (approval too), and before each photo and each removal.
- Voiding here removes only a draft nobody has touched in Xero (not one submitted or approved). Voided and then switched off or disconnected: say that the draft is still in Xero. Nothing waits for ever.
- Credit notes carry a short Taventra Hub mark in the line text, so that ours is known after a lost answer.

## What comes back (5C)

- **Work out every "Needs you" flag from the stored facts** (`private.fin_send_problems`: what Xero says, the payments here, the bill); never store it. "Looked at" holds only for exactly those facts. "I have looked at it" never deletes a stored payment.
- A payment found in Xero is recorded once. The same amount recorded on both sides is one payment; one that a person says is "not in Xero" is never paired. Nearest day pairs first.
- A payment made while approval was withdrawn is recorded once the bill fits again. Part payments of a joined bill on an unmatched or pay account are recorded only if somebody who sees pay joined it and the totals match; otherwise the message says why, and it must be true.
- **Paid in Xero with money still owed here is always flagged, judged on its own**, also beside an older problem that was looked at, with the amount and the likely reason (credit note, lowered draft, paid before recording began). Nothing is recorded by itself.
- "Payment removed in Xero" goes once the person has undone it. Messages name the right payment.
- Connecting again to the same organisation carries the history over, and bills already sent are still read with sending off. After disconnecting, the bill, the cash flow and the list to pay say since when nobody reads them.
- A bill joined to one typed in Xero counts once from that moment, and its earlier payments come back. "Mark as paid" works when sending is off. My work counts only what has a button.

## Finish (5D)

- Example month by hand first. In Xero: Oakmere Brasserie £3,770.96, Oakmere House £31,510.67, whole company -£22,712.10, net profit £12,569.53 (Taventra Hub £12,766.63; the difference is £185.00 of other costs and £12.10 on "Bank revaluations", not matched).
- Help guides "Connect Xero", "Check your figures against Xero", "Bills in Xero". Screens say "Taventra Hub", and "Taventra Hub never approves or pays anything in Xero."
- `docs/legal/xero-wording-draft.md` for the solicitor (photos go to Xero; suppliers can be sole traders); the published legal pages stay as they are.
- `hr_surveys_test` Y1b is unreliable: rolled-back rows of other suites leave holes, so rows move. Compare between people (same starting list, with and without holes), not with the order before. The live function is not at fault.
- Use a random sequence test for bills (approve, withdraw, change, send, join, pay in part, undo, retype, credit, void, sending off and on, disconnect, connect again, looked at): no bill twice, no payment twice or lost without a flag, no reader without pay access who can tell two pay bills apart.
