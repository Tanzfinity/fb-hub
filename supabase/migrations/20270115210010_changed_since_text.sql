-- Taventra Hub · Saves from an out-of-date page: who changed it, and when.
-- Used by functions that refuse a save because the record changed after the page was opened. The name comes from the
-- audit log, so p_keys narrows it to the fields the person was changing. Tests: supabase/tests/allergen_stale_saves_test.sql.
-- Rollback: docs/rollback/2026-12-29-launch-fixes-safety.sql.
create function private.changed_since_text(p_org uuid, p_entity text, p_id uuid, p_keys text[] default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_at timestamptz;
  v_who text;
begin
  select a.actor_id, a.occurred_at into v_actor, v_at
  from public.audit_logs a
  where a.organisation_id = p_org and a.entity_type = p_entity and a.entity_id = p_id
    and (p_keys is null or a.changes ?| p_keys)
  order by a.id desc limit 1;
  if v_actor = (select auth.uid()) then
    v_who := 'You';
  elsif v_actor is not null then
    select private.person_name(p.preferred_name, p.full_name) into v_who from public.profiles p where p.id = v_actor;
  end if;
  return coalesce(v_who, 'A colleague') || ' changed this'
    || coalesce(' on ' || to_char(v_at at time zone 'Europe/London', 'DD/MM/YYYY "at" HH24:MI'), '')
    || ', after this page was opened. Nothing was saved, and what you entered is still here. '
    || 'Open this page again to see the change, then make yours.';
end;
$$;
revoke all on function private.changed_since_text(uuid, text, uuid, text[]) from public, anon, authenticated;

-- One sentence for a save that does not say what its page showed (a page from before this check, or a direct call).
create function private.seen_missing_text()
returns text
language sql
immutable
set search_path = ''
as $$ select 'This page is out of date. Nothing was saved. Open it again, then make your change.' $$;
revoke all on function private.seen_missing_text() from public, anon, authenticated;
