-- ROLLBACK ORDER for the department home work of 22/12/2026. Put the previous version of the app back
-- first, then run only as far down this list as needed, always from the top:
--   0. 2026-12-22-action-centre-one-part-at-a-time.sql (only if that migration is live)
--   1. 2026-12-22-department-home-audits-food-safety.sql
--   2. 2026-12-22-department-home-rota-templates.sql
--   3. 2026-12-22-department-home-security-fixes.sql
--   4. 2026-12-22-department-home-alerts.sql
--   5. 2026-12-22-department-home-checklists.sql
--   6. 2026-12-22-spa-diary-board.sql
--   7. 2026-12-22-department-home-other-limits.sql
--   8. 2026-12-22-department-home-action-centre.sql
--   9. 2026-12-22-department-home-events-housekeeping.sql
--  10. 2026-12-22-department-home-rota-privacy.sql
--  11. 2026-12-22-department-home-spa.sql
-- This file is number 5.
--
-- Taventra Hub · Roll back of departments on checklists:
--   20261223200000_checklist_departments.sql
--   20261223200010_checklist_department_alerts.sql
--   20261223200020_demo_checklist_departments.sql
-- Puts back the earlier definitions exactly and drops what they added. The departments chosen on
-- checklist templates are lost; nothing else is. Roll back the app first: its template form and list
-- read the new column. Run it in one transaction, and only when no later migration changes these
-- functions or the demo builder.

begin;

-- 1. The demo builder, without step 38.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_step text := E'  -- 38. Departments on the kitchen, bar and reception checklists (22/12/2026). If it fails,\n'
    || E'  -- the step is skipped with a warning and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_checklist_departments(v_org, v_a);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo checklist departments step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n';
begin
  if position(v_step in v_def) = 0 then
    raise exception 'demo builder: step 38 was not found';
  end if;
  execute replace(v_def, v_step, '');
end;
$$;
drop function private.demo_checklist_departments(uuid, uuid);

-- 2. Alerts.
create or replace function private.action_kind_departments()
returns table (kind text, departments text[])
language sql
immutable
set search_path = ''
as $$
  select x.kind, x.departments
  from (values
    -- Addressed to the person
    ('sop_acknowledgement',          array['mine']),
    ('briefing_unread',              array['mine']),
    ('allergen_unread',              array['mine']),
    ('maintenance_mine',             array['mine']),
    ('audit_action_mine',            array['mine']),
    ('event_task_mine',              array['mine']),
    -- The people they manage
    ('leave_pending',                array['team']),
    ('claim_pending',                array['team']),
    ('swap_pending',                 array['team']),
    ('availability_pending',         array['team']),
    ('timesheets_to_approve',        array['team']),
    ('clock_in_missing',             array['team']),
    ('open_shift_soon',              array['team']),
    ('certificate_expiring',         array['team']),
    ('qualification_missing',        array['team']),
    ('qualification_expired',        array['team']),
    ('new_starter_checkin',          array['team']),
    -- Records that can carry a department
    ('task_overdue',                 array['check']),
    ('incident_open',                array['check']),
    ('handover_unacknowledged',      array['tagged']),
    -- Checklists carry no department, so they are for every department at the property
    ('checklist_countersign',        array['tagged']),
    ('checklist_overdue',            array['tagged']),
    -- The whole business; the approver is chosen by permission
    ('sop_review',                   array['everyone']),
    ('allergen_review',              array['everyone']),
    ('allergen_unapproved',          array['everyone']),
    -- Food safety records: wherever food and drink are served
    ('corrective_action',            array['kitchen', 'foh', 'bar', 'fallback']),
    ('cleaning_missed',              array['kitchen', 'foh', 'bar', 'fallback']),
    ('temperature_missing',          array['kitchen', 'foh', 'bar', 'fallback']),
    ('haccp_no_plan',                array['kitchen']),
    ('haccp_review_due',             array['kitchen']),
    ('haccp_change_recorded',        array['kitchen']),
    ('supplier_review_due',          array['kitchen', 'bar']),
    ('supplier_document_expiring',   array['kitchen', 'bar']),
    ('delivery_unapproved_supplier', array['kitchen', 'bar']),
    -- Kitchen, bar and stock
    ('prep_open',                    array['kitchen']),
    ('dish_gp_below_target',         array['kitchen']),
    ('refusal_review',               array['bar']),
    ('stock_low',                    array['kitchen', 'bar']),
    ('stocktake_approval',           array['kitchen', 'bar']),
    ('stocktake_open',               array['kitchen', 'bar', 'check']),
    -- Maintenance
    ('maintenance_urgent',           array['maintenance', 'fallback']),
    ('maintenance_overdue',          array['maintenance', 'fallback']),
    ('service_due',                  array['maintenance', 'fallback']),
    ('warranty_expiring',            array['maintenance', 'fallback']),
    -- Events
    ('event_numbers_due',            array['events']),
    ('event_sheet_unissued',         array['events']),
    -- Rooms
    ('room_not_ready',               array['housekeeping', 'reception', 'rooms']),
    ('room_out_of_order',            array['housekeeping', 'reception', 'rooms']),
    ('lost_item_due',                array['housekeeping', 'reception']),
    -- Spa
    ('spa_consent_missing',          array['spa', 'therapist']),
    ('spa_consult_undecided',        array['spa', 'therapist']),
    ('spa_clash',                    array['spa', 'therapist']),
    ('spa_unmapped_code',            array['spa']),
    ('spa_waitlist_match',           array['spa']),
    -- Compliance for the whole property
    ('audit_approval',               array['management']),
    ('audit_action_overdue',         array['management']),
    ('audit_due',                    array['management']),
    ('reg_assessment',               array['management']),
    ('reg_licence_due',              array['management']),
    ('mlaw_drill_due',               array['management'])
  ) x(kind, departments);
