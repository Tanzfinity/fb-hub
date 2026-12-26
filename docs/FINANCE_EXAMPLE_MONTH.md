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
