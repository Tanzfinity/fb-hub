# Finance: the example month, worked out by hand

Fernhill Hotels is a made-up business for the local test database (`scripts/local-app/seed-finance.sh`, never live). November 2026 was worked out here first, from what was sold, bought and worked. The seed then types the takings, bills, monthly costs, hours and pay, and stops unless Taventra Hub comes to every one of these amounts, to the penny. The same amounts are in `scripts/local-app/finance-example.json`, which `src/modules/finance/key-figures.test.ts` also checks. All amounts are without VAT.

## Where the amounts come from

| | Fernhill House | Fernhill Kitchen |
|---|---|---|
| Rooms | 40 rooms, 28 sold each night: 840 of 1,200. £2,940.00 × 30 = **£88,200.00** | None |
| Food and drink | £1,550.50 × 30 = **£46,515.00**, 50 covers × 30 = 1,500 | £1,980.00 × 30 = **£59,400.00**, 66 covers × 30 = 1,980 |
| Events | 2 × £3,200.00 = **£6,400.00** | None |
| Hours for each person | 20 shifts × (7 hours − 30 minutes) = 130 | the same |
| Pay for each person | 130 × £13.00 = £1,690.00 | the same |
| Employer costs for each person | National Insurance (£1,690.00 − £417.00) × 15% = £190.95; pension (£1,690.00 − £520.00) × 3% = £35.10; together £226.05 | the same |
| People | Rooms 11, food and drink 10, shared 5 | 14 |

## From the sales down

| | House | Kitchen | The business itself | Whole business |
|---|---:|---:|---:|---:|
| Room sales | 88,200.00 | | | 88,200.00 |
| Food and drink sales | 46,515.00 | 59,400.00 | | 105,915.00 |
| Event sales | 6,400.00 | | | 6,400.00 |
| **Total sales** | **141,115.00** | **59,400.00** | | **200,515.00** |
| Food bought | 11,240.35 | 14,850.00 | | 26,090.35 |
| Drinks bought | 3,105.90 | 4,455.00 | | 7,560.90 |
| **Gross profit** | **126,768.75** | **40,095.00** | | **166,863.75** |
| Wages | 43,940.00 | 23,660.00 | | 67,600.00 |
| Employer costs | 5,877.30 | 3,164.70 | | 9,042.00 |
| Laundry | 2,960.00 | | | 2,960.00 |
| Guest supplies | 1,260.00 | | | 1,260.00 |
| Booking commissions | 9,702.00 | | | 9,702.00 |
| Card fees | 1,980.45 | 712.80 | | 2,693.25 |
| Energy | 5,480.20 | 1,690.00 | | 7,170.20 |
| Marketing | 1,900.00 | 310.00 | | 2,210.00 |
| Software | 620.00 | | | 620.00 |
| Cleaning | 840.00 | | | 840.00 |
| Repairs | 1,315.40 | | | 1,315.40 |
| Accountant | | | 2,400.00 | 2,400.00 |
| **GOP** | **50,893.40** | **10,557.50** | −2,400.00 | **59,050.90** |
| Rent | 9,500.00 | 5,200.00 | | 14,700.00 |
| Business rates | 3,250.00 | 1,480.00 | | 4,730.00 |
| Insurance | 980.00 | 410.00 | | 1,390.00 |
| **EBITDA** | **37,163.40** | **3,467.50** | −2,400.00 | **38,230.90** |

## From the net profit up

| | Whole business |
|---|---:|
| Net profit | 26,105.40 |
| Company tax | + 4,000.00 |
| Profit before tax | 30,105.40 |
| Interest | + 1,875.50 |
| Depreciation | + 6,250.00 |
| **EBITDA** | **38,230.90** |

Both ways come to the same EBITDA: 19.1% of sales.

## Key figures of the whole business

