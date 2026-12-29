-- Taventra Hub · Payroll files are kept (plan "HR: the 7 pillars", task 11).
--
--  * private.pay_runs: what a payroll file said on the day it was made. It never changes. The figures are those of public.payroll_export()
--    (20270115200100), so a business without bonuses or tips gets the same file as before. payroll_checks() still stops it.
--  * private.pay_run_items: which bonus or tips share is in which file. One can be in one live file only, whoever presses first.
--    Making the file again replaces it and takes the same ones along; taking a file back sets them free for the next one.
--    When an old file is deleted (6 years) its items stay, without the file, so nothing old is ever paid a second time.
--  * A file belongs to a period and a scope: the whole business, one property, or the properties of somebody limited to some.
--    Only somebody who covers every person in a file can open, replace or take back that file.
--  * private.pay_lock(): one at a time in a business for everything that decides what is in a file.
--  * private.pay_file_layouts: the business's own columns for its payroll product. No product's own layout is guessed.
-- Bonuses and tips join in the next migrations by replacing private.pay_extras_due().
-- Test: supabase/tests/pay_runs_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay.sql.
insert into private.hr_log_actions (action) values ('make_pay_run'), ('take_back_pay_run'), ('view_pay_run'), ('save_pay_layout') on conflict do nothing;

create table private.pay_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  from_on date not null,
  to_on date not null,
  location_id uuid,
  scope text not null,                                      -- all, loc:<property>, or mine:<properties of the maker>
  rows jsonb not null check (jsonb_typeof(rows) = 'array'),
  members uuid[] not null,
  made_by uuid references public.profiles (id) on delete set null,
  made_at timestamptz not null default now(),
  replaces_id uuid references private.pay_runs (id) on delete set null,
  state text not null default 'made' check (state in ('made', 'replaced', 'taken_back')),
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz,
  downloaded_at timestamptz,                                -- the first time
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete set null (location_id),
  check (to_on >= from_on),
  check ((state = 'made') = (closed_at is null))
);
create unique index pay_runs_one_live_idx on private.pay_runs (organisation_id, from_on, to_on, scope) where state = 'made';
create index pay_runs_org_idx on private.pay_runs (organisation_id, to_on desc);
create index pay_runs_location_idx on private.pay_runs (location_id, organisation_id);
create index pay_runs_replaces_idx on private.pay_runs (replaces_id);
create index pay_runs_made_by_idx on private.pay_runs (made_by);
create index pay_runs_closed_by_idx on private.pay_runs (closed_by);

create table private.pay_run_items (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  run_id uuid references private.pay_runs (id) on delete set null,
  source text not null check (source in ('bonus', 'tips')),
  source_id uuid not null,
  pence bigint not null check (pence > 0),
  live boolean not null default true
);
create unique index pay_run_items_once_idx on private.pay_run_items (source, source_id) where live;
create index pay_run_items_run_idx on private.pay_run_items (run_id);
create index pay_run_items_org_idx on private.pay_run_items (organisation_id);

create table private.pay_file_layouts (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  columns jsonb not null check (jsonb_typeof(columns) = 'array'),       -- [{heading, key}], key empty: a column left blank
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default clock_timestamp()
);
create index pay_file_layouts_updated_by_idx on private.pay_file_layouts (updated_by);

alter table private.pay_runs enable row level security;
alter table private.pay_run_items enable row level security;
alter table private.pay_file_layouts enable row level security;
revoke all on private.pay_runs, private.pay_run_items, private.pay_file_layouts from public, anon, authenticated;

create function private.tg_pay_run_kept()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_catalog.pg_trigger_depth() = 1 and coalesce(current_setting('taventra.hr_purge', true), '') <> 'on' then
      raise exception 'A payroll file that was made is kept.' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if (new.id, new.organisation_id, new.from_on, new.to_on, new.scope, new.rows, new.members, new.made_at)
       is distinct from (old.id, old.organisation_id, old.from_on, old.to_on, old.scope, old.rows, old.members, old.made_at)
     or old.state <> 'made' and new.state is distinct from old.state then
    raise exception 'A payroll file that was made does not change. Make a new one.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_runs_kept before update or delete on private.pay_runs for each row execute function private.tg_pay_run_kept();

