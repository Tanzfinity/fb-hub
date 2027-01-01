-- Rollback of 20270206100020_refusals_and_86_stay.sql: refusals and the 86 list are deleted after 12 months again. THE NEXT NIGHT DELETES EVERYTHING OLDER, for good.
-- Put the app back first: its refusals page reads the setting.
CREATE OR REPLACE FUNCTION private.fnb_refusal_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_links constant text[] := array['recorded_by', 'reviewed_by', 'witness_id', 'created_by'];
begin
  -- Somebody is erased: a colleague without a name takes over the record (20270206100010).
  if tg_op = 'UPDATE' and current_setting('taventra.erasing_person', true) = 'on' and session_user <> 'authenticator' then return new; end if;
  if tg_op = 'UPDATE' then
    -- A person's account or membership deleted: the link is cleared (cascading, depth > 1).
    if pg_trigger_depth() > 1 and (to_jsonb(new) - v_links) = (to_jsonb(old) - v_links) then
      return new;
    end if;
    -- The one-off review.
    if tg_table_name = 'fnb_refusals' then
      if (to_jsonb(old) ->> 'reviewed_at') is null and (to_jsonb(new) ->> 'reviewed_at') is not null
         and (to_jsonb(new) - array['reviewed_by', 'reviewed_at']) = (to_jsonb(old) - array['reviewed_by', 'reviewed_at']) then
        return new;
      end if;
    end if;
    raise exception 'refusal_immutable' using errcode = 'P0001';
  end if;
  if pg_trigger_depth() > 1 or current_setting('taventra.fnb_retention', true) = 'on' then
    return old;
  end if;
  raise exception 'refusal_immutable' using errcode = 'P0001';
end;
$function$;
CREATE OR REPLACE FUNCTION private.fnb_retention_sweep()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cutoff timestamptz := now() - interval '12 months';
begin
  perform set_config('taventra.fnb_retention', 'on', true);
  delete from public.fnb_refusals r
   where r.id in (select x.id from public.fnb_refusals x where x.occurred_at < v_cutoff limit 5000);
  delete from public.fnb_eighty_six e
   where e.id in (select x.id from public.fnb_eighty_six x where x.marked_at < v_cutoff limit 5000);
  perform set_config('taventra.fnb_retention', 'off', true);
end;
$function$;
alter table public.organisations drop column refusal_text_months;
