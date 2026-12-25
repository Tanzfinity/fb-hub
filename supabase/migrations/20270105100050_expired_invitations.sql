-- An expired invitation no longer blocks a new one (security review 25/12/2026).
-- One open invitation is kept for each email address in a business. Expired ones count as open until
-- they are withdrawn, and since 20270104100020 a property manager cannot see or withdraw those of other
-- properties: the new invitation failed for a reason the manager could not see.
--   private.withdraw_expired_invitations withdraws them whatever the property, after checking that the
--     caller may send the new ones (permission, role and place, as in the INSERT policy);
--   an invitation that is still open elsewhere keeps blocking: 23505, without saying where. The import
--     names the address in the detail (hint invitation_open_elsewhere) and saves nothing, as before;
--   invitations_open_elsewhere tells the import preview which addresses are concerned, for people
--     managers only.
-- Addresses are compared with lower(): with an empty search_path, citext values compare as plain text,
-- so the old comparison missed an address typed with other capitals.
-- Previous versions: 20261222130000_multi_department (create_invitation), 20261218120000_staff_import.
create or replace function private.withdraw_expired_invitations(
  p_org uuid, p_emails text[], p_roles uuid[], p_locations uuid[], p_departments uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.has_permission(p_org, 'people.manage')
     or exists (select 1 from (select distinct unnest(p_roles) as id) x
                where not coalesce(private.holds_all_role_permissions(x.id), false))
     or exists (
       select 1 from unnest(p_locations, p_departments) as x(location_id, department_id)
       where not (p_org in (select private.rls_permission_orgs('locations.access_all'))
          or coalesce((p_org, x.location_id) in (
               select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false)
          or coalesce((p_org, x.location_id, x.department_id) in (
               select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a), false))) then
    raise exception 'You can''t invite people there.' using errcode = '42501';
  end if;
  update public.invitations set revoked_at = now()
  where organisation_id = p_org and accepted_at is null and revoked_at is null and expires_at < now()
    and lower(email::text) in (select lower(btrim(e)) from unnest(p_emails) e);
end;
$$;
revoke all on function private.withdraw_expired_invitations(uuid, text[], uuid[], uuid[], uuid[]) from public, anon;
grant execute on function private.withdraw_expired_invitations(uuid, text[], uuid[], uuid[], uuid[]) to authenticated;

create or replace function public.invitations_open_elsewhere(p_org uuid, p_emails text[])
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.has_permission(p_org, 'people.manage') then
    raise exception 'You don''t have permission to invite people.' using errcode = '42501';
  end if;
  if cardinality(p_emails) > 500 then
    raise exception 'Check up to 500 addresses at a time.' using errcode = '22023';
  end if;
  return coalesce((
    select array_agg(lower(i.email::text) order by lower(i.email::text))
    from public.invitations i
    where i.organisation_id = p_org and i.accepted_at is null and i.revoked_at is null and i.expires_at >= now()
      and lower(i.email::text) in (select lower(btrim(e)) from unnest(p_emails) e)
      and not (p_org in (select private.rls_permission_orgs('locations.access_all'))
        or coalesce((p_org, i.location_id) in (
             select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false)
        or coalesce((p_org, i.location_id, i.department_id) in (
             select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a), false))), '{}');
end;
$$;
revoke all on function public.invitations_open_elsewhere(uuid, text[]) from public, anon;
grant execute on function public.invitations_open_elsewhere(uuid, text[]) to authenticated, service_role;

create or replace function public.create_invitation(p_org uuid, p_email text, p_role uuid, p_location uuid, p_token_hash text, p_departments uuid[] DEFAULT NULL::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  if cardinality(p_departments) > 50 then
    raise exception 'Choose up to 50 departments.' using errcode = 'P0001';
  end if;
  -- Runs as the caller: the invitations policies and triggers apply to both steps.
  update public.invitations set revoked_at = now()
  where organisation_id = p_org and lower(email::text) = lower(p_email)
    and accepted_at is null and revoked_at is null;
  perform private.withdraw_expired_invitations(p_org, array[p_email], array[p_role], array[p_location], array[p_departments[1]]);
  insert into public.invitations
    (organisation_id, email, role_id, location_id, token_hash, department_id, additional_department_ids)
  values (p_org, p_email, p_role, p_location, p_token_hash,
          p_departments[1], coalesce(p_departments[2:], '{}'))
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.invite_import(p_org uuid, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_count integer;
  v_open text[];
begin
  if (select auth.uid()) is null or not private.has_permission(p_org, 'people.manage') then
    raise exception 'You don''t have permission to invite people.' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Nothing to import.' using errcode = 'P0001';
  end if;
  v_count := jsonb_array_length(p_rows);
  if v_count = 0 then
    raise exception 'Nothing to import.' using errcode = 'P0001';
  end if;
  if v_count > 500 then
    raise exception 'Import up to 500 people at a time.' using errcode = 'P0001';
  end if;
  if (select count(distinct lower(btrim(r ->> 'email'))) from jsonb_array_elements(p_rows) r) <> v_count then
    raise exception 'Each email can appear only once in an import.' using errcode = 'P0001';
  end if;

  update public.invitations i set revoked_at = now()
  where i.organisation_id = p_org and i.accepted_at is null and i.revoked_at is null
    and lower(i.email::text) in (select lower(btrim(r ->> 'email')) from jsonb_array_elements(p_rows) r);

  perform private.withdraw_expired_invitations(
    p_org, array_agg(x.email), array_agg(x.role_id), array_agg(x.location_id), array_agg(x.department_id))
  from jsonb_to_recordset(p_rows) as x(email text, role_id uuid, location_id uuid, department_id uuid);
  v_open := public.invitations_open_elsewhere(p_org, array(select r ->> 'email' from jsonb_array_elements(p_rows) r));
  if cardinality(v_open) > 0 then
    raise exception 'Somebody in this list already has an open invitation to your business.'
      using errcode = '23505', hint = 'invitation_open_elsewhere', detail = v_open[1];
  end if;

  insert into public.invitations
    (organisation_id, email, role_id, location_id, department_id, job_position_id, starts_on, full_name, token_hash)
  select p_org, btrim(x.email), x.role_id, x.location_id, x.department_id, x.job_position_id, x.starts_on,
         nullif(btrim(x.full_name), ''), x.token_hash
  from jsonb_to_recordset(p_rows) as x(email text, role_id uuid, location_id uuid, department_id uuid,
    job_position_id uuid, starts_on date, full_name text, token_hash text);
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