create function private.pay_lock(p_org uuid)
returns void
language sql security definer set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pay:' || p_org::text, 0));
$$;

-- What is agreed and belongs in a payroll file up to a day, whether or not it is in one already. Filled by the next migrations.
create function private.pay_extras_due(p_org uuid, p_to date, p_location uuid)
returns table (source text, source_id uuid, membership_id uuid, pence bigint, due_on date)
language sql stable security definer set search_path = '' as $$
  select null::text, null::uuid, null::uuid, null::bigint, null::date where false;
$$;

create function private.pay_in_file(p_source text, p_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.pay_run_items i where i.source = p_source and i.source_id = p_id and i.live);
$$;

create function private.pay_run_reach(r private.pay_runs)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.hr_can(r.organisation_id, 'pay.manage')
    and (private.has_permission(r.organisation_id, 'locations.access_all')
         or r.members <@ (select coalesce(array_agg(x), '{}') from private.rls_hr_people('pay.manage') x));
$$;

create function private.require_pay_run(p_id uuid)
returns private.pay_runs
language plpgsql stable security definer set search_path = '' as $$
declare r private.pay_runs;
begin
  select * into r from private.pay_runs where id = p_id;
  -- Another business's file gets the same answer as none (same_answer_test).
  if r.id is null or not private.is_org_member(r.organisation_id) then
    raise exception 'Payroll file not found.' using errcode = 'P0002';
  end if;
  if not coalesce(private.pay_run_reach(r), false) then
    raise exception 'You cannot open this payroll file.' using errcode = '42501';
  end if;
  return r;
end;
$$;

-- What decides pay in a row; the name, the payroll number and what the rota said do not.
create function private.pay_row_money(p_row jsonb)
returns jsonb
language sql immutable set search_path = '' as $$
  select p_row - '{full_name,payroll_id,rota_minutes,contracted_hours,holiday_weeks,holiday_rate_pence,ssp_notes,bonus_pence,tips_pence}'::text[];
$$;

