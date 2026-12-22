-- Taventra Hub · Checklists: an optional department on each checklist template.
--
-- A department manager's alerts listed every checklist at the property, because a checklist said
-- nothing about whose it was. A template can now name a department; 20261223200010 uses it for the
-- Action Centre and notifications. It changes nothing about who can open or complete a checklist:
-- the row level security policies are untouched. Existing templates stay without a department.
--
-- The department belongs to the same business and fits the template's property: the property's own or
-- a business-wide one; a template for every property may only use a business-wide one.
-- It is set by save_checklist_template(), under the existing policies (checklists.manage). The new
-- parameter is last and optional, so earlier callers keep working (they save no department).
--
-- Previous definition of save_checklist_template: 20261201190552_p3_daily_operations.sql.
-- Roll back: docs/rollback/2026-12-22-department-home-checklists.sql.

alter table public.checklist_templates add column department_id uuid;
alter table public.checklist_templates add constraint checklist_templates_department_fk
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
  on delete set null (department_id);
create index checklist_templates_department_idx on public.checklist_templates (department_id, organisation_id);
grant insert (department_id), update (department_id) on public.checklist_templates to authenticated;

create function private.checklist_template_department()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid;
  v_archived boolean;
begin
  if new.department_id is null then
    return new;
  end if;
  select d.location_id, d.archived_at is not null into v_location, v_archived
  from public.departments d
  where d.id = new.department_id and d.organisation_id = new.organisation_id;
  if not found then
    raise exception 'Choose one of this business''s departments.' using errcode = 'P0001';
  end if;
  if v_location is not null and new.location_id is null then
    raise exception 'A checklist for every property can only use a department that covers every property.'
      using errcode = 'P0001';
  end if;
  if v_location is distinct from new.location_id and v_location is not null then
    raise exception 'That department is not at the chosen property.' using errcode = 'P0001';
  end if;
  -- A checklist whose department was archived later can still be edited.
  if v_archived and (tg_op = 'INSERT' or new.department_id is distinct from old.department_id) then
    raise exception 'That department is archived. Choose a current one.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.checklist_template_department() from public, anon, authenticated;

create trigger checklist_templates_department
  before insert or update of department_id, location_id on public.checklist_templates
  for each row execute function private.checklist_template_department();

-- Dropped first: a second version beside the old one would make calls without a department ambiguous.
drop function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb);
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
  p_items jsonb,
  p_department_id uuid default null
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
$$;

revoke all on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid) from public, anon;
grant execute on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid) to authenticated;
