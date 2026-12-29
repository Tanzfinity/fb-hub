-- Taventra Hub · A closed case is never deleted early (owner, 29/12/2026).
-- When a business changes how long cases are kept, every case that is already closed keeps the longest time that counted for it so far.
-- A longer time still counts for all of them. A case that is opened again starts afresh when it is closed.
alter table private.hr_cases add column keep_months integer check (keep_months between 1 and 120);
comment on column private.hr_cases.keep_months is 'The least time this closed case is kept: set when the business changes the time for cases.';

-- Before the change is stored, so private.hr_keep_months() still gives the time that counted until now.
create function private.tg_hr_cases_keep()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.hr_cases c
  set keep_months = greatest(coalesce(c.keep_months, 0), private.hr_keep_months(new.organisation_id, 'cases'))
  where c.organisation_id = new.organisation_id and c.state = 'closed';
  return new;
end;
$$;
create trigger hr_retention_cases_keep before insert or update on private.hr_retention
  for each row when (new.kind = 'cases') execute function private.tg_hr_cases_keep();

create function private.tg_hr_case_reopened()
returns trigger
language plpgsql set search_path = '' as $$
begin
  new.keep_months := null;
  return new;
end;
$$;
create trigger hr_cases_reopened before update of state on private.hr_cases
  for each row when (old.state = 'closed' and new.state <> 'closed') execute function private.tg_hr_case_reopened();
revoke all on function private.tg_hr_cases_keep(), private.tg_hr_case_reopened() from public, anon, authenticated;

-- The nightly clean-up, from 20270117020200, with the time each case keeps.
do $$
declare
  f constant regprocedure := 'private.hr_purge_cases(date, integer)';
  o constant text := $q$make_interval(months => private.hr_keep_months(c.organisation_id, 'cases'))$q$;
  d text := pg_get_functiondef(f);
begin
  if position(o in d) = 0 then raise exception '% is not the expected version', f; end if;
  execute replace(d, o, $q$make_interval(months => greatest(private.hr_keep_months(c.organisation_id, 'cases'), coalesce(c.keep_months, 0)))$q$);
end;
$$;
