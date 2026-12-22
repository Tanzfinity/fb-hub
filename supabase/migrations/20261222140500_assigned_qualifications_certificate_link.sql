-- Taventra Hub · Only completing a course links its certificate (review fix, 21/12/2026)
--
-- 20261222110000 granted signed-in users a direct column update on
-- assigned_qualifications.certificate_id, so a staff manager could link any of the person's
-- certificates (or unlink one) by hand, outside complete_assigned_qualification. The column is
-- now left out of the update grant. complete_assigned_qualification stays SECURITY INVOKER (the
-- caller's RLS still decides whether they may add the certificate) and links it through
-- private.link_assigned_qualification, a definer helper that applies the same rule as the
-- table's update policy (staff module on, staff.manage over the person) and only links a record
-- that has no certificate yet. The composite foreign key still keeps the certificate to the
-- same person. Removing a certificate still sets the link back to null (the foreign key's
-- on delete action, which needs no grant).

revoke update on public.assigned_qualifications from authenticated;
grant update (name, provider, due_on, notes, qualification_type_id)
  on public.assigned_qualifications to authenticated;

create or replace function private.link_assigned_qualification(p_id uuid, p_cert uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r public.assigned_qualifications%rowtype;
begin
  select * into r from public.assigned_qualifications where id = p_id for update;
  if not found or (select auth.uid()) is null
     or not coalesce(r.organisation_id in (select private.rls_module_orgs('staff')), false)
     or not coalesce(r.membership_id in (select private.rls_manageable_members('staff.manage')), false) then
    raise exception 'You cannot change this person''s courses and qualifications.' using errcode = '42501';
  end if;
  if r.certificate_id is not null then
    raise exception 'That course or qualification already has a certificate.' using errcode = 'P0001';
  end if;
  update public.assigned_qualifications set certificate_id = p_cert where id = p_id;
end;
$$;
revoke all on function private.link_assigned_qualification(uuid, uuid) from public, anon;
grant execute on function private.link_assigned_qualification(uuid, uuid) to authenticated;

-- Body as in 20261222110000, with the link made by the helper.
create or replace function public.complete_assigned_qualification(
  p_id uuid, p_name text, p_issuer text, p_issued_on date, p_expires_on date)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r public.assigned_qualifications%rowtype;
  v_cert uuid;
begin
  select * into r from public.assigned_qualifications where id = p_id for update;
  if not found then
    raise exception 'That course or qualification was not found.' using errcode = 'P0002';
  end if;
  if r.certificate_id is not null then
    raise exception 'That course or qualification already has a certificate.' using errcode = 'P0001';
  end if;
  insert into public.certificates
    (organisation_id, membership_id, name, issuer, issued_on, expires_on, qualification_type_id)
  values (r.organisation_id, r.membership_id,
          coalesce(nullif(btrim(p_name), ''), r.name),
          coalesce(nullif(btrim(p_issuer), ''), r.provider),
          p_issued_on, p_expires_on, r.qualification_type_id)
  returning id into v_cert;
  perform private.link_assigned_qualification(r.id, v_cert);
  return v_cert;
end;
$$;
revoke all on function public.complete_assigned_qualification(uuid, text, text, date, date) from public, anon;
grant execute on function public.complete_assigned_qualification(uuid, text, text, date, date) to authenticated;
