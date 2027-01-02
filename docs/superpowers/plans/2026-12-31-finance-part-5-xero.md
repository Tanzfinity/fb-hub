# Finance Part 5: Connecting to Xero. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Approved by the owner 31/12/2026, to be built on a side copy with a practice Xero. Nothing is bought or opened.

**Goal:** A business signs in to its own Xero once. Taventra Hub then reads its accounts each night, so a finished month in Taventra agrees with Xero, and approved bills can go to Xero as drafts without being typed twice.

**Architecture:** Xero feeds the tables that the spreadsheet import already fills (`fin_imports`, `fin_import_rows`, `fin_account_map`), so profit, budgets, privacy and closing keep one set of rules. Connections use the existing framework (`integration_connections`, Vault, the off switch). One new Edge Function talks to Xero; the web app never holds a key. Xero sits behind a small `AccountsProvider` contract that QuickBooks and Sage will use later.

**Tech stack:** Next.js 16, Zod, Vitest, Supabase Postgres 17, Vault, one Edge Function, pg_cron. No new package.

**Drawings:** `2026-12-31-finance-part-5-drawings/` (1 connect and match; 2 check the figures; 3 a bill sent to Xero). Existing look: soft 3D cards, no 3D objects.

**Spec:** `docs/superpowers/specs/2026-12-26-finance-commercial-design.md` §5 and §7.

> **Being built again from 01/01/2027.** Read [the rebuild notes](2027-01-01-finance-part-5-rebuild-notes.md) first: faults the reviews of the lost first build found, and the rule that every commit is pushed at once.

## What is already there, and what is missing

| Found by reading the code | What this plan does |
|---|---|
| The import keeps one set of accounts that count per property and month, with matches, versions and locked months | Xero writes through the same path. Nothing is matched twice |
| The connection framework stores one fixed secret per connection | Xero's key changes at every use, so it needs its own safe exchange (Task 1) |
| The framework's worker is written but not on the live system, and only practice systems can run | Finance gets its own small function; HR partners and tills stay as they are |
| Connections belong to a business or a property | A Xero organisation is a **company**. One company can own several properties, one business can have several companies |
| Bills, payments and bank balances are typed | Each company chooses where its bills are kept, so none is counted twice |

## Choices each business makes

| Choice | Starts as |
|---|---|
| Which Xero organisation belongs to which company | Asked after signing in |
| How Xero splits figures: by property and by department (Xero allows two active tracking categories) | "Not split": whole company |
| New figures for an open month | A person checks and presses "Use these figures" |
| Where bills are kept: in Taventra, or in Xero | In Taventra |
| Send approved bills to Xero as drafts | Off |
| Read bank balances from Xero | Off |

## Who can do what

| | Needs |
|---|---|
| Connect, disconnect, choose the split | `finance.manage` **and** `integrations.manage`, every property, two-step sign-in |
| Match accounts, use the figures | `finance.manage` and pay access, as the import today: accounts can hold wages |
| Send a bill | Happens by itself after approval, if switched on. "Send again": `finance.bills` |
| See that a bill is in Xero | Anyone who can see the bill |

Nothing reaches Xero that a person has not approved in Taventra. In Xero it is a **draft**: somebody there still approves it.

## Left out on purpose

- **Sending sales to Xero.** Tills and hotel systems often post there already, and sales would double. Later, as its own choice.
- **Paying anybody, bank feeds, VAT returns, payroll journals.** Xero does these.
- **Pay details.** No person's pay is read or sent. Wages arrive as account totals only.
- **Xero's full ledger (Journals).** It needs Xero's Advanced level and a security assessment [V-m]; reports are enough.
- **AI.** Xero bans training on its data [S]. Whether answering a question with it is allowed is not settled, so no figure that came from Xero reaches the Manager Assistant.
- **QuickBooks and Sage.** Same screens and tables, each with its own short plan after Xero works, because their rules must be checked first.

## Facts this plan relies on

Checked 31/12/2026. [V-m] = Xero's own documentation read through a mirror; [S] = search summary of Xero's page, some about a year old; [A] = assumption. Xero's site could not be opened from this session.