| Figure | Worked out | |
|---|---|---:|
| Rooms sold | 840 ÷ 1,200 | 70.0% |
| Average room rate | 88,200.00 ÷ 840 | £105.00 |
| RevPAR | 88,200.00 ÷ 1,200 | £73.50 |
| TRevPAR (Fernhill Kitchen has no rooms, and its sales are in it) | 200,515.00 ÷ 1,200 | £167.10 |
| GOPPAR (the same, with its profit) | 59,050.90 ÷ 1,200 | £49.21 |
| Cost of a room sold | (18,590.00 + 2,486.55 + 2,960.00 + 1,260.00 + 9,702.00) ÷ 840 | £41.66 |
| Spend per head | 105,915.00 ÷ 3,480 | £30.44 |
| Food and drink gross profit | 105,915.00 − 33,651.25 | £72,263.75, 68.2% |
| Prime cost | (33,651.25 + 45,985.20) ÷ 105,915.00 | 75.2% |
| Wages | 76,642.00 ÷ 200,515.00 | 38.2% |
| Sales for each hour worked | 200,515.00 ÷ 5,200 | £38.56 |
| Sales needed to break even | 112,017.60 ÷ (150,248.50 ÷ 200,515.00) | £149,493.73 |

Break-even: 150,248.50 is left of the sales after stock (33,651.25) and department costs (16,615.25). 112,017.60 is every other cost down to EBITDA: wages 76,642.00, shared 14,555.60, property 20,820.00.

For Fernhill House alone TRevPAR is 141,115.00 ÷ 1,200 = £117.60. The page and the file name Fernhill Kitchen beside the two figures of the whole business.

## When something is not entered

October 2026 at Fernhill Kitchen, with sales, food, wages, energy, rent, rates and insurance entered, and nothing for drinks, card fees and marketing. The budget has £4,600.00, £750.00 and £310.00 for those three: £5,660.00.

- Drinks bought, card fees and marketing say "None entered", never £0.00.
- They have no difference from the budget. Neither has gross profit, GOP or EBITDA, because all three hold one of them. Each names what is not entered.
- Sales, food, wages, energy and rent are complete, and are compared.
- "Nothing was spent" makes one of them a true £0.00, which is compared again.

## The week of 04/01/2027 in the bank

`scripts/local-app/seed-finance-2.sql` adds the budgets of 2027 (those of 2026 and 3% more), big purchases, what the business owns, a loan and the cash set-up. Then it checks this week as if today were Monday 04/01/2027: £84,000.00 was in the bank at the end of 03/01/2027, and wages, HMRC and the monthly costs that were due before are in that balance already. Amounts here are with VAT, because the bank sees them so.

**Money in.** Card money comes two days after the sale, and on the next working day if that is a weekend. So Monday brings the sales of 31/12/2026, 01/01/2027 and 02/01/2027.

| | One day in December | One day in January | Monday | Tuesday to Friday |
|---|---:|---:|---:|---:|
| Food and drink | (1,450 + 2,000) × 30.50 × 1.20 ÷ 31 = 4,073.23 | 1.03 times: 4,195.42 | 4,073.23 + 2 × 4,195.42 = **12,464.07** | **16,781.70** |
| Rooms | 40 × 68% × 104.00 × 1.20 = 3,394.56 | 1.03 times: 3,496.40 | 3,394.56 + 2 × 3,496.40, shared out to the penny over the month = **10,387.35** | **13,985.57** |

Together £53,618.69.

**Money out.**

| Day | What | £ |
|---|---|---:|
| Monday | Late bills, expected at once: Dale Foods 6,240.35, Room Supplies 1,260.00, Boiler repair 1,315.40 | 8,815.75 |
| Monday | North Cellars, due that day | 3,105.90 |
| Monday | Fire doors, approved and not paid: 6,200.00 and 20% VAT | 7,440.00 |
| Tuesday | The loan | 2,400.00 |
| Friday | Dale Foods 14,850.00 and North Cellars 4,455.00 of Fernhill Kitchen | 19,305.00 |

Together £41,066.65.

**In the bank.** Monday 87,489.77, Tuesday 92,781.59, Wednesday 100,473.41, Thursday 108,165.23, Friday **96,552.04**: 84,000.00 + 53,618.69 − 41,066.65. The lowest day of the week is Monday, although the week ends higher than it began.

## Thirty days, two stock counts and the money held

