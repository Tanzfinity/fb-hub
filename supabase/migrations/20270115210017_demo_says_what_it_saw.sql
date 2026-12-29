-- Taventra Hub · The showcase demo says what it saw, as the app does, now that a save without it is refused.
-- Only the calls change; private.build_showcase_demo and private.demo_ev_sheet_write are otherwise as they were.
do $p$
declare
  v_def text := pg_get_functiondef((select p.oid from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname = 'build_showcase_demo'));
  r record;
begin
  for r in select * from (values
    ('private.demo_allergen_items(p.contains::jsonb, p.may::jsonb));',
     'private.demo_allergen_items(p.contains::jsonb, p.may::jsonb),
      private.allergen_ingredient_seen(v_id));'),
    ('''Checked against supplier specifications'');',
     '''Checked against supplier specifications'',
        public.allergen_fingerprint(p.value::uuid));'),
    ('"sesame":"New supplier recipe: made on a line that handles sesame"}''));',
     '"sesame":"New supplier recipe: made on a line that handles sesame"}''),
    private.allergen_ingredient_seen((v_ing ->> ''mayo'')::uuid));')) x(old, new) loop
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then
      raise exception 'private.build_showcase_demo has changed: a call was not found once';
    end if;
    v_def := replace(v_def, r.old, r.new);
  end loop;
  execute v_def;

  v_def := pg_get_functiondef((select p.oid from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname = 'demo_ev_sheet_write'));
  if (length(v_def) - length(replace(v_def, 'v_dietary);', ''))) <> length('v_dietary);') then
    raise exception 'private.demo_ev_sheet_write has changed: the call was not found once';
  end if;
  execute replace(v_def, 'v_dietary);', 'v_dietary,
    p_dietary_seen => private.ev_dietary_seen(p_event));');
end;
$p$;
