-- Taventra Hub · A later sending never changes how to reach an applicant (independent review of hiring).
-- Somebody who knew a name and a phone number could send the form again with their own email; the applicant's email became theirs, and the
-- invitation to join is made for that address. The first email and phone now stay. A later sending that gives others shows them, with its
-- date, on the applicant's page, and the manager decides. Only a manager's own "Add an applicant" still brings them up to date.
-- Test: supabase/tests/hr_hiring_review_test.sql (V4). Rollback: docs/rollback/2027-01-17-hr-hiring.sql drops this function.
do $$
declare
  f constant regprocedure := 'private.hr_take_application(private.hr_vacancies, jsonb, jsonb, date, integer, boolean, text, text)';
  o constant text := 'email = coalesce(c.email, email), phone = coalesce(c.phone, phone)';
  d text := pg_catalog.pg_get_functiondef(f);
begin
  if position(o in d) = 0 then raise exception '% is not the expected version; nothing changed.', f; end if;
  execute replace(d, o, 'email = case when p_by_hand then coalesce(c.email, email) else email end, phone = case when p_by_hand then coalesce(c.phone, phone) else phone end');
end;
$$;
