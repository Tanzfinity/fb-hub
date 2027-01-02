-- Rollback of 20270207100030_delivery_booked_once.sql: two identical deliveries at the same moment are both booked again.
do $p$
declare
  d text := pg_get_functiondef('public.st_book_delivery(uuid,uuid,uuid,text,jsonb,uuid,timestamptz,uuid)'::regprocedure);
  was1 constant text := $q$  -- the same delivery sent twice at the same moment: the second waits here, then finds the first
  perform pg_advisory_xact_lock(hashtextextended(p_client_id::text, 0));
  if exists (select 1 from public.st_movements m where m.batch_id = p_client_id$q$;
  now1 constant text := $q$  if exists (select 1 from public.st_movements m where m.batch_id = p_client_id$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'public.st_book_delivery has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  execute d;
end $p$;