| Fact | Evidence |
|---|---|
| Starter: free, 5 connected organisations. Core: 35 Australian dollars a month, 50. Plus: 245, 1,000, after certification | [S] developer.xero.com/pricing |
| 60 calls a minute and 5 at once per organisation; 1,000 a day on Starter, 5,000 on Core | [V-m] guides/oauth2/limits |
| One Xero organisation accepts at most five uncertified apps | [V-m] guides/oauth2/limits |
| Access lasts 30 minutes; the renewal key 60 days and changes at each use, with 30 minutes' grace | [V-m] guides/oauth2/auth-flow |
| New apps must ask for narrow permissions | [V-m] guides/oauth2/scopes |
| Repeat protection lasts only 6 minutes, and Xero accepts two bills with the same number | [V-m] best-practices/data-integrity |
| A free demo company resets after 28 days | [V-m] development-accounts |
| A security incident must be reported to Xero within 24 hours | [S] developer platform terms |
| Keeping data after a disconnect; commercial use of Starter | **Not found** |

## Global Constraints

- British English, whole pence, DD/MM/YYYY, Europe/London. Missing is never £0. Pounds only: an organisation in another currency is refused with the reason.
- Keys live in Vault, are read only by the Edge Function, and never appear in logs, errors, the audit log or the browser. The app's own Xero id and secret are Supabase function secrets the owner saves; never in chat or code.
- Scopes: `offline_access`, `accounting.settings.read`, `accounting.reports.profitandloss.read`; with bank balances on `accounting.reports.balancesheet.read`; with bills in Xero `accounting.invoices.read`, `accounting.contacts.read`; with sending on `accounting.invoices`, `accounting.contacts`, `accounting.attachments`. A new choice asks for its own permission then, not before.
- Locked months never change. If Xero differs from a locked month, the screen says by how much and offers nothing but the existing "Open the month again".
- The off switch works at three levels: whole platform, provider, one business. Off means no call at all.
- Every new `private.fin_*` table: RLS, no grants, the `aa_shared_demo` trigger, `organisation_id`. Demos can only use the practice Xero.

## Review Focus

1. The same bill reaches Xero twice: a time-out after Xero saved it, two workers, or "Send again".
2. Two renewals of the key at the same moment, which would cut the business off.
3. A business signs in to the wrong Xero organisation, or one already joined to another company or business.
4. A month in which some accounts are split by property and some are not: the total must still equal Xero.
5. Somebody without pay access working out wages from an account list, an error message or a difference.

## Stages

| Stage | Tasks | The owner sees |
|---|---|---|
| 5A | 1–3 | Sign in to a practice Xero, choose the organisation, disconnect |
| 5B | 4–6 | Figures read each night, matched, checked, and agreeing with Xero |
| 5C | 7–8 | Approved bills in Xero as drafts; "Paid in Xero" coming back |
| 5D | 9–10 | Example month, help, reviews, then a trial with Xero's own demo company |

An independent review and pictures end each stage. At most 4 agents work at once.

---

### Task 1: Connections and keys

**Files:** Create `supabase/migrations/20270211100010_fin_links.sql`, `supabase/tests/fin_links_test.sql`.

**Produces:**
- `private.fin_links` (`organisation_id`, `company_id`, `connection_id`, `provider` in `xero, mock_xero`, `external_id`, `external_name`, `status` in `connected, sign_in_again, disconnected`, `can_send`, `reads_bank`, `bills_in` in `taventra, provider`, `use_figures` in `ask, open_months`, `key_expires_at`, `renewing_until`); one live link per company, one live link per `(provider, external_id)` across the platform.
- `private.fin_link_starts` (`state_hash`, `organisation_id`, `company_id`, `user_id`, `expires_at` 10 minutes, `used_at`).
- For the app: `fin_link_start(p_org, p_company, p_provider) → text`; `fin_link_choose(p_org, p_start, p_external_id)`; `fin_links(p_org) → jsonb`; `fin_link_options(p_org, p_link, p_seen, p_options jsonb)`; `fin_link_end(p_org, p_link)`.
- For the function only (service role): `fin_link_exchange(p_state, p_user)`; `fin_link_take_key(p_link, p_worker) → (key, must_renew)`, which gives the renewal to one worker for 60 seconds; `fin_link_keep_key(p_link, p_worker, p_key, p_expires_at)`.

- [x] Failing suite: L1 another business, another property's manager, no pay access, no two-step, module off, `anon`; L2 a start works once, for the person who started it, for 10 minutes; L3 an organisation already joined elsewhere is refused without saying where; L4 two workers ask to renew at once: one gets it, the other waits; L5 a kept key replaces the old one in Vault and no other place holds it; L6 ending a link deletes its keys and keeps past figures; L7 a demo can use only `mock_xero`; L8 the audit log has who and when, never a key.
- [x] Fail, write, pass. Commit.

