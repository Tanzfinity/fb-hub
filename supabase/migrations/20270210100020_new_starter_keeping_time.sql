-- Taventra Hub · Each business chooses how long a new starter's plan and check-ins are kept (owner, 01/01/2027: "New-starter check-ins - Yes").
-- One number, 3 to 72 months: counted from the end of the first 90 days, or from leaving if that is sooner. It is one of the keeping times of HR settings
-- (private.hr_retention, kind new_starters). A business without HR & Pay chooses it on the page New starters (public.ns_set_keep_months).
-- Until a business chooses, nothing changes: 365 days, as before. New: a hold on a person ("Kept for longer") keeps their plan and check-ins too.
-- 3 months is the least, because the routine lists people for 120 days after they start: 90 days and 3 months is always later than that.
-- purge_fn stays empty: the nightly job is ns-purge, which also runs for businesses without HR & Pay.
-- Roll back: docs/rollback/2027-02-10-new-starter-keeping-time.sql. Test: new_starter_keeping_test.sql, new_starters_test.sql.
insert into private.hr_retention_kinds (kind, sort, name, default_months, min_months, max_months, law_line, closed, purge_fn)
values ('new_starters', 11, 'Check-ins of new starters', 12, 3, 72, null, false, null);

-- Whose plan and check-ins are over.
create function private.ns_over()
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.memberships m
  cross join lateral (select coalesce((select make_interval(months => r.months) from private.hr_retention r where r.organisation_id = m.organisation_id and r.kind = 'new_starters'),
                                      interval '365 days') as keep) k
  where (exists (select 1 from public.ns_checkins c where c.membership_id = m.id) or exists (select 1 from public.ns_plans p where p.membership_id = m.id))
    and (coalesce(m.starts_on, (m.joined_at at time zone 'Europe/London')::date, (m.created_at at time zone 'Europe/London')::date) + 90 + k.keep < private.org_today(m.organisation_id)
         or m.ends_on + k.keep < private.org_today(m.organisation_id))
    and not private.hr_held(m.organisation_id, 'new_starters', null, m.id);
$$;

create or replace function private.ns_purge()
returns void
language plpgsql security definer set search_path = '' as $$
declare v_over uuid[] := array(select private.ns_over());
begin
  delete from public.ns_checkins c where c.membership_id = any (v_over);
  delete from public.ns_plans p where p.membership_id = any (v_over);
end;
$$;

create function public.ns_keep_months(p_org uuid)
returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.ns_can(p_org), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  return private.hr_keep_months(p_org, 'new_starters');
end;
$$;

-- Without HR & Pay. With it, HR settings is the one place, with two-step sign-in and a note of who changed it.
-- p_seen: the time that the page showed. If somebody changed it since, nothing is saved: a shorter time deletes, and the warning compared with the old one.
create function public.ns_set_keep_months(p_org uuid, p_months integer, p_seen integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare k private.hr_retention_kinds;
begin
  if (select auth.uid()) is null or not coalesce(private.module_enabled(p_org, 'staff') and private.has_permission(p_org, 'org.manage'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if private.module_enabled(p_org, 'hr_pay') then raise exception 'Your business chooses this in HR settings.' using errcode = 'P0001'; end if;
  select * into k from private.hr_retention_kinds x where x.kind = 'new_starters';
  if p_months is null or p_months not between k.min_months and k.max_months then
    raise exception 'Choose from % to %.', private.hr_months_words(k.min_months), private.hr_months_words(k.max_months) using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ns_keep ' || p_org, 0));
  if p_seen is distinct from private.hr_keep_months(p_org, k.kind) then
    raise exception 'Somebody changed this time since you opened the page. Open the page again and choose.' using errcode = 'P0001';
  end if;
  insert into private.hr_retention (organisation_id, kind, months) values (p_org, k.kind, p_months)
  on conflict (organisation_id, kind) do update set months = excluded.months;
  perform private.hr_log(p_org, null, 'save_setup', '{"changed": ["retention"]}');
end;
$$;

revoke all on function private.ns_over() from public, anon, authenticated, service_role;
revoke all on function public.ns_keep_months(uuid), public.ns_set_keep_months(uuid, integer, integer) from public, anon;
grant execute on function public.ns_keep_months(uuid), public.ns_set_keep_months(uuid, integer, integer) to authenticated;
