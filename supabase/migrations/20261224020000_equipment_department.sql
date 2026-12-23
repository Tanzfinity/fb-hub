-- Food safety equipment (fridges, freezers and so on) can belong to a department. Null means what it
-- always has: everyone who deals with food safety at the property is told about a reading out of range.
-- Setting it needs the permission editing equipment already needs (the policies are unchanged).

alter table public.fs_equipment
  add column department_id uuid,
  add constraint fs_equipment_department_id_organisation_id_fkey
    foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id);
create index fs_equipment_department_idx on public.fs_equipment (department_id, organisation_id);

comment on column public.fs_equipment.department_id is
  'The department whose equipment this is, at the equipment''s property or covering the whole business. '
  'Null, archived, or with nobody left there who can deal with an alert: everyone is told, as before.';

grant insert (department_id) on public.fs_equipment to authenticated;
grant update (department_id) on public.fs_equipment to authenticated;

create function private.fs_equipment_department()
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
  -- Equipment whose department was archived or moved later can still be edited.
  if tg_op = 'UPDATE' and new.department_id is not distinct from old.department_id
     and new.location_id = old.location_id and new.organisation_id = old.organisation_id then
    return new;
  end if;
  if v_location <> new.location_id then
    raise exception 'That department is not at this property.' using errcode = 'P0001';
  end if;
  if v_archived then
    raise exception 'That department is archived. Choose a current one.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.fs_equipment_department() from public, anon, authenticated;

create trigger fs_equipment_department before insert or update on public.fs_equipment
  for each row execute function private.fs_equipment_department();
