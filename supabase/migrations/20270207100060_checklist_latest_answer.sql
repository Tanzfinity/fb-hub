-- Taventra Hub · A required check that was unticked again isn't done.
-- Before: any earlier tick counted, so a checklist could be finished with a required check open. Finished checklists don't change.
-- A phone whose clock is ahead: its answer counts from when it was received, as for temperatures and cleaning (private.fs_device_time).
-- Roll back: docs/rollback/2027-02-07-checklist-latest-answer.sql
do $p$
declare
  d text := pg_get_functiondef('private.checklist_run_before_update()'::regprocedure);
  was1 constant text := $q$      and not exists (
        select 1 from public.checklist_responses r
        where r.run_id = old.id and r.item_id = i.id
          and (r.value_bool is true or r.value_number is not null
               or nullif(btrim(r.value_text), '') is not null or r.photo_path is not null)
      );$q$;
  now1 constant text := $q$      -- the latest answer counts, by the time it was given: an older tick that was taken away doesn't
      and not coalesce((
        select r.value_bool is true or r.value_number is not null
               or nullif(btrim(r.value_text), '') is not null or r.photo_path is not null
        from public.checklist_responses r
        where r.run_id = old.id and r.item_id = i.id
        order by r.responded_at desc, r.received_at desc, r.id desc limit 1), false);$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.checklist_run_before_update has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  execute d;
end $p$;

do $p$
declare
  d text := pg_get_functiondef('private.checklist_response_before_insert()'::regprocedure);
  was1 constant text := $q$  new.received_at := now();
$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.checklist_response_before_insert has changed: read it again.'; end if;
  execute replace(d, was1, was1 || $q$  new.responded_at := least(new.responded_at, now());
$q$);
end $p$;
