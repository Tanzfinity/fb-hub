-- Taventra Hub · Roll back of the launch fixes, safety branch (migrations 20270115210010 to 20270115210040).
-- First put the earlier app version back: the app of this branch calls the functions removed here.
-- What is lost: the list of recorded faults, and the time each HACCP draft was last saved. No record of
-- a business changes. Saves from an out-of-date page overwrite a colleague's again (code audit M1, M6).
-- The functions that kept their name and values are changed back in place, so later changes to the rest
-- of them stay; a part that is not as this branch left it stops the roll back with its name.
begin;

select cron.unschedule('purge-app-faults');

-- Changed in place
do $rb$
declare r record; v text;
begin
  for r in select * from (values
    (1, 'private.build_showcase_demo()', $x$    perform public.allergen_save_ingredient(v_id, private.demo_allergen_items(p.contains::jsonb, p.may::jsonb),
      private.allergen_ingredient_seen(v_id));$x$, $x$    perform public.allergen_save_ingredient(v_id, private.demo_allergen_items(p.contains::jsonb, p.may::jsonb));$x$),
    (2, 'private.build_showcase_demo()', $x$      perform public.allergen_approve(p.value::uuid, 'Checked against supplier specifications',
        public.allergen_fingerprint(p.value::uuid));$x$, $x$      perform public.allergen_approve(p.value::uuid, 'Checked against supplier specifications');$x$),
    (3, 'private.build_showcase_demo()', $x$    private.demo_allergen_items('{"eggs":[],"mustard":[]}', '{"sesame":"New supplier recipe: made on a line that handles sesame"}'),
    private.allergen_ingredient_seen((v_ing ->> 'mayo')::uuid));$x$, $x$    private.demo_allergen_items('{"eggs":[],"mustard":[]}', '{"sesame":"New supplier recipe: made on a line that handles sesame"}'));$x$),
    (4, 'private.check_member_manageable(memberships, text)', $x$  if m.id is null or m.deleted_at is not null or not private.is_org_member(m.organisation_id) then$x$, $x$  if m.id is null or m.deleted_at is not null then$x$),
    (5, 'private.demo_ev_sheet_write(uuid, uuid, jsonb, jsonb)', $x$  perform public.ev_save_sheet(p_org, p_event, v_lines || coalesce(p_add, '[]'::jsonb), v_dietary,
    p_dietary_seen => private.ev_dietary_seen(p_event));$x$, $x$  perform public.ev_save_sheet(p_org, p_event, v_lines || coalesce(p_add, '[]'::jsonb), v_dietary);$x$),
    (6, 'public.action_assignees(uuid, uuid)', $x$  where private.has_permission(p_org, 'actions.manage')
    and (p_location is null or private.can_access_location(p_org, p_location))$x$, $x$  where private.has_permission(p_org, 'actions.manage')$x$),
    (7, 'public.allergen_approve(uuid, text, text)', $x$  if p_expected is null then
    raise exception 'This page is out of date. Nothing was approved. Open the dish again and check it before approving.'
      using errcode = 'P0001';
  end if;
  if p_expected is distinct from public.allergen_fingerprint(v.id) then$x$, $x$  if p_expected is not null and p_expected is distinct from public.allergen_fingerprint(v.id) then$x$),
    (8, 'public.delete_member(uuid, text)', $x$  if not found or m.deleted_at is not null or not private.is_org_member(m.organisation_id) then$x$, $x$  if not found or m.deleted_at is not null then$x$),
    (9, 'public.set_department_modules(uuid, uuid, text[])', $x$  if not exists (select 1 from public.departments d where d.id = p_department and d.organisation_id = p_org
                 and private.can_access_location(p_org, d.location_id)) then$x$, $x$  if not exists (select 1 from public.departments where id = p_department and organisation_id = p_org) then$x$)
  ) x(n, fn, now_is, was) order by n
  loop
    v := pg_get_functiondef(r.fn::regprocedure);
    if (length(v) - length(replace(v, r.now_is, ''))) <> length(r.now_is) then
      raise exception '% (part %) is not as this branch left it', r.fn, r.n;
    end if;
    execute replace(v, r.now_is, r.was);
  end loop;
end $rb$;