Another November 2026 at a house with 40 rooms, for the daily close, the gross profit and the money held. It stands on its own: its events, stock and wages are not those of the tables above. It was worked out here first, by hand. `supabase/tests/fin_example_month_test.sql` then types every sale, till count, delivery, stock count, deposit and voucher as people do, and fails unless Taventra Hub comes to every one of these amounts, to the penny.

### The days

01/11/2026 is a Sunday. So there are 5 Sundays, 17 days from Monday to Thursday, and 8 Fridays and Saturdays. VAT is 20% on everything here. The day keeps it beside each sale; it is never worked out from a rate by Taventra Hub.

| Without VAT | Monday to Thursday | Friday, Saturday | Sunday | The month |
|---|---:|---:|---:|---:|
| Days | 17 | 8 | 5 | 30 |
| Food | 812.40 | 1,480.25 | 1,130.15 | 13,810.80 + 11,842.00 + 5,650.75 = **31,303.55** |
| Drink | 347.35 | 905.50 | 412.50 | 5,904.95 + 7,244.00 + 2,062.50 = **15,211.45** |
| Food and drink | 1,159.75 | 2,385.75 | 1,542.65 | **46,515.00** |
| Rooms | 2,700.00 | 3,500.00 | 2,860.00 | 45,900.00 + 28,000.00 + 14,300.00 = **88,200.00** |
| VAT on food and drink | 231.95 | 477.15 | 308.53 | 3,943.15 + 3,817.20 + 1,542.65 = **9,303.00** |
| VAT on rooms | 540.00 | 700.00 | 572.00 | **17,640.00** |
| Sales with VAT | 4,631.70 | 7,062.90 | 5,283.18 | **161,658.00** |

What else came in or happened:

| Day | What | £ |
|---|---|---:|
| Every Friday and Saturday | Tips left freely, 48.50 a day: never a sale | 388.00 |
| Sunday 08/11 | A spa voucher sold: not a sale until it is used | 250.00 |
| Tuesday 10/11 | The deposit of an event on 12/12: not a sale of November | 1,200.00 |
| Saturday 14/11 | A treatment of 60.00 with VAT, 50.00 without, paid with a voucher that was sold in September | 60.00 |
| Saturday 21/11 | A wedding for 6,000.00 with VAT, 5,000.00 without. 2,500.00 of it was paid in October. It is a sale on this day, once, by its two invoices (2,083.33 + 2,916.67) and not by the tills | 6,000.00 |

**To account for:** 161,658.00 + 388.00 + 250.00 + 1,200.00 + 60.00 = **163,556.00**. The wedding is not in it: it is paid by invoice.

### How it was paid

Two tills: Restaurant, with a float of 200.00, and Reception, with 100.00.

| On the till report | Monday to Thursday | Friday, Saturday | Sunday | The month |
|---|---:|---:|---:|---:|
| Restaurant, cash | 215.00 | 640.50 | 310.25 | 3,655.00 + 5,124.00 + 1,551.25 = 10,330.25 |
| Restaurant, card | 1,176.70 | 2,270.90 | 1,540.93 | 20,003.90 + 18,167.20 + 7,704.65 = 45,875.75 |
| Reception, cash | 60.00 | 120.00 | 80.00 | 1,020.00 + 960.00 + 400.00 = 2,380.00 |
| Reception, card | 3,180.00 | 4,080.00 | 3,352.00 | 54,060.00 + 32,640.00 + 16,760.00 = 103,460.00 |

Reception also takes the voucher of 250.00 and the deposit of 1,200.00 by card: 104,910.00. The treatment of 60.00 was paid with a voucher.

Cash 12,710.25 + card 150,785.75 + vouchers 60.00 = **163,556.00**, the same as what is to be accounted for. Nothing is missing on the till reports.

**What was in the drawers.** Every count agrees but two, and one till paid something out:

| Day | Till | Counted, without the float | The till report says | Difference |
|---|---|---:|---:|---:|
| Friday 06/11 | Restaurant | 630.50 | 640.50 | 10.00 short. Wrong change given |
| Saturday 14/11 | Restaurant | 622.10, and 18.40 paid out for a guest's taxi | 640.50 | 0.00 |
| Wednesday 18/11 | Restaurant | 217.50 | 215.00 | 2.50 over. Reason not found |

