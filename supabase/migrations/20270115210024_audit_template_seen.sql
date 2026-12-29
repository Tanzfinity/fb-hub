-- Taventra Hub · Audit templates: a save from an out-of-date page is refused (code audit M6).
-- p_seen is the template's updated_at as the page showed it; needed for an existing template. The rest is unchanged.
do $p$
declare
  v_def text := pg_get_functiondef('public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb)'::regprocedure);
  c_head constant text := 'p_questions jsonb)';
  c_place constant text := '      raise exception ''You cannot change this template.'' using errcode = ''42501'';
    end if;';
begin
  if (length(v_def) - length(replace(v_def, c_head, ''))) <> length(c_head)
     or (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.au_save_template has changed: the places for the check were not found once';
  end if;
  v_def := replace(v_def, c_head, 'p_questions jsonb, p_seen timestamp with time zone DEFAULT NULL::timestamp with time zone)');
  v_def := replace(v_def, c_place, c_place || '
    if p_seen is null then
      raise exception ''%'', private.seen_missing_text() using errcode = ''P0001'';
    end if;
    if p_seen <> t.updated_at then
      raise exception ''%'', private.changed_since_text(p_organisation_id, ''au_templates'', t.id) using errcode = ''P0001'';
    end if;');
  drop function public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb);
  execute v_def;
end;
$p$;
revoke all on function public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb, timestamptz) from public, anon;
grant execute on function public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb, timestamptz) to authenticated;