$$;

create or replace function private.action_items_scoped(p_org uuid, p_kinds text[])
returns table (kind text, severity integer, title text, detail text, due_at timestamptz,
               link text, ref_id uuid, location_id uuid)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_departments uuid[];
  v_areas text[];   -- the kinds of department the person is in
  v_places text[];  -- the same with the property: '<location> <kind>'
  v_given text[];   -- items given to the person in the Action Centre: '<kind> <ref>'
  v_uncovered text[]; -- safety kinds nobody deals with at one of their properties: '<kind> <location>'
  v_shared text[] := array['mine', 'team', 'tagged', 'everyone'];
  v_closed boolean;   -- no working department: only what is theirs
  v_ask text[];
  v_mid uuid;
begin
  select array_agg(distinct s.department_id), array_agg(distinct s.kind),
         array_agg(distinct s.location_id || ' ' || s.kind)
    into v_departments, v_areas, v_places
  from private.my_department_scope(p_org) s;

  -- Not a department's manager: everything, as before.
  if v_areas is null then
    return query select * from private.action_items_for(p_org, p_kinds);
    return;
  end if;

  v_closed := 'none' = any (v_areas);
  if v_closed then
    v_shared := array_remove(v_shared, 'tagged');
  else
    v_uncovered := array(select p.kind || ' ' || p.location_id from private.my_uncovered_places(p_org) p);
  end if;
  v_given := array(select st.kind || ' ' || st.ref_id from public.action_item_states st
                   where st.organisation_id = p_org and st.owner_id = (select auth.uid()));
  -- Ask only for kinds that can be shown to them; a kind with no line in the list is never asked for.
  v_ask := array(
    select k.kind from private.action_kind_departments() k
    where (k.departments && (v_areas || v_shared || 'check'::text)
           or k.kind in (select split_part(g, ' ', 1) from unnest(v_given || v_uncovered) g))
      and (p_kinds is null or k.kind = any (p_kinds)));
  if 'therapist' = any (v_areas) then
    v_mid := private.my_membership(p_org);
  end if;

  return query
  select i.*
  from private.action_items_for(p_org, v_ask) i
  join private.action_kind_departments() k on k.kind = i.kind
  where k.departments && v_shared
     or (i.kind || ' ' || i.ref_id) = any (v_given)
     -- The kind belongs to one of their departments, at the item's property (or the whole business).
     or (i.location_id is null and k.departments && array_remove(v_areas, 'therapist'))
     or exists (select 1 from unnest(k.departments) d where i.location_id || ' ' || d = any (v_places))
     or (i.kind || ' ' || i.location_id) = any (v_uncovered)
     or (i.location_id is null and exists (select 1 from unnest(v_uncovered) p where split_part(p, ' ', 1) = i.kind))
     or case i.kind
          when 'task_overdue' then exists (
            select 1 from public.tasks t
            where t.id = i.ref_id
              and ((t.department_id is null and not v_closed) or t.department_id = any (v_departments)
                   or private.is_task_assignee(t.assignee_id, t.assigned_role_id)))
          when 'incident_open' then exists (
            select 1 from public.incident_reports r
            where r.id = i.ref_id
              and ((r.department_id is null and not v_closed) or r.department_id = any (v_departments)
                   or r.assigned_to = (select auth.uid())))
          when 'stocktake_open' then exists (
            select 1 from public.st_stocktakes s
            where s.id = i.ref_id and s.started_by = (select auth.uid()))
          when 'spa_consent_missing' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          when 'spa_consult_undecided' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          when 'spa_clash' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          else false
        end
  order by 2, 5 nulls last;