- Cash differences of the month: −10.00 + 2.50 = **7.50 short**. Sales do not change for it.
- To bank: 12,710.25 − 7.50 − 18.40 = **12,684.35**. Taken to the bank: 6,000.00 on 16/11 and 6,000.00 on 30/11. Not banked: **684.35**.

### Food and drink that was used

Stock is counted on 01/11 at 07:00, before the first sale, and on 01/12 at 08:30. A delivery of 40 kg of beef came on 01/12 at 07:00, so it is in the second count but not in the stock of 30/11.

| | Beef, 12.50 a kg | Potatoes, 0.80 a kg | **Food** | Wine, 7.25 a bottle | Cola, 0.65 a bottle | **Drink** |
|---|---:|---:|---:|---:|---:|---:|
| Start | 96: 1,200.00 | 250: 200.00 | **1,400.00** | 320: 2,320.00 | 400: 260.00 | **2,580.00** |
| Bought | 680: 8,500.00 | 1,500: 1,200.00 | **9,700.00** | 480: 3,480.00 | 900: 585.00 | **4,065.00** |
| Sent back | 8: 100.00 | | **−100.00** | | | |
| End, 30/11 | 132 − 40 = 92: 1,150.00 | 180: 144.00 | **−1,294.00** | 290: 2,102.50 | 350: 227.50 | **−2,330.00** |
| **Used** | | | **9,706.00** | | | **4,315.00** |

| | Food | Drink | Together |
|---|---:|---:|---:|
| Sales | 31,303.55 | 15,211.45 | 46,515.00 |
| Stock used | 9,706.00 | 4,315.00 | 14,021.00 |
| **Gross profit** | **21,597.55** | **10,896.45** | **32,494.00** |
| Margin | 69.0% | 71.6% | 69.9% |

14 kg of beef was thrown away (175.00) and 6 kg went into staff meals (75.00). Both are inside the 9,706.00, and are not taken off again.

### Money held for others

| | Start | Received | Used or paid out | Given back | Ran out | End, 30/11 |
|---|---:|---:|---:|---:|---:|---:|
| Deposits for events | 2,800.00 | 1,200.00 | 2,500.00 | 300.00 | | **1,200.00** |
| Spa vouchers | 195.00 | 250.00 | 60.00 | 0.00 | 45.00 | **340.00** |
| Deposits for rooms, typed | 3,400.00 | 0.00 | 450.00 | | | **2,950.00** |
| Tips for the team | 120.00 | 388.00 | 411.50 | | | **96.50** |
| **Together** | **6,515.00** | **1,838.00** | **3,421.50** | **300.00** | **45.00** | **4,586.50** |

- Deposits at the start: 2,500.00 for the wedding of 21/11 and 300.00 for a dinner. The dinner was cancelled on 04/11 and the 300.00 was given back on 09/11.
- Vouchers at the start: one sold for 150.00 in September, and one worth 50.00 that was sold for 45.00 in May. 60.00 of the first is used on 14/11. The second could be used until 15/11, so it is held for the last time on that day.
- Tips: 120.00 was written down on 31/10 and 96.50 on 30/11. The days brought 388.00, so 120.00 + 388.00 − 96.50 = 411.50 was paid out.

The deposit of 1,200.00 and the voucher of 250.00 are also in the daily close. They are counted once: the deposit on the day is the payment in Events itself. What the days say (tips 388.00, vouchers 250.00, deposits 1,200.00) is shown beside the money held only to compare.

## An order, three deliveries, two bills and a credit note

December 2026 at a house that keeps its stock in Taventra Hub. It stands on its own too, and was worked out here first, by hand. `supabase/tests/fin_example_bills_test.sql` types it as people do, and fails unless Taventra Hub comes to every one of these amounts. Food has no VAT.

The kitchen orders from Marlow Butchers on 02/12: 10 kg of beef at 24.00, 20 kg of chicken at 6.50 and 8 kg of lamb at 13.00: 240.00 + 130.00 + 104.00 = **474.00**.

