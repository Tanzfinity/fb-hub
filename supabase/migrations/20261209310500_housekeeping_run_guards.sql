-- Taventra Hub · Housekeeping v0 fixes (1/2): the guard on completing a room's checklist run.
--
-- Replaces private.hk_after_run_completed (20261209310300). Completing a room's checklist run
-- on the Checklists screen now follows the same rules as the housekeeping screens:
--  * a cleaning run: an attendant only for a room assigned to them or to nobody
--    (private.hk_check_assignment, as hk_finish_clean);
--  * the room must be in use and in service;
--  * a run that is no longer the room's current run (the inspection failed, the room departed,
--    went back into service or was cleaned again) is refused: it no longer counts. Such a run
--    stays "in progress" in Checklists history. A "cancelled" run status was considered and
--    left out: it would change the Daily Operations status rule, its screens, reports and
--    exports for one module's edge case;
--  * with Housekeeping switched off, the run completes as a plain checklist and the room is
--    not changed, so nobody is left with a run they cannot finish.
-- Tests: supabase/tests/housekeeping_test.sql (H12, H16, H18, H19, H22).

create or replace function private.hk_after_run_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.hk_room_status;
  r public.hk_rooms;
  v_client uuid := nullif(current_setting('taventra.hk_client_id', true), '')::uuid;
begin
  select * into st from public.hk_room_status where current_run_id = new.id for update;
  if st.room_id is null then
    -- Not a room's current run: either not a housekeeping run at all, or one that no longer counts.
    select rm.* into r from public.hk_room_events e join public.hk_rooms rm on rm.id = e.room_id
    where e.checklist_run_id = new.id and e.organisation_id = new.organisation_id
    limit 1;
    if r.id is null or not private.module_enabled(r.organisation_id, 'housekeeping') then
      return null;
    end if;
    raise exception 'This room checklist no longer counts: the room has changed since it was opened. Start again from the room.'
      using errcode = 'P0001';
  end if;
  select * into r from public.hk_rooms where id = st.room_id;
  if not private.module_enabled(r.organisation_id, 'housekeeping') then
    return null;
  end if;
  if r.archived_at is not null then
    raise exception 'This room is no longer in use.' using errcode = 'P0001';
  end if;
  if st.service <> 'in_service' then
    raise exception 'This room is out of order. It needs cleaning again once it is back in service.'
      using errcode = 'P0001';
  end if;
  if st.current_run_kind = 'inspect' then
    if not private.hk_can_any(r.organisation_id, r.location_id, r.department_id,
                              array['housekeeping.inspect', 'housekeeping.manage']) then
      raise exception 'Only someone who inspects rooms can complete this inspection.' using errcode = '42501';
    end if;
    if st.cleanliness <> 'clean' then
      raise exception 'This room checklist no longer counts: the room has changed since it was opened. Start again from the room.'
        using errcode = 'P0001';
    end if;
    perform private.hk_complete(r.organisation_id, r.id, 'inspect', new.id, null, v_client);
  else
    if not private.hk_can_any(r.organisation_id, r.location_id, r.department_id,
                              array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']) then
      raise exception 'Only housekeeping staff can complete this room''s cleaning checklist.' using errcode = '42501';
    end if;
    perform private.hk_check_assignment(r.organisation_id, st);
    if st.cleanliness <> 'in_progress' then
      raise exception 'This room checklist no longer counts: the room has changed since it was opened. Start again from the room.'
        using errcode = 'P0001';
    end if;
    perform private.hk_complete(r.organisation_id, r.id, 'clean', new.id, null, v_client);
  end if;
  return null;
end;
$$;
revoke all on function private.hk_after_run_completed() from public;