### Task 2: The provider contract and Xero's calls

**Files:** Create `src/core/integrations/accounts/provider.ts`, `accounts/xero.ts`, `accounts/mock-xero.ts`, `accounts/xero.test.ts`, `accounts/fixtures/*.json`. Modify `types.ts` (`Transport` also takes `PUT` and `DELETE`, and returns headers).

**Produces:**
```ts
interface AccountsProvider {
  key: "xero" | "mock_xero";
  signInUrl(state: string, scopes: string[]): string;
  exchange(code: string): Promise<Keys>;
  renew(keys: Keys): Promise<Keys>;
  organisations(keys: Keys): Promise<{ id: string; name: string; currency: string; lockedTo: string | null }[]>;
  splits(keys: Keys, org: string): Promise<{ id: string; name: string; options: { id: string; name: string }[] }[]>;
  profitAndLoss(keys: Keys, org: string, month: string, split?: SplitChoice): Promise<AccountAmount[]>;
  bankBalances(keys: Keys, org: string, day: string): Promise<BankBalance[]>;
  bills(keys: Keys, org: string, since: string | null): Promise<BillState[]>;
  findBill(keys: Keys, org: string, bill: DraftBill): Promise<string | null>;
  sendBill(keys: Keys, org: string, bill: DraftBill): Promise<{ id: string }>;
  disconnect(keys: Keys, org: string): Promise<void>;
}
```
Amounts are `bigint` pence read from the text of the number, never through a floating-point value.

- [x] Vitest: X1 a sign-in address asks only for the chosen scopes; X2 a profit and loss with sections, sub-totals and a negative line gives each account once and adds up to Xero's own net profit; X3 `429` waits for `Retry-After` and gives up tidily when the day's allowance is spent; X4 `401` renews once, then "sign in again"; X5 an unknown answer shape is an error naming the part, never £0; X6 no key or amount in any error; X7 pennies such as 1,234.565 are refused, not rounded.
- [x] Fixtures are written from Xero's documentation and say so. Task 10 replaces them with answers from Xero's demo company. Commit.

### Task 3: Sign in, choose, disconnect

**Files:** Create `supabase/functions/fin-accounts/index.ts`, `src/app/api/finance/accounts/return/route.ts`, `src/app/app/[orgSlug]/finance/setup/accounts/page.tsx`, `src/modules/finance/link-actions.ts` and `.test.ts`, `components/link-card.tsx`. Modify messages, `menu-map.ts`.

**Flow:** Connect → Xero's own sign-in page, same tab → the return address checks that the same person is signed in and hands the code to the Edge Function → choose the organisation → done. The code is used once and never stored.

- [x] Vitest: R1 the return address refuses a wrong, used, old or other person's state; R2 it only ever returns to this app's own page; R3 "Cancel" in Xero comes back with a plain message; R4 the function refuses anybody without a valid session or the cron key.
- [ ] Build drawing 1, left. Disconnect tells Xero as well; if Xero cannot be reached, our keys go anyway and the screen says to remove Taventra Hub inside Xero. A disconnection made inside Xero shows "Sign in again" and puts one item in My work.
- [ ] Browser checks (360 and 1280 px, light, dark, axe 0) with the practice Xero. Commit. **Review; pictures to the owner.**

### Task 4: Read the accounts each night

**Files:** Create `…020_fin_link_reads.sql`, `supabase/tests/fin_link_reads_test.sql`, `src/modules/finance/link-read.ts` and `.test.ts`. Modify `fin_imports` (`source` in `file, link`, `link_id`), `fin-accounts/index.ts`.

**Produces:** `private.fin_link_reads` (`link_id`, `month`, `read_at`, `rows jsonb`, `own_pence`, `state` in `waiting, used, same, older`); `fin_link_claim`, `fin_link_save_read` (service role); `fin_link_waiting(p_org) → jsonb`; `fin_use_read(p_org, p_read, p_seen, p_matches, p_people) → jsonb`, which goes through the body of `fin_import`, moved to `private.fin_import_run`.

**Rules:**
- Nightly, after midnight in London, at a minute no other job uses: the open months, at most 14, oldest changed first. "Read now" at most once every 10 minutes.
- A split month is read per property. What is not split shows as "Whole company, not split" and is kept with the business, so all parts equal Xero's own net profit. If they do not, nothing is saved and the screen names the difference to people with pay access.
- A read never replaces a spreadsheet by itself, even with "open months": the first time, a person chooses.