-- Added by this branch
drop function private.allergen_ingredient_seen(uuid);
drop function private.changed_since_text(uuid, text, uuid, text[]);
drop function private.ev_dietary_seen(uuid);
drop function private.fs_haccp_check_seen(timestamp with time zone, timestamp with time zone);
drop function private.purge_app_faults();
drop function private.seen_missing_text();
drop function private.stale_save_text(uuid, text, uuid);
drop function public.admin_faults();
drop function public.allergen_menu_save(uuid, uuid, text, uuid[], jsonb);
drop function public.allergen_save_ingredient(uuid, jsonb, jsonb);
drop function public.allergen_update_ingredient(uuid, jsonb, jsonb);
drop function public.allergen_update_recipe(uuid, jsonb, jsonb);
drop function public.allergen_write_cross_contact(uuid, text, text[], text, jsonb, boolean);
drop function public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb, timestamp with time zone);
drop function public.backup_device_missing(uuid);
drop function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb);
drop function public.fs_haccp_publish(uuid, uuid, date, timestamp with time zone);
drop function public.fs_haccp_save_draft(uuid, uuid, jsonb, timestamp with time zone);
drop function public.health();
drop function public.record_app_fault(text, text, text, text, integer, text);
drop function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time without time zone, jsonb, uuid, timestamp with time zone);
drop function public.sop_save_draft(uuid, uuid, timestamp with time zone, text, uuid, text, text, boolean, uuid[], uuid[], boolean);
drop table private.app_faults;
delete from private.app_settings where key = 'fault_report_sha256';
alter table public.fs_haccp_versions drop column saved_at;

-- The earlier versions
CREATE OR REPLACE FUNCTION public.allergen_menu_save(p_org uuid, p_menu uuid, p_name text, p_recipes uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_ids uuid[] := coalesce((select array_agg(distinct x) from unnest(p_recipes) x where x is not null), '{}');
  v_menu uuid := p_menu;
begin
  if (select auth.uid()) is null
     or not private.module_member(p_org, 'allergens')
     or not private.has_permission(p_org, 'allergens.manage') then
    raise exception 'You don''t have permission to change menus.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Give the menu a name of 2 to 60 characters.' using errcode = 'P0001';
  end if;
  if cardinality(v_ids) > 500 then
    raise exception 'A menu can hold up to 500 dishes.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_ids) x
    where not exists (select 1 from public.allergen_recipes r
                      where r.id = x and r.organisation_id = p_org
                        and not r.is_sub_recipe and r.archived_at is null)) then
    raise exception 'Choose dishes from this business''s current dishes.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.allergen_menus m
             where m.organisation_id = p_org and m.archived_at is null
               and lower(m.name) = lower(v_name) and m.id is distinct from v_menu) then
    raise exception 'There is already a menu called %.', v_name using errcode = 'P0001';
  end if;

  if v_menu is null then
    insert into public.allergen_menus (organisation_id, name) values (p_org, v_name) returning id into v_menu;
  else
    update public.allergen_menus set name = v_name, updated_at = now()
    where id = v_menu and organisation_id = p_org and archived_at is null;
    if not found then
      raise exception 'Menu not found.' using errcode = 'P0001';
    end if;
    delete from public.allergen_menu_dishes where menu_id = v_menu and not (recipe_id = any (v_ids));
  end if;
  insert into public.allergen_menu_dishes (organisation_id, menu_id, recipe_id)
  select p_org, v_menu, x from unnest(v_ids) x
  on conflict do nothing;
  return v_menu;
