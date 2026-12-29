-- Taventra Hub · Key figures, the six-month reminder and one-to-ones that are due (plan "HR: the 7 pillars", task 9).
--
--  * Key figures: a business chooses, for each position, which facts are shown (HR set-up). Only counts from records that the app
--    has, over the last 28 days, "22 of 26". No score, no order of people, no average. Sickness, leave, lateness and speed are not
--    among the choices. The person and their managers get the same answer. No records is null, never 0.
--  * My work of a person's managers: they reach six months on a date; "Have you talked about how it is going?". It suggests nothing.
--  * One-to-ones due: one row with a number. Improvement plans play no part in it.
-- Test: supabase/tests/hr_key_figures_test.sql.
create function private.hr_six_months(p_from date)
returns date
language sql immutable set search_path = '' as $$ select (p_from + interval '6 months')::date; $$;

create function private.hr_key_figures(p_membership uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid; v_user uuid; v_role uuid; v_pos uuid := private.hr_main_position(p_membership);
  v_to date; v_from date; v_keys jsonb; v_out jsonb := '[]'; k text; v_done integer; v_of integer; v_module text;
begin
  select m.organisation_id, m.user_id, m.role_id into v_org, v_user, v_role from public.memberships m where m.id = p_membership;
  if v_pos is null then return null; end if;
  select s.key_figures -> v_pos::text into v_keys from private.hr_settings s where s.organisation_id = v_org;
  if v_keys is null or jsonb_array_length(v_keys) = 0 then return null; end if;
  v_to := private.org_today(v_org) - 1;  -- whole days
  v_from := v_to - 27;
  for k in select x from jsonb_array_elements_text(v_keys) x order by array_position(array['checks_on_time', 'procedures_read', 'certificates_in_date', 'issues_on_time', 'bookings_served', 'rooms_finished'], x) loop
    v_module := case k when 'checks_on_time' then 'daily_operations' when 'procedures_read' then 'sop_library' when 'certificates_in_date' then 'staff'
                       when 'issues_on_time' then 'incidents' when 'bookings_served' then 'spa' when 'rooms_finished' then 'housekeeping' end;
    if v_module is null or not private.module_enabled(v_org, v_module) then continue; end if;
    v_done := null; v_of := null;
    if k = 'checks_on_time' then
      -- checks with a time to be done by, which this person finished
      select count(*) filter (where (r.completed_at at time zone o.timezone) <= r.run_date + t.due_time), count(*) into v_done, v_of
      from public.checklist_runs r join public.checklist_templates t on t.id = r.template_id and t.due_time is not null join public.organisations o on o.id = r.organisation_id
      where r.organisation_id = v_org and r.completed_by = v_user and r.completed_at is not null and r.is_scheduled and r.run_date between v_from and v_to;
    elsif k = 'procedures_read' then
      -- as it stands now: the procedures this person is asked to confirm
      select count(*) filter (where exists (select 1 from public.sop_acknowledgements a where a.version_id = v.id and a.user_id = v_user)), count(*) into v_done, v_of
      from public.sop_versions v where v.organisation_id = v_org and v.status = 'published' and v.requires_acknowledgement and private.sop_ack_required(v.id, v_user);
    elsif k = 'certificates_in_date' then
      -- as it stands now: the latest of each certificate held, and the required ones that are missing
      with held as (
        select lower(btrim(c.name)) as name, bool_or(c.expires_on is null or c.expires_on > v_to) as ok, array_agg(c.qualification_type_id) as types
        from public.certificates c where c.membership_id = p_membership group by 1),
      missing as (
        select distinct q.id from public.qualification_requirements r join public.qualification_types q on q.id = r.qualification_type_id and q.archived_at is null
        where r.organisation_id = v_org and (r.role_id is null or r.role_id = v_role)
          and (r.department_id is null or exists (select 1 from public.employee_assignments ea where ea.membership_id = p_membership and ea.department_id = r.department_id))
          and not exists (select 1 from held h where h.name = lower(btrim(q.name)) or q.id = any (h.types)))
      select (select count(*) from held where ok), (select count(*) from held) + (select count(*) from missing) into v_done, v_of;
    elsif k = 'issues_on_time' then
      -- issues have no date to be closed by: given to this person in these days, and closed
      select count(*) filter (where i.status = 'resolved'), count(*) into v_done, v_of
      from public.incident_reports i where i.organisation_id = v_org and i.assigned_to = v_user
        and (i.reported_at at time zone (select o.timezone from public.organisations o where o.id = v_org))::date between v_from and v_to;
    elsif k = 'bookings_served' then
      -- guests who cancelled or didn't come are left out
      select count(*) filter (where a.status = 'completed'), count(*) into v_done, v_of
      from public.spa_appointments a where a.organisation_id = v_org and a.therapist_id = p_membership and a.status in ('booked', 'checked_in', 'completed')
        and (a.starts_at at time zone (select o.timezone from public.organisations o where o.id = v_org))::date between v_from and v_to;
    else
      select count(*) filter (where exists (select 1 from public.hk_room_events f where f.room_id = e.room_id and f.kind = 'clean_finished' and f.actor_id = v_user and f.at >= e.at and f.at < e.at + interval '1 day')), count(*) into v_done, v_of
      from (select distinct on (e.room_id, (e.at at time zone o.timezone)::date) e.room_id, e.at from public.hk_room_events e join public.organisations o on o.id = e.organisation_id
            where e.organisation_id = v_org and e.actor_id = v_user and e.kind = 'clean_started' and (e.at at time zone o.timezone)::date between v_from and v_to
            order by e.room_id, (e.at at time zone o.timezone)::date, e.at) e;
    end if;
    v_out := v_out || jsonb_build_object('key', k, 'done', case when v_of > 0 then v_done end, 'of', nullif(v_of, 0), 'now', k in ('procedures_read', 'certificates_in_date'));
  end loop;
  if jsonb_array_length(v_out) = 0 then return null; end if;
  return jsonb_build_object('position', (select j.name from public.job_positions j where j.id = v_pos), 'from', v_from, 'to', v_to, 'items', v_out);
end;
$$;

-- The page of one person gets the figures, and the date of six months while it is ahead and the business wants the reminder.
do $mig$
declare
  d text := pg_get_functiondef('public.hr_growing(uuid)'::regprocedure);
  o constant text := $q$      'keep_months', private.hr_keep_months(v_org, 'contracts'),$q$;
begin
  if position(o in d) = 0 then raise exception 'hr_growing is not the expected version; nothing changed.'; end if;
  execute replace(d, o, o || $q$
      'figures', case when v_side in ('self', 'manager') then private.hr_key_figures(mm.id) end,
      'six_months_on', case when v_side in ('self', 'manager') and s.service_reminder and private.hr_six_months(mm.starts_on) >= private.org_today(v_org)
                         and mm.starts_on <= private.org_today(v_org) then private.hr_six_months(mm.starts_on) end,$q$);
end
$mig$;

-- My work of managers, about the people they manage today. Names and first days they can already see in the staff list.
create function private.hr_growing_attention(p_org uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz, link text, ref_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_mid uuid := private.my_membership(p_org);
  v_today date := private.org_today(p_org);
  s private.hr_settings;
begin
  if v_mid is null or not private.module_member(p_org, 'hr_pay') or not private.has_permission(p_org, 'staff.reviews') then return; end if;
  s := private.hr_settings_of(p_org);
  if s.service_reminder then
    return query
    select 'six_months_soon', 3, private.person_name(p.preferred_name, p.full_name) || ' reaches six months on ' || to_char(private.hr_six_months(m.starts_on), 'DD/MM/YYYY'),
           'Have you talked about how it is going?', private.hr_six_months(m.starts_on)::timestamp at time zone o.timezone, '/staff/' || m.id || '?tab=growing', m.id, null::uuid
    from public.memberships m join public.organisations o on o.id = m.organisation_id left join public.profiles p on p.id = m.user_id
    where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null and m.ends_on is null and m.id <> v_mid
      and private.hr_six_months(m.starts_on) between v_today and v_today + s.service_reminder_days
      and m.id in (select private.rls_manageable_members('staff.reviews'))
      and not exists (select 1 from private.hr_meetings x where x.membership_id = m.id and x.kind <> 'improvement'
                      and x.held_on >= private.hr_six_months(m.starts_on) - s.service_reminder_days);
  end if;
  if s.one_to_one_every_weeks is not null then
    return query
    select 'one_to_one_due', 3, 'It is time for a one-to-one with ' || count(*) || case when count(*) = 1 then ' person' else ' people' end, null::text, null::timestamptz, '/staff/goals', p_org, null::uuid
    from public.memberships m
    left join lateral (select max(x.held_on) as last_on, bool_or(x.held_on is null and x.cancelled_at is null and x.planned_at > now()) as planned
                       from private.hr_meetings x where x.membership_id = m.id and x.kind <> 'improvement') t on true
    where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null and (m.ends_on is null or m.ends_on >= v_today) and m.id <> v_mid
      and m.id in (select private.rls_manageable_members('staff.reviews'))
      and not coalesce(t.planned, false) and coalesce(t.last_on, m.starts_on, (m.joined_at at time zone 'Europe/London')::date) <= v_today - 7 * s.one_to_one_every_weeks
    having count(*) > 0;
  end if;
end;
$$;

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  o := '  -- Recipe costing: a priced dish whose expected GP';
  if position(o in d) = 0 or position('hr_growing_attention' in d) > 0 then raise exception 'action_items_for is not the expected version; nothing changed.'; end if;
  d := replace(d, o, $q$  -- HR: people the caller manages who reach six months, and one-to-ones that are due. The function checks the permission.
  if v_all or p_kinds && array['six_months_soon', 'one_to_one_due']::text[] then
    return query select ga.* from private.hr_growing_attention(p_organisation_id) ga where v_all or ga.kind = any (p_kinds);
  end if;

$q$ || o);
  execute d;
  d := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  o := $q$    ('letter_to_sign',               array['mine']),$q$;
  if position(o in d) = 0 then raise exception 'action_kind_departments is not the expected version; nothing changed.'; end if;
  execute replace(d, o, o || $q$
    ('six_months_soon',              array['team']),
    ('one_to_one_due',               array['team']),$q$);
end
$mig$;

revoke all on function private.hr_six_months(date), private.hr_key_figures(uuid), private.hr_growing_attention(uuid) from public, anon, authenticated;
grant execute on function private.hr_growing_attention(uuid) to authenticated;