- [x] Failing suite: D1 the same figures twice make one read; D2 a locked month is untouched and the difference is reported; D3 parts split and not split add up to the total; D4 an account renamed or re-coded in Xero keeps its match, because the key is Xero's id; D5 a new unmatched account shows as "Not matched" and stops the month from closing; D6 a spreadsheet and a read for one month never add up; D7 a person without pay access gets no rows, total or difference; D8 ending the link keeps the figures and says "No longer updated"; D9 `fin_import_test` and `fin_example_month_test` unchanged to the penny.
- [x] Commit.

### Task 5: Match and check

**Files:** Create `components/link-figures.tsx`. Modify `finance/import/page.tsx`, `import/match.ts`, `needs-you.ts`.

- [x] Suggestions come from the existing `match.ts`, helped by Xero's account type. A person confirms the first time; confirmed matches stay.
- [x] Build drawing 1, right, and drawing 2: this month in Taventra, in Xero, the difference, and why (not matched, not in Xero yet, changed since).
- [x] Vitest for the reasons, with the drawing's numbers. The Overview says "Accounts from Xero, read 31/12/2026 02:14" and turns to "Out of date" after 3 days. Browser checks. Commit.
- Done 02/01/2027, not live. Files: `link-compare.ts` (reasons, what may be used, where accounts came from), `link-figure-actions.ts`, `link-figure-load.ts`, `link-schemas.ts`, `components/link-split.tsx`, `link-months.tsx`, `link-month.tsx`, `link-figures.tsx`, `accounts-from.tsx`. Accounts are matched on the page of the month, not on the company's card: one place, and the comparison changes while you choose.

### Task 6: Bank balances and bills kept in Xero

**Files:** Create `…030_fin_link_cash.sql`, `supabase/tests/fin_link_cash_test.sql`. Modify the current versions of `private.fin_cash_moves` and `fin_save_bill`.

**Produces:** `fin_bank_accounts.link_id, external_id`; `private.fin_link_bills` (`link_id`, `external_id`, `supplier_name`, `number`, `bill_date`, `due_date`, `owed_pence`, `status`), open bills only.

- [x] Failing suite: C1 a balance read from Xero counts like a typed one and says where it came from; C2 a later typed balance wins for its day; C3 with bills in Xero, their open bills are in the cash flow once and no new bill can be typed for that company, with the reason; C4 changing the choice asks for a date and counts no bill on both sides; C5 the `finance.cash`, whole-business and pay rules of the cash flow stay as they are; C6 bills paid in Xero leave the list.
- [x] The label says "Balance in Xero", because the ledger can differ from the bank. Commit. **Review; pictures to the owner.**

### Task 7: Send approved bills as drafts

**Files:** Create `…040_fin_link_sends.sql`, `supabase/tests/fin_link_sends_test.sql`, `src/modules/finance/link-send.ts` and `.test.ts`. Modify `finance/costs/[bill]/page.tsx`.

**Produces:** `private.fin_link_sends` (`link_id`, `bill_id` unique with `link_id`, `external_id`, `state` in `waiting, sending, sent, needs_you, removed`, `reason`, `sent_figures jsonb`, `tries`); `fin_send_again(p_org, p_bill)`; `private.fin_link_tax` (our VAT to a tax type read from that organisation).

**Rules:**
- Sent: supplier name, number, dates, lines by matched account, VAT, property and department split, and the photo (10 files, 10 MB each). Never the note, who approved it or a person's name from Taventra.
- Goods bills go only when approved. If a business does not use approval, a person presses "Send to Xero" on each bill or on a ticked list.
- Wage and employer-cost bills are never sent by themselves.
- Before every try after the first, look in Xero for the same supplier, number, date and total. Found: join it, do not send.
- VAT must equal the bill to the penny. If Xero's rounding differs, use its rounding line up to 10p; above that, "Needs you".
- A change here after sending never overwrites Xero. The screen says what differs and links to the bill in Xero.

- [x] Failing suite: S1 not approved, voided, wages, another company: not sent; S2 two workers and one bill send once; S3 a time-out followed by a new try finds the first one; S4 a voided bill removes a draft in Xero but never an approved one, which says "Needs you"; S5 a date in Xero's locked period is "Needs you" before any call; S6 a supplier whose name is close to one in Xero asks once, then remembers; S7 credit notes go as credit notes; S8 switched off means nothing is queued, and switching on asks from which date.
- [x] Commit.

### Task 8: What happened in Xero comes back