end;
$function$;
revoke all on function public.allergen_menu_save(uuid, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.allergen_menu_save(uuid, uuid, text, uuid[]) to authenticated;

CREATE OR REPLACE FUNCTION public.allergen_save_ingredient(p_ingredient uuid, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.allergen_ingredients;
  it jsonb;
  v_key text;
  v_status text;
  v_kinds text[];
  v_note text;
  v_changed boolean := false;
  v_all_checked boolean;
begin
  select * into v from public.allergen_ingredients where id = p_ingredient for update;
  if not found or not private.module_member(v.organisation_id, 'allergens') then
    raise exception 'Ingredient not found.' using errcode = 'P0001';
  end if;
  if not private.has_permission(v.organisation_id, 'allergens.manage') then
    raise exception 'You don''t have permission to change ingredients.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) <> (select count(*) from public.allergens) then
    raise exception 'Record all 14 allergens.' using errcode = 'P0001';
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_key := it ->> 'key';
    v_status := it ->> 'status';
    v_kinds := coalesce(array(select jsonb_array_elements_text(coalesce(it -> 'kinds', '[]'::jsonb))), '{}');
    v_note := nullif(btrim(coalesce(it ->> 'note', '')), '');
    if not exists (select 1 from public.allergens where key = v_key) then
      raise exception 'Unknown allergen.' using errcode = 'P0001';
    end if;
    if v_status not in ('not_checked', 'contains', 'may_contain', 'not_present') then
      raise exception 'Choose a status for every allergen.' using errcode = 'P0001';
    end if;
    if not v_kinds <@ (select kinds from public.allergens where key = v_key) then
      raise exception 'Choose a listed cereal or nut.' using errcode = 'P0001';
    end if;
    if v_status = 'contains' and cardinality((select kinds from public.allergens where key = v_key)) > 0
       and cardinality(v_kinds) = 0 then
      raise exception 'Say which cereal or nut it contains.' using errcode = 'P0001';
    end if;
    if v_status = 'may_contain' and v_note is null then
      raise exception 'Give the reason for each "may contain" (for example the supplier''s label).' using errcode = 'P0001';
    end if;
    if v_status in ('not_checked', 'not_present') then
      v_kinds := '{}';
    end if;
    if char_length(coalesce(v_note, '')) > 300 then
      raise exception 'Keep notes under 300 characters.' using errcode = 'P0001';
    end if;

    update public.allergen_ingredient_allergens
      set status = v_status, kinds = v_kinds, note = v_note
      where ingredient_id = v.id and allergen_key = v_key
        and (status, kinds, note) is distinct from (v_status, v_kinds, v_note);
    if found then
      v_changed := true;
    end if;
  end loop;

  select bool_and(status <> 'not_checked') into v_all_checked
  from public.allergen_ingredient_allergens where ingredient_id = v.id;

  update public.allergen_ingredients
    set checked_by = case when v_all_checked then (select auth.uid()) end,
        checked_at = case when v_all_checked then now() end
    where id = v.id;

  if v_changed then
    perform private.allergen_flag(v.organisation_id, v.id, null, 'ingredient_allergens', v.name);
    insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
    values (v.organisation_id, (select auth.uid()), 'update', 'allergen_ingredient_allergens', v.id,
            jsonb_build_object('items', p_items));
  end if;
end;
$function$;
revoke all on function public.allergen_save_ingredient(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.allergen_save_ingredient(uuid, jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.au_save_template(p_organisation_id uuid, p_template_id uuid, p_location_id uuid, p_name text, p_description text, p_category text, p_pass_mark integer, p_frequency text, p_questions jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t public.au_templates;
  v_id uuid := p_template_id;
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_questions jsonb := '[]'::jsonb;
  v_item jsonb;
  v_section text;
  v_label text;
  v_guidance text;
  v_weight integer;
  v_version uuid;
  v_version_no integer;
  v_old_pass smallint;
begin
  if not private.au_can(p_organisation_id, p_location_id, 'audits.manage') then
    if p_location_id is null and private.module_member(p_organisation_id, 'audits')
       and private.has_permission(p_organisation_id, 'audits.manage') then
      raise exception 'Only someone who works at every property can make a template for all properties.' using errcode = '42501';
    end if;
    raise exception 'You cannot change audit templates here.' using errcode = '42501';
  end if;
  if p_template_id is not null then
    select * into t from public.au_templates
      where id = p_template_id and organisation_id = p_organisation_id for update;
    if t.id is null or not private.au_can_change(p_organisation_id, t.location_id, t.created_by) then
      raise exception 'You cannot change this template.' using errcode = '42501';
    end if;
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Give the template a name (2 to 120 characters).' using errcode = 'P0001';
  end if;
  if char_length(v_description) > 1000 then
    raise exception 'The description is too long.' using errcode = 'P0001';
  end if;
  if p_category not in ('brand_standards', 'food_hygiene', 'health_safety', 'bar_cellar', 'housekeeping', 'other') then
    raise exception 'Choose a type of audit.' using errcode = 'P0001';
  end if;
  if p_frequency not in ('none', 'weekly', 'fortnightly', 'monthly', 'quarterly') then
    raise exception 'Choose how often it is done.' using errcode = 'P0001';
  end if;
  if p_pass_mark is null or p_pass_mark not between 0 and 100 then
    raise exception 'The pass mark must be between 0%% and 100%%.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_questions) is distinct from 'array'
     or jsonb_array_length(p_questions) not between 1 and 200 then
    raise exception 'Add between 1 and 200 questions.' using errcode = 'P0001';
  end if;

  for v_item in select value from jsonb_array_elements(p_questions) loop
    v_section := btrim(coalesce(v_item ->> 'section', ''));
    v_label := btrim(coalesce(v_item ->> 'label', ''));
    v_guidance := nullif(btrim(coalesce(v_item ->> 'guidance', '')), '');
    v_weight := coalesce((v_item ->> 'weight')::integer, 1);
    if char_length(v_section) not between 1 and 80 then
      raise exception 'Every question needs a section (up to 80 characters).' using errcode = 'P0001';
    end if;
    if char_length(v_label) not between 2 and 300 then
      raise exception 'Every question needs wording (2 to 300 characters).' using errcode = 'P0001';
    end if;
    if char_length(v_guidance) > 500 then
      raise exception 'Guidance must be 500 characters or fewer.' using errcode = 'P0001';
    end if;
    if v_weight not between 1 and 10 then
      raise exception 'Weights must be between 1 and 10.' using errcode = 'P0001';
    end if;
    v_questions := v_questions || jsonb_build_array(jsonb_build_object(
      'section', v_section, 'label', v_label, 'guidance', v_guidance, 'weight', v_weight,
      'critical', coalesce((v_item ->> 'critical')::boolean, false),
      'photo_on_fail', coalesce((v_item ->> 'photo_on_fail')::boolean, false)));
  end loop;

  if v_id is null then
    insert into public.au_templates (organisation_id, location_id, name, description, category, pass_mark,
                                     frequency, created_by)
    values (p_organisation_id, p_location_id, v_name, v_description, p_category, p_pass_mark,
            p_frequency, (select auth.uid()))
    returning id into v_id;
  else
    update public.au_templates set
      location_id = p_location_id, name = v_name, description = v_description, category = p_category,
      pass_mark = p_pass_mark, frequency = p_frequency, updated_at = now()
    where id = v_id;
  end if;

  select v.pass_mark into v_old_pass from public.au_template_versions v where v.id = t.current_version_id;
  if t.current_version_id is null or v_old_pass is distinct from p_pass_mark::smallint
     or private.au_version_questions(t.current_version_id) is distinct from v_questions then
    select coalesce(max(version_no), 0) + 1 into v_version_no from public.au_template_versions where template_id = v_id;
    insert into public.au_template_versions (organisation_id, template_id, version_no, pass_mark, created_by)
    values (p_organisation_id, v_id, v_version_no, p_pass_mark, (select auth.uid()))
    returning id into v_version;
    insert into public.au_questions (organisation_id, version_id, position, section, label, guidance, weight,
                                     critical, photo_on_fail)
    select p_organisation_id, v_version, (e.ord - 1)::integer, e.q ->> 'section', e.q ->> 'label', e.q ->> 'guidance',
           (e.q ->> 'weight')::smallint, (e.q ->> 'critical')::boolean, (e.q ->> 'photo_on_fail')::boolean
    from jsonb_array_elements(v_questions) with ordinality as e(q, ord);
    update public.au_templates set current_version_id = v_version where id = v_id;
  end if;
  return v_id;
end;
$function$;
revoke all on function public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.ev_save_sheet(p_organisation_id uuid, p_event_id uuid, p_lines jsonb, p_dietary jsonb, p_seen uuid[] DEFAULT NULL::uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e public.ev_events;
  v_bad text;
  v_lines jsonb := coalesce(p_lines, '[]'::jsonb);
  v_manager boolean;
  v_ids uuid[] := '{}';
  v_seen uuid[] := '{}';
  v_id uuid;
  r record;
  l public.ev_sheet_lines;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id;
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
  -- The event may have moved property (or gone) between the check and the lock: check again.
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  -- p_seen: the lines the page was opened with. A line added since (a contract's, or a colleague's) is never deleted unseen.
  if p_seen is not null and exists (select 1 from public.ev_sheet_lines s where s.event_id = e.id and s.id <> all (p_seen)) then
    raise exception 'Lines were added to this sheet while you were editing. Open the page again, then make your changes.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_typeof(coalesce(p_dietary, '[]')) <> 'array'
     or jsonb_array_length(v_lines) > 200 or jsonb_array_length(coalesce(p_dietary, '[]')) > 200 then
    raise exception 'A function sheet can have up to 200 lines and 200 dietary needs.' using errcode = 'P0001';
  end if;
  select a into v_bad
  from jsonb_array_elements(coalesce(p_dietary, '[]')) x, jsonb_array_elements_text(coalesce(x -> 'allergens', '[]')) a
  where not exists (select 1 from public.allergens al where al.key = a)
  limit 1;
  if v_bad is not null then
    raise exception 'Unknown allergen: %.', v_bad using errcode = 'P0001';
  end if;

  v_manager := private.ev_can(p_organisation_id, e.location_id, 'events.manage');

  -- Check every line before anything is written, so no table constraint can fail later and
  -- report the stored row (which holds the price) in its error detail. Numbers are cast only
  -- inside CASE once the pattern has matched.
  for r in select a.v, a.ord from jsonb_array_elements(v_lines) with ordinality as a(v, ord) loop
    if jsonb_typeof(r.v) is distinct from 'object'
       or jsonb_typeof(r.v -> 'section') is distinct from 'string'
       or (r.v ->> 'section') not in ('timings', 'food', 'drinks', 'room', 'equipment', 'staffing', 'other')
       or jsonb_typeof(r.v -> 'description') is distinct from 'string'
       or char_length(btrim(r.v ->> 'description')) not between 1 and 300
       or (coalesce(jsonb_typeof(r.v -> 'quantity'), 'null') <> 'null'
           and case when coalesce(r.v ->> 'quantity', '') ~ '^[0-9]{1,6}$'
                    then (r.v ->> 'quantity')::integer > 100000 else true end)
       or (v_manager and coalesce(jsonb_typeof(r.v -> 'unit_price_pence'), 'null') <> 'null'
           and case when coalesce(r.v ->> 'unit_price_pence', '') ~ '^[0-9]{1,8}$'
                    then (r.v ->> 'unit_price_pence')::integer > 10000000 else true end)
       or (coalesce(jsonb_typeof(r.v -> 'notes'), 'null') not in ('null', 'string'))
       or char_length(btrim(coalesce(r.v ->> 'notes', ''))) > 500
       or (coalesce(jsonb_typeof(r.v -> 'at_time'), 'null') not in ('null', 'string'))
       or (nullif(r.v ->> 'at_time', '') is not null
           and (r.v ->> 'at_time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$') then
      raise exception 'Line % is not valid: check its section, description, quantity, price, time and notes.', r.ord
        using errcode = 'P0001';
    end if;
  end loop;

  -- Match the payload to the stored lines. v_ids[n] is the stored line for payload line n
  -- (null for a new line).
  for r in select a.v, a.ord from jsonb_array_elements(v_lines) with ordinality as a(v, ord) loop
    v_id := null;
    if jsonb_typeof(r.v -> 'id') is null or jsonb_typeof(r.v -> 'id') = 'null'
       or (jsonb_typeof(r.v -> 'id') = 'string' and btrim(r.v ->> 'id') = '') then
      v_ids := array_append(v_ids, null::uuid);
      continue;
    end if;
    if jsonb_typeof(r.v -> 'id') = 'string' then
      begin
        v_id := btrim(r.v ->> 'id')::uuid;
      exception when invalid_text_representation then
        v_id := null;
      end;
    end if;
    l := null;
    if v_id is not null and not (v_id = any (v_seen)) then
      select * into l from public.ev_sheet_lines where id = v_id and event_id = e.id;
    end if;
    if l.id is null then
      raise exception 'This sheet changed while you were editing. Reload it and try again.' using errcode = 'P0001';
    end if;
    if not v_manager and l.unit_price_pence is not null
       and (r.v ->> 'quantity')::integer is distinct from l.quantity then
      raise exception 'Only an events manager can remove a priced line or change its quantity.' using errcode = 'P0001';
    end if;
    v_seen := array_append(v_seen, v_id);
    v_ids := array_append(v_ids, v_id);
  end loop;
  if not v_manager and exists (
    select 1 from public.ev_sheet_lines s
    where s.event_id = e.id and s.unit_price_pence is not null and not (s.id = any (v_seen))
  ) then
    raise exception 'Only an events manager can remove a priced line or change its quantity.' using errcode = 'P0001';
  end if;

  begin
  set constraints public.ev_sheet_lines_event_id_position_key deferred;
  delete from public.ev_sheet_lines s where s.event_id = e.id and not (s.id = any (v_seen));
  update public.ev_sheet_lines s set
    position = (p.ord - 1)::integer,
    section = p.v ->> 'section',
    at_time = nullif(p.v ->> 'at_time', '')::time,
    description = btrim(p.v ->> 'description'),
    quantity = (p.v ->> 'quantity')::integer,
    unit_price_pence = case when v_manager then (p.v ->> 'unit_price_pence')::integer else s.unit_price_pence end,
    notes = nullif(btrim(coalesce(p.v ->> 'notes', '')), '')
  from jsonb_array_elements(v_lines) with ordinality as p(v, ord)
  where s.event_id = e.id and s.id = v_ids[p.ord::integer];
  insert into public.ev_sheet_lines (organisation_id, event_id, position, section, at_time, description, quantity,
    unit_price_pence, notes)
  select p_organisation_id, e.id, (p.ord - 1)::integer, p.v ->> 'section', nullif(p.v ->> 'at_time', '')::time,
         btrim(p.v ->> 'description'), (p.v ->> 'quantity')::integer,
         case when v_manager then (p.v ->> 'unit_price_pence')::integer end,
         nullif(btrim(coalesce(p.v ->> 'notes', '')), '')
  from jsonb_array_elements(v_lines) with ordinality as p(v, ord)
  where v_ids[p.ord::integer] is null;
  -- Back to the default (initially immediate): the check runs here, inside this save.
  set constraints public.ev_sheet_lines_event_id_position_key immediate;
  exception when check_violation or not_null_violation or unique_violation or foreign_key_violation then
    -- Defence in depth (not reachable after the checks above): re-raise without the failing
    -- row, which would show the price.
    raise exception 'Check the function sheet lines and try again.' using errcode = 'P0001';
  end;

  delete from public.ev_dietary where event_id = e.id;
  insert into public.ev_dietary (organisation_id, event_id, position, guest_label, guests, requirement, allergens)
  select p_organisation_id, e.id, (x.ord - 1)::integer, btrim(x.v ->> 'guest_label'),
         coalesce((x.v ->> 'guests')::integer, 1), btrim(x.v ->> 'requirement'),
         coalesce(array(select distinct jsonb_array_elements_text(coalesce(x.v -> 'allergens', '[]')) order by 1), '{}')
  from jsonb_array_elements(coalesce(p_dietary, '[]')) with ordinality as x(v, ord);

  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
end;
$function$;
revoke all on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[]) to authenticated;

CREATE OR REPLACE FUNCTION public.fs_haccp_publish(p_org uuid, p_version uuid, p_review_due_on date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.fs_haccp_versions;
begin
  select * into v from public.fs_haccp_versions where id = p_version and organisation_id = p_org;
  if v.id is null or not private.fs_can_at(p_org, v.location_id, 'food_safety.manage') then
    raise exception 'You cannot change HACCP plans here.' using errcode = '42501';
  end if;
  -- Lock the plan so two publishes cannot overlap.
  perform 1 from public.fs_haccp_plans where id = v.plan_id for update;
  select * into v from public.fs_haccp_versions where id = p_version;
  if v.status <> 'draft' then
    raise exception 'version_not_draft' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.fs_haccp_steps s where s.version_id = v.id) then
    raise exception 'no_steps' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.fs_haccp_ccps c where c.version_id = v.id
             and (btrim(c.critical_limit) = '' or btrim(c.monitoring) = '' or btrim(c.frequency) = ''
                  or btrim(c.responsible) = '' or btrim(c.corrective_action) = '')) then
    raise exception 'ccp_incomplete' using errcode = 'P0001';
  end if;
  if p_review_due_on is not null and p_review_due_on <= current_date then
    raise exception 'invalid_review_date' using errcode = 'P0001';
  end if;
  update public.fs_haccp_versions set status = 'superseded'
  where plan_id = v.plan_id and status = 'published';
  update public.fs_haccp_versions set status = 'published', published_by = (select auth.uid()), published_at = now(),
    review_due_on = coalesce(p_review_due_on, (current_date + interval '12 months')::date)
  where id = v.id;
end;
$function$;
revoke all on function public.fs_haccp_publish(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.fs_haccp_publish(uuid, uuid, date) to authenticated;

CREATE OR REPLACE FUNCTION public.fs_haccp_save_draft(p_org uuid, p_version uuid, p_draft jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.fs_haccp_versions;
begin
  select * into v from public.fs_haccp_versions where id = p_version and organisation_id = p_org;
  if v.id is null or not private.fs_can_at(p_org, v.location_id, 'food_safety.manage') then
    raise exception 'You cannot change HACCP plans here.' using errcode = '42501';
  end if;
  perform private.fs_haccp_write_draft(v.id, p_draft);
end;
$function$;
revoke all on function public.fs_haccp_save_draft(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fs_haccp_save_draft(uuid, uuid, jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.save_checklist_template(p_organisation_id uuid, p_template_id uuid, p_location_id uuid, p_name text, p_description text, p_category text, p_frequency text, p_weekdays smallint[], p_due_time time without time zone, p_items jsonb, p_department_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_template uuid := p_template_id;
  v_version uuid;
  v_next int;
  v_item jsonb;
  v_pos int := 0;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one check.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'A checklist can have up to 100 checks.' using errcode = 'P0001';
  end if;

  if (p_department_id is not null
      and not coalesce(private.can_access_department(p_organisation_id, p_location_id, p_department_id), false))
     or exists (select 1 from public.checklist_templates t
                where t.id = v_template and t.organisation_id = p_organisation_id and t.department_id is not null
                  and not coalesce(private.can_access_department(t.organisation_id, t.location_id, t.department_id), false)) then
    raise exception 'Only the people who run a department, or the whole property, can change its checklists.' using errcode = 'P0001';
  end if;

  if v_template is null then
    insert into public.checklist_templates
      (organisation_id, location_id, department_id, name, description, category, frequency, weekdays, due_time)
    values (p_organisation_id, p_location_id, p_department_id, btrim(p_name), nullif(btrim(p_description), ''), p_category,
            p_frequency, p_weekdays, p_due_time)
    returning id into v_template;
  else
    update public.checklist_templates
      set location_id = p_location_id, department_id = p_department_id, name = btrim(p_name),
          description = nullif(btrim(p_description), ''),
          category = p_category, frequency = p_frequency, weekdays = p_weekdays, due_time = p_due_time
      where id = v_template and organisation_id = p_organisation_id;
    if not found then
      raise exception 'Checklist not found.' using errcode = 'P0001';
    end if;
  end if;

  select coalesce(max(version_no), 0) + 1 into v_next
  from public.checklist_template_versions where template_id = v_template;

  insert into public.checklist_template_versions (organisation_id, template_id, version_no)
  values (p_organisation_id, v_template, v_next)
  returning id into v_version;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.checklist_items
      (organisation_id, version_id, position, kind, label, required, min_value, max_value, unit, guidance)
    values (
      p_organisation_id, v_version, v_pos,
      v_item ->> 'kind', btrim(v_item ->> 'label'),
      coalesce((v_item ->> 'required')::boolean, true),
      nullif(v_item ->> 'min', '')::numeric, nullif(v_item ->> 'max', '')::numeric,
      nullif(btrim(coalesce(v_item ->> 'unit', '')), ''), nullif(btrim(coalesce(v_item ->> 'guidance', '')), '')
    );
    v_pos := v_pos + 1;
  end loop;

  update public.checklist_templates set current_version_id = v_version where id = v_template;
  return v_template;
end;
$function$;
revoke all on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time without time zone, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time without time zone, jsonb, uuid) to authenticated;

commit;
