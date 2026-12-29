-- Taventra Hub · Approving a dish always says what the approver was looking at (code audit L2).
-- allergen_approve compared p_expected only when it was given; without it, a direct call approved unseen information.
do $p$
declare
  v_def text := pg_get_functiondef('public.allergen_approve(uuid, text, text)'::regprocedure);
  c_place constant text := '  if p_expected is not null and p_expected is distinct from public.allergen_fingerprint(v.id) then';
begin
  if (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.allergen_approve has changed: the place for the check was not found once';
  end if;
  execute replace(v_def, c_place, '  if p_expected is null then
    raise exception ''This page is out of date. Nothing was approved. Open the dish again and check it before approving.''
      using errcode = ''P0001'';
  end if;
  if p_expected is distinct from public.allergen_fingerprint(v.id) then');
end;
$p$;
