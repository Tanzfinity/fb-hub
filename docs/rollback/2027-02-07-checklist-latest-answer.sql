-- Rollback of 20270207100060_checklist_latest_answer.sql: any earlier answer counts again.
do $p$
declare
  d text := pg_get_functiondef('private.checklist_run_before_update()'::regprocedure);
  was1 constant text := $q$      -- the latest answer counts, by the time it was given: an older tick that was taken away doesn't
      and not coalesce((
        select r.value_bool is true or r.value_number is not null
               or nullif(btrim(r.value_text), '') is not null or r.photo_path is not null
        from public.checklist_responses r
        where r.run_id = old.id and r.item_id = i.id
        order by r.responded_at desc, r.received_at desc, r.id desc limit 1), false);$q$;
  now1 constant text := $q$      and not exists (
        select 1 from public.checklist_responses r
        where r.run_id = old.id and r.item_id = i.id
          and (r.value_bool is true or r.value_number is not null
               or nullif(btrim(r.value_text), '') is not null or r.photo_path is not null)
      );$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.checklist_run_before_update has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  execute d;
end $p$;

do $p$
declare
  d text := pg_get_functiondef('private.checklist_response_before_insert()'::regprocedure);
  was1 constant text := $q$  new.responded_at := least(new.responded_at, now());
$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.checklist_response_before_insert has changed: read it again.'; end if;
  execute replace(d, was1, '');
end $p$;
