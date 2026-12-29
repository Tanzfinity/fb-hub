-- Taventra Hub · Applying never tells a stranger whether somebody else applied (independent review of hiring).
-- Whoever types a known name and email gets a link of their own. Three things told them that the person had applied before:
--  * after "withdraw" and sending again, the first link of somebody new said "received", a later one "withdrew": now both say "withdrew"
--    until a manager carries on;
--  * the third sending of a day with one email was refused when the person had sent one: that limit is gone. It stopped nobody (another
--    email was enough); the solved check for each sending and the business's limit a day stay;
--  * after more sendings the link of a later one vanished, the first one's didn't: every sending now stays until the applicant is deleted.
-- The months on a later link are the ones the page shows, not the ones that somebody was promised before.
-- "Don't keep them" on the first link also ends what a later sending, perhaps a stranger's, asked for.
-- Test: supabase/tests/hr_hiring_review_test.sql (V2, V3, V5). Rollback: docs/rollback/2027-01-17-hr-hiring.sql drops these functions.
do $$
declare
  f regprocedure; d text; r record;
begin
  for r in select * from (values
    ('private.hr_take_application(private.hr_vacancies, jsonb, jsonb, date, integer, boolean, text, text)',
     $o$
    -- the first one and the last four are enough
    delete from private.hr_applications y where y.applicant_id = a.id and not y.first
      and y.id not in (select z.id from private.hr_applications z where z.applicant_id = a.id and not z.first order by z.sent_at desc, z.id limit 3);$o$, ''),
    ('public.job_public_apply(text, uuid, jsonb, text, text, text)',
     $o$count(*) >= v_limit or count(*) filter (where a.email = c.email or private.hr_digits(a.phone) = private.hr_digits(c.phone)) >= 3
      from$o$, $n$count(*) >= v_limit from$n$),
    ('public.job_public_status(text, text)',
     $o$if p_do = 'withdraw' and y.withdrew_on is null and (not y.first or a.stage not in ('hired', 'not_this_time', 'withdrew')) then$o$,
     $n$if p_do = 'withdraw' and (y.first and a.stage not in ('hired', 'not_this_time', 'withdrew') or not y.first and y.withdrew_on is null) then$n$),
    ('public.job_public_status(text, text)',
     $o$case when p_do = 'keep' then (v_today + interval '12 months')::date end where id = y.id returning * into y;$o$,
     $n$case when p_do = 'keep' then (v_today + interval '12 months')::date end where id = y.id returning * into y;
    if p_do = 'forget' and y.first then update private.hr_applications set keep_until = null where applicant_id = a.id and keep_until is not null; end if;$n$),
    ('public.job_public_status(text, text)',
     $o$when a.stage in ('new', 'shortlist') then 'received' else a.stage end$o$,
     $n$when a.stage in ('new', 'shortlist') then case when y.withdrew_on is null then 'received' else 'withdrew' end else a.stage end$n$),
    ('public.job_public_status(text, text)',
     $o$'months', least(a.keep_months, private.hr_keep_months(a.organisation_id, 'applicants'))$o$,
     $n$'months', least(case when y.first then a.keep_months end, private.hr_keep_months(a.organisation_id, 'applicants'))$n$)
  ) x(fn, old, new) loop
    f := r.fn::regprocedure; d := pg_catalog.pg_get_functiondef(f);
    if position(r.old in d) = 0 then raise exception '% is not the expected version; nothing changed.', f; end if;
    execute replace(d, r.old, r.new);
  end loop;
end;
$$;
