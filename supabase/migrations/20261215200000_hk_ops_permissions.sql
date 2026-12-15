-- Taventra Hub · Housekeeping: occupancy and lost-property disposal permissions (15/12/2026,
-- owner answers to the design questions; docs/superpowers/specs/2026-12-09-housekeeping-rooms-design.md §10).
--  * housekeeping.occupancy: set whether a room is vacant, occupied, due out, departed or
--    arriving. Owner, Admin, General Manager, Manager, Duty Manager and everyone with
--    housekeeping.manage; businesses give it to reception through their own roles.
--  * housekeeping.lost_dispose: mark lost property as disposed of, with a reason. Owner,
--    Admin, General Manager and everyone with housekeeping.manage.
--  * hk_set_occupancy also accepts housekeeping.occupancy; the per-property "occupancy by
--    anyone who sees the board" setting still works as before. Signature and grants unchanged.
-- Tests: supabase/tests/housekeeping_ops_test.sql (O1–O3).

insert into public.permissions (key, module_key, description) values
  ('housekeeping.occupancy', 'housekeeping', 'Set whether a room is vacant, occupied, due out, departed or arriving'),
  ('housekeeping.lost_dispose', 'housekeeping', 'Mark lost property as disposed of, with a reason')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select key, 'housekeeping.occupancy' from public.role_templates
where key in ('owner', 'admin', 'general_manager', 'manager', 'duty_manager')
union
select role_key, 'housekeeping.occupancy' from public.role_template_permissions where permission_key = 'housekeeping.manage'
union
select key, 'housekeeping.lost_dispose' from public.role_templates where key in ('owner', 'admin', 'general_manager')
union
select role_key, 'housekeeping.lost_dispose' from public.role_template_permissions where permission_key = 'housekeeping.manage'
on conflict do nothing;

-- Existing businesses' system roles follow their templates.
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('housekeeping.occupancy', 'housekeeping.lost_dispose')
on conflict do nothing;

create or replace function public.hk_set_occupancy(p_org uuid, p_room_id uuid, p_occupancy text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.hk_rooms;
  st public.hk_room_status;
  v_by_view boolean;
  v_dirty boolean;
begin
  select * into r from public.hk_rooms where id = p_room_id and organisation_id = p_org;
  select coalesce((select s.occupancy_by_view from public.hk_settings s where s.location_id = r.location_id), false)
    into v_by_view;
  if r.id is null or not (
    private.hk_can_any(p_org, r.location_id, r.department_id,
      array['housekeeping.manage', 'housekeeping.occupancy'])
    or (v_by_view and private.hk_can_any(p_org, r.location_id, r.department_id,
          array['housekeeping.view', 'housekeeping.clean', 'housekeeping.inspect']))
  ) then
    raise exception 'You cannot change who is in this room.' using errcode = '42501';
  end if;
  st := private.require_hk_room(p_org, p_room_id,
          array['housekeeping.view', 'housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage',
                'housekeeping.occupancy']);
  if p_occupancy is null or p_occupancy not in ('vacant', 'occupied', 'due_out', 'departed', 'arriving') then
    raise exception 'Choose vacant, occupied, due out, departed or arriving.' using errcode = 'P0001';
  end if;
  if st.occupancy = p_occupancy then
    return;
  end if;
  -- A departed guest makes a clean room dirty; its open inspection run (if any) stops counting.
  v_dirty := p_occupancy = 'departed' and st.cleanliness in ('clean', 'inspected');
  update public.hk_room_status
  set occupancy = p_occupancy,
      cleanliness = case when v_dirty then 'dirty' else cleanliness end,
      current_run_id = case when v_dirty then null else current_run_id end,
      current_run_kind = case when v_dirty then null else current_run_kind end,
      updated_by = (select auth.uid()), updated_at = now()
  where room_id = p_room_id;
  perform private.hk_log(p_org, p_room_id, 'occupancy', st.occupancy, p_occupancy,
    case when v_dirty then 'Needs cleaning after departure' end, null, null);
end;
$$;
