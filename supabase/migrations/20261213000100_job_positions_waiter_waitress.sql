-- Taventra Hub · Job positions: Waiter and Waitress (owner, 10/12/2026)
--
-- The owner asked for front-of-house positions to be called Waiter and Waitress (never "Server").
-- New businesses get both instead of "Waiting Staff". Existing businesses get both added; their
-- "Waiting Staff" is archived only where no assignment uses it (archived positions stay on the
-- assignments that already have them, so nothing anyone holds is changed).

create or replace function private.seed_job_positions(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.job_positions (organisation_id, name, department_kind)
  values
    (p_org, 'General Manager', 'management'),
    (p_org, 'Head Chef', 'kitchen'),
    (p_org, 'Sous Chef', 'kitchen'),
    (p_org, 'Chef de Partie', 'kitchen'),
    (p_org, 'Kitchen Porter', 'kitchen'),
    (p_org, 'Restaurant Manager', 'foh'),
    (p_org, 'Waiter', 'foh'),
    (p_org, 'Waitress', 'foh'),
    (p_org, 'Bar Manager', 'bar'),
    (p_org, 'Bartender', 'bar'),
    (p_org, 'Receptionist', 'reception'),
    (p_org, 'Room Attendant', 'housekeeping'),
    (p_org, 'Maintenance Technician', 'maintenance')
  on conflict (organisation_id, lower(name)) do nothing;
$$;
revoke all on function private.seed_job_positions(uuid) from public, anon, authenticated;

insert into public.job_positions (organisation_id, name, department_kind)
select o.id, v.name, 'foh'
from public.organisations o
cross join (values ('Waiter'), ('Waitress')) as v(name)
on conflict (organisation_id, lower(name)) do nothing;

update public.job_positions p
set archived_at = now()
where lower(p.name) = 'waiting staff'
  and p.archived_at is null
  and not exists (select 1 from public.employee_assignments a where a.job_position_id = p.id);