| Delivery | What arrived | At the price it was ordered at | £ |
|---|---|---|---:|
| Thursday 03/12, for the order | Beef 10 kg, chicken 18 kg, lamb 8 kg | 240.00 + 117.00 + 104.00 | **461.00** |
| Thursday 10/12 | Chicken 10 kg | 10 × 6.50 | **65.00** |
| Thursday 17/12 | Beef 6 kg | 6 × 24.00 | **144.00** |
| | | Before any bill, December has food for | **670.00** |

**Bill 4821**, dated 03/12, due 02/01/2027, for the first delivery:

| | Ordered | Arrived | Billed | Too much |
|---|---:|---:|---:|---:|
| Beef | 10 kg at 24.00 | 10 kg | 10 kg at 24.00: 240.00 | 0.00 |
| Chicken | 20 kg at 6.50 | **18 kg** | 20 kg at 6.50: 130.00 | 2 × 6.50 = **13.00** |
| Lamb | 8 kg at 13.00 | 8 kg | 8 kg at **13.80**: 110.40 | 8 × 0.80 = **6.40** |
| | 474.00 | 461.00 | **480.40** | **19.40** |

The new price of the lamb is accepted. For the chicken a credit of 13.00 is asked.

**Bill 4907**, dated 10/12, due 09/01/2027, for the second delivery: 10 kg of chicken at 6.50: **65.00**. Nothing is different. The third delivery has no bill in December.

**Credit note CN118**, dated 21/12: **13.00** for the chicken that did not come.

### Who approves

A manager can approve up to 500.00. The bookkeeper types everything in on one day.

- Bill 4821 alone is 480.40, inside the limit. But two bills of one supplier typed in on the same day count together: 480.40 + 65.00 = **545.40**. So the owner approves both, and the manager can't.
- The credit note is 13.00. Credit notes are added up on their own, so the manager approves it.

### What December comes to

| | £ |
|---|---:|
| First delivery: what arrived, at the price on the bill: 240.00 + 117.00 + 8 × 13.80 | 467.40 |
| Second delivery, as billed | 65.00 |
| Third delivery, at its order price, because there is no bill yet | 144.00 |
| **Food bought** | **676.40** |

The credit note is not taken off again: the 2 kg that did not come were never in the 467.40. 670.00 + 6.40 for the lamb = 676.40.

| Owed to Marlow Butchers | £ |
|---|---:|
| Bills 480.40 + 65.00 | 545.40 |
| Less the credit note | −13.00 |
| **Owed** | **532.40** |
| The credit note is used on bill 4821, and the rest of it is paid on 31/12: 480.40 − 13.00 | −467.40 |
| **Still owed**, bill 4907, due 09/01/2027 | **65.00** |

In the cash flow of January there are the 65.00 of bill 4907, and 144.00 expected for the third delivery 30 days after it came. 09/01 and 16/01/2027 are Saturdays, and money that goes out counts on the working day before: **65.00 on Friday 08/01** and **144.00 on Friday 15/01**.

## The same month in a practice Xero

Fernhill Hotels keeps its books in a practice Xero, which is made up like the hotel. It divides its accounts there by property. Worked out here first, by hand, with margins to one decimal place as Taventra Hub shows them; `supabase/tests/fin_example_xero_test.sql` and `src/modules/finance/example-xero.test.ts` must come to exactly these pounds.

Three things are different there, and one thing stands somewhere else:

- a food bill of **212.40** for the Kitchen that nobody entered in Taventra Hub
- a repair at the House that became **40.00** cheaper after a credit note
- "Bank revaluations", a gain of **12.10** on a supplier paid in euros
- the software of the House, 620.00, has no property there. It is **not split**

### What Xero says about November 2026

