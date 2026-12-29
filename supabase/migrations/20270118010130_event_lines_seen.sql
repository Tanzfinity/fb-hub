-- Taventra Hub · A function sheet line changed by a colleague is no longer written over by an out-of-date page (29/12/2026).
-- ev_save_sheet writes every line of the form again. It refused when a line had been ADDED since the page was opened, and
-- when the dietary needs had changed, but not when a line had been CHANGED: "no nuts" became "with nuts" again without a
-- word. p_lines_seen is what the page showed: {"<line id>": [section, "HH:MM" or null, description, quantity, notes, price]}.
-- The price counts only for people who can see prices. Left out, the save is as before (like p_seen): the app always sends it.
-- The event does not record who changed a line, so the message names no one.
-- Test: supabase/tests/launch_review_test.sql. Rollback: docs/rollback/2026-12-29-launch-review.sql.
create function private.ev_lines_changed(p_event uuid, p_seen jsonb, p_prices boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ev_sheet_lines s
    where s.event_id = p_event and p_seen ? s.id::text
      and jsonb_build_array(s.section, to_char(s.at_time, 'HH24:MI'), s.description, s.quantity, s.notes,
                            case when p_prices then s.unit_price_pence end)
          <> case when p_prices then p_seen -> s.id::text else jsonb_set(p_seen -> s.id::text, '{5}', 'null') end);
$$;
revoke all on function private.ev_lines_changed(uuid, jsonb, boolean) from public, anon, authenticated;

do $p$
declare
  v_def text := pg_get_functiondef('public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb)'::regprocedure);
  c_head constant text := 'p_dietary_seen jsonb DEFAULT NULL::jsonb)';
  c_place constant text := '  v_manager := private.ev_can(p_organisation_id, e.location_id, ''events.manage'');';
begin
  if (length(v_def) - length(replace(v_def, c_head, ''))) <> length(c_head)
     or (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.ev_save_sheet has changed: the places for the check were not found once';
  end if;
  v_def := replace(v_def, c_head, 'p_dietary_seen jsonb DEFAULT NULL::jsonb, p_lines_seen jsonb DEFAULT NULL::jsonb)');
  v_def := replace(v_def, c_place, c_place || '
  if p_lines_seen is not null and private.ev_lines_changed(e.id, p_lines_seen, v_manager) then
    raise exception ''Lines on this sheet were changed after this page was opened. Nothing was saved, and what you entered is still here. Open the page again to see the change, then make yours.''
      using errcode = ''P0001'';
  end if;');
  drop function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb);
  execute v_def;
end;
$p$;
revoke all on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb, jsonb) from public, anon;
grant execute on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb, jsonb) to authenticated;
