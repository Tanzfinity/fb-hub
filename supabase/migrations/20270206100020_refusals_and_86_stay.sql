-- Taventra Hub · The refusals log and the 86 list stay (owner, 01/01/2027: a business sees its records for as long as it uses Taventra Hub).
-- Both were deleted after 12 months. Now every line stays: when, where, which product, why, and what was sold out. Only what somebody wrote about a guest still has
-- a time: the description and the notes of a refusal. That time was 12 months and stays so until the business chooses another one (3 months to 6 years).
-- Roll back: docs/rollback/2027-02-06-refusals-and-86-stay.sql
alter table public.organisations add column refusal_text_months integer not null default 12 constraint organisations_refusal_text_months_check check (refusal_text_months between 3 and 72);
comment on column public.organisations.refusal_text_months is 'How long the description and the notes of a refusal are kept (private.fnb_retention_sweep). The refusal itself stays.';
grant update (refusal_text_months) on public.organisations to authenticated;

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
    if tg_table_name = 'fnb_refusals' then
      -- The one-off review.
      if (to_jsonb(old) ->> 'reviewed_at') is null and (to_jsonb(new) ->> 'reviewed_at') is not null
         and (to_jsonb(new) - array['reviewed_by', 'reviewed_at']) = (to_jsonb(old) - array['reviewed_by', 'reviewed_at']) then
        return new;
      end if;
      -- The description at the end of its time: emptied, never changed.
      if current_setting('taventra.fnb_retention', true) = 'on' and (to_jsonb(new) ->> 'description') is null
         and (to_jsonb(new) - 'description') = (to_jsonb(old) - 'description') then
        return new;
      end if;
    end if;
    raise exception 'refusal_immutable' using errcode = 'P0001';
  end if;
  if pg_trigger_depth() > 1 or (tg_table_name = 'fnb_refusal_notes' and current_setting('taventra.fnb_retention', true) = 'on') then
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
begin
  perform set_config('taventra.fnb_retention', 'on', true);
  update public.fnb_refusals r set description = null
   where r.id in (select x.id from public.fnb_refusals x join public.organisations o on o.id = x.organisation_id
                  where x.description is not null and x.occurred_at < now() - make_interval(months => o.refusal_text_months) limit 5000);
  delete from public.fnb_refusal_notes n
   where n.id in (select x.id from public.fnb_refusal_notes x join public.organisations o on o.id = x.organisation_id
                  where x.created_at < now() - make_interval(months => o.refusal_text_months) limit 5000);
  perform set_config('taventra.fnb_retention', 'off', true);
end;
$function$;
