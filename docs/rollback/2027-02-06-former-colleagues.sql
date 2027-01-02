-- Rollback of 20270206100010_former_colleagues.sql: a person who is erased takes their hours, shifts, leave and pay rates along again, and reports of old years shrink.
-- The colleagues without a name made so far stay, with their records.
drop function private.purge_deleted_members(integer);
CREATE FUNCTION private.purge_deleted_members()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
  v_state text;
begin
  for r in
    select d.id, d.membership_id, d.user_id
    from public.deleted_members d
    join public.memberships m on m.id = d.membership_id
    where d.retain_until <= (now() at time zone 'Europe/London')::date
      and d.restored_at is null and m.deleted_at is not null
      -- a person whose records are kept for a claim stays until the hold ends
      and not exists (select 1 from private.hr_holds h where h.membership_id = m.id and h.released_at is null)
    order by d.retain_until, d.id
  loop
    begin
      delete from public.memberships where id = r.membership_id; -- cascades to the archive row
      if not exists (select 1 from public.memberships where user_id = r.user_id)
         and not exists (select 1 from private.platform_admins where user_id = r.user_id) then
        delete from auth.users where id = r.user_id;
      end if;
      n := n + 1;
    exception when others then
      v_state := sqlstate;
      raise warning 'a deleted person could not be erased (%)', v_state;
      insert into private.app_faults as f (on_day, kind, route, digest, release, seen)
      values ((now() at time zone 'Europe/London')::date, 'part', 'Erasing deleted people', v_state, 'database', 1)
      on conflict (on_day, kind, route, digest) do update set seen = f.seen + 1, last_at = clock_timestamp();
    end;
  end loop;
  -- Archive rows of people who came back are history only; drop them on the same clock.
  delete from public.deleted_members
  where restored_at is not null and retain_until <= (now() at time zone 'Europe/London')::date;
  return n;
end;
$function$;
revoke all on function private.purge_deleted_members() from public, anon, authenticated;
select cron.schedule('purge-deleted-people', '17 3 * * *', $$select private.purge_deleted_members()$$);
drop function private.keep_nameless(uuid);
drop function private.forget_person(uuid, uuid, uuid, uuid, uuid, text[], text[]);
drop function private.blank_person_audit(uuid, uuid, uuid, uuid, uuid, uuid[], text[], text[]);
drop function private.json_nameless(jsonb, uuid, uuid, uuid, uuid, text[], text[], boolean);
drop function private.whole_words(text);
alter table public.deleted_members drop column erase_tried_on;
drop function private.rows_of_a_business(regclass);
drop function private.shift_details_nameless(jsonb, uuid, uuid);
-- The line that let an erasure through goes from every check again.
do $p$
declare
  r record;
begin
  for r in select p.oid from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace and p.prosrc like '%taventra.erasing_person%' loop
    execute regexp_replace(pg_get_functiondef(r.oid), E'  -- Somebody is erased: a colleague without a name takes over the record \\(20270206100010\\)\\.\n  if [^\n]*taventra\\.erasing_person[^\n]* then return new; end if;\n', '');
  end loop;
end $p$;
CREATE OR REPLACE FUNCTION private.audit_row_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  org_column text := tg_argv[0];
  redact text[] := coalesce(tg_argv[1:tg_nargs - 1], '{}'::text[]);
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  row_data jsonb := coalesce(new_row, old_row);
  diff jsonb := '{}'::jsonb;
  k text;
begin
  old_row := old_row - redact;
  new_row := new_row - redact;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(new_row) loop
      if k <> 'updated_at' and (new_row -> k) is distinct from (old_row -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('old', old_row -> k, 'new', new_row -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then
      return new;
    end if;
  elsif tg_op = 'INSERT' then
    diff := new_row;
  else
    diff := old_row;
  end if;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (
    (row_data ->> org_column)::uuid,
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    case when row_data ? 'id' then (row_data ->> 'id')::uuid end,
    diff
  );

  return coalesce(new, old);
end;
$function$;
CREATE OR REPLACE FUNCTION public.team_leavers(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(left_at timestamp with time zone, full_name text, joined_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not (private.module_member(p_org, 'staff')
          and private.has_permission(p_org, 'staff.view')
          and private.has_permission(p_org, 'locations.access_all')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  with gone as (
    select (x.last_day::timestamp at time zone 'Europe/London') as gone_at, x.user_id, x.joined
    from (select m.user_id, m.joined_at as joined,
                 coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) as last_day
          from public.memberships m where m.organisation_id = p_org) x
    where x.last_day between p_from and least(p_to, private.org_today(p_org))
    union all
    -- Rows removed outright, before deleted people were kept.
    select al.occurred_at, private.try_uuid(al.changes ->> 'user_id'), nullif(al.changes ->> 'joined_at', '')::timestamptz
    from public.audit_logs al
    where al.organisation_id = p_org and al.entity_type = 'memberships' and al.action = 'delete'
      and (al.occurred_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select g.gone_at,
    case when p.id is null then 'Former team member' else private.person_name(p.preferred_name, p.full_name) end,
    g.joined
  from gone g
  left join public.profiles p on p.id = g.user_id
  order by g.gone_at desc, g.user_id;
end;
$function$;