-- Whose file it is for the caller: one property, the whole business, or the properties of somebody limited to some.
create function private.pay_scope(p_org uuid, p_location uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select case when p_location is not null then 'loc:' || p_location
    when private.has_permission(p_org, 'locations.access_all') then 'all'
    else 'mine:' || coalesce((select string_agg(distinct a.location_id::text, ',' order by a.location_id::text)
                              from public.employee_assignments a where a.membership_id = private.my_membership(p_org)), '') end;
$$;

-- p_seen: the live file of this period on the page, or null. Two people at once make one file: the second gets the first one's.
create function public.pay_make_run(p_org uuid, p_from date, p_to date, p_location uuid, p_seen uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_scope text; r private.pay_runs; v_rows jsonb; v_members uuid[]; v_id uuid; v_items jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance')
     or p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'You cannot make a payroll file.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  v_scope := private.pay_scope(p_org, p_location);
  perform private.pay_lock(p_org);
  select * into r from private.pay_runs x where x.organisation_id = p_org and x.from_on = p_from and x.to_on = p_to and x.scope = v_scope and x.state = 'made';
  if r.id is distinct from p_seen then
    -- somebody pressed at the same moment: their file is the answer
    if r.id is not null and r.replaces_id is not distinct from p_seen and r.made_at > now() - interval '2 minutes' and private.pay_run_reach(r) then return r.id; end if;
    raise exception 'Somebody else made or took back this payroll file in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  if r.id is not null and not private.pay_run_reach(r) then
    raise exception 'The payroll file of this period has people you do not cover. Somebody with every property has to make it again.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payroll_checks(p_org, p_from, p_to, p_location) c where c.severity = 'block') then
    raise exception 'Something still has to be put right before the payroll file can be made. Look at the checks.' using errcode = 'P0001';
  end if;

  -- what was in the file before, and what is agreed and in no file
  select coalesce(jsonb_agg(to_jsonb(d)), '[]') into v_items from (
    select e.source, e.source_id, e.membership_id, e.pence from private.pay_extras_due(p_org, 'infinity', null) e
     where r.id is not null and exists (select 1 from private.pay_run_items i where i.run_id = r.id and i.live and i.source = e.source and i.source_id = e.source_id)
    union
    select e.source, e.source_id, e.membership_id, e.pence from private.pay_extras_due(p_org, p_to, p_location) e
     where e.membership_id in (select private.rls_hr_people('pay.manage')) and not private.pay_in_file(e.source, e.source_id)) d;
  if r.id is not null and (select count(*) from private.pay_run_items i where i.run_id = r.id and i.live)
       > (select count(*) from jsonb_array_elements(v_items) x join private.pay_run_items i on i.run_id = r.id and i.live and i.source = x ->> 'source' and i.source_id = (x ->> 'source_id')::uuid) then
    raise exception 'A bonus or tips share of the last file could not be found, so no new file was made.' using errcode = 'P0001';
  end if;

  with e as (select to_jsonb(x) as j, x.membership_id as mid from public.payroll_export(p_org, p_from, p_to, p_location) x),
  b as (select (x ->> 'membership_id')::uuid as mid, coalesce(sum((x ->> 'pence')::bigint) filter (where x ->> 'source' = 'bonus'), 0) as bonus,
               coalesce(sum((x ->> 'pence')::bigint) filter (where x ->> 'source' = 'tips'), 0) as tips
        from jsonb_array_elements(v_items) x group by 1),
  -- somebody with a bonus or tips and no hours in the period, a leaver for example
  more as (
    select b.mid, jsonb_build_object('membership_id', m.id, 'full_name', coalesce(p.full_name, ''), 'payroll_id', sp.payroll_id, 'pay_type', rt.pay_type,
      'paid_minutes', 0, 'unapproved_entries', 0, 'rate_pence', case when rt.pay_type = 'hourly' then rt.amount_pence end, 'gross_pence', 0, 'rota_minutes', 0,
      'contracted_hours', null, 'leave_minutes', 0, 'leave_pence', 0, 'training_minutes', 0, 'training_pence', 0, 'holiday_basis', private.holiday_basis(m.id, p_to),
      'rolled_up_pence', 0, 'sick_days', 0, 'ssp_days', 0, 'ssp_estimate_pence', null, 'ssp_notes', '[]'::jsonb, 'salary_period_pence', 0,
      'holiday_rate_pence', null, 'holiday_weeks', null, 'holiday_pence', 0) as j
    from b join public.memberships m on m.id = b.mid left join public.profiles p on p.id = m.user_id left join private.staff_personal sp on sp.membership_id = m.id
    left join lateral private.rate_on(m.id, p_to) rt on true
    where not exists (select 1 from e where e.mid = b.mid)
  ), a as (
    select z.mid, z.j || jsonb_build_object('bonus_pence', coalesce(b.bonus, 0), 'tips_pence', coalesce(b.tips, 0)) as j
    from (select e.j, e.mid from e union all select more.j, more.mid from more) z left join b on b.mid = z.mid
  )
  select jsonb_agg(a.j order by a.j ->> 'full_name', a.mid), array_agg(a.mid) into v_rows, v_members from a;
  if v_rows is null then raise exception 'There is nothing to pay in this period.' using errcode = 'P0001'; end if;
  if (select coalesce(sum((x ->> 'bonus_pence')::bigint + (x ->> 'tips_pence')::bigint), 0) from jsonb_array_elements(v_rows) x)
     <> (select coalesce(sum((x ->> 'pence')::bigint), 0) from jsonb_array_elements(v_items) x) then
    raise exception 'The bonuses and tips do not add up, so no file was made.' using errcode = 'P0001';
  end if;

  if r.id is not null then
    update private.pay_runs set state = 'replaced', closed_at = now(), closed_by = (select auth.uid()) where id = r.id;
    update private.pay_run_items set live = false where run_id = r.id;
  end if;
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members, made_by, replaces_id)
  values (p_org, p_from, p_to, p_location, v_scope, v_rows, v_members, (select auth.uid()), r.id) returning id into v_id;
  insert into private.pay_run_items (organisation_id, run_id, source, source_id, pence)
  select p_org, v_id, x ->> 'source', (x ->> 'source_id')::uuid, (x ->> 'pence')::bigint from jsonb_array_elements(v_items) x;
  perform private.hr_log(p_org, null, 'make_pay_run', jsonb_build_object('from', p_from, 'to', p_to, 'location', p_location, 'run_id', v_id));
  return v_id;
end;
$$;

-- Newest first. Files with people the caller doesn't cover are left out.
create function public.pay_runs(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_scope text := private.pay_scope(p_org, null);
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') then raise exception 'You cannot see payroll files.' using errcode = '42501'; end if;
  return (
    with seen as materialized (
      select r.id, r.from_on, r.to_on, r.location_id, r.scope, r.members, r.made_by, r.made_at, r.state, r.closed_at, r.downloaded_at
      from private.pay_runs r where r.organisation_id = p_org
        and (private.has_permission(p_org, 'locations.access_all') or r.members <@ (select coalesce(array_agg(x), '{}') from private.rls_hr_people('pay.manage') x))
      order by r.made_at desc limit 200)
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'from', s.from_on, 'to', s.to_on, 'location_id', s.location_id, 'location', l.name,
        'mine', s.scope like 'mine:%', 'yours', s.location_id is not null or s.scope = v_scope, 'state', s.state, 'people', cardinality(s.members), 'made_at', s.made_at,
        'made_by', private.person_name(p.preferred_name, p.full_name), 'closed_at', s.closed_at, 'downloaded_at', s.downloaded_at,
        'bonus_pence', (select coalesce(sum(i.pence), 0) from private.pay_run_items i where i.run_id = s.id and i.source = 'bonus'),
        'tips_pence', (select coalesce(sum(i.pence), 0) from private.pay_run_items i where i.run_id = s.id and i.source = 'tips'),
        -- somebody would be paid twice for the same days
        'overlaps', s.state = 'made' and exists (select 1 from private.pay_runs o where o.organisation_id = p_org and o.id <> s.id and o.state = 'made'
                                                   and o.from_on <= s.to_on and o.to_on >= s.from_on and o.members && s.members))
      order by s.made_at desc, s.id), '[]'::jsonb)
    from seen s left join public.locations l on l.id = s.location_id left join public.profiles p on p.id = s.made_by);
