-- Taventra Hub · minimum wage from 1 April 2027 (owner, 29/12/2026).
-- [V] https://www.gov.uk/national-minimum-wage-rates (read 29/12/2026) lists, from 01/04/2027: 21 and over
--     £13.21, 18 to 20 £11.27, under 18 £8.31, apprentice £8.31.
-- [V] https://www.gov.uk/government/publications/minimum-wage-rates-for-2027 (28/10/2026): the government
--     accepted the Low Pay Commission's recommendations in full. Accommodation offset £11.53 (not used here).
-- NOT CONFIRMED: that the amending regulations have been made. Neither page says so. Check legislation.gov.uk
-- before 01/04/2027 (docs/COMPLIANCE_CHECKLIST.md); if a rate changes, a new migration corrects it.
-- Nothing changes before that day: private.minimum_wage_on() uses the rate in force on the day worked.
-- Test: supabase/tests/minimum_wage_test.sql (M14).
insert into private.minimum_wage_rates (band, effective_from, rate_pence) values
  ('adult', date '2027-04-01', 1321), ('age_18_20', date '2027-04-01', 1127),
  ('under_18', date '2027-04-01', 831), ('apprentice', date '2027-04-01', 831);
