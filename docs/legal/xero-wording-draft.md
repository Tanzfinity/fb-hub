# Xero: wording for the solicitor to check

**DRAFT of 02/01/2027. Not published, and not for publishing until a solicitor has checked it.** The pages at `/legal` come from [`drafts/`](drafts/) and say nothing about Xero; they stay as they are until then. This is not legal advice. It names only "Taventra Hub": the details of a company go in when there is one.

Nothing here says that Xero has approved, checked or certified Taventra Hub. It has not.

## What the product does (the facts behind the wording)

| | What | When |
|---|---|---|
| Read | Name and currency of the organisation, its accounts, tracking categories, VAT rates and lock date; the profit and loss of the last 14 months | Once somebody connects it, every night |
| Read, if the business chooses it | The balance of each bank account in Xero, without bank account numbers | Every night |
| Read, if the business chooses it | Bills that are entered in Xero: supplier's name, number, dates, amounts, VAT, account and payments | Every night |
| Sent, if the business chooses it | Approved bills as drafts: supplier's name, number, dates, amounts, VAT, account, part of the business, the photos or files of the bill, a mark of ours ("Taventra Hub" and a code) and a link to the bill in Taventra Hub, which only the business's own users can open | Once a bill is approved, or when a person presses "Send to Xero" |
| Looked up | The suppliers in Xero with that name, and bills there that look the same, so that nothing is added twice | Just before a bill is sent |
| Taken away, if the business voids the bill here | The draft that we sent, and only while nobody has approved, paid or changed it in Xero | At the next round |
| Read back | Whether those bills were approved, paid, changed, voided or deleted in Xero | Every night |
| Never | Notes on a bill and the names of Taventra Hub's users are not sent. Nothing is approved or paid in Xero, and nothing that we did not send is changed there. Xero's payroll and the transactions of its bank accounts are not read | |

- Each business uses its own Xero, on its own agreement with Xero. Somebody there signs in on Xero's own page, and Taventra Hub never gets the password.
- Accounts can hold wages in total. In Taventra Hub only people with pay access see them.
- **Personal data:** a supplier can be a sole trader, and a bill or its photo can show a name, an address, a phone number or bank details. An account in Xero can be named after a person.
- **Disconnecting** deletes the key, the months that were only read and the bills that were read from Xero. What stays: months that somebody used in the profit and loss, bank balances already in the cash flow with the names of the accounts, the name of the organisation, and, for each bill that was sent, how it last stood (supplier, number, dates, amounts, payments) and which supplier and account people chose for it. Of a bill that was only read from Xero, its number in Xero's system, day, total and a mark of the supplier stay (a code that recognises the same supplier in this business again; the name can't be read from it, but somebody who has the whole database could test a name that they already know), without the supplier's name, invoice number or account, so that the profit can say which months are without it. Questions about a bill that were still open go, with the bills of Xero that they showed. Bills already in Xero stay there, and the business deletes them there.
- **AI:** nothing that was read from Xero, or sent there, is given to the Assistant or to any AI provider.

## 1. What a business agrees to when it connects (proposed: above the button "Connect to Xero", and in the DPA, clause 3.2)

> By connecting Xero you tell Taventra Hub to read your organisation's accounts from Xero, and, only if you switch it on, to read bank balances and bills and to send your approved bills there as drafts, with their photos. You confirm that you may give this access for that organisation. You can disconnect at any time. Xero's own agreement with you applies to what is in Xero.

> The figures that Taventra Hub shows are estimates for managing your business. They are not statutory accounts, and they don't replace your accountant.

## 2. Privacy notice (proposed: a line in section 2.2, and one in section 7)

> If the business you deal with connects its accounting software, Taventra Hub reads its accounts there and, if the business chooses it, sends its bills there. A bill can name a supplier who is a person, such as a sole trader. We do this for that business and on its instructions: it is the controller, so ask it first about your information.

## 3. Sub-processors page (proposed: a new part, "Systems that your business connects")

> Your business can connect its own account with another company, such as its accounting software. That company then gets or gives information because your business told us to, under your business's own agreement with it. We don't choose it and it doesn't work for us, so it isn't our sub-processor. We name it here so that you know where information goes.

| System | What goes there | What comes from there |
|---|---|---|
| Xero (accounting) | Approved bills as drafts, with their photos, if your business switches that on | Accounts, and bank balances and bills if your business chooses that |

## 4. Data processing agreement, Annex 1 (proposed: to add)

> **Accounting software that the Customer connects:** names and contact details of suppliers who are individuals, as they appear on bills and their photos; totals of wages in the accounts. Purpose: to compare the Customer's figures with its accounts, to forecast its cash, and to send its bills to its accounting software.

## 5. Questions for the solicitor

1. Is Xero a sub-processor, a separate controller, or the Customer's own processor here? The wording above takes the last. If it has to be listed as a sub-processor, 30 days' notice to customers is needed first.
2. Is the instruction in part 1 enough as a "documented instruction", given by a person who may manage Finance and connections? Does the business's owner have to accept it?
3. Where is Xero's data held, and is a transfer out of the UK by the Customer or by us? Not researched.
4. Is it right that showing a **balance from the accounts** is not an "account information service" under the Payment Services Regulations 2017? Taventra Hub reads what the business's books say, never the bank itself.
5. May months that were used, the last state of a bill that was sent, and the day and total of a bill that was read, be kept after a business disconnects? Xero's terms were not found to say, and could not be opened from here.
6. Xero's developer platform terms: may Taventra Hub accept them before there is a registered company? They are said to ask for notice of a security incident **within 24 hours** [S]. That is shorter than the 72 hours for the Information Commission, and a customer has to hear as well. Does our incident plan, and the DPA, have to say so?
7. Photos of bills go to Xero as they are. Does the business need to tell its suppliers?
8. May the name "Xero" and its logo be used on our pages, and with which words? Xero's brand page could not be opened from here.

## 6. Questions for the accountant

1. Are figures split by a tracking category fit for comparing properties, when part of the costs has no property?
2. Is "Balance in Xero" clear enough, when the books can differ from the bank?
3. May a line of up to 10p on the rounding account be added to a draft, when Xero works out the VAT differently from the supplier?
4. Are credit notes sent and used in the right way?

## Evidence

Facts about the product: the code of Finance Part 5 and [SECURITY.md §1bh](../SECURITY.md) [V]. Facts about Xero's terms: search summaries only [S]; its site could not be opened. They must be read in full before the first real business connects (`docs/ACTIVATION.md` §9).
