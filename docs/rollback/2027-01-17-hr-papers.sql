-- Taventra Hub · Roll back of HR Stage A "Papers" (20270117010100 to 20270117010600).
-- Put the app back to its earlier version first: the new screens call these functions.
-- Run from the top: the last migration comes off first.
-- What is lost: HR set-up, keeping times and holds, letters and signatures, union statement records. Export them first.

-- 20270117010300_hr_permissions: takes the four permissions away from every role that has them.
delete from public.permissions where key in ('hr.approve', 'hr.hire', 'hr.cases', 'staff.reviews');

-- 20270117010200_hr_retention
select cron.unschedule('hr-retention');
create or replace function private.staff_documents_sweep(p_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_purged int := 0;
  v_reminded int := 0;
  r record;
begin
  with ended as (
    select m.id, coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) as ended_on
    from public.memberships m
    where m.ends_on is not null or m.deleted_at is not null
  ), due as (
    select sd.id from private.staff_documents sd
    join ended e on e.id = sd.membership_id
    where e.ended_on + case when sd.kind = 'right_to_work' then interval '2 years' else interval '6 years' end < v_today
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
    select g.organisation_id, null, g.membership_id, 'purge_document',
           jsonb_build_object('document_id', g.id, 'kind', g.kind)
    from gone g
  )
  select count(*) into v_purged from gone;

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
$$;
create or replace function private.purge_deleted_members()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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
$$;
drop trigger if exists staff_documents_held on private.staff_documents;
drop function if exists private.tg_staff_document_held(), public.hr_holds_list(uuid), public.hr_release_hold(uuid), public.hr_hold_records(uuid, text),
  private.hr_purge(date, integer), private.hr_purge_contracts(date, integer), private.hr_purge_right_to_work(date, integer),
  private.hr_purge_documents(text, date, integer), private.hr_held(uuid, text, uuid, uuid);

-- 20270117010100_hr_setup
drop function if exists public.hr_save_setup(uuid, integer, jsonb), public.hr_setup(uuid), private.hr_part_on(uuid, text),
  private.hr_report_readers(uuid), private.hr_settings_of(uuid), private.hr_months_words(integer), private.hr_keep_months(uuid, text);
drop table if exists private.hr_holds, private.hr_retention, private.hr_retention_kinds, private.hr_settings;
-- The log keeps its lines, so its list of actions stays a table. Nothing older depends on the fixed list.
