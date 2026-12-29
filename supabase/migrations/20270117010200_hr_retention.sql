-- Taventra Hub · How long HR records are kept, holds, and the nightly clean-up (plan "HR: the 7 pillars", task 1).
--
--  * private.hr_retention_kinds is Taventra's list: what each kind starts as, the least and the most, and the rule behind
--    the least where there is one. private.hr_retention holds only what a business changed.
--    Most is 10 years, because a deleted person's whole archive goes after 10 years (purge_deleted_members); 2 for applicants.
--  * A later stage adds its records by writing private.<name>(p_today date, p_limit integer) returns integer and putting <name>
--    in purge_fn. It must use private.hr_keep_months() and skip what private.hr_held() says.
--  * private.hr_holds: "keep this for a claim". A hold with a person keeps every HR record of that person, and the person's archive.
--    A hold of a closed kind (cases) holds as well, but never shows in hr_holds_list() or in an answer to somebody else.
--  * The documents on a person's profile now follow the business's own times. The older nightly job (staff-documents-sweep)
--    uses the same function, so nothing is deleted by a second rule.
-- Sources for the least: tips, ERA 1996 s.27J (3 years) and accidents, RIDDOR 2013 reg. 12 (3 years), right-to-work copies (2 years after
-- employment, gov.uk employer's guide) and minimum wage records (6 years): plan's law table and COMPLIANCE_CHECKLIST 3.9. The rest is our judgement [A].
-- Previous staff_documents_sweep: 20261213001900. Previous purge_deleted_members: 20261209200200 or later (read from the database).
-- Test: supabase/tests/hr_setup_test.sql, staff_documents_test.sql, deleted_people_test.sql.
create table private.hr_retention_kinds (
  kind text primary key check (kind ~ '^[a-z][a-z_]{2,39}$'),
  sort integer not null,
  name text not null,
  default_months integer not null,
  min_months integer not null check (min_months >= 1),
  max_months integer not null,
  law_line text,                                         -- empty: our own lower limit, not a legal rule
  closed boolean not null default false,                 -- true: HR in general must not learn of it
  purge_fn text check (purge_fn ~ '^[a-z][a-z0-9_]{2,62}$'),
  check (default_months between min_months and max_months)
);
insert into private.hr_retention_kinds (kind, sort, name, default_months, min_months, max_months, law_line, closed, purge_fn) values
  ('applicants', 1, 'Details of applicants', 7, 1, 24, null, false, null),
  ('tips', 2, 'Tips records', 36, 36, 120, 'the Employment Rights Act 1996, section 27J', false, null),
  ('accidents', 3, 'Accident records', 36, 36, 120, 'RIDDOR 2013, regulation 12', false, null),
  ('right_to_work', 4, 'Copies for right-to-work checks', 24, 24, 120, 'the Home Office guide to right-to-work checks', false, 'hr_purge_right_to_work'),
  ('pay_runs', 5, 'Pay runs', 72, 72, 120, 'the rule for minimum wage records', false, null),
  ('contracts', 6, 'Contracts, signed letters, goals and one-to-ones', 72, 12, 120, null, false, 'hr_purge_contracts'),
  ('cases', 7, 'Cases', 72, 6, 120, null, true, null),
  ('surveys', 8, 'Survey answers', 12, 1, 120, null, false, null);

create table private.hr_retention (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null references private.hr_retention_kinds (kind),
  months integer not null check (months between 1 and 120),
  primary key (organisation_id, kind)
);
create index hr_retention_kind_idx on private.hr_retention (kind);

create table private.hr_holds (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text references private.hr_retention_kinds (kind),
  record_id uuid,
  membership_id uuid,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  held_by uuid references public.profiles (id) on delete set null,
  held_at timestamptz not null default now(),
  released_by uuid references public.profiles (id) on delete set null,
  released_at timestamptz,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  check (membership_id is not null or (kind is not null and record_id is not null))
);
create index hr_holds_org_idx on private.hr_holds (organisation_id);
create index hr_holds_kind_idx on private.hr_holds (kind, record_id);
create index hr_holds_member_idx on private.hr_holds (membership_id, organisation_id);
create index hr_holds_held_by_idx on private.hr_holds (held_by);
create index hr_holds_released_by_idx on private.hr_holds (released_by);

alter table private.hr_retention_kinds enable row level security;
alter table private.hr_retention enable row level security;
alter table private.hr_holds enable row level security;
revoke all on private.hr_retention_kinds, private.hr_retention, private.hr_holds from public, anon, authenticated;

create function private.hr_keep_months(p_org uuid, p_kind text)
returns integer
language sql stable security definer set search_path = '' as $$
  select greatest(coalesce((select r.months from private.hr_retention r where r.organisation_id = p_org and r.kind = k.kind), k.default_months), k.min_months)
  from private.hr_retention_kinds k where k.kind = p_kind;
$$;

create function private.hr_held(p_org uuid, p_kind text, p_record uuid, p_membership uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.hr_holds h
                 where h.organisation_id = p_org and h.released_at is null
                   and ((h.kind = p_kind and h.record_id = p_record) or h.membership_id = p_membership));
$$;

-- Documents on a person's profile: right-to-work copies on their own clock, contracts and other papers on the contracts clock.
-- Counted from the last day of employment, or the day the person was deleted.
create function private.hr_purge_documents(p_kind text, p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with due as (
    select sd.id from private.staff_documents sd
    join public.memberships m on m.id = sd.membership_id
    where (m.ends_on is not null or m.deleted_at is not null)
      and (sd.kind = 'right_to_work') = (p_kind = 'right_to_work')
      and coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) + make_interval(months => private.hr_keep_months(sd.organisation_id, p_kind)) < p_today
      and not private.hr_held(sd.organisation_id, p_kind, sd.id, sd.membership_id)
    order by sd.uploaded_at, sd.id
    limit greatest(coalesce(p_limit, 500), 1)
    for update of sd skip locked
  ), gone as (
    delete from private.staff_documents sd using due where sd.id = due.id
    returning sd.id, sd.organisation_id, sd.membership_id, sd.kind, sd.path
  ), queued as (
    insert into private.storage_purge_queue (bucket_id, path)
    select 'staff-docs', g.path from gone g
    on conflict (bucket_id, path) where done_at is null do nothing
  ), logged as (
    insert into private.hr_access_log (organisation_id, actor_id, membership_id, action, detail)
    select g.organisation_id, null, g.membership_id, 'purge_document', jsonb_build_object('document_id', g.id, 'kind', g.kind)
    from gone g
  )
  select count(*) into n from gone;
  return n;
end;
$$;
create function private.hr_purge_right_to_work(p_today date, p_limit integer) returns integer
language sql security definer set search_path = '' as $$ select private.hr_purge_documents('right_to_work', p_today, p_limit); $$;
create function private.hr_purge_contracts(p_today date, p_limit integer) returns integer
language sql security definer set search_path = '' as $$ select private.hr_purge_documents('contracts', p_today, p_limit); $$;

-- Every kind in turn. One that fails is undone and reported, and the others go on.
create function private.hr_purge(p_today date default null, p_limit integer default 500)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Europe/London')::date);
  k record; n integer; v_out jsonb := '{}';
begin
  for k in select x.kind, x.purge_fn from private.hr_retention_kinds x where x.purge_fn is not null order by x.sort loop
    begin
      execute format('select private.%I($1, $2)', k.purge_fn) into n using v_today, p_limit;
      v_out := v_out || jsonb_build_object(k.kind, n);
    exception when others then
      raise warning 'hr_purge: % failed (%)', k.kind, sqlstate;   -- the code only: a message could hold a value
      v_out := v_out || jsonb_build_object(k.kind, 'failed');
    end;
  end loop;
  delete from private.hr_holds where released_at < now() - interval '1 year';
  return v_out;
end;
$$;

-- "Keep everything about this person": HR, for the people in reach.
create function public.hr_hold_records(p_membership uuid, p_reason text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_id uuid;
begin
  select m.organisation_id into v_org from public.memberships m where m.id = p_membership;
  if v_org is null or not private.hr_can(v_org, 'hr.view') or not private.can_manage_member(p_membership, 'hr.view') then
    raise exception 'You cannot do this for this person.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'Say in a few words why these records are kept (3 to 300 characters).' using errcode = 'P0001';
  end if;
  perform 1 from public.memberships where id = p_membership for update;
  if exists (select 1 from private.hr_holds h where h.membership_id = p_membership and h.kind is null and h.released_at is null) then
    raise exception 'The records of this person are being kept already.' using errcode = 'P0001';
  end if;
  insert into private.hr_holds (organisation_id, membership_id, reason, held_by) values (v_org, p_membership, btrim(p_reason), (select auth.uid()))
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'hold_records', null);
  return v_id;
end;
$$;

create function public.hr_release_hold(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare h private.hr_holds;
begin
  select * into h from private.hr_holds where id = p_id for update;
  if h.id is null or h.kind is not null or not private.hr_can(h.organisation_id, 'hr.view')
     or not private.can_manage_member(h.membership_id, 'hr.view') then
    raise exception 'You cannot do this for this person.' using errcode = '42501';
  end if;
  if h.released_at is not null then return; end if;
  update private.hr_holds set released_at = now(), released_by = (select auth.uid()) where id = h.id;
  perform private.hr_log(h.organisation_id, h.membership_id, 'release_hold', null);
end;
$$;

create function public.hr_holds_list(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'membership_id', h.membership_id,
              'name', private.person_name(p.preferred_name, p.full_name), 'reason', h.reason, 'held_at', h.held_at,
              'held_by_name', case when b.id is not null then private.person_name(b.preferred_name, b.full_name) end) order by h.held_at desc, h.id), '[]'::jsonb)
          from private.hr_holds h
          join public.memberships m on m.id = h.membership_id
          left join public.profiles p on p.id = m.user_id
          left join public.profiles b on b.id = h.held_by
          where h.organisation_id = p_org and h.kind is null and h.released_at is null
            and h.membership_id in (select private.rls_manageable_members('hr.view')));
