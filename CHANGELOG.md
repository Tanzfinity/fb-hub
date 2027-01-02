# Changelog

All notable changes to this project are documented here. Dates are DD/MM/YYYY.

## Finance Part 5: the last check of access, keys, privacy and speed (02/01/2027, **not live**)

- A renewal of Xero's key whose answer is lost is asked for again at once, up to three times. One lost answer at night no longer makes a business sign in again.
- Disconnecting takes open questions about bills along, with the other bills in Xero that they show. What people wrote on the lines of such bills is no longer kept.
- A visitor of the shared example can't send its waiting bill by asking the function directly.
- "Bills and Xero", the cash flow and the list of months without the bills of Xero stay quick with thousands of bills when the database's statistics are out of date.
- My work, which every page asks, takes about a quarter of the time in a business with 3,000 bills in Xero.
- The Overview reads the year of its chart in parts. After a change that reaches every month, such as newly matched accounts, ten properties could take longer than the database's 8 seconds, and the page failed.
- A photo goes to Xero only when the file is the JPEG, PNG or PDF that it says it is.
- **Without Xero too** (`20270210100050`, on its own): the cash flow finds bills, payments and deliveries by their keys whatever the statistics say, and one bill opens at once in a business with thousands. The same answers.
- The cash flow opens although more months are out of date than one question can work out: they are worked out one after another.
- The first reading of a company with very many paid bills is stored. With 10,000 it took longer than the database's 8 seconds, and would have failed every night.
- Which months are without the bills of Xero is found in a fifth of a second for a large business; it took 3 seconds, twice on each page with a profit.
- The mark that stays of a supplier whose bill is only in Xero is one of that business only: no ready-made list of names fits it.
- The function has the package list that it needs, and passes Deno's type check.

## Finance Part 5: last review of the money (02/01/2027, **not live**)

- **A bill sent to Xero no longer drops out of the cash flow when the company starts to keep its bills there.** One that is still a draft in Xero, or that has a day before the change there, counted in neither place. It now counts here until it is among the bills read from Xero, and there after that.
- **A bill typed in both, with a day on each side of the change, is asked about** in the cash flow: it would count twice.
- **A payment that was taken back in Xero** is no longer counted as money that left the bank, should Xero still list it with a bill that is kept there.
- **A bill that was sent with its delivery no longer covers the next delivery of that supplier.** Once it was read from Xero as a bill kept there, one £100 bill took two £100 deliveries out of the cash flow. The same for an order.
- **The bills to pay and the purchases say so too:** bills that are kept in Xero are not among them.
- **Profit without the bills that are only in Xero says so.** While a company keeps its bills in Xero and a month's accounts from Xero are not used, those costs are in no figure here. The overview, the profit and loss, the key figures, the closing list and the downloads now say for which months costs are too low (`fin_link_left_out`). The month can still be closed without them.
- **For as long as it is true.** Also after a company keeps its bills in Taventra Hub again, disconnects or moves the first day in Xero on, until each bill is typed here or the accounts of the month are used; and for paid bills of more than six months back, which the nightly reading leaves out. The first reading now asks for all paid bills since the first day, not only for six months of them. `private.fin_link_left` keeps the day and total of such a bill and a mark of its supplier, without the name. A bill that was typed here as well is not asked for.
- **On every screen and file with that profit:** the gross profit and its download and the download of the key figures said nothing. The years and months that a page compares with are asked about too, and a budget page says it of the year before.
- **If it can't be checked, the page says so**, and so do the closing list, the downloads, the bills to pay and the purchases.
- **The practice Xero of an example business** gives its own bills when bills are kept there, and no longer those of another made-up café; bills that were sent are among them.

## Finance Part 5: the example, the guides and the go-live list for Xero (02/01/2027, **not live**)

- **Example month:** `docs/FINANCE_EXAMPLE_MONTH.md` has the same month in a practice Xero, worked out by hand: what matches, what differs and why, the bank, and a bill that is sent and paid. `fin_example_xero_test.sql` must give the same pounds.
- **Oakmere** gets a practice Xero when it is built with the practice switched on: three months in use, one to look at, bank balances, and a bill in each state. With the practice off it has none. Its other Finance figures stay, except: stock is no longer marked as an estimate in the three months, the balances are read instead of typed, and one bill is paid in the practice Xero, so it is no longer owed. Nothing was rebuilt.
- **Help:** "Connect Xero", "Check your figures against Xero" and "Bills in Xero", and how the cash flow reads bank balances.
- **Not for AI:** the Manager Assistant no longer hears "Sign in to Xero again" or how many bills need somebody in Xero. People still see both in My work.
- **Documents:** one go-live list with the undo of each step (ACTIVATION.md §9), what to do after an incident (SECURITY.md §1bh), and draft wording for a solicitor (`docs/legal/xero-wording-draft.md`). The public legal pages are unchanged.
- Migration `20270211100050`. Rollback: `docs/rollback/2027-02-11-demo-finance-xero.sql`. Xero itself has not been tried.

## Finance Part 5: approved bills go to Xero as drafts, and what happens there comes back (02/01/2027, **not live**)

- **Settings → Xero → Send approved bills to Xero**, for each company, from a day that a person chooses. Off at first. A bill goes once it is approved, as a **draft**; Taventra Hub never approves or pays anything in Xero. It can't be on while the bills of that company are entered in Xero.
- A business without approval, and bills from before the day, go only when a person presses "Send to Xero" on the bill or on a ticked list. Wages and what comes with them never go by themselves and are in no list: only somebody who sees pay can send one, from its own page.
- **What goes:** supplier, number, dates, the amount without VAT and the VAT on the matched account, the part of the business, and the photos (ten for each bill, 10 MB each). Never the note, who approved it or a person's name.
- **To the penny or not at all.** A rounding line of up to 10p is used where Xero works out the VAT differently. Anything that can't go exactly says why in a sentence and waits for a person.
- **Never twice:** each bill carries a mark of our own, and after a lost answer the bill is looked for before anything else. If it can't be found after ten minutes, a person decides. One that somebody typed in Xero already is joined when supplier, number, day and total are the same; one that is only similar is asked about.
- **"This bill in Xero"** on the page of a bill, and **"Bills and Xero"** under Bills: draft, approved, paid, or what needs somebody. "Open in Xero" opens the bill there. What needs a person is in My work as well.
- **A payment recorded in Xero** becomes one payment here, "Recorded in Xero", also in parts. One that was marked as paid here already counts once: "Paid here and in Xero". Removed there, it is taken back here with that reason. "Mark as paid" asks "Is it recorded in Xero as well?" for a bill that is there.
- **Where the two disagree** both sides are shown and a person puts one right or says "I have looked at it". A bill voided here takes its draft in Xero away, but never one that was approved, paid or changed there.
- After disconnecting, the bill, the list to pay and the cash flow say since when nobody reads these bills.
- **After an independent review:** credit notes are asked for in the way Xero documents, and one bill there that can't be read no longer stops the others. A bill in another currency is never joined or counted as pounds. After connecting another organisation, a bill that may be at the first one waits for a person. With hundreds of bills the last 150 calls of Xero's day are kept for the night, and the list says that it can take a few days. `scripts/db-local/xero-walk.mjs` tries all of this against a Xero that loses answers.
- Migration `20270211100040`. Rollback: `docs/rollback/2027-02-11-fin-link-sends.sql`. Xero itself has not been tried.

## Finance Part 5: match the accounts and check the figures from Xero (02/01/2027, **not live**)

- **Set-up → Xero:** for each company, choose how Xero splits its accounts: by property (a tracking category), everything at one property, or the whole company. "Read now" reads the last 14 months, at most once every 10 minutes and 10 times a day.
- **Set-up → Accounts:** each month that was read, and what there is to do. A month opens beside Taventra Hub's own figures: each line here, in Xero, the difference and why, such as accounts that are not matched, not in Xero yet, or changed since. All places together are Xero's own net profit.
- Accounts get a suggested line from their name and place in Xero. Nothing counts until a person presses "Use these figures"; confirmed matches stay.
- An amount that is not there says "Missing", never £0.00. With several companies, the business and one Xero are "Not like for like" and no difference is worked out.
- A closed month never changes: the page says so and leads to opening it again. A month closed on Taventra Hub's own figures is not called different.
- The Overview and the profit and loss say when the accounts were read, "Out of date" after 3 days and "No longer updated" after disconnecting. "Needs you" lists new figures and accounts that are not matched.
- Without access to pay a person sees only when Xero was last read.
- A month in use with accounts left out says "In use, part left out" and how much. A month or company whose figures can't be used says why in a sentence, and "Needs you" lists the company. A cost that no company is said to pay is named on the Overview and when closing the month.
- "Read now" says both limits: every 10 minutes and 10 times a day. Its pages may run for 120 seconds (`maxDuration`), because reading takes up to 90.
- The list of accounts says for each month, also one that was replaced, whether it came from Xero or from a spreadsheet.
- A month opens at the place that is different, not at one where nothing changed.
- Fixed: what a split leaves with the whole company no longer makes the Overview hide the properties.
- Put right: with a split in use, the Finance overview asked for budgeted costs of the business and then refused "Nothing was spent" (migration `20270211100025_fin_link_asked.sql`, suite 6/6).

- After an independent review of the whole stage:
  - Switched-off connections say so and no longer offer "Read now". A lost connection is in "Needs you" as "Xero needs a new sign-in".
  - The next step is named after connecting. The question before disconnecting says that months in use keep their figures.
  - A month that changed in Xero since it was used isn't called ready to close, and is not asked for in "Needs you".
  - Somebody whose page is old, because another person changed the same thing, gets "Show it as it is now" instead of the same refusal at every try.
  - A month that isn't over says "Not over yet" and no longer asks to be checked.
  - A closed month whose accounts were split later, or that was closed on another company's accounts, no longer shows its whole profit as a difference.
  - The downloaded profit and loss and the key figures say that the figures came from Xero, and when they were read.
  - The pages of Finance stay when the figures from Xero don't load.

## Finance Part 5: bank balances and bills kept in Xero (02/01/2027, **not live**)

- **Set-up → Xero → Bank balances and bills**, for each company: whether the cash flow reads its bank balances from Xero, and whether its bills are entered in Taventra Hub or in Xero, and from which day.
- **Bank:** the balance at the end of the day before, labelled "Balance in Xero", because the books can differ from the bank. A balance that somebody types wins for its day. Credit cards are left out. An account without a balance in Xero, or in another currency, has none: never £0.
- **No account that was typed in is closed by a reading.** One with exactly the same name as in Xero is joined. About the others a person says once "It is this account in Xero", "It is not in Xero" or "It is not used any more", in one small form on the same card. Until then there is no forecast, because the same money could count twice. An account that isn't in Xero goes on counting with its last typed balance, and its age is said.
- **Bills:** unpaid bills in Xero are in the cash flow on their due day, and a part payment since the balance counts once. From the chosen day a bill of that company can't be typed in, and the form says why. No bill counts on both sides of that day.
- **One cost, counted once:** an order here with the same supplier and price as a bill in Xero, a delivery in Stock with a bill of that supplier and kind of goods, and a monthly cost with the same price give way to the bill. What doesn't match is named in the forecast, because it may count twice.
- A bill on a wages account is never in the forecast, and one whose account isn't matched yet counts as another cost with a notice. The cash flow stays for people with access to pay.
- The forecast says what it can't know: bills not read yet, bills that can't be used, credit notes in Xero, and unpaid bills that stay in Xero when a business goes back to typing them or disconnects.
- Xero's balance sheet is for the end of a month, so the bank summary is read instead; the permission asked for when signing in changed with it. Xero itself has not been tried, and its documentation has no example of that report.
- Migration `20270211100030`. Rollback: `docs/rollback/2027-02-11-fin-link-cash.sql`.

## Finance Part 5: reading the accounts from Xero, the part behind the screens (02/01/2027, **not live**)

- Each night the last 14 months of every connected company are read from Xero. Nothing counts until a person uses the figures; the screens for that come next, so nothing is offered yet.
- A company's accounts can be split between its properties by a tracking category, belong to one property, or stand for the whole business. What has no property in Xero is kept as "Whole company, not split", and all parts together are Xero's own net profit. If they aren't, the month is not kept.
- A closed month never changes: the difference is shown. A spreadsheet and Xero never count together. A month without accounts is missing, not £0.
- An account keeps its match when its name or code changes in Xero. Disconnecting keeps the figures in use and deletes what was only read.
- Without access to pay nobody sees months, totals or differences of what was read.
- In a business with several companies, costs that another company typed still count beside accounts from Xero. A cost that no company is said to pay counts too, and the month asks which company it is.
- Accounts that are matched "left out" are shown as such, place by place, and never as "the same". Figures never count by themselves where a place would lose its accounts or a person took some away.
- When Xero is slow, the next reading goes on with the months that are left. "Read now" works every 10 minutes, 10 times a day. The practice Xero of demos has figures for every month.
- The nightly job is described in `docs/ACTIVATION.md` §9 and not made; the function is not put live; Xero itself has not been tried.
- Migration `20270211100020`. Rollback: `docs/rollback/2027-02-11-fin-link-reads.sql`.

## Finance Part 5: connecting to Xero, stage 5A (01/01/2027, **not live**)

- **Set-up → Xero:** for each company, somebody signs in on Xero's own page, chooses the organisation, and can check or disconnect it. An organisation that isn't in pounds, or that is already connected, is refused with the reason.
- A demo signs in to a practice Xero that says it is one. No figures are read yet: that is stage 5B.
- When Xero no longer accepts a connection, My work asks those who can to sign in again. Disconnecting works with Finance switched off, in Settings → Integrations.
- Nothing is switched on: both systems are off in the database, and the function `fin-accounts` is not put live. Xero itself has not been tried; its calls are written from its documentation.
- **Fixed after an independent review (02/01/2027):**
  - The general connection functions in Settings refuse Xero and point to Finance. Before, somebody who looks after one property could switch it on again, or remove it, without two-step sign-in.
  - After choosing the organisation the page no longer warns that the sign-in is over.
  - When Xero refuses an organisation (the person lost access, or it is closed), "Check now" says "Sign in again". A colleague can also sign in again while it still works.
  - A demo that is bought leaves its practice Xero behind. An archived business keeps no key.
  - A new key is saved up to three times, and a slow renewal goes on with the key of whoever was faster.
  - Coming back from Xero always says what happened, also when you were signed out meanwhile. Cancelling the choice says what stays in Xero. Settings no longer shows the box to a business that never connected anything.
- Migration `20270211100010`. Rollback: `docs/rollback/2027-02-11-fin-links.sql`.
- Tests: `hr_partner_send_test.sql` no longer fails when a random id holds the digits of an amount.

## Cash flow: a delivery without a bill is still to pay (02/01/2027; live the same day)

- **Cash flow:** a Stock delivery with no bill left the forecast on the day after its supplier days were over, so the bank looked fuller than it is. It now stays, "Delivered, no bill yet. Was due 19/01/2027", and counts today, until its bill is typed in or for the 90 days that Bills lists it.
- Only where Stock counts the purchases and payments are recorded. A delivery that was due before the first month of recorded payments is taken as paid, as a bill of then is. A business that doesn't record payments sees no change.
- What was paid on the day, for example by card, stays too until its receipt is typed in as a bill and marked as paid.
- Migration `20270210100040`. Rollback: `docs/rollback/2027-02-10-fin-delivery-still-to-pay.sql`. The app doesn't change.

## Help pictures for the eight ideas (02/01/2027; live since 02/01/2027)

- 290 of the 335 help pictures were taken again, so they show the new words, arrows, tabs and buttons. Some others could not be taken from the demo on the day (it had nothing to show there) and keep their earlier picture.
- The picture script now knows that a demo is never asked for two-step sign-in, and steps back a month when the daily close of this month has nothing to sign yet.

## Unsigned days, check-ins and papers nobody checked (01/01/2027; live since 02/01/2027)

- **Daily close:** days of earlier months that nobody signed are listed on the Daily close page, on the Finance overview and in My work, each with a link to the day. Before, on the 1st the page said that nothing was waiting while 31 December was not signed. Only people who may sign see them, for their properties. It goes back six months and leaves out months that are closed, days before daily close was switched on and days the property was shut.
- **New starters:** each business chooses how long a new starter's buddy and check-ins are kept, 3 to 72 months, in HR settings or, without HR & Payroll, at the bottom of New starters. Nothing changes until a business chooses. A person under "Kept for longer" keeps their check-ins too.
- **Right-to-work papers** that a new starter sent and nobody checked are in My work and the Action Centre from 14 days before they are deleted, for people who may see them. The line is gone as soon as they are checked.
- Migrations `20270210100010` to `20270210100030`. Rollbacks: `docs/rollback/2027-02-10-papers-reminder.sql`, `…-new-starter-keeping-time.sql`, `…-unsigned-days.sql`, in this order. The app needs the migrations first.

## Found by the independent review of the eight ideas (01/01/2027; live since 02/01/2027)

- **Rota:** a link that leaves unsaved shifts asks first. Before, an arrow to another week dropped them without a word; only closing the page asked. The HACCP plan editor asks in the same way.
- **Rota, day view:** the date box opens the day that was chosen, not the Monday of its week. "This week" is under More no longer: it is beside the date.
- **Spa diary:** "This week", then Day, opens today.
- **Daily close:** a day that was handed in before the first day of the daily close is listed too, because it holds its month open. "To do" no longer lists the same day twice.
- **New starters:** the keeping time is not saved when somebody else changed it since the page opened, so a shorter time is never saved without its warning.

## Eight small ideas, stream C: tabs, bottom bar and buttons (01/01/2027; live since 02/01/2027)

- **Staff phones:** Food safety and Stock pages have one row of tabs instead of two. It starts with the section's own pages and holds every page the two rows had, each once, and the open page is marked. Managers and computers stay as they were.
- **Bottom bar on a phone:** the lit button is the one the page belongs to. Every rota page lights Rota (also Timesheets, Rota set-up, My requests, Team requests and Clock in and out, unless Clock has a button of its own); Me is lit only on a person's own pages and Menu only on All pages and while the menu is open. A page that belongs to none of the buttons lights nothing.
- **Buttons:** Publish rota has the business's main colour, like every other main button. So have Show in the rota's view list and Save in the choice of header background. Download is the plain second button everywhere: Finance, a report's page, the payroll file and the invitation links had it in the main colour.

## One way to move between dates and one way back (01/01/2027; live since 02/01/2027)

- **Dates:** every page that goes by day, week, month or year has the same control: an arrow, the date or period, an arrow, and "Today", "This week", "This month" or "Latest" only when you are somewhere else. Before, it was arrows on one page and "Previous / Next", "Earlier" or "Previous week" on others. On the pages that go by day or week, the date opens a date field. Addresses, limits and filters are as they were.
- **Where:** rota (week, day, two weeks, month, dates), week plan, rota changes, takings, timesheets, short-notice changes, spa diary and bookings, events calendar, the Home calendar, performance summary, waste, headcount, Finance, and every list with months (checklist history, handovers, briefings, audits, refusals, stocktakes, deliveries).
- **Back:** on a computer the path at the top is the way back, on a phone the back link. Never both, never none. The path now names the record a page belongs to ("Events › Summer party › Function sheet"), and goes back to the month or tab you came from. Pages that had no back link on a phone have one: a day of the daily close, gross profit, cash flow set-up, the management report, rota changes, the two-week and month rota, and the clock-in poster.
- Back links have the name of the page ("Tasks"), not "Back to tasks".

## One word per action, and clear messages (01/01/2027; live since 02/01/2027)

- **One name for one thing:** "Report an issue", "Record a temperature" and "Shift handover" ("Write a shift handover") on every button, page, menu and message. "Set-up" is only the first-time guide of Finance; whatever can be changed later is "Settings" (rota, clocking, HR, Finance, bills, daily close, rooms, spa, cash flow). Addresses stay the same, and the earlier words still find the page and the help guide.
- **Two report pages, two names:** the list of reports is "Reports" in the menu and on the page; the page that compares periods and properties is "Trends and comparisons".
- **A page that says no** tells whoever can change it where: Roles for roles, People for the Head Chef role (allergen records), Modules for a module that is off, not in the plan or not on for their departments. Anyone else is told to ask their manager. An address of a module that is off gets the same answer whatever the record, so a hidden record is never given away.
- **Empty pages** (Food & Beverage hubs, Reports, clocking, till counts, leave types, departments) link to the right settings for whoever can open them.
- **Assistant settings** show "Everyday answers" and "Longer analysis", not the names of AI models.
- No database changes. Messages that come from the database still say "set-up".

## Temperature limits can be read again (01/01/2027, live 01/01/2027)

- **Food safety:** the limits beside a fridge, freezer or hot-holding unit showed a code word instead of the temperatures. They say, for example, "5°C or below" again, on the temperatures, records and equipment pages.

## Faults found by the end-to-end check (01/01/2027, live 01/01/2027)

- **Shared tablets:** when somebody signs in while a page of a colleague is still open in another tab, nothing from that page is saved under the wrong name. The page says so, and answers waiting on the device (checklists, temperatures, cleaning, audits, counts, bills) wait until that colleague signs in again. The colleague's page is locked until they are back, so nobody can go on answering on it.
- **Payroll:** a missing pay rate of somebody who left or was deleted can be added from the payroll check ("Add the pay rate"), also for a "Former colleague". Before, their hours stopped payroll for good. It needs pay access and two-step sign-in, as for anybody else, and is in the HR access log. "Delete person" warns when approved hours or paid leave have no rate yet.
- **No access is not a fault:** stock pages show the normal no-access page to people who may not see stock, the cash flow file answers "not found" without the permission, and the Regulatory Library console opens without two-step sign-in and asks for it only where it is needed.
- **Links:** a repair job or a handover no longer links to an issue or a task that the person can't open.
- **Typing early:** text typed in a form before the page has started is no longer lost.
- Words in the Finance set-up that were out of date, and "a Taventra Hub workspace". A page that somebody may not open is no longer written in the log as an error.
- Migration `20270209100010`. Rollback: `docs/rollback/2027-02-09-hours-without-rate.sql`. The app needs the migration first.

## Reports of old years stay (01/01/2027, live 01/01/2027)

- The figures of reports no longer shrink for as long as a business uses Taventra Hub (owner, 01/01/2027). When a deleted person is erased after 10 years, their hours, shifts, approved leave and pay rates stay under "Former colleague". Their name, contact details, documents, notes and photos are gone, in the records of others, in the audit log and for somebody who still works in another business too. Who approved an allergen sheet and issued event sheets keep the name.
- Refusals and the 86 list stay. Only the descriptions and notes of refusals go, after 12 months; each business can choose 3 to 72 months on the Refusals log.
- Event enquiries and the spa waiting list still lose the guest's details, and the reports keep counting them.
- Reports take periods of more than ten years and name colleagues who have left. A report that shows a shorter time at once says so instead of failing.
- "Previous month" opens any month since the business started: checklist history, refusals, handovers, briefings, audits, stocktakes, stock deliveries, waste and food deliveries.
- A report never shows part of the records as if it were all of them (more than 100,000 rows).
- The hours report over 20 years adds up breaks once: about a third faster, with the same figures.
- Migrations `20270206100010` to `20270206100040`. Rollbacks: `docs/rollback/2027-02-06-*.sql`, in the opposite order.

## Faults found by the code check (01/01/2027, live 01/01/2027)

- **Rota:** a shift of somebody who left no longer stops the week from being published. The board shows their row with "(left)" so the shifts can be moved. Publishing turns the coming ones that nobody can work into open shifts and says whose they were. Swaps of those shifts are closed, and the colleague is told. Two managers who publish at once make one publication.
- **Names:** records keep the name of who did the work after that person left. Somebody who was erased is called "Former colleague". Lists to choose from still have active people only.
- **Tasks:** a task of somebody who left can be completed, cancelled or given to somebody else ("Give to", for people who may manage tasks). The next copy of a repeating task is then free to take.
- **Lost connection:** saving without a connection keeps the page and what was typed. If the request had already left, the message says it may have been saved and to look first. Answers, readings and sign-offs that could not be saved wait on the device.
- **Page open during a release, or signed out meanwhile:** the form says so and keeps what was typed, with a way to load the page again or to sign in. A photo of a reading or a cleaning check goes with the record; one that isn't uploaded stays in the form. An answer that is refused for good no longer holds up the ones behind it, and the page says which it was.
- **Hours:** missing time can be added for somebody who left in the last 60 days, up to their last day.
- **Booked once:** a delivery sent twice is booked once, and an open shift is given to one person only, also when two managers do it at the same moment.
- A task made from a handover keeps the handover's department; the Done tab has the latest first; a checklist run counts the latest answer; notes on a sick pay estimate are shown in the payroll export.
- Two Finance checks count days from the business's own day. Test suites that depended on the date were corrected.
- Migrations `20270207100010` to `20270207100080`. Rollbacks: `docs/rollback/2027-02-07-*.sql`, in reverse order. The app needs the migrations first.

## Faults found by the screen check (01/01/2027, live 01/01/2027)

- **Printing:** no table is cut on A4 any more. The HACCP plan, the HACCP and suppliers report and every other report print all their columns, upright and sideways; a table with more than 12 columns prints in parts. The printed rota shows whole job titles. The demo notice stays off the paper.
- **Forms:** a save that is refused is shown, also when the message is above the screen on a phone, and the keyboard focus stays near the button that was used.
- **Phones:** whole names, statuses and prices on Handovers, Equipment, Checklist history, Housekeeping, Staff, People, Today, Who's working today and a spa booking; whole times in Opening hours; the difference column of a stocktake; the rota's print preview; the top of Help. My requests, Rota, a range of weeks and Pay bands no longer scroll sideways. The draft of a HACCP plan has a way back.
- **Tabs:** choosing a tab keeps the place on the page (Hiring, Pay bands, HR integration and every page with tabs of its own).
- **Search** finds pages by the words people use ("holiday", "wages", "fridge", "shift swap"), before Help articles, and the Search page lists pages too. Only pages the person may open.
- **Bar and Restaurant** show their own department's checklists and those that name no department, not the Kitchen's or Reception's.
- **Notifications** count them all, not only the 50 on the page. The notice of a briefing no longer shows ** and - marks.
- A checklist of another department can be read, as the page says. A maintenance job says "Waiting for a part…" only when it is waiting. Resolved issues have their own words when there are none. The Performance summary says "No figures last year" in place of £0.00 and a red change.
- The week's rota shows whole meal names; a missing number of guests is a dash, in words for screen readers. Small words corrected.
- Migration `20270208100010`. Rollback: `docs/rollback/2027-02-08-briefing-notice-words.sql`.

## Nothing is deleted by accident (01/01/2027, live 01/01/2027)

- A real business, a property, a department and a person's place in a business can't be deleted by a mistake in our own code. Ended demos still go, and a deleted person is still erased after 10 years.
- Hotel figures (rooms and guests a day, no names) are no longer deleted after 400 days: Finance counts old months from them.
- New Help guide, "How long records are kept", and a list of everything the app deletes by itself (`docs/WHAT_IS_DELETED.md`). A test fails when a new clean-up is not on the list.
- Fixed: copies of the example business could not be built in the first days of a month.
- Fixed: "Kept for longer" on a person didn't keep closed cases and plans that name them. And a new starter's plan was deleted the same night when no start date was entered.
- Migrations `20270205100010` to `20270205100030`. Rollbacks: `docs/rollback/2027-02-05-*.sql`.

## Invitation links open again (01/01/2027)

- Somebody who is not signed in can open an invitation link again. Since 29/12/2026 it showed "Something went wrong". Nothing changed for people who were already signed in, and invitations already sent work again until they run out.

## My work number every 5 minutes (31/12/2026, live the same day)

- The red My work number and the numbers on the tabs are kept for 5 minutes instead of 1 (owner, 31/12/2026), to spare the database. Pages that show the list itself still read it fresh and update the number at once, and so does the first page after Approvals. After a failure it is tried again after 1 minute.

## Printed allergen chart shows all 14 allergens (01/01/2027, live the same day)

- On A4 the printed chart lost allergens on the right (7 of 14 upright, 2 sideways) and the end of the note about the dash. It now prints as two tables of 7 allergens, upright and sideways, with the allergen names and the part number on every sheet. The screen and the download do not change.

## Lighter access checks for My work (31/12/2026, live the same day)

- Ten small access checks keep their query plans between statements, and a module check looks up the one module it is asked about. Who may see what does not change.
- On the test database My work takes 49 ms instead of 68 ms on repeat visits, and 163 ms instead of 184 ms on a new connection.
- Migration `20270124010000`. Rollback: `docs/rollback/2027-01-24-access-checks-keep-plans.sql`.

## Faster Finance overview, and a calmer start (30/12/2026, live the same day)

- The Finance overview works out what it shows with less work: budgeted costs without anything entered no longer look up the modules for every line, and depreciation is worked out once for each month. The answers are the same.
- The profit of the properties and the 12-month chart no longer wait for the cash flow; the cash and purchase boxes appear when they are ready.
- My work of a business that has not decided about any regulation yet no longer lists the whole Library. It lists only regulations verified since the business joined, and any already given to a person or put off, until its first decision; from then on, all that are still to decide. The Library and its count show everything as before.
- Migrations `20270123010010` and `20270123010020`. Rollbacks: `docs/rollback/2027-01-23-*.sql`, in any order.

## Finance in a new demo copy (30/12/2026, live the same day)

- A new copy of Oakmere has its Finance months worked out before it is opened. On live the first visit went over the time limit once and the page failed.
- Finance shows everything else when the cash flow is late, instead of an error.
- Migration `20270122010010`. Rollback: `docs/rollback/2027-01-22-demo-months-ready.sql`.

## Bills: photo, delivery check and approval (30/12/2026, live the same day)

- **Send a bill:** staff photograph a bill or receipt at their own property (new permission `finance.send_bill`). They see only what they sent, and no amounts. Photos are kept on the phone without a signal and tried again.
- **Type in beside the photo.** The photo stays with the bill and can't be deleted. The same bill is found whatever the spaces and capitals; the same supplier, day and amount asks first.
- **Orders in Stock:** save what was ordered, and book a delivery in against it. Taventra Hub still sends nothing to a supplier.
- **Ordered, arrived, billed:** a bill beside its deliveries, line by line. Ask for a credit (also received in parts), accept the new price, or say why not.
- **Counted once:** where Stock counts purchases, a bill replaces the value of its delivery in the profit, in what is owed and in the cash flow. A repair's bill replaces its estimate. Closed months don't change.
- **Approval:** each business chooses who approves, up to which amount and from which day (`finance.approve_bills`). Off until switched on. Nobody approves their own bill; when nobody else can, the record says "Approved alone". A changed bill asks again. An unapproved bill can't be recorded as paid.
- Two independent checks, 18 faults fixed. Migrations `20270119100010` to `20270119140100`. Rollbacks: `docs/rollback/2027-01-19-*.sql`, last one first.

## Demos given only by the owner (30/12/2026, live the same day)

- **Console, Demos:** the owner creates a demo for a named business, with the modules and the number of days, and sends its personal link. It is either an own empty workspace, which becomes the paid business with everything in it, or a private copy of Oakmere, which is deleted at its end.
- Nobody can start a demo without a link. "Try the demo" is now "Request a demo". A given demo has nothing public.
- No more than 5 copies of Oakmere at once. An ended workspace that was not bought is deleted after 90 days, with a warning in the Console first. A business can choose its own colours in its own workspace.
- Dark mode: date icons, tick boxes, lists and scrollbars follow the theme.
- Migrations `20270120010010` to `20270120020050`, `20270121010010` and `202701210200xx`. Rollbacks: `docs/rollback/2027-01-21-*.sql`, then `2027-01-20-demos-review.sql`, then `2027-01-20-console-demos.sql`.

## Owner decisions of 30/12/2026 (live the same day)

- HR set-up: switching off the second person for pay changes, or the approval of new vacancies, takes two people, and the page says who can confirm.
- Payroll file: people on a salary without recorded hours are in it for a whole month or week; unsure ones are on the list to check.
- Hiring: an offer above the pay approved for the vacancy waits for somebody else's approval.
- HR plan: Changes waits for the business's own DPIA.
- Demos open HR, pay and finance without two-step sign-in; real businesses ask as before. The shared demo is read-only there, and no demo connects to another company.
- Migrations `20270118030010` to `20270118050010`. Rollbacks: `docs/rollback/2027-01-18-vacancy-approval-off.sql`, `2027-01-18-owner-decisions-review.sql`, `2027-01-18-owner-decisions.sql`, in that order.

## Smaller changes (29/12/2026; live 30/12/2026)

- **Colleagues' email addresses, second release:** the database no longer gives the address column to signed-in people at all; addresses come only from the functions that check who asks. Migration `20270115100010`. Rollback: `docs/rollback/2026-12-29-staff-emails-release-2.sql`.
- **Takings** no longer has a "Back to the rota" link, as the page is in Finance.

## Independent check of the launch fixes (29/12/2026; live 30/12/2026)

- An older function sheet page no longer writes over a colleague's line. Timesheets from the rota can't be made twice by two people pressing at once.
- A correction, a break or an approval of time is refused when a colleague changed the entry after the page was opened. A time that didn't exist on the night the clocks go forward is refused instead of moved by an hour.
- Payroll checks link to Timesheets only for people who may open it. The unavailability form closes after sending. One ingredient's page says "You don't have access" instead of "not found".
- **Erasing deleted people:** the nightly job stopped as soon as two erased people had accepted the same legal document. Both are now erased, and the acceptances stay without a name.
- Migrations `20270118010110` to `20270118010130` and `20270118020100`. Rollback: `docs/rollback/2026-12-29-launch-review.sql`.

## HR: plan (29/12/2026; live 30/12/2026)

- **HR plan** with three parts. **Trends:** turnover, reasons for leaving, absence, hours and days to fill for 13 months. **Headcount:** places planned, in post and open, with the cost from the pay bands, and "Use the headcount plan" for the wages of a draft budget. **Changes:** a private file for big changes such as redundancies, opened only by the people listed on it.
- The app shows the consultation days and their official source. It never says a dismissal can go ahead.
- Migrations `20270117070100` to `20270117070300`. Rollback: `docs/rollback/2027-01-17-hr-plan.sql`.

## Last check of HR as a whole (29/12/2026; live 30/12/2026)

- **Erasing deleted people:** a person due after ten years is erased even when their name is on a closed record, such as a shift in a locked week, approved hours or a decided request. One person who can't be erased no longer stops the others; it shows under Faults.
- HR connections ask before the same pay is sent twice in every case. Two rows about one person that disagree are refused. A manager of one property no longer sees another property's old files.
- An unread notice goes when somebody is taken off a case or a plan for a change.
- Migrations `20270117075010`, `20270117085010` to `20270117085040`, `20270118020200` and `20270118020210`. Rollbacks: `docs/rollback/2026-12-29-launch-review.sql`, `2027-01-17-erasing-never-stops.sql`, and the files of the HR plan and of HR connections.

## HR: help guides and example records (29/12/2026; live 30/12/2026)

- 19 new help guides with pictures, for managers and staff. The ? on each HR page opens its own guide.
- The demo has made-up records for every HR part except connections and plans for changes. HR set-up says that its data protection dates are made up.
- The public can't open a job page of the shared demo.
- Migrations `20270117090210` to `20270117090230`. Rollbacks: `docs/rollback/2027-01-17-hr-demo-plan.sql`, then `2027-01-17-hr-demo.sql`, and `2027-01-17-hr-demo-job-page.sql`.

## HR: connections to other companies (29/12/2026; live 30/12/2026)

- **HR connections** (Settings, Integrations): the business chooses, one by one, which details may go to a payroll, pension, job advert, applicant or health cover company. Values are read at the moment of sending, there is no bank field, and nothing that comes in changes anything until a person accepts it.
- Files both ways in one layout (CSV and JSON), a history of counts and results only, and five practice companies with made-up people. No real company is connected, chosen or contacted.
- Migrations `20270117080100` to `20270117080400`. Rollback: `docs/rollback/2027-01-17-hr-connections.sql`.

## HR: hiring (29/12/2026; live 30/12/2026)

- **Hiring:** vacancies with approval, a public job page with a form, a board of applicants, interviews with score sheets, offers, "Hired" with an invitation link, and a new starter's first papers.
- Locked until the business records its own DPIA. The app never ranks, filters or refuses an applicant.
- **Independent review:** applying tells a stranger nothing about others, an applicant's contact details can't be taken over, each person hired has one open invitation, a job position with vacancies is archived instead of deleted, and HR set-up keeps what is typed in its other boxes. Migrations `20270117055010` to `20270117055050`.
- Migrations `20270117050100` to `20270117050500` and the Edge Function `applicant-file`. Rollback: `docs/rollback/2027-01-17-hr-hiring.sql`.

## HR: listening (29/12/2026; live 30/12/2026)

- **Surveys without names:** only totals are stored. Fewer than 5 answers are deleted unread, and small groups are shown together as "Other teams".
- **Thank-yous, activities, a well-being page and Ask HR.** Everything starts off; each business switches on what it wants in HR set-up.
- **Briefings** can take answers, read only by the publisher and the writer.
- Migrations `20270117060100` to `20270117060400`.

## HR: pay (29/12/2026; live 30/12/2026)

- **Payroll files are kept:** they can be made again or taken back, and downloaded in the business's own columns. A bonus or a tip share is in one live file at most, so nobody is paid twice.
- **Pay bands**, with the middle of what is paid. **Bonuses** always need a second person; pay changes need one if the business chooses.
- **Tips** shared to the penny by hours, equally or by points, with a record for each worker. With an independent tronc the app works out nothing.
- **Benefits:** what is offered and who joined.
- Migrations `20270117040100` to `20270117040500`. Rollback: `docs/rollback/2027-01-17-hr-pay.sql`.
- **After an independent check (migrations `20270117042510` to `20270117042540`):** somebody who works at two properties is paid once when each property has its own file. Making a file again over the same days needs a tick. The payroll checks say what a file leaves out. The record of tips follows section 27J of the Employment Rights Act.

## HR: growing (29/12/2026; live 30/12/2026)

- **Goals** for a person, a team or the business; **one-to-ones and reviews** that both sides read and add to; feedback; improvement plans with goals, help and dates.
- **Key figures** chosen for each position, from records the app already has. No score, no comparison with other people.
- **Development plan and career paths:** the skills a position asks for, beside the skills a person has. "Who could take over" is for people with HR access only.
- Staff have it all under Me, For me. Managers have a tab on each person and the page Goals and reviews.
- **A one-to-one or review stays between the two who talked** (owner, 29/12/2026). A business can choose in HR set-up to share new ones with the person's other managers; older ones stay private.
- Migrations `20270117030100` to `20270117030500`.

## HR: safe to speak (29/12/2026; live 30/12/2026)

- **Closed cases are never deleted early.** A shorter keeping time counts only for cases closed after the change. Migration `20270117025080`.
- **Speak up** (under Me, for all staff): report harassment, bullying or anything wrong, with or without a name. People named are never offered as readers. A report without a name keeps no user, device or time, gives a code to read the answer, and reaches its reader the next day.
- **Cases:** only the people handling a case can open it. Nobody named in it can, whatever their role, and the app gives them no sign that it exists.
- **Accident record** behind Report an issue: the issue holds what needs making safe, HR holds the injury and a date to decide by. The app sends nothing to HSE.
- **HR set-up** decides who reads reports, whether reports without a name are allowed, and how long both are kept. Each part stays off until the business records the date of its own DPIA (templates in `docs/legal`).
- **After an independent review:** a name typed in part, or with another apostrophe or accent, keeps that person out; a report opens only for the person who sent it; a lost connection no longer loses the words or the code; wrong codes can't lock out others; nobody can take back a letter written to themselves.
- Migrations `20270117020100` to `20270117025070`. Rollback: `docs/rollback/2027-01-17-hr-speak.sql`.

## Fixes from the whole-app check: everyday screens (29/12/2026; live 30/12/2026)

- Cash flow downloads work again for a business with one company.
- The Attendance report opens for department managers, with their own departments, and says so.
- Rota menus open above the unsaved bar. An empty week says what to do first, and Publish says why it is grey.
- A stocktake is submitted with one press. A guest complaint is saved with one press, and a refused save keeps the words.
- Spa times that have passed are not offered and are refused (staff may still record a guest who started up to an hour ago).
- Getting started and Recipe costing say that a Head Chef is needed.
- Links that led to "Page not found" are gone from the Kitchen page (staff), function sheets and the spa consultation log.
- Migrations `20270115220010` to `20270115220030`. Rollback: `docs/rollback/2026-12-29-spa-past-times.sql`.

## HR: letters, contracts and set-up (29/12/2026; live 30/12/2026)

- **HR set-up** (HR & Payroll, Pay and plans): how long right-to-work copies and contracts are kept, and holds that stop deletion for one person. A shorter time needs a tick, because older records are deleted that night.
- **Letters and contracts** (tab of HR documents): write a contract or letter from a template, send it, see who has signed, answer questions, take back, print. It lists the items of a written statement that are still empty and stops nobody. Staff read and sign on their phone under Me, My letters; a phone not signed in within the last 10 minutes asks for the password again.
- **Trade union statement** (tab of HR documents): the government's published words with the business's own union details; who still needs it, who was given it, and whether it was opened. It goes with every contract sent.
- **HR policy drafts**: "Add to our SOPs" adds 11 short drafts, each with its sources. Drafts for a solicitor to check.
- **HR check**: an audit example to run every 3 months.
- The HR & Payroll menu has four columns; long tab rows wrap from 768 px instead of being cut off; rows on Joiners and leavers and HR documents say "Edit" or "Open".
- Migrations `20270117010100` to `20270117010600`. Rollback: `docs/rollback/2027-01-17-hr-papers.sql`.

## Fixes from the whole-app check: time, pay and leave (29/12/2026; live 30/12/2026)

- Department managers can add, correct and approve time for their own departments again.
- A forgotten clock-out no longer stops anyone clocking in. The manager is told and adds the finish time.
- Timesheet corrections refuse overlapping time, time in the future and breaks as long as the shift; payroll checks warn about overlaps.
- Someone who manages pay can reopen approved time, with a reason. What was approved is kept and the person is told.
- HR and pay follow property limits for people limited to certain properties.
- Payroll export, Labour cost, Performance and Sickness cost are much faster for large teams, with the same figures.
- Declining leave asks first and takes a reason the person sees. Leave in the next leave year is shown as counting there. The leave form closes after sending.
- Timesheets offer only the actions the manager may take. The Performance summary has no dead links when HR & Pay is off.
- Migrations `20270115200010` to `20270115200120`; apply them with the code.

## Fixes from the whole-app check: safety, access and faults (29/12/2026; live 30/12/2026)

- A save from an out-of-date page is refused, naming who changed it: allergens, event sheets, checklists, audit templates, procedures, HACCP drafts.
- A failed read says so instead of showing "nothing here".
- Faults in the Taventra Console, with a notice; `/api/health`.
- Two-step sign-in: up to three named devices, with a prompt for owners who have one.
- Modules by department and action names follow the property. Another business's person gets the same answer as nobody.
- Landing page: hotel links are practice figures; Finance is available. robots.txt, sitemap, last-resort error page.
- Migrations `20270115210010` to `20270115210040`; apply them with the code. Rollback: `docs/rollback/2026-12-29-launch-fixes-safety.sql`.

## HR: pages in the menu, and small additions (29/12/2026; live 30/12/2026)

- **In the HR & Payroll menu now:** Onboarding steps, Contracts and hours (the old "Working Time settings"), HR documents, Joiners and leavers, and Shift notice. The addresses and permissions of the old pages have not changed. The last column is "Pay and records" and holds the HR access log too.
- **HR documents** (new page): who has a right-to-work check and a contract on file, what is missing and what to check again within 28 days. No titles and no files. Only `hr.view` after two-step sign-in; each opening is in the HR access log.
- **Joiners and leavers** (new page): who has just started, is leaving or has left, with the same dates form as Settings, People. A staff profile links to it.
- **Right-to-work checks:** a new document needs the date of the check, how it was done and who checked. Older ones say "Not recorded". The app never says that a person may work.
- **Reason for leaving:** a short list with "Prefer not to record", needed with an end date. No free text. Only people who may set the date see it.
- **Staff turnover** in Workforce reports, with its definition. Under 5 people it shows the count and no percentage. The list of leavers there goes by the last day; it had stayed empty since deleted people are kept.
- **Report an issue** says that it is not for complaints about people, and who can read a report.
- **Onboarding steps** no longer says that the app doesn't store right-to-work documents.
- **Minimum wage from 01/04/2027:** £13.21, £11.27, £8.31 and £8.31. We could not confirm that the regulations have been made (COMPLIANCE 3.12).
- **Regulations library:** the tips code in effect from 01/01/2027 replaces the 2024 one. A business's own assessment of the old one is kept.
- Migrations `20270116200010` to `20270116200060`; apply them before the code. Rollback: `docs/rollback/2026-12-29-hr-stage-1.sql`.

## Each business chooses its own colours (29/12/2026)

- **Settings, Colours** (new tab after Organisation): 17 palettes from the owner, or the business's own main and supporting colours and a page tint, with a preview in light and dark before saving. "Go back to Sunrise" undoes it. Only people with `org.manage` see it; every change is in the audit log.
- **Who sees the colours:** everyone in that business when signed in, on computers and phones. Sign-in, account pages, help, the clock-in tablet, guest pages, emails, files and printing keep Taventra's look.
- **Readable by itself:** where words would be hard to read on a colour, the app uses a lighter or darker shade of it. Status, department and allergen colours, the logo and the layout never change. The 3D symbols on phones turn silver when a palette is chosen.
- **Nothing changes for a business that does not choose:** it keeps Sunrise.
- **The shared demo** shows the preview and saves nothing: the screen, the server and the database refuse it.
- Migration `20270114100010_business_colours` (one column on `organisations`), live 29/12/2026.
- **Phone cards:** a number of two digits or more is a little smaller, so the drawing no longer covers part of it ("Needs you 97").
- **After the review:** the note under your own colours gives the real reason buttons change shade and says when a colour is missing; the "Practice" label on the rota's days is easier to read.

## Menus and modules put in order (29/12/2026)

No page, permission or record changes, and no migration.

- **One name for each page.** A page has the same name in the menu and at the top; a tab inside its own area may be shorter ("Rooms" for "Event rooms"). About 20 had two: "Labour & budgets" is now "Rota set-up", which is what the page holds, and "Bills and monthly costs" is "Bills".
- **Pages that were hard to find are in the menus:** Leave and absence, Refusals log, Order list, Event settings and Rooms set-up.
- **Team requests,** where a manager decides holiday and unavailability, is in HR & Payroll too. It was reached only through Approvals.
- **Takings** is in Finance, not Reports, because daily sales are typed there. The first page of Finance is "Finance overview".
- **The order inside a menu:** Clock in and out first under Time and leave, Waste second under Stock, HR access log under Team.
- **Two kinds of supplier, two names:** "Stock suppliers" under Food & Beverage and "Approved suppliers" under Safety & Compliance.
- **Better places:** Departments under Every day, spa Vouchers under the spa's day. In All pages, Finance's inner pages are listed under Finance.
- **Links about the budget or the forecast** (Home, Today, area pages) open the week plan, where those are typed.
- **Settings, Modules** lists the modules under the names of the menus.
- **Staff phones** show one row of links above Restaurant, Kitchen and Bar & drinks, not two. It holds every page that both rows had.
- The help guides use the new names.

## Finance: daily close, gross profit and money held (28/12/2026, live 29/12/2026)

Part 3 of Finance. Nothing changes for a business until its property switches daily close on, counts its stock or writes something down. Migrations `20270113100010` to `…180`, applied live 29/12/2026 before the code.

- **Count a till** (phone): notes, coins, the card slip and what was paid out of the till. The page shows no sales. A count is kept on the phone without a signal and sent later. Counting again keeps the first count.
- **Daily close:** what the day should add up to beside how it was paid, the difference of each till, a reason where one is needed, and a second person who signs. The signed copy never changes; opening the day again needs a reason and makes a new version. What went to the bank, and what has not.
- **Close the month** names the days that nobody closed and stops for a day that changed after it was signed.
- **Gross profit:** what is left of food and drink sales after the stock that was used, from counts in Stock or values that somebody typed. "Counted" and "Estimate" stand beside it everywhere, with the reason.
- **Stock:** costs to a ten-thousandth of a penny, goods sent back to a supplier, staff meals and free items apart from waste.
- **Money held:** deposits, vouchers and tips that are not the business's to spend, month by month. The cash flow holds back the same amount. Spa vouchers have a price, "Free", or a warning that nobody wrote it down. A deposit of a cancelled event can be given back or kept, and that is recorded.
- **Four help guides** with pictures, an example month worked out by hand (`docs/FINANCE_EXAMPLE_MONTH.md`) that the figures match to the penny, and daily closes, counts and priced vouchers in the example demo.

Fixed on the way:

- **Rebuilding the example demo could delete a real business** if the demo sign-in had become a member of one, or if one had the demo's address. The builder now deletes only what is marked as a demo, and stops with a message before it deletes anything when it finds a real business there. The demo sign-in can't join or create a real business any more.
- Tips that were typed in the cash flow set-up show in Money held only to people who may see the cash flow. Others read that an amount is typed for the whole company, and that the total isn't complete.
- What was written down in Money held for a closed month, or before one, can't be changed until the month is opened again.
- Tips that are typed for the whole company in the cash flow set-up keep an amount for each day. Before, the amount of December took away the one of November, also when November was closed. The newest amount counts in the cash flow, as before.
- A spa voucher that is good at every property, in a business with two companies: its money is held back in the cash flow of each company, and the page says how much. Before, no cash flow had it.
- People who only work with bills no longer read an amount of the sales when a day that a connected till filled in is refused.
- A payment from the till can't be made into wages on the daily close. If somebody turns its bill into wages later, only people who can see pay read what it was for, also after that bill is voided or the till is counted again.
- A day can't be marked as closed for guests once it was handed in or signed, nor in a closed month. Changes to how a property closes its day are recorded with the old and the new value.
- "What the daily close took" has the deposits of events, and past months keep their amounts when a property is archived.
- An invoice of another property no longer shows under an event's deposits when the event has moved.
- With Events or Spa switched off, the cash flow no longer says how much can be spent while money is held there: it says what is not connected.
- A credit note can no longer hide a deposit that is owed back behind an earlier "kept".
- A spa's own products no longer turn the gross profit of food and drink into an estimate without a reason.
- A day whose cash agreed said "£0, Cash counted". It says "Cash difference" now.
- The cash flow of a business with 10,000 vouchers opens in 1.2 s in place of 3.4 s on the test copy.
- CI: the database suites run side by side, each in its own copy of the database.

## Soft 3D on the computer app (27/12/2026)

The look the owner approved from pictures. From 768 px on screen only: phones (except the spa diary's "booked" colour) and printed pages keep their look; on a printed Home the four figures have a box around them. No database change.

- **Boxes:** the boxes on workspace pages stand out in soft 3D, with one edge a box: a box inside another stays flat. Invoices, event sheets and event documents stay flat, as on paper.
- **Figure cards** on Home, Finance, CAPEX, Cash flow and the area pages. A card that opens a page lifts under the pointer and goes down when pressed; one that opens nothing stays still.
- **Charts:** solid bars, rings and gauges at the same sizes as before. Lines, budgets, forecasts and guests' money stay flat.
- **Reports:** every report is on its own soft card, with the same words, count, Open and Download.
- **Rota:** shifts are solid blocks in a stronger shade of their department's colour, in the week and on the day view, and departments are tabs with a small picture. A block being dragged is raised. Drafts, unsaved and changed shifts, warnings and Spotlight keep their own marks, and the three dots of a shift's menu have a plate, so they show on every colour.
- **Spa diary:** bookings are solid blocks. Booked is peach in place of gold, on phones too. Statuses are still written in words.
- **Less movement, more contrast and forced colours** get the pages without the 3D; the rota then tells states apart by the kind of line.

Also new:

- Home's four figures open the page behind them; with All properties, a figure whose page shows one property opens Reports, which adds them up too. New page "Operational health": the score and each area's part in it, from the figures Home already read, for the people whose Home shows that score.

Fixed on the way:

- The number beside a group on Reports now counts all its reports: Operations said 12 above 13.
- Home's optional card "Last week": the change of one figure was printed over the next one.
- Rota day view: a shift dropped on another person's row is given to them. The dragged block was found under the pointer before the row, so the person never changed.
- 26 help pictures of Home, Reports, the rota and the spa diary were taken again.

## Payroll report: checks in words (27/12/2026)

- The Payroll report under Reports showed codes such as "hr.payroll.checks.no_rate" in place of its checks. They read as on the Pay page again.

## A new look for phones (27/12/2026)

The Sunrise phone design the owner chose from pictures. Only below 768 px: tablets and computers look exactly as before. No database change.

- **Home** (managers) and **Today** (staff) open with picture buttons in 3D, one for each area or page the person has. An area opens its pages as a list with a picture and one line about each.
- **Three cards that slide sideways**: for managers what needs them, today's figures and the briefing; for staff the briefing, their shift and what they have to do. Everything else on these pages stays below.
- **The menu** has the same buttons. The phone's own Back closes it or goes one step back, and coming back from a page shows the list it was opened from.
- **A solid bar at the bottom** in place of the glass one, with the open page in plum.
- **All pages and Me** use the same lists with pictures.
- **Moved:** the account and signing out are under the initials at the top left of the first page (managers also have it in Menu, Settings). The six pages a person pinned stay on All pages on a computer.

Fixed on the way: a link to the page that is already open closes the menu; two quick taps on Back or Menu no longer leave the page; a shift's times are never covered by the drawing beside them; the New list can't hide behind the bar; a room's page in Housekeeping shows the word "Status" where it showed a code; the staff's "To do" counts every open task, on computers too, where it stopped at 20.

## Finance Part 2: cash flow for 13 weeks (27/12/2026)

Six database changes, `20270112100050_fin_cash_setup.sql` to `20270112100090_push_active_members.sql` (`…080` is the step for the example demo), run only on a local copy so far.

- **Cash flow in the Finance menu**: what is in the bank, what should come in and go out in each of the next 13 weeks, and how much could be spent while staying above the business's own minimum. It is judged by the lowest day, not by the end of a week.
- **Only for people with the permission "See cash flow", who work across the whole business and can see pay**, always with two-step sign-in.
- **Careful on purpose**: event money that is late isn't counted until somebody says when it will come, quotes are never counted, and wages use the higher of what was typed and the budget. Missing parts are named, never shown as £0.
- **Guest money apart**: event deposits and vouchers are shown as part of the balance that still has to be earned.
- **Balances are typed**, each account by name. Account numbers are refused. Taventra Hub is not connected to a bank and never moves money.
- **Set-up in short questions** for each company: balances, sales, pay days, HMRC, VAT, payment times, minimum, planned money in and out. VAT and PAYE amounts are estimates, and the page says so.
- **"Has this left the bank?"** settles what was due around the day of the balance, so nothing is counted twice.
- **A notification** when the forecast goes below the minimum. Its title says only "Look at your cash flow".
- **Download** in Excel, CSV or PDF, recorded like every other one.

Fixed after a second independent check, each with a test: orders can't pass the approved amount through a bill that is on no order; a purchase with an open order can't be closed; the first week counts from today, not from Monday; what one of several companies pays for itself is in its own forecast; a part of the payroll that is not recorded yet comes from the budget, and a closed month is what it says; event money that is due at a weekend stays until the Monday; the VAT estimate counts budgeted costs that are paid after the 13 weeks. Sales that nobody has entered for more than three days are named.

Fixed after an independent check of Part 2: 12 findings about amounts and 10 about access, each with a test. Orders and purchases can't ask for more VAT than 20%, orders that are finished but not billed still count towards the approval, and only people who still work at a place are told about its purchases.

**An older fault, fixed in the same release:** somebody whose access was stopped could still get notifications on a phone where they had allowed them, and read the title there. This could happen in every module. Notifications now go only to people who are active in the business.

## Finance Part 2: CAPEX, from the request to what the business owns (27/12/2026)

Three database changes, `20270112100030_fin_purchases.sql`, `20270112100040_fin_assets.sql` and `20270112100045_fin_capex_export.sql`, run only on a local copy so far.

- **A CAPEX page in the Finance menu**, for one property or all: the budget for the year, the expected final cost, what is paid, what is over or under the budget, and what waits for approval. Purchases of earlier years that aren't finished are listed apart.
- **Ask for a purchase**, from nothing or from a line of the approved budget: what it costs, why it is needed, prices from suppliers, what it brings in and how that was worked out, and questions that help to tell a repair from CAPEX.
- **Approval**: the approver sees what would be left of the year's budget, or that there is no budget for it. Nobody approves their own request while somebody else can. More money than was approved needs a new approval.
- **Orders and bills** make up the cost so far. A linked bill is never counted as a running cost as well.
- **Time to pay back**, also when it brings in 30% less, and a look back after 6 and 12 months. Safety and upkeep are not judged that way.
- **What the business owns**: cost, value today and years left of each item. Each business chooses in Set-up, "What you own", from which month depreciation comes from this list instead of being typed. Sold or scrapped items give a profit or loss on their own line below EBITDA.
- **Compare the list with the accounts** of a year for each company, and download both lists in Excel, CSV or PDF. Every download is recorded.
- People who only ask for purchases or approve them see CAPEX and nothing else of Finance.

## Finance Part 2: which bills are paid, and a screen for the finance team (27/12/2026)

Two database changes, `20270112100010_fin_p2_setup.sql` and `20270112100020_fin_payments.sql`, run only on a local copy so far.

- **Each business chooses** in Set-up, "Paying bills", from which month it records payments, or not at all. Bills due before that month count as settled, unless somebody says that one is still to be paid. The month can't change once a payment is recorded.
- **Bills has a "To pay" tab**: everything with something left to pay, late ones first. Tick the bills, change an amount for a part payment, and record them in one go with the day, how and a reference. Taventra Hub only records payments. It never sends money.
- **A payment can be undone** with a reason and stays on the list. A paid bill can't be voided, and its amount, supplier and company can't change, until its payment is undone.
- **Credit notes** can be used on a bill of the same supplier and company, in full or in part, also one from before payments were recorded.
- **Monthly costs** say how much VAT they have, on which day they are paid and how often. A day that nobody filled in is shown as "Not filled in". That is for the cash flow that comes later; the profit does not change.
- **A fourth first screen, "To do"**, for whoever keeps the books: what is missing, bills to pay, event invoices that are owed, and ended months that can be closed.
- "Next 14 days" lists every bill due in those days that isn't paid, whichever month it counts in.
- Three new permissions, for purchases and cash flow, are prepared.

## Finance Part 2: new first screens and a shorter menu (27/12/2026)

Owner approved 27/12/2026. One database change, `20270112100005_fin_views.sql`, run only on a local copy so far.

- **Three first screens from one set of figures:** Month (general manager), Week (operations) and Properties (owner or area manager). What a person may see decides which open; a business can choose the first one for each role, and everybody can switch.
- **The answer comes first:** one sentence, four figures, "Needs you" with the largest difference first, and what changed the profit. Every difference has one wording, such as "£3,200 below".
- **A month that is not over** is compared fairly: what happened so far, with the budget of the days that are left. A missing amount is named and never counts as £0.
- **Somebody who can't see pay** gets sales, the food and drink margin, stock and shared costs, instead of a screen of "Hidden".
- **The menu has six entries**: Overview, Profit and loss, Budgets, Bills, Key figures and Set-up. Monthly sales and Accounts are inside Set-up; old addresses still work. CAPEX joins later.
- **Set-up has "First screens"**: the smallest difference to list, the costs a property's manager doesn't control, and the first screen for each role.
- Stock beside sales typed for the whole month is no longer called over budget because of the days that are left.

## Finance Part 1 goes live (27/12/2026)

- **Finance is ready to switch on for a business:** set-up, monthly sales, bills and monthly costs, accounts from a spreadsheet, profit and loss, budgets, overview and key figures. It stays off until a business is given it and switches it on. The sections below say what is in it.
- Ten database changes: `20270110100010_fin_module.sql` to `20270110100100_fin_key_figures.sql`.
- The owner accepted on 27/12/2026 that somebody with "See wage totals" could work out one person's pay by comparing months. The page where it is given warns of it.
- CAPEX, cash flow and the later parts are not in it.

## Finance: a month's wage totals are shown once (26/12/2026)

Owner approved 26/12/2026: wage totals show to people without pay access only after somebody with pay access has closed the month. This replaces the earlier choice of showing them straight away.

- **Reopening ends them.** People with "See wage totals" who can't see pay read a month's wages from its first closing with them until somebody reopens the month. From then on those wages, and every total they are in (the whole business, the year so far), stay hidden from these readers for good, also when the month is closed again. Before, four closings of one month could give one person's pay away. The page says so before you reopen, and where the figure was.
- **Nothing starts it afresh**: not archiving a property, turning Finance off and on, another source for wages, nor typed or uploaded pay.
- **A property closed later** shows its wages only while the hours and pay of the properties shown earlier for that month are still what they were closed with. Somebody could have been moved from one to the other.
- **People who are paid in more than one part or property** don't count towards the smallest group, so more totals stay hidden.
- **Budgets hide their wages** from everybody who can't see pay, also after approval, and every figure that holds them. Only somebody who types wages in a draft sees their own amounts, until it is sent.
- **A property with only agency staff can close its month**: with the agency's cost, or when somebody who can see pay says that nothing was spent on wages.
- **Closing a month while somebody changes hours or pay** keeps one moment's figures, or asks you to try again.
- **No part of the business shows a profit without its wages.** Until every property in it is given out, the profit, percentage and verdict of each part, property and the whole business are "Hidden" for these readers, whichever records exist.
- **A budget that started from the records never sends wages to the Rota**, whatever was typed over them, nor do its copies. The page says so, and that you can type a weekly labour budget in the Rota. Saving a line marks only the months you changed as typed.
- **You are told before wages stay hidden for good.** Closing a month, or giving out its wages, stops first when all of them or their total would be hidden, says why, and lets you leave it. The message afterwards, and the one before reopening, say what is true for that month.
- **Another pension percentage** at one property no longer hides the wages of others that are closed later.
- **The Overview and the key figures say why** figures are hidden. A property whose budget alone is hidden says "Not compared".
- **Beside agency staff**, a month that can't be closed says that other people belong to the property, and what to do.
- **The employer pension percentage** is on the set-up page under "Wage totals". Only somebody who can see pay can change it; others see it with the reason.
- **Before wages go to the Rota**, the page warns that everybody who plans the rota sees them, so they should be planned figures.
- **The warning beside "See wage totals"** says that comparing months can show what one person is paid, and which other changes make it easiest. The owner accepted the rest of this risk on 27/12/2026.
- **"On budget" needs a budget**: a line that neither the records nor the budget have says "Not compared".
- The fingerprints of each person's pay and the ids kept with a closed month are gone. `20270110100020` to `060`, `090` and `100` were changed before release.

## Finance: wage totals come with the closed month (26/12/2026)

- **People with "See wage totals" who can't see pay read a fixed copy.** When somebody who can see pay closes a month, its wages are stored as totals of enough people. These readers see that copy and nothing else: no change to settings, modules, properties, departments, bills or hours moves it. Before, the totals were worked out again each time, and a change followed by a second look could give one person's pay away.
- **An open month says so**: "Wage totals show once somebody who can see pay has closed the month." The profit, prime cost, hours and every other figure with wages in follow the same rule.
- **Closed by somebody who can't see pay?** Somebody who can opens the property under "Close the month" and chooses "Show the wage totals".
- **Reopening** a month whose totals were shown, and closing it again, need pay access.
- **Only people whose pay is in a total count** towards its smallest group.
- **With one property chosen**, "Still needed" on the overview lists that property only.
- `20270110100020`, `040`, `050`, `060`, `090` and `100` were changed before release for it. The live hiding, its tables and its triggers are gone.

## Finance: three corrections (26/12/2026)

- **Rooms to sell**: saving an earlier start date no longer removes the later ones. Under Settings, Integrations, each saved date is listed, to change or remove.
- **A closed month asks for nothing**, also when its records are deleted or a budget gets a new line. The overview says instead that records changed since, and that reopening the month takes them in.
- **"Cost of a room sold" and prime cost** say that nothing is entered for wages when that is the reason, not that wages are "in one sum for several parts".
- `20270110100100` was changed before release for it.

## Finance: a cost nobody entered is never good news (26/12/2026)

- **A cost that the budget has and nobody entered** says "None entered", or "Nothing entered in" with the months. That line, and every total with it in, has no difference and no better or worse: on the overview, in the profit and loss, in the status of a property and in downloads. It is listed under "Still needed".
- **"Nothing was spent"**: one button beside a missing cost says that it was £0 this month, and can be undone while the month is open.
- **A month that isn't over is not judged** against the budget of the whole month in the profit and loss either. The year so far ends with the last month that is over, and says so.
- **A closed month keeps its rooms, covers and hours**, and so its key figures. The number of rooms to sell has a date it counts from (Settings, hotel system), so earlier months keep the number they had.
- **Prime cost and the cost of a room sold** are left out, with the property named, when one property has its wages or stock in one sum for the whole property. Before, that property's cost was missing from the figure.
- **"Wages over budget"** is only for wages over budget. A higher share because sales fell has its own words.
- **TRevPAR and GOPPAR of the whole business** name a property without rooms, whose sales and costs are in them.
- Rooms sold are rounded once.
- `20270110100030`, `040`, `060`, `090` and `100` were changed before release for it.

## Finance: one person's pay can't be worked out by a change (26/12/2026)

- **Nothing that somebody without pay access can do in Finance gives a small group's pay away.** An agency's bill of 1p, or another source for agency staff, used to take the clocked agency workers out of the wage total; with one worker, the difference was their pay. The total now shows only with enough agency workers, or none.
- **Only somebody who can see pay chooses where wages and agency staff come from.** A change of what a department is, outside Finance, no longer moves its pay to another part, unless the person can see pay.
- **Hours worked** are given only for a property whose wage total the person is shown.
- **The properties on the overview add up**: what the business itself pays has a row of its own.
- **On a phone, the open tab stays on screen** when the phone is turned too, in every row of tabs.
- `20270110100020`, `060`, `090` and `100` were changed before release for it. A new suite, `fin_pay_switches_test.sql`, tries every action.

## Finance: overview and key figures (26/12/2026)

- **Finance opens with an overview**: sales, EBITDA with its margin, wages and the food and drink margin for a month, the way from sales to EBITDA beside the budget, each property with its status, what needs you, and bills due in the next 30 days. What a month still needs is further down.
- **Key figures**: room rate, RevPAR, spend per head, prime cost, sales for each hour, EBITDA and its margin, break-even and more, each with its formula and the budget. A figure without all its records is left out, with the reason. Excel, CSV and PDF downloads.
- **Pay stays hidden** in every one of these figures, and so do the hours worked.
- **Budget and records in different parts of the business** say "Can't be compared" with the reason, instead of better or worse, also when only one property has the cost elsewhere.
- **Budgets, after the second check of the sums**: every budgeted line shows in the profit and loss, so the lines always add up to the totals; a cost that the properties and the business each pay is counted once, and the page says what the properties have and what to type; rises are never lost in a chain of copies; an old page can't mark a part ready after a line was removed.
- One database change: `20270110100100_fin_key_figures`. `040`, `050`, `080` and `090` were changed before release for it.
- For testing: a complete example business (`scripts/local-app/seed-finance.sh`). Its month is worked out by hand in `docs/FINANCE_EXAMPLE_MONTH.md` and the same to the penny in the database, from the sales down and from the net profit up.
- New guide in the Help Centre: Read the Finance overview and key figures.

## Finance: budgets (26/12/2026)

- One database change: `20270110100090_fin_budgets` (yearly budgets with drafts, department parts, sending and approving, and an offer of the wages to the Rota). `20270110100080` learned the download of a budget.
- **Finance → Budgets**: start from the year before, another budget, a spreadsheet or nothing; work sales out from rooms sold and room rate, covers, events or treatments; add price and pay rises; ask departments for their part; send, approve or return; compare two versions; download and upload.
- **An approved budget can't be changed**: a new version says why. Nobody approves their own budget unless nobody else can, and then the record says so.
- **The profit and loss shows the approved budget and the difference**, on the screen and in files.
- **The Rota can take the approved wages as weekly budgets**, when somebody who plans it and can see pay accepts.
- **Wages stay hidden** from people who can't see pay: in the lines, EBITDA, differences, department parts and files.
- New guide in the Help Centre: Plan a yearly budget and have it approved.
- **After the security review**: a copy keeps everybody who made its figures, so they can't approve it themselves; an old page can't approve, return, send or delete other figures; the number of people isn't carried to another place; mixed wages aren't offered to the Rota; and the business's own pay stays hidden while anybody has a pay rate.
- **After the check of the sums**: a business budget made from its properties keeps what they budgeted and asks, on lines of its own, only for what the business pays itself; when the year of a business changes, each month uses one approved budget, the one approved last, and the page says which; a copy for a later year starts after the rises of the old one; a property's copy leaves out company tax and says so; the page names the months that came from an earlier year. In the profit and loss, a budgeted line with nothing entered has its whole budget as the difference, so the rows add up to the totals; every difference says better or worse; and a line without a budget says "Not in the budget". A budgeted cost that nothing was spent on is always in the profit and loss, on screen and in files, so the lines add up. A part of the business whose wages are budgeted in another part says "Can't be compared".

## Finance: five corrections (26/12/2026)

- **The wages of the business itself stay hidden for good** in a month where a property ever had pay, for people who can't see pay. Moving start dates or shifts away no longer opens them.
- **A share of sales is rounded once**, on the screen and in files: £14,899.67 of £17,000.00 is 87.6%, not 87.7%.
- **The Finance report under Reports** covers whole months, 12 at most. Its file name and its record of the download now say those months and that place, not the days asked for. While the figures are being worked out it says so, instead of an error page.
- Messages say "closed" for a month, never "locked".
- No new database change: `20270110100030` to `20270110100080` were changed before release (`private.fin_pay_months` is new in `040`).

## Finance: the profit and loss (26/12/2026)

- **A page for the profit and loss**, for one month or the year so far, one property or the whole business, and one part of the business (rooms, food and drink, events, spa, other). Every line has its amount, its share of sales, and the same months a year before. EBITDA always shows its amount and its margin; gross profit, GOP, profit before tax and net profit do too.
- **Never a blank or £0 for something unknown.** The page says Missing, Not connected, Choose a source, Paid by the business, Not matched, Not complete, Estimate or Hidden, with the reason. A profit names the lines it still needs. Without sales the margin is "n/a".
- **"How this is worked out"** under each profit shows what it is made of and how its margin is worked out.
- **One property ends at EBITDA**, because company tax and net profit belong to the whole business.
- **Closing a month** for the business and for each property: what still stops it, days without takings, confirming that the month is right without them, and closing. Reopening needs a reason and somebody who manages Finance. A closed month says when a record has changed since.
- **Days you were closed** can be marked with a reason, so nobody asks for their takings. This replaces typing £0.
- **Downloads** as Excel, CSV and PDF, from the page and under Reports (a new group, Finance). They are made from the same rows as the page, for the person who downloads them, so they hide the same. Each one is recorded, without amounts.
- **The year before comes after the rest**, so a slow answer never holds the page back; if it fails, the page says so.
- A help guide with pictures. One database change: `20270110100080_fin_report_export` (`log_export()` knows the profit and loss).

## Finance: "See wage totals" (26/12/2026)

- **A new permission, "See wage totals"** (`finance.wage_totals`). Only the Owner role has it to start with. Only somebody with full owner access can add it to a role, or invite or move somebody into a role that has it. The database checks this. Somebody who manages roles and has it can take it off. The warning beside it says that it also reaches people already invited to the role. A new role that starts from another one does not take it along.
- **The page of a role warns** that by comparing wage totals over time, somebody could work out what one person is paid.
- **Without it, and without pay access:** wages and every figure that holds them (staff cost, GOP, EBITDA, net profit and their percentages) are hidden, with the reason. Sales, purchases, gross profit and other costs still show.
- **With it:** totals show once somebody who can see pay has closed the month (see above). A part of the business with fewer than five paid people stays hidden, and so does every total its pay could be worked out from. The set-up has a new question to raise that number. Only somebody who can see pay can bring it back down, never below 5.
- **Wages can be typed in** as a bill or a monthly cost, by somebody who can see pay. Each entry asks "How many people is this for?". A month's typed total shows only when one entry is for at least five people. So a business without Rota or HR & Payroll can show totals too. An empty number keeps the total hidden, and the reason says so.
- **Wages from accounts** show as one total for the property, and only when somebody has said how many people they are for. The upload asks "How many people are the wages in these accounts for?". An empty number keeps them hidden, and it can be added or corrected later without a new upload. The people Taventra Hub knows from the rota no longer open them. Uploading accounts still needs pay access.
- **The wages of the business itself,** from its accounts or typed for the whole business, show to people without pay access only in a month where no property has any wages recorded. Otherwise they stay hidden, and so does the profit that holds them, because the difference could be somebody's pay. Raising the limit or removing a shift does not change that.
- **Locking a month no longer keeps what each person cost.** Locking itself works as before. Two-step sign-in and property limits have not changed.
- **Uploading accounts:** the tick "for that month only" now holds only for the file, the place and the months it named. If any of them changes before you save, you are asked to check the file again. A file with several months shows each account month by month, so an amount cut at its comma can be seen.
- **On a phone, the words at the end of a row** go under its text when there is no room beside it, and amounts stay in one piece. This is for Finance only; other pages look as before.
- No new database change: `20270110100010` to `20270110100060` were changed before release.

## Finance: accounts from a spreadsheet (26/12/2026)

- **Upload a profit and loss from any accounting software** as Excel or CSV: one month, or a column for each month, for one property or the whole business. Brackets, minus signs, Cr and Dr, and separate debit and credit columns are read. Text files may use commas, semicolons or tabs, and a comma or a point before the pence, but never both ways in one file. A row with more cells than headings is refused by name, because an amount may be cut at its comma. Percentages are never read as money. The first sheet that can be seen is read, up to 5,000 rows, 24 months and 700 KB. The file is not kept.
- **Checked before anything is saved.** Each month is compared with the file's own profit, and a difference has to be confirmed. Totals, results, blank rows and unused columns are never counted, and are listed with the reason.
- **You always say that it is one month.** Taventra Hub can't see from the numbers whether a column is a month or the year so far, so every upload has a box to tick that names the months, and nothing is saved without it. When the file has words such as "year to date", or its figures look added up, they are shown above the box. A file is refused only when it names no month above a longer period, joins months in one column, or names another month than the one chosen.
- **The check says what was checked:** that the accounts add up to the file's own profit. A row that may be an account or a total is asked about before saving. Accounts that are left out are shown with their amounts, and the month says how much is left out.
- **A cost of the whole business that a property's accounts have too** is asked about, so it cannot count twice. The set-up has a new answer for each cost: "Paid by both". For pay, only someone who can see pay is asked.
- **Accounts are matched to the lines of the profit and loss** and remembered for next time. Likely matches are suggested, only on lines the person can use; for the others it says who can match them. An account that is not matched stays visible as "Not matched" and counts in the profit; every other figure stays open.
- **On a phone, moving with the Tab key** no longer stops on something hidden behind the top bar or the bottom tabs. This is for every page.
- **One source for a month:** the accounts replace Taventra Hub's own records for that place and month, and are never added to them. The pages for sales and bills say so. Taking the accounts away brings the records back.
- **A new file for a month replaces the earlier one**, which stays on the list. The same file twice changes nothing, a locked month is refused, and two people uploading at once cannot overwrite each other.
- **Pay:** accounts hold wages, so only someone who manages Finance and can see pay can upload or match them. Others in Finance see that something is hidden, not the pay, the unmatched accounts or the profit.
- A help guide with pictures. One database change: `20270110100070_fin_import.sql`. `…020` to `…060` were changed before release to make room for it.

## Finance: the first screens (26/12/2026)

- **A Finance menu**, seen only with permission to see finance and where the module is on. It is off for every business. Its pages ask for two-step sign-in.
- **The start of Finance** shows how far the set-up is and what is missing at each property in a month. Each line opens the page where it is entered. It shows no wages and no profit.
- **Set-up:** eight short questions that can be left and continued on another device. For each figure the business chooses where it comes from and from which month. If typed amounts would stop counting, they are listed first and the change must be confirmed. A cost can be marked as not used, or as paid by the whole business.
- **Monthly sales:** one amount without VAT for each type of sales, for businesses with no till link. An empty box means not entered, never £0.
- **Bills and monthly costs:** add, change and void bills (with a reason), share a bill over its months, credit notes, CAPEX and one-off costs; monthly costs that change or end from a month.
- **After a review of these screens:**
  - What a month still needs is worked out again when takings, stock, events, treatments or repairs have changed, and the page says when that was. If it can't be brought up to date, the page says so and never says that nothing is missing.
  - "Nothing is missing" also waits for days without takings and, for the whole business, for depreciation, interest and tax. A property that has closed is asked about up to its last month.
  - A monthly cost is changed once from each amount, so two amounts can never count in the same month. A page opened before someone else saved no longer overwrites their bill or sales: it says so and keeps what was typed.
  - The set-up starts from the choice that holds now. If a save would replace choices with a later start, it lists them and asks first.
  - Links lead to a page where the entry is accepted: Stock when Stock counts the purchases, and the whole business when it pays the cost. "12 50" is refused instead of being read as £1,250.
  - Depreciation, interest and tax are asked for until the whole business or every property has answered. Only somebody who can open the set-up is told to use it.
  - Monthly sales show an amount that someone else saved while you were typing, and keep what you typed.
  - A changed cost leads to the amount that counts now, or says that there is none. Nothing can be entered at a closed property for the months after it closed.
  - Takings and the other records open at the property chosen at the top of the page, so the list says which one to choose.
- Three help guides with pictures.
- The main menu is slightly tighter between 1024 and 1280 px, so that ten menus fit.

## Finance: the database side of Part 1 (26/12/2026)

- **A monthly profit and loss for each property and for the whole business**, worked out from what Taventra already holds (sales, events, spa, stock, repairs, clocked hours and pay rates) plus the bills and regular costs a business types in.
- **It works for a business with Finance and nothing else:** costs are typed as bills or monthly costs, and sales as one amount without VAT for each property, type of sales and month. Typed sales are one more source: they are never added to takings, events or treatments, and when a month has both the business chooses. Sales by day still need the Rota module. Anything not recorded says it is missing or not connected. It never counts as £0, and the month cannot be locked until it is entered, connected or marked as not used.
- **Costs held by the business are named at the property:** when the business pays the rent, the property's profit says that it is before that cost.
- **Changing who counts a figure never drops a bill quietly:** the bills, monthly costs and typed sales that would stop counting are listed, and must be confirmed.
- **Days without takings are looked for in each type of sales**, on the days of the week it is normally sold.
- **One source for each figure**, so a bill and Taventra's own record are never added together. When both have a figure and the business has not chosen, the figure asks for a choice and names both. A choice has a first day: earlier months keep the source they had, and a till can change in the middle of a month.
- **A cost of the whole business does not hide a property's missing cost** unless the business says that it covers that property.
- **Employer costs** use the published 2026 to 2027 National Insurance and pension figures. The Employment Allowance and the apprenticeship levy are left out. Months from April 2027 say missing until the new rates are published and added.
- **Pay is protected:** see "See wage totals" above for who sees what.
- **A month can be locked.** It keeps its figures, says when its records changed afterwards, and needs a reason to reopen. Days without takings must be confirmed first, and are kept with the lock.
- **Net profit waits for depreciation, interest and tax**: entered, or marked as "none". Until then it says what is missing.
- **Past events and treatments that nobody marked as completed** are pointed out beside the sales figure.
- Six database changes: `20270110100010_fin_module.sql` to `20270110100060_fin_periods.sql`.

## Squeezed text on phones: more pages (26/12/2026)

- **Event prices, Stock and event enquiries read properly on a phone.** A long price or stock level goes under the item's name, where it used to push the name into a thin column and break words in the middle. Short ones stay beside it.
- On an enquiry, an email address, a name or a phone number that does not fit beside its label goes under it, on one line when it fits the full width.
- **An audit's result, a task, an issue, a piece of equipment and a maintenance job do too.** A property, supplier, person or score that does not fit beside its name goes under it. Names were cut into pieces such as "Oak / mere / Hous / e", and a long section name on an audit pushed the page sideways.
- On an audit, "Not answered" goes under its question where there is no room beside it. A long web address in the notes of an audit, a piece of equipment or a job no longer makes the page scroll sideways.
- Nothing changes from 768 px up, and no words, colours or functions change. No database change.

## Crystal-clear phone buttons (26/12/2026)

- **The bar at the bottom of the phone looks like the iPhone's own:** a floating, rounded bar of clear glass with the page faintly visible behind it. Each button is an icon over its name, the open one sits in a glass pill, and the count is a small red badge on the icon.
- Managers and staff now have the same style. The buttons, their order, names, links and counts are unchanged, and so are the colours, the header and larger screens.
- The bar turns solid for people who ask their device for less transparency or more contrast, and buttons do not shrink when pressed for people who ask for less motion.
- Moving through a page with a keyboard no longer hides the chosen item behind the bar, and the "unsaved moves" bar on the rota's day view sits above it.
- No database change.

## Squeezed text on phones (26/12/2026)

- **Four pages read properly on a phone:** Modules by department, Deliveries, a licence and an event booking. A long status or value goes under its text, where it used to push the text into a thin column and break words in the middle.
- Amounts stay in one piece. A very long email address, web address or reference can still break anywhere.
- On an event, the menu's file name has the room it needs beside or above its buttons, and a long status of a proposal, contract or invoice goes under it.
- Nothing changes from 768 px up, and no words, colours or functions change. No database change.

## Staff from another property, and frozen temperatures (26/12/2026)

- **A manager can add someone who works at another property of the business to their own.** People has a button, **Add from another property**: find the person by name, choose the whole property or departments, and add them. It shows a name, a job and where they work, never an email address.
- **Adding someone gives no authority over them.** The manager plans the person's work and times at their own property, and can change or end only that work. Role, access, dates, leave, contract, certificates and records stay with the managers of the person's own property. The rota shows the days the person cannot work, without the reason.
- The person and the managers of their own property are told, and the change is in the audit log. An invitation or import by such a manager follows the same rule.
- When the person stops working at their own property, they become ordinary staff of the one that is left, and stay so when a third property adds them. Changing their departments, or archiving a property or department, does not do this.
- Moving a visitor to another department of the second property, even by the owner, leaves them a visitor. Only taking them out and adding them again puts that property in charge.
- A visiting therapist's leave also shows on the spa's day.
- **Somebody who was deleted and is invited by a different property** starts there as ordinary staff. Their places from before do not come back; the audit log and Deleted people keep them. Invited again to their own property, everything returns as before.
- **A swap that gives back a shift at another property** cannot be approved by a manager who only plans the person's work at theirs. They can decline it.
- **The search shows 50 names** and says when there are more. It looks through everybody, not only the names shown.
- **Days away of people from another property** also show in Working today and on Home. When they cannot be loaded, the rota says so, and nothing is suggested, saved or published until they can.
- The rota, its review before saving or publishing, and the suggestions for a shift say **"Hours at other properties are not included in the rest and weekly-hours checks"** when someone also works where the manager does not see the shifts. This includes the checks for under-18s.
- People whom somebody with access to all properties placed at two properties are unchanged: both managers look after them.
- **Deliveries no longer ask for a frozen temperature.** Frozen readings are logged in the kitchen's checks (Temperatures and checklists). Readings on older deliveries still show; the report leaves the column out when there are none. The suggested HACCP plan and the help guide say the same. Published plans and SOPs are not changed.
- One database change, live since 26/12/2026: `20270107100000_other_property_staff.sql`. It went live before the app, because the People, rota and timesheet pages read what it adds.

## Wage totals stay with their property (26/12/2026)

- **Fixed a privacy gap:** somebody with pay access and two-step sign-in, but only one property, could ask the database for another property's daily wage totals. The screens never offered it. Individual pay was not in those totals. Both functions now refuse a property the person cannot open.
- One database change, live since 26/12/2026: `20270107100100_labour_cost_property.sql`.

## The demo tries again by itself (26/12/2026)

- **Starting the public demo** is tried up to three times when the database is too busy to finish, and the visitor is told. Before, one slow start showed "The demo isn't available right now".
- When something goes wrong, the button never stays on "Preparing your demo…", and leaving the page stops the retries.
- **Expired demos are deleted by a job four times an hour**, not by the next visitor who starts one. With 20 waiting, that visitor's start took seven times as long.
- **Two starts at once open the same demo.** Before, one visitor could get two.
- **A visitor who comes back after a day gets a new demo.** Before, they could get an error.
- One database change, live since 26/12/2026: `20270106100060_demo_start_cleanup.sql`.

## Look and wording fixes from the full check (25/12/2026)

- **Every drop-down shows its arrow again**, in light and dark, and long choices no longer run under it.
- **On a phone:** the order list shows what is in stock, the par and the cost under each item; Timesheets no longer scrolls sideways; the open tab is always on screen; long names of SOPs, briefings, handovers and spa bookings are shown in full.
- **An empty page says where your records are.** With more than one property, Housekeeping, Spa, Events, Stock, Maintenance equipment and Food safety say which property is showing, where the records are, and offer a button to change to it.
- **People and Staff** are in name order, have a search, and link to each other. When a search finds nobody, Staff names the property it looked at and offers the People list to those who may open it. Staff has **Invite someone** for those who may.
- **The Action Centre says what each number and date is** ("Due 24/12/2026, 22:00", "1 cover open"). Only Overdue and Critical are red.
- **Operations, Food & Beverage and the other area pages** underline their menu, and Today's Plan and Today at a glance match the boxes around them. Same figures.
- **Previous and Next look the same** in the events calendar, the spa diary and Timesheets as on the rota.
- **The spa is left out of the menus, All pages, search and Home for people who cannot open it.** They saw "You can't open the spa here" before. Nobody's access changed.
- **Pages are called what the menu calls them:** SOPs (also under Approvals), People, Staff, Website enquiries, HR & Payroll.
- **Plainer words:** the spa's data protection assessment (DPIA) is explained where consultations are switched on; the waitlist buttons say **Mark as offered** and **Mark as booked**; New starters no longer says 90 days in one line and 120 in the next; a property without a HACCP plan offers **Start a plan**; dates with no leave are listed once, with the property when they are not for all of them.
- **Events:** Starts and Finishes share a row in the booking form, and pages inside a booking keep the way back to it.
- **Public pages** have one main heading and a proper title each. Spa online booking says "Book a spa treatment at …".
- No database change.

## Security audit fixes (25/12/2026)

- **Signing in goes straight from your browser to the sign-in service**, so one person's wrong guesses cannot stop everybody else signing in. It looks the same.
- **Two-step sign-in cannot be skipped.** With an authenticator app, nothing opens until the code is entered. The code page now has **Sign out**.
- **Adding an authenticator app asks for your password**, and you get a notification when one is added.
- **The Console** asks its admin to set up two-step sign-in, and insists on the code once an app is set up.
- **Changing your password while signed in asks for the current one.** Reset links work as before.
- **After the code you always arrive somewhere:** a download link opens your business's home instead of leaving the code page on the screen.
- **"Keep me signed in" lasts 30 days on Safari too**, although signing in now happens in the browser.
- **"Try again" on the error page** loads the page afresh when the tab is older than the site.
- **Spreadsheet imports** refuse files that unpack to more than 20 MB, or that ask for billions of cells, with a clear message.
- **Negative numbers in CSV downloads are numbers again**, without an apostrophe.
- Also: sign-in cookies are sent over https only, pages whose address ends like a picture keep their security headers, notifications are sent only to browsers' own services, and an invited person's email is no longer in the sign-up address.
- Four database changes, live 25/12/2026: `20270105100000` to `20270105100030`. The app works with and without them.

## Fixes from the full functional check (25/12/2026)

- **Forms keep what you typed.** When something is refused, every form keeps its text, lists and ticks. After a save, lists and ticks show what was saved, so saving again does not put the old choice back (a person's role, the kind of equipment). Passwords are still cleared.
- **Leave.** Before you approve, the request shows how much holiday is left afterwards, and says so when it goes over. If the person is on the rota, choose to keep the shifts (as before) or make them open. The answer says how many shifts are left and links to the rota, also when several requests are approved together. Shifts in a department you cannot see are given as a number, before and after, so you can tell that manager.
- **Stocktakes keep what moved.** Deliveries and waste entered after an item was counted are added to the count, not lost. The difference is worked out for the moment of counting, and the stocktake says when this happened.
- **Links go to the right page.** A spa request opens from the Action Centre and from older notifications. People are linked only to pages they may open.
- **Audits.** People who cannot carry out audits no longer see a start button that refuses them.
- **Pay.** An hourly rate below the minimum wage for the person's age is saved with a warning.
- **Shift swaps.** You are told when you already work at that time, before you take the shift.
- **Food safety.** New equipment is not overdue for a check from before it was added. Accepting chilled food above 8 °C without noting an issue gives a warning. A supplier decision needs dates that make sense. A HACCP control point with no records linked says so instead of "No problems".
- **Names.** Two departments at one property, or two skills, cannot get the same name. Where two properties each have a "Kitchen", business-wide filters name the property.
- **Smaller ones.** Upper limits for event prices, deposits and payments; clearer messages for licences, dish costing, checklist readings and bookings saved in two tabs; a certificate cannot be issued in the future; creating a role is confirmed; totals in PDF reports stay on one line; downloads are named taventra-hub-….
- Six database changes, live 25/12/2026: `20270106100000` to `20270106100050`.

## Security and reliability fixes from the full check (25/12/2026)

- **Managers change only the people they can reach.** Somebody who manages one property can no longer suspend, bring back or change the role of a person who works only at another one, or who has no place of work yet. People with access to all properties still manage everybody. Moving a whole role is refused when some of its people are outside the caller's reach.
- **Giving somebody a place of work follows it too.** A manager can add a property or department only for people they already manage. People who work elsewhere, or nowhere yet, are added by somebody with access to all properties; their page says so. Moving somebody to another property makes that one their home workplace; before, they were left without one. Invitations and the staff import place new people as before.
- **An expired invitation no longer blocks a new one**, wherever it was for. An open one still does, and the message says so without naming the property. The import marks that row and sends the rest.
- **Invitations follow the same rule.** A property manager invites into their own properties and departments, and sees and withdraws only those invitations. An invitation without a property needs access to all properties. The form and the import offer only the places the person may use. Withdrawing an invitation that has already gone now says so instead of reporting success.
- **Clock-in tablet: a right PIN no longer hides wrong ones.** Five wrong PINs in a row still pause the tablet for 2 minutes. Ten wrong ones in 15 minutes now pause it too, whatever is entered in between. Pauses that follow one another within an hour last 5, then 15 minutes.
- **One room, one event**, also when two people confirm at the same moment.
- **A business always keeps an active owner**, also when two owners act on each other at the same moment.
- **Spa voucher codes come from the secure generator.** They look the same, and existing vouchers keep working.
- **A demo never uses the live AI service**, even once live answers are switched on. It keeps its practice answers.
- **Two links are checked when they are saved:** a checklist's current version and an SOP draft's category must belong to the same business.
- Twelve database changes, live 25/12/2026: `20270104100000` to `20270104100090`, `20270105100040` and `20270105100050`.

## Events invoices and payment records (25/12/2026)

- **Deposit, part payment and final invoices from a booking.** The new tab **Invoices** starts from the accepted contract or proposal. The final invoice charges the final number of guests, never fewer than the agreed minimum, and takes off the deposits and part payments already invoiced, with their VAT.
- **Numbers without gaps.** Each property has its own prefix and series, shared by invoices and credit notes. A number is given only when an invoice is issued. After that it can never be changed or deleted: a credit note, with a reason, corrects it.
- **VAT is added up, never decided.** The business chooses the rate of every line; one that is not chosen stops the invoice. An invoice shows each line without VAT, a table for each rate, and the tax point. A business without a VAT number has invoices that do not mention VAT.
- **Payments are recorded, not taken.** Payments and refunds are written down with their date and how they were made. A wrong entry is reversed with a reason and stays on the list. The list **Event invoices** shows what is overdue, due this week and paid, and an overdue invoice appears in My work.
- **Money kept for another invoice** is moved with a refund on one and a payment on the other, both marked "Moved between invoices". "Deposit paid" on the booking follows its deposit invoice, unless somebody typed a day by hand.
- **A credit note has the VAT of the invoice it corrects**, also when the business has registered or deregistered since. A draft that is not needed can be discarded.
- **Two files for the accountant** (CSV): invoices and credit notes with one row for each VAT rate, and payments and refunds. Every download is recorded.
- **New permission "Issue invoices and credit notes for events…"**, for Owner, Admin and General Manager to start with. Other events managers see where an invoice stands, without its amounts. Somebody who has only this permission can read bookings, enquiries, proposals and contracts, and change none of them.
- Taventra Hub sends no invoice and takes no payment. New help guide **Send event invoices and record payments**.
- Five database changes, live 25/12/2026: `20270103100000` to `20270103100040`. The demo shows its two examples, marked "Demonstration: not a real invoice", at its next rebuild.

## Events proposals and contracts (25/12/2026, live 25/12/2026)

- **Managers can send a priced proposal or a contract from a booking.** The new tab **Proposals and contracts** starts from the booking's own details, takes lines from a price list or typed by hand, and adds a deposit and payment dates. The total and the VAT are worked out for them.
- **The organiser reads it on a private link**, without signing in. They can print it, and accept it with their full name and a tick. Their name, the time and the version are kept. Accepting never confirms the booking: the manager is told and confirms it.
- **What was sent never changes.** A change makes a new version, and the older link says it has been replaced. A link stops when it is withdrawn, after its "valid until" date, or when the booking moves or is cancelled. A paper signature can be recorded instead.
- **Accepted lines can be copied to the function sheet** once, after what is already there.
- **Settings:** business details and VAT, a price list and contract terms for each property. Terms are the business's own: Taventra Hub gives empty headings and says to have them checked by a solicitor.
- Taventra Hub sends no email and takes no payments. Only people who manage events at the property see any of this.
- New help guide **Send event proposals and contracts**. Pages inside a booking keep their link back to it on computers too.
- **Nothing is sent unread, and an old page cannot undo an acceptance.** Sending is refused if anything changed since the document was checked. A booking form or function sheet opened before the contract was accepted, or before its lines were copied, asks you to open it again instead of wiping them.
- Five database changes, live 25/12/2026: `20270102100000` to `20270102100030`. The demo shows its example at the next rebuild.

## An alert when an event enquiry arrives (25/12/2026, live 25/12/2026)

- **Managers are told straight away** when somebody sends an event enquiry from the website: a notification under My work, Updates, and on the phone for those who turned phone notifications on. It goes to exactly the people who can answer enquiries at that property. The 24-hour reminder in My work stays.
- The title gives the type of event and its date, so several can be told apart; inside are the number of guests and the property. It never shows the visitor's name, contact details or message.
- The help guide **Take event enquiries on your website** says so.
- One database change, live 25/12/2026: `20261231100000_ev_enquiry_alert`.

## Help button on Home and the rota, tidier sign-in pages (25/12/2026)

- **Home, the staff Home, the rota and the rota print page now have the round "?" button**, like every other page. On the staff Home it opens **Your first shift**. The button is never printed.
- **Company details that are not known yet are left out** of the footer on the public pages, instead of "to be added before launch". Each one appears by itself once it is filled in. In the legal pages, table rows and list lines that only give a missing detail are left out as well; sentences are unchanged. The missing details are listed as required before launch in `docs/LAUNCH_REMINDERS.md`.
- **Sign-in pages:** "Data stored in London" is removed. The legal pages still say where data is held.
- **No company claim:** Tanzfinity LTD is not registered yet, so the footer, sign-in pages and legal pages name only Taventra Hub, with no "registered in England and Wales" or registered office. The legal pages keep the postal address. A test stops the claim coming back before the company exists.
- No permission or database change.

## Events online enquiries (25/12/2026)

- **People can ask about an event from the business's own website.** One form, used as a link, a button, or inside a page. It asks for the event type, date, guests and contact details. Visitors never see prices, rooms or other bookings, and get a reference and the venue's phone number. Off until a manager switches it on for a property (Events, Settings, Website form).
- **Events has an Enquiries tab:** new enquiries with the rooms that are free that day and big enough. **Start a booking** opens the booking form filled in; **Decline** and **Mark as spam** can be undone. An enquiry never holds a room. Taventra sends no email to the visitor.
- **My work** reminds events managers about an enquiry with no answer after 24 hours. **Reports, Summary, Costs** shows enquiries, time to answer and share won, by month and event type.
- Enquiries are deleted after the months the business chooses (12 to start, 3 to 36); spam after 30 days. A booking keeps its own details.
- The spa form's general parts moved to `src/core/visitor`, shared by both forms. The spa form is unchanged.
- Five database changes, live 25/12/2026: `20261230100000` to `20261230100040`.

## Help Centre completed (25/12/2026)

- **Every page now has a guide.** 16 new guides (52 in all), including **Start from nothing: set up your business**, **Take event enquiries on your website** and **Your first shift**. The website guides say who pastes the code and where it goes in WordPress, Squarespace and Wix.
- **166 new pictures (219 in all)** with numbered markers, taken from the local demo business with fictional people. 53 of the 276 steps have none: most are advice or link to an illustrated guide; a few show a secret or need data the local demo does not have.
- Older guides corrected where a menu, tab or button had a different name, and steps can now link to the guide with the detail.
- Tests: every page of the app must have a guide, bold words in a guide must exist in the app, and every picture must be used.
- Help content, its picture script and its tests only: no screen, permission or database change.

## Events calendar and holds (25/12/2026, live 25/12/2026)

- **Events has a Calendar tab:** the whole month for every room, or a week with one row per room so free rooms are easy to see. On phones it is a list by day. Managers choose a free day or room to start a booking there, with the date and room filled in.
- Confirmed bookings have a solid edge, provisional ones a dashed edge, and enquiries have no box. The status is always written too. Team members see confirmed and completed events only, as in the list.
- **Hold until:** set a date on a provisional booking and My work reminds the events managers on that day to confirm or release it. The room is never released automatically.
- Two database changes, both live: `20261229100000_ev_hold_until` and `20261229100010_ev_hold_attention`.

## Three small fixes (25/12/2026, live 25/12/2026)

- **Landing page:** the Events phone picture shows today's Events list, with all five bookings in view.
- **Sign-in page:** when a session runs out, the number of waiting items kept in that browser tab is now cleared. Signing out already cleared it. It was a number for that person only, and the app never showed it to anyone else.
- **Settings:** Modules and Roles say "Manager Assistant" instead of the old name (migration `20261228100000_manager_assistant_wording`, wording only).

## "Page not found" keeps the menus (24/12/2026, live 24/12/2026)

- **A mistyped address inside a workspace now shows "Page not found" with the menus**, so people can carry on; before, it was a bare page. Signed-out visitors are asked to sign in, as on any workspace page. A business you do not belong to still shows the plain page.

## Rota weather no longer cut off (24/12/2026, live 24/12/2026)

- **The weather picture in each day's heading always fits.** On laptops and tablets it slid under the next day, worst with two-digit or minus temperatures. The lower temperature now sits under the higher one, and in narrow columns the weather goes under the day. Very wide screens look as before.

## Sunrise on the rota grid and the spa diary (24/12/2026, live 24/12/2026)

- **The rota wears the Sunrise colours** (owner request), light and dark: week grid, day view, phone day list, staffing chart, stats, 2 weeks and Dates. Peach head row, cream column for today, plum links and buttons, mauve leave; breakfast, lunch and dinner are gold, peach and mauve; rain and snow are plum and rose instead of blue. The key matches: "Training" is now the colour of the cap on the shift.
- **The spa diary too:** booked gold, confirmed mauve, checked in green, and plum stripes while a room is made ready. Completed, cancelled, no-show, clash, blocked and closed keep their patterns. The words are always shown. The help guide names the new colours.
- Colours only: layout, wording and behaviour are unchanged. Department colours and everything printed stay as they were.

## Home header pictures in Sunrise colours (24/12/2026, live 24/12/2026)

- **The nine drawn pictures for the top of Home are redrawn in plum, mauve, rose, peach and cream** instead of navy and teal: Aurora, Tide, City at night, Coast at dusk, Mountain lodge, Botanical, Contours, Facets and Classic (was "Classic navy"). Same scenes and same saved choices; text on them stays white.
- White text is at least 4.5:1 wherever it sits, measured on the drawn pictures. A test keeps navy, teal and green out of them.
- `scripts/backgrounds/generate.py` now also draws the sign-in panel's Sunrise lines; both sign-in files are unchanged.

## Sunrise on the other public pages (24/12/2026, live 24/12/2026)

- **Sign-in and the pages around it, invitations, help, legal, integrations, the demo entry and "Page not found" wear the Sunrise colours**, light and dark, to match the landing page and the app: cream ground and header, plum buttons and links, peach strips. The dark panel beside sign-in is plum with rose lines and a peach glow; the numbers on help pictures are plum.
- Colours only: layout, lettering, corners, wording, links and forms are unchanged. Buttons lose their glossy edge and cards their blue shadow, as in the app.
- The logo and the partner logos keep their colours. The landing page, the rota board and printed pages are unchanged.
- **Admin pages, spa guest booking (page, website embed and "manage my booking"), the clock-in tablet and the general error page** wear them too, and so does the shade over a Home header photo. A spa's own button colour still wins. The browser bar and the installed app's opening screen follow.
- **Information notes, tips and small "New" or "Demo" labels** are mauve everywhere instead of the old blue. The rota and the spa diary's "confirmed" keep their blue.
- **Tick boxes and round choices** take the button colour; several turned the browser's own blue when ticked.
- **Help on phones:** "Sign in" no longer touches the logo.

## Spa treatments kept per property, clearer Events list on phones (24/12/2026, live 24/12/2026)

- **Fixed:** saving "Who does what" at one property removed those people's treatments at every other property. Each save now changes only the property on screen, and needs spa set-up rights at that property alone. Migration `20261227100000_spa_who_does_what_property`; `spa_test.sql` S21 (21/21).
- **Events list on phones:** the title has the full width of the row, under the date and time, so long names are no longer split mid-word. Computers look the same.

## Sunrise landing page (24/12/2026, owner approved; live 24/12/2026)

- **The public landing page wears the Sunrise colours** (owner request): cream ground, the cream to peach to lilac band behind the opening section, plum buttons and links, peach, lilac and cream feature cards, and plum bands. Layout, wording, links, forms and movement are unchanged, and the page still stays light when someone has saved the dark theme.
- **The three phone screens are retaken** in the new look, from the fictional Oakmere demo on a local copy.
- The logo keeps its colours. Sign-in, help, legal, integrations, demo and booking pages are unchanged.

## Sunrise and simpler menus (24/12/2026, owner approved; live 24/12/2026)

- **New look:** the owner's Sunrise colours and lettering in the signed-in app, light and dark. The rota grid keeps its design and department colours. The logo, public site, booking pages, clock-in tablet and printed pages are unchanged.
- **Menus in words:** Home, Operations, Food & Beverage, Events, Rooms, Spa, HR & Payroll, Safety & Compliance, Reports and All pages. Phones have Home, My work, Rota and Menu. Staff keep their own phone layout.
- **Home** shows four figures, what needs you, and today. Everything else can be added with Customise.
- **My work** is one list for checks, approvals, team matters and updates. Leave can be approved or declined on the row.
- **Reports** has the figures by area and one row for each report.
- **Cleaner pages everywhere:** one box for each list, one main button, 25 rows then "Show more". No record, feature or permission was removed.
- **Agreed tidying:** no "Everything else" list on My details on a computer; no link-only boxes on department pages; timesheet break buttons open from "Correct"; the spa's "Who does what" starts with therapists and has one Save; test-only connections are hidden from customers.
- **Fixed:** opening a licence no longer crashes.
- **Help guides** match the new menus, with every picture retaken. "Use the Action Centre" replaces the guide to the old Today page.
- **Release fix:** the first build went live with the new pages and the old colours, because Vercel restored the last build's cache and Turbopack reused the old stylesheet. Builds no longer start from saved work (`next.config.ts`, guarded by `src/lib/build-cache.test.ts`).
- **Dependency:** `unzipper` (used by the spreadsheet library) moved to 0.12.5 for security advisory GHSA-2756-j7rr-9464. The app does not use the affected part. Its optional Amazon storage add-on is replaced with an empty file (`src/lib/empty-module.ts`).
- **Spa booking test:** it failed when the test day fell on a Sunday, because an earlier step left the pretend spa closing at noon. Real bookings were not affected.
- No database change.

## Spa online booking (23/12/2026, owner approved; live 23/12/2026)

- **Guests can book a spa from the business's own website.** Spa set-up → Online booking gives a link, a button, a booking screen that sits inside the page, and a fixed box for sites that allow no scripts. Only the websites a spa lists can show the screen inside a page. Off for every spa until someone with `spa.manage` switches it on.
- **Requests or straight in.** By default a request holds the time and waits for staff to accept or decline it, on Bookings, the spa dashboard and the Action Centre. A spa can accept bookings automatically instead.
- **Guests see free times only,** worked out from published therapist shifts, rooms, opening hours and the diary. They get a private link to see or cancel the booking. No sign-in, no health questions, no card payment, no email.
- **Package price for more than one guest:** a package booked for two is now saved at twice the price. The booking panel already showed that total, but the saved booking held one price. No live package booking existed when this was checked on 23/12/2026.
- **Demo:** the showcase spa gets two weeks of published therapist shifts, online booking and two waiting requests at the next rebuild.
- Seven database changes, `20261225100000` to `20261225100060`: applied to the live database on 23/12/2026, before the new app. No spa has it switched on. To close every booking page at once: `docs/rollback/2026-12-23-spa-online-booking.sql`.

## Small fixes (23/12/2026, owner request; live 23/12/2026)

- **Staff email addresses (first of two releases):** supervisors, managers, HR and the owner see colleagues' addresses; other staff see only their own. People with no name saved show as "Unnamed colleague" everywhere, including exports, notifications and the clock-in tablet, never as an address. The second release closes the column in the database.
- **Food safety equipment can belong to a department.** Its alerts go to that department and to the people who run the whole property. With no department, or nobody there who can deal with an alert, everyone is told as before.
- **"Could not load" instead of empty** on deliveries, equipment, allergen dishes, ingredients and suppliers, the allergen card, cleaning, HACCP, records, temperatures, the clock page, today's clock-ins, shifts without a timesheet, the cost comparison and clock-in photos.
- **Spa diary:** a block can be changed (time, room or therapist, reason) instead of removed and added again, and can run past midnight; it shows on both days. Somebody working from an out-of-date screen is told, and nothing is overwritten.
- **The Overview opens at once while the Action Centre is slow.** Only the parts that show its items wait, and they say so. Same number of database calls.
- Six database changes, applied before the new app: `20261224010000`, `20261224010010`, `20261224020000`, `20261224020010`, `20261224030000` and `20261224030010`.

## Spec sheet clean-up (22/12/2026, owner request; live 22/12/2026)

- **Removing or replacing an allergen spec sheet also deletes the old file.** Before, the file stayed in storage with nothing pointing to it. Only people who manage allergens can delete one, and never while an ingredient uses it. Approvals are not affected: they keep no link to the sheet.
- One database change, applied before the new app: `20261223270000`.

## Fix release (22/12/2026, owner request; live 22/12/2026)

- **Clock-in tablet:** PIN attempts are checked one at a time, so many guesses sent at the same moment can no longer get past the two-minute pause after five wrong PINs.
- **"Could not load" instead of empty.** Spa appointments, allergen lookup, check, chart and dish pages, temperatures, cleaning, inspection records, timesheets and holiday requests say so when a read fails; before, they could show "nothing here", "Not set" or zero. Allergen approval, timesheet approval and downloads wait for a full read.
- **Rota templates** are saved whole or not at all. Before, a refused shift left an empty template behind.
- **Uploads of allergen spec sheets and supplier documents work.** Every upload was refused, because the storage rule compared the wrong name. Supplier documents can be uploaded only by the people who may record them: the kitchen, and people who cover every property.
- **Saving after a failed read can no longer wipe a record.** If an ingredient's allergens or suppliers, or a spa treatment's therapists or equipment, do not load, the page says so and offers no form; before, Save would have stored them as "not checked" or empty.
- People who belong to two businesses: handover, staff, rota, clock-in and SOP actions also check the business they are in.
- Small faults: "Manager Copilot" reads "Manager Assistant"; "Fully compliant" reads "Up to date"; Save buttons line up in spa set-up; a floor called "First floor" no longer shows as "Floor First floor".
- Three database changes, applied before the new app: `20261223260000`, `20261223260010` and `20261223260020`.

## Lighter Action Centre search (22/12/2026, owner request; live 22/12/2026)

- **The Action Centre prepares only the lists the person may see.** It was one large query of 56 parts, all prepared on every new database connection. Each part now runs on its own, and only when the person has the module and permission that part already needed. The same items show for everyone, in the same order.
- First visit on a new connection, on the local copy: team member 155 to 88 ms, supervisor 165 to 93 ms, department manager 171 to 128 ms, head chef 190 to 149 ms, general manager 210 to 189 ms, owner 194 to 175 ms. Repeat visits: between nothing and a quarter less. Owners gain least because they may see every list.
- One database change (`20261223250000`); no new version of the app.

## Lighter pages for the database (22/12/2026, owner request; live 22/12/2026)

- **At most four database calls at a time per page.** Each extra simultaneous call opened another connection, which had to prepare every access rule again. The rest wait their turn, in order.
- **Menu counts are read once a minute for every area**, not once per area. The Action Centre, SOP list and area dashboards give the tabs the list they have already read, so the slow query no longer runs twice there. A failed read still shows no count, and an older list never replaces a newer one. Counts are cleared when someone signs out.
- **"Who's working" shares its reads** (shifts, clocking, breaks, leave) with the other cards on the Overview and Today.
- **The Requests tab shows no count when your own requests cannot be read**; before, it could show one that was too low.
- Database processor time per page as the owner, on the local copy: Overview 754 to 487 ms on new connections and 440 to 256 ms on used ones; Action Centre 479 to 319 ms and 394 to 253 ms. Overview calls 40 to 36. With the database slowed to 5% of a processor, the Overview still took about 15 seconds instead of 17, and the Action Centre query still timed out at times: the size of the database remains the main limit.
- No database change and nothing new on screen.

## Department dashboards and the spa diary board (22/12/2026, owner request; live 22/12/2026)

**Department dashboards**

- Anyone whose workspace is a department now lands on that department's dashboard after sign-in, and Home goes there. Links to a page still open the page. Owners, general and duty managers and whole-property people keep the Overview; staff keep their home page.
- The spa opens on today's diary; every other department opens on today's rota (who is on, times, breaks, gaps). The other cards follow the kind of department. People with two or more departments start on their main one and can switch.
- "Needs attention" loads last and on its own, with "could not load" and "Try again". A failed read says so and is never shown as empty or zero.
- The menu, search, counts, Action Centre and notifications follow the person's departments.

**Department limits in the database (leaks closed)**

- **Spa:** with no spa department chosen, any manager could read and change bookings, guests, vouchers and set-up. Now only the spa's department, its named therapists and whole-property people can. The spa department is chosen automatically only where it is certain.
- **Rota:** other departments' draft shifts, history, published versions, override reasons, comments and tags; budgets and sales forecasts; under-18 birthdays. **Briefings** of other departments.
- **Events:** contacts, prices and changes are for the events team. **Housekeeping:** room set-up and lost-property owner details are for housekeeping.
- **Licences** are for the property's management. **Refusals** are read by the bar and restaurant. **Stock** costs, items and count sign-off are for the kitchen and bar. **Repairs** are managed by maintenance, and their cost is no longer readable by everyone at the property. **Takings** are for people covering the whole property. Reports and downloads follow the same limits.
- **Checklists** for every property are changed only by people who cover every property. A checklist can now name a department, so its alerts reach that department only; existing checklists name none until someone chooses.
- After a security review: notes in the Action Centre are read directly only by the owner, the last editor and whole-property managers. A department's checklists are changed only by its managers or whole-property people; everyone can still read and complete them. Prep lists are changed by the kitchen, and the 86 board by kitchen, bar and restaurant. Opening hours, time bands, blackouts, calendar events and clocking set-up need whole-property cover. Tasks can be filed only under a department you work in or run. Removing a property's last department of a kind warns first.
- Someone who runs only departments sees only the people who work in them in Staff, Skills, search, the rota's two-week and month views and Settings, People. Other people's hidden records are no longer shown as "0 of 6", "Not yet" or "0 h". The restaurant, kitchen and bar pages say whose shifts they count.
- A page your role doesn't include says so, with a way home, instead of "Something went wrong".
- Rota managers no longer see, rename or delete another department's saved rota templates, or remove a staff tag worn in other teams. When the rules refuse a deletion, the screen says so instead of "deleted".
- A department manager can no longer change the kitchen's food-safety equipment, cleaning schedule, HACCP plan or supplier approval, or close, cancel, approve or rewrite another team's audits. That is for the kitchen (food safety), whoever started the audit or made the template, and whole-property people. Everyone still reads and records as before, and the screens say who to ask. Migrations `20261223240010` to `20261223240030`; suite `department_audits_food_safety_test` 23/23 (6/23 before).
- The maintenance pages and the week plan now say when a list could not load, instead of showing it as empty.
- Still open: colleagues' sign-in email addresses can be read by anyone in the business (separate plan, `docs/superpowers/plans/2026-12-22-staff-emails-privacy.md`).

**Spa diary board**

- A move, Undo or cancellation from a screen that is out of date no longer overwrites a colleague's change: it is refused, says so, and the diary shows the booking where it is now. Blocks hidden under a booking can be reached and removed, the diary stays open when the connection is lost, keyboard focus is kept, bookings over midnight show on both days, and phones down to 320 px fit.
- Booked is grey, confirmed light blue, checked in green, always with the status in words. "Confirmed" is a new step; existing bookings start as booked.
- Managers can block time for rooms and therapists (new permission `spa.block`), and add several thermal suite bookings at once.
- Bookings can be dragged to a new time, therapist or room, by mouse, by press and hold, or with a Move button, with Undo. The database decides every move.
- Thermal sessions are no longer reported as missing a therapist.

**Action Centre speed:** two helper functions are planned once per call; about a quarter faster on a new connection and about half the time on a warm one for a department manager (local harness).

## Records nobody owns: managers only (22/12/2026; on the live database)

- The same fault as the repairs one below, in six more database functions. Any member of the same business could call them to close an audit action, or tick an event task, that nobody was assigned to. Once the account of the person who made it had been deleted, they could also cancel an audit or a stocktake, withdraw an event menu, or add a note to a refusal. Other businesses were always refused.
- Database: migration `20261222160010_records_without_an_owner`. Suite: `records_without_owner_test` 8/8 (6 of the 8 checks fail without the migration).

## Repairs: only managers change a job nobody is assigned to (22/12/2026, owner approved; on the live database since 22/12/2026)

- With nobody assigned, the permission check was skipped, so any member of the business who called the database function could mark any unassigned job as fixed or waiting, with a cost, at any property. The app never showed them a button for it. Other businesses were always refused. The person assigned and managers work as before.
- Database: migration `20261222160000_mt_unassigned_job_status`. Suite: `maintenance_test` 13/13 (M13 fails without the migration), also passed on live with the catalogue and table grants suites.


## Spa appointment load errors (22/12/2026)

- A failed status or treatment read on a spa appointment now shows "Could not load the consultation status", instead of "not needed" or no consultation card. A failed appointment read shows a load error, instead of "Page not found".
- The same page now says so when the consent record, consent form, consultation settings, consultation questions or history could not load, instead of "not recorded", "switched off" or an empty list. Consent can be recorded only once the consent record has loaded.
- Spa set-up: each room capacity box now names its room ("Willow Room: guests at once"), so rooms can be told apart.
- `spa_test.sql` S1: the "nobody has `spa.consult` by default" check covers the default role templates and the test's own two businesses, so a business that chose to give the permission (the Oakmere demo Owner) no longer fails it on the live database.

## Landing page: "Made for busy shifts" phone band and a new "See Taventra in action" (22/12/2026, owner request; live 22/12/2026)

- The long "What Taventra Hub does" section (added 21/12/2026, never on the live site) is removed with its menu link: the owner found it far too much text.
- One new dark band in its place, with three real phone screens from the Oakmere demo: log a fridge temperature, mark a room ready, check what is coming up.
- **"See Taventra in action"** is now one sheet in two halves: six things a venue can do, each beside an example of the result in the app, and the request form filling the other half. The form itself, its fields and its checks are unchanged. The rest of the landing page is unchanged.

## Fixes from the checks before going live (22/12/2026; live 22/12/2026)

- **Spa free times** no longer stop mid-afternoon: one time per quarter of an hour, to the end of the day.
- **Expired voucher:** the desk is told that only a spa manager can accept it, instead of a general "no permission" message.
- **Performance summary:** complaints and recovery cost only count the departments a manager can reach.
- Spa exports download reliably in Safari; blank equipment units count as 1.
- Live database: all 35 migrations applied 22/12/2026 (369 to 404). Three (`spa_attention_waitlist`, `performance_summary_departments`, `spa_expired_voucher_message`) went on as short patches that give exactly the same functions as the repository files.
- Database: migrations `20261222140600`, `20261222140700`. Suites: `performance_summary_test` 15/15, `spa_booking_test` 51/51.

## Showcase demo: staff and guest features (22/12/2026; live 22/12/2026)

- The demo step `private.demo_staff_and_guest` adds people in two departments, courses to do (overdue, to do, done) and guest complaints put right. The landing page no longer marks spa bookings "Coming soon".
- Database: migration `20261222150000_demo_staff_and_guest`.

## Review fixes: staff roles, departments, spa vouchers, courses (22/12/2026; live 22/12/2026)

- **Standard roles can be archived but no longer deleted** (Head Chef, HR & payroll, ...): they cannot be recreated, and allergen approval lives only on Head Chef, so deleting it would have left the business unable to approve allergens. The delete card shows for custom roles only. "Move everyone to another role" leaves deleted people on their old role.
- **Main department per property is its own field** (`employee_assignments.is_main_department`). `is_primary` again means the person's home row only, so choosing a main department at a second property (or accepting a second invitation) no longer moves their sickness cost, performance summary or new-starter figures to that property. The person page, people list and rota read the new field. Accepting another invitation never makes a second main department at a property.
- **Spa:** a treatment voucher on a couples package booking always pays for the priced line (it sometimes landed on the second guest's £0 line and the booking failed). The booking page shows no contact details, instead of an error, when you can book in another spa department only.
- **Courses and qualifications:** only "Add certificate" links a certificate to an item; a direct change of the link is refused.
- Database: migrations `20261222140000`–`20261222140500` (applied to live 22/12/2026). Suites: `staff_roles_test` 13/13, `multi_department_test` 14/14, `spa_booking_test` 51/51, `assigned_qualifications_test` 10/10; all 109 suites pass on the local harness (PostgreSQL 16).

## Landing page: full width and every function explained (21/12/2026, owner request)

- **Full width:** the landing page and its header now span the whole screen, with side padding of 16 px on phones, 32 px on tablets, 48 px from 1024 px and 64 px from 1440 px (the 1,200 px centred column is gone). The header keeps the logo on the left and the actions on the right across the same width. The logo is unchanged.
- **No narrow centred text:** on wide screens the hero puts its text on the left and an existing photo with two app cards on the right; the department intro puts the title beside its lead; the closing band puts its message on the left and the buttons on the right. Phones keep the centred hero.
- **New "What Taventra Hub does" section** (`#functions`, also in the header's Features menu): every function, grouped by the app's header areas (Operations, Food & Beverage, Events, Rooms & Spa, People & Pay, Safety & Compliance, Reports & Insights, Set-up and connections), each with a short description and a few points, taken from the modules, help guides and roadmap. Manager Assistant says "Early access"; spa bookings, vouchers and the waitlist say "Coming soon" (live 30/12/2026).
- **Platform card:** "Spa and leisure" now says "Available now" (Spa & Wellness v0 has been live since 16/12/2026).
- No change to links, forms or app functionality. Checked at 360, 768, 1440 and 1920 px, light and dark: no sideways scroll, 0 axe violations; `e2e/landing.spec.ts` 15/15 against a local build.
## Staff profile: courses and qualifications to do (22/12/2026, owner request; live 22/12/2026)

- **People & Pay → Staff → a person → "Courses and qualifications to do"**: anyone with `staff.manage` (owner, admin, HR & payroll, managers within their department) adds a course or qualification the person must do, with an optional provider, "complete by" date, notes and qualification type. Each shows **To do**, **Overdue** (after the complete-by date) or **Done**.
- **Add certificate** on each item uses the same fields as the existing certificate form (name and issuer default to the item's own) and marks it done; the certificate appears under Certificates and qualifications as before and, with a type, counts for the competency check. Removing that certificate puts the item back to do. The person sees their own list read-only.
- Records only: no course content or learning of any kind.
- Database: migration `20261222110000_assigned_qualifications` (applied to live 22/12/2026). New suite `assigned_qualifications_test.sql` 10/10 on the local harness (PostgreSQL 16), with competency 16/16, staff documents 16/16, catalogue 8/8 and table grants 3/3. Compliance 14.7 added.
## Staff roles and job positions a business can change (21/12/2026, owner request; live 22/12/2026)

- **Every role can be changed**, standard roles included (Admin, General manager, Supervisor, Team member, ...): rename, describe and change permissions under Settings → Roles. Before, only custom roles could be edited. Safeguards kept: you need `roles.manage` and every permission the role holds, you can only give permissions you hold, nobody changes the permissions of their own role, and the owner role always keeps every permission (it can be renamed, never archived or deleted).
- **Archive, delete and move people:** any role but the owner role can be archived (once nobody active holds it) or, if nobody has ever held it, been invited with it or had tasks given to it, deleted. "Move everyone to another role" changes the role of everyone on it in one step (`roles.manage` and `people.manage`; not the owner role, not yourself).
- **Job positions** (Waiter, Waitress, Head Chef, ...) now have their own page, Settings → Roles → Job positions (`people.manage`): add, rename, change the usual department, archive, restore and delete unused positions. The functions existed; there was no screen.
- Database: migration `20261222120000_staff_roles_editable` (`role_save`, `role_set_archived`, `role_reassign_members`, `role_delete`, `job_position_delete`; direct table writes on standard roles stay refused). New suite `staff_roles_test.sql` 13/13 on the local harness (PostgreSQL 16); also a restrictive insert policy keeps allergen manage/approve off every role by direct write. Not applied to the live database.
## Staff can work in more than one department (22/12/2026, owner request; live 22/12/2026)

- **Settings → People → a person → Where they work:** for each property, tick "Whole property (every department)" or one, two or more departments; with two or more, choose the main department. Leaving a property unticked means they don't work there. Saved per property in one step; job positions stay with the departments that remain.
- **Invite form:** after choosing a property, tick the departments the new person will work in (and the main one); accepting the invitation adds each department.
- **People list** shows each property with every department the person works in.
- Department access follows every department someone works in: a department manager sees a person who works in their department even if that person's main department is another, and the person sees the work of all their departments. Nobody can change their own departments; a people manager limited to one department can only add or remove that department.
- Database: migration `20261222130000_multi_department` (`set_member_departments`, `invitations.additional_department_ids`, `create_invitation` with departments, `accept_invitation`). New suite `multi_department_test.sql` 12/12 on the local harness (PostgreSQL 16). Not applied to the live database: waiting for the owner's approval. Unit tests `settings/people/workplaces.test.ts`. E2E specs `stage-d`, `stage-h4` and `module-plans` now tick Kitchen in the new picker (not run).

## Spa booking system, Phase 1: staff bookings (21/12/2026–22/12/2026, design owner approved 21/12/2026; live 22/12/2026)

- **Set-up** (Spa set-up, Treatments and Packages; `spa.manage`): opening hours per weekday (split days allowed; a spa with no hours has no hours check), one-off closed dates, room capacity (a room for two, a thermal suite for many), shared equipment with a quantity, and per treatment a price including VAT with the VAT rate, category, description, turnover time, room kinds, an online flag, couples (two guests) and "no therapist" for thermal and day-pass sessions. Packages group treatments at a package price with free-text inclusions. Guest contact details are kept 24 months by default (1–84).
- **Bookings:** one booking reference (e.g. `SPA-7K3P9`) over several guests and treatments, with the lead guest's name, optional email and phone, stay reference, notes ("no health details here") and how the guest will pay (desk, room charge, voucher, unpaid; recorded, not taken). Every line passes one slot rule or nothing is booked: therapist free and on shift, room places, equipment, turnover and opening hours in London time. Couples treatments book two therapists in a room for two, priced per person; thermal sessions book a place in the room. Each line keeps the price and VAT it was booked at. v0 bookings and imports each get a booking of their own.
- **Gift vouchers** sold in person: value or treatment, one property or all, expiry required, balance; an expired voucher needs a manager's logged override; cancelling gives back the cancelled share; a no-show keeps it unless a manager restores it. **Waitlist** per day with an Action Centre item ("Waitlist match", treatment and time only) when a cancelled slot that day is still free. **To post to rooms:** completed room charges until someone marks them posted in the property system.
- **Guest data:** the daily purge blanks guest contact details after the spa's retention period and deletes waitlist entries 30 days after their date; export and erase per booking (`spa.manage`, logged); guest details are left out of the audit log, search, Action Centre text, the Manager Assistant and report rows.
- **Screens:** a booking panel from the diary (several guests and treatments, voucher code, a free-times finder), a page per booking (status per line, export and erase for managers), and Bookings, Waitlist, Vouchers and Packages tabs. The spa dashboard shows today's figures and the room charges to post. Consultation export and erase buttons on the appointment page (`spa.consult` and two-step sign-in). The help guide has new steps for hours, prices, booking, vouchers, the waitlist and guest details.
- **Figures:** `spa_booking_summary` gives revenue gross and net of VAT, room and therapist use, revenue per treatment hour, no-show and cancellation rates, waitlist demand and room charges to post.
- **Demo:** the Oakmere demo spa step now adds hours, equipment, prices, the Rose Suite with a couples massage, a thermal suite and session, a package, a voucher, two bookings (one for two guests) and a waitlist guest. Made-up names only; the demo is rebuilt only when the owner asks.
- Database: migrations `20261222100000_spa_setup_extend` to `20261222101000_demo_spa_booking`. New suite `spa_booking_test.sql` 41/41 (50/50 after the review fixes) on the local harness (PostgreSQL 16), with spa 20/20, spa consult 10/10, catalogue 8/8 and table grants 3/3. Not applied to the live database: waiting for the owner's approval.
- Compliance §24: the consultation purge clears the encrypted fields (it does not delete the row); added payment, prices and vouchers, demo data and Phase 2 items.
- **Review fixes (22/12/2026):** a treatment voucher covers one line and comes back only when that line is cancelled (it could be redeemed again after another line was cancelled); guest email, phone and notes on bookings and the waitlist are readable only through `spa_booking_contact` / `spa_waitlist_contact` with `spa.book` (column grants; `spa.view` no longer reads them); room capacity and equipment count peak use at one moment, not every overlap; the booking row is locked while its lines change, so two cancels at once leave the right status, total and voucher; a room charge part-paid by voucher keeps its balance method and goes on the posting list for what is left; the spa report scoped to some properties counts only those (`spa_booking_summary` now takes a list); the one-line booking refuses couples treatments and one line of a couples pair cannot be moved alone (the unused one-line booking form was removed); voucher codes and buyer names are left out of the audit log (existing copies scrubbed); an erased booking shows as erased. Migrations `20261222101100_spa_booking_row_lock` to `20261222101800_spa_booking_summary_locations`; `spa_booking_test.sql` 50/50 on the local harness (PostgreSQL 16). Not on the live database yet.

## Performance summary: week, month and year compared (19/12/2026, owner approved, roadmap idea-10)

- **Reports → Performance summary** (`/reports/performance`): labour % of takings, labour cost, sick days, sickness cost, waste, complaints and missed checks for the whole business and each site, for a week, month or year, against the period before and the same period last year, each with a change badge (lower is better). "So far" compares the running period to yesterday with the same number of days. Figures link to the reports behind them.
- **Overview "Last week" card**: labour %, sick days, waste, complaints and missed checks for the business against the week before, with "See the summary". Shown with the Reporting module and `reports.view`.
- Worked out when opened by `public.performance_summary(org, from, to)` (migration `20261219120000_performance_summary.sql`, at most 366 days): each figure only with the module and permission its own page needs (pay figures with `pay.manage` and the two-step sign-in), sites limited to the person's own. Complaints are guest issues plus food complaints from incident reports; sick days count at the person's main site; waste at cost 0 counts as uncosted. Suite `performance_summary_test.sql` (13/13 local and live). Applied to live 19/12/2026; a full-year call took 145 ms warm (1.2 s cold) on the demo business.

## "Something went wrong" instead of "Page not found" when the database is slow (19/12/2026, owner approved, roadmap)

- When the database cannot answer (for example a timeout on the free database), workspace pages now show the error page with "Try again" instead of "Page not found". `getWorkspace` throws on a failed `workspace_context` call; an unknown business or a non-member still gets "Page not found", and a suspended business still gets its own page. Server actions already turn the error into the general "Something went wrong" message. Test `src/core/tenancy-load-error.test.ts` (failing first).

## Recipe costing and gross profit (18/12/2026, owner approved, roadmap)

- **Costing on dishes and sub-recipes** (Allergens → a dish; shown only with the Stock and Allergens modules and `stock.manage`): the stock items that go into the recipe with an amount and unit (grams and kilograms convert, as do millilitres and litres), sub-recipes in portions, portions made (sub-recipes) and a target GP (default 70%). Per site: cost a portion, GP, target and food cost, with the selling price including VAT (20%, 5% or 0%) set for each site. Costing is kept apart from the allergen record and never changes it.
- **Costs come from each site's own stock prices.** A line uses the active stock item with the same name at that site; if there is none, the dish shows "No price at this site" and no GP. Sub-recipes nest up to five deep; a loop or a missing price makes the dish incomplete rather than wrong.
- **Recipe costing page** (Stock → Recipe costing, `/stock/costing`): every costed dish at a site with cost, price, GP against target and a status, sortable by GP, cost, price or name; says when stock prices have moved 5% or more since the price was set. Footer: "Expected figures from current stock prices, not from sales."
- **Action Centre:** "Dish below target GP" (Work), one item per dish and site. **Report:** Recipe costing report (Operations; CSV, Excel, PDF), below-target and incomplete dishes in red; downloads logged as `dish_costing`. Help guide "Cost a dish and check its gross profit".
- Database: migrations `20261218210000_recipe_costing` and `20261218210100_recipe_costing_attention`. Suite `recipe_costing_test.sql` 16/16 on the local harness (with catalogue 8/8, table grants 3/3, allergens 12/12, allergen menus 8/8, stock 12/12, Action Centre 9/9, Action Centre speed 8/8, export audit 14/14). Applied to the live database on 18/12/2026 (the second migration as a checksum-checked edit of the live `action_items_for` and `log_export`; all 11 functions match the local harness). On live: recipe costing 16/16, catalogue 8/8, table grants 3/3; security advisors show nothing new.
- Fix: a dish not costed yet showed "Something in the costing is not valid" and no stock items, because the priced-lines read refuses a dish with no costing. That refusal no longer counts as a failure (`dishLoadError`, tested).

## Martyn's Law readiness, standard duty (18/12/2026, owner approved, roadmap)

- **Martyn's Law readiness page** (Regulatory Intelligence → Your licences → Martyn's Law readiness, `/regulatory/martyns-law`; new permission `regulatory.protect` for owner, admin, general manager and manager): per site, the expected capacity with how it was worked out and which duty is likely to apply (under 200, 200–799 standard, 800+ enhanced, from the GOV.UK factsheets); the standard duty only.
- **Procedures and drills:** one button makes four draft SOPs (evacuation, invacuation, lockdown, communication; staff confirm they have read them once published) and four on-demand drill checklists for the site. Needs SOP Library and Daily Operations, plus `sops.edit` and `checklists.manage`; if any step fails, what was made is archived. Each procedure shows published or draft, how many staff confirmed, the last drill and when the next is due (every 3, 6 or 12 months; default 6).
- **Action Centre:** "Martyn's Law drill due" (Work), shown to the Manager Assistant by kind only.
- **SIA log:** the business's own record of what it told the Security Industry Authority (date, reason, note). Nothing is sent to the SIA.
- Always shows "Not yet in force. Expected spring 2027 at the earliest; the date is not confirmed." and "A guide, not legal advice."; never says a site complies (checked by a test over every string). Help guide "Prepare for Martyn's Law".
- Database: migrations `20261218200000_martyns_law` and `20261218200100_martyns_law_attention`. Suite `martyns_law_test.sql` 15/15 on the local harness (with `action_centre_test` 9/9, `action_centre_speed_test` 8/8, catalogue 8/8, table grants 3/3). Applied to the live database on 18/12/2026 with owner approval: `martyns_law_test` 15/15, catalogue 8/8, table grants 3/3 on live; the live function bodies match the files exactly. Security advisors show only the known accepted warnings (the four new functions are signed-in definer functions that check the caller). Before the live apply, a review found that the four drill items at one site shared one id, so the Action Centre would have clashed on them and snoozing one would have hidden all four. Each item now has its own id (site, procedure and due date); suite check M15 covers this, and the not-yet-live migration was corrected in place. Browser check on live data: the page and the licences card at 360 px and 1440 px, light and dark, 0 axe violations, no sideways scrolling; nothing was saved on live. One 360 px dark run showed "Page not found" while the live database was timing out on other queries; the rerun passed. This comes from older code: `getWorkspace` treats a failed database call as "not found". Logged on the roadmap.

## First 90 days: keeping new starters (18/12/2026, owner approved, roadmap)

- **First 90 days card on a person's page** (managers with the new permission `staff.new_starters`; owner, admin, general manager, manager and department manager by default): choose a buddy at the same site, record check-ins at day 7, 30, 60 and 90 ("Going well", "Some concerns", "Worried") with an optional note that warns against health and personal details, and see signs worth a conversation.
- **Signs are facts, never a score:** late twice or more, a missed shift, rostered hours down by half or more, two or more change requests, two or more separate sickness absences (owner decision) and a check-in over a week late.
- **New starters page** (Staff → New starters, `/staff/new-starters`): everyone the manager looks after in their first 90 days (or about to start), with the next check-in, buddy and signs, and early leavers per site over the last 12 months (counts only).
- **Your first 90 days** on Me: the person sees their buddy and check-in dates, never ratings, notes or signs.
- **Action Centre:** "New starter check-in due" (People), shown to the Manager Assistant by kind only.
- Ratings and notes are deleted 12 months after day 90, or 12 months after the person leaves if sooner (daily job `ns-purge`).
- Database: migrations `20261218190000_new_starters` and `20261218190100_new_starters_attention`. Suite `new_starters_test.sql` 16/16 on the local harness (whole local run 101/101). Applied to the live database on 18/12/2026 with owner approval, including the daily `ns-purge` job: `new_starters_test` 16/16, catalogue 8/8, table grants 3/3 on live; security advisors show only the known accepted warnings. Browser check after the apply: 360 px and 1440 px, light and dark, 0 axe violations, no sideways scrolling; nothing was saved on live.

## Food waste log (18/12/2026, owner approved, roadmap)

- **Quick waste entry for the kitchen phone** (Stock → Waste): tap the item (buttons for the items most often wasted at the site in the last four weeks, or search), type how much, tap a reason, save. The page moves straight to the amount after an item is tapped. Same rules and server action as before (`st_record_waste`; the device id makes a retry record once). The long item drop-down is replaced.
- **"Waste" in the + New menu** for people with Stock and `stock.count` or `stock.manage`.
- **Most wasted this week** (stock managers only, like every other stock cost): the week's waste cost, the week before and the number of records, and the five items that cost most, with amounts. Monday-to-Sunday weeks with previous and next links. Valued at the cost per unit when each waste was recorded; an estimate from stock records, not accounts.
- Database: migration `20261218180000_waste_week` (`st_waste_week()`, security definer, `stock.manage` at the site, `jit` off). Suite `waste_week_test.sql` 8/8 on the local harness (with `stock_test` 12/12, catalogue 8/8, table grants 3/3). Applied to the live database on 18/12/2026 with owner approval: `waste_week_test` 8/8, catalogue 8/8, table grants 3/3 on live; security advisors show only the known accepted warnings. Browser check (before the live apply): 360 px and 1440 px, light and dark, 0 axe violations, no sideways scrolling; nothing was saved on live.

## Sickness cost (18/12/2026, owner approved, roadmap idea-03)

- **Sickness cost page** (Staff → Pay → Sickness cost, `/staff/pay/sickness`; needs HR & Pay and Rota, `pay.manage` and two-step sign-in): for a period of up to a year (default: this month and the five before), per month and site, how many people were off sick, sick days, Statutory Sick Pay days and an SSP estimate, and the cost of covering their shifts. Totals for the period, and warnings where SSP or cover cannot be costed (no pay rate) and where shifts were still with the sick person.
- **SSP** uses the same rules as the payroll export (`private.ssp_estimate()`: linked periods, waiting days, the 28-week limit and dated rates). A person's SSP goes to the site where they had most of their shifts on sick days, otherwise their main site.
- **Cover** is a published shift on a sick day that was moved from the sick person to someone else (found in the rota history), costed at the new person's rate with unpaid breaks taken off. A shift moved before the sickness was recorded still counts if it falls on a sick day.
- Shows totals only: no names, no reasons. Estimates, not payroll; the page says so.
- Database: migration `20261218170000_sickness_cost` (`sickness_cost()`, security definer; `jit` is off for the function because Postgres spent over a second compiling this query). Suite `sickness_cost_test.sql` 10/10 on the local harness (whole local run 99/99). Applied to the live database 18/12/2026 (owner approved); live checks: `sickness_cost_test.sql` 10/10, `catalogue_test.sql` 8/8, `table_grants_test.sql` 3/3, security advisors show only the known accepted warnings. Browser check (before the live apply): the page and the Pay page link at 360 px and 1440 px, light and dark, 0 axe violations, no sideways scrolling.

## Shift notice tracker (18/12/2026, owner approved, roadmap idea-02)

- **Every time someone is told about a shift is recorded** with the notice they had: a new shift published for them, a changed start or finish time, a shift given to someone else ("removed" for one person, "added" for the other) and a published shift taken off the rota. Recording happens when the rota is published, so edits nobody was told about are not counted, and swaps or open shifts the person picked up are not counted either. Notice is measured to the earlier of the old and new start. The record cannot be changed by anyone (`rota_change_notices`, written only by triggers; `publish_rota` is unchanged).
- **Shift notice page** (Rota → Planning tools → Shift notice, `/rota/notice`, needs `rota.manage`; department managers see their departments only): 4 weeks at a time, counts of times people were told, how many were inside the business's notice window and how many people that affected; a list (short notice only, or everything) with the old and new times, who told them and when, and the notice given.
- **Notice window setting** (`rota_settings.notice_window_hours`, 1 day to 4 weeks on the page, default 1 week; organisation-wide, so it needs access to every property). It is the business's own planning setting: the Employment Rights Act 2025 notice periods and short-notice payments are not set yet, and the page says so. Nothing works out payments or decides anything.
- **Rota hours, last 12 weeks:** published rota hours per person over the last 12 complete weeks with unpaid breaks taken off, weeks with shifts and the weekly average (`rota_hours_by_person()`, runs under the manager's own access).
- Migration `20261218160000_shift_notice`; suite `shift_notice_test.sql` 14/14 on the local harness (whole local run 98/98). Applied to the live database 18/12/2026 (owner approved); live checks: `shift_notice_test.sql` 14/14, `catalogue_test.sql` 8/8, `table_grants_test.sql` 3/3, security advisors show only the known accepted warnings. Browser check on live data: 360 px and 1440 px, light and dark, 0 axe violations, no sideways scrolling; saving the window worked and it was set back to 1 week.

## Takings and true labour % of sales (18/12/2026, owner approved, roadmap idea-01)

- **One sales store for every source.** Net sales (excluding VAT), covers and transactions per site, day and type of sale (food and drink, rooms, events, spa, other). Connected tills and hotel systems write into it through the integrations framework; a manager types figures only where nothing is connected. System figures always win: a typed figure for the same site, day and type is set aside and the page says so.
- **Takings page** (Rota → Planning tools → Takings, `/rota/takings`, needs the new permission `takings.manage`, given by default to Owner, Admin, General Manager and Manager): a week per site with net sales, covers and a note per day, week total, covers and average per cover. Each figure says where it came from: "From <system>", "Practice data" (test providers) or "Typed in". Days in the future cannot be typed; typing is limited to the last two years.
- **Today:** a "Yesterday's takings" card when yesterday has no takings at the site from any source.
- **Reports → Summary, Labour:** sales per labour hour, covers per hour and labour cost as a % of sales now use takings; the forecast is used only when no takings are in for the period, and the card says which.
- **Rota board, labour cost card** (pay access and two-step sign-in): each day shows its takings and labour as a % of them; the week line gives the % over the days with takings.
- **Till sales from the integrations framework:** `createSalesSink()` (`src/core/integrations/sales-sink.ts`) turns `sales_hour` / `sales_day` records into rows for `integration_write_sales()`; the sync worker passes the run id. The practice till (`mock_epos`) is labelled practice data. The `integrations-sync` Edge Function uses the sink but is still not deployed. Hotel room revenue waits on checking what RezLynx provides (the current connector brings counts only). Real till connections need each business's own credentials and the till company's partner terms.
- Database: migration `20261218140000_sales_store` (`sales_records`, `takings_save()`, `integration_write_sales()`, `sales_daily()`, permission `takings.manage`). Suite `sales_store_test.sql` 10/10. Applied to the live database 18/12/2026 (owner approved); live checks: sales_store 10/10, catalogue 8/8, table_grants 3/3; security advisors show only the known, accepted warnings. Browser check on live data: Takings page, Today card and rota link at 360 px and 1440 px, light and dark, 0 axe violations, no sideways scrolling; typing, saving and clearing a day works.
- The labour card wording now says sales are takings where they are in, otherwise forecasts ("Covers per labour hour").

## Events: dietary list checked against a staff menu (18/12/2026, owner approved, allergens option C)

- On an issued function sheet, people who also use the Allergens module see **"Check the dietary list against a menu"**. They pick one of the business's staff menus (Allergens → Menus) and, for each dietary line with allergens ticked, see the menu's dishes grouped as in the Allergy check: contains (with the part of the dish), may contain, not confirmed (ask the kitchen) and nothing recorded (with who approved it and when). Never "safe" or "free from".
- Lines with no allergen ticked say to check them with the kitchen. The chosen menu is only in the page address (`allergenMenu`); nothing about guests is stored. The section is not printed.
- The Allergy check's result list moved into a shared component (`src/modules/allergens/components/check-results.tsx`) so both use the same wording; the Allergy check page looks and works as before. New logic `src/modules/allergens/dietary-check.ts` with tests.
- On the sheet, the group explanations say "on this line" instead of "you ticked" (the allergens come from the dietary line).
- No database change.

## Approvals: bulk approve (18/12/2026, owner approved)

- **Leave requests** on the Approvals page now have a tick box each, "Select all" and "Approve selected (N)". Approving asks for confirmation ("You're approving N leave requests as {name}") and takes one optional note for everyone selected. Decline and "Ask a question" stay one at a time.
- Each request still goes through `decide_request`, exactly as a single approval (who may decide it, still waiting), one after another; up to 100 per click. If some cannot be approved the rest still are, and the page lists each one left with the reason. Action `approveLeaveRequests` (`rota.manage`, rota module); shared helper `src/core/bulk.ts`.
- **Handovers:** "Mark all as read" when more than one is waiting (action `acknowledgeHandovers`, `handovers.acknowledge`; only handovers not yet read are marked).
- Availability changes already had tick boxes with "Approve selected" / "Decline selected"; unchanged. Open-shift claims, shift swaps, procedures and issues stay one at a time.
- No database change.

## Staff import from a spreadsheet (18/12/2026, owner approved)

- **Import from a spreadsheet** (Settings → People → "Import from a spreadsheet", `/settings/people/import`, needs `people.manage`): upload a .csv or .xlsx (first sheet) with First name, Last name, Email, Role, Property, Department, Job position and Start date (DD/MM/YYYY). Email and Role are required. Up to 500 people and 1 MB. A template can be downloaded.
- **Check before sending:** every row shows Invite, Send a new link (already invited), Already in the team or Problem, with each problem explained (email not valid or repeated in the file, role unknown or one you cannot give, property unknown, department not at that property, a department or job position without a property, unknown job position, start date not DD/MM/YYYY, name over 120 characters). Rows with a problem are left out.
- **Send:** the server reads the file again and creates every invitation in one go (all or nothing). The links are shown once and can be downloaded as a CSV to send by WhatsApp, text or email. When someone accepts, their name (only if they have none), start date, property, department and job position are filled in.
- The rota import and the staff import now share one spreadsheet reader (`src/lib/spreadsheet.ts`, `src/lib/spreadsheet-parse.ts`); the rota import behaves as before.
- Database: migration `20261218120000_staff_import` adds `full_name`, `department_id`, `job_position_id` and `starts_on` to `invitations`, a check that the department is a current one at the chosen property and one the inviter may manage, `invite_import(p_org, p_rows)` and a new `accept_invitation()` that applies the details. Suite `staff_import_test.sql` 8/8. Applied to the live database 18/12/2026 (owner approved); live checks: staff_import 8/8, catalogue 8/8, table_grants 3/3.

## Staff menus for the Allergy check (18/12/2026, owner approved)

- **Menus** (`/allergens/menus`, a new Allergens tab for people who manage or approve allergens): managers name a list of dishes (Lunch, Room service…) and tick the dishes on it; dishes not yet approved are marked. Menus can be renamed, changed and archived (archiving frees the name).
- **Allergy check:** when menus exist, a "Menu" choice (All dishes or one menu) narrows the check to that menu's dishes. An unknown menu falls back to all dishes.
- Database: migration `20261218100000_allergen_menus` adds `allergen_menus` and `allergen_menu_dishes` (read-only to members of the Allergens module through RLS; written only by `allergen_menu_save()` and `allergen_menu_archive()`, which need `allergens.manage`). Suite `allergen_menus_test.sql` 8/8. Applied to the live database 18/12/2026 (owner approved); live checks: allergen_menus 8/8, catalogue 8/8, table_grants 3/3.

## Allergy check for staff (18/12/2026, owner approved option A)

- **Allergy check** (`/allergens/check`, a new Allergens tab and a staff Today quick button): staff tick the allergens a customer mentions and every live dish is sorted into **Contains** (with the dish part and the ingredient it comes from), **May contain** (with the recorded source), **Not confirmed – ask the kitchen** (being reviewed or never approved) and **No ticked allergen recorded** ("No sesame recorded in the approved information, as approved by [name] on [date]").
- Reads only the approved, unchangeable dish versions. A dish under review is never shown as having nothing recorded. The page never says "safe" or "free from" and keeps the "always check with the kitchen" warning.
- Nothing about the customer is saved: the ticked allergens live only in the page address.
- No database change. Staff menus (narrowing the check to one menu) come next and need a migration.

## Manager phone app, minimal (18/12/2026, owner approved boards MP1–MP5)

- **Four tabs for managers on phones:** Today, Approvals (with its count), Rota and More. If someone has no Approvals or no Rota, Tasks (or the Action Centre) moves up. Briefings, the Today page and My work are now under More. Staff keep their own four tabs.
- **Today (phones only):** the greeting, three figures (on shift now, checks done, covers today), **Needs you now** (the three most urgent Action Centre items, with "See all"), how many approvals are waiting, and three quick buttons (Post briefing, Add a shift, Report an issue). Every part shows only when its module and permission allow it. The area tiles, the phone card list and its Customise button are gone from the phone; the desktop Overview is unchanged.
- **Rota today** (`/rota/today`, the phone Rota tab): who is working, late, on a break, starting later, on leave or finished at the selected property, with open shifts shown as gaps, and "Open the full rota". It reuses the "Working today" card; without `rota.view` the tab opens My shifts.
- **More (phones, managers):** a search box, a short list (Checklists, Food safety, Issues, Briefings, People, Reports, each only when in the menu), All pages and Me. "All pages" and staff get the full list; desktop is unchanged.
- No database change.

## Staff phone app, Phase B1 (18/12/2026, owner approved boards ST1–ST5)

- **Four tabs for staff:** Today, Rota, Checklists and Me (Tasks or Clock move up when the Rota or Checklists are off). The staff phone header is slim: logo, bell and initials; no search, + New or More sheet. Managers are unchanged.
- **Today** starts from a minimal layout: today's shift (times and role, a big Clock in button when clocking is set up, or "Clocked in since …"), **To do now** (today's unfinished checklists at their property and their open tasks, soonest due first), today's briefing to read and tick, three quick buttons (Report an issue, Ask for time off, Procedures) and what is waiting for them (overdue tasks and checklists are left out there, as they are in To do now). The older cards stay available from Customise; a business template still wins.
- **Rota:** a Monday-to-Sunday strip with their shifts and the week's hours, and **Who's on today**: everyone on the published rota at their property today, with names, roles and times only (no pay or HR details). It uses the existing `rota.view` rule, so no database change.
- **Checklists:** to do first (overdue, then by due time), then what is done; a progress bar and a "Start <next checklist>" button.
- **Me:** a "My things" list first (requests and time off, shifts and hours, tasks, briefings, issues they reported, procedures, help and All pages).
- Every card and link is gated by module and permission; RLS is the boundary.

## 12b menu bar on desktop and tablet (17/12/2026, owner approved)

- **Liquid glass area cards** (18/12/2026, owner chose mockup MC24): the area cards are see-through glass with bright rims at the top left and bottom right, a faint tint of the area colour rising from below and glossy icon tiles; the open area keeps its dark colour fill. Contrast tests cover the names over the navy and the hints on every tint, in light and dark. Look only; nothing else changed.
- **New header from 768 px** (board MB13 "12b"): a navy header with a soft teal and blue glow. Top line: logo, the **site picker** (moved up from the tab row), pinned pages, then **Regulatory** (scales icon and its count of items to review, for people who can open Regulatory Intelligence), My work, + New, alerts and the account menu.
- **Large search** under it (56 px, "Search pages, people and records", Ctrl K) and a large **Manager Assistant** button. Same search and shortcut as before.
- **Area cards** overlap the foot of the header: each has its icon, name, a short line of what is in it ("Rota, staff, pay"), its count and the same dropdown with pages and "Needs you". The open area's card is filled in its colour. All pages is the last card ("Every page, A to Z"). Four to a row below 1280 px, eight from 1280 px.
- The Food & Beverage card shows its whole name (owner, 17/12/2026); card names wrap rather than being cut short. Pinned pages show as icons below 1440 px so they never run under the buttons on the right.
- The page tabs sit in a white rounded bar under the cards.
- The header scrolls away with the page (it is too tall to stay pinned); checklist and audit progress bars stick to the top of the window instead.
- Phones are unchanged. No page, permission or data changes.

## Rota: page stops at the end, weather on every day (17/12/2026)

- **Endless scrolling at the bottom of the rota** fixed. Hidden screen-reader labels inside the grid were placed against the page instead of the grid's own scroll box, so with a long team the page grew far below its content and moved as the grid scrolled. The grid (and the Stats and Day views' scroll boxes) now hold them.
- **Weather lines up on every day.** The day name and its weather sit on the top line whether or not a day has comments under it; the picture box is always there (dashed and empty when there is no picture), and a day with no forecast shows "–" and an empty box ("No weather data" for screen readers).
- **Weather no longer lost for yesterday.** The Met Office daily feed repeats yesterday without its picture, high or wind, and the save replaced the stored values with those blanks. A partial day now keeps what was stored and takes only what it sends. Migration `20261217160000_weather_store_keep_day_values` (owner approved, applied to live 17/12/2026); `weather_forecasts_test.sql` now 12/12. Days whose forecast was never stored (such as before a demo rebuild) cannot be filled in: the Met Office gives forecasts, not history.

## Getting started: Rota step counts any published shift (17/12/2026, owner approved)

- The Rota step was shown as not done for businesses whose shifts were published without a publish record (the demo business, imports). It now counts as done once any shift is published. Migration `20261217150000_setup_progress_rota_shifts`; `setup_progress_test.sql` now 6/6.

## Easier to use, Phase A5: help on every page, setup steps, clearer empty pages, notification settings (17/12/2026, owner approved)

- **"?" in page headers** opens the Help Centre guide for that page in a side panel (title, summary, steps, link to the full guide). Guides now list the pages they explain (`routes` in `src/help/guides.ts`); `guideForPath()` picks the most specific match. Pages without a guide show no button.
- **Seven new guides** (text steps, no screenshots yet): spa treatments and bookings; housekeeping and lost property; HACCP plans and approved suppliers; setting up clocking in; Restaurant, Kitchen and Bar & drinks; making the workspace your own; My work, notifications and search.
- **Getting started** now has one step per switched-on module (first checklist, first published rota, first temperature, first dish, first task, first handover, first procedure, first stock item, first event, first equipment, first audit template), with a link when the person may do it. It reads one call (`public.setup_progress`) instead of three counts.
- **Empty lists** on Stock, Stock suppliers, Procedures, Maintenance, Equipment, Handovers, Events and Checklist templates now offer the page's own create button.
- **Me → Notifications**: choose which areas reach your phone and set quiet hours (UK time). Everything still appears in the app, and urgent safety alerts (temperature out of range or a failed check, urgent incidents, urgent faults) always push. Saved with `set_my_notification_settings`; the push trigger checks `private.push_wanted()`.
- Migrations `20261217140000_notification_settings` and `20261217140100_setup_progress` (applied to live 17/12/2026 with owner approval).
- Checks: format, lint (0 errors), typecheck, unit tests, production build. SQL suites on the local harness: notification_settings 10/10, setup_progress 5/5, push_test 5/5, shift_reminders 13/13, catalogue 8/8, table_grants 3/3; full harness 94/94. Browser check as the demo owner at 1440 px and 360 px, light and dark: the "?" panel opens and closes with Escape, 0 axe violations, no sideways scrolling (against the live database, which does not have the new migrations yet).

## Easier to use, Phase A4: My work, one inbox (17/12/2026, owner approved)

- **My work** (`/inbox`), a new page with three tabs: **Needs me** (approvals waiting for you, as one line linking to Approvals, plus your top 10 Action Centre items), **Waiting on others** (your own open leave and availability requests, shift swaps you offered, and issues and faults you reported, with their status) and **Updates** (your latest 30 notifications, linking to the full Notifications page). It gathers only what each person can already open: each list keeps its own RLS and module checks, and it never shows request notes, reasons, HR, pay or spa consultation details.
- **One count**: a My work button in the desktop header and a My work home link for everyone. Its count is approvals (approvers only) plus unread notifications, read with the once-a-minute counts; the Approvals menu item no longer has a count of its own. The Action Centre is deliberately not part of this count: it is the heaviest read on the database and would run every minute on every open page, so its items show on the Needs me tab instead.
- On the phone, My work replaces Approvals in the manager tab bar (it opens and highlights for both pages). Staff tabs are unchanged.
- New people's default pins are Overview, My work and Rota (was Overview, Approvals and Rota). Saved pins are unchanged.
- No database change. Pure helpers in `src/core/inbox.ts` (`inboxCount`, `waitingOnOthers`); loaders in `src/app/app/[orgSlug]/inbox/_lib/load.ts`.
- Checks: format, lint, typecheck, 2,994 unit tests, production build. Browser check as the demo owner at 1440 px and 360 px, light and dark: all three tabs load, the count shows (86 = 15 approvals + 71 unread), 0 axe violations and no sideways scrolling. Not checked in the browser: a staff account (the test staff account has no workspace on this project; staff cases are covered by unit tests).

## Easier to use, Phase A3: "+ New" button and breadcrumbs (17/12/2026, owner approved)

- **"+ New" in the header** (desktop beside search; a plus icon in the phone header). One menu starts the common jobs: task, report an issue, report a fault, leave request, temperature check, handover note, briefing and event. Each item shows only when its module is on and the person holds the permission the page itself checks (`newItemsFor()` in `src/components/app-shell/new-menu-items.ts`); hiding an item is not the security control, the pages and actions still check. "Task" opens the Tasks page with its new-task form already open (`?new=task`); "Leave request" opens the existing leave form (`?new=leave`).
- **Breadcrumbs** on pages below an area's first level, e.g. "Events › Patel family celebration": the trail comes from the menu (`trailFor()` in `breadcrumb-trail.ts`, longest menu match wins) and the last step is the page's own heading. No trail on area homes, top-level pages, Settings or Help (they have their own section menus). Existing "back" links stay.
- Narrow phones (under 400 px) get slightly smaller gaps between the header buttons so the extra button fits; tap targets stay 44 px. The logo is unchanged.
- Checks: format, lint (0 errors), typecheck, 2,984 unit tests (11 new), production build. Browser check as the demo owner at 1440 px and 360 px, light and dark: menu opens with Enter, Tab moves through the items, Escape closes it and returns focus to the button, the task form opens; 0 axe violations and no sideways scrolling. Not checked in the browser: a staff account (covered by unit tests for frontline, no-permission and Events-off cases).

## Easier to use, Phase A2: one search (17/12/2026, owner approved)
- The **Search page** now also finds events, maintenance jobs, issues, stock items, suppliers, audit templates, spa treatments, housekeeping rooms and licences, as well as tasks, procedures, checklists and people. Records come from one database call (`search_workspace`, migration `20261217110000_search_workspace`, applied live 17/12/2026 with the owner's approval; live checks: search 7/7, catalogue 8/8, table grants 3/3), which runs as the signed-in person, so results only include what they can already open. Spa guests and consultations, HR and pay are never searched.
- The **jump box** (Ctrl/Cmd + K) also lists matching settings pages the person can open and help guides. The settings page list is now shared by the Settings tabs and the jump box (`src/core/settings-pages.ts`).
- Checks: 2973 unit tests, lint, typecheck and build pass; SQL suite 7/7, catalogue 8/8 and table_grants 3/3 on the local harness. Browser check of the jump box as the demo owner at 1440 px, light and dark: 0 axe violations, no sideways scrolling. After the live migration, the Search page as the demo owner at 1440 px and 360 px, light and dark: results grouped by kind, 0 axe violations, no sideways scrolling. Phones open the Search page rather than the jump box.


## Easier to use, Phase A1: header areas, home tabs, pins and recent pages (17/12/2026, owner approved)
- The header has seven areas instead of nine: Operations, Food & Beverage, **Events** (now its own area, amber, no longer inside Food & Beverage), Rooms & Spa, People & Pay, Safety & Compliance and Reports & Insights. The separate Regulatory button is gone; Regulatory is a page in Safety & Compliance, and its count shows on the menu item.
- **Overview** and **Today** sit beside the logo as home pages and show as a tab row on both pages. Today left the Operations menu; the phone Today tab is unchanged.
- **Pins:** each person can pin up to six pages (default Overview, Approvals, Rota) with the new pin button. Pins are saved to their own preferences (`member_preferences`, surface `shortcuts`; no migration) and can only point at pages their menu already offers.
- The jump box shows the last five menu pages opened when it is empty. They are kept in this browser only (`localStorage` key `taventra.recent.<business>`).
- Demo: an **Events** staff department at Oakmere House (green on the rota) with three made-up events staff and a week of shifts (builder step 36, migration `20261217100000_demo_events_staff`, applied live and run once on the demo).
- Checks: 2963 unit tests, lint, typecheck and build pass; browser check as the demo owner at 1440 px and 360 px, light and dark, 0 axe violations, no sideways scrolling. Not run: the frontline browser check (the staff test account belongs to no business on the live project; the frontline menu is covered by unit tests).

## Demo: wedding menu attached again (17/12/2026, owner asked)
- After the 16/12/2026 rebuild the Harper and Singh wedding had no menu. A fictional one-page "Oakmere wedding menu" PDF (made by the new `scripts/demo/make-wedding-menu.py`, marked as fictional, allergen line points to the kitchen's allergen records) was uploaded through the app as the demo login, and function sheet version 4 was issued with "Wedding menu attached (version 1)."; the issued sheet shows "Open menu". No database or code change.

## Fewer database calls per page (17/12/2026, owner approved approach C on 16/12/2026)
- Why: the live database (free Nano plan) stalled under bursts of small calls on 16/12/2026. Every workspace page made up to five shell calls before its own: `workspace_context`, the properties list, the acceptable use policy check, the approvals count and the Regulatory count. Now it makes one.
- `workspace_context` also returns the business's open properties (as the person can see them) and the person's own acceptable use policy acceptances (migration `20261217090000_workspace_context_shell_reads`; `workspace_context_test.sql` now 8/8). The property picker still offers only the properties the person is assigned to unless they can see every property. Until the migration is on a database, the app falls back to the old queries, so the code can go live first.
- The approvals and Regulatory badges are no longer read while the page is built. The browser reads them from the tab-counts address (`?b=`) after the page shows, at most once a minute per business, and afresh on the Approvals pages. They are read apart from the tab counts, so a slow Action Centre never holds them up. A badge that cannot be read shows nothing, never a wrong 0. The counts address checks the person may see each badge.
- Checked in a browser against the live database (migration not yet applied, so through the fallback): both badges and the tab counts show, moving between pages makes no new request within the minute, 0 accessibility problems at 360 px and desktop in light and dark. Tests: `src/core/workspace-shell-reads.test.ts`, `src/components/app-shell/shell-counts.test.ts`, `src/components/app-shell/tab-counts-server.test.ts` (each failed before the change).
- Applied to the live database 17/12/2026 with the owner's approval. Before it was applied, the live `workspace_context` body was checked against migration 20261210600200 and matched exactly. Live suites: workspace_context 8/8, catalogue 8/8, table grants 3/3; security advisors show only accepted kinds (plus the policy warnings that come from anonymous sign-ins being on for the public demo, unchanged by this migration).

## Rota: the save check no longer stalls (16/12/2026, owner asked)
- The first look in "Review and save" and "Publish" only reads, but it refreshed the whole workspace, so the server re-rendered the rota page and layout in the same reply and the dialog could stay on "Checking the rota…" for more than 10 seconds. These checks no longer refresh the page; saving and publishing still do. Test: `src/modules/rota/board-actions.test.ts`.
- Reproduced with `e2e/rota-quick.spec.ts` against the live database (temporary platform admin for the e2e account, removed afterwards; test businesses deleted): before, the check never answered within 10 seconds; after, it answered in about 4 seconds. The same run then stopped at a later save, which still re-renders the whole rota page (over 10 seconds from this cloud session); not fixed here.
- Follow-up (owner asked): saving and publishing reloaded the whole rota page twice, once inside the save's own reply and again in the refresh that ran afterwards, so the dialog stayed open until the first reload finished. The save and publish replies no longer carry a reload; the dialog closes as soon as the change is saved and the board refreshes once in the background. Until the refreshed rota arrives, the board keeps showing the saved changes, pauses editing and hides the save bar, so nothing flickers back and nothing can be saved twice. Tests: `src/modules/rota/board-actions.test.ts` (failed before the change, pass after). Checked with `e2e/rota-quick.spec.ts` against live (temporary platform admin, removed afterwards; test businesses deleted): every save, publish and revert step passed; the run then stopped at the later "Week plan saved." step while the live database was stalling (Action Centre query timeouts and a "job startup timeout" at 22:01), not at a save.
## Spa & Wellness v0: built (16/12/2026, plan approved 15/12/2026)
- New optional module "Spa & Wellness" (`spa`) with its own header area: dashboard, diary (day and week, by therapist or room, clashes in red), appointment page, My spa day, Treatments and Set-up. Permissions `spa.view`, `spa.book`, `spa.manage`, and `spa.consult` (given to nobody by default).
- Booking with clash, shift and leave checks; status history; consent record against the published form version (withdrawal is a new record).
- Protected consultation store on the HR & Pay pattern: answers and the decision note encrypted with a separate Vault key (`spa_field_key`), reached only through `spa_consult_*` functions with `spa.consult` and two-step sign-in, an append-only access log, export and erase for guests' requests, daily purge at the business's retention date, and a gate that keeps consultations off until the business records its own DPIA sign-off. The screen says "Taventra keeps the answers; the therapist decides".
- Bookings from an outside spa booking system (practice connector only): allow-listed fields, never refused, clashes marked, unknown treatment codes flagged.
- Action Centre: consent not recorded and consultation not decided from 15 minutes before the start, clashes, and unmatched imported codes (`spa_consent_missing`, `spa_consult_undecided`, `spa_clash`, `spa_unmapped_code`); item text is the treatment and time, never the guest or an answer.
- Spa report (counts and hours booked by therapist and room; no guest names, nothing from consultations); downloads logged as `spa`.
- Showcase demo step 35 (`private.demo_spa`): two therapists, rooms, treatments, today's diary with a clash and imported bookings; consultations off, no health answers. Not rebuilt.
- Applied to the live database 16/12/2026 with the owner's approval (migrations 20261216100000–100900, one at a time). Before `action_items_for` and `log_export` were replaced, their live definitions were checked line by line against the previous migration. Live suites: spa 20/20, spa consult 10/10, catalogue 8/8, table grants 3/3, cron spread 3/3; security advisors show only accepted kinds.
- Diary: on bookings shorter than 48 minutes the time and guest share the first line, so the guest name is no longer hidden on 30-minute bookings; on 15-minute bookings the treatment line is kept for screen readers only.
- DPIA template for businesses: `docs/legal/spa-dpia-template.md`. Suites `spa_test.sql` (20/20) and `spa_consult_test.sql` (10/10) on the local harness.
- Checked on the live database 16/12/2026 with a temporary platform admin for the e2e account (removed afterwards, test businesses deleted): `e2e/spa.spec.ts` passed (the spec now marks the test treatment as needing a consultation, so the DPIA notice shows); 7 Spa pages at 1440 px and 360 px in light and dark, 0 axe violations, no sideways scrolling.

## Spa & Wellness v0: mock-up and design (15/12/2026, owner asked)
- Owner answers: protected consultation store now (after a DPIA), own diary plus outside booking systems, staff-only booking, simple consent record, Spa as its own header area (D-P4 decided).
- Mock-up boards Spa 1–3 on the design canvas; design doc `docs/superpowers/specs/2026-12-15-spa-wellness-design.md` and an ARCHITECTURE decision row. No code yet.

## Docs: young-worker checks and irregular-hours holiday confirmed (15/12/2026, owner asked)
- Both were already built (young-worker rota checks 09/12/2026; 12.07% accrual and holiday pay 10/12/2026). ROADMAP, COMPLIANCE_CHECKLIST 3.3 (☑) and 3.5 (◐) and LAUNCH_REMINDERS now say so. Left: a payroll professional to check the assumptions in COMPLIANCE_CHECKLIST 17.3.

## Housekeeping: faults, lost property and Action Centre items (15/12/2026, owner approved plan)

- Report a fault from a room page: it becomes a Maintenance repair job, and can take the room out of order. The room links to the job, and the history shows the report. Needs Maintenance switched on.
- Lost property (new menu entry and tab): log a found item with its room, where it is kept and when it was found; filter by status, room, dates and words; mark it claimed, returned or handed to the police; dispose of it with a reason (new permission `housekeeping.lost_dispose`). Owner name and contact are optional, seen only by housekeeping managers, and deleted 90 days after the item is closed.
- Settings: how many days to keep found items (default 90).
- Action Centre: rooms not ready by check-in time, rooms out of use for over a day, and items held past their keep date.
- Housekeeping report: rows for rooms taken out of order, out of service, back in service and faults reported, and a finding for rooms out of order.
- Oakmere demo step: a fault in room 205 with its repair job and three lost items.
- Migrations 20261215200000–200400 and SQL suite `housekeeping_ops_test` (18/18); applied to the live database 15/12/2026 (owner approved), where the housekeeping, catalogue and table-grants suites also passed.
 of their own (15/12/2026, owner approved)

- Six background jobs that all started on :00 and :30 now start on different minutes (same intervals, same work); applied to the live database 15/12/2026. When they started together the free database stalled for a minute and pages could time out. Profiling showed the Action Centre itself is fast (22–56 ms), so it was not changed.
- New SQL suite `cron_spread_test` checks that no two jobs running hourly or more often share a start minute.

## Rota: clean head, view picker and Day drag (15/12/2026, owner approved plan)

- Busy days, check warnings, Practice and Locked are small buttons beside the week line instead of full-width notes; each opens its full text.
- A view picker beside the week line: Day, Week, 2 weeks and Dates… (a From/To range of up to 31 days on the read-only range page). Month stays in More; Day, Week and 2 weeks moved out of More.
- Day view (desktop, managers): drag a shift to change its times in 15-minute steps, or onto another person's row to give it to them. Changes wait in a save bar and are saved through the usual review dialog with its checks. Escape cancels a drag; Discard clears all moves.
- e2e specs `rota-quick` and `stage-h-views` follow the new Locked button and view picker.
- Tab counts: the `tab-counts` address now answers 503 when the database could not be read (for example a timeout after a save) and keeps 400 for a bad request, so the logs show the real cause. Nothing changes on screen.
- Live check (owner approved): a shift dragged on the Day view saved, still showed its new times after a reload, and was then moved back.
- No database change.

## Rota Stage E: docs and review of the FINAL-rota work (15/12/2026, owner asked)

- DESIGN_SYSTEM.md gets a "Rota board (FINAL-rota)" section: page head and More menu, department pills, grid, Guests expected row, weather pictures and credit, and the busy-days note.
- ARCHITECTURE.md records the decision that the week rota follows the FINAL-rota board with nothing taken away.
- Review of the whole rota board work against the plan's five review points: staff without manage rights get no Build week, Publish or busy-days note; managers' department pills show only the departments they plan; missing figures show "No data" and the busy-days note hides itself; 2 weeks, month, day and every grouping are still in More; shift boxes are real buttons (Enter and Space open the menu). Fixed with the owner's approval: the busy-days staffing line now names only a department the manager plans (`busyDays` gets `data.plannable`; a test in `board-layout.test.ts`).
- No data or database change.

## App pages in the landing style (13–15/12/2026, owner approved stage by stage L1–L9)

- The app follows the landing page (boards APP0–APP5 and G1): a blue-to-teal header band, white-to-sky page headers with today's date (and the property) above the title, clear-glass "next up" panels, and feature cards with "See more (n)".
- Glass panels: area "Needs you", checklists "Due next", issues "Newest", maintenance "Open jobs", food safety "Latest readings", events "Next events", regulatory "Due soon", rota "This week", requests "Oldest" and briefings "To read". Each is built from data the page already loads.
- Full list pages keep their full lists and paging. The logo, the rota grid and its department colours are unchanged.
- No link or button was lost: the controls on every page were compared with a snapshot taken before the work. No functionality changed.
- Settings and account (L9): the settings header shows the date. The account pages already use the shared cards and buttons.
- Checks: see `docs/redesign/landing-style/report.md`.

## Area tab counts no longer hold up saves (15/12/2026, owner approved)

- The counts on the area tabs were read by a server action as each page opened. Next.js runs a page's server actions one at a time, so a Save clicked while the counts were loading waited behind them (16 s to over 30 s when the database was slow; about 1.5 s on its own). The counts now come from a plain GET, `/app/[orgSlug]/tab-counts?h=<tab>` (signed-in, RLS as the person, `private, no-store`), read by `fetchTabCounts()` in `area-tabs.tsx`; the logic moved unchanged to `tab-counts-server.ts`. What the tabs show is unchanged.

## Landing page redesign (13/12/2026, owner approved: mock-up LP9-C, design doc and plan)

- `/` is rebuilt from the approved LP9-C mock-up: light blue and white bands with soft coloured shadows, a new header (Features and "Who it's for" menus, phone menu), a feature slideshow with a pause button, five department rows with photos and floating cards, the platform list with "More modules", the AI section ("Early access"), Marketing ("On our roadmap"), a venue band, the checks band with the "does not guarantee compliance" line, and a navy closing band.
- The real request-access form is shown twice on the page, unchanged ("See Taventra in action" and "Talk to us"). Each copy loads its anti-spam challenge only when it scrolls into view. `RequestAccessForm` gains an `idPrefix` prop; `/request-access` itself is unchanged.
- Motion: sections fade in as they scroll into view and two cards drift for five seconds; none of it runs when the device asks for reduced motion, and the page reads fully with JavaScript off.
- 11 photos (Unsplash) in `public/marketing/people/`. The logo is unchanged.
- Removed: the old landing parts (`hero-preview`, `feature-screens`, `device-frame`, `module-tabs`, `sections`, `module-groups`, `tab-keys`, `landing.module.css`), the unused `public/marketing/screens/` and the old `marketing` messages. Copy now lives under `landing` in `en-GB.json`.
- Checks: axe 0 at 360 and 1440 px in light and dark, no sideways scrolling from 360 to 1920 px, `e2e/landing.spec.ts` 15/15.
- Owner changes (13/12/2026): every photo now sits inside its blue circle, and the app cards sit below the face instead of over it (side by side under the circle on phones). The note under the Manager Assistant example was removed.

## Regulatory Library check and large Acts (12/12/2026)

- The 39 Library documents waiting for a check were verified on the owner's instruction against legislation.gov.uk and the GOV.UK pages. Four were corrected: Health Act 2006 and the Smoke-free (Premises and Enforcement) Regulations 2006 to England only, RIDDOR 2013 to England, Wales and Scotland, and the Terrorism (Protection of Premises) Act 2025 from licensing to other.
- `reg-monitor` (version 6, deployed 12/12/2026 on the owner's approval): legislation.gov.uk documents may now be up to 8 MB (was 2 MB for every document). Ten whole Acts in the Library (Licensing Act 2003, Health and Safety at Work etc. Act 1974, Food Safety Act 1990, Equality Act 2010 and six more) are 2.2–6.6 MB and were never read ("too large"). Parsed locally in under 60 ms each, with 123–1,170 sections (the database accepts 2,000). GOV.UK and other pages keep the 2 MB cap.

## Calmer colours across the app: Option A (12/12/2026, owner approved)

- Main buttons are one solid blue with the iPhone-style rim and shadow. Other buttons stay clear glass.
- The selected sub-menu tab, page tab and filter pill are navy.
- Headline cards are white with a dark figure (no blue band). Icon squares are grey, and page headers lose the coloured left edge.
- Sub-menu tab counts are grey, and soft red only when something there is overdue. "Critical" labels are soft red. Charts and progress bars are blue, not mint.
- Unchanged: the menu bar and its red counts, rota colours, the logo and red, amber and green meanings. No functionality, data or address changes.

## Oakmere demo keeps its weather after a rebuild (12/12/2026, owner approved)

The showcase builder now gives both Oakmere sites a map position (central London), so the rota's Met Office forecast survives a demo rebuild. Migration `20261213004800_demo_weather_position`; demo rebuilt on live.

## Sub-menu row and menu names (12/12/2026, owner approved)
- The property picker now starts the area tab row; the separate row with today's date is gone.
- The first area tab reads "{Area} dashboard" (e.g. "People dashboard"). Menu names: "Team" → "Staff", "Clock in" → "Clock in and out", "My requests" → "Requests" (with the number of the person's own open leave requests, read with the tab counts). Same addresses.

## Area tabs: counts of open items (12/12/2026, owner approved)
- Each section tab in an area shows how many of the person's open Action Centre items link to that section (snoozed items left out), e.g. Rota 3. Same items and permissions as the Action Centre (`loadTabCounts`, `src/components/app-shell/tab-counts.ts`, tested).
- Read after the page shows and reused for a minute per area, so pages are not slowed and the database is spared. No count shows when it cannot be read.

## Top bar: a search box (12/12/2026, owner approved)
- On wide screens the search button is now a "Search…" box showing Ctrl K (⌘ K on Apple); the shortcut opens it from any page, as before. Narrower screens and the phone keep the icon.

## Rota: "Busy days this week" note (12/12/2026, owner approved)
- Shown to rota managers only. Names at most the 3 busiest days (events, or dinners at least 25% above the week's average), in date order, and the department with the fewest people on the busiest evening.
- "Add a shift" opens the shift form with the busiest day chosen.

## Rota: wind in the weather (12/12/2026, owner approved)
- Migration `20261213004700_weather_wind`, applied to live: forecasts now keep wind speed and gust in mph. The `weather-sync` function (v2) saves them; a live run stored wind for all 8 days.
- A day shows a wind picture and "Windy, gusts N mph" when gusts reach 40 mph or wind 25 mph (`src/core/weather.ts`); otherwise the weather picture stays as before.

## Clock in setup: tablet link opens the right site (12/12/2026, owner reported)
- The tablet link, the clock-in QR code and poster, and invite links were built from the `NEXT_PUBLIC_SITE_URL` setting, which can point at an old or local address. They now use the address the manager is on (`src/lib/site-origin.ts`, tested in `origin-from.test.ts`), with the setting only as a fallback. Email links are unchanged.

## Rota: "All departments" pill (12/12/2026, owner asked)
- The department pills start with "All departments". Any number of departments can be chosen (tap to add, tap again to remove), or just one.

## Oakmere demo: front of house is blue (12/12/2026, owner approved)
- Migration `20261213004600_showcase_foh_blue`, applied to live: the showcase Front of house department and the demo builder now use blue, as on the FINAL-rota board.

## Rota: colours and weather pictures as on the FINAL-rota board (12/12/2026, owner asked)
- Took out the "On during" row (Breakfast/Lunch/Dinner counts) from the grid; time bands stay in Settings.
- Light department colours now match the board: front of house #2f7fd0, kitchen #d4621f, bar #7a52d1, housekeeping #0e8f9c; group rows a 14% tint. Dark colours unchanged.
- Header row pale blue (#dcebfa; dark #182839) through a new `--rota-head` token; the cells' own white background no longer hides it.
- Meal letters (B/L/D) in amber, blue and violet (`--meal-*` tokens); Day off chip rounded like the board.
- Weather: temperatures first, then the picture in a small white rounded box; pictures redrawn in the board's outlined style (`--wx-*` tokens, light, dark and print).
- Design only: no function, data or database change. Oakmere's front of house is still green because that colour is the business's own setting.

## Rota Stage D: Met Office weather in the day headers (12/12/2026, owner asked)

- Owner feedback 12/12/2026: the Met Office credit moved under the tools bar so the rota grid takes the full width; the weather pictures are now coloured (yellow sun, soft moon, grey clouds, blue rain, pale-blue snow, amber lightning) from new `--wx-*` tokens with light, dark and print-paper values (`src/components/weather/weather-icon.tsx`).

- Live, with owner approval: migrations `rota_forecast_meals` and `weather_forecasts` applied (live suites 5/5, 9/9, catalogue 8/8, table grants 3/3); `weather-sync` Edge Function deployed (v1). The owner saved the `MET_OFFICE_API_KEY` secret.
- Live, with owner approval: the Oakmere showcase now gets weather (`weather_showcase_site`; other demo businesses are still skipped), the 3-hourly schedule is on (`weather_cron`), and the first run stored 8 days of real Met Office forecasts for Oakmere Brasserie, shown in the rota day headers.
- New `weather_forecasts` cache with sync jobs and service-role-only functions (`20261213004300_weather_forecasts`), and a separate cron migration (`20261213004400_weather_cron`, every 3 hours at :17). Both are on the local harness only; `weather_forecasts_test` 9/9.
- New `weather-sync` Edge Function (job-ID pattern as `pms-sync`): fetches the Global Spot daily forecast for up to 40 sites with a Clock-in position, stores 8 days each, stops for the day on a 429, never logs the key. Reply reader `supabase/functions/_shared/weather/parse.ts` with tests.
- Rota day headers show the weather symbol and "high° low°" next to the day (grid and phone list); "Data supplied by the Met Office" shows under the grid. With no forecast: "No weather data", or for managers a link to set the site position in Clock-in settings. `src/core/weather.ts` and `src/components/weather/day-weather.tsx`, with tests.
- Docs: ARCHITECTURE decision, DATABASE_SCHEMA migration log, COMPLIANCE_CHECKLIST §22 (Met Office terms items marked [A] until checked), CLAUDE.md suite list.

## Rota: page copied from the FINAL-rota board (12/12/2026, owner asked; waiting for review)
- Head: "‹ Previous" and "Next ›" as plain white buttons, Build week in light blue with no icon, "Publish rota" in solid navy (the number of changes moved to its tooltip). The status line is plain text.
- Department pills: white with a small colour bar and dark text; the "No department" pill is removed.
- New orange "Busy days this week" note under the head (`src/modules/rota/busy-days.ts`, with tests): days with a confirmed event or dinners at least 25% above the week's average, and the department with the fewest people on that evening. It shows only when there is data; "Add a shift →" opens the add-shift panel for managers.
- Grid: day headers show only the day; forecast and planned hours moved to the header tooltip and the PMS line is no longer in the header. The Hours column shows only the hours (contract in the tooltip). Shift chips are plain tinted boxes with a coloured edge and a small radius; the "…" menu shows on hover and focus. Square swatch on group rows; wider Team column.
- The "On during" rows show only with Totals and filters open, and the open-shifts row only when there are open shifts.
- Kept and waiting for the owner's decision: Print and More buttons, warning and locked badges when they apply. Weather waits for Stage D.

## Rota: "Guests expected" row like the FINAL-rota board (12/12/2026, owner asked; live migration waits for approval)

- A new first row under the day headings, as circled on the board: "Guests expected", with the hint "From bookings and your covers forecast. Events are marked ★."
- Each day shows Breakfast, Lunch and Dinner with B/L/D letter badges and the expected guests. Under them, that day's confirmed events appear as orange "★ Name" boxes with "N guests · HH:MM". The Hours column shows "Week" with the week's dinners.
- Figures are real only, and "No data" shows where none is known.
  - Breakfast is the hotel's in-house guests of the night before (when the hotel system is on), otherwise the manager's entry.
  - Lunch and dinner come only from the manager's entries in Week plan, which has three new inputs: Breakfast, Lunch and Dinner.
  - Events come from the Events module (confirmed or completed; final numbers when set; London time).
- Migration `20261213004200_rota_forecast_meals` adds three optional columns to `rota_forecasts`. It has been run locally only; the live database waits for the owner's approval. Until it is applied, the row shows "No data" for meals and saving the week plan works as before.
- Nothing else on the board changed. The existing "On during" and "Open shifts" rows stay below the new row.

## Rota Stage A: page head, grid and tools bar like the FINAL-rota board (12/12/2026, owner approved plan; waiting for review)

- Page head: the title "Rota", then one line (week, site, status), with Previous, Next, Build week, Publish, Print and More along the top. On phones these are a two-column grid. Print is its own button, as the owner asked.
- More menu: View (Week, Day, 2 weeks, Month, This week), Arrange (Group by, Sort), Open and share (Clock in, My shifts, CSV, XLSX), and for managers This week (Record leave, Revert, Lock, Full screen). Every tool is still reachable; a test checks each one.
- Department pills replace the colour list. Tapping one shows only that department's shifts (the same `dept` filter as before). There is also a "No department" pill.
- Badges: Working Time warnings and "N changes to publish". The badge opens publishing.
- Grid: a "Team" column, short day headings, an Hours column (hours and "of contract"), group rows reading "FRONT OF HOUSE · 6 PEOPLE · 123 H", and a grey "Day off" chip. Shift boxes show the time only, and clicking one opens its menu, with Edit inside. Dragging still works.
- Under the grid, a tools bar holds the Grid/Stats toggle, Spotlight, Key, Totals and filters, Planning tools, Add a shift and Templates.
- Default grouping is now by department; Group by person is still in More. Phones keep their day cards.
- No database, permission or data-loading change. Checks: format, lint, typecheck, 2,657 tests and the build pass. In the browser: axe 0 and no sideways scroll at 1440 light/dark, at 360 and on the day view. Print emulation is unchanged.

## Design rollout, Task 5: the rota look (12/12/2026, waiting for the owner's review)

- Design only: no behaviour, data, link or permission changed. Each business keeps its own department colours; no default colour changed.
- Grouped by department, each group row has a soft band in the department's colour with its name in capitals in a darker shade of that colour (lighter in dark mode).
- The department list under the view buttons is now a row of pills, each with a small colour bar and the name in its darker shade; the Key names departments the same way.
- New `dept-ink` and `dept-band` styles are screen only, so the printed rota is unchanged (checked with print emulation). Contrast tests cover all 9 department colours in light and dark (names at least 4.5:1 on the card, shift tint and band).
- Shift cells keep their coloured left edge and 14% tint; the view buttons were already pills from Task 3.

## Reports area renamed "Reports & Insights" (12/12/2026, owner approved)

- The Intelligence area's name (dashboard title, sidebar, menus, phone and Search) changes from "Intelligence & Reports" to "Reports & Insights", matching the header's Reports drop-down. Wording only: the address `/areas/intelligence`, its contents and permissions are unchanged. A test keeps the two names the same.

## Briefing dashboard (12/12/2026, owner approved)

- The Briefing area now opens its own dashboard at `/areas/briefing`, in the Briefing colour: Needs attention (unread briefings), its sections (Briefings, Today, Manager Assistant), Today at a glance, Today's Plan and the Manager Assistant card. Today stays one of its tabs; the phone bar's Briefing tab is unchanged. People with only one Briefing page still go straight to it.
- Existing cards only, each with its own module and permission gate; no new data, route permission or migration.

## Design rollout, Task 4: area dashboards in their own colours (12/12/2026, waiting for the owner's review)

- Design only: no behaviour, route, data, link or permission changed.
- Each area dashboard (`/areas/<area>`) takes its header colour: the page header card gets the area's dark shade as its left edge and a 52px icon square with the area's icon (hidden below 640 px); section tiles and key-figure icons use the area's pale tint and dark text (lighter text on a darker tint in dark mode).
- Colours come from the existing header area classes (`areaColourClass()` in `areas/_areas/plan.ts`). Maintenance uses the Safety colour and Intelligence uses the Reports colour (they have no header colour of their own).
- `PageHeader` has an optional `icon` and reads `--page-accent` for its edge (blue when unset, so other pages look the same). `IconCircle` has a new `area` tone.

## Headline cards and skills you can replace (12/12/2026, owner approved)

- The blue headline card (13 pages: Tasks, Issues, Approvals, Action Centre, Handovers, Briefings, Today, Events, Audits, Maintenance, Food safety, Stock, Reports summary) is no longer a tall half-width card. It sizes itself to its space: across the page it is one compact band (figure and title, note, white "Open …" button); narrow, on phones or beside other cards it stacks. `HeroRow` puts several cards side by side from 768 px (owner: more than one card sit next to each other, not full width). The corner notch and arrow are replaced by the button, which shows the link's words.
- Skills matrix: people with `staff.manage` get a rename (pencil) and remove (bin) button on each skill. Renaming keeps everyone's levels; removing asks first and archives the skill (hidden from the matrix and profiles, history kept). New actions `renameSkill` and `removeSkill` (workspace, module, permission, Zod, business-scoped update). No database change: the existing policy already allowed managers to update `name` and `archived_at`. Shifts that already require a removed skill keep that requirement.

## Design rollout, Task 3: shared components (12/12/2026, waiting for the owner's review)

- Plan: `docs/superpowers/plans/2026-12-12-design-rollout.md`. Design only: no behaviour, route, data or permission changed.
- Tokens move from turquoise to the FINAL boards' blues (light, dark and print): pale blue tint and table head, blue accent text and hero card, grey card edge, white Manager Assistant surface with a blue edge. The public site (`.brand-navy`) is unchanged.
- Page header (every page using `PageHeader`): a white card with a blue left edge and a bold title; the back link stays above it.
- Tabs and link tabs are pills: the current one is solid blue, the others plain text.
- Tables: pale blue header row with dark header words.
- Icon holders (rows, section headings, stat tiles, empty states) are 10px rounded squares; section headings are bold; alerts have 14px corners.

## Design rollout, Task 2: the desktop Overview (12/12/2026, waiting for the owner's review)

- Plan: `docs/superpowers/plans/2026-12-12-design-rollout.md` (owner approved). Design only: no behaviour, route or permission changed.
- From 768 px the greeting is a pale blue card (deep blue in dark mode) with "Saturday 12/12 · {property}", the greeting and its line, and the Change background and Dashboard settings buttons. The chosen scene stays as a faint picture behind it. From 1280 px it sits beside the Manager Assistant card, as on the FINAL-dashboard board.
- New "Your areas" row (from 768 px): one card per header area the person can see, opening that area's dashboard, with up to two figures from the area key figures. Only figures the Overview already reads are used, so it adds no query; an area without figures says "No data". The area colour is only the small disc by the icon.
- Charts are calm blue: `--chart-line` #3a86d6, `--chart-highlight` #12355c (today's bar; #eaf4fd in dark mode), `--chart-track` #e4edf7 (light and print). The Operational Health bars use the chart blue when on track; amber and red stay for attention and at risk; the ring stays green.
- Key Priorities rows have the board's blue left edge.
- Phones are unchanged (they have the area tiles).

## Phone Overview for managers, parts 1–3 (12/12/2026, waiting for the owner's review)

- Spec: `docs/superpowers/specs/2026-12-12-phone-overview-design.md` (owner approved; the avatar stays in the phone header).
- Bottom tabs for managers: Overview, Today, Approvals (count), Rota (else Tasks), More. Staff tabs are unchanged. Every page keeps its address.
- More opens a bottom sheet: name and role with Profile, All pages (the full list at `/more`), Properties & departments, Settings & permissions, Help, Security, Legal, switch business, theme and Sign out. Without JavaScript the tab still goes to `/more`.
- The phone greeting is light: "Saturday 12/12 · {property}" (the property is the existing picker when there are several, so the property strip under the header is hidden on this page) and "Good morning, Alex.". The navy phone hero and its scene are gone on phones; the desktop band is unchanged.
- 8 business-area tiles (4 × 2) in the area colours with their counts. A tile opens a sheet with "Open {area} dashboard", the area's pages and the top "Needs you" item (loaded when the sheet opens, from the same Action Centre read as the desktop dropdowns).
- The "Change background" picker is now on the desktop band only, as phones no longer show the scene. The dashboard settings button stays on phones beside the greeting.
- Code: shared `BottomSheet`, `PanelPageRows`, `NeedsList` and `headerLabels()`; the old four phone tiles (`area-tiles*.ts(x)`) are removed.
- Part 3, a short phone Overview: under the tiles only Manager Assistant, Key priorities and Today's plan by default. A **Customise** button under the last card (owner: not under the tiles) opens "Your phone cards": switch cards on or off and move them up or down, at most 5 (the list says so when full), "Use the default" puts it back. Saved for that person only, under the existing `member_preferences` surface `page:dashboard/phone` (no database change); the desktop layout does not change.
- Today's plan shows the next 3 items on phones with "N more items today" (6 on desktop, as before); its "View calendar" link is hidden on phones when the calendar card is not on the phone.
- The desktop "Customise" (desktop layout) button is hidden on phones on the Overview only, so there is one Customise there; the desktop layout is still edited from a computer.

## Crystal-clear buttons (12/12/2026, waiting for the owner's review)

- Owner: "All the buttons I want them crystal clear with a shadow as the Iphone buttons". Design only; no behaviour changed.
- New `.glass-button` (clear frosted glass, white top highlight, hairline edge, soft two-layer shadow, slight press-in) and `.glass-rim` (coloured buttons keep their colour and get the same rim and shadow) in `globals.css`, with dark-mode values and plain fallbacks for high contrast and forced colours.
- Button: secondary, outline, Manager Assistant entry and inverse are clear glass; primary, accent, ink and destructive keep their colour with the glass rim (destructive also gets the gloss). Ghost and link stay plain text buttons. The public site keeps its flat navy buttons.
- Header and phone: search, notifications, area buttons (the active one keeps its tint), All pages, property picker, the Overview hero's round buttons and the Needs you open arrows are clear glass; Regulatory, Manager Assistant and the avatar keep their colours with the glass rim.
- Page tabs, period pills and the rota are unchanged.

## Header menu redesign, Stage 2: phone (12/12/2026, waiting for the owner's review)

- **Light phone header and bottom bar**, as the approved phone boards: the logo, search, the navy **Regulatory** scales button with its count, notifications and the account menu on white (dark surface in dark mode); the property picker on a light strip below; the bottom bar keeps its tabs, with the current one in a pale blue pill.
- **More is grouped like the header**: Overview, then the 8 areas (Briefing, Operations, Food & Beverage, People, Safety & Compliance, Rooms & Housekeeping, Finance & Commercial, Reports & Insights) each with its colour disc and tinted icons, then Properties & departments, Settings & permissions and Help. It holds exactly the same links as before, only regrouped; the Find a page box, the search and the bottom-bar tabs are unchanged.
- **Not changed (design only, owner 12/12/2026):** no page, link, permission, tab or flow was added or removed. The phone boards also show an account sheet without the avatar, a different set of bottom tabs and area sheets on the Overview; those change how the app works, so they wait for the owner's decision.
- **Checks:** format, lint, typecheck, 2,490 Vitest tests and the production build pass. In a browser at 360 px (Overview, More, Rota; light and dark): 0 axe violations, no sideways scroll, every header button 44 px. The e2e spec for the phone header and More was updated; it has not been run on live.

## [Unreleased]

### Header menu redesign, Stage 1: desktop header (12/12/2026, waiting for the owner's review)
- **The sidebar and icon rail are gone on desktop and tablet.** One sticky header instead: the logo, the pinned pages (Overview, Today, Approvals, Rota), search, the **Regulatory** button (navy pill with its count), the **Manager Assistant** button, notifications and the account menu; below it, one button per business area (Briefing, Operations, Food & Beverage, People, Safety & Compliance, Rooms & Housekeeping, Finance & Commercial, Reports & Insights; empty areas are left out) and **All pages**. The property picker and date sit in a row under the header.
- **Area dropdowns:** one click opens the area's pages (icon, name, a grey line, counts) beside **Needs you**: up to four of the person's own open Action Centre items for that area, critical or overdue first, read only when the dropdown opens (`loadNeedsYou`, RLS as the user). If they cannot be read the dropdown says so and offers "Try again" (never "nothing needs you" by mistake). Esc closes and returns focus to the button; a click outside or following a link closes it; one dropdown at a time.
- **All pages (redone to match the approved board, 12/12/2026):** a full-width panel with a page search ("Type to find a page…"); one card per area with its colour along the top, its pages (icon, name, count, grey line) and a Dashboard link; areas not built yet as "Soon" (managers only) and, at the foot, Properties & departments, Settings & permissions and Help (each only when permitted). The account menu carries the same three links. At the owner's request "Needs you" is not repeated in All pages: it is on the Overview dashboard (and in each area dropdown).
- **Colours:** each area has its own colour, used only in the area row and the dropdowns; the main accent is now blue (`--primary` #1c64ad light, #7db8f2 dark; the approved #1f6bb8 was darkened slightly to pass AA on the alert washes). The phone layout is unchanged in this stage.
- **Checks:** format, lint, typecheck, 2,474 Vitest tests and the production build pass. In a browser on the local build (Overview, Rota, People area, Settings at 1440 and 1280 px, light and dark), 0 axe violations with the page alone, with an area dropdown open and with All pages open, no sideways scroll, and "Needs you" loaded each time. The e2e specs that clicked the sidebar now use the header; they have not been run on live yet.

### Saved the current design before the header-menu redesign (12/12/2026)
- The owner asked to keep today's design (crystal-glass navy sidebar, mint and turquoise) so we can go back to it. The code is commit `7496de3`, kept in both branches' history (the tag `crystal-design-backup-2026-12-12` is local only: this environment cannot push tags). Six screenshots and notes on how to bring it back are in `docs/redesign/current-design-2026-12-12/`. No app code changed.

### Regulatory Intelligence: second batch of sources and Library (built and applied to the live database 11/12/2026; Oakmere demo rebuilt the same day)
- **Library:** 41 new pending candidates (`20261213004100_reg_candidates_seed_batch2.sql`): environment 11 (waste duty of care, workplace recycling in England, Wales and Scotland, single-use plastics bans, packaging EPR), data protection 3, accessibility 3, consumer 5 (Price Marking (Food and Drink Services) Order, beer and wine measures, drip pricing and fake reviews), other 7 (smoke-free rules in each nation, Gambling Act 2005, Pubs Code), plus 12 food items: the Welsh, Scottish and Northern Ireland hygiene and food information rules, food hygiene rating display in Wales and Northern Ireland, Food Standards Scotland's CookSafe (new address; the old one returned 404) and calorie labelling in England. Every address fetched and checked on 11/12/2026; evidence and [A] notes in `docs/regulatory/library/`.
- **Sources:** DEFRA's GOV.UK feed and the Welsh Government announcements RSS (`20261213004000_reg_sources_seed_batch2.sql`), both switched off until Test now passes. Left out, with measurements: Environment Agency (permit notices), OPSS (no matches); Food Standards Scotland, HSENI and the Scottish Government publish no feed, so their key documents are Library items.
- **Industry guidance:** no candidates; trade-body guides are not on official hosts or under the Open Government Licence.
- **Licence:** the attribution wording is now confirmed on nationalarchives.gov.uk; gov.wales and foodstandards.gov.scot point to the same licence. Still left: the ICO's own guidance (its site was down for maintenance) and the Gambling Commission's guidance (host not reachable from the build session).
- **Tests:** `regulatory_monitor_test` M14 (14/14); seed tests check every new address is https, official and canonical, and that no document repeats across both batches.
- **Owner approval and switch-on (11/12/2026):** the owner approved all 41 candidates (now in the Library; the monitor fetches them 15 per check, and each fetched text then waits for verification). Test now passed for both sources (DEFRA: 6 of 20 entries kept, 6 versions; Welsh Government: 1 of 100 kept, 1 version; no errors) and both are switched on. The 7 new versions are waiting for verification in the Console.

### Regulatory Intelligence, R3: plain-English explanations and Assistant tools (built and applied to the live database 11/12/2026)
- **Explanations:** each new version of a regulation can carry a plain-English explanation in a fixed form (main points, what it asks of businesses, dates, still to verify). Every statement must quote the official text; a statement whose quote is not found in the sections it names is removed before it is recorded. Businesses see an explanation only once Taventra has verified that version; the reader shows it above the text as "Practice explanation (picked from the text, no AI)" or "AI explanation, checked against the text", with links to the sections quoted, and lists the sections a version removed.
- **Console → Regulatory → Explanations:** an "Analyse waiting versions" button (platform admins, two-step sign-in) explains up to 10 waiting versions with the free practice explainer, or up to 3 with live AI when the AI Core live switches are on and the monthly regulatory analysis budget (`private.app_settings.reg_ai_monthly_budget_pence`, default £0) is above zero. The live model gets no tools, the official text is marked untrusted, the database checks the server proof and the budget again on every record, and every run (cost, tokens, outcome) is kept in `private.reg_ai_runs`, including failed ones.
- **Assistant:** four read-only tools for managers with `regulatory.view` (`reg_search`, `reg_item`, `reg_obligations`, `reg_controls`); answers are labelled verified or not yet verified and end with the information-only line.
- **First practice run on live (11/12/2026):** 9 verified versions explained with the practice explainer, recorded as the platform admin through `reg_admin_record_analysis` (the same code the button runs, at no cost). A tenth (Employment Rights Act 2025 Commencement No. 7 Amendment Regulations) was held back until the fixes below, then explained. Card checked on live data at 360 px and 1280 px, light and dark: no sideways scroll, 0 axe violations.
- **Whole queue explained (11/12/2026):** the remaining 22 waiting versions (including new arrivals) were explained with the practice explainer, so every version in the Library now has one (32 in total, 0 waiting). For large documents only the lines the explainer reads were fetched (opening lines of early sections, duty lines, commencement lines); a check against full texts showed identical output.
- **Demo rebuilt (11/12/2026):** Oakmere demo rebuilt on live at the owner's request after the R3 changes (70 members, 1,470 shifts, 5 licences, 12 prep items).
- **Fixes (11/12/2026):** the practice explainer no longer splits sentences at abbreviations such as "No.", "reg." or "s."; each date now shows the sentence it comes from instead of repeating the date; the explanation card now sits above "Official text". The tips regulations got a fresh practice explanation with the new date wording.
- Migration `20261213003900_reg_ai_analysis`; suite `regulatory_r3_test.sql` (13/13); `ai_staff_tools_test` now counts 29 catalogue tools.

### Regulatory Intelligence, R2: monitoring (built and live 11/12/2026)
- **Live rollout (11/12/2026):** migrations 003500–003700 applied; `reg-monitor` deployed (v2 after a non-breaking-space transcription fix); all 11 sources passed Test now; 33 Library documents approved; monitor switched on and its first scheduled runs watched; the first 34 versions decided (15 verified, 18 rejected, 1 left for the owner).
- **Keyword rules fixed after live runs:** "Food Standards Agency/Scotland" no longer counts as a food standards topic (it let every FSA feed item through), and everyday "tips" no longer files items under employment; tips law still does. Live in `reg-monitor` version 3 (deployed 11/12/2026).
- **Quieter feeds (11/12/2026):** a feed entry is kept only when a keyword is in its title; a summary-only match counts only for entries GOV.UK labels as guidance, policy, forms or consultations, so news stories and enforcement cases that merely mention a keyword are left out; "Independent report:" joins the titles always left out; "disabled" now counts for accessibility. Checked by hand against the first 30 decisions: at least 13 of the 18 rejected would have been left out; 11 of the 12 verified pass on their title, and the twelfth (a policy paper) on its summary. Live in `reg-monitor` version 4 (11/12/2026).
- **Rejected items (11/12/2026, migration `20261213003800_reg_not_relevant`):** rejecting a version in the Console now marks a feed item "Not relevant" instead of leaving it "Awaiting verification"; it stays on record but leaves businesses' dashboard cards and Updates lists. A rejected Library item goes back to "Analysed" and a verified item stays verified. A new version of a not-relevant item is reviewed again. The migration also corrects items already rejected. Applied to live 11/12/2026: the 18 rejected feed items now read "Not relevant"; the Environmental Permitting amendment is still awaiting the owner.
- **Monitoring:** a `reg-monitor` Edge Function, called by a 30-minute queue (`reg-monitor` cron, kill switch `reg_monitor_enabled` in `private.app_settings`, off unless set to `on`), reads official feeds (GOV.UK organisation Atom feeds, legislation.gov.uk new-legislation feeds, the GOV.UK content API) and re-reads each Library document every 7 days. New and changed documents are stored as immutable versions with sections and a comparison against the previous version ("Changed in this version"), classified by free keyword rules (category, areas, department kinds, nations; no AI) and put in the Console's verification queue; verified facts are never overwritten.
- **Polite fetching:** https only, official hosts only, an identifying user agent, at most one job per host per run, five seconds between legislation.gov.uk requests (its Crawl-delay), a 2-minute run cap, back-off after failures (1 h, 4 h, 12 h, then daily) and blocking on 401, 403 or 451. Regulator feeds keep only entries that match a hospitality keyword rule and drop corporate, statistics and transparency titles.
- **Console:** "Test now" on each source (two-step sign-in), next check time, and the first batch of research: 11 sources (switched off until tested) and 33 Library candidates for Food Safety, Health & Safety, Fire Safety, Licensing & Premises and Employment, each checked on the official page (`docs/regulatory/`).
- Library screens show the Open Government Licence v3.0 attribution. Help guide step "How the Library stays up to date". Migrations `20261213003500` to `20261213003700`; suite `regulatory_monitor_test.sql` (13/13).

### Regulatory Intelligence, R1 (built 11/12/2026; applied to the live database 11/12/2026)
- **Regulatory Intelligence module** (`regulatory_intelligence`, granted per business like any module): a scales button in the header (with the number of items waiting) opens `/regulatory` with three tabs: **Feed** (what is new or changed in the last 90 days, by category), **Library** (documents in force per category) and **Licences**. Each category opens a workspace (Library, Updates, Obligations, and Licences under Licensing) with search and nation/type filters.
- **Item page and reader:** the official text as retrieved, shown as text only, with contents, search and "Changed in this version"; a link only to the item's own https official host; versions, verification, sightings and history. Unverified items are labelled and never treated as confirmed. Every page says it is information, not legal advice.
- **Your decisions:** on a verified item a business records Does not apply, Action required or Already in place, adds obligations (nations, responsible role, evidence, review frequency and date) and links them to its own checks (checklists, audits, SOPs, HACCP plans, assets, qualifications, properties). Every change is kept as history.
- **Your licences** (`/regulatory/licences`): the business's own licences by property (13 types, including Scottish ones), holder, dates (no expiry for an English or Welsh personal licence), conditions as written on the licence with linked checks and a "No check linked" marker, and a private scanned copy (PDF, JPEG or PNG, 10 MB, one-minute links).
- **Showcase demo (11/12/2026):** Oakmere has the module on, both properties in England, five licences of its own (two with fee dates coming up, one red in the Action Centre) and premises licence conditions not yet linked to a check. Rebuilt 11/12/2026.
- **Phone fixes (11/12/2026):** the phone header narrows the gap between its round buttons when the scales button is shown, so it fits a 360 px screen; on Settings → Locations the department and outlet rows now wrap instead of pushing the page sideways (an older problem, found in the same check).
- **Action Centre:** "Regulation to assess" (items waiting for a decision) and "Licence date coming up" (expiry, or a fee or renewal date, within 60 days; red at 14 days). **Reminders** at 07:41 UTC daily notify the people who manage licences once at 60 days and once at 14 days before each date.
- **Property nation** in Settings → Properties (England, Wales, Scotland, Northern Ireland; suggested from the postcode, never saved until chosen), used to show the right rules.
- **Taventra Console → Regulatory** (`/admin/regulatory`, platform admins; changes need two-step sign-in): verification queue (oldest first) with the retrieved text beside the facts to confirm, a facts editor, Library candidates (propose, approve, reject) and source health with on/off. Monitoring, fetching and "Test now" come in R2; until then the Library is empty and the dashboard says so.
- Three permissions (`regulatory.view`, `regulatory.assess`, `regulatory.licences`). Migrations `20261213003000` to `20261213003400`; suite `regulatory_test.sql` (29/29). Help guide "Regulatory Intelligence and your licences". Harness-only browser fixtures in `supabase/tests/fixtures/regulatory_fixtures.sql` (never for live).

### Food & Beverage: prep list, 86 board and refusals log (deployed to production 11/12/2026): 11/12/2026
- **Prep list** (`/kitchen/prep`, Daily Operations): a list for today per period (all day, morning, evening), built from the property's prep items at their par levels. Chefs see their own section's tasks plus unassigned ones and tick them To do, Doing, Done or Not needed. Managers add one-off tasks, change quantities, assign a person and close the list; prep items are kept in **Prep items** (`/kitchen/prep/library`), with optional links to a dish (Allergens) or stock item (Stock). A list still open after its day shows in the Action Centre.
- **86 board** (`/eighty-six`): anyone at the property marks a dish or drink as unavailable (kitchen or bar, with a reason) and brings it back. Entries clear themselves at 04:00 London time, including on clock-change days.
- **Refusals log** (`/bar/refusals`): staff record a refused sale of alcohol or another age-restricted product in a few taps (time, area, reason, ID shown, optional short description with no names or photos, optional witness). Staff see their own; managers see all, mark them reviewed, add notes and download a CSV (logged). Records cannot be changed or deleted; corrections are added as notes. New refusals show in the Action Centre until reviewed. Refusals and 86 entries are deleted after 12 months.
- **Kitchen, Bar & drinks and Restaurant pages** gain prep, 86 and refusals figures and cards, and a "Record a refusal" button on Bar & drinks.
- Fixed: the hub card grid no longer scrolls sideways on phones when an issue has a long title.
- Five new permissions (`fnb.prep`, `fnb.prep_manage`, `fnb.eighty_six`, `fnb.refusals_record`, `fnb.refusals_view`), added to existing roles by their template. Migrations `20261213002100` to `20261213002600`; suite `fnb_test.sql` (18/18). Applied to the live database on 11/12/2026 with the owner's approval (live: `fnb_test` 18/18, `catalogue_test` 8/8, `table_grants_test` 3/3; function bodies identical to the tested copy; security advisors show only the accepted warning types).
- **Demo data** (migration `20261213002700_demo_fnb`, demo step 31): the Oakmere demo gets 12 prep items with today's list part done and yesterday's evening list left open, three dishes and drinks on the 86 board (plus one brought back), and eight refusals over the last fortnight (two waiting for review). Applied to live and the demo rebuilt on 11/12/2026 at the owner's request.
- Fixed: the demo's 86 board emptied at 04:00 when the demo was rebuilt during the night. Demo entries now stay on the board until the first 04:00 at least four hours after the rebuild (migration `20261213002800_demo_fnb_86_expiry`; applied to live and the demo rebuilt on 11/12/2026).

### Area dashboards, Phase 2 (deployed to production 11/12/2026): 11/12/2026
- **Key figures on each area dashboard**, from the Overview's own figures (no new database reads): Operations (checks done, checks overdue, decisions waiting), Food & Beverage (covers forecast, events today, event guests, dishes with approved allergens), People & Workforce (on shift, on leave today, decisions waiting), Finance & Commercial (labour this week against budget, with pay access and two-step sign-in, as today), Safety & Compliance (checks overdue, and over the last 7 days temperatures out of range, open food safety incidents, rejected deliveries, missed cleaning). A figure the person may not see is left out; a failed read says "Unavailable"; no records say "No data", never 0.
- **The Overview's cards placed by area**, each with its usual permission check: Today's plan and Today at a glance (Operations), Covers forecast and Calendar (Food & Beverage), Calendar (People), Food safety, Checks on time and Health by area (Safety). Section tiles show the same count as the menu.
- **Intelligence dashboard:** Operational health, Health by area, a Reports card (the report groups the person can open) and the Manager Assistant; room for more later.
- **Action Centre area filter:** "View all" on an area's Needs attention opens the Action Centre showing only that area's items, with "Show every area" to clear it.

### Area dashboards, Phase 1 (deployed to production 11/12/2026): 11/12/2026
- **Each area opens its own dashboard** (owner, 11/12/2026). The sidebar and the tablet rail list areas only, one link each, with nothing to expand. Areas with several sections open `/areas/<area>`, with a "Needs attention" card (that area's items from the Action Centre, current property) and a "Sections" card; both can be moved, resized and hidden in Customise (saved in the person's existing preferences, no database change). Intelligence & Reports always has a dashboard, as more is coming there. Daily Briefing opens Today. Areas with one section go straight to that page.
- **Section tabs on every page of an area:** "Overview" (the dashboard) and the area's sections, on phone too (the row scrolls sideways). The separate Workflows and Incidents tab rows are gone, as the area tabs now do the same job. The More page and the jump menu list each area's overview first.
- Overview tiles link to the area dashboards. An unknown or unavailable area shows "Page not found".

### Redesign rounds 3 and 4 (deployed to production 11/12/2026): 11/12/2026
- **Menu by area of the business.** The sidebar now follows the agreed domain menu (Overview, Daily Briefing, Operations, Guests & Front Office, Food & Beverage, Rooms & Housekeeping, Spa & Wellness, People & Workforce, Finance & Commercial, Safety & Compliance, Maintenance & Facilities, Marketing). Areas not built yet show a "Soon" tag to people who can change settings, with no link. The footer keeps Properties & departments, Settings & permissions, Help and the person, as before (owner, 11/12/2026).
- **New look:** floating rounded sidebar with a clear-glass finish, a compact Manager Assistant card above the footer, glossy buttons with stronger shadows (switched off for high-contrast and forced colours), full-width pages, and a clear-glass Overview header. The Taventra logo is unchanged.
- **Restaurant, Kitchen and Bar & drinks pages** (Food & Beverage), built only from records the app already keeps for the current property and today: checklists, temperatures, deliveries, cleaning, open issues, who is on shift, forecast covers, events, stock below reorder level and allergen records. Bookings and till figures say "Not connected". Allergen, recipe and HACCP cards carry the usual wording that the app does not certify dishes or guarantee food safety.
- **Customisable Overview:** in Customise, anyone can drag widgets (or use the arrows), make each full or half width, hide widgets and add them back from an "Add widgets" list. A saved layout now applies on every screen size. Sizes are saved in the person's existing preferences (`wide` list); no database change.
- Not built yet, each needs a database proposal first: Prep list, 86 board, Refusals log (built 11/12/2026, above).

### Staff documents: 10/12/2026
- **Documents on a person's profile (HR & Pay).** HR managers with two-step sign-in add right-to-work copies, contracts and other documents (PDF, JPG, PNG or WebP, up to 10 MB), download them through one-minute links and remove them. The person can see and download their own. Every list view, add, download, removal and automatic deletion is recorded in the HR access log (no titles or file names).
- **"Check again by" date** for time-limited permission to work: HR managers get a notification 28 days before.
- **Automatic deletion:** right-to-work copies 2 years after employment ends, other documents 6 years after; a daily job deletes the records and the new `storage-purge` Edge Function deletes the files.
- **No leave or sickness documents** (owner decision 10/12/2026): staff must not upload leave notes or sick notes, and the upload form says not to upload health information. The "Leave: document uploads" roadmap item is closed as not building.
- Migrations `20261213001900` and `20261213002000`; suite `staff_documents_test.sql` (16/16). Applied to the live database on 10/12/2026 with the owner's approval and the `storage-purge` Edge Function deployed (live: `staff_documents_test` 16/16, `catalogue_test` 8/8, `table_grants_test` 3/3; security advisors show only the known warnings). Browser check on the demo: the person's own Documents card at 360 px and desktop, light and dark, no sideways scrolling, 0 axe violations; no second two-step sign-in card on other people's pages.

### AI readiness sweep: 10/12/2026
- **Ten more read-only AI Core tools** (not live): what needs attention in allergens, audits, briefings, events, handovers, stock, SOPs and time & attendance (from the person's own Action Centre, so the same rules and masking apply; time items send kind and count only), housekeeping room status (counts and priority rooms, never who a room is assigned to or notes) and hotel figures (arrivals, departures, occupancy; stale figures flagged). All department level or above, each needing its module.
- **Sixteen more business events**, each readable only under its module's rules: audits submitted and approved, maintenance jobs reported and fixed, stock below reorder level, stocktake approved, briefing published, handover submitted, SOP version published, allergen dish approved, event confirmed or cancelled, room inspected, PMS sync failed, certificate expiring (hourly sweep in batches, once per expiry) and timesheet approved. Payloads hold ids, codes, dates, counts and flags only.
- **Follow-up fixes:** the certificate expiry check now works in batches of 500 each hour, soonest expiry first, instead of every business at once each night (migration `20261213001800`); applied to live 10/12/2026 (`ai_readiness_test` 28/28). The Oakmere demo was rebuilt the same day with the HACCP plan and supplier approval step (`20261213001400`); a new test confirms an approved timesheet cannot be un-approved, so it is announced only once.
- **DPIA draft** for the AI Core (`docs/DPIA_AI_CORE.md`, not signed off): purposes, lawful basis, data classes per tool and event, what is masked and refused, provider questions, retention, risks.
- Nothing is switched on: no provider key, no spend. Migrations `20261213001500`–`20261213001700`; suite `ai_readiness_test.sql` (26/26). Applied to the live database on 10/12/2026 with the owner's approval (live: `ai_readiness_test` 26/26, `catalogue_test` 8/8, `table_grants_test` 3/3; security advisors show no new warnings).

### HACCP plan builder and supplier approval: 10/12/2026
- **One supplier list for the business** (`public.suppliers`, formerly Stock's own list) with address for traceability. Food safety and Stock share it; Stock's screens are unchanged.
- **Supplier approval (Food safety):** each supplier is Not assessed, Approved, Approved with conditions or Suspended, with the checks recorded (registered with the local authority, hygiene rating and date checked, certification and expiry, food safety system, products), a review date (default 12 months) and a full history. Certificates, insurance and specifications can be uploaded (private bucket `supplier-docs`, 10 MB, PDF or image, 60-second links); documents expiring within 30 days and overdue reviews appear in the Action Centre. The screens speak of "evidence of your checks", never "legally approved".
- **Delivery checks pick a supplier from the list (warn, don't block, owner 10/12/2026):** a supplier that is not approved, or has an expired document, shows a warning and the person must give a reason; the delivery is still recorded. The delivery keeps the supplier's status at the time. Typed names match an existing supplier or, for managers, add a new one. Existing deliveries are linked to suppliers by name.
- **HACCP plan builder (Food safety):** one plan per property built on the 7 HACCP principles: scope, guidance in use (SFBB, Safe Catering, CookSafe or own system), prerequisites, numbered process steps with hazards and controls, and critical control points with critical limit, monitoring, frequency, who is responsible, corrective action, verification and links to the equipment, cleaning tasks or delivery checks that record them. Starts from a catering template for the property's nation (suggested from the postcode) that the business adapts. Publishing makes a version that cannot be changed; edits make a new draft; old versions are kept and printable. "Something changed" records a change and asks for a review in the Action Centre, as does a passed review date.
- **Live monitoring:** the plan page shows, for each critical control point, records expected and made in the last 7 and 30 days, readings out of range, cleaning missed and deliveries rejected, with problems in red.
- **Report and inspection pack:** a new "HACCP and suppliers" report (plans, CCP monitoring, suppliers, deliveries from suppliers not approved; problems in red) and a "HACCP plan" section in the inspection pack linking to the printable plan.
- **Ready for the AI Core:** business events `haccp.version_published`, `haccp.review_triggered`, `supplier.status_changed`, `supplier.document_expiring`, `delivery.unapproved_supplier`, and read-only tools `haccp_plan_status` and `suppliers_attention` (no contact details).
- Fix found by the browser test: a published plan's page failed to open ("Something went wrong") because the server page imported the change-kind list from a client component file; the list now lives in `src/modules/food-safety/haccp/change-kinds.ts`. The e2e spec `haccp-suppliers.spec.ts` passes against live (owner test account a platform admin only for the run; its test businesses deleted afterwards).
- Migrations `20261213001000`–`20261213001400`; suites `haccp_suppliers_test.sql` (25/25), `export_audit_test.sql` (14/14). `001000`–`001300` applied to live on 10/12/2026 with the owner's approval (live: `haccp_suppliers_test` 25/25, `food_safety_test` 12/12, `catalogue_test` 8/8, `table_grants_test` 3/3; security advisors show no new warnings). The demo step (`001400`) runs only when the owner asks for a demo rebuild.

### Reports on screen, explained, with problems in red (stage 2 of 2): 10/12/2026
- **15 more reports**, each on screen at `/reports/<report>` with the same period and property pickers, Print and Download (Excel, CSV, PDF), so the hub now has 24: Operations (checklists, tasks, issues, handovers and briefings, maintenance jobs, audits, housekeeping, events, stock), Food safety (temperature log, delivery checks, cleaning, corrective actions), People (leave and sickness) and Rota & time (labour against budget).
- **Problems in red:** missed or late checklists; overdue or late tasks and corrective actions; issues still open; unread handovers and briefings nobody read; overdue or late maintenance jobs; failed audits and overdue audit actions; rooms sent back or cleaned after check-in time; overdue event tasks and missing final numbers; uncounted stock items, waste and count differences; temperatures out of range or with no action; rejected deliveries; missed or late cleaning; sickness and unauthorised absence; weeks over the rota budget.
- **Who can open them:** each report follows the rule of its module (for example Maintenance + `maintenance.manage`, Stock + `stock.manage`, Rota + `rota.manage` for leave and labour budget); the operations-type reports need Reporting + `reports.view` and their module. Stock money totals come from `report_stock`; labour cost columns appear only with `pay.manage` and a two-step sign-in, otherwise the report says so.
- **Download log:** `log_export` accepts the kinds maintenance, audits, housekeeping, events, stock, leave and labour_budget (migration `20261213000900`, `export_audit_test.sql` 13/13). Applied to live on 10/12/2026 with the owner's approval.

### Reports on screen, explained, with problems in red (stage 1 of 2): 10/12/2026
- **Every report opens on screen** at `/reports/<report>` (operations, food safety, allergen chart, attendance and training, certificates, rota, timesheets, payroll, labour cost) for the period chosen (This week, Last week (default), This month, Last month, or chosen dates) and one property or all of them, with Print and Download (Excel, CSV, PDF). The screen and the file come from the same builder (`src/modules/reporting/reports/`), so they always match. Downloads go through `/reports/<report>/download` and are logged first, as before; the older download links still work.
- **Explained for whoever reads or prints it:** each report has a header (business, property, departments, the period written out, who produced it and when), "What this report shows", key findings as sentences, headline figures, tables with units and totals, "No records in this period" when empty, and "How to read this report".
- **Problems in red (owner, 10/12/2026):** anything outside its limits is red on screen, in Excel (red font) and in the PDF (red text), and is also named in words (CSV has a Problem column). Correct values keep their normal colour. Examples: late or missed clock-ins, breaks more than 5 minutes over the planned length (new `long_break` timesheet flag), missed or late checklists, temperatures out of range, cleaning missed, open shifts, drafts, missing or expired certificates, dishes needing review, payroll checks and time entries with no pay rate.
- **Hub full width:** `/reports` and every report use the full width; each card shows "N problems in this period" in red or "No problems in this period", worked out for the hub's period and property and streamed in after the page.
- Pay reports still need `pay.manage` and a two-step sign-in, now to open them as well as to download. Stage 2 (15 more reports) needs a database change to the download log and will be presented first.

### Shift reminders and "not clocked in" alerts: 10/12/2026
- **Reminder before each published shift:** a notification (and push) to the person 1, 2, 4 or 12 hours before the start, or off. The business chooses on Rota → Planning (default 2 hours). Staff see the time they were told: an unannounced change keeps the published time until the rota is published again, and a newly announced time gets one new reminder.
- **"Not clocked in" alert:** 10, 15 or 30 minutes after the start (default 15), or off, when nobody has clocked in for a published shift. It goes to the person and to the managers with `time.manage` for that department and property. Needs Time & Attendance; nothing after 6 hours.
- **Each person can turn their own reminders off** on the Me page (`set_my_shift_reminders`); managers are still told when they don't clock in. No reminders for open shifts, drafts or days on approved leave.
- **How it runs:** the database job `shift-notices` (pg_cron, every 10 minutes) calls `private.shift_notice_sweep()`; `private.shift_notices_sent` makes each notice go once. Migration `20261213000800_shift_reminders`, suite `shift_reminders_test.sql` (13/13).

### Reports Part B, stage 2: the Reports hub: 10/12/2026
- **Reports hub at `/reports`:** every report the person may open or download, in groups (Operations, Food safety, People, Rota & time, Pay), each with Open and a Download menu (Excel, CSV, PDF). One period picker for the reports that use a period. Which cards appear comes from `reportCatalogue()` (`src/core/report-catalogue.ts`, Vitest), which mirrors each download route's rules; the routes still check every request.
- **Owner decision:** someone with pay permission but no two-step sign-in sees the Pay group with its cards locked and a "Turn it on" link; downloads stay refused (404) until they sign in with two steps.
- **Operations summary moved** to `/reports/summary` (food safety section at `#food-safety`); old `/reports?scope=…` links redirect there. The period picker is shared (`ReportPeriod`).
- **Menu:** Reports shows whenever the hub has at least one report for the person, so a team member with the allergen chart now sees Reports with that one card.

### Reports Part B, stage 1: Excel, CSV and PDF downloads: 10/12/2026
- **One report format for downloads:** `src/lib/report-file` (report model, CSV, Excel and PDF writers, response helper) and `src/core/report-download.ts` (format check, download log first, then the file). New dependency pdf-lib 1.17.1 (MIT).
- **PDF and Excel added** to the operations summary, allergen chart, competency, timesheets, rota and payroll downloads; the existing CSV files are unchanged byte for byte. The rota download now answers 400 for an unknown format.
- **New downloads:** workforce (attendance, overtime, training; last 28 days by default, up to 92) and labour cost (by property and department, pay rate changes; needs `pay.manage` and a two-step sign-in).
- **Download log:** operations and allergen chart downloads are now logged too; `log_export` accepts the kinds operations, allergens, workforce and labour_cost and the format pdf (migration `20261213000700`, `export_audit_test.sql` 10/10). Applied to live on 10/12/2026 with the owner's approval; on live `export_audit_test.sql` 10/10, `catalogue_test.sql` 8/8, `table_grants_test.sql` 3/3; security advisor shows only the known accepted warnings.
- PDF tables size their columns to the content, step the font down for wide tables and wrap headings to two lines, so money in the 22-column payroll PDF is not cut.
- From the browser check on live data: the allergen chart PDF cut long cells ("Contains (oats, w…") and headings. PDF text now wraps onto as many lines as it needs, with each row growing to fit, so no value or heading is ever cut. All 18 downloads (6 reports × CSV, Excel, PDF) checked against the live database as the demo owner, each logged once with the right kind and format.

### Budget pay for salaried staff and the 52-week holiday rate: 10/12/2026
- **Salaried staff in budgets and reports:** a yearly salary is costed at an hourly equivalent (salary ÷ 52 ÷ contracted weekly hours in force that day) in the rota cost, clocked cost, the property and department breakdown and the training report (`private.cost_rate_on`, migration `20261213000400`). Without contracted hours they stay uncosted, and the wording now says "no pay rate or contracted hours". Budget figures only: the agreed salary is what the person is paid. The person's pay card shows the hourly equivalent, or asks for contracted hours.
- **Payroll export:** new "Salary for the period" (salary ÷ 12, or ÷ 52 for weekly pay) and "Holiday pay (52 weeks)": paid leave of irregular-hours staff paid by the hour and not on rolled-up holiday pay is priced at their average pay per hour over the last 52 weeks with pay, up to 104 weeks back (`private.holiday_rate`, migration `20261213000500`). Four new CSV columns at the end. Calculated by Taventra; the payroll provider confirms.
- Review fixes: the holiday rate counts only time that has a pay rate (migration `20261213000600`); the "add contracted hours" prompt on a pay card shows only to people who can manage the rota.
- Suite `budget_pay_test.sql` (16/16). The three migrations were applied to live on 10/12/2026 with the owner's approval; on live the function bodies match the local harness, and `budget_pay_test.sql` (16/16), `catalogue_test.sql` (8/8) and `table_grants_test.sql` (3/3) pass. The security advisor shows nothing new.

### Crystal-glass navy sidebar: 10/12/2026
- The navy stays; the desktop sidebar, tablet rail, phone header and bottom bar gain a crystal-glass finish: soft facet reflections, a darker lower tint and a luminous 1px edge in the accent colour (`.crystal-glass` in `globals.css`). The navy base stays opaque and no blur is used, so it is cheap and text contrast is guaranteed (brightest facet: white text 8.8:1, muted text 4.1:1 or better). High-contrast and forced-colours modes drop the decoration. Cards and content stay flat. The phone bottom bar is now navy to match. No colour themes, no picker, no database change.

### Taventra Console plan recorded (on hold): 10/12/2026
- The owner's /admin area is now called **Taventra Console**. Agreed: "Request a demo" replaces "Try the demo"; personal demo links and free trials of the business's own workspace, each 3 to 14 days; first build and later ideas listed on the plan page and in ROADMAP.md (decision in ARCHITECTURE.md). Nothing built yet.

### Owner Overview fixes from the owner's check: 10/12/2026
- Demo: shifts and regular shifts still said "Server" (Who's working today, the rota) because step 28 renamed job titles after the rota was built. The builder now gives each person Waiter or Waitress before anything is created from it; the open wedding shifts and an incident text say Waiter (`private.demo_waiting_title`).
- Demo: Operational Health showed "No data" for food safety although a week of readings existed, because the builder added the fridges on the day of the rebuild and the score only counts days after equipment was added. New builder step 29 dates the demo's equipment 90 days back. Migration `20261213000300`; applied to live and the demo rebuilt at the owner's request (now 100% food safety, no "Server" anywhere).
- Birthdays card: a shared birthday of someone the viewer cannot name (not in their team list) showed as a date with no name; such rows are now left out (`withNames`, Vitest).
- Checked in the browser against live: Overview light and dark, 1440 and 360 px, 0 axe violations, no sideways scrolling, no page errors.

### Job positions: Waiter and Waitress, and managers choose a person's position: 10/12/2026
- Owner: front-of-house positions are called Waiter and Waitress, never "Server". New businesses get both in their default list instead of "Waiting Staff"; existing businesses get both added and an unused "Waiting Staff" is archived (migration `20261213000100`, `workspaces_test` WS17).
- Settings → People → a person now has a **Job position** card: one choice per property they work at, from the business's list. Saved through `assignment_set_job_position` (people.manage, the person's manager only); an archived position stays only while someone still holds it. Moving someone to another department at the same property keeps their position. Vitest for the form checks (`settings/people/positions.test.ts`).
- Demo builder step 28 (owner-approved demo plan): positions on every person (Server → Waiter or Waitress), requests at every stage with their history, a sick day reported today and a past sick period, part-time and zero-hours contracts, and default Overview layouts for department managers and team members. Applied to live; demo rebuilt on live at the owner's request 10/12/2026 and checked (Overview, Approvals, Requests, People: light and dark, 1280 and 360 px, 0 axe violations, no sideways scrolling, no page errors).
- Checked in the browser against live (light and dark, 1280 and 360 px): saving and clearing a position, 0 axe violations, no sideways scrolling, no page errors.

### CI fix: Operational Health test no longer depends on the time of day: 10/12/2026
- The CI database jobs (PostgreSQL 16 and 17) failed on every push after midnight on 10/12. One check in `operational_health_test.sql` (OH6) assumed it ran in the afternoon: a fridge with no reading today only falls due at 12:00 (London), so before noon the week has 13 readings due, not 14. The function was right; the test now expects the right figures either side of noon. Reproduced at 01:00 (old test failed, new test passes); all 76 suites pass locally. The app, lint, typecheck, unit tests and build were never affected.
- CLAUDE.md corrected: CI does run on pushes to the feature branch.

### Overview: readable "At this property" note for department managers: 10/12/2026
- On screens 768 px and wider the header's landscape picture runs behind the note a department manager sees under the greeting; the note's see-through tint left its dark text on the dark picture. It now sits on a solid surface. Found in the signed-in browser check of the three workspace levels (manager, department manager, staff) on the live demo: every page at 1280 and 360 px in light and dark had 0 axe violations, no sideways scrolling and no page errors.

### Hosting decision: stay on Supabase and Vercel: 10/12/2026
- Owner decided against moving to a VPS. Supabase Pro and Vercel Pro will be bought together just before the first real business starts using the app; reminder and checked prices added to LAUNCH_REMINDERS §2, decision recorded in ARCHITECTURE.md. No spend yet.

### Clock-in tablet: PIN pad only, system-issued PINs and a photo at every clock event: 09/12/2026
Owner approved the mock-up and approach A for photo storage (`docs/superpowers/plans/2026-12-09-kiosk-pin-photos.md`).
- **Tablet shows only a number pad.** No names until someone enters their PIN; then "Hi {first name} {initial}." with their state and the actions they can take. Five wrong PINs pause the tablet for 2 minutes with a countdown. Keyboard works too.
- **PINs are issued by the system, 4 digits, never repeated in a business.** Every active person gets one automatically (no "too easy" PINs such as 1111 or 1234). People see their own PIN under Clock in and My shifts; managers with `time.manage` can show a person's PIN on their profile and issue a new one (both written to the audit log). Staff can no longer choose a PIN. Onboarding has a new suggested step "Clock-in PIN given in person". **All existing PINs on live were replaced** (69 people) when this shipped.
- **Photo at clock in, break start, break end and clock out.** The tablet takes a small JPEG (under 300 KB) and sends it with a one-time, two-minute ticket to the new `clock-photo` Edge Function, which stores it in the private `clock-photos` bucket. With no camera, or the camera refused, the event still counts and the manager sees "No photo". Timesheets show thumbnails (signed links, 1 hour) and a "N events with no photo" warning. Photos are deleted after 60 days by a daily job.
- **Live 09/12/2026:** migrations `20261209232800` (PINs, tablet, photo records) and `20261209232819` (daily purge job), Edge Function `clock-photo` (JWT check off; it trusts only the ticket); `clock_pins_photos_test.sql` 9/9, `time_attendance_test.sql` 9/9, `catalogue_test.sql` 8/8 and `table_grants_test.sql` 3/3 on live.
- **Demo:** step 27 sets up a tablet at both Oakmere properties and one "No photo" clock event at each; rebuilt on live (`20261209234352`, `20261209235005`).

### Rota: young workers, day timeline with split shifts, quick break editing: 09/12/2026
Owner chose option A for young workers, day timeline B on desktop and agenda D on phones (`docs/superpowers/specs/2026-12-09-rota-day-timeline-young-workers-design.md`).
- **Young-worker checks:** 8 hours a day and 40 a week, 12 hours' rest, 48 hours' weekly rest (36 shown as "reduced"), a 30-minute break over 4.5 hours, night work (midnight–4am blocked; 10pm–midnight and 4am–6am need a reason naming the supervisor) and a flag on every under-16 shift. Checked against the Working Time Regulations 1998 on legislation.gov.uk. Planning aids only.
- **Age bands, not dates of birth:** new `public.rota_young_workers()` gives rota managers "under 16 / under 18 on these dates" only. On the live database 09/12/2026 (`20261209215502`); `rota_young_workers_test.sql` 8/8 on live.
- **Split shifts:** shifts by the same person on one day are a split shift; the gap is no longer flagged as a rest-between breach. Adult rest between shifts is now a warning by default.
- **Day timeline:** one row per person, split shifts as extra bars on the same row with the time off between them, Split / Under 18 / Under 16 badges, sort options, and "Add shift for {name}" straight from the row. Phones get an agenda list.
- **Timesheets:** − / + break stepper in 5-minute steps and "No break taken"; a shorter break needs a reason; paid time updates as you change it; managers cannot change their own line.

### Holiday balance rounding and e2e specs brought up to date: 09/12/2026
- **Fix:** "days left" on a person's holiday balance could differ by 0.01 from the allowance sentence beside it (1.77 against 1.76 days for 14.12 hours), because it was worked out from hours that were already rounded. Days now come from the exact hours. New Vitest case in `src/modules/rota/entitlement.test.ts`.
- **E2E run 09/12/2026, all 10 remaining specs pass** against a local build on the live database: `access`, `phase3`, `phase4`, `phase5a-allergens`, `phase5b-food-safety`, `stage-e`, `stage-h`, `stage-h2`, `stage-h3`, `stage-h-planning`. The e2e owner account was a platform admin only during the runs (removed, 0 rows left), and every test business the runs created was deleted (3 real businesses remain).
- **E2E:** `stage-h`, `stage-h3` and `stage-h-planning` updated for approved changes: the staff phone bar's "My shifts" tab (08/12/2026), the History list inside each request row, and leave by contract's balance in hours (the planning spec now also checks that days left match the allowance).

### Overview first load: one more try after a timeout: 09/12/2026
Owner chose the no-cost fix (option 2) for the Overview's Action Centre and health score sometimes saying they could not be loaded.
- **Cause (measured):** the queries are light once the database is warm (live, demo business: Action Centre 0.2 s, health score 0.04 s, approvals count 0.02 s). The failures were 8-second statement timeouts (code 57014) on the free Nano database when it was cold and the Overview sent its burst of parallel queries; Vercel logged 19 of them for 11 people since 04/12/2026.
- **Fix:** the Action Centre list, the health score and the approvals count now try once more after a statement timeout, after a varied pause of 0.5–1.5 s, when the first burst has passed. Never more than one retry, and never for other errors; a second failure still says "could not be loaded", never an empty list. New helper `src/lib/supabase/retry.ts` with Vitest tests. This replaces the 07/12/2026 no-retry rule, which removed an immediate retry that ran during the burst.

### Minimum wage age checks before payroll: 09/12/2026
Owner chose to block the export when someone is paid below the minimum (`docs/superpowers/specs/2026-12-09-minimum-wage-checks-design.md`).
- **"Ready for payroll?" now checks hourly rates against the National Minimum Wage for each person's age on each day they worked or took paid leave.** A rate below the minimum blocks the export and names the person, the first day and the hourly minimum ("paid below the minimum wage for their age (£12.71 an hour) from 06/04/2026"). Birthdays and the April rate change in the middle of a period are handled day by day. Salaried people are not checked (their hourly equivalent is not known).
- **Warnings, not blocks,** when the check cannot be sure: no date of birth and a rate below the adult rate; or an apprentice aged 19 or over with no apprenticeship start, paid at least the apprentice rate but below their age band's rate. Under-16s are not checked (no entitlement).
- **Apprenticeship start** is a new field in Work details, shown only while the type is Apprentice. The apprentice rate applies under 19, or in the first year of the apprenticeship.
- Rates from GOV.UK [V]: from 01/04/2025 21 and over £12.21, 18–20 £10.00, under 18 and apprentice £7.55; from 01/04/2026 £12.71, £10.85, £8.00 and £8.00. They are kept in a private table, added by migration each April. The Pay page says the check uses the official rates and is not legal advice.
- New migration `20261211000200_minimum_wage_checks` (table `private.minimum_wage_rates`, function `private.minimum_wage_on`, column `staff_profiles.apprenticeship_start`, `payroll_checks` with three new checks). New suite `minimum_wage_test.sql` 12/12; all 74 suites pass on the local harness. New unit test `min-wage-message.test.ts`; 2,003 unit tests pass.
- Applied to the live database 09/12/2026 with the owner's go-ahead (live version `20261209182943`), before the app code was pushed so saving staff details never met a missing column. On live the new suite passes 12/12, `catalogue_test.sql` 8/8 and `table_grants_test.sql` 3/3; the security advisors show only the known, accepted kinds (the new rates table is one of the private tables with no policy, reached only through functions). Checked in a browser against live on the Oakmere demo (1440 and 390 px, light and dark): the apprenticeship field appears only when Apprentice is chosen, no sideways scrolling, 0 axe violations; nothing was saved. The Pay page's new lines were not seen in a browser: the demo has no pay rates or dates of birth and the page needs two-step sign-in; the suite covers the checks themselves. Cost: the minimum is looked up once per person per paid day, about 60–110 µs each on the local harness, so a 30-person month adds roughly 0.1 s and the two-month, 100-person maximum about 0.5 s.

### Action Centre speed, part 2: the access-rule helpers keep their plans: 09/12/2026
- **The eight set-based access-rule helpers (`private.rls_member_orgs`, `rls_my_memberships`, `rls_permission_orgs`, `rls_all_department_orgs`, `rls_assigned_locations`, `rls_department_assignments`, `rls_manageable_members`, `rls_viewable_members`) now run as PL/pgSQL instead of SQL.** As SQL SECURITY DEFINER functions they could not be inlined and were planned again on every call; the table rules call them for every table a page reads, so the Action Centre and the Overview paid that planning many times per load. PL/pgSQL keeps each query's plan for the rest of the connection. Each query is copied word for word; owner, security setting, `search_path ''`, volatility and execute grants are unchanged. Nothing changes in what anyone sees.
- New migration `20261211000100_rls_helpers_plpgsql`. New suite `rls_helpers_plpgsql_test.sql` 6/6: it recreates the previous SQL definitions and checks that every helper returns exactly the same rows for an owner, a department manager, a supervisor, a team member, a manager at another location, another business's owner and someone with no membership, for every permission key, and again with a suspended business. All 73 suites pass on the local harness. Local timings for the Action Centre on the demo: repeat calls on a connection about 25 ms before, 15–20 ms after; the first call on a new connection about 104 ms before, 90–140 ms after (planning still happens once per connection). Applied to the live database 09/12/2026 with the owner's go-ahead (live version `20261209174934`); the eight live function bodies, owner and grants match the local copies exactly, the new suite passes 6/6 on live, `catalogue_test.sql` 8/8 and `table_grants_test.sql` 3/3, and the security advisors show only the known, accepted warnings (none about these functions). On live, for the Oakmere demo owner (104 items), on new connections: before, 732 ms for the first call and 180, 169 and 165 ms for the next three; after, 241 and 209 ms for the first call and 76–81 ms for the next three (a single first call straight after the change took 1,837 ms while the database settled). Repeat calls are about twice as fast and first calls about three times as fast.
- **The Operational Health score is faster too** (the same helpers sit behind its checks). On live for the Oakmere demo owner: 298 and 70 ms for the first call on two new connections, then 23–28 ms; 18 ms with one property chosen; same figures in every call. It took about 0.5 s before. The temperature, clock-in and shift checks already have the indexes they need, so the function is left as it is; the roadmap item is closed.

### Action Centre speed, part 1: 09/12/2026
- **The Action Centre asks about your permissions and modules once per load** instead of up to 22 separate checks. Two new helpers, `private.my_permission_keys(org)` and `private.my_modules(org, modules)`, give the same answers as `private.has_permission()` and `private.module_member()` (the business's granted modules are worked out once instead of up to 9 times). Nothing changes in what anyone sees.
- New migration `20261211000000_action_centre_prologue` (two read-only helpers; `private.action_items_for` copied from its latest definition with only the opening part changed). New suite `action_centre_speed_test.sql` 8/8. A side-by-side check on the local harness against the previous definition gave identical rows in the same order for an owner, a department manager, a supervisor in a department with a module list and a team member, for the full list, every kind on its own and mixed lists (172 comparisons). Local timings: first call on a new connection about 121 ms before, 103 ms after; repeat calls about 50 ms before, 38 ms after. Applied to the live database 09/12/2026 with the owner's go-ahead (live version `20261209165156`); the three live function bodies match the file exactly, the new suite passes 8/8 on live, `catalogue_test.sql` 8/8 and `table_grants_test.sql` 3/3, and the security advisors show only the known, accepted warnings. On live, timed for the Oakmere demo owner (101 items) in one session before and after: 618, 205 and 190 ms before; 752, 214 and 191 ms after. That is no visible change in a single run, so on the live database the cost lies mostly elsewhere (the table rules the Action Centre reads through); this part removes about 30 ms of checks per call measured locally.

### Operational Health score: 09/12/2026
Owner approved the calculation as proposed (`docs/superpowers/specs/2026-12-08-operational-health-score.md`).
- **The Overview ring now shows a real score** from records kept in Taventra Hub over the last 7 days: the plain average of four areas, with the status in words (90+ On track, 75–89 Needs attention, below 75 At risk) and the change on last week in points. Under it: "Last 7 days, based on what you can see" and that it is not an inspection rating and does not confirm the business is safe or compliant.
- **Areas:** food safety (each piece of equipment's daily reading made by 12:00), cleaning (periods signed off), staffing (published shifts with someone assigned who clocked in within 5 minutes; just "assigned" when Time & Attendance is off or the viewer does not manage clocking), maintenance (open jobs with a due date that are not overdue; jobs with no due date are left out). An area needs 5 due items for a score; otherwise "Not enough data yet". An area whose module is off, or that the person cannot see, is left out. The property switcher applies.
- **"Operational Health by Area"** fills each bar in its status colour with the percentage at the end.
- New migration `20261210900000_operational_health` (one read-only function, no tables). Suite `operational_health_test.sql` 12/12; all 71 suites pass on the local harness. Applied to the live database 09/12/2026 with the owner's go-ahead (live version `20261209151603`); on live the suite passes 12/12, `catalogue_test.sql` 8/8 and `table_grants_test.sql` 3/3, and the security advisors show only the known, accepted warnings. Checked in a browser against live on the Oakmere demo (1440 and 390 px, light and dark): ring and by-area card shown, 0 axe violations, no sideways scrolling. The function takes about 0.5 s on the live database (most of it in the temperature and clock-in checks under RLS); once, while the database was busy, it hit the statement timeout and the card showed its "couldn't be loaded" message. A speed follow-up is on the roadmap.
- Checked: format, lint, typecheck, 1,999 unit tests (new `health.test.ts`, rewritten `health-panel.test.tsx`).

### Header backgrounds part 2: saved to your account, and your own photo: 09/12/2026
- **Your background follows you.** Saving in "Change background" now stores the choice in your account for that business (new table `header_backgrounds`), so it shows on any device you sign in on. Only you can see it. The old cookie is read only until your first save, which deletes it.
- **Upload your own photo.** JPEG, PNG or WebP; it is made smaller on your device, then stored in a private bucket (`header-photos`) in a folder named after the business and you, and shown through a one-hour signed link under a navy shade so the white text stays readable. Replacing or removing it deletes the old file; removing a person from the workspace deletes theirs. The demo workspace cannot upload photos.
- Migration `20261210800000_header_backgrounds`, applied to the live database. New suite `header_backgrounds_test.sql` 12/12 (local and live); `catalogue_test.sql` 8/8 and `table_grants_test.sql` 3/3 on live; all 70 suites pass on the local harness; advisors show no new findings.
- Checked: format, lint, typecheck, 1,991 unit tests, build. In a browser against live: saving Coast at dusk survives a reload; uploading a photo and saving shows it on desktop and phone; switching back to Aurora deleted the photo (bucket empty, row says aurora). Picker axe 0 at 1,440 and 390 px, overview with a photo axe 0, no sideways scroll.
- Privacy notice, cookie notice (the cookie moved to the cookies table; it is now only a fallback), COMPLIANCE 1.22, SECURITY §1aj, ARCHITECTURE and DATABASE_SCHEMA updated.

### Glass area tiles, header backgrounds and a new sign-in page: 09/12/2026
Owner-approved mock-ups (tile style B "Glass", nine drawn backgrounds, "modern corporate" sign-in).
- **Phone area tiles (Rooms, F&B, People, Safety) are glass:** a see-through white fill with a soft blur, a thin light edge, an inner highlight and a drop shadow, with the icon in a turquoise disc. 84px tall.
- **Overview header backgrounds.** Nine original drawn backgrounds (Aurora, Tide, City at night, Coast at dusk, Mountain lodge, Botanical, Contours, Facets, Classic navy), made by `scripts/backgrounds/generate.py` as SVG files in `public/backgrounds/` (one wide, one phone shape each). No photos and no third-party images. Each has a dark shade on the side where the text sits; white text measures at least 4.8:1 against the lightest pixel behind it on every background. The greeting text is now white on every background (the grey subtitle colour failed over pictures).
- **Everyone can choose their own background:** "Change background" (an icon button on phones) opens a picker with a preview of each. The choice is kept on this device in the cookie `fbhub-header-bg` for a year; only that person sees it. Saving it to the person's account, and uploading your own photo, is part 2 and needs an approved plan first (it changes the database). The default is Aurora. The old drawn landscape (`OverviewScene` and its `--scene-*`, `--hero-hill-*`, `--hero-band-*` colours) was removed.
- **New sign-in page.** White form column on the left; on screens from 1,024px a navy panel on the right with a drawn line pattern, a headline, three example cards (today's checks, a fridge reading, a holiday request, labelled "Example", hidden from screen readers) and three facts (data stored in London, two-step sign-in, access set by role). The four stock photos and their credits file were deleted. The sign-in form has a "Try the demo workspace" button under an "or" divider.
- Checked: format, lint, typecheck, 1,971 unit tests, build. Sign-in at 1,440 px (light and dark), 1,024 px and 390 px; Overview at 1,440 px light and 390 px light and dark; both picker dialogs: axe 0, no sideways scroll. Choosing City at night saves the cookie and draws that background in both shapes.

### Faster first paint and gentler use of the live database: 09/12/2026
- **The Approvals count no longer holds up every page.** The menu badge (sidebar, icon rail, phone bar, More menu) now streams in after the page shows: the shell starts the count and passes it down, and each badge fills in when it arrives. A failed count shows no badge, as before. New `live-badge.tsx` with tests.
- **Action Centre lists already stream** on the overview, Today and staff home (each card in its own placeholder), so no change was needed there.
- **Scheduled jobs left as they are.** Measured on live over 24 hours: when the database is quiet every job finishes in under 150 ms except the escalation sweep (median 645 ms, one business, one person). Long run times only appear during stalls, as a symptom. An early-exit migration would save about a minute of database time a day, so it was not written.
- **New working rule in CLAUDE.md:** SQL suites on the local harness, and demo rebuilds, migration batches and e2e runs one at a time.

### Leaf logo, real landing screenshots and two fixes: 09/12/2026
- **New logo (owner's design).** Three turquoise leaves forming a "T" (`LogoMark`, SVG, transparent background) with a bold "Taventra" and a turquoise "Hub". Colours are tokens: `--logo-leaf` #2EE6C8 and `--logo-leaf-deep` #19BFA2. On navy (sidebar, phone header, landing header, sign-in panel) "Hub" is the bright turquoise; on light pages it is the readable teal. New tone `onDark` keeps the standard size on navy panels outside the app. The browser icon and the install-app icon are the leaves on a navy tile; the install theme colour is navy #102C40.
- **Landing page screenshots are now real.** The laptop, phone and tablet frames show screenshots of the app (Oakmere demo, fictional sample data, demo banner hidden): the overview on laptop and phone, Reports on the tablet, temperatures and report-an-issue on the two phones. Each frame has a text description for screen readers. The sign-in panel phone uses the new phone screenshot. The hand-drawn screen styles were removed (77 unused CSS rules).
- **Fix: Reports page showed a missing-text error** for the property picker's label (`reports.scopeLabel`, now "Which properties to include").
- **Fix: e2e `rota-quick` drag test.** Since the redesign the rota grid starts lower on the page; the test now scrolls both cells into view before dragging.
- Checked: format, lint, typecheck, unit tests (with new logo tests), build. Landing and sign-in at 1,280 px and 360 px, light and dark: no sideways scroll, axe 0, no broken images. Signed-in overview: axe 0 in both themes and widths.

### No yellow in the app: 09/12/2026
- Owner: the page background looked pastel and yellow, and yellow should go everywhere. The app ground is now a cool light grey, #F1F5F8 (was mint #E8F7F3).
- Warnings are orange in place of amber or yellow: light #A5410C on #FDECE3, dark #FFB38F on #4A2718. The same colour is used on the public site and the landing mock-ups.
- The "Amber" department colour is now "Brown" (#8A5A3C light, #D9A283 dark). The stored key stays `amber`, so existing departments keep their setting.
- The logo dot in the app icon is turquoise (was yellow). The install-app splash background matches the new ground.
- Checked: format, lint, typecheck, 1,973 unit tests, build. Screenshots at 1,280 px and 360 px, light and dark, have no sideways scroll. axe shows 0 violations on the overview, leave, locations and sign-in pages. The landing page reported a passing contrast flag only while its module list was still fading in.

### Published to the live database: 09/12/2026
- At the owner's request, the 36 migrations from `20261210100000_leave_requests_v2_schema` to `20261210700000_sick_record_changes` were applied to the live database: leave and unavailability requests v2, job positions, member preferences and workspace templates, workspace levels, the assistant's staff tools, leave by contract type, sick reports, SSP rates and estimate, the absence report, dated contracts and rolled-up holiday pay, and the stream S review fixes.
- Checked on live: every function body matches the local test database; `catalogue_test` 8/8, `table_grants_test` 3/3, `workspace_level_test` 7/7; security advisors show only the known, accepted warnings.
- Not done: the Ireland test project was not updated (234 migrations behind; see DEVELOPMENT_STATUS).
- `e2e/stage-h3.spec.ts` uses the renamed default type "No-show".

### Sickness DPIA draft and e2e confirm boxes: 09/12/2026
- **DPIA draft** for sickness records, the type shown to managers and the SSP estimate: `docs/DPIA_SICKNESS.md`. A draft for the owner, not signed off; it lists seven actions before real staff data (lawful basis and Article 9 condition, policy document, retention, privacy notice, SSP check). COMPLIANCE_CHECKLIST 17.1 and 17.6 point to it.
- **E2E specs** `rota-quick` and `stage-h3` tick the new "check before recording" boxes when they record leave.

### One workspace level rule and the stream S review fixes: 09/12/2026
- **One level rule.** Management, department or staff is now decided in one place, `private.workspace_level` in the database, and the home page, phone tabs, department pages, the assistant's tools and the assistant's audit all use that answer. Management needs `reports.view`, a management-grade permission and the whole property (all properties, or an assignment with no department); department needs `reports.view`, a management- or supervisor-grade permission and a department the person runs; everyone else is staff. `people.view` and the Settings permissions no longer count. Changes people will notice: the HR & payroll role now gets the staff home (its HR and pay pages are unchanged); a general manager or department manager assigned to a whole property gets the management overview; a general manager assigned to one department gets the department experience; a rota manager with `reports.view` and a department now gets the department experience (they already received their team's leave requests).
- **Cover counts stay within your departments.** When a manager records leave, "colleagues already off" now counts only people that manager can manage, so a Kitchen manager no longer learns how many Bar staff are off.
- **Recorded leave re-checks who is recording it** in the database, not only in the function that records it.
- **"At this property" on the overview.** Department-level people see that the overview's figures are for the whole property, not only their departments.
- **Leave shows its type everywhere on the rota (owner decision 09/12/2026).** The rota grid (including requests, e.g. "Holiday leave (asked)"), the multi-week view and the print view name the leave type, including Statutory sick leave and Maternity leave, for people who can already see that leave. Who can see leave is unchanged. The print option "Show reasons" now covers unavailability notes only.
- Migrations 20261210600000–20261210600200 (not applied to the live database). New SQL suite `workspace_level_test.sql` (7/7); `ai_tool_level_modules_test.sql` updated (6/6). Vitest: the level rule's key lists, the AI scope adapter, the overview note and leave labels.

### Leave by contract type, sickness and absence (stream C): 10/12/2026
- Owner decisions of 09/12/2026. **Holiday by contract.** Balances are in hours, with days where the person's normal day is known. Fixed-hours staff get 5.6 weeks pro rata to their normal week, capped at 28 days, over the leave year in rota settings; only their normal working days count (leave over weekends they do not work and bank holidays no longer uses the allowance). Casual, zero-hours, irregular and part-year staff build up 12.07% of approved timesheet hours in each pay period (new setting: weekly or monthly), rounded up to the next hour when the fraction is half an hour or more, capped at 5.6 weeks a year, for leave years from 01/04/2024. Agency workers have no balance and are labelled. Rota → Working Time settings gains the holiday basis (from the contract type unless changed), normal working days and a manager's hours override. Every figure says "Calculated by Taventra; check with your payroll provider."
- **Rolled-up holiday pay** (business setting, off by default): irregular-hours staff then have no balance and the payroll export adds 12.07% holiday pay to their gross.
- **Not paid.** Unpaid leave types are labelled "Not paid" on the request screen. Tests prove unpaid leave and unavailability are never in paid leave or the payroll export, and unavailability never touches the balance.
- **Off sick today.** Staff can say "I'm off sick today" from their phone (no reason, no note, today only) and add the day they are back later. Their managers are told. A manager confirms it or records sickness as before. No fit notes or health details are collected.
- **SSP estimate.** The payroll export and CSV show sick days, SSP days and an SSP estimate from dated rates (from 06/04/2026: from the first day, no lower earnings limit, the lower of £123.25 a week or 80% of average weekly earnings), marked "Estimate — your payroll provider confirms".
- **Absence types and report.** No-show, Unauthorised absence (new) and Explained absence are unpaid, manager-only types; existing businesses get the new type and the renamed No-show only where the defaults were untouched. Timesheets gain a one-tap "Record as no-show" on a no-show flag, and no-show flags skip people on approved leave. A new absence report (Rota → Leave and absence → Absence report) lists each person's approved absences by type for a period, for managers within their own departments. No score (no Bradford factor).
- Migrations 20261210500000–20261210500600 (not applied to the live database). New SQL suite `leave_contracts_test.sql` (15/15); `leave_types_test.sql` updated (12/12). 24 Vitest tests for the entitlement logic and one for no-show flags.
- **Review fixes (10/12/2026).** Staff can no longer change a confirmed sickness record: their only action is "I'm back", once, never after today; managers may still change it, and every change is in the request history. The SSP estimate links sickness records 8 weeks or less apart, works out average weekly earnings once at the start of the linked period (holiday pay included, the GOV.UK relevant period for people with less than 8 weeks of pay), stops after 28 weeks and says what it could not model. Contracts and the rolled-up holiday pay setting are dated, so past pay periods never change and hours paid rolled-up never build a balance. Holiday is pro rata for starters, leavers and contract changes (the starter and leaver gap predates this work). One bank holiday rule: paid once and taken from the balance on a working day inside a holiday, nothing on a day off. Agency workers get no SSP estimate; planned unpaid leave is not in the absence report; a sick report works even when the sick type asks for a reason.
- The AI Core treats a level that the app worked out itself (a database without the level rule) as staff (review S, N1).
- Migrations 20261210500800–20261210500980 and 20261210700000 (not applied to the live database). New SQL suite `leave_contracts_fixes_test.sql` (12/12).

### Leave requests v3: subject access export and manager overlap checks: 10/12/2026
- Owner decisions of 09/12/2026. Managers' internal notes on leave and unavailability requests are included when a person asks for a copy of their data. The internal note field now says so. Someone with `people.manage` can download one person's whole request history as CSV (Settings → People → the person → "Download request history"), internal notes included. Every download is recorded in the audit log (who, whom, how many rows; never the contents), in the same transaction that reads the rows.
- Leave a manager records (the Record leave form and the rota leave window) now runs the same overlap check as a staff request: it is refused over the person's own booked or requested leave, as for staff. The person's unavailability on those dates, and colleagues in the same department already off, are shown as warnings that the manager must tick to confirm. They never block, as for staff.
- Migrations 20261210101000–20261210101100 (not applied to the live database). `leave_requests_v2_test.sql` is now 32/32 (local PostgreSQL 16). Two Vitest tests were added.

### Role workspaces UI (stream U): 10/12/2026
- **Staff home from cards.** People at workspace level `staff` (from permissions and assignments, never role names) get a home built from cards: my next shifts, today's briefing (with what is still to acknowledge), my tasks, my requests (open requests and next approved time off, linking to `/requests`), today's checks, procedures for me, clocking, report an issue, my reports and what is waiting for them. Each card needs its module (and permission where it acts); each loads on its own and shows a warning if its query fails.
- **Staff phone tabs.** Staff get Home, My shifts, Tasks (or the Action Centre), Requests and More, chosen from the workspace level; Briefing and Clock in fill a gap when there is no rota. Managers' tabs are unchanged. The menu gains My requests (People, with the rota) and Departments (Operations, for anyone with a department page).
- **Department workspaces.** `/departments` lists the departments a person can open (the same rule as `private.person_can_access_department`); `/departments/[id]` is one page per department built from shared cards chosen by `departments.kind` (kitchen, front of house, bar, housekeeping, maintenance, reception, events), with a generic set for any other kind. Anyone else gets "Page not found". Manage links (rota for the department, approvals, tasks, briefing, team, settings) appear only for departments the person runs, and only for pages their permissions open.
- **Customise mode.** The overview, the staff home and department pages have a Customise button: move cards up or down and hide or show them (buttons, no dragging), saved per person with `savePreference`, reset with `resetPreference`. The business's templates are the default; mandatory cards cannot be hidden; only cards the person's modules and permissions allow are ever listed. On the manager overview the order applies on phones; larger screens keep the approved board layout.
- **My record on the Me page.** Contact, role, job positions, assignments, start and last day and, with Staff on, required qualifications and certificates, without needing `staff.view`. HR and pay stay on the staff record page (hr_* functions, two-step sign-in), which the card links to.
- **Staff AI tools wired.** The assistant offers a staff-level person exactly my shifts, my tasks, my requests and procedures for me, and no management tool; managers keep the operational tools and also get these. Migration 20261210400000 adds the four tools to `private.ai_core_tools`, records each tool's permission key and minimum level, and makes `ai_run_tool_call` refuse an `ok` record for a tool the caller has no permission for. Starting a run still needs `assistant.copilot` (unchanged). AI Core stays off and mock-only.
- **Review fixes.** Department pages show only that department's figures: the checks and maintenance cards are gone from department pages (checklists and maintenance jobs carry no department tag, so they could only show property-wide totals). The tasks and issues cards say "Your tasks" / "Your issues" and list only the person's own items unless they hold `tasks.manage` / `incidents.manage` (staff always see their own). The staff home's briefing title link is a 44 px tap target. On phones the overview follows the person's own saved order, or the template's when they saved nothing; someone who only hid cards keeps the board's phone order. Migration 20261210400100 makes `ai_run_tool_call` also check the tool's modules (new `private.ai_core_tools.modules`) and minimum level (`private.ai_caller_level()`, mirroring `deriveDepartmentScope()`) before recording an `ok` result.
- Tests: SQL suites `ai_staff_tools_test.sql` (8/8) and `ai_tool_level_modules_test.sql` (6/6) (local PostgreSQL 16 and 17); Vitest for department access, card gates, phone tabs, customise editing, request and procedure summaries, the Me record, and the staff tool offer (`src/core/ai/eval/staff-wiring.test.ts`). Migration not applied to the live database.

### Published to live: 10/12/2026
- Every migration up to 20261210300100 is applied to the live database, including the integration framework, housekeeping, AI core, competency and the showcase demo steps 25 and 26.
- New migration 20261210300200 rewrites `private.integration_config_ok` with an ASCII-only source (regex `\uXXXX` escapes). The copy applied by hand had lost seven Unicode space characters from its whitespace class, which weakened the check for credentials hidden behind those spaces. Live now matches the original file exactly.

### Showcase demo: qualifications and housekeeping: 10/12/2026
- The Oakmere showcase demo now shows competency compliance: seven qualification types (Level 2 and Level 3 Food Safety and Hygiene, Allergen Awareness, Personal Licence, Emergency First Aid at Work, Fire Marshal, Manual Handling), required by role and department, with certificates for the demo staff: most in date, a few expiring within 30 days, two expired and two missing, so the compliance page and the Action Centre show each case.
- The demo hotel now has a housekeeping room board: four room types and 40 rooms over four floors, rooms assigned to five room attendants, early arrivals raised in priority, rooms dirty, being cleaned, clean awaiting inspection and inspected, one sent back with a note, two out of order and one out of service. Everything goes through the module's own functions, with a dated history.
- Migrations 20261210300000–20261210300100. Builder steps 25 and 26 are skipped with a warning if they fail.

### Workspace foundation (stream W): 10/12/2026
- **Job positions.** Each business now has its own list of job positions, separate from roles. Head Chef, Receptionist and ten other UK hospitality defaults are added (to new and existing businesses, including the showcase demo), and can be renamed or archived. A position can be set on each of a person's assignments by someone with `people.manage` who can manage that person. The free-text job title stays.
- **Workspace context.** `workspace_context()` now also returns the person's departments and their kinds, the whole properties they work across, the departments they run (`managed_department_ids`, which follows `private.can_manage_department` at the department's own property), their job positions, and a workspace level: management, department or staff. The level is worked out from permissions and assignments only, never from role names. No page uses the workspace level yet.
- **Personal preferences and business templates.** Personal workspace preferences (`member_preferences`) are visible only to the person themselves, at most 16 KB each and at most 50 per person (a trigger refuses the 51st on every insert path; replacing an existing one still works). Business templates (`workspace_templates`) can be set per business, role, department kind or job position, and are managed with `org.manage`. Both can only reorder or hide items a person is already allowed (`applyPreference`); they never grant access. The app also limits a page's saved view options to 50.
- **Review fixes (stream S):** the per-person preference cap (I1), `managed_department_ids` no longer lists organisation-wide departments for whole-property assignments (M1), and the 50-option limit on `values` (M2). Save and reset still revalidate the workspace; narrowing that waits for the customise screens (M3).
- Migrations 20261210200000–20261210200500 (not applied to the live database). New SQL suite `workspaces_test.sql` (16/16, local PostgreSQL 16).

### AI Core: role-aware tools: 09/12/2026
- The AI Core now knows each person's workspace level (management, department manager or staff) and departments, worked out from permissions and assignments (never role names). Management needs `reports.view`, a management-grade manage permission and no department limit; supervisor-grade keys give department level at most, so one permission granted by mistake never lifts a team member above staff.
- Every AI tool declares a minimum level, checked on top of its permission. Labour and certificates are management only; the Action Centre, approvals and the food safety summary need department level.
- Department-scoped tools stay inside the person's departments. A kitchen manager never sees the restaurant's issue reports; a result containing another department's row is refused. Known limit: a no-department assignment counts at all the person's properties (RLS still checks per property).
- Four staff tools about the person only: my shifts (published, next 14 days, as announced), my tasks (within their properties), my requests (leave and availability, status as stored) and procedures for me (published, not archived, re-checked in code). They are tested but not switched on: that needs a migration listing them in the AI tool catalogue, and an owner decision. AI Core stays off and mock-only.
- The assistant's instructions now include the person's level and department names; staff instructions state what they cannot see.
- Tests: `src/core/ai/eval/role-aware.test.ts`, `src/core/ai/eval/role-level.test.ts`, `src/core/ai/scope.test.ts`. Docs: `docs/AI_CORE.md` (Role-aware AI), `docs/SECURITY.md` §1af.

### Holiday and unavailability requests v2: 10/12/2026
- My requests page (`/requests`), linked from My rota. Staff ask for leave for a full or part day (only types they may request, with their balance shown first), or set unavailability on specific dates or as a weekly rule with times and a reason, and can withdraw a request; withdrawn requests stay in their history. Requests cannot start in the past (a weekly unavailability rule cannot end in the past). Unavailability never uses leave entitlement and is approved at once only when the business does not require approval.
- New statuses "withdrawn" and "clarification requested": a manager can ask a question (with an optional internal note) and the person answers from My requests. Requests waiting for an answer are not counted in Approvals or the Action Centre, but still show on the rota planner, staff reports and the leave balance.
- Manager review page (`/approvals/requests`): filters by status, department, person, type and dates; for each request, who else is off, the shifts it affects and the busy days; approve, decline or ask, with an internal note the person never sees.
- Every request has an append-only history (`leave_request_events`, RLS). Managers are notified only for people in their departments and locations, and their notification titles say "leave" rather than the type (a type such as sickness could show on a lock screen). The person gets a confirmation and is told the decision.
- Leave requests change only through functions: signed-in users have no direct UPDATE on `leave_requests`, and the trigger enforces the same rules for any writer (the person can withdraw an open request or cancel approved leave before it starts, never write a manager's note or decision fields). Managers cancel leave with `cancel_leave`. Overlap checks are serialised per person. Internal notes are left out of the audit log, and existing audit rows holding one were scrubbed.
- Paid hours of staff requests are set by the database, never by the requester: a part-day request stores its length (09:00–11:00 pays 2 hours) and a full day pays the person's normal day. The review page shows the hours of a part day.
- Migrations 20261210100000–20261210100950 (not applied to the live database). New suite `leave_requests_v2_test.sql` (27/27, local PostgreSQL 16); `rota_test`, `leave_types_test` and `business_events_test` now use the request functions instead of direct updates. Known limit (unchanged): the balance counts calendar days, so weekends and bank holidays inside a request count against the allowance.

### Housekeeping v0 (slices 1–2), switched off by default: 09/12/2026
- New optional module **Housekeeping** (`housekeeping`, department-scoped): room types, rooms (bulk add), per-property settings, a live room board, room detail with history, cleaning and inspection workflow (optionally driven by Daily Operations "on demand" checklists), bulk assignment and priority, occupancy and out-of-service.
- Permissions `housekeeping.view`, `housekeeping.clean`, `housekeeping.inspect`, `housekeeping.manage`. Per-property settings: inspection required (default on), occupancy editable by viewers (default off), check-in time (default 15:00, not yet used).
- Review fixes: only the assignee or a supervisor can complete an assigned room's cleaning run; a room with an inspection checklist passes only by completing that run; a run that is no longer the room's current one is refused; out-of-order rooms cannot be cleaned or inspected; retry ids are tied to the room. The checklist runner accepts an in-workspace `returnTo` (checked by `safeReturnTo`).
- Migrations 20261209310000–20261209310600 (not applied to the live database). SQL suite `housekeeping_test.sql` (22/22, local PostgreSQL 16). Known minors left: with the module off an old inspection run can still be completed (the room is unchanged); the room page offers a retired inspection checklist; old runs stay "In progress" in Checklists history.

### Overview phone tap targets: 09/12/2026
- Every link and button on the Overview is now at least 44 × 44 CSS px on phones: the ten controls the owner marked (including "Show more" and "Open the rota", which no longer crowd each other), plus seven more found by measurement (department issue links, "See all in the Action Centre", the calendar month arrows and day cells, tab triggers). Appearance unchanged; only the touch area grew. Measured at 360, 390 and 430 px in light and dark: 0 small controls, 0 overlaps, no sideways scroll.
- Implementation breakdown for the role-based workspaces requirement: `docs/superpowers/plans/2026-12-09-role-workspaces-breakdown.md`.

### Navy redesign N4: Briefing and Assistant pages: 09/12/2026
- The Ask about SOPs and Manager Copilot question box is the board's Manager Assistant card (the Overview card's look): assistant surface with the mint waves, the sparkle mark, the AI chip and the answer mode in words beside the title ("Practice mode"). The button is now **Send**, full width and 44px tall on phones; the mode note and its links sit full width below the title on phones. No microphone (voice waits for decision V1). Help guide text updated to "Send".
- Answers: paragraphs in the 16px reading size; "Create task" and "Task created" are 44px tall on phones. Today's briefing card uses `SectionHeading`.
- Assistant settings: this month's usage as two figure tiles; a failed usage read says "Unavailable" instead of 0. The mode choice is a tile that fills with tint when chosen. Assistant log: the outcome is the row's status pill; a failed read no longer also says "No questions yet".
- Briefings and handovers: section titles on `SectionHeading`; the business name is no longer repeated under the title. A failed read now says so instead of "No briefings", "No open issues", "No handovers" or "Read by 0 people"; without your own confirmations the list shows no "To read" or "Read" words. Handover shift choices are 44px pills; add-item, archive and other small buttons are 44px tall on phones.
- `PageHeader` back links are 44px tall to tap (a negative margin keeps the header spacing). Shared `AssistantMark`, `AssistantWaves` and `ModePill` (`src/components/assistant/assistant-panel.tsx`); the Overview card uses the first two with unchanged markup.
- No data, query, server action, permission, module gate or route changes; `live.ts` untouched.

### Integrations: connections settings and mock sync worker, switched off: 09/12/2026
- Settings → Integrations → Connections for `integrations.manage` holders: every provider with honest labels (Not available yet, Disabled, Mock (test only), Awaiting credentials; a switched-on mock reads "On (test data only)"). You can add a connection to an available mock, change its settings, pause or switch it on, Sync now, store a credential and remove a connection; storing a credential and removing a connection need two-step sign-in. The Hotel PMS section is unchanged. Sync now is refused, and hidden, while integrations are switched off.
- Integration sync on the job queue: each queued sync run (while integrations and its provider are on) adds one `integration.sync.<provider>` job to `private.jobs`. A mock-only worker (`src/core/integrations/worker.ts`; Edge Function stub `integrations-sync`, not deployed or scheduled, to run every minute once activated) claims through service-role-only functions and touches no job while the kill switch, the mock rule or the provider switch is off. Jobs whose run is closed, overdue or deleted are retired by the 10-minute sweep and by the claim, then purged after 14 days.
- Migrations 20261209410000–20261209410300 (not applied to the live database; apply with 400000–400600). New suite `integrations_sync_jobs_test.sql` (13/13, local PostgreSQL 16). Known minors left: the stub has not been checked with Deno; JWT verification versus the new secret keys; no kill-switch re-check inside a batch of 5; a worker crash after a claim leaves the run to the sweep with no retry.

### AI Core v0, switched off: 08/12/2026
- AI Core (`src/core/ai`, see `docs/AI_CORE.md`): a provider interface with deterministic practice and mock providers, a live adapter that stays off, one model-routing file (`models.ts`, the only place model names appear), and a gateway with timeouts, retries, a 20p cost cap per run, a monthly budget per business and usage accounting. Any model failure falls back to practice answers.
- Tool registry and policy engine: eight read-only Level 1 tools that run as the signed-in person under RLS; refusals are explicit "not permitted" results; HR & pay and health data classes are refused in code and in the database. Levels 2 and 3 exist in the schema but are refused.
- Manager Copilot answers as labelled statements (verified, calculated, forecast, recommendation, unknown) with numbered sources, checked by a figures guard that removes numbers it cannot trace to a tool result. Daily briefing on the Copilot page. The allergen-safety intercept still runs first.
- AI audit: `ai_runs`, `ai_tool_calls` and `ai_proposals` (your own rows, or the business's with the new `assistant.audit` permission; written only by the server through run keys; immutable once closed; stale runs closed after 15 minutes; deleted after 90 days). Per-business pause switch and monthly budget (`ai_set_core_controls`, audited).
- One live gate for every model call, SOP answers included: live needs `AI_CORE_LIVE=1`, a key, the server-held `AI_CORE_RUN_SECRET` whose hash the database must hold (none is stored, so it fails closed), no `AI_CORE_KILL_SWITCH`, the business not paused and budget left. A refused proof (`AIP01`) gives practice answers, not errors.
- Review fixes over three rounds: server-only writes, the live proof, personal labelling and masking for Action Centre and incident items, prompt-injection fencing, budget figures for assistant managers only, and a stricter figures guard (scaled, signed, unit-suffixed and ordinal figures, ratios, ranges treated as untraceable).
- Migrations 20261209200000–20261209201100 (not applied to the live database; they sort before the 300000 and 400000 ranges). New suite `ai_core_test.sql` (21/21, local PostgreSQL); 26 golden cases and a red-team set in Vitest. Nothing is sent to any AI provider.

### Local test database and CI on Postgres 17: 08/12/2026

- `scripts/db-local` takes `PG_MAJOR=17` (or `PG_BIN`), with 16 as the fallback; `test.sh` ends with the server version and total time; the CI `database` job runs every migration and suite on 17 and 16, installed from the PostgreSQL apt repository (not yet run on GitHub: CI runs only on pull requests and pushes to `main`). `up.sh` no longer uses a `pg_config` from another major to find the extension directory. Locally, all 209 migrations and 59/59 suites pass with identical results on 16.15 and 17.12 (17 from a third-party npm build, because the PostgreSQL apt repository is blocked in this cloud session).

### Backend: report speed-ups, business events, daily metrics and job queue: 08/12/2026
- Business event spine: `public.business_events`, partitioned by month and append-only, written by triggers in the same transaction when a checklist is completed, a temperature reading is out of range, an issue is reported, a task is completed, a shift is published or unpublished (or a published shift deleted), and leave is approved or cancelled. Payloads hold identifiers, codes, times and counts only. Each kind is readable under its source record's module, permission and scope rules, applied as the record was when the event was written.
- Job queue `private.jobs` with idempotency keys, leases, exponential back-off and dead letters, fed by outbox handlers on business events.
- Daily metrics `public.metrics_daily` (property level), kept fresh from events every 10 minutes and recomputed nightly for the last two days. Reading needs Reports, `reports.view`, access to the property and whole-property scope. Nothing reads it yet; a one-off backfill needs owner approval.
- Deleted people: when a deleted person's membership is purged, their personal business events (leave) are deleted and other events lose the link to them.
- Faster reports with unchanged results (local, JIT off as on live): the operations report for a year 253 → 74 ms; the food safety report for 7 or 30 days roughly halves. The Action Centre, approvals count and escalation sweep use generic plans, about 10–20% faster locally, to be verified on live. This does not explain the live slowness; that needs EXPLAIN on live with the owner's permission.
- Known behaviour (recorded in migration 20261209100200): events outlive their source row; edits to a published shift write no event, so planned minutes catch up at the nightly run; the nightly run holds each business's refresh lock until it finishes.
- Migrations 20261209100000–20261209100600 (not applied to the live database). New suites `business_events_test.sql` (14/14) and `metrics_daily_test.sql` (8/8), local PostgreSQL 16.

### Integration framework, switched off: 08/12/2026
- Integration connections, sync runs, external references and signed webhook deliveries; permission `integrations.manage` (Owner, Admin); a provider registry with mock providers for PMS, EPOS, reservations, spa booking, accounting and payroll; the existing RezLynx client registered through an adapter (behaviour unchanged); a generic payroll CSV exporter (not wired to a route); the webhook intake at `/api/integrations/webhooks/[provider]/[connectionId]` (404 while off).
- Email and SMS channels with a development preview only: nothing is sent.
- Webhook intake stops at a database switch (`integrations_enabled`, absent = off), refuses mock providers unless `integrations_allow_mocks` is on, signs the timestamp, delivery id, event type and body, and gives one `rejected` answer for every connection or signature failure. Stuck sync runs are swept every 10 minutes and old deliveries and runs purged daily. Connection settings refuse secret-like keys and values (a wider check from 20261209400600, in SQL and in the new `saveIntegrationSettings` server action); deleting a connection needs two-step sign-in. A failed sync run gets at most one retry and each run makes one provider call, so a failure makes at most 5 provider attempts.
- New `docs/ACTIVATION.md` lists what each external dependency needs before activation. Every provider is off; there is no sync worker or settings screen yet.
- Migrations 20261209400000–20261209400600 (apply together, in one go; not applied to the live database). New suite `integrations_framework_test.sql` (18/18), local PostgreSQL 16; `catalogue_test.sql` allows the new anonymous intake function.

### Navy redesign: Stages N5–N8: 08/12/2026
- N5 tasks, approvals, actions and issues; N6 safety and daily operations; N7a people and time; N7b rooms, stock and events; N8 reports, settings and standalone pages, all restyled to the navy boards. No data, action, permission or route changed. Stage reports: `docs/redesign/navy-n5-report.md` to `navy-n8-report.md`. N4 (Briefing and Assistant) is not done: the AI Core work changes those pages.
- New shared `SectionHeading`; `ListRow` gains a `status` pill (urgent rows show a word, not colour alone); `SettingsNav` uses the section-tab pill; Key Priorities rows show Critical, Important or To do as a word.
- Print: dark token blocks apply on screens only, so printouts use the light tokens; the new `.paper` scope restates every light token (focus ring included) for print previews. The clock-in poster fits a 360 px phone.
- Phone tap targets on report periods, the rota view switch, rota and settings controls are 44 px; the Tasks view switch now marks the current view.
- Tests: `section-heading`, `list-row`, `settings-nav`, `print-theme` and `dept-colours` (56 cases) unit tests; `e2e/auth-reflow.spec.ts` (9/9 against a local build, 0 axe violations on four auth pages at 360 px); `e2e/print-dark.spec.ts` written, not run (needs test accounts). Signed-in browser and axe checks are pending (no database).

### Qualification compliance (People & Workforce): 08/12/2026
- Businesses list the qualification types they recognise and which roles and/or departments require them (`/staff/competency/setup`, `staff.manage`). A Compliance view under Workforce shows each person's required qualifications as valid, expiring soon (30/60/90 days), expired or missing, with filters and an audited CSV download (`staff.view`).
- Profiles show required qualifications, and a certificate can be linked to a qualification type; unlinked certificates still count when the name matches. Existing certificates cannot yet be linked from the screen.
- The Action Centre gains "Required qualification missing" and "Required qualification expired"; an expired certificate behind a requirement is no longer listed twice.
- Records only: no training features, and the product does not verify certificates or certify compliance.
- Migrations 20261209300000–20261209300400 (not applied to the live database). New suite `competency_compliance_test.sql` (16/16), local PostgreSQL 16. Browser checks are pending (no database).
- Draft design only, not built: `docs/superpowers/specs/2026-12-09-housekeeping-rooms-design.md`.

### Quality: local database harness, structured logging and CI database job: 08/12/2026
- `scripts/db-local/`: a disposable local PostgreSQL 16 with stand-ins for Supabase's auth, storage, Vault, pg_cron and pg_net. `up.sh --migrate` applies every migration, `test.sh` runs the SQL suites (all, or the ones named), `down.sh` deletes it. Each worktree gets its own data directory and port. It is not a substitute for checks on real Supabase (Postgres 17): see `scripts/db-local/README.md` for the differences.
- `src/lib/log/`: structured JSON server logs (one line per event, stdout and stderr, `LOG_LEVEL`) with mandatory redaction of sensitive keys, tokens, JWTs and email addresses; no external provider. `runAction` and `throwDbError` log failures with a request id and never log input values or user ids.
- CI: a new `database` job builds the harness on Ubuntu 24.04 and runs every migration and suite. CI runs on pull requests and on pushes to `main` and the default branch.

### Navy redesign: Stage N3 report: 08/12/2026
- `docs/redesign/navy-n3-report.md`: what N3 changed on the Overview, where each figure comes from, test results, the comparison with the approved boards and its deviations, the live database incident of 08/12/2026, N2.5, and the decisions for the owner. The live seven-width sweep and e2e run are pending until the live database recovers.

### Navy redesign: Stage N3.2 Overview cards from real data: 08/12/2026
- The Overview follows the approved boards below the greeting: the Operational Health card beside today's four figures (Arrivals, Departures, Covers (forecast), On Shift); Key Priorities beside Today's Plan; Operational Health by Area beside the Covers Forecast. At 768-1279 px the health card is full width over the figures 2 x 2, the pairs sit side by side from 1024 px; phones follow the phone board's order (hero, Operational Health, Key Priorities, Manager Assistant), then the figures, the plan and the rest.
- Operational Health (ring card and by-area rows for Food safety, Cleaning, Staffing and Maintenance) shows "Not calculated yet" with an empty ring and empty tracks: no percentage, figure, pill, trend or fill. No calculation is written; the score waits for the owner's approval. Each by-area row shows only to people who can see that area's records on the Overview.
- The four figures come from `quickFigures()` over the existing loaders and use StatTile's honest states ("Not connected", "Unavailable", "No data"). "Set up" for the hotel figures now shows only when the PMS module is on and the person manages it (the integrations page needs the module; it used to be offered with the module off).
- Key Priorities lists the first three open Action Centre items, each linking to its item, with the count line linking to the Action Centre. It replaces the turquoise "Needs you now" card; the full list stays below as "Open items".
- Today's Plan lists today's timed items the Overview already reads: checks with a due time (ticked when done), events with their covers, and shift starts; "View calendar" goes to the Overview's calendar card. Briefings are not on it (the Overview does not read them). The events-today read now also selects the event's title and start time (same query, no new one).
- Covers Forecast: forecast covers per day for today and the next six days as bars with weekday labels and the total, or "No covers forecast set". It replaces the covers line chart. The board's hourly axis is not used: the forecasts are daily.
- The Manager Assistant card's fallback sentence offers a briefing only to people with Briefings. Loading placeholders match the phone hero's height.
- `e2e/dashboard.spec.ts` and `e2e/phase3.spec.ts` look for the "Key Priorities" heading (was "Needs you now"); phase3 looks for the Action Centre link by its new name.
- Review fixes: on the Covers Forecast a day with no forecast shows a muted dash and reads "No forecast" (a real 0 is a thin baseline bar), and the total says how many days it covers when some are missing ("(5 of 7 days forecast)"); `BarChart` gains the opt-in `markMissing`. Key Priorities keeps its Action Centre link when the list cannot be read. The help guide, its screenshot marker and the dashboard settings text name Key Priorities and Open items instead of Needs you now.

### Navy redesign: Stage N3.1 Overview header and Manager Assistant card: 08/12/2026
- Desktop (768 px up): the greeting ("Good afternoon, Alex.") and "Here's your operational overview for today." sit over a new decorative landscape (`OverviewScene`, our own SVG of sky, hills and lake in the board's colours, as `--scene-*` tokens), which runs behind the first cards. The dashboard settings link stays for people who manage the organisation.
- Phone (below 768 px): a navy hero continues the navy header and property strip with today's date, the "Operations Dashboard" title, the greeting and up to four area tiles from the phone board: Rooms, F&B, People and Safety. Each opens the first page of that group in the person's menu (from the same menu model as the sidebar, `areaTiles` in `_dashboard/area-tiles.ts`, tested over the six menu fixtures); a group the menu hides has no tile. The tiles carry no figures. `quickFigures` (`_dashboard/quick-figures.ts`, tested) shapes Arrivals, Departures, Covers and On Shift from the existing loaders for the desktop KPI row in N3.2; nothing renders it yet.
- New Manager Assistant card (shown when the Assistant is in the person's menu, replacing the header's Ask pill): the AI chip and Practice mode label, a summary from real counts (items that need you, and approvals for approvers), "Open Briefing" when the person has Briefings, and Ask Manager Assistant. No microphone yet (voice is a later stage).
- New tokens `--scene-*`, `--hero-band-*`, `--hero-hill-*` and `--ai-wave-*` in light and dark, with contrast tests for the text that sits on them.

### Navy redesign: Stage N2.5 owner refinements: 08/12/2026
- Phone bar by menu: approvers (Approvals in their menu) keep Overview, Briefing, Tasks, Approvals, More; everyone else gets Rota in the fourth slot (when Rota is in their menu), so frontline staff reach their shifts in one tap. Rota's own sub-pages (My shifts, Leave, a shift) light the Rota tab.
- The Briefing tab opens Briefings and Briefings is now first in the sidebar's Briefing group. Without a Briefings page the tab takes its page's own label (Today, or Manager Assistant), so name and destination always match.
- Wide screens: data-dense pages (rota board, range view, timesheets, allergen chart, report pages) use the full width beside the sidebar; every other page keeps the 1280 px column. One tested list: `src/components/app-shell/wide-routes.ts`.

### Navy redesign: Stage N2 report: 08/12/2026
- `docs/redesign/navy-n2-report.md`: what N2 changed, comparison with the approved boards, test results (138 routes, six permission/module setups, five widths in light and dark, accessibility), deviations and the decisions waiting for the owner.

### Navy redesign: Stage N2 review fixes: 08/12/2026
- Help guides follow the new menu: report an issue from **Issues** (under Operations; on a phone through More), the menu group example is **Safety & Compliance**, the assistant guide opens **Manager Assistant**, the handover guide opens **Handovers**, and two-step sign-in is in the account menu on phones too (no longer under More). The UAT scripts drop the old menu paths (Shift, Handovers & issues, SOP & Knowledge, Daily Briefings, Assistant, Home, theme on More).
- Phone-only offsets now end at 768px with the bottom bar: the rota save bar and toasts reset at `md:` (was `lg:`), and the rota grid's height allows only for the 80px top bar (it shows from 768px, where there is no phone bar).
- New `--app-header-h` token (64px below 768px, 80px from 768px) sets the height of the phone header and the top bar; the checklist and audit progress bars stick at it (they slid 16px under the top bar from 768px), and the rota stats panel sticks 1rem below it.
- The jump box and the More page's filter share one list of pages with their group names (`jumpPages` in `more-sections.ts`), so a word such as "rooms" finds Maintenance in both; tested over the six N2.1 fixtures. The jump-filter test fixtures use the current labels.
- DESIGN_SYSTEM marks the Stage 2 app layout as superseded by the N2 shell and records the header-height token.

### Navy redesign: Stage N2.4 More, Search, Notifications and Me: 08/12/2026
- More lists every page in the menu as list rows, under its group heading (Briefing, Operations, People, F&B, Rooms, Safety & Compliance; one-page groups too), with Overview first, then Tasks, Approvals and Reports, then Properties, Settings and Help. A "Find a page" box filters the list as you type (a page's name or its group's name, as in the jump box), says the number found to screen readers, and offers "Search everything" when nothing matches. The sections come from the menu model (`moreSections` and `filterMoreSections` in `more-sections.ts`, tested over the six N2.1 fixtures); visibility rules are unchanged.
- Search and Notifications use the list family: the shared search box, results as `ListRow`s under a heading per kind (with the menu's icons), and notifications as list rows with a bell icon, the time and text on one line, and "Unread" as a word (a dot on phones). Notifications are still never prefetched (`ListRow` gains `linkProps`).
- Me uses the detail family: a summary card (name, email, role, where you work), list rows for your staff record and two-step sign-in, Birthday, notifications on this device, the menu pages as list rows, then the theme and sign-out card. Birthday buttons are 44px on phones.
- Shared pieces: `NavRow` (a menu page as a list row with its count), `PreferencesCard` (theme and sign out, More and Me) and the cards' 20px style for "Notifications on this device" and "Legal and privacy" (its links now 44px tall). `SidebarLink` and its test, the unused `NavItem.short` and `app.nav.short.*` messages are removed; new `moreMenu` messages (sent to the browser) and `notifications.unread` now reads "Unread".
- `e2e/design-reference.spec.ts` checks the More page's headings, 44px rows, keyboard-reachable filter and no-match search link in light and dark, and no sideways scroll on More, Search, Notifications and Me at 430, 390 and 360px.

### Navy redesign: Stage N2.3 navy phone header and bottom bar: 08/12/2026
- Below 768px the header is navy, from the approved phone board: the current logo mark with "Taventra Hub" (turquoise "Hub"), search, notifications and the account menu, with the property picker on a navy strip under it. The sign-out button moves into the account menu, which on phones also links to Me.
- The bottom bar has five tabs for everyone, built from the menu model (`phoneTabs` in `phone-tabs.ts`): Overview, Briefing (Today, otherwise Briefings, otherwise Manager Assistant; hidden when empty), Tasks (or "Action Centre" without the Tasks module), Approvals (approvers only, with its count) and More. It replaces the separate staff tabs (Home, Tasks, Rota/Briefing, Alerts, Me) and manager tabs; `buildStaffTabs`, `buildManagerTabs`, `BottomTabLink` and the unused `app.nav.home`, `alerts`, `overviewShort` and `short.workflows` messages are removed.
- The bar sits flush with the bottom edge (72px plus the safe area); tabs are at least 44px (60px tall); the current tab is teal (`--primary`) with its own foreground and `aria-current`, and pages without a tab light More. The page's bottom padding keeps the last item above the bar.
- One shared `CountPill` (`count-pill.tsx`, with a test for the "99+" cap) replaces the three copies in the sidebar, the rail and the phone bar. The six N2.1 menu fixtures move to `test-nav-model.ts`; link entries in `NavModel` now carry their group key.
- `e2e/design-reference.spec.ts` checks the phone bar's tabs, 44px targets and current-tab contrast (light and dark), the navy header, that the last focusable element of a long page sits above the bar at 390 and 360px, and no sideways scroll at 430, 390 and 360px. `e2e/stage-c.spec.ts` follows the new staff tabs and opens Me from the account menu.
- Review fixes: the phone header stacks above the bar and the phone account menu's panel ends above the bottom bar, scrolling inside on short phones (e2e at 360×640 and 375×667); More is `aria-current="page"` only on /more and `aria-current="true"` when it stands for another page's section; the More and Me rows use the shared `CountPill` (`tone="ink"`); the checklist help step covers the Action Centre tab; ARCHITECTURE records the five-tab decision and the UAT scripts follow the new tabs and account menu.

### Navy redesign: Stage N2.2 navy sidebar, icon rail and top bar: 08/12/2026
- From 1280px the app has the navy sidebar from the approved boards (262px): the Taventra Hub brand with a turquoise "Hub", Overview, the expandable menu groups (the current page's group starts open), Tasks, Approvals (with its count) and Reports, and a foot that stays put with Properties, Settings, Help and the signed-in person's name and role while the menu scrolls. The current page is a turquoise pill with navy text.
- From 768 to 1279px the sidebar becomes a 72px icon rail with tooltips and group fly-outs that work from the keyboard (Enter opens, arrows move, Escape closes and returns focus).
- The top bar now holds the property picker, today's date, search, notifications and the account menu; the floating panel, the horizontal top tabs (`top-tabs.tsx` and its test) and the date and picker row are removed. The phone header and bottom bar now hide from 768px (was 1024px); they are otherwise unchanged until N2.3.
- Long property names and long person names are cut short with the full text as a title. The menu label "Rota & leave" is now "Rota", with the help guides and UAT scripts updated to match; unused `app.nav.showGroup` removed.
- Review fixes: the sidebar foot is compact (36px rows, a one-line-pair person block placed after the Main navigation) and group pages are 36px, so Approvals stays in view at 1440×900 with the largest group open; a decorative fade at the top or bottom of the menu shows when pages are scrolled out of view.
- New e2e spec `e2e/design-reference.spec.ts` (computed-style checks against the boards, the rail, the fly-out keyboard, the scrolling menu and no sideways scroll; its one writing test is skipped with `E2E_READ_ONLY=1`); `e2e/shared-pieces.spec.ts` checks the turquoise focus ring on navy; `e2e/dashboard.spec.ts` now opens and closes the People group from its button.

### Navy redesign: Stage N2.1 menu groups (data): 08/12/2026
- The navigation model now follows the approved menu: Overview; Briefing (Today, Briefings, Manager Assistant), Operations (Checklists, Handovers, Issues, Action Centre, SOPs), People (Rota, Clock in, Timesheets, Team), F&B (Allergens, Stock, Events), Rooms (Maintenance), Safety & Compliance (Food safety, Audits); then Tasks, Approvals and Reports as single pages; the foot is unchanged.
- "Checklists & tasks" and "Handovers & issues" are split into their own entries, and the Action Centre is always listed. Visibility rules are unchanged; empty groups are hidden and one-page groups show as links.
- `NavModel` gains `singles`; the top tabs, jump box, More and Me pages show them. New messages `app.nav.groups.*`, `app.nav.issues`, `app.nav.sops` and `app.nav.managerAssistant`; unused `app.nav` keys removed. The new sidebar look follows in N2.2.

### Navy redesign: Stage N2.0 Manager Assistant button style: 08/12/2026
- New `Button` variant `assistant` (soft mint, navy text, turquoise icon; navy surface with a turquoise edge in dark) and an `AiLabel` chip ("AI", `assistant.aiLabel`). Tokens `--ai-edge` and `--ai-chip` added for light and dark.
- Used by the Overview "Ask Manager Assistant" link and the briefing page's assistant link. Accessible names unchanged; the chip is `aria-hidden`. Main actions stay turquoise.

### Navy redesign: Stage N1.3 honest "no data" states: 08/12/2026
- `StatTile` shows a word instead of an invented figure: "Not connected", "Unavailable" or "No data" (`unavailable` prop, or a `null`/`undefined` value). A real 0 still shows as 0, and the pill is hidden when the figure is missing.
- Optional `unavailableHref` adds a "Set up" link (44px tap target) for people who can manage integrations. New `common.notConnected`, `common.unavailable`, `common.noData` and `common.setUp` messages. Callers are unchanged; the Overview wiring is Stage N3.

### Navy redesign: Stage N1.2 shared components — 08/12/2026
- Shared components restyled to the navy boards; props, exports and accessible names unchanged, so pages pick the look up without edits.
- `Card` (and `ListRows`, the hero `StatTile`, `HeroCard`): 20px corners at every width; card titles 18px semibold.
- `Button` `primary` is turquoise with navy text (never white text on turquoise); `secondary` is the card background with a navy outline; `destructive` stays on the danger tokens. The public site (`.brand-navy`) keeps its navy primary button and 16px cards.
- Status pills: good, warning, danger and neutral use the board tint and text pairs, always with their word; Done and On time use the good pair. Icon circles and list-row icons use the same pairs.
- Pill switches (`TabsList` segmented, `LinkTabs`): the selected chip is turquoise with navy text. Search boxes are pills; labels 13px semibold; `StatTile` figures 28px bold under a 13px medium label.
- Charts unchanged: they already use the chart tokens set in N1.1.

### Navy redesign: Stage N1 tokens — 08/12/2026
- New navy and turquoise colour tokens in `src/app/globals.css` for light and dark, from the approved boards: flat mint and navy ground, white and navy cards, new sidebar, success-tint and neutral-chip tokens (defined now, used from N2).
- Chart covers line is now blue (was yellow); status colours follow the boards, with warning text and the chart bars darkened where the boards failed contrast (see `docs/DESIGN_SYSTEM.md`).
- Light link colour (`--primary`, `--accent-text`) kept at #0A7266 so links inside Alert washes over the mint ground pass 4.5:1; new tests cover every Alert wash.
- New contrast cases for the sidebar, chips and flat ground. The public site (`.brand-navy`) is unchanged.

### Navy redesign: design, plan and health-score proposal (documents only): 08/12/2026
- The owner approved the four navy and turquoise boards (desktop and phone, light and dark) as the master design.
- Added the design spec (`docs/superpowers/specs/2026-12-08-navy-redesign-design.md`): the eight owner requirements, the tokens, the menu grouping and the open decisions (Assistant voice, logo file, public site).
- Added the implementation plan (`docs/superpowers/plans/2026-12-08-navy-redesign.md`): all 138 pages assigned to stages N0–N9, responsive rules, light and dark themes, and screenshot comparison at every stage.
- Added the Operational Health score proposal (`docs/superpowers/specs/2026-12-08-operational-health-score.md`) for separate approval. Until it is approved, the ring shows "Not calculated yet" and no figure.
- No application code changed.

### Mint redesign: Stage 5 approvals, Action Centre, tasks and issues — 07/12/2026 (owner approved and merged 07/12/2026)
- **Action Centre:** an "Open items" hero (red urgent pill, arrow to the most urgent item); filter chips in the turquoise pill style; items on `ListRows` with solid red "Critical", "Overdue · N h late" and "Escalated" words; owner and snooze controls as pills; corrective actions and recently resolved on `ListRows`. The same rows appear in the Today page and staff home lists.
- **Tasks:** a "My open tasks" hero on the Mine view (red overdue pill, arrow to the first overdue task); rows with priority word pills (urgent is the critical pill), overdue rows tinted red with how late, finished rows saying "Done" or "Cancelled"; the New task panel is a soft card. Task detail has the reading view, a soft details panel, priority and overdue pills and comments on `ListRows`.
- **Issues:** an "Active issues" hero for managers (red critical pill, "1000+" at the read limit); rows with the severity word pill (critical solid red, high red, medium amber, low neutral) and status first in the meta line; a load-failed notice. Issue detail has the reading view, a soft details panel and the repair link as a pill.
- **Approvals:** each kind is a headed section with a count and `ListRows`; decision buttons, notes and checkboxes unchanged, with 44px phone targets.
- **Review fixes:** Action Centre items are only called late when their time is a real deadline (a SOP to review or a swap request is never "4 days late"); late rows say "Overdue · N h late" and escalated ones "Escalated · open N h"; the issues list shows only the load-failed notice, not "No open issues", when its read fails.
- **No behaviour change:** no query, action, route, permission or SQL changed; list orders and limits kept. New helpers are tested (`late-by.test.ts`, `hero-figures.test.ts`, `action-centre.test.ts`, `tasks/row-view.test.ts`, `incidents/row-view.test.ts`).

### Mint redesign: Stage 4 assistant, briefings and handovers — 07/12/2026 (owner approved and merged 07/12/2026)
- **Assistant:** Ask and Copilot use the gradient-bordered assistant panel with the spark and a "Manager Assistant" heading; the mode banner becomes one quiet line inside it (AI notice link and settings link kept); example questions are pills; answers have soft sections and source pills. The log is a `ListRow` list (icon by kind, outcome word kept); the settings mode choices are 44px tall.
- **Linked questions:** `?q=` fills the Ask or Copilot question box (trimmed, at most 500 characters) and never sends it. A briefing offers "Ask the assistant about this briefing" to people who have the Copilot.
- **Briefings:** a "To read" hero (arrow to the first briefing to read), grouped lists on `ListRows` with the "To read"/"Read" words, a 16px reading view of at most 70 characters a line, and "Read by" on `ListRows`.
- **Handovers:** an "Open issues" hero ("50+" at the list's limit, red urgent pill, arrow to the list); open issues and recent handovers on `ListRows` with the severity or acknowledgement word; the summary in the reading style; issue actions as pills.
- **Review fixes:** briefings you published no longer count as "To read" (you cannot confirm your own, and the Action Centre already left them out; the list reads one more column, `published_by`); the Briefings and Handovers heroes are hidden when their data failed to load; long questions in the assistant log wrap instead of being cut to one line.
- **Small fixes (owner, 07/12/2026):** the To read arrow opens today's briefing first, then the latest missed one, then the next upcoming one; the urgent pill reads "N+ urgent" when the open-issues list is at its 50 limit; a new linked question on the same page replaces the old one; a briefing for an unknown site no longer shows a stray separator; a test ties the 50 limit to the open-issues query.
- **No behaviour change** beyond the approved `?q=` fill: no query, action, route, permission or SQL changed; the assistant stays in Practice mode. Figures are tested in `src/core/hero-figures.test.ts`, the Copilot gate in `gates.test.ts`.

### Mint redesign: Stage 3 hero cards and turquoise touches — 07/12/2026 (owner approved and merged 07/12/2026, with Stages 2 and 2b)
- **Hero cards:** a solid turquoise card with a notched corner and a round arrow link leads ten pages with their key number: Overview (Needs you now), Today, Approvals, Food safety, Rota, Reports, Maintenance, Stock, Events and Audits. Zero is said in words; overdue and urgent counts are red pills with the word.
- **Overview:** an "Ask Manager Assistant" pill for people who have the Assistant; the date shows once; each key figure is its own card; the Needs you now list is borderless with solid red Critical pills; bars stand on pale tracks, the covers line is yellow, and the food safety score is a row of pills.
- **Section tabs and periods:** section tabs are pills with the current one turquoise; chart periods are pale turquoise pills; the Reports period pills mark the chosen one in turquoise.
- **Review fixes:** bars and gauge segments stand on a new `--chart-track` (lighter than `--tint`) so their edges keep 3:1 in both themes (measured in `contrast.test.ts`); the Maintenance arrow lands on the list or its empty state; the Stock hero is hidden for archived items and when stock fails to load; on tablets an odd last key-figure card fills its row.
- **Owner follow-ups (07/12/2026):** the menu, Overview and section tab say "Maintenance" again instead of "Repairs" ("repair" stays only for a single job). The Overview gives the open count once, in the hero: the count sentence under the greeting is gone and the list is titled "Open items" without its own counts. Approvals shows "N+" when a kind reaches its list limit. Audits' card is "Audits to do" (due in the next 7 days, overdue or started); Food safety's is "Not checked yet" with the Today pill. Hero titles are headings. Section tabs leave room for the whole focus ring.
- **No behaviour change:** figures come from data each page already loads (sums tested in `src/core/hero-figures.test.ts`); no query, action, route or permission changed.

### Mint redesign: Stage 2b top tabs and the floating panel — 07/12/2026 (owner approved and merged 07/12/2026)
- **Desktop navigation:** the sidebar is replaced by pill tabs across the top bar: Overview, Today and Approvals (with its count), then Shift, Safety, People, Property and Know-how as tabs that open a small panel of their pages, then Reports. Between 1024 and 1279px the last tabs fold into a "More" tab with the same pages. Group panels are disclosures: Escape closes and returns focus, a click outside closes.
- **Frame:** the app sits in one rounded panel (up to 1320px, 32px corners, soft shadow) on a mint-to-pale-yellow ground; phones keep the edge-to-edge layout from Stage 2. Cards lose their border for a soft shadow (a faint edge in dark mode); page titles are 30px semi-bold.
- **Top bar:** a round search button opens the jump box in a popover (Ctrl K / ⌘ K still works); the business picker and today's date move to a slim row under the top bar. Properties & departments, Settings & permissions and Help move into the account menu.
- **Removed:** the sidebar, its collapse-to-icons setting and the remembered open groups (old `localStorage` keys are ignored).
- **No behaviour change:** navigation entries, permissions, routes, actions and queries are unchanged.

### Mint redesign: Stage 2 app layouts — 07/12/2026 (owner approved and merged 07/12/2026)
- **Sidebar:** 44px pills with 15px text; the current page is a turquoise pill with dark ink; counts are ink pills; collapse to icons kept.
- **Top bar and phone header:** pill search and property switch, round notifications (solid red count), account and sign-out buttons.
- **Phone tab bar:** a floating rounded bar with the current tab as a turquoise pill; page content and toasts sit above it. Same five tabs and badges.
- **More, Search, Notifications, Me:** no business-name line under the title; list rows and links in the Stage 1 style; pill theme switch.
- **Review fixes:** phone tab labels are 11px with the side padding removed so "Approvals" and "Overview" are no longer cut off at 360–390px; More and Me keep their labels and counts when the desktop sidebar is collapsed (`SidebarLink variant="list"`); theme switch options are 44px; the property pill on phones has the 3:1 field border; the rota save bar and grid scroll area sit above the floating tab bar on phones; tests now check the collapsed-sidebar rules and that only the current link is bold; design notes brought up to date. The Overview "Needs you now" table scrolls inside its card instead of widening the page at 1024px (found once the Action Centre loaded in the browser pass).
- **No behaviour change:** navigation entries, permissions, routes, actions and queries are unchanged.

### Mint redesign: Stage 1 tokens and shared components — 07/12/2026 (owner approved and merged 07/12/2026)
- **Tokens:** mint, turquoise and white values under the existing names, in light and dark; new `hero`, `panel`, `ai-surface`/`ai-border`, `warning-tint`, `danger-tint`, `danger-solid`, `chart-line`, `chart-highlight` tokens; every text pair measured in `src/lib/contrast.test.ts`.
- **Font:** Plus Jakarta Sans for the app; Inter only inside the public site.
- **Public site unchanged:** `.brand-navy` keeps the navy colours, Inter and radii on help, legal, integrations and demo; the landing page pins the same values.
- **Components:** pill buttons; `StatusBadge` and critical/draft/due-soon/overdue badge tones; 24px cards; `StatTile` hero variant and period label; fields with 16px phone text and a 2px error border; pill and underline tabs; new `LinkTabs`; page titles 32px extra-bold with the context line under the title; danger table rows; new `ListRow`; striped chart bars, today pill, limit line, period label; new presentational `AssistantPanel` and `InsightLine`.
- **Review fixes:** card padding comes from one `--card-pad` value so `p-0` and `pb-2` on a card's header or content work at every width; the sign-in panel shows a turquoise focus ring; the help, legal and integrations headers keep their navy ghost buttons; the hero stat tile's pill is opaque; segmented tabs are 44px high on phones; `ListRows` wraps each row in a list item; the chart limit label is 12px; navy pages have a navy page background behind them.
- **No behaviour change:** no SQL, server action, route, permission or integration changes.

### Mint redesign: Stage 0 baseline — 07/12/2026 (owner approved the staged plan)
- **Branch and checkpoint:** redesign work moves to `claude/mint-redesign`; starting commit `d81e0cb` tagged `pre-mint-redesign` (local tag; this environment cannot push tags).
- **Baseline:** format, lint, typecheck, 749/749 unit tests, build and the landing e2e (18/18) all pass; the other e2e specs need the E2E test accounts and were not run. All 138 routes checked at 1440 and 390 px, with 48 representative pages also captured in dark mode. Record: `docs/redesign/stage-0-baseline.md`.
- **Found, not changed:** sideways scroll at 390 px on three pages (rota clocking, rota planning, settings locations); database statement timeouts under load (`action_centre`, `approvals_count`, escalation sweep on the smallest compute size); see the baseline record for the owner's options.

### Database speed: review follow-ups — 07/12/2026 (owner: "go ahead and fix the 6 small points")
- **Escalation sweep in one file:** migration `escalation_sweep_full_body` writes the live `private.action_escalation_sweep()` out in full (byte-identical to live; no change in behaviour), so the next change starts from the current body rather than the slower p6a one.
- **Fewer checks for the sweep:** migration `action_items_lazy_checks`: `private.action_items_for()` now works out each permission, module, date and membership check only when every kind is asked for or a listed kind needs it. Same rows: compared in one rolled-back transaction for the demo owner, general manager, department manager and a team member (all kinds and the 11 operational kinds; same counts and row hashes). Rolled-back sweep run 56 ms → 37 ms (single runs on a small, busy database; treat as indicative).
- **Tests:** `action_sweep_test.sql` S1 now checks, for every kind the function lists, that asking for that kind alone gives exactly the full list's rows of that kind (it no longer compares a function with itself); S5 also asserts the missed clock-in alert (its shift now starts 90 minutes ago, past the one-hour alert setting). Still 6/6.
- **Assistant:** the Manager Copilot's attention list breaks ties on kind and then reference, so the 12 items it keeps no longer depend on the database's row order. Vitest `src/modules/assistant/records.test.ts`.
- **Docs:** DATABASE_SCHEMA notes that two applied speed migrations name the switch file by its planned name (`20261207030200_…`); the real file is `20261207102221_speed_action_centre_switch.sql`.

### Database speed: Action Centre, approvals badge and escalation sweep — 07/12/2026 (owner: "yes go ahead, apply the database changes too")
- **What was wrong:** in 6 hours the database cancelled 473 statements at its 8-second limit; 60% of Action Centre calls and 15% of approvals-badge calls failed, and sign-ins timed out behind them. `action_items()`, `action_centre()` and `approvals_count()` were `LANGUAGE sql`, so their large queries (37 parts for the Action Centre, each with its own row-level security) were planned again on every call, and every part re-ran the same permission, module, "today" and membership checks row by row. The escalation sweep ran every person's whole Action Centre every 15 minutes. The small database's CPU was already starved (LAUNCH_REMINDERS: database size), so this work pushed it over [V: Postgres logs, pg_stat_statements, measurements in `.superpowers/sdd/2026-12-06-sidebar-dashboard-visual/speed-fix-report.md`].
- **Fix (same rows, same ORDER BY, same rules):** `private.action_items_for(org, kinds)` and `private.action_centre_for(org, kinds)` are the same queries in PL/pgSQL (plans kept per session); checks that depend only on the business are worked out once per call, so a part the person has no permission or module for is skipped. `public.action_items()` / `public.action_centre()` keep their signatures and return the new functions with every kind; `approvals_count()` is the same query in PL/pgSQL. The sweep asks only for the 11 kinds it alerts on. Migrations `speed_action_items`, `speed_action_centre`, `speed_action_centre_switch`, `speed_approvals_count_plpgsql`, `speed_escalation_sweep`.
- **App:** the Action Centre list no longer retries after a statement timeout (the retry doubled the load); it still shows "could not load" rather than an empty list. Vitest `src/components/action-centre/action-list.test.ts`.
- **Proof:** before the switch, old and new were compared in one transaction for the demo owner, general manager, department manager and a team member: identical row sets (89, 85, 25 and 9 rows) and identical ORDER BY values at every position; rows that tie on every ORDER BY key can come back in a different order (the app's list sorts on kind and ref_id after those keys, so it is unchanged). `approvals_count` gave 13, 13, 3 and 0 before and after.
- **Timings (demo owner):** Action Centre 42.0 s under load before (EXPLAIN ANALYZE), 403 ms old vs 227 ms new side by side once the database had recovered, 140–453 ms after the switch; escalation sweep 1,455 ms mean (pg_stat_statements) → 122 ms; approvals badge 17–23 ms warm both before and after (its first-call planning cost is what PL/pgSQL saves).
- **Tests:** new `action_sweep_test.sql` (6/6); `action_centre_test` 9/9, `approvals_count_test` 5/5, `catalogue_test` 8/8, `table_grants_test` 3/3, `rls_phase3_test` 15/15, `reports_p6c_test` 8/8, `module_check_speed_test` 6/6, `workspace_context_test` 4/4, `dashboard_checks_test` 9/9; security advisors show no finding for the changed functions.

### Overview: final review fixes (plan 3) — 07/12/2026
- **Lighter overview:** the calendar's previous/next month now loads just that month through a server action (`loadCalendarMonth`: workspace → events/leave gate → month YYYY-MM checked → read), with a loading state; the `?month=` links still work without JavaScript. The food safety card's 7-day figures (`report_food_safety`, allergen counts) load through `loadFoodSafetyFigures` once the card comes near the screen, not with the page; it keeps its warning on failure. Its checks rows reuse the page's request-cached reads, so `dashboard_checks_week` runs once per page view. No cache spans requests.
- **More for today** says "At {property}" under "All properties", because its cards show one property.
- **Jump box:** one character that matches no page no longer opens an empty popup.
- **Menu groups:** a successful save after a failed one is no longer overridden by the toggle kept in memory.
- **Docs:** the cookie notice says sign-out is also on the phone under More, and that `fbhub-nav-groups` stores true/false per group; UAT scripts (CHK-01, PEOPLE-01..03, HR-01/06/07, REP-04) and two help guides use the current menu names.
- Tests: Vitest for the two actions, the food safety card, More for today, the jump box popup and the menu groups store (now isolated per test); `dashboard_checks_test.sql` gains D8 (a member of another business with the module on) and D9 (null dates), 9/9, not yet run.

### Overview: checks on time (database) — 07/12/2026
- New SQL function `dashboard_checks_week` (migration `20261207014158_dashboard_checks_week`): scheduled checklists due, completed and completed on time per day and category, for one property or all properties the person can see. It uses the same due and on-time rules as the operations report (today's checklists count only once due or done; on time means completed by the due time, UK time) and the person's own access to properties. The overview's "Checks on time" chart and the opening and closing checks bars (last 7 days) now read it instead of showing their warning.
- Tests: new `supabase/tests/dashboard_checks_test.sql` (7/7; 9/9 from 07/12/2026).

### Sidebar and dashboard redesign (plan 3) — 06/12/2026
- **Menu:** the side menu is now a grouped List: Overview, Today and Approvals stay at the top, then the groups Shift, Safety, People, Property, Know-how and Reports (a group opens when you select it; open groups are remembered in this browser under `fbhub-nav-groups`), with Properties & departments, Settings & permissions and Help at the foot. Every item keeps exactly its earlier module and permission condition. Phone tabs are unchanged.
- **Renamed menu labels:** "Tasks & Workflows" is now "Checklists & tasks", "Incidents & Handovers" is "Handovers & issues", "Workforce" is "Team", "Rota & Leave" is "Rota & leave", "Reports & Performance" is "Reports", "Maintenance" is "Repairs", "Properties & Departments" is "Properties & departments" and "Settings" is "Settings & permissions". The breadcrumb trail is removed; the menu shows where you are (`aria-current`).
- **Jump box** at the top: Ctrl K (⌘ K on a Mac) opens any page you can use, or searches everything; it works as a plain search form without JavaScript.
- **Account menu** (your initials, top right): theme, Two-step sign-in, Legal and privacy, switch business, new business and Sign out moved here from the foot of the menu.
- **All properties** on the overview: with two or more properties the property switch offers "All properties", which sums the figures on the overview only. It is a separate cookie `fbhub-scope-<workspace ID>` read only by the overview, so every other page keeps its single remembered property.
- **Overview** rebuilt in the approved layout: header with the day's date and a "Dashboard settings" link (replaces "Customise"), key figures, Today at a glance, three week charts (server-rendered SVG with "Show as a table"), the Needs you now list with Open and Snoozed tabs, area tabs, search and sort, a calendar, and the food safety card. The old overview cards that are still switched on sit under "More for today". The staff home is unchanged. Charts use foreground, accent and sea-glass series (bars are foreground, today's bar accent) so the series stay distinct in dark mode.
- **Figures replaced or dropped** (each card shows only what the person could already see; a failed read shows a warning, never 0):
  - "8 checked in" is replaced by occupancy ("72% occupied"; "N rooms occupied" for All properties), because the hotel system gives no checked-in count.
  - "Covers tonight" is relabelled "Covers (forecast today)": forecasts are per day, not per service.
  - "Lunch today: 62" is replaced by "Events today: N, G guests".
  - "Checks on time" per day is replaced by "Checks done" per day; it reads the SQL function `dashboard_checks_week`, which is not applied yet, so the card shows its warning until it is (pending Task 7).
  - "Oakmere House, 48 rooms" is replaced by the scope name; rooms to sell need `pms.manage`.
  - The Department column is replaced by Area, because action items carry no department.
  - The "Done today" tab is dropped (items leave the list when done) and the row "assign" button is dropped (owner and snooze stay in the Action Centre).
  - "Everything else is on track across both properties." is replaced by "{open} open in the Action Centre."
  - The "Bar" tag on a leave item is dropped (the leave row has no department); it shows the leave type and dates.
  - Deliveries bar is replaced by a line "N deliveries, M rejected or with an issue".
  - Opening and Closing check bars are replaced by today's figure ("Opening today", "Closing today").
  - The Labour tile shows for one property only (the pay function is per property) and only with `pay.manage` and a two-step session; All properties shows "Labour: choose a property".
  - Covers and rooms charts look ahead (today to +6, forecasts); checks look back (last 7 days).
- **Fixes found on the way:** a failed approvals read no longer shows "0" (it shows "—" and no menu badge); the events figures follow the events permission; sr-only tab counts no longer widen the page at 360 px.
- **Help:** "Find your way around" and the rota, issue, reports and shifts guides use the new menu names and account menu. Their screenshots are stale until `scripts/help-screenshots.mjs` is re-run against the recovered database (guides: find-your-way-around, build-and-publish-the-rota; the image markers in the text follow the new order).
- **Tests:** new `e2e/dashboard.spec.ts`; existing specs updated for the new menu (phase2, phase3, phase5a, phase5b, phase6a, stage-e). Unused messages removed (`app.workspaceSwitcher`, nine old overview strings, six `overview.*` strings). Arbitrary Tailwind sizes in the shell and overview replaced with scale values.
- No database change, no new dependency, no new permission. Cookie notice and COMPLIANCE_CHECKLIST 1.14 updated for `fbhub-scope-` and `fbhub-nav-groups`.

### Shared pieces redesign (Part 4 of the UI redesign) — 06/12/2026
- Every shared piece is restyled in place, so the whole business account changes with no page edits: 16 px cards with a hairline border and a faint light-mode shadow, 10 px buttons and inputs, an `outline` button variant, tinted pill badges, 12 px alerts, empty states with a soft teal icon circle and one outline button, and a 26 to 28 px bold page title.
- New pieces in `src/components/ui`: `IconCircle`, `StatTile` and `StatTileRow`, `SearchField`, `Tabs` (segmented and underline, built on Radix) and the table parts (`Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableRowHead`, `TableCell`, `ItemCell`). Tables inside `TableScroll` now use them; twelve plain tables are listed in DESIGN_SYSTEM.md for the page-by-page phase.
- New tokens `--table-head`, `--tint` and `--tint-foreground`, new radius scale (10 / 12 / 16 / 20 px) and the light-mode card shadow; contrast of every badge tone, the tint text and outline buttons is tested in both themes. The landing page keeps its own light palette.
- The Settings title now uses the same size as every other page title (it was 36 px extra-bold).
- Checks: `scripts/ui-check.mjs` over ten pages at 360 and 1440 px in light and dark, 40 of 40 with no sideways scroll and 0 axe violations (WCAG 2.2 AA); new `e2e/shared-pieces.spec.ts` (title size, card radius, no sideways scroll at 360 px); the landing spec is unchanged and passes.
- Presentation only: no database change, no new permission, no new dependency. DESIGN_SYSTEM.md sections 5 and 6 and the tokens table are rewritten; the spec marks Part 4 as built.

### Landing page redesign (Part 1 of the UI redesign) — 06/12/2026
- The home page is rebuilt in the premium design: navy hero with a CSS-drawn laptop dashboard and floating briefing phone, three fact cards, manager and team sections with device screens, the twenty modules in five job groups as accessible tabs (stacked without JavaScript), "start small" panel, three steps, closing call to action and the existing footer and company details. All copy is in `marketing.*` messages.
- New tokens `--sea-glass` and `--navy-deep`; the page pins its own light palette so a saved dark theme does not darken it. Motion is limited to opacity, transform and the counters, and is off under reduced motion.
- New e2e spec `e2e/landing.spec.ts` (no test accounts needed): no sideways scroll at 360 to 1920 px and device sizes, reduced-motion counters, no-JavaScript content, saved dark theme, keyboard use of the module tabs, and axe (WCAG 2.2 AA) at 1440 and 390 px in light and dark.
- Docs: DESIGN_SYSTEM tokens and marketing devices; the spec marks Part 1 as built.
- Final review fixes: switch and pulse animations are finite (WCAG 2.2.2), the laptop menu bar shows File, Edit, View and History, module tab panels are keyboard-focusable, the hero stacks below 1,121 px, a Vitest test guards the pinned light palette against `globals.css`, and the decisions table records the first CSS Module, the Turbopack Tailwind exclusion and the light-palette pin.

### Hotel PMS (Guestline RezLynx): final review fixes — 06/12/2026
- A sync that never finishes now becomes a failed sync, so the 3-hour alert fires. Before, a lost call, an unset function address, a function error before the claim or a killed worker left the job open and the connection showing "Synced". New `private.pms_expire_jobs()` (migration `20261206170000`) closes jobs never claimed within 5 minutes (shown as "RezLynx returned an error") or not finished 15 minutes after the claim ("RezLynx did not reply in time"), unless a good sync has happened since. It runs first in the hourly queue and the alert run.
- Rooms to sell on a practice connection now makes the practice figures again within the new figure, so occupancy cannot pass 100%; saving the connection clears the sent-alert marker (migration `20261206170100`). `pms_sync_test.sql` 13/13 (new T11–T13).
- `pms-sync` (version 2) counts against the claimed window's first day rather than the clock, so a sync that runs past midnight stays consistent.
- Wording: the public note now says Taventra Hub keeps only daily counts from hotel systems, and guest details are read only to count them and are never stored; the RezLynx page says "operator code"; the Little Hotelier summary mentions occupancy, as its list does; outbound categories have their own heading ("What Taventra Hub sends" for payroll, "What Taventra Hub uses from your accounts" for accounting); the SumUp POS logo is described as "SumUp logo".
- Settings → Integrations: a stored failed or partial sync is no longer a live region, so screen readers do not announce it on every visit (`Alert` gains `live={false}`; render test added). Site ID allows 40 characters, as the database does.
- Today: on a property with no hotel figures, the hotel card shows only to people who can set up the hotel system.
- `pnpm typecheck` now covers `supabase/functions/_shared` (the RezLynx library).
- Docs: internal ruling references replaced with their reasons; the three places that hold the endpoint allow-list are named; LAUNCH_REMINDERS lists the vendors with no usage terms seen and the Cloudflare-challenge note; COMPLIANCE 13.1 and 13.5 evidence corrected.

### Hotel PMS (Guestline RezLynx), Task 8: demo, help guide, docs and e2e — 06/12/2026
- Demo: new builder step 24, `private.demo_pms` (migration `20261206160000`): Hotel PMS switched on and a practice connection for Oakmere House with 48 rooms to sell and 14 days of practice figures. If it fails, it is skipped with a warning. The Oakmere demo was not rebuilt; it shows the figures after the owner's next rebuild.
- /demo sandbox (migration `20261206160100`): every new sandbox gets Hotel PMS (trial grant through the normal module switch-on) and practice figures for its hotel; a failure never stops the sandbox. `access_demo_test.sql` checks 1 connection and 14 practice rows.
- Help Centre: new guide "Connect RezLynx" (practice figures, RezLynx details, rooms to sell, Sync now, where the figures appear, failed syncs).
- New e2e spec `e2e/pms.spec.ts`: practice set-up, Sync now and its once-a-minute limit, rooms to sell, and the figures on Today, the rota board and the week plan.
- Fix (Task 6 code, found in the browser check): on phones (under 768 px) the rota board's one-day-at-a-time list did not show the hotel figures line, although the "Practice figures" note above the board did. Each day now shows the line under its heading.
- Browser check in a fresh /demo sandbox at 360 px and 1280 px, light and dark: Settings → Integrations, Sync now, Today, the rota board and the week plan, with 0 axe violations and no sideways scrolling.
- Docs: ARCHITECTURE (§7b sync flow and decisions), DATABASE_SCHEMA (§2f and the migration log), SECURITY (§1ad), COMPLIANCE_CHECKLIST (§13: roles, DPA and sub-processor update before any live hotel), INTEGRATIONS_RESEARCH (§4a RezLynx findings), LAUNCH_REMINDERS (Guestline questions, blocked logo hosts, demo rebuild) and PROGRESS. CLAUDE.md lists `pms_test.sql` and `pms_sync_test.sql`.

### Hotel PMS (Guestline RezLynx), Task 7: public Integrations page — 06/12/2026
- Fix round 1: official logos for Mews and Cloudbeds (press kits), apaleo, Square, Zettle (PayPal mark), SumUp (also SumUp POS), Lightspeed, Zonal and Xero (sources and changes in INTEGRATIONS_RESEARCH.md; usage lines in LAUNCH_REMINDERS §3); a test checks every SVG is inert. Tiles give the logo alt="" (the name is next to it); lettermarks are hidden from screen readers; parent-company marks are named for their owner ("Oracle logo", "PayPal logo"). Wording: the general note says "only the data it needs", and the guest-details sentence shows only for hotel systems; RezLynx in the future tense; no item-data claim for Toast, Tevalis, Zonal or Vita Mojo; Mews certification applies to marketplace listings.
- New public page `/integrations`: tiles grouped as "Hotel systems (PMS)", "Tills (EPOS)", "Accounting" and "Payroll", each a link to `/integrations/<key>` with the logo on a fixed light plate (new token `--logo-plate`), the name and an "In development" or "Planned" badge. RezLynx, Mews, Cloudbeds and Little Hotelier (SiteMinder) are in development; OPERA Cloud, apaleo, eviivo, Newbook, every EPOS and accounting system in INTEGRATIONS_RESEARCH.md and the payroll file export are planned. Nothing says "Available".
- Detail pages (`generateStaticParams`, unknown key → 404): what it will do, what comes into Taventra Hub, where you will see it and what your business needs. Unresearched entries make no API claims ("subject to the supplier's access terms"). Both pages carry the owners' note on logos and names.
- Landing page: an "Integrations" button under the modules list (no Hotel PMS module card). `/legal` and `/integrations` now share one header and footer (`src/components/site/public-shell.tsx`).
- Logos: only Oracle's was reachable (from oracle.com, recorded with Oracle's logo-use wording in INTEGRATIONS_RESEARCH.md); the rest are lettermarks because the sandbox blocked the vendors' sites. LAUNCH_REMINDERS §3 records the permission risk. List and checks in `src/app/integrations/integrations.ts` with Vitest tests. No migration.

### Hotel PMS (Guestline RezLynx), Task 6: figures on Today and the rota — 06/12/2026
- Today: a "Rooms and guests" card for the selected property (module `pms` on and `pms.view`) with arrivals, "Departures today" and "of which still to leave", in house (rooms and guests), occupancy as a whole percent, tomorrow's arrivals and the sync time (London, HH:mm). It shows "Practice figures" for practice data, "Last updated HH:mm" when the figures are more than 3 hours old, "Add rooms to sell to see occupancy" when rooms to sell is missing (a link to Settings → Integrations only with `pms.manage`) and "No figures yet" without figures. The query joins the page's existing parallel load.
- Rota board: each day header gets a read-only line, "In house 54 · Arr 12 · Dep 9 · 72%" (no percentage without rooms to sell), with a full sentence for screen readers and a small "Practice" tag. The rota page loads the week's figures in its existing `Promise.all` and passes them through a new optional board prop `dayHeaderExtras` (server-rendered nodes keyed by date), so `src/modules/rota` never imports `src/modules/pms`. A failed figures read hides the line rather than breaking the board.
- Review fixes (the spec puts the figures where the forecast is entered): the week plan (`/rota/week-plan`, where the forecast is typed) gets a read-only "Hotel figures" card with a row per day (arrivals, departures, in house, occupancy, a visible sync time and the full "Practice figures" label), loaded in the page's existing `Promise.all`; it is a list, so it fits 360 px without sideways scrolling. The board line now gives its sync time (with the date when it was an earlier day) in the screen-reader sentence and tooltip, its "Practice" tag has an icon, and one "Practice figures" note shows above the board when any day shown is practice.
- New `src/modules/pms/format.ts` (`occupancyLabel`, `isStale`, `syncTime`, `figuresByDay`) with Vitest tests, and `renderToStaticMarkup` tests for the card and the line. No migration. Browser and axe checks wait until a business holds a `pms` grant (done in Task 8, in a /demo sandbox).

### Hotel PMS (Guestline RezLynx), Task 5: Settings → Integrations — 06/12/2026
- New page Settings → Integrations (`/app/[orgSlug]/settings/integrations`), shown in the settings menu when the `pms` module is on and the person holds `pms.manage`. A card per property shows the status (synced, partly synced with "Some bookings may be missing (the hotel system sent its maximum).", the fixed RezLynx error wording, or never synced), the last sync as DD/MM/YYYY HH:mm London time, the mode and rooms to sell, with "Use practice figures", "Set up RezLynx", "Sync now", "Disconnect" (confirmed in the page) and a rooms-to-sell form.
- The RezLynx form never reads a password: a live connection shows "Password saved" and "Replace password". A new password needs a two-step sign-in session; without one the shared two-step prompt (`MfaRequired`, now with optional wording) shows in its place. Endpoints come from a fixed list (`rezlynx_gateway` only).
- New module code `src/modules/pms` (schemas with Vitest tests, actions through `runAction()`, queries `getConnections` / `getFigures` using `fetchAll()`). "Wait a minute before syncing again" (hint `pms_rate_limited`) and a clash on the first save (23505, "Someone else just saved this property; refresh and try again") have their own messages. No migration.
- Review fixes: the operator code is limited to 40 characters, as in the database; Save stays off while a password is being replaced in a session without two-step sign-in (it used to keep the old password silently); `pms.manage` now opens Settings, so a role holding only it, and the failed-sync alert link, reach Settings → Integrations.

### Hotel PMS (Guestline RezLynx), Task 4: `pms-sync` Edge Function — 06/12/2026
- New Edge Function `pms-sync` (deployed, version 1, JWT verification off because pg_net sends no token). It takes `{job_id}` only, claims the job through `pms_claim_job` and does nothing (200 `{skipped: true}`) when there is nothing to claim. A claimed job is answered at once and synced in the background: LogIn, a CheckedOut search (departure today), a Resident search and a PreArrival search per window day, then LogOut; LogIn again once on code 7007. 20 seconds per request and 2 minutes in all; replies over 5 MB are refused; only `developers.azure-api.net` endpoints are called. All 14 window days (zero counts included) go to `pms_write_figures`, partial when a search hits its limit; failures go to `pms_fail_job` as auth, timeout or fault. Logs hold the job id, the outcome and counts only.
- The sync logic is a pure `runSync` in `supabase/functions/_shared/rezlynx/run.ts` with 22 Vitest tests. No secret added.

### Hotel PMS (Guestline RezLynx), Task 2: sync queue, practice figures, job claim and failure alerts — 06/12/2026
- Hourly sync (pg_cron `pms-sync` at :05): enabled connections not synced in 55 minutes are queued. Practice properties are filled straight away in SQL with believable, repeatable figures for 14 London days (Friday and Saturday peaks around 90%, other nights around 65%, within rooms to sell, or 60 rooms when unknown, with occupancy left empty). Live properties get a single-use job and a call to the `pms-sync` Edge Function (coming in Task 4) with only the job id.
- `pms_claim_job`, `pms_write_figures` and `pms_fail_job` are callable by the service role only (in `public` so the Edge Function can reach them). A job can be claimed once, within 5 minutes, while its connection is still enabled and live; disconnecting removes its jobs. The claim is the only place the password is decrypted; it is never logged.
- Failures set the status to error with a fixed code (auth, timeout, fault). After 3 hours without a good sync each `pms.manage` holder gets one notification (kind `pms_sync_failed`, link to Settings → Integrations; cron `pms-alerts` at :20), not repeated until the next good sync. Sync now queues the sync and is still limited to once a minute ("Wait a minute before syncing again").
- Retention (cron `pms-purge` at 04:33): sync log 30 days, daily figures 400 days, jobs 2 days. Migrations `20261206150000`–`20261206150200`; new suite `pms_sync_test.sql` 10/10.
- Review fix: a live sync now replaces the whole 14-day window. A day the sync leaves out (for example a day with no bookings) loses its old figures, rather than showing stale counts under a fresh sync time. Migration `20261206150300`.

### Hotel PMS (Guestline RezLynx), Task 1: module, permissions, tables and settings functions — 06/12/2026
- New optional module `pms` ("Hotel PMS", management, not limited by department) and permissions `pms.manage` (Owner, Admin and General Manager templates) and `pms.view` (only templates holding `pms.manage` or `rota.manage`: Owner, Admin, General Manager, Manager, Department Manager, Duty Manager and Head Chef; spec §6: manager templates get `pms.view`). Existing system roles follow their templates. Migration `20261206140000` first gave `pms.view` to every template holding `rota.view`; `20261206140400` removes it from Team member, Supervisor and HR & Payroll templates and their system roles. No business has it granted or switched on.
- Tables: `pms_connections` (one per property; no password column) and `pms_daily_figures` (daily counts only), readable with `pms.manage` / `pms.view` at reachable properties with the module on, and never written directly. `private.pms_endpoints` (allow-list, starting with the documented RezLynx gateway) and `private.pms_credentials` (password encrypted with `pgp_sym_encrypt` under the new Vault secret `pms_credential_key`, read only by `private.pms_key()`).
- Functions: `pms_save_connection` (a new password needs a two-step sign-in), `pms_set_rooms` (1–5,000 or empty), `pms_disconnect` (removes the connection, its credentials and figures from London today on; past figures stay) and `pms_request_sync` (rights and once a minute only; the sync queue comes in Task 2). Migrations `20261206140000`–`20261206140400`; new suite `pms_test.sql` 10/10.

### Oakmere demo: Events function sheets; all modules on the landing page — 06/12/2026 (owner request)
- Showcase demo: new builder step 23 (it runs after step 21 and before step 22), `private.demo_event_sheets` (with helper `private.demo_ev_sheet_write`), adds four extra booking fields (Cake, Wine pairing, Entertainment, Arrival and parking) with 12 answers across five events, three templates (Wedding package, Corporate day delegate, Afternoon tea) with priced and unpriced lines and starting answers, a new confirmed "Calder Engineering away day" built from a template by a Duty Manager (a sheet writer), seven lines added by sheet writers (Duty Manager, Sous Chef, Brasserie Supervisor) with every priced line left as the manager set it, six readers (five departments and the Restaurant Manager by name), three newly issued versions that show "Extra details", and three share records (one email, two PDF). All through the `ev_*` and `log_export` functions, acting as the fictional people. Fictional data only; no health details in the answers. Migration `20261206120100`.
- Showcase demo: the Owner role of the Oakmere demo business now holds every permission in the catalogue (53/53): it is given every remaining permission, such as `events.menu`, through `private.demo_owner_all_permissions`, run inside the builder so it survives rebuilds. Owner decision: allergen permissions on Owner roles are for the demo only; the Owner role template and other businesses' roles are unchanged. The builder already granted `allergens.manage` and `allergens.approve` to the demo Owner before this change. Migration `20261206120000`.
- Demo rebuilt once (06/12/2026, owner request). A fictional "Oakmere wedding menu" PDF was then uploaded through the app as the demo login and the wedding sheet issued again (version 4, recording "Menu (version 1)"). The menu has to be uploaded again after each rebuild (docs/PROGRESS.md §4).
- Showcase demo (review fix): step 23 can no longer abort a rebuild. The builder now calls it inside its own block, so if the events data it relies on has changed (an event renamed, the Library room or a department removed) the step is skipped with a warning ("demo step 23 skipped: …"), its partial changes are undone and the rest of the rebuild carries on. A missing department is now left out of the sheet readers instead of being passed as an empty id. The Owner permissions step still stops the rebuild if the Owner role is missing. Proved in rolled-back dry runs only; the live demo was not rebuilt again. Migration `20261206130000`.
- Landing page: the modules list now also shows Equipment and maintenance, Audits and inspections, Stock, Events and function sheets, and Assistant (owner request), with plain descriptions of what each does.

### Events sheet fields and templates, minor fixes round 1 — 06/12/2026 (owner: fix every review finding)
- Events list: people with "Attach event menus" (`events.menu`) but not "Write function sheets" now see enquiries, provisional bookings and the Enquiries, Past and Cancelled views, as sheet writers do (they attach menus to provisional bookings), with wording for their view. Status controls, prices and organiser details stay with managers.
- Database: issued function sheets (with their dietary needs and extra details) of cancelled or reopened events are now read only by events managers and sheet writers. Correction to the previous entry: opening `ev_events` to `events.menu` holders had also let a role with `events.menu` but neither `events.manage` nor `events.sheets` (a custom menu-only role) read those issued sheets; the Head Chef template holds manage and sheets, so Head Chefs were never limited by this change and keep seeing them. Readers and view-only members are unchanged. Menu holders can read the rooms at their properties, so the room shows on the event page. Migrations `20261206110000`–`20261206110200`.
- Menu card: after "Keep it" focus returns to that version's Withdraw button, and after a withdrawal (or a failed one) to the result message; a network failure no longer leaves the question busy.
- Tests: `events_sheets_test.sql` is split so each file can be run whole: T01–T17 stay (17/17, now also telling two "Bar" departments apart by id) and the menu and hardening tests move to `events_sheets_menus_test.sql` (9/9: Owners hold no allergen manage/approve permission outside demo businesses, readers lose the sheet when an event is reopened, menu holders read rooms, T26 issued sheets of reopened and cancelled events).

### Events sheet fields and templates, minor fixes — 06/12/2026 (owner: "Fix all small issues noted along and after the report.")
- Database: the Owner role and every existing Owner role now hold `events.menu` (no allergen permissions change). A role holding only `events.menu` can now open the events at its properties, enquiries and provisional bookings included, so it can attach menus to them. The sheet, answers, template, menu and reader functions check permission, lock the event, then check again; `ev_save_field_values` checks before locking. Bad quantity or price strings and non-text template answers get readable messages; a JSON null starting answer is dropped. The sheet line position constraint is `initially immediate` again for other writers. `log_export` checks a sheet version in two explicit steps. Reader options say whether Events is open to each person and give their department ids. Migrations `20261206100000`–`20261206100700`; `events_sheets_test.sql` 25/25.
- Note on step 1 (not new): because supervisors and duty managers were given `events.sheets`, they see enquiries and provisional events at their properties, not only confirmed ones, and so do the Assistant's answers built from their records.
- Booking and template screens: an unknown or archived template gets "This template is no longer available", an existing "(copy)" gets its own message, unreadable answers get their own message, and when both the answers and the template fail after a booking is saved, both are named. Answers that could not be loaded are not shown as empty (a warning appears and saving leaves them alone). A closed booking's edit page no longer reads its fields and answers. An archived template opened by its link says it is no longer used. Duplicate and archive in Events settings no longer show a "Saved" notice. The template editor's answers, lines and Save stay disabled until the page has loaded, as the extra details already did. The new-booking template choice follows the event type the browser restored after going back.
- Function sheet editor: a sheet writer who clears a priced line's description is told it needs one (instead of a database refusal).
- Readers: people Events is closed to are shown as unavailable with the reason (an existing choice can still be removed); the department filter matches by id; the disabled Save is linked to the limits text; the 20/50 limits come from shared constants.
- Sharing: a press waits at most 3 seconds for the record and ignores a second press meanwhile; the email and PDF hints are shown under the buttons. The email wording is typed against the message keys.
- Menus: withdrawing asks in the page (no browser confirm box), each version's Open and Withdraw buttons have their own accessible names, the card stops offering upload at 20 versions or on a closed event (checked before uploading too), and a refusal shows the reason without "Try again". The issued sheet's menu line (file name, version and allergen note) now prints. `SubmitButton`'s `disabled` no longer switches off its pending guard.
- Tests: action-level tests for the events actions (answers, templates, menu permissions and signed links), readers picker, template editor, share timeout and menu card. Help guide, compliance checklist 11.6 (orphan menu files) and the database schema log updated.

### Events sheet fields and templates, final review fixes — 06/12/2026
- Extra details are disabled, with a short "getting ready" note, until the page has loaded, so nothing typed before JavaScript runs can be silently lost (owner ruling: the section may need JavaScript). Applies to the booking form and the function sheet editor. Comments on the booking form and template picker corrected.
- Saving a function sheet for a business with no extra fields no longer fails after the lines are saved ("Please check the details and try again."): a form with no extra details section has nothing to save. New pure helper `postedAnswers()` with Vitest tests.
- The extra details hint now says not to put the organiser's personal details or guests' health information there. Compliance checklist 11.2 names who receives dietary data (sheet writers and readers, not only managers); 11.7 evidence corrected.
- The restore button in Events settings > Extra fields is announced as "Use again: <name>", so its accessible name starts with its visible text (WCAG 2.5.3).
- A sheet reader's back link on the function sheet goes to the events list (the event page sent them straight back to the sheet).
- "Email sheet" wording now comes from the en-GB messages (`events.share.mail`); the note is unchanged.
- Choosing sheet readers no longer notifies new readers while the event is reopened (enquiry or provisional), when they could not open the sheet; the permission check now runs before the event row is locked. Migration `20261206090000`; `events_sheets_test.sql` 21/21 (T16 extended).

### Events sheet fields and templates, step 12 — 05/12/2026
- The issued function sheet shows an "Extra details" block (the booking's extra fields as frozen when issued) after the team notes, for readers and writers, and it prints with the sheet; older sheets without extra details look as before. Render tests cover both cases.
- Help guide "Plan an event" now covers extra fields, templates, sheet writers, readers, emailing and printing, and attaching the menu. New end-to-end spec `e2e/events-sheets.spec.ts` (needs the E2E test accounts; not run in this environment). Decisions recorded in docs/ARCHITECTURE.md and docs/COMPLIANCE_CHECKLIST.md 11.7. No migration.

### Events sheet fields and templates, step 11 — 05/12/2026
- Event page "Menu" card: the Head Chef (or an events manager) uploads a PDF, JPEG, PNG or WebP menu of up to 10 MB (checked in the browser first, and again by the database), replaces it with a new version, opens any version in a new tab through a 300-second signed link, and withdraws a version after confirming. Older and withdrawn versions sit under "Older versions". The issued sheet links to the menu version recorded when it was issued; if that version has since been withdrawn, people without a sheet or menu role see "Menu withdrawn" instead. A fixed note says the menu is for information and allergen information comes from the kitchen's allergen records. If the upload works but saving fails, the person is told nothing was saved.

### Events sheet fields and templates, step 10 — 05/12/2026 (owner: "the Head chef can attach the menu for that event and save it in the event page with the function sheet")
- Database and storage for event menus: new permission `events.menu` ("Attach event menus") for the Head Chef role (anyone with `events.manage` can attach menus too). A menu is a PDF, JPEG, PNG or WebP file of up to 10 MB in a new private bucket, `event-menus`, under the business's and event's folder; files open only through signed links. Each upload adds a new version (up to 20 per event); versions are never changed and can be withdrawn by the person who uploaded them or an events manager (hidden from the team, kept for the record). Uploading or withdrawing marks the sheet "changed since issued". Sheet writers and managers see every version; the team and sheet readers see current versions once the event is confirmed. The issued sheet records which menu version was current. Uploads and withdrawals go in the audit log. The screens arrive in the next step. Migrations `20261205210000`, `20261205210100`; `events_sheets_test.sql` 21/21.

### Events sheet fields and templates, step 9 — 05/12/2026
- Sheet writers and managers get "Email sheet" (opens their email app with a short note and a link: no dietary details, prices or extra answers, no recipient) and "Print or save as PDF" on the issued sheet; each press is recorded first and never blocked if recording fails. The event page has a "Who can read the sheet" card (department tick list, people search by department, up to 20 departments and 50 people). Events shows in the menu for every member where the module is on; people with no events permission see "Function sheets shared with you", read-only, from the issued version only.

### Events sheet fields and templates, step 8 — 05/12/2026 (owner: "assign people from relevant departments to read-only function sheet")
- Database for read-only sheet readers: a sheet writer or events manager can pick departments (everyone assigned to them at the event's property, people who join later included) and named people who work at the property, up to 20 departments and 50 people. Readers see only the event's issued sheet, once it is confirmed, and only while Events is open to them; never the working sheet, prices, dietary rows, organiser details, field answers or other events. Readers are notified when the sheet is issued or updated, and when they are added to an already-issued sheet. Everyone who could see confirmed events before still can.
- Share audit: each "Email sheet" or "Print or save as PDF" press can be recorded (who, which event and version, email or PDF; never the contents) through `log_export` kind `event_sheet`. The screens arrive in the next step. Migrations `20261205208000`, `20261205208100`; `events_sheets_test.sql` 17/17.

### Events sheet fields and templates, step 3 — 05/12/2026
- Sheet writers can now save function sheets: lines keep their ids, writers never see or change prices (new lines from them have none), and lines with a price are locked for them (no removing, no quantity change). A stale save is refused with "Reload it and try again." New database functions to read the sheet lines without prices for writers, and to apply a template to an event (lines with their prices, plus any empty answers). Issued sheets now carry the extra fields as they were at issue. Template answers to real fields over 500 characters are refused instead of dropped. Migrations `20261205203000`–`20261205203400`; `events_sheets_test.sql` 12/12.
- Review fix: an invalid line (or a broken template line) is now refused with a plain message before it reaches the database, and database check errors on sheet lines no longer include the row, so a sheet writer can never see a price in an error. Migration `20261205203500`.

### Events sheet fields and templates, step 2 — 05/12/2026
- Database functions to add, rename, reorder and retire extra sheet fields (up to 50), save answers to them (sheet writers included; only real changes mark the sheet as changed), and save and list sheet templates (up to 50; writers see names and line counts only, never prices). Migration `20261205202000`; `events_sheets_test.sql` 7/7.

### Events sheet fields and templates, step 1 — 05/12/2026
- New permission `events.sheets` ("Write function sheets") for team leads who write function sheets without being events managers. Given to every role that holds `events.manage`, plus Duty Manager and Supervisor; owners can change it in Roles. Events now also shows in the menu for it.
- New tables `ev_fields`, `ev_event_field_values` and `ev_sheet_templates` (read-only for signed-in users; writes come with the next steps) and read rules: sheet writers see every event at their properties, with its tasks and dietary needs, but not organiser details or prices; templates are for managers only. Migrations `20261205201000`–`20261205201300`; `events_sheets_test.sql` 4/4.

### Speed and sign-in warning — 05/12/2026 (owner: "fix the speed as the pages are loading very slow (all of them)")
- **Cause:** the module plans access rule (earlier today) made the module check inside almost every table's security rule about five times slower, because those helper functions were planned again on every call. The Action Centre runs it about 40 times a load, so the dashboard, Today, SOPs and approvals waited on it, and under heavy testing the small database hit its 8-second limit.
- **Fix:** the five module-check functions are now PL/pgSQL with the same rules word for word, so their plans are reused: 2.7 ms → 0.3 ms a call; the Action Centre for the demo manager about 400 ms → 150 ms. Migration `20261205170000_module_checks_plpgsql`; `module_check_speed_test.sql` 6/6 (the rules were checked before and after the change).
- **Sign-in warning:** the server log warned "Using the user object as returned from supabase.auth.getSession() … could be insecure". It came from the two-step sign-in check (`getMfaLevel`), which read "has an authenticator app" from the cookie's copy of the user. It now uses the verified session claim for the current level and asks the Auth server (`getUser`) for authenticator apps; this one call is made only where the "two-step sign-in needed" card shows (HR and pay pages before verifying). The Security page reads the level from the verified token and no longer asks twice. Vitest `src/core/mfa-level.test.ts`.

### Module plans — 05/12/2026 (owner: "Yes, go ahead with A")
- **Modules by contract:** a module is usable only when the platform admin has granted it (a plan of modules or an extra module, with start and optional end dates and a note) and the business has switched it on. No online payments. Every existing business and demo kept all its modules (one launch grant per module); new businesses start with no modules until their plan is granted.
- **Admin:** the business page has a "Plan and modules" section (grant or change the plan, add extra or trial modules, end grants, history); a new **Plans** page edits which modules each plan includes. The old per-business module switch is gone.
- **Settings → Modules:** a "Your plan" card; modules not granted show "Not in your plan" with no switch. A new **Departments** tab chooses which modules each department uses (Staff Management, Rota, Time & Attendance and HR & Pay are never limited); people see the modules of any department they work in, and managers who see all departments see everything.
- **Database:** migrations `20261205140000`–`20261205143000` (plans, `department_modules`, launch grants, the access rule in `module_enabled` / `module_member` / `rls_module_orgs`, grant functions). Notifications skip people who cannot open the module. `module_plans_test.sql` 15/15; the other SQL suites' fixtures now grant modules first.
- **Review fixes:** a plan change dated in the future keeps the current plan until it starts; a plan change cannot leave HR & Pay (or Time & Attendance) without the module it needs; a module stops counting as granted when its dependency's grant ends; a business can switch a module off when its dependants are no longer granted; extending a demo extends its trial grants; new visitor demos start with their business type's modules again. Admin: grants that start later are listed under "Starting later" with a Cancel button. Departments page: a department limited to modules that are all switched off now says so instead of "All modules". Migration `20261205150000_module_plans_review_fixes`; `module_plans_fixes_test.sql` 6/6.
- **Smaller fixes:** ending a grant on the admin business page now shows "Grant ended."; an Action Centre item given to someone who cannot open its module no longer notifies them; only people who manage modules see the business's plan and granted modules (plans themselves are admin-only); a placement at an archived property no longer limits someone's department modules; a grant dated to start later is switched on when it starts (hourly check); the setup checklist asks a business with no plan to agree one instead of showing a step it cannot finish; "Apply to every same-named department" is all or nothing; the e2e grant helper reloads between attempts and fails clearly without `E2E_PLATFORM_ADMIN`. Migrations `20261205160000_module_plans_minor_fixes`, `20261205161000_switch_on_started_grants_order`; `module_plans_minors_test.sql` 6/6.
- **Local testing:** the security header that upgrades http requests to https is left out only when the production build is served over plain http on `localhost`/`127.0.0.1`, so local checks and e2e tests no longer fail on `https://localhost` requests. Every other address, including Vercel, keeps it.
- **Fix (live since 04/12/2026):** submitting a shift handover without a department or notes, or creating an invitation without a property, failed with "Something went wrong". The app left those arguments out, and the database functions (`create_handover`, `create_invitation`) have no defaults for them, so no function matched. The app now always sends them, as `null` when empty, and the generated types mark them as required, so the compiler catches a repeat. Found by the Action Centre e2e spec. No migration.
- **e2e:** the issue-report steps in `phase2`, `stage-c` and `stage-d` pick the "Maintenance" category inside the page, because the Maintenance module's menu link now shares the name.
- **Tests:** e2e `module-plans.spec.ts`; specs that create a workspace grant modules through the admin page (`e2e/support/grant-modules.ts`, needs `E2E_PLATFORM_ADMIN=1`). Help guide "Set up your properties, departments and modules" updated.

### Engineering environment fixes — 05/12/2026 (owner: "Go ahead with all 5 fixes")
- **CI on every push:** `.github/workflows/ci.yml` now also runs on pushes to `claude/fb-hub-product-spec-21oa66` (the default branch). Before, CI only ran on pull requests and `main`, so it had never run.
- **Dependency advisory:** pnpm override `archiver-utils>glob` → 14.0.6 (patched for GHSA-c6wh-w8c3-cv3g). Excel export was checked after the change. The same advisory remains on `exceljs>unzipper>fstream>rimraf>glob`: rimraf 2 uses glob's old callback API, so it cannot be overridden safely, and the app never passes user input to it.
- **Security header:** removed `bluetooth=()` from `Permissions-Policy`; browsers do not recognise it and logged a console warning.
- **Claude Code project settings:** new `.claude/settings.json`. It allows read-only git, check and docs commands, and blocks deploying, changing Vercel settings, force pushes and reading `.env` files.
- **Node version:** Vercel builds already use Node 22, because `engines` in `package.json` overrides the project setting (26.x). Changing the dashboard setting to 22.x would remove the build warning; only the owner can do this.

### Legal pages inside the product — 05/12/2026 · Phase 8E follow-up (owner: "Yes, build points 1–5 now")
- **Company details on every public page:** a shared footer (`src/components/legal/public-footer.tsx`) with the company details and the main legal links. It appears on sign-in, sign-up, forgotten and reset password, request access, the demo page, the Help Centre and invitation pages.
- **Terms when creating a workspace:** a required box: "I agree to the terms of service, the data processing agreement and the acceptable use policy on behalf of the business". Each document is linked. The date and version (1.0) are recorded for the business.
- **First visit for everyone else:** a one-time page, `/account/terms`, asks people to accept the acceptable use policy before they use a workspace. It links to the privacy notice and gives a short summary. Demo visitors are not asked. Raising `LEGAL_VERSION` (`src/legal/version.ts`) asks everyone again.
- **Database:** new `legal_acceptances` table and `accept_legal_documents()` (migration `20261205101815_p8e_legal_acceptances`):
  - People see only their own acceptances; business managers (`org.manage`) see the business's.
  - Only managers can accept for a business.
  - Nobody can change or delete a row.
  - `legal_acceptances_test.sql` 8/8; catalogue 8/8; table grants 3/3.
- **Request access:** a line under the button says what the details are used for and links to the privacy notice.
- **Inside the app:**
  - "Legal and privacy" links on the More and My profile pages, and in the desktop account menu.
  - A link to the AI assistant notice on the Assistant pages.
  - The clock-in location note now points to the employer's staff privacy notice.
  - A card in Settings → People offers the staff privacy notice template.
- **Checks:**
  - 252/252 unit tests pass; typecheck, lint and build are clean.
  - In a browser: every new screen shows, the acceptance page works (error if the box is not ticked, then back to the workspace), and 0 axe violations on desktop and phone (dark).
  - The end-to-end specs now tick the terms box and accept the acceptable use policy on a first visit. They were not run here, because the test accounts are not available in this session.

### Legal pages on the website — 05/12/2026 · Phase 8E follow-up (owner: "Yes, add these pages to the website in the footer and only on the landing page")
- **New public pages:** `/legal` (index) and 13 pages at `/legal/<slug>`:
  - company information;
  - website terms;
  - terms of service;
  - pilot terms;
  - acceptable use;
  - privacy notice;
  - staff privacy notice template;
  - cookies;
  - data processing agreement;
  - sub-processors;
  - AI assistant notice;
  - accessibility statement;
  - complaints.

  They are rendered from `docs/legal/drafts/*.md`; the drafting notes are never shown.
- **Landing page footer:** links to the legal pages, plus the company details. These are Tanzfinity LTD, registered in England and Wales, registered office Inglewood, Llanwddyn, SY10 0LX, United Kingdom; not registered for VAT. Email, telephone, company number and ICO registration show "to be added before launch" (LAUNCH_REMINDERS §1a).
- **Liability caps** (owner asked for them to be set):
  - Terms: the greater of £5,000 and 12 months' fees.
  - Pilot: £2,500 in total.
  - Website: £100.

  Death or injury caused by negligence and fraud are never limited.
- **Sign-in:** new "Keep me signed in" choice. The sign-in cookie now ends when the browser closes, or lasts 30 days (renewed while used) when ticked; it was 400 days. Closing the rota stats panel now deletes its stored setting.
- **Checks:** a new test checks every page is ready to publish (no drafting notes, no unfilled placeholders, links to pages that exist); 249/249 unit tests pass. All 14 pages: 0 axe violations and no sideways scrolling on desktop and phone.

### Legal drafts — 05/12/2026 · Phase 8E (owner: "do a very deep research for the legal drafts … show me everything and after I approve it we will add it to the website")
Drafts only: nothing is published or in force, and none of this is legal advice. Index: `docs/legal/README.md`.
- **Research:**
  - Six research notes, plus two rounds of checking on primary sources (legislation.gov.uk, ico.org.uk and the vendors' own pages).
  - Report: `docs/legal/reports/UK legal pages for Taventra Hub.md`.
- **13 drafts in `docs/legal/drafts/`:**
  - company information;
  - website terms of use;
  - terms of service;
  - pilot terms;
  - acceptable use policy;
  - privacy notice;
  - staff privacy notice template;
  - cookie notice;
  - data processing agreement;
  - sub-processors;
  - AI assistant notice;
  - accessibility statement;
  - complaints.

  Each has placeholders for company details and closing drafting notes with [V]/[S]/[A] evidence and open points for a solicitor.
- **Main findings:**
  - Vercel's data processing agreement covers only its Pro and Enterprise plans, so Hobby must not hold real customer data.
  - The PECR cookie exceptions apply from 05/02/2026, so no banner is needed today, but the 400-day sign-in cookie needs a decision.
  - Privacy notices must now state the right to complain to the controller (from 19/06/2026).
  - The regulator is the Information Commission from 30/09/2026, with its office in Manchester.
  - The ICO fee is £52 / £78 / £3,763.
- **Records:** COMPLIANCE_CHECKLIST 1.2, 1.3, 1.4, 1.13, 1.14, 7.3 and 12.2 are updated. The session's network allowlist now includes the ICO, Supabase, Vercel and other official legal sites (owner approved the prompt).

### Help guides and test scripts — 05/12/2026 · Phase 8D (owner: "I approve 8C, go ahead with 8D") — approved by the owner 05/12/2026 ("I approve 8D but we will definitely come back to this one")
- **Help Centre (`/help`):** 19 new step-by-step guides, 22 in all, with 42 new screenshots from the demo business (fictional people; nothing saved to the demo while taking them).
  - **Getting started:** turn on two-step sign-in.
  - **Setting up your business:** set up properties, departments and modules; invite your team.
  - **Every day:** use Today and the Action Centre; set tasks and write shift handovers; report an issue on your phone.
  - **Rota and time:** record and approve leave; set up clocking and approve timesheets.
  - **People:** staff profiles and onboarding.
  - **Food safety and allergens:** record temperatures, cleaning and deliveries; get records ready for an inspection; approve a dish's allergen information.
  - **Reports:** read your reports.
  - **New "More modules" section:** report and fix a fault; run an audit; count your stock; plan an event; ask the assistant.
  - **For team members:** see your shifts and ask for leave.
- Guides say plainly that Taventra Hub keeps records and does not guarantee food safety, allergen accuracy or compliance.
- New unit test `src/help/guides.test.ts` checks every guide has its wording, its screenshots exist, and every numbered marker in the text matches one on its screenshot (and the reverse).
- `scripts/help-screenshots.mjs`: 42 new shots. `HELP_KEEP_GOING=1` reports every failing shot in one run. A shot now also runs the shots it builds on when asked for on its own.
- All 23 Help Centre pages: 0 axe violations and no sideways scrolling (desktop light, phone 360 px dark).
- **User acceptance test scripts:** `docs/UAT_TEST_SCRIPTS.md`, 128 tests in 19 areas for pilot testers, each with the role, device, steps, expected result, and result and notes columns. Also covers how to report a fault, known gaps, what is not in scope, and a sign-off table.

### Mobile and accessibility — 05/12/2026 · Phase 8C (owner: "Go ahead with 8C now") — approved by the owner 05/12/2026 ("I approve 8C, go ahead with 8D")
An automated accessibility review, not a full WCAG audit. Details and limits: DESIGN_SYSTEM.md §8.1.
- **Scanned** with axe-core (WCAG 2.2 AA rules): 65 pages × desktop and phone × light and dark, about 20 detail pages and open states, and every app page at 320 px. Keyboard checks for the skip link, visible focus, rota dialogs and the rota cell menu.
- **Fixed:**
  - colour contrast on 25 pages: warning, info and accent tokens in light mode, primary in dark mode, and a new `danger-foreground` for the destructive button;
  - wide tables can be scrolled by keyboard: new `TableScroll` component, used for 23 tables;
  - rota tool links at least 24 px tall;
  - the rota "Show" switch fits a 320 px screen.
- **Result:** 0 automated violations, no sideways scrolling. Manual screen reader testing is still needed (LAUNCH_REMINDERS.md).
- Dev dependency: `axe-core` 4.10.3 (free, MPL-2.0), used only for the scan.

### Security and performance — 04–05/12/2026 · Phase 8B review (owner: "Yes go ahead with 8B") — approved by the owner 05/12/2026 ("Yes I approve it for now but we will come back later to 8B")
An internal review of the whole product, not a penetration test. Details, findings and accepted risks: SECURITY.md §1ab.
- **Database:**
  - New automatic test `catalogue_test.sql` (8/8) checks every table, policy, privileged function and storage bucket, so new ones are covered automatically. It checks:
    - RLS is on;
    - there are policies;
    - nothing is open to signed-out visitors except the 4 intended functions;
    - privileged functions have fixed search paths and check who is calling;
    - foreign keys have indexes;
    - no bucket is public.
  - RLS turned on for six internal tables that had it off (`p8b_private_tables_rls`).
  - Indexes added for 172 foreign keys that had none (`p8b_foreign_key_indexes`).
  - `food_safety_test.sql` updated for the per-period Action Centre lines added on 04/12. The product was right and the test was out of date; it passes 12/12 again.
  - All 43 database test suites pass (05/12/2026).
- **Browser security headers:**
  - production pages upgrade any plain-http request to https;
  - the browser features a page may use are tightened: camera and location for this site only; microphone, payment, USB, serial and Bluetooth off;
  - pages are isolated from windows opened by other sites.
- **Speed:**
  - The Action Centre loads the owner and snooze controls only when they are opened. Its page went from about 773 KB to 404 KB, and from about 10 s to 3 s measured from the sandbox.
  - Every page sends only the text its interactive parts need, so pages are 10–17% smaller.
  - Open handover issues are counted for the current property in the database.
- **1,000-row limit:** these lists now read past 1,000 rows:
  - the Action Centre;
  - people and memberships, and team assignments;
  - availability;
  - certificates and skills;
  - rota tags;
  - allergen ingredients and dishes.
- **Checked with no change needed:**
  - every server action (sign-in, business, module, permission and input checks);
  - public pages and functions, and their limits;
  - redirects;
  - storage rules;
  - the full git history for secrets;
  - library advisories: 1 moderate, in a part of `glob` the app never runs.
- **Done at the owner's request (05/12/2026: "You can do this for me"):**
  - **Spam check on Request access, with no outside service.** While the person types, the page quietly does about a second of work that the database verifies. A request is refused if the check is missing, wrong, too fast (under 3 seconds), over 2 hours old or used twice. There is no puzzle to solve. The form needs JavaScript and says so if the check cannot run. Migration `p8b_request_access_challenge`; test `access_challenge_test.sql` 9/9.
  - **Scripts need a fresh random nonce on every page**, so injected scripts are blocked. Every page is now rendered per request.
- **Left to the owner** (LAUNCH_REMINDERS):
  - leaked-password protection and the `pg_net` schema (Supabase settings);
  - a paid penetration test.

### Added — 04/12/2026 · Phase 8A Assistant: AI Stages F–G without live AI (owner: "Start Phase 8 and lets do everything except the live AI calls") — approved by the owner 04/12/2026 ("I approve 8A but we will come back later to it")
- New module **Assistant** (switch on in Settings → Modules), under Knowledge in the menu, with four tabs: Ask about SOPs, Manager Copilot, Log and Settings.
- **Practice mode (the default, free):** answers are put together from the business's own records with no AI service, and nothing leaves Taventra Hub. Live AI answers are written and wired in but **switched off**: they need an AI account, a key the owner adds in Vercel, and the business switching to AI answers. Until then the AI choice in Settings is greyed out and the server refuses it.
- **Ask about SOPs** (`assistant.ask`, given to roles that complete checklists): searches the business's **published** SOPs and shows the best-matching section with a link to the SOP. If no SOP answers it, it says so and never guesses.
- **Allergy questions are never answered**: a question asking whether a dish or food is safe or suitable for someone with an allergy gets a fixed reply sending the person to the approved allergen information and the chef or manager on duty. These are stopped before any search or AI call and logged as "Allergy question".
- **Manager Copilot** (`assistant.copilot`, given to roles that see reports): answers about today at the chosen property from records the person can already see: the Action Centre (most urgent first), their open tasks, events in the next 7 days, stock at or below the reorder level and today's shifts. Never reads HR & Pay data.
- **Automation levels** (Settings, `assistant.manage`): *Suggest only* (no task suggestions), *Draft tasks for approval* (the default: follow-up tasks for the most urgent items, created only when a person clicks Create task) and *Create routine tasks* (follow-up tasks are created and given to the person who asked, skipping ones already open). The Copilot never changes any other record.
- **Monthly limit** of AI answers (default 300, 0 turns AI answers off); practice answers are free and not counted. Changes to settings go in the audit log.
- **Log:** everyone sees their own questions; assistant managers see the whole business's. Questions are kept for 90 days, then deleted every night.
- Demo builder step 22 turns the assistant on in practice mode (also added on its own to the live demo on 04/12/2026; no full rebuild).
- Migrations `p8a_assistant`, `p8a_assistant_audit_fix`, `p8a_demo_assistant`; test `assistant_test.sql` 12/12; unit tests for the allergy check, topics and SOP excerpts.

### Added — 04/12/2026 · Phase 7D Events and banqueting (owner: "I approve 7C for now and we will come back later to it before launch. Start 7D now") — approved by the owner 04/12/2026 ("I approve 7D for now but we will come back to it later before launch"); showcase demo fully rebuilt
- New module **Events** (switch on in Settings → Modules) for weddings, private dining, parties, meetings, conferences, funerals and Christmas parties.
- **Rooms** per property with seated and standing capacity and notes; archived, never deleted. Two provisional or confirmed events cannot overlap in the same room (the booking is refused, naming the clash).
- **Bookings**: name, type, room, start and finish (up to 7 days), expected guests, layout, final numbers due date, coordinator and notes for the team. **Organiser details and money** (contact, company, phone, email, quoted total, deposit, deposit due and paid, sales notes) are in a separate record only events managers can read.
- **Status**: enquiry → provisional → confirmed → completed, or cancelled with a reason (open tasks close with it); a cancelled event can be reopened as an enquiry. The team (`events.view`) only sees confirmed and completed events; enquiries and provisional bookings stay with managers. The coordinator is told when an event is confirmed or cancelled.
- **Function sheets**: managers keep a working sheet of timed lines by section (timings, food, drinks, room and set-up, equipment, staffing, other) with quantities and prices, and a list of dietary needs by table or seat with the allergens to avoid. **Issuing** freezes a numbered version for the team, without prices; issued versions are never changed, a new version needs a note of what changed, and the coordinator and task owners are told. The event shows when the booking or working sheet has changed since the last version. Sheets print cleanly.
- The dietary list says plainly that it does **not** confirm a dish is safe for a guest with an allergy, and asks for a table or seat rather than a guest's name.
- **Event tasks** with an owner and due date; owners are told, see them under Events → My tasks and mark them done.
- **Action Centre**: final numbers due within 3 days (or overdue), confirmed events in the next 7 days whose function sheet is not issued or has changed, and my event tasks due within 2 days or overdue.
- **Reports**: an Events card (events managers) with events booked, enquiries, cancellations, guests and quoted value by property, and counts by type.
- Demo builder step 21 adds four rooms and eight fictional events (a wedding with two issued sheet versions, a Christmas lunch with overdue final numbers, a board meeting tomorrow, a provisional party, an enquiry, a completed dinner, a cancelled booking and a Brasserie private dining event). This step was also added on its own to the live demo on 04/12/2026 so the pages could be checked in a browser (no full rebuild).
- Migrations `p7d_event_tables`, `p7d_event_functions`, `p7d_event_action_centre`, `p7d_report_events`, `p7d_demo_events`; test `events_test.sql` 12/12.

### Added — 04/12/2026 · Phase 7C Stock, basic (owner: "I am approving 7B but we will come back to it later" and move to 7C)
- New module **Stock** (switch on in Settings → Modules). Basic stock control per property, **not linked to a till**: sales are not taken off automatically, so figures are only as good as the deliveries, waste and counts recorded.
- **Items**: name, category (food, soft drinks, alcohol, cleaning, packaging, other), the unit you count in, where it is kept, supplier and product code, cost per unit, reorder level, par level and opening stock. Each item has its full history (opening stock, deliveries, waste, counts, adjustments) with who and when; items are archived, never deleted. Stock value and "to reorder" totals per property.
- **Costs are for stock managers only**: other staff see quantities but never costs or values (column grants hide the cost columns; managers read them through `st_item_costs`).
- **Waste**: anyone who counts stock records waste with a reason (out of date, spoiled, damaged, over-production, returned by a guest, other — a note is needed for Other).
- **Deliveries**: book in a delivery with the supplier, delivery note number and one line per item. Managers see the cost per unit filled in from the item; a changed cost becomes the item's new cost. A retry of the same delivery is booked once.
- **Stocktakes**: one stocktake at a time per property, for everything or one category. Anyone counting can join in on their phone; each count saves as they leave the box and the latest count wins. Submitting applies the counts straight away (items not counted keep their stock); a manager then signs it off. Results show expected, counted and the difference, with values for managers.
- **Adjustments** (managers): add or take off stock with a reason and a note, for corrections and moving stock to another property.
- **Order list** (managers): items at or below their reorder level, grouped by supplier with their contact and ordering details, how much to order to get back to par and an estimated cost; prints cleanly. Suggestions only — nothing is sent to suppliers.
- **Suppliers**: contact, phone, email, account number, ordering and delivery days, notes; archived, never deleted.
- **Action Centre**: stock to reorder (one line per property, higher priority when something has run out), stocktakes to sign off, and stocktakes left open for more than 12 hours. The person who submitted a stocktake is notified when it is signed off.
- **Reports**: a Stock card (stock managers) with delivered, wasted and stocktake differences by property, stock value now, items to reorder, waste by reason and the most wasted items by value.
- Demo builder step 20 adds five fictional suppliers, 22 items across both properties (a few running low or out), a week of deliveries and waste, a signed-off bar stocktake at the Brasserie and a food stocktake at the House waiting for sign-off. This step was also added on its own to the live demo on 04/12/2026 so the pages could be checked in a browser (no full rebuild).
- Migrations `p7c_stock_tables`, `p7c_stock_functions`, `p7c_stock_action_centre`, `p7c_report_stock`, `p7c_demo_stock`; test `stock_test.sql` 12/12.

### Fixed — 04/12/2026 · Audits
- Audit template editor: question fields no longer give a hydration warning when the page loads (stable question keys instead of random ones). 7B approved by the owner ("I am approving 7B but we will come back to it later").

### Added — 04/12/2026 · Phase 7B Audits and inspections (owner: "I approve 7A although we will come back to it after I check it and now start with 7B")
- New module **Audits** (switch on in Settings → Modules). Managers write scored audit templates: sections, questions with a weight from 1 to 10, a pass mark, how often it repeats, and points marked **critical** (a failed critical point fails the audit whatever the score) or **photo if it fails**. Three examples to start from and change: a practice food hygiene inspection, a front-of-house walk-round and a bar and cellar check (general good practice written for Taventra Hub, not an official checklist).
- Changing questions or the pass mark saves a **new version**; audits keep the version they were started on. Templates are archived, never deleted.
- **Carrying out an audit** on a phone: Pass / Fail / N/A per point, a note, a photo, and for a failed point who will fix it and by when (default: the auditor; due tomorrow for critical points, otherwise in 7 days). A running score shows as you go. Answers made without a connection are kept on the device and sent later; answers are never overwritten (the latest one counts).
- **Score** = points passed ÷ points passed or failed, by weight; N/A points are left out. On submit, every failed point becomes a **corrective action** with an owner and a due date; owners and managers are notified.
- **Approval**: a manager other than the auditor approves the submitted audit. Results show the score by section, every answer and photo, and print cleanly.
- **Audit actions**: Open / Mine / Closed. The owner marks an action done with what was done and an optional photo; managers change the owner or due date, cancel (with a reason) or reopen.
- **Due audits**: repeating templates show as due on the Audits page and in the Action Centre (3 days ahead), alongside audits to approve, overdue actions and your own actions.
- **Reports**: an Audits card with audits, average score, passed / below, critical fails and actions (raised, done, on time, overdue) by property, and the average score by month over the past 12 months.
- Demo builder step 19 adds the three templates, eight weeks of audits at both properties with an improving trend, closed and overdue actions, one audit awaiting approval and one in progress (not yet applied to the live demo; rebuilt only when the owner asks).
- Migrations `p7b_audit_tables`, `p7b_audit_functions`, `p7b_audit_action_centre`, `p7b_report_audits`, `p7b_showcase_demo_audits`; test `audits_test.sql` 12/12.

### Added — 04/12/2026 · Phase 7A Equipment and maintenance (owner: "I approve phase 6 for now and let's do phase 7")
- New module **Maintenance** (switch on in Settings → Modules). Anyone on shift reports a fault from their phone with an optional photo; the people who manage maintenance at that property are notified (urgent and high priority faults are marked "Urgent").
- **Repair jobs**: Open / Mine / Closed views, sorted by priority. Managers set the priority, the person assigned or an outside contractor, and a due date. The person assigned can mark it Waiting (for a part or a visit) or Fixed; fixing needs a note of what was done and can record the cost (£). Cancelling or reopening is for managers. Every change is kept in the job's history with who and when; notes can be added but never edited.
- **Equipment register**: make, model, serial number, where it is, purchase date, warranty, service interval, last service and contractor details, with each item's full repair and service history and total cost. "Copy from food safety" adds the fridges and freezers already logged in Food safety. Equipment is archived, never deleted.
- **Planned services**: managers book a service against a piece of equipment; when it is marked fixed, the equipment's last-service date moves on and the next one is worked out from the interval.
- **Action Centre**: urgent and high priority jobs, overdue jobs, jobs assigned to you, services due within 14 days (or overdue) and warranties ending within 30 days.
- **Links**: a maintenance note in a shift handover has "Report as a fault"; a maintenance issue in Issues has "Create a repair job" (and then "View repair job").
- Demo builder step 18 adds fictional equipment, contractors and jobs at every stage (not yet applied to the live demo; rebuilt only when the owner asks).
- Migrations `p7a_maintenance_tables`, `p7a_maintenance_job_functions`, `p7a_maintenance_action_centre`, `p7a_showcase_demo_maintenance`; test `maintenance_test.sql` 12/12.

### Added — 04/12/2026 · Phase 7E integrations research
- `docs/INTEGRATIONS_RESEARCH.md`: tills, accounting, payroll, hotel systems and suppliers for UK venues, with a recommended order (payroll CSV pack, Xero, Square, then one more till, Mews later). Research only: no sign-ups, no spend. Vendor developer sites were blocked in this session, so findings are from search summaries and tagged [S]/[A]; to be checked before any decision.

### Added — 04/12/2026 · Start and end dates for people (owner: "On people put a start date and an end date on the business. When they end businesses can delete them, keep them and reactivate them when need it.")
- Settings → People → a person: new "Start and end dates" card. The end date is their last day; they keep access until the end of it, then an hourly job ends it. "End their access now" ends it at once.
- People who have left stay in the People list with a "Left DD/MM/YYYY" badge (and "Leaving …" before their last day). Managers can keep them as they are, reactivate them (optionally with a new start date, for example for a new season), or delete them (10-year archive).
- The Staff profile start date and the People start date are the same date and stay in step.
- Showcase demo rebuilt with two leavers, one person leaving in 12 days and one deleted person (migration `showcase_demo_people_dates`).
- Same rules as deleting: you need `people.manage` and every permission of their role; never yourself; the last owner can't be given an end date (migration `people_employment_dates`, test `employment_dates_test.sql` 9/9).

### Added and fixed — 04/12/2026 · Delete a person, and the rest of the bug scan (owner: "Deleting a user (GDPR) - allow to delete but create a page for deleted users and keep them for 10 years. All others found but not fixed yet you need to fix them now")

**Delete a person**
- Settings → People → a person → "Delete this person" (reason optional, confirmation required). Their access ends at once; their timesheets, pay, leave and records stay linked so history is not lost. Managers cannot delete themselves, someone more senior, or the last owner.
- New page Settings → People → Deleted people: name, email, role, properties, who deleted them and when, the reason and "Kept until" (10 years, the owner's decision). Re-inviting the same person restores their old membership and marks them "Restored".
- A daily job removes people whose 10 years have passed (membership, records and, if unused elsewhere, the account). Deleting an account directly in the Supabase dashboard is now refused while the person still belongs to a business (migration `gdpr_deleted_people`, test `deleted_people_test.sql` 9/9).

**Fixed**
- **Action Centre:** marking a daily item done or snoozing it no longer hides the next day's item, and items at different properties no longer share an id. Action Centre states can only be changed through the Action Centre, not written directly.
- **Security:** an internal helper could tell a signed-in user which business another membership belonged to; signed-out visitors could call internal helpers. Both closed.
- **Re-inviting** someone no longer cancels their working invitation if the new one fails; **saving a handover** saves everything or nothing.
- **SOP drafts:** changing the title of a draft no longer renames the live procedure; the new title applies when the draft is approved. Saving a draft that was submitted in another tab is refused cleanly.
- **Recurring tasks:** completing, reopening and completing again no longer creates two next tasks; the next due time stays at the same local time across the clock change.
- **Load failures** on Today, Checklists, Tasks and the staff home now show "couldn't be loaded" instead of looking like there is nothing to do.
- **Reports:** cleaning figures over long periods are no longer cut to 93 days; the CSV labels checklist temperature readings as such and adds the food safety totals.
- **Food safety records:** weekly and monthly cleaning already signed off this period now appears.
- **Deliveries:** a retry after a lost connection no longer records the delivery twice.
- **Smaller fixes:** staff home "My tasks" includes tasks for your role; the Tasks "Mine" view is filtered in the database (no row cap); Action Centre corrective actions follow the selected property; tapping a push notification marks it read; converting a handover item to a task twice no longer leaves duplicate tasks; the role editor, rota skills check and rota tags read every row; Excel rota imports round times to the minute; the clock page shows the date when you clocked in on an earlier day; new onboarding steps always go last.

### Fixed — 04/12/2026 · Whole-product bug scan (owner: "fix the bug and scan for all the bugs in the Taventra SaaS")
Five read-only reviews (core platform; rota, time and HR; daily operations; food safety, allergens and reports; database security). Each finding was checked against the code before it was fixed.

**Security**
- **Table grants:** eight tables still had Supabase's default grants, including TRUNCATE, which ignores RLS (even signed-out visitors could empty `staff_profiles`, `certificates` and others). Removed; only the intended grants remain (migration `bugfix_table_grants`, test `table_grants_test.sql`).
- **Self-assignment:** a manager with `people.manage` could assign themselves to any property or department through the API. A database guard now applies the same rules as the screens (migration `bugfix_assignment_guard`, test `assignment_guard_test.sql`).
- **Invitations:** a revoked invitation could be reinstated by editing it. Now it can only be revoked (migration `bugfix_invitation_revoke`).
- **Open redirect:** `?next=/%09/evil.com` sent people off the site after sign-in. `safeNextPath` now refuses control characters and backslashes and checks the result stays on our site; the sign-in redirect in the proxy uses it too and keeps the page's query string.
- **Sign-out on shared devices:** signing out now removes this device's push subscription, so the next person to sign in does not receive the previous person's notifications. Turning notifications on re-links an existing subscription to the person signed in.

**Allergens**
- Approving a dish checked what the page showed, not what was current: if someone changed an ingredient after the page opened, the old result was approved. The approval now carries a fingerprint of the result shown, and the database refuses it if the result has changed. The database also refuses approval while any allergen is still "not checked" (the screen already did) (migration `bugfix_allergen_approve`, `allergens_test.sql` 12/12). Approval is still always a human decision.

**Daily operations and records**
- Checklist runs could be started for any date through the API, making back-dated records possible. Now only today or yesterday, on the current version (migration `bugfix_checklist_run_date`).
- Two people starting the same scheduled checklist at once: the second saw an error. Now they are both taken to the same run.
- Food safety "last 7 days" started at UTC midnight rather than London midnight in summer.
- Handovers: the open-items list and the Overview card could show another property's items or miss this property's; a new handover now defaults to the current property.
- Briefings: read receipts could fall outside the 1,000-row limit, showing a read briefing as unread.
- Issues: an older critical issue could fall off the active list. The list now reads all open issues before sorting by severity.

**Rota and time**
- Moving to another week, property or department kept unsaved draft changes from the previous view. The board now starts fresh, and the server refuses changes outside the week being published.
- Clocking in by QR at a property with a location set was auto-approved when the phone gave no location. It now waits for a manager (migration `bugfix_auto_approve_no_location`).
- "Who's working today" missed people clocked in before midnight and still on shift.
- Breaks and leave in reports and timesheets are now read in full (were capped at 1,000 rows); the timesheet CSV shows the distance for clock-ins outside the property.
- Dates on the business list (admin) and on "My rota" requests now use DD/MM/YYYY.

**Settings and people**
- Saving a person's properties removed them from an archived department, and could drop assignments at properties not on the form. Both kept now; an archived department shows only when the person is in it.
- Roles: a manager could open the edit page of a role with more permissions than their own and see archive buttons that would fail. Those roles are now read-only for them.
- Admin: approving an access request ignored a database error.

Tests: unit 173/173; database suites listed above re-run and passing. Found and not yet fixed (need a decision or a larger change) are listed in the report to the owner.

### Fixed — 04/12/2026 · Today: task due times showed "Due 2026-"
- The "Tasks due" card cut the due timestamp to its first five characters. It now shows the London time (new `formatClock()` in `src/core/time.ts`, with unit tests). Formatting (Prettier) restored on seven files.

### Fixed — 04/12/2026 · Faster Overview, Today, Rota and Approvals (owner: "Overview, Today and Rota and Approvals" still slow)
- Traced every database request these pages make on a production build. Before: about 45 on Overview, 45 on Rota, 37 on Today and 19 on Approvals. After: 28, 35, 25 and 17.
- **Approvals badge:** the menu loaded the whole approvals inbox (8 queries and 2 follow-ups) on every page just to show the number. It now makes one call to the new `public.approvals_count()` (migration `20261204125211_speed_approvals_count`; same permissions, modules and RLS as the inbox; checked against the demo: 13 on the badge, 13 in the inbox). Test suite `approvals_count_test.sql` 5/5.
- **No repeated lookups:** the people and team lists (`listPeople`, `listTeam`) and today's checklists are now loaded once per page instead of once per card, and the team list no longer reads memberships twice.
- **Cards appear as they are ready:** on Overview every card, and on Today the urgent count, the "Do now" list, "Who's working today" and "Clocked in today", now stream in on their own with a placeholder. The rest of the page no longer waits for the slowest query (the Action Centre).
- Found but not changed: the free Supabase database sometimes pauses for several seconds (seen at 12:54 today with no scheduled job running; even the simplest queries showed 1–8 second peaks in the database statistics). These pages now make fewer requests and show content earlier, so a pause shows as a placeholder in one card rather than a blank page, but code cannot remove the pauses. A paid compute size would; nothing has been changed or bought.

### Fixed — 04/12/2026 · Faster pages: links no longer prefetch every menu page (owner: "repair the website speed")
- Vercel's error log showed Action Centre statement timeouts, and the database statistics showed `workspace_context` called 63,534 times in about 32 hours, more database time than everything else together. The cause: every link to a workspace page that came into view was prefetched, and because those pages are dynamic with a loading screen, each prefetch rendered the workspace layout on the server (two database calls and a serverless call) and was never kept in the browser. On a production build, four page views made 236 such requests.
- Links into the app now use `@/components/ui/link`, which prefetches only when the person points at, touches or tabs to a link. The same four page views now make none. Measured locally on a production build: opening the rota 4.7 s → 2.0 s (second visit 24.3 s → 8.5 s), staff 5.8 s → 1.1 s. ESLint now blocks `next/link` in workspace code. Public pages (landing, Help Centre, sign-in) are unchanged.
- Checked and left as they are: Vercel and Supabase are both in London; the session check in `src/proxy.ts` runs locally; the "Invalid Refresh Token" warnings in the Vercel log are old sign-in cookies, which are cleared; the missing-text errors in the Vercel log (Action Centre allergen items, role permission groups) came from earlier deployments, and the text is now present. The Supabase performance advisor reports only information-level items.

### Added — 04/12/2026 · Help Centre: first sample guides for owner review (owner: "build a page on how to use the whole software with screenshots… first build only a few")
- Public Help Centre at `/help` (no sign-in): search, eight sections (most marked "on the way") and three sample guides: **Find your way around** (computer), **Complete a checklist on your phone** and **Build and publish the rota**. Each step has text and a screenshot with numbered boxes over the controls to press; the step text carries the same numbers, so it reads without the pictures. Wording in the messages file (`help`), with the usual safety wording on food safety, allergens and legal advice.
- Screenshots come from the fictional showcase demo with `scripts/help-screenshots.mjs` (`HELP_DEMO_PASSWORD=… node scripts/help-screenshots.mjs`): it signs in, hides the demo banner, finds each control, crops computer screens around the marked area, saves WebP files with a content hash in `public/help/` and the marker positions in `src/help/shots.json`. Forms are filled but not saved; the publish window is closed without publishing. The demo password is never stored in the repository.
- **Help** link in the app's menu (opens in a new tab) and on the phone's More page.

### Changed — 04/12/2026 · Showcase demo: four weeks of checklist history (owner: "add checklist history to the demo and rebuild")
- New demo step `private.demo_checklist_history` (migration `20261204035612_p6_showcase_demo_checklists`), run before step 16: the demo properties and checklist templates are dated four weeks back, and every daily checklist gets a run for each of the last 27 days. A fixed per-day pattern misses about 9% and finishes about 8% late in the older fortnight, then 4% and 5% in the latest, so Reports show an improving trend. Readings stay in range. Fictional data only. Demo rebuilt 04/12/2026 (196 runs; Reports go back to 07/11/2026; the previous week shows 96% done, 93% on time).

### Fixed — 04/12/2026 · Reports no longer count today's checklists before they are due
- `report_operations` (migration `20261204104358_p6c_report_operations_today`) counted every checklist scheduled for today as due, so a morning report marked down work that was not yet due. Today's checklists now count once their due time has passed or they are done; earlier days are unchanged. This matches the 6C food safety fix. `reports_test.sql` 7/7 and `reports_p6c_test.sql` 8/8 pass.

### Docs — 04/12/2026 · Email providers: second-pass research (owner: "do a deeper research for an email provider")
- `docs/EMAIL_PROVIDERS.md` rewritten: 15 providers, quotes from the providers' own help, terms and DPA pages (via search extracts; their sites are still blocked from this session, so nothing is [V]), Supabase SMTP constraints, UK GDPR transfer notes, owner decisions and a list of unverified or conflicting facts. Recommendation for the pilot: Brevo free, then Scaleway TEM, then Resend free (US data storage). Nothing signed up for.

### Fixed — 04/12/2026 · Action Centre retries once after a database timeout
- An e2e run hit two 8-second statement timeouts on the Action Centre in one minute (direct calls take about 55 ms in the database and 0.3–1 s through the API). The list now retries once after a timeout before showing "couldn't be loaded". The full Phase 6A/6B e2e spec then passed.

### Changed — 04/12/2026 · Showcase demo: Phase 6 sample data, demo rebuilt (owner request)
- New demo step 16 (`private.demo_phase6`, migration `20261204033127_p6_showcase_demo`): the demo business's start date moves back to its first record so Reports can show earlier periods and trends; the general manager takes one Action Centre item, gives one to the demo login ("Given to me") and snoozes one until 08:00 tomorrow with a reason. Fictional data only. Demo rebuilt 04/12/2026 at the owner's request and checked in the browser (Reports trends from 16/11/2026, "Given to me", the snoozed item).
- **Fix:** the labour budget total on Reports is rounded to one decimal place (it showed "1980.6999999999998 h").

### Added — 04/12/2026 · Phase 6C: Better reports
- **Compared with the previous period:** Reports now show each headline measure against the same number of days just before (checklists done and on time, equipment checked, equipment readings out of range, cleaning signed off, tasks, issues, handovers, rota and clocked hours, forecast sales per labour hour) with the change marked better, worse or no change. Measures where neither direction is better (hours, issues reported) are not marked. Nothing is compared before the business started using Taventra Hub; a partly earlier period is noted.
- **Properties side by side** (when "All my properties" is chosen and the person works at more than one): checklists done, equipment checked, equipment readings out of range, cleaning signed off, issues open now, rota hours against budget and forecast sales per labour hour.
- **Labour against budget and sales** (Rota module): rota hours against weekly budgets (spread pro rata over the period), clocked hours against rota hours, open and training shifts, forecast sales and covers per labour hour. People with pay access and a two-step sign-in also see labour cost, labour cost as a % of forecast sales and cost against budget (periods up to 93 days). Sales are the forecasts entered on the rota, not till takings, and the card says so.
- **Food safety summary** (Food safety module): equipment checked each day, equipment readings out of range, cleaning signed off (on time, late, missed), deliveries and issues with them, food safety issues and corrective actions. Labelled as a summary of records, not a hygiene rating or proof of compliance. Today's unfinished work does not count against the figures.
- The existing temperature figure is relabelled "Checklist readings out of range" so it is not confused with equipment readings.
- Migrations `20261204031426_p6c_reports`, `20261204031507_p6c_food_safety_dates`, `20261204031659_p6c_equipment_days`, `20261204032334_p6c_food_safety_today`. Tests: `reports_p6c_test.sql` 8/8; unit tests for the period, change, labour and food safety helpers.

### Added — 04/12/2026 · Phase 6B: Today screen per property
- New **Today** page (`/app/[orgSlug]/today`, in the main menu under Overview for managers and supervisors) for the property chosen at the top of the page: opening hours and today's events, then at-a-glance counts (critical items, checklists done, temperatures logged, cleaning signed off, open issues, people and paid hours on the rota), each linking to where the work is done.
- Below: **Do now** (the most urgent Action Centre items for this property), who's working, today's checklists by due time, cleaning due, clock-ins, the day's forecast (rota managers: covers and covers per rota hour), open issues, tasks due or overdue, and the latest handover with a link to write one. Sections appear only for switched-on modules and the person's permissions; all data is read under RLS as the user. No new tables or functions.
- Team members opening the page are pointed to their Overview, which already holds their day.
- Unit tests for the summaries (158 tests); the Phase 6A e2e spec now also checks the Today screen.

### Fixed — 04/12/2026 · Action Centre never shows "nothing to do" when it failed to load
- If the Action Centre could not be loaded (for example a database timeout), the lists showed "Nothing needs your attention right now". They now say it couldn't be loaded and to refresh, and the failure is logged on the server. The list is loaded once per page even when several parts of the page use it. On phones the priority badge is hidden (the coloured bar still shows it; screen readers still hear it) so titles have room.

### Added — 04/12/2026 · Phase 6A: Action Centre priorities, owners and snooze (owner: "Start Phase 6")
- **Priorities rise with age.** Open checks, issues, tasks, handovers, cleaning, temperatures, allergen reviews and shifts move up one level once open longer than the business's setting (default 4 hours), with an "Open N h" badge. Leave, timesheets and other approvals don't rise by age.
- **Rota and time items** in the Action Centre for people who manage them: not clocked in (15 minutes after a published shift starts, ignoring people on approved leave), open shifts in the next 48 hours, leave to decide (urgent within 3 days), shift claims, agreed swaps, availability changes and timesheets to approve (one line per property with the count). Department scoping uses the existing rota and time rules.
- **Owners.** Anyone with the new `actions.manage` permission can take an item ("I'll deal with it"), give it to another person with that permission (they get a notification, once) or hand it back. The owner's name shows on the item.
- **Snooze** for 1 hour, 4 hours or until 08:00 tomorrow, with an optional reason (7 days at most). Snoozed items move to their own section and come back on their own.
- **Filters:** this property or all properties, area (Food safety, Rota and time, Tasks and issues, Team) with counts, and "Given to me".
- **Escalation alerts.** With the owner's approval pg_cron is switched on: every 15 minutes, critical operational items still open after the alert setting (default 2 hours) notify people with the new `actions.escalations` permission (owners, admins and general managers by default), once per item, in the app and by phone push. Demo workspaces are skipped. Owners set both times and turn alerts off under **Priorities and alerts** on the Action Centre page. No email yet: see `docs/EMAIL_PROVIDERS.md`.
- Migrations `20261204020412_p6a_action_centre`, `20261204021405_p6a_escalation_kinds`, `20261204021917_p6a_assign_notify_once`. Tests: `action_centre_test.sql` 9/9, unit tests for the filters (155 tests), e2e `phase6a-action-centre.spec.ts`.

### Docs — 04/12/2026 · Email provider research (owner: "Research free providers first")
- New `docs/EMAIL_PROVIDERS.md`: free and cheap transactional email options compared. Unverified (the providers' sites were blocked in this session), so marked [S-off]/[S]/[A]. Provisional recommendation Brevo free plan, fallback Scaleway TEM. Nothing signed up for; owner decisions listed.

### Changed — 04/12/2026 · Showcase demo rebuilt with the new features (owner request)
- New demo step 15 (`private.demo_new_features`, migration `20261204002021_showcase_demo_new_features`), recorded as the general manager through the app's own functions: statutory sick leave tomorrow and the day after, with that person's shifts left open to cover (so the published week shows 2 changes to publish); a three-hour part-day appointment beside a shift that stays; a TOIL day a manager entered as pending; and rota and timesheet downloads so the Workforce reports **Downloads** list has entries. Fictional data only. Demo rebuilt 04/12/2026.
- **Fix: part-day leave in leave balances.** Balances on Workforce reports, My shifts and the leave window counted any approved or requested holiday as whole days, so a three-hour appointment used a full day. Part-day leave now counts as its hours divided by the business's leave day hours (default 8), never more than one day; balances show up to two decimal places. Unit test added (151 tests).

### Docs — 04/12/2026 · Launch reminders (owner request)
- New `docs/LAUNCH_REMINDERS.md`: one checklist of everything left behind for the end of the project: owner-only settings (Supabase email templates, sender, leaked-password protection, advisor warnings, old Ireland project), paid decisions, legal and compliance items, pending owner reviews, deferred features and housekeeping. Linked from PROGRESS.md and PROJECT_PLAN.md.
- Owner request: "better reports" added to the deferred features in `docs/LAUNCH_REMINDERS.md`.

### Changed — 04/12/2026 · Follow-ups to the gaps (owner: "if anything needs to be fixed do it")
- **Department managers' Build week is now tested end to end:** `stage-h4` has a Kitchen-only manager import Kitchen, Bar and property-wide shifts; the preview keeps the Kitchen shift, says "2 shifts skipped – not your department." and the save succeeds.
- **Food Standards Scotland temperature guidance reviewed** (Food Hygiene (Scotland) Regulations 2006 sch. 4; FSS CookSafe House Rules: Temperature control). The suggested limits already match. The freezer hint now cites CookSafe ("-18°C or below") instead of "a common setting"; the hot-holding hint and the equipment note say Scottish law requires hot food **above** 63°C (the FSA says at or above), so a Scottish business may set its limit a little higher. Reheating to 82°C (a legal requirement in Scotland) and cooking probe checks are recorded as temperature questions in Daily Operations checklists. COMPLIANCE_CHECKLIST 4.8 ticked with evidence.

### Changed — 03/12/2026 · Known gaps G1–G6 (owner approved all six)
- **G1 · Templates through Build week:** using a rota template no longer writes shifts straight away. In **Build week**, "Use a template" lists the property's templates; "Preview template" shows the shifts (clashes with the board left out), and "Add to the board" makes them unsaved changes that go through Review and save like any other source. Saving the week as a template is unchanged; the Templates panel now lists templates and points to Build week. The old direct-insert `applyTemplate` action is removed (`proposeTemplate` in `src/modules/rota/build-actions.ts`).
- **G2 · Touch drag on the rota:** on a touch screen, press and hold a shift for half a second, then drag it to another person or day; a second finger on the screen makes it a copy. A normal swipe still scrolls, and the shift menu's Move/Copy stays. The long-press link menu is suppressed on shifts. Board hint updated.
- **G3 · Department managers in Build week:** copying a week, regular schedules, templates and spreadsheet imports now leave out shifts in departments the manager does not plan (and property-wide shifts), listed as "N shifts skipped – not your department", instead of failing when the week is saved. Uses the same planning scope as the board (`managerScope` / `plansDepartment`); the database still enforces it.
- **G4 · Downloads are audited:** downloading the rota (CSV or Excel), timesheets or the payroll export writes an audit log entry: who, which week or period and property, the format and the number of rows — never the file's contents. If the entry cannot be written, the download is refused. New **Downloads** list on Workforce reports for people with audit access. Migration `20261203232604_export_audit` (`public.log_export()`), tests `export_audit_test.sql` 6/6.
- **G5 · New end-to-end test** `e2e/rota-timesheets.spec.ts`: adds last week's shift, checks a swipe does not move it and press-and-hold drag does, publishes it, creates the timesheet from the published rota, checks it is not offered twice, approves it, checks the CSV times (rota and clocked 09:00–13:00, 30-minute break, 3.5 paid hours, "From the published rota"), checks the download appears on Reports and that a team member cannot download.
- **G6 · Food Standards Scotland allergen review:** FSS guidance, CookSafe allergen house rules, the Food Information (Scotland) Regulations 2014 (regs 5 and 5A) and Food Safety Act 1990 s15C read 03/12/2026. The rules match the FSA rules the product already follows, so no product change was needed; the "May contain" reason hint now reads "Reason (required for May contain), e.g. the supplier's label or your own cross-contact risk check". Recorded: the Scotland-only duty to tell FSS about suspected breaches of food information law (a duty on the business), and FSS's 2026 consultation on stronger written allergen information (outcome not yet found; re-check under 4.6). ALLERGEN_SOURCES.md sources S9–S17; COMPLIANCE_CHECKLIST 4.5 ticked with evidence, 4.6 and 4.8 updated; MenuCal noted in COMPETITOR_ANALYSIS.md.
- End-to-end specs updated: `stage-h-planning` (template through Build week), `rota-quick` (exact "Preview" button).

### Docs — 03/12/2026 · Progress after the leave window
- The owner accepted the leave window ("Perfect"); the showcase demo was rebuilt at the owner's request and now has the owner's leave types. PROGRESS.md and PROJECT_PLAN.md updated (status, what is left, sick-leave compliance decision).

### Added — 03/12/2026 · Leave window on the rota, the owner's leave types and sick leave (owner request)
- **Two-step leave window:** "Record leave" (from a cell's options menu, or the new button by "Build week") opens **Leave details**: who is taking leave, when it starts, a searchable list of leave types, and Full day / Part day (from–to times) / Multiple days (last day). **Review and submit** then shows the shifts the leave overlaps and asks whether to keep them on the rota, make them open shifts or delete them; hours per day and team (with a row per day); holiday entitlement, booked, pending and what is left after this leave ("Insufficient balance" below zero); payable hours; the reason; and whether to create it as Approved or Pending. Previous goes back without losing anything. One hours-per-day figure and one team apply to the whole leave (not set day by day).
- **Saved straight away and can be deleted:** recording leave is not a draft change; it is saved with the chosen handling of shifts in one database transaction (`record_leave_with_shifts()`), and any day off marked on those days is cleared. On the board, a leave badge opens a menu with **Delete leave**: it is kept in the person's history as cancelled and they are notified. Managers can delete any pending or approved leave for people they manage, including requests the person made; staff can still cancel only their own requests.
- **The owner's leave types** are the defaults for every workspace: Compassionate leave, Explained absence, Holiday leave, Bank holiday, Maternity leave, Paternity leave, Statutory sick leave, TOIL (lieu day), Unpaid absence / no-show and Unpaid leave. Existing workspaces get the new types; unchanged default names are renamed and the old Family leave and Other leave defaults are archived (types a business had renamed are left alone).
- **Reasons:** each type can require a reason and show what to ask for (Leave and absence settings → "Needs a reason", "What to ask for"). Explained absence, TOIL and Unpaid leave need one by default; the database refuses them without it. The staff request form marks these types "(reason needed)" and shows the prompts.
- **Sick leave** (owner decision 03/12/2026): "Statutory sick leave" records only that someone was off. It has no reason box, there are no document uploads, staff cannot request it themselves, and the window says not to record health details. See COMPLIANCE_CHECKLIST 1.8 and 5.1: this needs an Article 9 condition, policy document and DPIA before real staff data.
- The staff request form now defaults to Holiday leave. The old in-menu leave form (a draft change) is replaced by the window.
- Database: migrations `20261203220033_leave_types_owner_list` and `20261203220114_leave_window`; `leave_types_test.sql` now 12/12 (shift handling, reasons, sick leave, manager deletion and notification, cross-tenant). `payroll_checks_test.sql` 7/7. End-to-end: `rota-quick` covers the window and deletion; `stage-h3` updated for the new type names; `stage-h`, `stage-h-planning`, `stage-h3c` and `stage-i` pass.
- `runAction()` takes `revalidate: false` for actions that only read (the window's shift and balance check), so opening step 2 does not reload the rota.

### Changed — 03/12/2026 · Rota board: faster, smoother dragging, day off, change person, more room (owner request)
- **Faster to load and use:** the board sends about 40% less to the browser (1.6 MB → 1.0 MB of page on the Oakmere demo; about 10,000 → 5,500 page elements). Repeated cell pieces use short shared styles and text marks instead of icons; the phone list is only drawn on phones; shift links are no longer loaded ahead in the background; rows only redraw when something in them changes.
- **Drag and drop:** moving or copying a shift no longer redraws the whole board on every mouse move (about 650 ms → 22 ms per step on the demo). A label follows the pointer ("Move shift", or "Copy shift" while Shift or Alt is held) and the cell under it is highlighted; Escape cancels. Both still become unsaved changes to review and save.
- **Day off from an empty cell:** each empty cell has a "Day off" button next to "+ Add shift".
- **Change the person from their name:** pressing a name lists the other staff in their department (then everyone else, for managers of every department), with their hours and leave this week. Picking someone gives them all of that person's shifts this week, as unsaved changes. "Add person" under the last row puts someone not yet on the board onto it.
- **Bigger table:** the Stats and tools panel starts closed (remembered in the browser), leaving the grid the full width; the planning links sit in a row under the board while it is closed. New **Full screen** button (Escape to leave). "Add a shift" and Templates moved below the board. The grid's headers no longer draw over the app's top bar.
- **Several departments at once:** the Department filter is now a list of tick boxes (plus "No department") with Show and "Show all". Works on the week, day, 2-week and month views and the print page (`dept=a,b`; `src/modules/rota/dept-filter.ts`, with tests).
- **Hosting:** `vercel.json` now pins Vercel Functions to London (`lhr1`), next to the London database, so it no longer depends on the dashboard setting (owner approved). Takes effect on the next deployment.
- End-to-end specs updated for the new department filter, the closed stats panel and the day-off buttons (`rota-quick`, `stage-h`, `stage-h-planning`, `stage-h-views`, `stage-h3c`, `stage-h4`, `stage-i`); all pass.

### Changed — 03/12/2026 · Landing page module list (owner request)
- The landing page's "What's included" list now shows six more modules that are already built: Rota and leave, Clocking and timesheets, HR and pay, Allergens, Cleaning and deliveries, and Reports.
- The outdated "Coming next: reports and a staff rota." line now reads "Each business switches on only the modules it needs."

### Changed — 03/12/2026 · New landing page screenshots (owner request)
- Every screenshot on the landing page and the sign-in panel has been retaken from the Oakmere showcase demo with the Taventra Hub name and logo (the old ones showed F&B Hub). The demo banner was hidden for the shots; nothing in the demo was changed.
- Each spot now has its own picture: the laptop shows the rota board (covers forecast, people on each service, department colours, hours against budget), the managers section shows the overview and Action Centre, and the phones show today's briefing, Report an issue and temperature logging. The checklist phone shot has been replaced by temperature logging.
- Alt text updated to describe each new picture.

### Docs — 03/12/2026 · Progress summary
- New `docs/PROGRESS.md`: one page on what is built, what is approved or waiting for review, known gaps, deferred work, decisions and costs before a pilot, the demo and test status.
- `docs/PROJECT_PLAN.md` brought up to date: current phase, Phase 5 ticked, R1–R6 and the 03/12/2026 work in the stage table, resolved decisions crossed out (remote migrations, credentials, region) and new open ones added.

### Fixed — 03/12/2026 · Rota weeks missing shifts in larger businesses
- Supabase returns at most 1,000 rows per request. The rota board loaded 17 weeks of shifts for the whole business in one request (for the Working Time average), so in a business with more than about 60 shifts a week the later weeks came back partly or completely empty: the board showed missing shifts, Build week did not see who was already working, and saving changes to those weeks failed with "the rota has changed". Found while checking the Oakmere demo (about 300 shifts a week).
- New `fetchAll` / `fetchAllInWindows` helpers (`src/lib/supabase/fetch-all.ts`) read every page. Used for the board (this week's shifts, plus earlier weeks with only the columns the Working Time checks need), saving the board, ranking people for a shift, Build week's copy, the 2-week and month views, and timesheets. Also for the food safety inspection records (temperature readings were capped at 1,000 even though up to 3,000 were asked for; deliveries, corrective actions, cleaning sign-off photos and the cleaning schedule), the overtime summary in Workforce reports and the payroll checks, keeping each list's previous order.
- Tests: `fetch-all.test.ts`; checked in the browser on the demo (full weeks shown, Build week leaves out clashes, Review runs on a draft week).
- The rota board's key no longer lists Draft, Changed since published and Unsaved change to team members, who only ever see published shifts.
- End-to-end specs brought up to date with the R1–R5 rota board (publish dialog, Stats and tools panel, Stats view, the planning page's opening hours): `stage-h`, `stage-h-planning`, `stage-h-views`, `stage-h3c`, `stage-h4`, `stage-i`.

### Changed — 03/12/2026 · Showcase demo: rota planning sample data (owner request)
- The Oakmere demo now includes the R4–R6 rota features: opening hours (the brasserie is closed on Mondays), Breakfast/Lunch/Dinner time bands, a private dinner and a wine tasting next week, a festive leave blackout, weekly hours and cost budgets (a little over or under in some weeks), daily covers and sales forecasts with a covers-per-staff-hour ratio, two manager comments, staff tags (Key holder, First aider, Personal licence), regular shifts for twelve people (two of them every other week) and a locked week two weeks ago. All fictional; nothing is published or announced.
- Migration `showcase_demo_rota_planning` adds `private.demo_rota_planning()`, which `build_showcase_demo()` calls after the countersign step.

### Added — 03/12/2026 · Rota R6: Build week, regular shifts, import, Excel export, timesheets from the rota (owner request)
- **Build week** (rota board): copy last week, copy two weeks ago (for fortnightly rotas), build from regular shifts, suggest people for open shifts, or import a spreadsheet. Each shows a **preview** first (what will be added and what is left out, with reasons); "Add to the board" turns it into **unsaved changes**, undone together with one Undo, and checked again on Review and save. Nothing is saved, published or announced from Build week.
- **Regular shifts** (Rota → People): each person's usual shifts, every week or every other week from a chosen week, optionally until a date. People can see their own; rota managers set them for the people they plan.
- **Import** from .csv or .xlsx (first sheet; up to 1 MB and 500 rows): Date, Person (name or email; empty for an open shift), Start, End, and optionally Break, Department, Job title, Notes. UK dates and 24-hour times. Each unusable row is explained (unknown person, two people with the same name, date outside the week …). The file is read in memory and not stored.
- **Excel download** (Planning tools): this week as a list sheet (same columns as the CSV, so it can be imported again) and a sheet by person and day.
- **Timesheets from the published rota** (Timesheets): finished published shifts with no time recorded are listed with tick boxes; creating them adds completed timesheets with the shift's times and break, waiting for approval. Time already recorded is never changed, and shifts with overlapping time are left out.
- Removed: the "Copy last week" and "Fill open shifts" buttons that wrote straight to the database (replaced by Build week).
- New table `rota_regular_shifts`; functions `rota_timesheet_candidates`, `create_timesheets_from_shifts` (migration `rota_regular_and_timesheets`). New dependency `exceljs` 4.4.0 (MIT, owner-approved), with `uuid` overridden to 11.1.1 for a moderate advisory in the version it bundles.
- Tests: `rota_regular_test.sql` 8/8; `import-parse.test.ts`, `regular.test.ts`; end-to-end Build week (regular shift, copy, CSV import with a rejected row) and the Excel download in `e2e/rota-quick.spec.ts`.

### Added — 03/12/2026 · Rota R5: planning calendar, budgets, forecast, comments and locking (owner request)
- **Opening hours, time bands, events and blackout dates** per property (Rota → Staffing levels and settings). The board's day headers show the hours (or Closed), events, blackout dates, forecast covers and comment counts; an "On during" row shows who is working in each time band (for example Lunch, Dinner).
- **Week plan page** (Rota → Budget, forecast and comments): an hours budget and a labour cost budget for the week, expected covers, sales and notes for each day, and comments for other managers. Suggested hours come from a covers-per-staff-hour ratio set by the organisation. Everything is typed in; nothing is fetched from other systems. Only rota managers see this page.
- **Variance**: the Stats and tools panel shows hours against the hours budget; labour cost (for people who can see pay) shows how far over or under the cost budget the week is.
- **Lock and unlock a week** (new use of the `rota.lock` permission: owners, admins and general managers by default). A locked week cannot be changed by anyone (enforced in the database), the board is read-only and shows why. Unlocking needs the same permission.
- **Blackout dates** are now part of the checks before saving leave on the board, and staff see upcoming blackout dates when they ask for leave (they can still ask).
- New tables `rota_opening_hours`, `rota_time_bands`, `rota_budgets`, `rota_forecasts`, `rota_events`, `rota_comments`, `rota_week_locks`; `rota_settings.covers_per_labour_hour` (migration `rota_planning_calendar`).
- Tests: `rota_calendar_test.sql` 9/9; `forecast.test.ts`; end-to-end week plan and lock/unlock steps in `e2e/rota-quick.spec.ts`.

### Added — 03/12/2026 · Rota board R4: Spotlight, grouping, tags, stats view (owner request)
- **Spotlight** (rota board): pick a person, job title, shift group, department or tag; matching shifts are outlined and the rest dimmed. Nothing is filtered out, so cover stays visible.
- **Grouping** by job title or by shift group (each person's main shift label that week), as well as by person, department or stacked.
- **Staff tags** (Rota → Staffing levels and settings → Staff tags): rota managers create tags such as "Key holder" and tick who has them. Tags show under each name on the board and can filter it (Stats and tools panel). Only people who plan the rota can see tags; the page asks not to use them for sensitive personal details. New tables `rota_tags`, `rota_tag_members` (migration `rota_staff_tags`).
- **Stats view**: a Grid / Stats switch. Stats shows one row per person (shifts, hours, contracted, difference, days worked, late finishes, training hours, days off, days on leave, warnings) with totals, including unsaved changes.
- Tests: `rota_tags_test.sql` 5/5; end-to-end checks for Spotlight, Stats and grouping in `e2e/rota-quick.spec.ts`.

### Added — 03/12/2026 · Rota board: drafts, drag and drop, checks before saving (owner request, R1–R3)
- **New rota board** (week view): a dense, spreadsheet-style grid with the header row and staff column fixed while scrolling. Each person shows their job title, planned hours against contracted hours with a progress bar, and Working Time notes. Each day shows hours planned against the hours the staffing levels need. A key explains the colours and marks (department colour, draft, changed since published, unsaved, open shift, leave, not available, training). Empty cells have an "Add shift" button.
- **Edits are drafts until saved.** Dragging a shift moves it; holding Shift while dropping copies it and keeps the original. A "Move shift" / "Copy shift" label and a preview in the target cell show what will happen. A drag starts only after the pointer moves a little, so clicks stay clicks; Escape cancels. On touch screens, and from the keyboard, each shift's menu has **Move** and **Copy** to any person (or open) and day. The cell and shift menus (add shift, leave, day off, change person, make open, remove) also only change the draft now.
- **Save bar**: counts unsaved changes, with Undo (also Ctrl/Cmd+Z), Discard (with confirmation) and **Review and save**. The browser warns before leaving the page with unsaved changes.
- **Review before saving**: the server reloads the rota, applies the changes and runs every check again: leave, availability, days off, rest between shifts, breaks, weekly rest, 48 hours (week and 17-week average), skills, understaffing, contracted hours and blackout dates. Each problem is explained. Only problems the changes cause are shown. Depending on the organisation's settings a check blocks saving, needs a recorded reason from someone with the new `rota.override` permission, or only warns. Changing a published shift shows a summary and needs confirmation. Saving is one transaction.
- **Publishing states**: the week shows Published, Draft or Changed since published. Changes to published shifts are announced only when published ("Publish N changes" shows new, changed and removed counts and runs the checks for the whole week first). **Revert unpublished edits** puts the week back to its last published version, with confirmation. Nobody is notified.
- **Stats and tools panel** (collapsible): hours against contracted hours, shifts, open shifts, people, drafts, changed shifts, training hours, a staff-type filter, labour cost (only for people who can see pay) and links to planning, history, leave, people, timesheets and the CSV export.
- **Rota history page**: every add, change, removal, restore and revert with who and when; each publication's read-only snapshot; every override with its reason.
- **Checks settings** (Rota → Staffing levels and settings): choose Block / Allow with a recorded reason / Warn only / Off for each check.
- **Staff see only what was announced**: My shifts, the staff home "next shift" and the staff rota show each published shift as last published, so unpublished changes stay with the manager. My shifts lists recent changes ("was …") and removed shifts.
- Phones get a day-by-day list with the same draft and menus.
- Removed the old immediate-save drag and drop (`grid-dnd.tsx`, `moveShift`) and quick actions (`quick-actions.ts`).
- **Fixed:** deleting an organisation or property failed once shifts had history (migration `rota_history_cascade`).
- Tests: unit tests for drafts (`draft.test.ts`: move, copy keeps source, discard, only real differences saved), checks (`checks.test.ts`) and announced versions (`announced.test.ts`). `rota_versions_test.sql` is now 11/11. End-to-end: `e2e/rota-quick.spec.ts` (rewritten for the board).
- Not yet: touch-and-hold dragging (touch uses Move/Copy in the shift menu); blackout dates are checked once the planning calendar exists.

### Added — 03/12/2026 · Rota planning R3 (database): published versions, edit history, overrides (owner request)
- **Changes to published shifts wait for "Publish changes".** Editing or removing a published shift no longer notifies anyone at once; the shift is marked *changed since published* and keeps its published version. Publishing notifies the people affected (changed, moved to someone else, removed), keeps the previous version and records a read-only **publication snapshot** (`rota_publications`) with new / changed / removed counts.
- **Edit history** (`shift_history`): every add, change, removal, restore and revert, with who and when. A removed shift keeps a full copy, so routine removals are no longer lost. People see only removals of their own shifts that have been announced.
- **Revert unpublished edits** (`revert_rota_week`): puts changed shifts back to their published version, removes never-published drafts and restores published shifts removed since the last publication. Sends no notifications.
- **Save reviewed changes in one go** (`apply_rota_changes`): a set of moves, copies, new shifts, removals, days off and leave is saved together or not at all, under the manager's own permissions.
- **Validation rules** (`rota_settings.validation_rules`): each check (leave, unavailability, day off, rest between shifts, breaks, weekly rest, over 48 hours, 48-hour average, skills, understaffing, over contract, blackout dates) can block, need an override, warn or be off.
- **Overrides** (`rota_overrides`): who overrode which check and why (3–300 characters). Cannot be changed or removed. New permissions `rota.override` and `rota.lock` (owner, admin and general manager by default).
- Security tests: `supabase/tests/rota_versions_test.sql` (10/10). The tests found that a reverted removal still showed to the person; fixed by migration `rota_history_withdrawn`.
- Migrations `rota_versions_history`, `rota_history_withdrawn`. The screens that use these come in the next steps.

### Added — 03/12/2026 · Dashboard "Who's working today" and rota quick edits (owner request)
- **Who's working today:** shows up to 6 people, then an underlined "Show more" link reveals everyone. Each person has a status with its own colour, dot and words: working (green), on break (amber, from an open break when Time & attendance is on), starting later (blue), on leave (new violet `leave` colour, approved leave today, including people with no shift), not clocked in (red) and finished (grey). A key above the list counts each status.
- **Rota week grid, cell menu (managers):** every person/day cell has a "⋯" menu to add a shift for that person and day, record leave starting that day (approved at once, optionally turning their shifts on those days into open shifts), or mark/remove a **day off**.
- **Shift menu (managers):** every shift has a "⋯" menu to change the person, make it an open shift, open the full editor, or remove it (with confirmation).
- **Days off:** new table `rota_days_off` (not leave: no allowance, not paid). Shown as "Day off" on the grid and in the shift form's who's-free notes; adding a shift or leave on that day replaces it. People see their own; managers see and change them for the people they manage.
- Security tests: `supabase/tests/rota_days_off_test.sql` (9/9). End-to-end: `e2e/rota-quick.spec.ts` (cell menu add shift passed; the full run was stopped part-way at the owner's request).
- Migration `rota_days_off`.

### Changed — 03/12/2026 · Renamed to Taventra Hub, new logo (owner request)
- The product is now **Taventra Hub** everywhere people see it: page titles, sign-in and onboarding, the app shell, push notifications, the installable app name, reports, the platform admin and the docs. Earlier entries in this changelog keep the old name as history.
- New logo in the same minimal style: the three spokes now form a "T", with the amber hub where they meet, in the same rounded square and colours. Wordmark: heavy "Taventra", light "Hub". The browser and app icon use the same mark.
- Database text that showed the name (platform admin error, showcase demo procedures and briefing) updated by migration `rename_taventra_hub`. The current demo still shows the old name in one procedure, one briefing and its notifications until it is rebuilt.
- Not changed: Supabase Auth email templates and sender name, if they use the old name (external settings, not changed without permission); the landing page screenshots in `public/marketing` still show the old logo until they are retaken. Internal names people don't see: the repository, the Vercel project `fb-hub`, the Supabase project name, device storage keys (`fbhub.*`, so records waiting offline are not lost) and database setting names.

### Changed — 03/12/2026 · Showcase demo builder: countersigned checklists (after 5c approval)
- Yesterday's kitchen opening checks now include a fridge reading outside the range (its corrective action is shown resolved) and are left uncountersigned, so the demo login sees "Checklist to countersign" in the Action Centre and can try it. The checks from the day before are countersigned by the General Manager with a note.
- Photo evidence is not added to the demo (photos are files uploaded from a device, not database rows). Records kept: everything (no retention period set).
- The demo itself has **not** been rebuilt. A dry run (rolled back) produced the expected records.
- Migrations `showcase_demo_countersign`, `showcase_demo_countersign_fix`.

### Decided — 03/12/2026 · No automatic deletion of food safety records (owner decision)
- Records are kept until an owner deletes older ones from the Records page. pg_cron is not enabled.

### Added — 03/12/2026 · Phase 5c: food safety hardening
- **Offline temperatures and cleaning:** without a connection, a temperature reading or cleaning sign-off is kept on the device with the time it was made, a banner shows how many records are waiting, and they are sent when the connection returns (or with "Send now"). Each record carries its own id, so sending it twice saves it once. Device times are accepted up to 72 hours old; a clock more than 5 minutes ahead is refused. Cleaning signed off offline counts on the day it was done, so it is not marked late just because it was sent the next day. Records the server refuses (for example, equipment removed meanwhile) are listed as "Not saved".
- **Photo evidence:** an optional photo on out-of-range temperature readings, deliveries and cleaning sign-offs (needs a connection; a record made offline is saved without one). Photos are compressed on the device, kept in a private bucket and shown through 10-minute links on the Temperatures, Deliveries, Cleaning and Records pages.
- **Countersigning checklists:** a manager (`checklists.manage`) who did not complete a checklist can countersign it, with an optional note. Countersignatures are permanent and shown on the checklist and in its history. Completed checklists from the last 3 days with an answer outside the range appear in the Action Centre as "Checklist to countersign".
- **Keeping records:** on the Records page, owners choose how long temperature, delivery and cleaning records are kept (12 to 120 months, or everything), see how many records are older, and delete them (with their photos) after ticking a confirmation. Nothing is deleted automatically. Each deletion is written to the audit log.
- The device outbox code is now shared (`src/lib/outbox.ts`); checklist answers use it unchanged.
- **Tests:** `food_safety_5c_test.sql` 9/9; `food_safety_test.sql` 12/12 re-run; 5 new unit tests; `e2e/phase5c-food-safety.spec.ts`; `e2e/phase5b-food-safety.spec.ts` and `e2e/phase3.spec.ts` re-run and pass.
- Migrations `p5c_device_times`, `p5c_food_safety_photos`, `p5c_checklist_countersign`, `p5c_food_safety_retention`, `p5c_photo_cleanup_select`.

### Changed — 03/12/2026 · Showcase demo builder: food safety (after 5b approval)
- The demo builder now adds food safety records: 8 fridges, freezers, display and hot-holding units across both properties; two weeks of readings with two past problems (resolved) and one this morning (open); 11 deliveries, one rejected and one accepted with an issue; 7 cleaning schedules with a late sign-off and a missed day; a pest sighting (resolved) and a guest's foreign-body complaint. The pastry fridge has no reading today, so the Action Centre reminder shows after midday.
- The demo itself has **not** been rebuilt; it will include these records the next time the owner asks for a rebuild.
- Migration `showcase_demo_food_safety`. A dry run against the current demo (rolled back) produced the expected records.

### Added — 03/12/2026 · Phase 5b: food safety records
- **Food safety** (new module, recommended for restaurants and catering, so it is switched on when such a workspace is created; existing workspaces switch it on in Settings → Modules). Tabs: Temperatures, Cleaning, Deliveries, and for managers Equipment and Records.
- **Equipment temperatures:** a register of fridges, freezers, hot holding and display units with their limits per property. Choosing a type pre-fills a suggested limit (fridge 5°C, display 8°C, hot holding 63°C from FSA guidance; freezer −18°C as a common practice, not an FSA figure), which the business can change. Quick logging from a card per unit. A reading outside the limits asks "What did you do?" and opens a corrective action that managers are told about. Limits are copied onto each reading, so later changes do not rewrite history.
- **Deliveries:** goods-in checks with supplier, items, invoice reference, chilled and frozen temperatures, packaging and date checks, and an outcome (accepted, accepted with an issue, rejected). An issue must be described unless the delivery is accepted, and anything other than accepted opens a corrective action.
- **Cleaning schedules:** tasks by area or equipment with a daily, weekly or monthly frequency, method, chemicals and an optional link to a procedure (SOP Library). Staff sign off each period once; a missed period can be signed off late (with a note) for up to 7 days. Missed periods appear in the Action Centre.
- **Action Centre:** "Cleaning missed" and "No temperature logged today" (after 12:00, per unit).
- **Report an issue:** a Food safety issue now needs a category (customer complaint, suspected illness, pest sighting, foreign body, other). The form says not to record a guest's health or contact details.
- **Records for an inspection:** a printable page for a date range (up to 92 days) with temperatures, cleaning, deliveries, food safety issues and the related corrective actions. It gathers what was recorded and says it is not a certificate.
- Temperature logs, deliveries and sign-offs cannot be edited or deleted; who and when are set by the server.
- **Tests:** `food_safety_test.sql` 12/12; `rls_stage_c_test.sql` 14/14 and `rls_phase3_test.sql` 15/15 re-run; 7 new unit tests; `e2e/phase5b-food-safety.spec.ts`.
- Migrations `p5b_food_safety`, `p5b_action_centre`, `p5b_cleaning_start_date`.

### Changed — 03/12/2026 · Showcase demo: rebuilt only on request (owner decision)
- The demo is not rebuilt automatically. It is rebuilt only when the owner asks.

### Fixed — 03/12/2026 · Slow buttons and pages (owner report)
- Cause: database security rules (RLS) re-checked permissions, departments and people for every single row, about 1 ms a row. In a 70-person business the rota took 1.4 s and timesheets 1.2 s to read, and every button that saved something waited for the page to be read again.
- Fix: the rules now work out once per query which organisations, locations, departments and people you can reach, then compare each row with that list. The rules themselves are unchanged.
- Measured on the demo business: reading shifts 4 s → 30 ms, timesheets 2.3 s → 20 ms, the audit log 2.5 s → 20 ms; all reads 35–50× faster. Actions such as Approve went from 1.3 s to 0.4 s, measured from a test machine that adds about 130 ms per database call; on Vercel next to the database they are quicker still.
- Proved equivalent before applying: about 13,400 old-versus-new checks for all 73 users, every organisation, location, department, membership and permission (0 differences); and the rows every role can see in all 71 tables before and after (0 differences). `rls_core_test` 17/17 and `rls_stage_d_test` 10/10 pass.
- Migrations `rls_set_based_checks`, `rls_set_based_policies`.

### Added — 03/12/2026 · Showcase demo account: Oakmere House Hotel & Brasserie (owner request)
- A permanent, fully working demo business for prospective customers: two properties (hotel and brasserie), eight departments, 70 people (the demo login plus 69 fictional staff: a General Manager, duty managers, a Head Chef, department managers, supervisors and team members).
- Five weeks of rotas (two past weeks, this week, two weeks ahead; the last part is still in draft), open shifts, a rota template, timesheets with breaks, leave and absence, availability, 15 tasks, 8 checklists with recent runs and a corrective action, 6 procedures, handovers, incidents, briefings, onboarding, certificates and skills.
- Allergens: 4 suppliers, 24 ingredients, 5 sub-recipes and 12 dishes across Breakfast, Starters, Mains, Desserts and Bar snacks. Nine are approved, two need review after an ingredient change, one is not yet approved, and staff read confirmations are included.
- The demo login holds every permission, including the Head Chef's allergen permissions (a demo-only exception), so visitors can change everything. HR & Pay is switched off because it needs two-step sign-in, which a shared login cannot use.
- Every page shows a "Demo account" banner. `private.build_showcase_demo()` rebuilds the demo from scratch (it can only be run by the platform, not from the app).
- Migrations `showcase_demo`, `showcase_demo_fixes`, `showcase_demo_absence_note`.

### Changed — 03/12/2026 · Allergens: Head Chef only (owner decision)
- **Only the Head Chef** adds and changes suppliers, ingredients, dishes, sub-recipes and their allergens, and approves allergen information. Every other person — owners and managers included — can only read the approved information, confirm they have read changes, and print or download the chart.
- New **Head Chef** role in every workspace (existing ones included), with the Department Manager's permissions plus allergen management and approval. Owners and admins appoint a Head Chef in Settings → People (invite, or change someone's role) with the new `allergens.assign` permission, which does not let them change allergen information. The allergen permissions cannot be given to any other role, including custom roles.
- Approval no longer needs a Kitchen department assignment; the Head Chef role is the rule.
- Owners and admins see "Only the Head Chef changes allergen information" on the allergen pages, with a link to People. Wording now says "the Head Chef" where it said "a manager".
- **Tests:** `allergens_test.sql` 11/11 (new A11); `rls_core_test.sql` 17/17 and `rls_phase2_test.sql` 14/14 re-run (P13 updated: Allergens no longer depends on Menu Knowledge, so it now checks Rota → Time & Attendance); `access_demo_test.sql` passed; `e2e/phase5a-allergens.spec.ts` rewritten (the owner appoints Sam as Head Chef, Sam does the allergen work, the owner is read-only), with `phase2` and `stage-d` re-run.

### Added — 03/12/2026 · Phase 5a: allergens and recipe change control
- **Allergens** (Knowledge → Allergens; the Allergen Management module is recommended for restaurants and catering businesses and switched on when such a workspace is created; other workspaces can switch it on in Settings → Modules). Tabs: Look up, Chart, and for managers Dishes, Ingredients, Suppliers.
- **Ingredients:** the 14 allergens with the FSA names (docs/ALLERGEN_SOURCES.md). Each is Contains, May contain, Not present or Not checked; "Contains" cereals containing gluten or tree nuts must name which ones; "May contain" needs a reason. Records where the information came from (spec sheet, label, supplier statement), who checked it and when, the full ingredient list, the supplier and a specification sheet (private upload, PDF or photo, 10 MB).
- **Dishes and sub-recipes:** add ingredients and sub-recipes (with an optional "part of the dish", such as Sauce), and kitchen cross-contact risks with a reason. F&B Hub works out **suggested** allergens; a manager must check and approve them.
- **Approval:** needs the new `allergens.approve` permission and Kitchen or every-department access, a ticked confirmation, and every ingredient checked. Each approval is a new version that cannot be changed, with approver, date, note and a breakdown by component.
- **Change control:** changing an ingredient, a recipe line, a sub-recipe, cross-contact or the dish details marks approved dishes **Needs review**; staff keep seeing the last approved version, marked as under review. Re-approval notifies everyone; staff confirm they have read it.
- **Staff lookup:** approved dishes only, by category, with search, "Contains / May contain", who approved it and when, and "Always check with the kitchen or a manager before serving someone with an allergy. Do not guess."
- **Chart:** all 14 allergens for every approved dish, printable with the version and date, and as CSV.
- **Action Centre:** allergen information to review, dishes to approve, allergen changes to read.
- **Dashboard:** the "Allergen changes" card now shows approved dishes, dishes to review and dishes not yet approved.
- **Permissions:** `allergens.manage` and `allergens.approve` for Owner, Admin, General Manager and Department Manager.
- **Tests:** `allergens_test.sql` 10/10; `rls_phase3_test.sql`, `rls_phase4_test.sql`, `rls_stage_c_test.sql` and `access_demo_test.sql` re-run and passed; unit tests for the allergen helpers; `e2e/phase5a-allergens.spec.ts` (with `phase3` and `stage-c` re-run).

### Added — 03/12/2026 · Phase 5 Step 0: allergen rules from official sources
- New `docs/ALLERGEN_SOURCES.md`: the 14 allergens quoted from Annex II of Regulation 1169/2011 (legislation.gov.uk), the FSA's plain names and examples, legal duties for non-prepacked food, the FSA's 2025 best practice, "may contain" (PAL), free-from and gluten-free, PPDS, and the product rules Phase 5a will follow. Every fact links to its GOV.UK or legislation.gov.uk source, read 03/12/2026.
- Compliance checklist: 4.3 partly evidenced (England, Wales, Northern Ireland); new 4.5 (Food Standards Scotland still to review), 4.6 (re-check sources — the UK–EU SPS Agreement may change the rules), 4.7 (allergen wording).
- Environment: the owner approved adding www.food.gov.uk, www.gov.uk, www.legislation.gov.uk and assets.publishing.service.gov.uk to the session's allowed hosts for this research.

### Approved — 03/12/2026
- Owner approved Stage H3 (H3a, H3b, H3c) and Stage H4.

### Added — 03/12/2026 · Stage H4: department rotas, training shifts, naming someone on an open shift (owner request)
- **Department managers plan only their own department.** A rota manager assigned to one department at a property (for example a Department Manager limited to the Kitchen) sees drafts, adds, changes, removes and publishes shifts, templates and staffing levels only in that department. Assigning them to more departments (Settings → People) opens those too. Owners, admins, managers, general and duty managers, and anyone assigned to the whole property still plan every department. Property-wide shifts (no department) need whole-property access. Staff see the published rota as before.
- The rota week, day view, shift form and shift page show a department manager only **their departments and their team**; a department is required on their new shifts. A department-limited manager can only put people from that department (or whole-property staff) on its shifts — checked in the database.
- **Training shifts:** tick **Training shift** on any shift. The person is paid at their normal rate; training is marked on the rota, day view and My shifts, **not counted as cover** in staffing levels or the staffing chart, and shown **apart from the department's labour cost**: a training line on the rota labour cost and overview card, training columns in Pay & payroll and the payroll CSV (already included in worked pay, so the totals do not change), a training column in the labour cost by department report, and a new **Training shifts** report in Workforce → Reports showing who was rota'd and paid for training, by department (pay only for people with pay access and two-step sign-in; viewing it is logged). Templates and "Copy last week" keep the training mark.
- **Name someone on an open shift:** on the week and day views, each open shift has an **Assign to someone** picker listing free people from the shift's department (not on approved leave, no overlapping shift). Managers who plan every department can also pick someone from another department to cover. Pending claims on that shift are declined. "Open shift (anyone can claim)" is still available.
- **Tests:** `rota_h4_test.sql` 8/8; `rota_test.sql`, `rota_h1b_test.sql`, `workforce_h3c_test.sql`, `payroll_checks_test.sql`, `hr_pay_test.sql` and `rls_stage_d_test.sql` re-run and passed; `scope.test.ts`; `e2e/stage-h4.spec.ts`.

### Added — 03/12/2026 · Stage H3c: more rota views, staffing chart, availability approval, workforce reports, overview additions
- **Rota week:** a totals panel for managers (rota hours against a **target** = the contracted hours of the people shown, shifts, open shifts, people working, not published) and **sorting** (by name, most hours first, earliest start). Everything stays in the URL.
- **Staffing through the day** (day view, managers): people on duty each hour against the staffing levels set for that weekday, with the short hours marked and the same figures as a table.
- **2 weeks and Month** views: a read-only overview of the property's rota, one row per person and one column per day, with hours per person and per day, open shifts and approved leave. Each day opens the week view.
- **Availability approval** (Rota → Staffing levels and settings, off by default): new availability waits in **Approvals** (tick the entries, approve or decline them together, optional note) and is used for the rota only once approved. People can give availability a start and end date. Managers are notified; the person is told the decision.
- **Workforce reports** (Workforce → Reports), each section only with the right access: **attendance** (late, left early, no clock-in, recorded absences, with "use with care" wording; patterns are prompts for a conversation, never automatic decisions), **overtime** against contracted hours, **labour cost by property and department** and **pay rate changes** (pay access with two-step sign-in; viewing pay changes is logged), **rota changes** (from the audit log), **leave balances**, **qualifications** expired or expiring in 30 days and people with none, and **joiners and leavers**.
- **Overview:** labour cost this week (rota against clocked so far, pay access only), today's clock-ins at the property, and **birthdays coming up** — only for people who choose to share theirs on the Me page (day and month, no year; they can stop sharing at any time).
- **Tests:** `workforce_h3c_test.sql` 8/8; `rota_test.sql` 8/8 re-run; unit tests for the staffing chart, sorting, date ranges, report helpers and birthdays; `e2e/stage-h3c.spec.ts`.

### Added — 03/12/2026 · Stage H3b: ready for payroll, rota against actual, automatic approval
- **Ready for payroll?** on Pay & payroll: before anything is exported, F&B Hub lists what to fix. **Blocking** (the CSV can't be downloaded until fixed, checked again on download): still clocked in, timesheets not approved, approved hours or paid leave with no pay rate. **To check:** worked time more than 30 minutes away from the shift, time worked with no shift on the rota, more than 6 hours with under 20 minutes' break, and a finished shift with no time and no leave.
- **Payroll export** now shows contracted hours (a week), rota hours, approved hours, **paid leave hours and pay** (weekdays of the leave × hours a day × rate × the type's pay multiplier), and worked, leave and total gross.
- **Timesheets:** each entry shows its difference from the rota ("+15 min against the rota"). For a shift nobody clocked: **They worked it** adds the time exactly as rostered (linked to the shift, marked as added by a manager, still needs approval), or **Record an absence**.
- **Rota against clocked cost** on Timesheets (people with pay access and two-step sign-in): each day's rota cost, clocked cost and the difference. Totals only.
- **Automatic approval** (Clocking set-up, off by default): when someone clocks out and their time matches the published shift within a tolerance (5 minutes by default), with the Working Time break taken and clocked at the property, it is approved without a manager and labelled "Approved automatically".
- **Tests:** `payroll_checks_test.sql` 7/7; `hr_pay_test.sql` 12/12 and `time_attendance_test.sql` 9/9 re-run; `e2e/stage-i.spec.ts` extended.

### Added — 03/12/2026 · Stage H3a: types of leave and bank holidays (owner request: "everything you suggested from the table")
- **Types of leave** (Rota → Leave and absence), set per business: name, paid / unpaid / statutory pay (worked out by the payroll provider), pay multiplier, whether it uses the annual allowance, counts towards hours, needs approval, and whether staff can ask for it. Types in use can be archived but not deleted.
- **Nine UK defaults** for every workspace: Holiday, Bank holiday, Time off in lieu, Compassionate leave, Family leave (statutory pay), Unpaid leave, Other leave, Unplanned absence and No-show. **No sickness type**, following the owner's "collect less" decision: health information is special category data.
- **Bank holidays:** choose England and Wales, Scotland or Northern Ireland, add the standard dates for this year or next (worked out from the usual rules), and add or remove one-off days. The screen asks managers to check GOV.UK, because the government sometimes moves or adds a day. Bank holidays show on the rota week, day view and print.
- **Managers record leave or absences** for their team (for example a no-show), approved at once, and the person is told. Only a manager can withdraw it; the person can't cancel it.
- People choose a type when they ask for leave. Types that need no approval are approved straight away. The rota, day view, print and Approvals show the type's name.
- **Tests:** `leave_types_test.sql` 8/8; `bank-holidays.test.ts`; `e2e/stage-h3.spec.ts`. The GOV.UK bank holiday feed could not be reached from the development sandbox, so the dates are not downloaded.

### Added — 02/12/2026 · Stage I: HR & Pay, behind two-step sign-in (owner decisions: collect less, tiered access, separate encrypted and logged storage, MFA)
- **New module "HR & Pay"** (needs Staff Management). Owner and Admin get it; a new **HR & Payroll** role is available for a dedicated person. Two new permission keys: `hr.view` (personal details) and `pay.manage` (pay, labour cost, payroll export). Line managers get neither.
- **Personal details** on each staff record: legal name, date of birth, National Insurance number, address, emergency contact and payroll ID. **Not stored, by design:** bank details (the payroll provider keeps them), health or sickness information and other special category data. People fill in their own details from "My staff record".
- **Two-step sign-in (authenticator app, TOTP):** set up at **Two-step sign-in** (sidebar and the Me page). Anyone viewing or changing **someone else's** personal details or pay must have entered a code in this session; the database checks this, not only the screen. People with an app are asked for a code at every sign-in. Supabase's TOTP is free; SMS codes (a paid add-on) are not used.
- **Separate, encrypted, logged storage:** the data is in tables the app cannot query directly, only through checked database functions. National Insurance numbers are also encrypted with a key held in Supabase Vault, shown masked ("•• •• •• 56 C"), and shown in full only on request.
- **HR access log** (Workforce → HR access log): every view or change of someone else's details or pay, every full NI number shown and every payroll export, with who and when. Values are never written to the log.
- **Pay:** hourly or salary rates with a start date; changes add a new rate and keep the history. People see their own pay. Nobody can set their own pay.
- **Pay & payroll** page: everyone's current rate and a **payroll export** (approved timesheet hours × the rate in force each day, per property or all, CSV download). It's an estimate for the payroll provider: no holiday pay, tax, NI or pensions. F&B Hub does not run payroll.
- **Labour cost on the rota:** the week's estimated cost (rota hours × hourly rates, totals only) for people with pay access.
- **Fixes found while testing:**
  - Recommending HR & Pay to business types without Staff Management stopped new workspaces being created. It is now only recommended where Staff Management is (migration `hr_pay_recommend_fix`).
  - The NI error message used HMRC's "QQ" example, which isn't a valid prefix (migration `hr_ni_example`).
  - Supabase refuses a code check from a different IP address than its challenge (seen through this sandbox's network proxy; could also happen when a phone switches networks). The app now retries with a fresh challenge.
- **Tests:** `hr_pay_test.sql` 12/12 (no direct table access, self-service without MFA, MFA required for others, colleagues and managers refused, pay rules, export and labour cost figures, cross-tenant isolation, log access, module off); `e2e/stage-i.spec.ts`; `money.test.ts`.

### Added — 02/12/2026 · Platform admin: Businesses dashboard (owner request)
- **/admin** is now an F&B Hub staff area (platform admins only; everyone else gets "not found") with three tabs:
  - **Overview:** counts of businesses (active, suspended, demo, archived), people, pending access requests, and recent admin activity.
  - **Businesses:** search and filter (all, active, suspended, demo, archived) with owner, created date, people, properties and modules.
  - **Access:** the existing access requests and approved emails, moved here.
- **Business page:** key facts, switch modules on or off, extend or end a demo, **suspend** (a reason is required) or reactivate, and the admin history for that business.
- **Suspension:** members of a suspended business cannot open the workspace or reach its data (enforced in the database: `is_org_member`, `has_permission` and the tablet clock all exclude suspended businesses); they see a notice page instead. Nothing is deleted.
- **Metadata only:** admins see counts and settings, never a business's records (checks, rota, people's details).
- **Audit log:** every admin action (suspend, reactivate, module change, demo change, access approval or removal) is recorded in a private log that cannot be read or changed directly.
- **Migration** `platform_admin_businesses`; **tests** `platform_admin_test.sql` (6/6) and `e2e/platform-admin.spec.ts`. All 14 end-to-end suites pass on London.

### Changed — 02/12/2026 · Database moved to London (owner decision)
- New Supabase project **"F&B Hub app (London)"** (`eu-west-2`, Free plan, £0). The database was rebuilt from all 38 migrations and the `send-push` Edge Function redeployed. The old Ireland project is **paused**, not deleted, and can be restored for 90 days.
- **Started clean**, as chosen: no data or accounts were copied. The automated test accounts were recreated; the owner signs up again.
- **New migration** `push_function_url_setting`: push notifications read the Edge Function address from a setting instead of a hard-coded project address.
- **Verified on London:** all eleven end-to-end suites pass, and the Supabase security advisor shows the same known items as before.
- **Owner steps** to finish the move:
  - Vercel environment variables.
  - Supabase Auth site URL and redirect URLs.
  - The `VAPID_PRIVATE_KEY` Edge Function secret.

### Added — 02/12/2026 · Rota views: department colours, day view, filters and printing (owner request)
- **Department colours:** each department has a rota colour, chosen in Properties & Departments (teal, blue, violet, pink, red, orange, amber, green or grey). Existing departments got a colour from their type.
  - Shifts, the day view and the printed rota show it, together with the department name.
  - The colour palette is part of the design system (WCAG-safe edges and tints).
- **Rota toolbar:**
  - **Week or Day** view.
  - **Department filter** (all, one department, or shifts with no department).
  - **Group by** person, department, or stacked (everyone per day). workforce.com's public help documents its print grouping options (by team, by staff, no grouping, stacked); ours are matched in function only.
  - A colour key.
  - Settings stay in the web address, so a view can be bookmarked or shared.
- **Day view, "Who's working":** a timeline of every shift that day, coloured by department, with how many people are on, who is on leave and (for managers) who is unavailable. A day picker shows the number of shifts each day.
- **Print the rota:**
  - Any department or all, grouped by person or department.
  - **A4 landscape or portrait**, the whole week on one page or **one page per day**.
  - **Show leave and unavailability** and, optionally, **reasons**.
  - Managers can include draft shifts (marked).
  - Shows hours per person and when it was printed. Staff can print the published rota.
- **Compliance:** new `docs/COMPLIANCE_CHECKLIST.md`, the list of legal, security, data protection, employment and commercial items to check before a pilot. It includes the recommended approach for Stage I sensitive data. Every item is tagged [V]/[S]/[A], with sources.
- **Tests:** new `e2e/stage-h-views.spec.ts`; all eleven end-to-end suites pass.

### Added — 02/12/2026 · Stage H2: time and attendance (owner decisions: record location; tablet or QR code chosen per property)
- **Time & Attendance** module (needs Rota; switched on for every workspace) with new permissions "Clock in and out" (everyone) and "Set up clocking and approve timesheets" (Owner, Admin, Manager, General, Department and Duty Manager).
- **Each property chooses how staff clock in**, in **Clocking set-up**:
  - **QR code:** a printable poster. Staff scan it with their own phone (signed in), then press Clock in, Start break, End break or Clock out. The code proves they were at the poster, and a new code can be made at any time.
  - **Tablet:** a secret tablet link (shown once; a new link stops the old one). Staff tap their name and enter their own 4–6 digit PIN. Five wrong PINs lock that person for 15 minutes; easy PINs (1111, 1234) are refused.
- **Location:** the device's location is read **only at each clock event** (never tracked) and stored with it, along with its distance from the property. The property's position comes from "Use this device's location" or typed numbers, and the allowed distance is 25–2,000 m. Clocking further away is still recorded, but flagged, and managers are told.
- **Matched to the rota:** each clock-in is linked to the person's published shift. Managers are notified when someone clocks in more than 5 minutes late, clocks in away from the property, or works over 6 hours with under 20 minutes' break.
- **Timesheets** (per property and week): rota time against clocked time, breaks and paid time per entry and per person, flags (late, left early, over, short break, away from the property, didn't clock out, not on the rota), and shifts nobody clocked in for.
  - **Correct** an entry (the original times are kept and shown), **add missing time** (marked as added by a manager), **approve** one entry or the whole week, and **download CSV** for payroll preparation.
  - **Approved entries cannot be changed**, and nobody approves their own time.
- **Staff:** a clock card on the home screen, a **Clock in & out** page, **My time** (last two weeks, with approval status) and **Tablet PIN** on My shifts. The overview's "Who's working today" now shows who has clocked in.
- The site's `Permissions-Policy` now allows geolocation for F&B Hub's own pages (`geolocation=(self)`).
- New dependency: `qrcode` 1.5.4 (MIT), used to draw QR codes on the server.
- **Tests:** `supabase/tests/time_attendance_test.sql` (9/9), 72 unit tests, new `e2e/stage-h2.spec.ts`; all ten end-to-end suites pass.

### Added — 02/12/2026 · Stage H1b: rota planning, swaps and leave balances (owner request: match workforce.com's rota features)
- **Researched** workforce.com's public product pages (not its app) for the rota features it lists, and added the ones H1 lacked. The screens and wording are F&B Hub's own.
- **Staffing levels:** managers set how many people they need by day, time, department or role. The rota shows a **Staffing** row with rostered against needed (red when short).
- **Who's free when adding a shift:** each person shows if they're already working, on leave or unavailable that day.
- **Suggested people for open shifts:** the shift page ranks the team. People who are free come first, then those furthest below their contracted hours. Reasons shown: already working, on leave, unavailable, under 11 hours' rest, over 48 hours.
- **Fill open shifts:** one button gives each draft open shift to the best free person, and leaves it open if nobody is free without a Working Time problem.
- **Drag and drop** on the week grid moves a shift to another person or day; holding Alt or Ctrl copies it. The shift page still does the same by keyboard.
- **Templates:** save a week as a named template and add it to any week as drafts. **Repeat weekly** (up to 12 weeks) when adding a shift. **Break start time** on shifts.
- **Shift swaps and cover:** staff offer a shift to a named colleague or to anyone at the property. A colleague takes it, optionally giving one of their own back. A manager approves it in **Approvals**, unless the business has switched approval off in Rota settings. Everyone involved is told at each step.
- **Leave balances:** annual leave days per person (business default 28; leave year start month in Rota settings). **My shifts** shows days left, booked and waiting.
- **Who's working today** on the manager overview, and **Download this week (CSV)** from the rota.
- **Tests:** `supabase/tests/rota_h1b_test.sql` (7/7; `rota_test.sql` still 8/8), 64 unit tests, new `e2e/stage-h-planning.spec.ts`; all nine end-to-end suites pass.

### Added — 02/12/2026 · Redesign Stage H1: rota, leave and Working Time checks
- **Rota & Leave** (new menu entry and staff phone tab; module switched on for every workspace): a week grid per property with an open-shifts row, approved leave, each person's weekly hours and warning marks; phones get a day-by-day list.
- **Managers** (new permission "Manage the rota": Owner, Admin, Manager, General, Department and Duty Manager) add shifts as drafts (overnight shifts supported), edit or delete them, **copy last week**, and **publish** the week. Publishing tells each person; changing or deleting a published shift tells them too. A person can't be given two overlapping shifts or a shift at a property they don't work at.
- **Open shifts:** staff claim them from the rota; the manager gives the shift in **Approvals**, and the person is told either way.
- **Leave:** staff ask for annual, unpaid or other leave from **My shifts**; managers approve or decline in **Approvals** with an optional note. Approved leave shows on the grid. Staff can cancel a pending request, or approved leave that hasn't started.
- **Availability:** staff record regular times they can't work; managers see them on the grid.
- **Working Time warnings** (planning aid, not legal advice; adult workers): under 11 hours' rest between shifts, over 6 hours with less than a 20-minute break, no 24-hour rest in the week, over 48 hours in the week or on average over 17 weeks without a recorded opt-out, a shift on approved leave or when someone said they're unavailable. **Working Time settings** record a signed 48-hour opt-out and contracted hours per person.
- **Staff home:** "Your next shift" card. On staff phones the **Rota** tab replaces the Briefing tab; today's briefing stays at the top of Home and the briefings list is under Me.
- Deferred to **H2:** clocking in and out, timesheets against the rota, shift swaps, labour cost (needs pay rates from Stage I). Young-worker limits need date of birth (Stage I).
- **Tests:** `supabase/tests/rota_test.sql` (8/8), 55 unit tests (Working Time rules), new `e2e/stage-h.spec.ts`; all eight end-to-end suites pass.

### Changed — 02/12/2026 · Faster page opening (owner report: buttons lag)
- **Cause found by measurement:** opening a page made 7–8 database calls one after another, including two full sign-in checks with the Auth server, and the browser's background pre-loading of menu links repeated all of it. Nothing appeared until the server had finished.
- **Sign-in is now checked locally** (`getClaims()`), verifying the session token with the project's public ES256 key instead of calling the Auth server on every request. The database still applies the same token.
- **One database call** (`workspace_context()`) replaces the profile, organisation, membership, permissions, modules, organisation list, unread count and assignments lookups.
- **Instant feedback:** a loading skeleton (`/app/[org]/loading.tsx`) appears as soon as a link is tapped.
- **Measured locally** (this sandbox adds ~170 ms per database call): tapping a menu item went from 1.3–1.9 s to 40–70 ms; a full page load from 1.5–2.5 s to 0.6–1.2 s; end-to-end suites run about twice as fast.
- Pages that someone may not open still show "Page not found"; because pages now stream, the status code may be 200 instead of 404 (the page is marked noindex). Tests now check what the person sees.
- **Tests:** new `supabase/tests/workspace_context_test.sql` (4/4); all seven end-to-end suites pass.
- **Hosting (owner, 02/12/2026):** the Vercel Function Region was moved from South America to London (lhr1), next to the database in Ireland.

### Changed — 02/12/2026 · Reports from the day you started (owner request)
- Reports now offer **Since you started** (from the day the business's workspace was created) and **Choose dates** (any range from that day to today), as well as the last 7, 30 and 90 days. The page says how far back reports go.
- Long periods stay readable: the chart shows days up to about three months, weeks up to two years, then months; "Show as a table" and the CSV follow the same period (the CSV keeps every day).
- The report function accepts periods of up to ten years and never starts before the business did (migration `20261202133701_reports_since_start`). `reports_test.sql` updated (7/7).

### Added — 02/12/2026 · Redesign Stage E: reports and performance
- **Reports & Performance** (new menu entry, module switched on for every workspace): the last 7, 30 or 90 days, for the selected property or all your properties.
  - **Checklists and temperatures:** checklists done and done on time (against the schedule, so missed checklists count), a daily chart of the share done, the most-often-missed checklists, temperature readings out of range, and the typical time to fix a corrective action.
  - **Tasks:** completed, completed on time, overdue now.
  - **Issues:** reported, resolved, typical time to resolve, open now, by type.
  - **Handovers:** acknowledged and typical time to acknowledge. **Briefings:** published and confirmed as read.
  - **Download CSV** of the same figures plus the daily series (opens correctly in Excel).
- **Who sees it:** the new permission "View reports" (Owner, Admin, Manager, General/Department/Duty Manager, Supervisor; not Team member). Every figure counts only the properties and departments the person can see, so a Department Manager's report covers their department.
- "Typical" times are medians. Reports show what was recorded; they are not proof of legal compliance, and the page says so.
- **Tests:** new database suite `reports_test.sql` (7/7); new end-to-end test `e2e/stage-e.spec.ts`.

### Changed — 02/12/2026 · Clean light look on desktop, new screenshots
- **Light by default:** the app now opens in Light whatever the computer's setting. Dark and System (follow the device) are still available under the theme switch.
- **White side menu:** the desktop menu is white with a thin border instead of dark navy, matching the phone. The active page is highlighted in the brand colour. The menu panels on the Me and More pages match.
- **New landing-page screenshots** of the current app: the manager Overview on the laptop, a team member's phone with today's briefing and Report an issue, reporting an issue, and a checklist with an out-of-range fridge reading. The modules list now includes issues and incidents, daily briefings and phone alerts.
- Fixed: the left phone picture on the landing page had an empty dark band at the bottom.
- **Sign-in page:** the dark left-hand panel (desktop) now shows a collage of hospitality photos (a chef plating under heat lamps, plates at the pass, a hotel bedroom, a restaurant dining room) with the F&B Hub staff app on a phone. Photos are from Unsplash under the Unsplash Licence (free commercial use); credits in `public/auth/CREDITS.md`.

### Added — 02/12/2026 · Redesign Stage D: manager experience and department-level access
- **New Overview for managers:** headline numbers for the selected property (checks today, open tasks with overdue, open issues with urgent, items waiting for you), today's priorities from the Action Centre, and a **Departments today** panel showing open issues and tasks per department. Your chosen widgets still appear below.
- **Approvals inbox** (`/approvals`, in the menu with a count): procedures to approve or send back with a note, handovers to acknowledge, and issues nobody owns yet ("I'll take it").
- **Manager phone tab bar:** Overview, Briefing, Approvals, Tasks and More. Frontline staff keep Home, Tasks, Briefing, Alerts and Me.
- **New role templates:** General Manager (every department at their property), Department Manager (one department) and Duty Manager (whole property for a shift). Added to existing workspaces too. The existing roles are unchanged.
- **Department-level access:** on a person's page (Settings → People), "Where they work" now offers "Whole property" or "Only <department>" for each property. Someone limited to one department, whose role can't see every department, sees only that department's tasks, issues, handovers and team (plus anything not tied to a department), and is only notified about those. A new permission, "See every department at the properties they work at", is given to Owner, Admin, Manager, General Manager and Duty Manager. Everyone's current access is unchanged until a department is chosen.
- **Tasks** can now belong to a department ("Property or department" on the new-task form).
- **Tests:** new database suite `rls_stage_d_test.sql` (10/10); Phase 3, Stage C and staff-record checks re-run and passing; new end-to-end test `e2e/stage-d.spec.ts`; all six end-to-end suites pass.
- Invitations still choose a property only; set a department on the person's page after they join.

### Added — 02/12/2026 · Push notifications to phones (Stage C, owner approved Option A)
- **Notifications on this device:** a switch on the Me page (and More, for managers) turns on alerts for that phone or computer, so people are told about new issues, assignments, resolved reports, briefings, tasks and handovers even when F&B Hub is closed. Only a short title shows on the lock screen; details open in the app. On iPhone and iPad the app must first be added to the Home Screen.
- **How it works:** new notifications are passed by ID to a Supabase Edge Function (`send-push`), which reads them itself, sends each one at most once and removes devices that have expired. The private push key is a Supabase secret; the app has no privileged database key. No paid service is used.
- **Live:** the private key is saved as a Supabase secret, and the full chain (database trigger → Edge Function → signed push → expired device removed) was checked against Google's push service on 02/12/2026. The Edge Function's service role was given only the table rights sending needs (earlier security work had removed its defaults).
- **Fixed:** on phones, the Notifications page could become wider than the screen and push the tab bar off the edge.
- **Tests:** new database suite `push_test.sql` (5/5); the Stage C end-to-end test now also checks the Me page.

### Added — 02/12/2026 · Redesign Stage C: staff phone experience, issues and briefings
- **Staff home:** people who work shifts (no team-management permissions) now get a phone-first home instead of the manager overview. It shows today's briefing with an "I've read this" button, a large **Report an issue** button, their own tasks, today's checks, their open reports and anything waiting for them. Decided by permissions, never by role name.
- **Staff tab bar on phones:** Home, Tasks, Briefing, Alerts (with an unread count) and Me. The new **Me** page shows who you are, where you work, a link to your staff record and everything else in the app.
- **Issues and incidents (new module, on by default):** report an issue from a phone in seconds, with type (maintenance, accident or injury, guest complaint, stock, food safety, security, other), urgency, property, department and an optional photo. Managers at that property are notified (marked urgent for high and critical). Managers see a register (Open, Resolved, Mine), assign an owner and resolve it with a note of what was done; the reporter is told. Photos are kept in a private bucket and can only be viewed by people who can see the report. The register is a record-keeping aid and does not replace legal reporting duties.
- **Daily briefings (new module, on by default):** managers publish a briefing for a property, a department or (with access to every property) everyone, for today or up to two weeks ahead. Staff are notified and confirm they've read it; managers see who has. Published briefings can't be edited, only archived.
- **Action Centre:** now includes open issues (unassigned ones for managers, plus anything assigned to you) and briefings you still need to read.
- **Navigation:** "Daily Briefings" in Operations; "Incidents & Handovers" opens the issue register, with Issues / Shift handovers tabs.
- **Demo:** the sample hotel now includes two reported issues and today's briefing.
- **Tests:** new database suite `rls_stage_c_test.sql` (14/14); `access_demo_test.sql` checks the new demo data; new end-to-end test `e2e/stage-c.spec.ts` (phone viewport: staff home, acknowledge, report with photo, manager resolves, reporter notified).

### Changed — 02/12/2026 · Access by approval, demo, new landing page, Training removed (owner decisions)
- **Training removed permanently:** courses, quizzes, assignments and procedure-triggered training are gone from the app and the database. No training data existed. Certificates, skills and onboarding stay under Workforce.
- **Access by approval:**
  - New workspaces can only be created by people with an access grant, or by a platform admin.
  - Visitors use **Request access**. The platform owner approves or declines requests on **/admin**.
  - Invited staff still sign up through their invitation link.
  - Without access, people see a "Your access isn't set up yet" screen.
- **Try the demo:**
  - Each visitor gets a private sample hotel: The Harbour Hotel and Quayside Bistro, with today's checks, an out-of-range fridge, tasks, procedures, a handover and team records.
  - It uses a Supabase anonymous sign-in and is deleted after 24 hours.
  - Demo workspaces can't invite anyone, and show a demo banner.
- **New landing page:** real screenshots in laptop and phone frames, sections for managers and teams, the modules, how access works, and buttons for Try the demo and Request access. There is no public sign-up and no online payment.
- **Clearer corrective-action titles:** e.g. "Walk-in fridge: 8°C (safe range 0 to 5°C)".
- **Default property:** the earliest-created property becomes the default.
- **Tests:** new access and demo database suite; Phase 4 suite rewritten for staff records (8/8); new end-to-end test `e2e/access.spec.ts`.

### Changed — 02/12/2026 · Redesign Stage B: layout and navigation
- **Sidebar:** grouped into Operations, Knowledge and Administration. Overview, Tasks & Workflows, Workforce, Incidents & Handovers, SOP & Knowledge, Properties & Departments, Settings & Permissions. 240px wide, collapsible to icons (remembered on the device). All existing URLs keep working.
- **Section tabs:** Tasks / Checklists / Action Centre under Tasks & Workflows; People / Skills matrix / Onboarding steps / Training under Workforce.
- **Header:** "Current property" selector for people working at more than one property (remembered per organisation; only offers properties the person may use), breadcrumbs, global search, notifications.
- **Property-specific lists:** today's checklists, handovers and open issues, tasks (plus tasks not tied to a property), the team list and the dashboard widgets show the selected property. The Action Centre and notifications still cover every property the person can access.
- **Global search** (`/search`) across tasks, procedures, training courses, checklist templates and people. Every query runs as the user under row-level security.
- **Naming:** "Locations" are now **Properties** throughout the interface; the database is unchanged.
- **Phone:** shorter tab-bar labels; Notifications moved to the header bell (its page is kept).
- **Fixed:** dashboard cards were wider than the screen on phones.
- End-to-end tests cover property switching, the collapsed menu, search and breadcrumbs.

### Changed — 01/12/2026 · Redesign Stage A: Modern Enterprise visual system
- New owner-approved palette: deep navy, intelligence teal, soft grey. Text tones adjusted to pass WCAG 2.2 AA (see DESIGN_SYSTEM.md §A).
- Inter only (Plus Jakarta Sans and Instrument Serif removed); 8px buttons and inputs, 10px cards; borders instead of card shadows; 3px teal focus ring.
- Light / Dark / System theme switch in the sidebar and on the More page, applied before first paint.

### Decisions — 01/12/2026 · Experience redesign
- Owner approved the palette, the redesign before Phase 5, a rota plus onboarding and staff accounts (UK-adapted, comparable to workforce.com), and renaming Locations to Properties. AI budget is still open. See PROJECT_PLAN.md §3g and `docs/design/experience-proposal-2026-12.html`.

### Decisions — 01/12/2026 · Hosting
- Owner deployed F&B Hub to Vercel (Hobby plan, owner testing only) at https://fb-hub-eight.vercel.app. Vercel Pro (or an alternative) needs budget approval before any customer pilot.

### Fixed — 01/12/2026 · Vercel preview deployments (owner request)
- `vercel.json` declares the Next.js framework explicitly (the Vercel project was created when the repository held only Phase 0 documents, so it was not detected and the site served 404).
- Node pinned to 22.x so Vercel doesn't move to a new major version unannounced.
- Missing environment variables now fail the build with a message naming them and where to set them.

### Added — 01/12/2026 · Phase 4 (Staff & Training)
- **Team (Staff Management module):** team directory limited to the people at your sites; profiles with job title, employment type, start date, phone and manager notes (deliberately no date of birth, NI number, right-to-work documents, bank or health data).
- **Onboarding:** organisation-wide starter steps (with a suggested UK hospitality set) ticked off per person, with who/when recorded.
- **Certificates and training records:** add qualifications with issue and expiry dates; expired or expiring (30 days) certificates appear in the Action Centre; training records created by passing a course can't be edited or deleted.
- **Skills matrix:** organisation skills, levels (learning, competent, can train others) signed off by a manager, matrix view of who can do what.
- **Training Academy:** courses with short lessons and a multiple-choice quiz; immutable published versions with drafts; pass mark and optional validity period; answers are never sent to learners and scoring happens in the database; up to 10 attempts an hour.
- **Assignments:** assign courses to people at your sites with a due date; notifications; progress per course; cancel; overdue items in the Action Centre for learners and their managers.
- **Procedure-linked training (phase exit criterion):** a course can be linked to a procedure; when a new version of that procedure is approved, the course is assigned automatically to everyone who must read it.
- Dashboard "Training due" widget is now live; Training and Team in the navigation.
- Database: 3 migrations; 4 new permissions; Staff and Training modules made available; 14-check Phase 4 security suite; Phase 3 suite re-run.
- End-to-end test `e2e/phase4.spec.ts`; shared `RichText` moved to `src/components/ui`, `listTeam` to `src/core/people.ts`.

### Added — 01/12/2026 · Phase 3 (Daily Operations, Tasks, SOPs, Handovers)
- **Daily Operations:** checklist templates with immutable versions; tick, note, number, temperature (with safe range) and photo checks; daily, selected-day or any-time schedules with a due time; today's checklists per location; history.
- **Checklist runner** designed for phones: big touch targets, progress bar, per-answer save status. **Works offline**: answers are kept on the device (per user), sent automatically when the connection returns, never duplicated (client-generated IDs), and timed by when they were actually done.
- **Corrective actions:** an out-of-range reading automatically raises one and notifies people who can resolve it; resolving requires a note of what was done.
- **Tasks:** one-off, daily or weekly tasks assigned to a person or a role, with priority, due date, location and comments; completing a repeating task schedules the next one.
- **SOP Library:** procedures with categories, drafts, submit → approve/request changes → publish, immutable published versions, audience by role and location, read-and-acknowledge with progress per version.
- **Shift handovers:** summary plus typed issues (incident, maintenance, stock, guest…) that stay open until resolved, can be turned into tasks, and need acknowledgement by the incoming manager (not the author).
- **Action Centre (first version):** one prioritised list of overdue checklists, corrective actions, procedures to read or approve, overdue tasks and unacknowledged handovers, each linking to where it's fixed. On the dashboard and its own page.
- **Notifications:** in-app list, unread badge in the header and sidebar, mark all as read.
- **Evidence photos:** private `evidence` bucket (images only, 5 MB), paths prefixed by organisation, viewed through short-lived signed links; photos are compressed on the device before upload.
- Workspace-wide confirmation notices, so "saved/resolved" messages stay visible even when the form disappears.
- Dashboard: live Action Centre, Today's checks and Shift handovers widgets. Navigation: Checklists, Tasks, Handovers, Procedures, Action Centre, Notifications; "More" page on phones.
- Database: 5 migrations; 8 new permissions; four modules made available and recommended modules switched on for new organisations; 15-check Phase 3 security suite; core (17/17) and Phase 2 (14/14) suites re-run.
- End-to-end test `e2e/phase3.spec.ts` (including going offline mid-checklist).

### Added — 01/12/2026 · Phase 2 (Onboarding and modules)
- Invitations as secure single-use links (email-bound, 7-day expiry, withdrawable) with a public acceptance page and sign-up/sign-in pass-through.
- People: member list, role changes limited to roles you fully hold, location assignment, suspend/restore access.
- Locations: add/edit/archive sites, departments and outlets.
- Organisation: business profile editing and dashboard widget selection with a recommended set per business type.
- Roles: custom roles (optionally copied from another role) and a permission editor that never lets you grant what you don't hold; archive/restore.
- Modules: catalogue grouped by category with recommendations, dependency notes and the switch on/off mechanism (enforced in the database).
- Dashboard rendered from the organisation's widgets, including a live Departments card.
- Database: 2 migrations; 14-check Phase 2 security suite; core suite updated and re-run (17/17).
- Committed Playwright end-to-end test (`pnpm e2e`).

### Changed — 01/12/2026 · New visual identity "Linen & Ink"
- Original blend of five owner-selected references (glowsince, Sirvoy, HopSoftware, Elina PMS, FuseMetrix) — see DESIGN_SYSTEM.md.
- New palette (linen, ink, harbour teal, saffron, paprika), fonts (Plus Jakarta Sans, Inter, Instrument Serif italic), pill buttons, softer tinted shadows.
- Redesigned landing page (dark hero, saffron ribbon, live Action Centre preview, wave divider, module pills, CTA band), split-screen auth pages, dark app sidebar, mixed-weight headings, updated logo wordmark and app icon.
- Fixed horizontal overflow on phones.

### Decisions — 01/12/2026 (later)
- Licence confirmed as proprietary, all rights reserved (`LICENSE`, `package.json` `UNLICENSED`).
- glowsince.com reviewed; design adjustments proposed in DESIGN_SYSTEM.md §8 (awaiting approval).

### Added — 01/12/2026 · Phase 1 (Foundation)
- Next.js 16 + React 19 + TypeScript (strict) + Tailwind CSS 4 app with design tokens (light/dark), Inter + Fraunces fonts, base UI components and en-GB messages (next-intl).
- Supabase: 10 core migrations (tenancy, roles & permissions, entitlements, audit log, notifications, `create_organisation` RPC) with RLS and explicit grants; 17-check RLS test suite.
- Auth: sign-up with email confirmation, sign-in, forgotten/reset password, sign-out, email-link handler, session-refreshing proxy.
- Onboarding: create organisation with business types, workspace address and first location.
- App shell: responsive sidebar / bottom navigation driven by permissions, organisation switcher, dashboard with Action Centre placeholder, settings overview with module catalogue.
- Marketing landing page, PWA manifest and icon, security headers, CI workflow.
- Personal cloud environment "fb-hub" (allows only the project's Supabase API host).

### Decisions — 01/12/2026
- Phase 0 approved by owner.
- Supabase project "F&B Hub app" (`rsunrzmqwyklcxfbjdlz`) confirmed as the only project F&B Hub uses.

### Added — 01/12/2026 · Phase 0
- Environment inspection of GitHub repository and Supabase project (read-only).
- Market research, competitor analysis, product opportunities and MVP priority matrix.
- Architecture, database schema design, security policy, provisional design system, budget and project plan.
- `CLAUDE.md` permanent project rules, `README.md`, `.gitignore`.