end;
$$;

-- One file as it was made, and who has other figures by now (hours corrected, a rate changed).
create function public.pay_run(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.pay_runs := private.require_pay_run(p_id); v_changed jsonb := '[]';
begin
  if r.state = 'made' and private.module_enabled(r.organisation_id, 'time_attendance')
     and (r.location_id is null or coalesce(private.can_access_location(r.organisation_id, r.location_id), false)) then
    select coalesce(jsonb_agg(z.name order by z.name), '[]') into v_changed from (
      select coalesce(o.j ->> 'full_name', n.j ->> 'full_name') as name
      from (select j, (j ->> 'membership_id')::uuid as mid from jsonb_array_elements(r.rows) j) o
      full join (select to_jsonb(x) as j, x.membership_id as mid from public.payroll_export(r.organisation_id, r.from_on, r.to_on, r.location_id) x) n on n.mid = o.mid
      where private.pay_row_money(o.j) is distinct from private.pay_row_money(n.j)
        -- on one side only, and with nothing to pay there: a row for a bonus or tips alone, or for a shift on the rota
        and not (n.mid is null and private.pay_row_empty(o.j)) and not (o.mid is null and private.pay_row_empty(n.j))) z;
  end if;
  perform private.hr_log(r.organisation_id, null, 'view_pay_run', jsonb_build_object('run_id', r.id));
  return jsonb_build_object('id', r.id, 'from', r.from_on, 'to', r.to_on, 'location_id', r.location_id, 'state', r.state, 'made_at', r.made_at,
    'made_by', (select private.person_name(p.preferred_name, p.full_name) from public.profiles p where p.id = r.made_by),
    'downloaded_at', r.downloaded_at, 'closed_at', r.closed_at, 'replaces_id', r.replaces_id,
    'replaced_by', (select n.id from private.pay_runs n where n.replaces_id = r.id), 'rows', r.rows, 'changed', v_changed);
end;
$$;
create function private.pay_row_empty(p_row jsonb)
returns boolean
language sql immutable set search_path = '' as $$
  select not exists (select 1 from unnest('{paid_minutes,unapproved_entries,gross_pence,leave_minutes,leave_pence,sick_days,salary_period_pence,holiday_pence}'::text[]) k
                     where coalesce((p_row ->> k)::bigint, 0) <> 0);
$$;

-- The file itself. An old one can be read on its page, not downloaded: paying from it would pay twice.
create function public.pay_run_file(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.pay_runs := private.require_pay_run(p_id);
begin
  select * into r from private.pay_runs where id = p_id for update;
  if r.state <> 'made' then raise exception 'This payroll file was replaced or taken back. Use the newer one.' using errcode = 'P0001'; end if;
  update private.pay_runs set downloaded_at = coalesce(downloaded_at, now()) where id = r.id;
  perform private.hr_log(r.organisation_id, null, 'export_payroll', jsonb_build_object('from', r.from_on, 'to', r.to_on, 'location', r.location_id, 'run_id', r.id));
  return jsonb_build_object('from', r.from_on, 'to', r.to_on, 'location_id', r.location_id, 'rows', r.rows);
end;
$$;

-- p_not_paid: the person says that nobody was paid from a file that was downloaded.
create function public.pay_take_back_run(p_id uuid, p_not_paid boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare r private.pay_runs := private.require_pay_run(p_id);
begin
  perform private.pay_lock(r.organisation_id);
  select * into r from private.pay_runs where id = p_id for update;
  if r.state = 'taken_back' then return; end if;
  if r.state <> 'made' then raise exception 'This payroll file was replaced already.' using errcode = 'P0001'; end if;
  if r.downloaded_at is not null and not coalesce(p_not_paid, false) then
    raise exception 'This file was downloaded. Confirm that nobody was paid from it.' using errcode = 'P0001';
  end if;
  update private.pay_runs set state = 'taken_back', closed_at = now(), closed_by = (select auth.uid()) where id = r.id;
  update private.pay_run_items set live = false where run_id = r.id;
  perform private.hr_log(r.organisation_id, null, 'take_back_pay_run', jsonb_build_object('run_id', r.id));
end;
$$;

-- Agreed bonuses and tips in no file yet, up to a day.
create function public.pay_extras_waiting(p_org uuid, p_to date, p_location uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  return (select jsonb_build_object('bonuses', count(*) filter (where e.source = 'bonus'), 'bonus_pence', coalesce(sum(e.pence) filter (where e.source = 'bonus'), 0),
                                    'tips', count(*) filter (where e.source = 'tips'), 'tips_pence', coalesce(sum(e.pence) filter (where e.source = 'tips'), 0))
          from private.pay_extras_due(p_org, p_to, p_location) e
          where e.membership_id in (select private.rls_hr_people('pay.manage')) and not private.pay_in_file(e.source, e.source_id));
end;
$$;

create function public.pay_file_layout(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  return (select jsonb_build_object('columns', l.columns, 'updated_at', l.updated_at) from private.pay_file_layouts l where l.organisation_id = p_org);
end;
$$;

-- p_seen: updated_at of the layout on the page, null for the first. An empty list goes back to the ordinary file.
create function public.pay_save_file_layout(p_org uuid, p_seen timestamptz, p_columns jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  c_keys constant text[] := '{period_from,period_to,payroll_id,name,pay_type,contracted_hours,rota_hours,paid_hours,training_hours,leave_hours,rate,worked_gross,training_gross,leave_gross,gross,holiday_basis,rolled_up,sick_days,ssp_days,ssp,salary,holiday_rate,holiday_weeks,holiday_pay,bonus,tips}';
  v_at timestamptz;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot change the columns of the payroll file.' using errcode = '42501';
  end if;
  if p_columns is null or jsonb_typeof(p_columns) <> 'array' or jsonb_array_length(p_columns) > 60 or exists (
       select 1 from jsonb_array_elements(p_columns) c where jsonb_typeof(c) <> 'object' or char_length(btrim(coalesce(c ->> 'heading', ''))) not between 1 and 80
         or coalesce(c ->> 'key', '') <> '' and c ->> 'key' <> all (c_keys)) then
    raise exception 'Each column needs a heading of 1 to 80 characters. 60 columns at most.' using errcode = 'P0001';
  end if;
  perform private.pay_lock(p_org);
  select l.updated_at into v_at from private.pay_file_layouts l where l.organisation_id = p_org;
  if v_at is distinct from p_seen then raise exception 'Somebody else changed the columns in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if jsonb_array_length(p_columns) = 0 then delete from private.pay_file_layouts where organisation_id = p_org;
  else
    insert into private.pay_file_layouts (organisation_id, columns, updated_by)
    values (p_org, (select jsonb_agg(jsonb_build_object('heading', btrim(c ->> 'heading'), 'key', coalesce(c ->> 'key', '')) order by i) from jsonb_array_elements(p_columns) with ordinality x(c, i)), (select auth.uid()))
    on conflict (organisation_id) do update set columns = excluded.columns, updated_by = excluded.updated_by, updated_at = clock_timestamp();
  end if;
  perform private.hr_log(p_org, null, 'save_pay_layout', null);
end;
$$;

-- 6 years after the period (longer when the business says so, or while a person in the file is on hold).
create function private.hr_purge_pay_runs(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform set_config('taventra.hr_purge', 'on', true);
  with due as (
    select r.id from private.pay_runs r
    where r.to_on + make_interval(months => private.hr_keep_months(r.organisation_id, 'pay_runs')) < p_today
      and not private.hr_held(r.organisation_id, 'pay_runs', r.id, null)
      and not exists (select 1 from private.hr_holds h where h.organisation_id = r.organisation_id and h.released_at is null and h.membership_id = any (r.members))
    order by r.to_on, r.id limit greatest(coalesce(p_limit, 500), 1) for update of r skip locked
  ), gone as (delete from private.pay_runs r using due where r.id = due.id returning r.id)
  select count(*) into n from gone;
  delete from private.pay_run_items where run_id is null and not live;
  perform set_config('taventra.hr_purge', '', true);
  return n;
end;
$$;
update private.hr_retention_kinds set purge_fn = 'hr_purge_pay_runs' where kind = 'pay_runs';

revoke all on function private.tg_pay_run_kept(), private.pay_lock(uuid), private.pay_extras_due(uuid, date, uuid), private.pay_in_file(text, uuid), private.pay_run_reach(private.pay_runs),
  private.require_pay_run(uuid), private.pay_scope(uuid, uuid), private.pay_row_money(jsonb), private.pay_row_empty(jsonb), private.hr_purge_pay_runs(date, integer) from public, anon, authenticated;
revoke all on function public.pay_make_run(uuid, date, date, uuid, uuid), public.pay_runs(uuid), public.pay_run(uuid), public.pay_run_file(uuid), public.pay_take_back_run(uuid, boolean),
  public.pay_extras_waiting(uuid, date, uuid), public.pay_file_layout(uuid), public.pay_save_file_layout(uuid, timestamptz, jsonb) from public, anon;
grant execute on function public.pay_make_run(uuid, date, date, uuid, uuid), public.pay_runs(uuid), public.pay_run(uuid), public.pay_run_file(uuid), public.pay_take_back_run(uuid, boolean),
  public.pay_extras_waiting(uuid, date, uuid), public.pay_file_layout(uuid), public.pay_save_file_layout(uuid, timestamptz, jsonb) to authenticated;