| Account in Xero | House | Kitchen | Not split | Matches in Taventra Hub |
|---|---:|---:|---:|---|
| Room sales | 88,200.00 | | | Room sales |
| Restaurant and bar sales | 46,515.00 | 59,400.00 | | Food and drink sales |
| Function sales | 6,400.00 | | | Event sales |
| Food purchases | −11,240.35 | 14,850.00 + 212.40 = −15,062.40 | | Food bought |
| Drinks purchases | −3,105.90 | −4,455.00 | | Drinks bought |
| Wages and salaries | −43,940.00 | −23,660.00 | | Wages |
| Employer National Insurance and pension | −5,877.30 | −3,164.70 | | Employer costs |
| Linen hire | −2,960.00 | | | Laundry |
| Guest supplies | −1,260.00 | | | Guest supplies |
| Agents' commission | −9,702.00 | | | Booking commissions |
| Merchant fees | −1,980.45 | −712.80 | | Card fees |
| Light and heat | −5,480.20 | −1,690.00 | | Energy |
| Advertising | −1,900.00 | −310.00 | | Marketing |
| Subscriptions | | | −620.00 | Software |
| Contract cleaning | −840.00 | | | Cleaning |
| Repairs and maintenance | 1,315.40 − 40.00 = −1,275.40 | | | Repairs |
| Accountancy | | | −2,400.00 | Accountant |
| Bank revaluations | | | 12.10 | **Nothing yet** |
| Rent | −9,500.00 | −5,200.00 | | Rent |
| Rates | −3,250.00 | −1,480.00 | | Business rates |
| Insurance | −980.00 | −410.00 | | Insurance |
| Depreciation | | | −6,250.00 | Depreciation |
| Bank interest | | | −1,875.50 | Interest |
| Corporation tax | | | −4,000.00 | Company tax |
| **Net profit** | **37,823.40** | **3,255.10** | **−15,133.40** | **25,945.10** in all |

### Beside Taventra Hub

| | Taventra Hub | Xero | Difference | Why |
|---|---:|---:|---:|---|
| **House**, EBITDA | 37,163.40 | 37,823.40 | 660.00 | 620.00 is not split there, and the repair costs 40.00 less |
| as a margin of 141,115.00 | 26.3% | 26.8% | | |
| **Kitchen**, EBITDA | 3,467.50 | 3,255.10 | −212.40 | the food bill |
| as a margin of 59,400.00 | 5.8% | 5.5% | | |
| **Net profit**, all of it | 26,105.40 | 25,945.10 | −160.30 | 40.00 + 12.10 − 212.40 |

The EBITDA of what is not split has no amount yet: "Bank revaluations" could belong in it or below it.

### After "Use these figures"

The manager matches "Bank revaluations" with Other shared costs, where a gain makes the costs less.

| | House | Kitchen | Not split | Whole business |
|---|---:|---:|---:|---:|
| Sales | 141,115.00 | 59,400.00 | | 200,515.00 |
| **EBITDA** | 37,823.40 | 3,255.10 | −620.00 − 2,400.00 + 12.10 = −3,007.90 | **38,070.60** |
| as a margin | 26.8% | 5.5% | | **19.0%** |
| Depreciation, interest and tax | | | −12,125.50 | −12,125.50 |
| **Net profit** | | | | **25,945.10** |

Nothing is counted twice: what Taventra Hub had for the month itself no longer counts. Before, EBITDA was 38,230.90 or 19.1%.

### The bank

On Tuesday 01/12/2026 the bank balances of the evening before are read.

| Account in Xero | £ |
|---|---:|
| Current account | 62,410.75 |
| Savings account | 15,000.00 |
| **In the bank at the end of 30/11** | **77,410.75** |

### A bill that is sent and paid

The laundry bill 733 of Northgate Linen for the House: 230.00 and 46.00 VAT, together **276.00**, dated 01/12 and due 18/12.

| Day | In Xero | In Taventra Hub | Owed |
|---|---|---|---:|
| Wed 02/12 | Nothing | Approved, and sent | 276.00 |
| Wed 02/12 | A draft of 276.00 | "Draft in Xero" | 276.00 |
| Thu 03/12 | Somebody approves it there | "Approved in Xero" | 276.00 |
| Fri 04/12 | It is paid there from the current account | One payment of 276.00 on 04/12, marked as from Xero | **0.00** |
| Sat 05/12 | Nothing new | Read again: still one payment | 0.00 |

On the evening of 04/12 the current account has 62,410.75 − 276.00 = 62,134.75, so the bank has **77,134.75**. Until the payment the cash flow expects 276.00 to go out on 18/12; after it, nothing.
