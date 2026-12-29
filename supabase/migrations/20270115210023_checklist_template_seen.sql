-- Taventra Hub · Checklist templates: a save from an out-of-date page is refused (code audit M6).
-- The last save won, so a check a colleague had just added disappeared. p_seen is the template's updated_at as the page
-- showed it; needed for an existing template. The rest of the definition is unchanged.
do $p$
declare
  v_def text := pg_get_functiondef('public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid)'::regprocedure);
  c_head constant text := 'p_department_id uuid DEFAULT NULL::uuid)';
  c_vars constant text := '  v_pos int := 0;';
  c_place constant text := '    update public.checklist_templates
      set location_id = p_location_id,';
begin
  if (length(v_def) - length(replace(v_def, c_head, ''))) <> length(c_head)
     or (length(v_def) - length(replace(v_def, c_vars, ''))) <> length(c_vars)
     or (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.save_checklist_template has changed: the places for the check were not found once';
  end if;
  v_def := replace(v_def, c_head, 'p_department_id uuid DEFAULT NULL::uuid, p_seen timestamp with time zone DEFAULT NULL::timestamp with time zone)');
  v_def := replace(v_def, c_vars, c_vars || '
  v_saved timestamptz;');
  -- A template this person may not change is not found here, and refused below as before.
  v_def := replace(v_def, c_place, '    select t.updated_at into v_saved from public.checklist_templates t
    where t.id = v_template and t.organisation_id = p_organisation_id for update;
    if found and p_seen is distinct from v_saved then
      raise exception ''%'', private.stale_save_text(p_organisation_id, ''checklist_templates'',
        case when p_seen is not null then v_template end) using errcode = ''P0001'';
    end if;
' || c_place);
  drop function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid);
  execute v_def;
end;
$p$;
revoke all on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid, timestamptz) from public, anon;
grant execute on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid, timestamptz) to authenticated;
