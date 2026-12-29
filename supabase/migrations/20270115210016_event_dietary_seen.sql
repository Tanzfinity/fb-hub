-- Taventra Hub · A guest's dietary need added by a colleague is no longer deleted by an out-of-date sheet (code audit M1).
-- ev_save_sheet writes the dietary list again from the form, and p_seen covered only the lines. p_dietary_seen is the
-- dietary list the page showed: [[guest_label, guests, requirement, [allergens]], ...] in order. Left out, the page
-- showed none, so a save is refused as soon as the event has a dietary need that would be lost.
-- The event records when its sheet changed, not who changed it, so the message names no one.
create function private.ev_dietary_seen(p_event uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_array(d.guest_label, d.guests, d.requirement, to_jsonb(d.allergens))
                            order by d.position), '[]'::jsonb)
  from public.ev_dietary d where d.event_id = p_event;
$$;
revoke all on function private.ev_dietary_seen(uuid) from public, anon, authenticated;

do $p$
declare
  v_def text := pg_get_functiondef('public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[])'::regprocedure);
  c_head constant text := 'p_seen uuid[] DEFAULT NULL::uuid[])';
  c_place constant text := '  delete from public.ev_dietary where event_id = e.id;';
begin
  if (length(v_def) - length(replace(v_def, c_head, ''))) <> length(c_head)
     or (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.ev_save_sheet has changed: the places for the check were not found once';
  end if;
  v_def := replace(v_def, c_head, 'p_seen uuid[] DEFAULT NULL::uuid[], p_dietary_seen jsonb DEFAULT NULL::jsonb)');
  v_def := replace(v_def, c_place, '  if coalesce(p_dietary_seen, ''[]''::jsonb) <> private.ev_dietary_seen(e.id) then
    raise exception ''The guests'''' dietary needs changed after this page was opened. Nothing was saved, and what you entered is still here. Open the page again to see the change, then make yours.''
      using errcode = ''P0001'';
  end if;
' || c_place);
  drop function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[]);
  execute v_def;
end;
$p$;
revoke all on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb) from public, anon;
grant execute on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb) to authenticated;