- [x] Failing suite (same file): B1 a payment recorded in Xero becomes one payment in Taventra, method "Xero", once; B2 part payments; B3 a payment removed in Xero is reversed here with that reason; B4 a bill already marked paid here gets no second payment and shows "Paid here and in Xero"; B5 a draft deleted in Xero says so and can be sent again; B6 while bills are sent to Xero, "Mark as paid" asks "Is it recorded in Xero as well?".
- [x] Read with the nightly run, changed bills only. No webhooks: one read a night is enough and opens no public address. Build drawing 3. Browser checks. Commit. **Review; pictures to the owner.**

**Built on 02/01/2027, not live.** The rules are in `src/core/integrations/accounts/send.ts`, the round in `supabase/functions/_shared/fin-accounts/send.ts`, the screens in `src/modules/finance/sends.ts`, `send-actions.ts` and `components/bill-sending.tsx`, `bills-in-xero.tsx`, `link-send.tsx`. Pictures `5c-*.webp`. Different from the plan: the department split is not sent, because a connection knows one split and it is by property; equipment and building work is added in Xero by a person; wages are in no list to tick. The owner has still to see the pictures.

### Task 9: Example month, help and documents

- [x] Add a practice Xero to `docs/FINANCE_EXAMPLE_MONTH.md` by hand first; the suite must match. Add it to the Oakmere builder; the rebuild waits for the owner.
- [x] Help guides "Connect Xero", "Check your figures against Xero", "Bills in Xero"; CHANGELOG, DATABASE_SCHEMA, ARCHITECTURE, SECURITY (keys, 24-hour notice to Xero), ROADMAP and the shared checklist, ACTIVATION §9, `/integrations` stays "In development" until Task 10 passes.
- [ ] COMPLIANCE_CHECKLIST, privacy notice and sub-processors: each business tells Taventra to read and send its own Xero data; supplier names can be sole traders. A solicitor decides whether Xero is listed. (02/01/2027: drafted in `docs/legal/xero-wording-draft.md`; open until a solicitor has answered.)
- [x] A test that no Manager Assistant, briefing or search tool returns a figure from `fin_links`, `fin_link_reads` or an import whose source is `link`.
- [ ] All SQL suites on 17 and 16, format, lint, typecheck, tests, build; 14 months of 400 accounts saved in under 2 seconds locally.
- [ ] Two independent reviews: money (twice, splits, pennies) and access (keys, sign-in, pay). Each finding gets a test that failed first.

### Task 10: Trial with Xero's own demo company

Needs the owner first: a free Xero developer account, reading Xero's terms, and saving the app's id and secret in Supabase.

- [ ] Ask for each: the live database changes, putting the function live, its nightly schedule, allowing Xero's addresses for this workspace.
- [ ] Sign in, read three months, compare every account with Xero's own report on paper, send a bill with a photo, time out on purpose, pay it in Xero, disconnect from each side. Replace the fixtures with the real answers and run every test again.
- [ ] Present the results. A real business can connect only after "Before a real business" below.

## Finished when

1. For every month read, Taventra's parts add up to Xero's own net profit, or the screen says by how much and why they do not.
2. No bill, cost or payment is counted or sent twice.
3. Nothing is approved in Xero by Taventra, and nothing goes there that a person did not approve.
4. Losing the connection never changes a figure already checked.
5. Nobody learns a wage total through Xero that they could not see before.

## Costs

| Connected Xero organisations | Xero charges Taventra |
|---|---|
| Up to 5 | Nothing |
| 6 to 50 | 35 Australian dollars a month, card needed |
| Over 50 | 245 a month, after Xero certifies the app |

Prices are from a search summary and must be read on Xero's page before any card is given. Each business pays for its own Xero as it does today.

## Before a real business connects

- Hosting that allows commercial use, and the bigger database plan.
- Read Xero's terms in full: commercial use of the free level, how long data may be kept, who is responsible for it, AI, and whether an unregistered company can sign.
- An accountant confirms: figures split by property, the bank balance wording, VAT differences of up to 10p, credit notes.
- A solicitor confirms the privacy wording, and that showing a balance from the accounts is outside the rules on bank data.

## After Xero

| Package | What changes | What must be checked first |
|---|---|---|
| QuickBooks Online | New provider file, class and location instead of tracking categories | Intuit's app assessment, AI clause, UK VAT |
| Sage Accounting | New provider file | Report access and splits |
| Sage 50 | Nothing: it uses the spreadsheet | – |