end;
$$;

CREATE OR REPLACE FUNCTION private.checklist_response_after_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.checklist_items;
  v_run public.checklist_runs;
  v_template_name text;
  v_title text;
  v_action uuid;
  v_user uuid;
begin
  if not new.is_out_of_range then
    return new;
  end if;
  select * into v_item from public.checklist_items where id = new.item_id;
  select * into v_run from public.checklist_runs where id = new.run_id;
  select name into v_template_name from public.checklist_templates where id = v_run.template_id;

  v_title := left(format('%s: %s%s (safe range %s to %s%s)', v_item.label, new.value_number,
    coalesce(v_item.unit, ''), coalesce(v_item.min_value::text, '…'), coalesce(v_item.max_value::text, '…'),
    coalesce(v_item.unit, '')), 200);

  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details, created_by)
  values (new.organisation_id, v_run.location_id, 'checklist', new.id, v_title,
          left(format('Recorded during "%s". %s', v_template_name, coalesce(new.comment, '')), 2000), new.responded_by)
  returning id into v_action;

  for v_user in select * from private.members_to_tell(new.organisation_id, 'actions.resolve', v_run.location_id, 'corrective_action') loop
    perform private.notify(new.organisation_id, v_user, 'corrective_action.created',
      'Out-of-range reading', v_title, '/actions');
  end loop;
  return new;
end;
$function$;

drop function private.members_to_tell_checklist(uuid, uuid, uuid);
drop function private.checklists_elsewhere(uuid, uuid[]);

-- 3. The template's department.
drop function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid);
create function public.save_checklist_template(
  p_organisation_id uuid,
  p_template_id uuid,
  p_location_id uuid,
  p_name text,
  p_description text,
  p_category text,
  p_frequency text,
  p_weekdays smallint[],
  p_due_time time,
  p_items jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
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

  if v_template is null then
    insert into public.checklist_templates
      (organisation_id, location_id, name, description, category, frequency, weekdays, due_time)
    values (p_organisation_id, p_location_id, btrim(p_name), nullif(btrim(p_description), ''), p_category,
            p_frequency, p_weekdays, p_due_time)
    returning id into v_template;
  else
    update public.checklist_templates
      set location_id = p_location_id, name = btrim(p_name), description = nullif(btrim(p_description), ''),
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
$$;

revoke all on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb) from public, anon;
grant execute on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb) to authenticated;
drop trigger checklist_templates_department on public.checklist_templates;
drop function private.checklist_template_department();
alter table public.checklist_templates drop column department_id;

commit;
