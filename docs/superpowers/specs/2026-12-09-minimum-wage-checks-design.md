# Minimum-wage age checks: design (short)

Date: 09/12/2026. Status: for owner approval.

## Intent
Whoever runs pay (`pay.manage`, two-step sign-in) is stopped from downloading the payroll CSV when someone's hourly rate on a day they were paid for is below the National Minimum Wage or National Living Wage for their age on that day. It catches the mistake before payroll instead of after an HMRC check. Owner decision 09/12/2026: **block** the download, like "no pay rate" does today.

## Goals
- A new **block** in Pay → Payroll checks: "below minimum wage", naming the person, the first day it happened, how many days, and the minimum that applied.
- Official rates kept in a dated table (`private.minimum_wage_rates`: band, rate in pence, in force from), filled by migration each April; never typed into app code. First rows: April 2025 and April 2026 ([V] GOV.UK). April 2027 is added only once GOV.UK publishes it as final.
- The rate is checked against the band in force **on each day**, using the person's age that day, so a birthday or 1 April inside the pay period is handled.
- Days checked: approved worked days and paid leave days (the same days the "no pay rate" check uses).

## Warnings, not blocks (things the system cannot be sure of)
- **No date of birth** and an hourly rate below the 21+ rate: warn "add a date of birth to check the minimum wage".
- **Apprentice aged 19 or over** with no apprenticeship start date, paid below their age band but at or above the apprentice rate: warn "check the apprenticeship year" (the apprentice rate applies only under 19, or in the first year).

## The bands (from GOV.UK)
21 and over; 18 to 20; under 18 (16 and 17); apprentice (under 19, or 19+ in the first year of the apprenticeship). Under-16s are not entitled to the minimum wage, so they are never flagged.

## Small additions
- **Apprenticeship start date:** an optional field next to the existing employment type on the staff profile, shown only when the type is Apprentice. It is not sensitive personal data.
- **Messages:** en-GB text for the new block and warnings, with "This check uses the official rates. It is not legal advice; your payroll provider remains responsible for paying correctly."

## Non-goals
- **Salaried staff:** their check needs hours over the whole pay reference period; left for later.
- **Deductions and accommodation offset:** these can take pay below the minimum, but we don't hold that data.
- **Tips:** they never count towards the minimum wage.
- **No check when a pay rate is saved:** possible later.
- **No automatic pay changes:** the system only reports; a person fixes the rate.

## Anti-goals
- Never present the check as proof of compliance.
- Never show a date of birth to anyone without HR access (the check runs inside the existing `hr_can` gate).
- Never block on a guess. Only a known age and known rates can block.

## How it is built
- **One migration** with:
  - the rates table: private, RLS on, no direct grants;
  - the apprenticeship start column and its grants, following the existing staff-profile column pattern;
  - `public.payroll_checks` rebuilt word for word from 20261203000605, with three new branches (`below_minimum` block, `min_wage_no_dob` warn, `apprentice_year` warn) and the detail set to the minimum in pence.
- **New suite `minimum_wage_test.sql`, written first:**
  - each band;
  - a birthday inside the period, and 1 April inside the period;
  - apprentice under 19, 19+ in the first year, 19+ with no start date;
  - an under-16;
  - no date of birth;
  - salaried staff ignored;
  - a rate exactly at the minimum passes;
  - other businesses are not affected;
  - anonymous visitors and people without `pay.manage` get nothing.
- **App:**
  - the payroll checks list shows the new keys;
  - the staff profile form gets the optional date (Zod checked; the server action keeps its existing permission checks);
  - Vitest for message formatting.
- **Checks and docs:**
  - all suites on the local harness;
  - the live database only after you say yes;
  - COMPLIANCE_CHECKLIST 5.9 (age-band rules) and 3.9 updated; CHANGELOG; DATABASE_SCHEMA; roadmap and checklist.

## Left to the builder
Exact wording, the order of lines in the checks list, and index choices.

## Sources
- [V] [GOV.UK: National Minimum Wage and National Living Wage rates](https://www.gov.uk/national-minimum-wage-rates): April 2026 21+ £12.71, 18–20 £10.85, under 18 £8.00, apprentice £8.00.
- [V] [GOV.UK: LPC recommendations take the National Living Wage to £12.71](https://www.gov.uk/government/news/lpc-recommendations-take-the-national-living-wage-to-1271).
- The April 2025 figures and the apprentice and under-16 rules are to be checked on the GOV.UK rates page while building and quoted in the migration.
