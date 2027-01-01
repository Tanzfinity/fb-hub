-- Taventra Hub · A required check that was unticked again isn't done.
-- Before: any earlier tick counted, so a checklist could be finished with a required check open. Finished checklists don't change.
-- Roll back: docs/rollback/2027-02-07-checklist-latest-answer.sql
CREATE OR REPLACE FUNCTION private.checklist_run_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_missing int;
begin
  -- Somebody was erased: only their name leaves the record.
  if tg_op = 'UPDATE' and private.only_person_gone(to_jsonb(old), to_jsonb(new), '{started_by,completed_by}') then return new; end if;
  if old.status = 'completed' then
    raise exception 'This checklist has already been completed.' using errcode = 'P0001';
  end if;
  if new.status = 'completed' then
    select count(*) into v_missing
    from public.checklist_items i
    where i.version_id = old.version_id and i.required
      -- the latest answer counts, by the time it was given: an older tick that was taken away doesn't
      and not coalesce((
        select r.value_bool is true or r.value_number is not null
               or nullif(btrim(r.value_text), '') is not null or r.photo_path is not null
        from public.checklist_responses r
        where r.run_id = old.id and r.item_id = i.id
        order by r.responded_at desc, r.received_at desc, r.id desc limit 1), false);
    if v_missing > 0 then
      raise exception 'Complete all required checks first (% left).', v_missing using errcode = 'P0001';
    end if;
    new.completed_by := (select auth.uid());
    new.completed_at := coalesce(
      (select max(responded_at) from public.checklist_responses where run_id = old.id), now());
  end if;
  return new;
end;
$function$
;
