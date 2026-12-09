-- Taventra Hub · Housekeeping & Rooms v0: the board read.
--
-- hk_board(org, property): every room in use at a property with its status and room type, in
-- one call for the board. SECURITY INVOKER: the caller's own RLS decides which rooms come
-- back (module, permission, property and department), exactly as reading the tables would.
-- Ordered by number, then id, so the app can page past 1,000 rooms with fetchAll().
-- Tests: supabase/tests/housekeeping_test.sql (H6, H16).

create or replace function public.hk_board(p_org uuid, p_location_id uuid)
returns table (
  room_id uuid, number text, floor text, zone text, department_id uuid, room_type_id uuid,
  room_type_name text, standard_minutes integer, occupancy text, cleanliness text, service text,
  priority smallint, assigned_to uuid, note text, current_run_id uuid, current_run_kind text,
  last_cleaned_at timestamptz, last_inspected_at timestamptz, updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, r.number, r.floor, r.zone, r.department_id, r.room_type_id, t.name, t.standard_minutes,
         s.occupancy, s.cleanliness, s.service, s.priority, s.assigned_to, s.note, s.current_run_id,
         s.current_run_kind, s.last_cleaned_at, s.last_inspected_at, s.updated_at
  from public.hk_rooms r
  join public.hk_room_status s on s.room_id = r.id
  join public.hk_room_types t on t.id = r.room_type_id
  where r.organisation_id = p_org and r.location_id = p_location_id and r.archived_at is null
  order by r.number, r.id;
$$;
revoke all on function public.hk_board(uuid, uuid) from public, anon;
grant execute on function public.hk_board(uuid, uuid) to authenticated;