end;
$$;

-- A document of a person whose records are kept can't be removed by hand either. Only for a hold that HR can see: a closed one
-- (a case) must not give itself away, so it stops the nightly clean-up only. A person or business that is deleted takes theirs along.
create function private.tg_staff_document_held()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_catalog.pg_trigger_depth() = 1 and exists (
       select 1 from private.hr_holds h where h.membership_id = old.membership_id and h.kind is null and h.released_at is null) then
    raise exception 'The records of this person are being kept for a reason written in HR set-up. End that first.' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
create trigger staff_documents_held before delete on private.staff_documents for each row execute function private.tg_staff_document_held();

revoke all on function private.hr_keep_months(uuid, text), private.hr_held(uuid, text, uuid, uuid), private.hr_purge_documents(text, date, integer),
  private.hr_purge_right_to_work(date, integer), private.hr_purge_contracts(date, integer), private.hr_purge(date, integer), private.tg_staff_document_held()
  from public, anon, authenticated;
revoke all on function public.hr_hold_records(uuid, text), public.hr_release_hold(uuid), public.hr_holds_list(uuid) from public, anon;
grant execute on function public.hr_hold_records(uuid, text), public.hr_release_hold(uuid), public.hr_holds_list(uuid) to authenticated;

-- The two older jobs follow the same times and holds; the rest of each is unchanged -------------------------------------
CREATE OR REPLACE FUNCTION private.staff_documents_sweep(p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_purged int := 0;
  v_reminded int := 0;
  r record;
begin
  v_purged := private.hr_purge_documents('right_to_work', v_today, p_limit) + private.hr_purge_documents('contracts', v_today, p_limit);

  for r in
    select sd.id, sd.organisation_id, sd.membership_id, sd.title, sd.check_again_on,
           coalesce(nullif(p.preferred_name, ''), p.full_name, 'A team member') as person
    from private.staff_documents sd
    join public.memberships m on m.id = sd.membership_id and m.deleted_at is null and m.status = 'active'
    left join public.profiles p on p.id = m.user_id
    where sd.check_again_on is not null and sd.reminded_on is null
      and sd.check_again_on <= v_today + 28
    order by sd.check_again_on, sd.id
    limit greatest(coalesce(p_limit, 500), 1)
    for update of sd skip locked
  loop
    perform private.notify(r.organisation_id, u, 'hr.document_check_due', 'Document check due',
              r.person || ': "' || r.title || '" needs checking again by ' || to_char(r.check_again_on, 'DD/MM/YYYY') || '.',
              '/staff/' || r.membership_id, true)
    from private.members_with_permission(r.organisation_id, 'hr.view') u;
    update private.staff_documents set reminded_on = v_today where id = r.id;
    v_reminded := v_reminded + 1;
  end loop;

  delete from private.storage_purge_queue where done_at < now() - interval '30 days';
  return jsonb_build_object('purged', v_purged, 'reminded', v_reminded);
end;
$function$
;
CREATE OR REPLACE FUNCTION private.purge_deleted_members()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
begin
  for r in
    select d.id, d.membership_id, d.user_id
    from public.deleted_members d
    join public.memberships m on m.id = d.membership_id
    where d.retain_until <= (now() at time zone 'Europe/London')::date
      and d.restored_at is null and m.deleted_at is not null
      -- a person whose records are kept for a claim stays until the hold ends
      and not exists (select 1 from private.hr_holds h where h.membership_id = m.id and h.released_at is null)
  loop
    delete from public.memberships where id = r.membership_id; -- cascades to the archive row
    n := n + 1;
    if not exists (select 1 from public.memberships where user_id = r.user_id)
       and not exists (select 1 from private.platform_admins where user_id = r.user_id) then
      delete from auth.users where id = r.user_id;
    end if;
  end loop;
  -- Archive rows of people who came back are history only; drop them on the same clock.
  delete from public.deleted_members
  where restored_at is not null and retain_until <= (now() at time zone 'Europe/London')::date;
  return n;
end;
$function$
;

-- 04:19 on its own minute, away from the hourly jobs (cron_spread_test).
select cron.schedule('hr-retention', '19 4 * * *', 'select private.hr_purge()');
