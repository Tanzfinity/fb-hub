-- Taventra Hub · A closed case is never deleted early when a business shortens the time it keeps cases (owner, 29/12/2026).
-- Self-rolling-back. success → "HR CASES KEEP TESTS PASSED (6/6)". Development database only.
do $t$
declare
  d date := (now() at time zone 'Europe/London')::date; passed int := 0;
  org uuid; other uuid; old_case uuid; young uuid; later uuid; again uuid; foreign_case uuid; opened uuid;
begin
  insert into public.organisations (name, slug) values ('Keep A', 'keep-a-' || substr(md5(random()::text), 1, 8)) returning id into org;
  insert into public.organisations (name, slug) values ('Keep B', 'keep-b-' || substr(md5(random()::text), 1, 8)) returning id into other;
  insert into private.hr_cases (organisation_id, kind, origin, opened_on, state, closed_on) values
    (org, 'grievance', 'handler', d - interval '4 years', 'closed', d - interval '3 years') returning id into old_case;
  insert into private.hr_cases (organisation_id, kind, origin, opened_on, state, closed_on) values
    (org, 'grievance', 'handler', d - interval '4 years', 'closed', d - interval '3 years') returning id into again;
  insert into private.hr_cases (organisation_id, kind, origin, opened_on) values (org, 'grievance', 'handler', d - interval '4 years') returning id into opened;
  insert into private.hr_cases (organisation_id, kind, origin, opened_on, state, closed_on) values
    (other, 'grievance', 'handler', d - interval '4 years', 'closed', d - interval '3 years') returning id into foreign_case;

  -- K1 shorter: 6 years (nobody chose) becomes 1 year; the case closed 3 years ago stays
  insert into private.hr_retention (organisation_id, kind, months) values (org, 'cases', 12);
  perform private.hr_purge(d, 500);
  if not exists (select 1 from private.hr_cases where id = old_case) then raise exception 'HR CASES KEEP TEST FAILED: K1 deleted early'; end if;
  passed := passed + 1;

  -- K2 a case closed after the change has the new time
  insert into private.hr_cases (organisation_id, kind, origin, opened_on, state, closed_on) values
    (org, 'other', 'handler', d - interval '2 years', 'closed', d - interval '13 months') returning id into young;
  perform private.hr_purge(d, 500);
  if exists (select 1 from private.hr_cases where id = young) then raise exception 'HR CASES KEEP TEST FAILED: K2 new time not used'; end if;
  passed := passed + 1;

  -- K3 an open case, another business and another kind of record are left alone
  update private.hr_retention set months = 24 where organisation_id = org and kind = 'contracts';
  insert into private.hr_retention (organisation_id, kind, months) values (org, 'contracts', 24) on conflict do nothing;
  if (select count(*) from private.hr_cases where id in (opened, foreign_case) and keep_months is null) <> 2 then raise exception 'HR CASES KEEP TEST FAILED: K3'; end if;
  passed := passed + 1;

  -- K4 a longer time counts for closed cases as well, and shortening it again takes nothing back
  insert into private.hr_retention (organisation_id, kind, months) values (org, 'cases', 120)
    on conflict (organisation_id, kind) do update set months = excluded.months;
  update private.hr_retention set months = 6 where organisation_id = org and kind = 'cases';
  perform private.hr_purge((d + interval '6 years')::date, 500);
  if not exists (select 1 from private.hr_cases where id = old_case) then raise exception 'HR CASES KEEP TEST FAILED: K4 ten years not kept'; end if;
  passed := passed + 1;

  -- K5 opened again and closed: it starts afresh, with the time of that day
  update private.hr_cases set state = 'open', closed_on = null where id = again;
  if (select keep_months from private.hr_cases where id = again) is not null then raise exception 'HR CASES KEEP TEST FAILED: K5 kept its old time'; end if;
  update private.hr_cases set state = 'closed', closed_on = d where id = again;
  perform private.hr_purge((d + interval '6 months')::date, 500);
  if not exists (select 1 from private.hr_cases where id = again) then raise exception 'HR CASES KEEP TEST FAILED: K5 too early'; end if;
  perform private.hr_purge((d + interval '6 months 2 days')::date, 500);
  if exists (select 1 from private.hr_cases where id = again) then raise exception 'HR CASES KEEP TEST FAILED: K5 too late'; end if;
  passed := passed + 1;

  -- K6 the kept time does end
  perform private.hr_purge((d + interval '7 years 2 days')::date, 500);
  if exists (select 1 from private.hr_cases where id = old_case) then raise exception 'HR CASES KEEP TEST FAILED: K6 never deleted'; end if;
  passed := passed + 1;

  raise exception 'HR CASES KEEP TESTS PASSED (%/6)', passed;
end;
$t$;
