-- Taventra Hub · HR and pay records only for the people the caller covers (owner approved 29/12/2026).
-- The rule is private.covers_person() (20270115200080). A person's own record, and people with every
-- property, are as before. pay_rate_changes already left out people the caller does not manage.
-- Test: supabase/tests/hr_property_limits_test.sql.
-- Rollback: docs/rollback/2026-12-29-hr-records-property-limits.sql.

create or replace function public.hr_get_personal(p_membership uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.membership_org(p_membership);
  v_self boolean;
  v_row private.staff_personal;
  v_ni text;
begin
  if v_org is null or not private.module_member(v_org, 'hr_pay') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_self := private.my_membership(v_org) = p_membership;
  if not v_self and not private.hr_can_person(p_membership, 'hr.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select * into v_row from private.staff_personal sp where sp.membership_id = p_membership;
  if v_row.ni_number_enc is not null then
    v_ni := extensions.pgp_sym_decrypt(v_row.ni_number_enc, private.hr_key());
  end if;
  if not v_self then
    perform private.hr_log(v_org, p_membership, 'view_details');
  end if;

  return jsonb_build_object(
    'legal_name', v_row.legal_name,
    'date_of_birth', v_row.date_of_birth,
    'ni_masked', private.mask_ni(v_ni),
    'address_line1', v_row.address_line1,
    'address_line2', v_row.address_line2,
    'town', v_row.town,
    'postcode', v_row.postcode,
    'emergency_name', v_row.emergency_name,
    'emergency_relationship', v_row.emergency_relationship,
    'emergency_phone', v_row.emergency_phone,
    'payroll_id', v_row.payroll_id,
    'updated_at', v_row.updated_at,
    'is_self', v_self);
end;
$function$;

create or replace function public.hr_reveal_ni(p_membership uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.membership_org(p_membership);
  v_enc bytea;
begin
  if v_org is null or not private.module_member(v_org, 'hr_pay') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if private.my_membership(v_org) is distinct from p_membership and not private.hr_can_person(p_membership, 'hr.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select sp.ni_number_enc into v_enc from private.staff_personal sp where sp.membership_id = p_membership;
  perform private.hr_log(v_org, p_membership, 'reveal_ni');
  if v_enc is null then return null; end if;
  return extensions.pgp_sym_decrypt(v_enc, private.hr_key());
end;
$function$;

create or replace function public.hr_save_personal(p_membership uuid, p_details jsonb, p_ni text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.membership_org(p_membership);
  v_self boolean;
  v_hr boolean;
  v_ni text;
  v_postcode text := nullif(upper(btrim(coalesce(p_details ->> 'postcode', ''))), '');
  v_old private.staff_personal;
begin
  if v_org is null or not private.module_member(v_org, 'hr_pay') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_self := private.my_membership(v_org) = p_membership;
  v_hr := private.hr_can_person(p_membership, 'hr.view');
  if not v_self and not v_hr then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_ni is not null and p_ni <> '' then
    v_ni := private.normalise_ni(p_ni);
  end if;
  if nullif(p_details ->> 'date_of_birth', '')::date > ((now() at time zone 'Europe/London')::date - interval '13 years') then
    raise exception 'Check the date of birth: staff must be at least 13.' using errcode = 'P0001';
  end if;
  if v_postcode is not null and v_postcode !~ '^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$' then
    raise exception 'That postcode does not look right (for example SW1A 1AA).' using errcode = 'P0001';
  end if;

  select * into v_old from private.staff_personal sp where sp.membership_id = p_membership;

  insert into private.staff_personal as sp (
    membership_id, organisation_id, legal_name, date_of_birth, ni_number_enc,
    address_line1, address_line2, town, postcode,
    emergency_name, emergency_relationship, emergency_phone, payroll_id, updated_at, updated_by)
  values (
    p_membership, v_org,
    nullif(btrim(p_details ->> 'legal_name'), ''),
    nullif(p_details ->> 'date_of_birth', '')::date,
    case when p_ni is null then v_old.ni_number_enc
         when p_ni = '' then null
         else extensions.pgp_sym_encrypt(v_ni, private.hr_key()) end,
    nullif(btrim(p_details ->> 'address_line1'), ''),
    nullif(btrim(p_details ->> 'address_line2'), ''),
    nullif(btrim(p_details ->> 'town'), ''),
    v_postcode,
    nullif(btrim(p_details ->> 'emergency_name'), ''),
    nullif(btrim(p_details ->> 'emergency_relationship'), ''),
    nullif(btrim(p_details ->> 'emergency_phone'), ''),
    case when v_hr then nullif(btrim(p_details ->> 'payroll_id'), '') else v_old.payroll_id end,
    now(), (select auth.uid()))
  on conflict (membership_id) do update set
    legal_name = excluded.legal_name,
    date_of_birth = excluded.date_of_birth,
    ni_number_enc = excluded.ni_number_enc,
    address_line1 = excluded.address_line1,
    address_line2 = excluded.address_line2,
    town = excluded.town,
    postcode = excluded.postcode,
    emergency_name = excluded.emergency_name,
    emergency_relationship = excluded.emergency_relationship,
    emergency_phone = excluded.emergency_phone,
    payroll_id = excluded.payroll_id,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  -- Field names only: the log never holds the values themselves.
  perform private.hr_log(v_org, p_membership, 'update_details',
    jsonb_build_object('ni_changed', p_ni is not null, 'by_self', v_self));
end;
$function$;

create or replace function public.hr_documents_list(p_membership uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_self boolean;
  v_out jsonb;
begin
  select organisation_id into v_org from public.memberships where id = p_membership;
  if v_org is null then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  v_self := private.my_membership(v_org) is not distinct from p_membership
            and private.module_member(v_org, 'hr_pay');
  if not v_self and not private.hr_can_person(p_membership, 'hr.view') then
    raise exception 'You cannot see these documents.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'kind', d.kind, 'title', d.title, 'mime', d.mime,
           'check_again_on', d.check_again_on, 'uploaded_at', d.uploaded_at,
           'uploaded_by_name', coalesce(nullif(p.preferred_name, ''), p.full_name))
         order by d.uploaded_at desc, d.id), '[]'::jsonb)
  into v_out
  from private.staff_documents d
  left join public.profiles p on p.id = d.uploaded_by
  where d.membership_id = p_membership;
  if not v_self then
    perform private.hr_log(v_org, p_membership, 'view_documents', null);
  end if;
  return v_out;
end;
$function$;

create or replace function public.hr_add_document(p_membership uuid, p_kind text, p_title text, p_path text, p_check_again_on date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_ext text;
begin
  select organisation_id into v_org from public.memberships where id = p_membership and deleted_at is null;
  if v_org is null then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  if not private.hr_can_person(p_membership, 'hr.view') then
    raise exception 'You cannot add documents for this person.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('right_to_work', 'contract', 'other') then
    raise exception 'invalid_kind' using errcode = 'P0001';
  end if;
  if char_length(v_title) not between 2 and 120 then
    raise exception 'Give the document a title (2 to 120 characters).' using errcode = 'P0001';
  end if;
  -- The file must sit in this person's folder with a generated name.
  if p_path is null
     or p_path !~ ('^' || v_org::text || '/' || p_membership::text
                   || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'That file could not be attached.' using errcode = 'P0001';
  end if;
  v_ext := substring(p_path from '\.([a-z]+)$');
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime, check_again_on, uploaded_by)
  values (v_org, p_membership, p_kind, v_title, p_path,
          case v_ext when 'pdf' then 'application/pdf' when 'png' then 'image/png'
                     when 'webp' then 'image/webp' else 'image/jpeg' end,
          p_check_again_on, (select auth.uid()))
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'add_document', jsonb_build_object('document_id', v_id, 'kind', p_kind));
  return v_id;
end;
$function$;

create or replace function public.hr_open_document(p_document uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d private.staff_documents;
  v_self boolean;
begin
  select * into d from private.staff_documents where id = p_document;
  -- Another business's document gets the same answer as none (same_answer_test).
  if d.id is null or not private.is_org_member(d.organisation_id) then
    raise exception 'Document not found.' using errcode = 'P0002';
  end if;
  v_self := private.my_membership(d.organisation_id) is not distinct from d.membership_id
            and private.module_member(d.organisation_id, 'hr_pay');
  if not v_self and not private.hr_can_person(d.membership_id, 'hr.view') then
    raise exception 'You cannot open this document.' using errcode = '42501';
  end if;
  if not v_self then
    perform private.hr_log(d.organisation_id, d.membership_id, 'open_document',
                           jsonb_build_object('document_id', d.id, 'kind', d.kind));
  end if;
  return d.path;
end;
$function$;

create or replace function public.hr_remove_document(p_document uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d private.staff_documents;
begin
  select * into d from private.staff_documents where id = p_document for update;
  -- Another business's document gets the same answer as none (same_answer_test).
  if d.id is null or not private.is_org_member(d.organisation_id) then
    raise exception 'Document not found.' using errcode = 'P0002';
  end if;
  if not private.hr_can_person(d.membership_id, 'hr.view') then
    raise exception 'You cannot remove this document.' using errcode = '42501';
  end if;
  delete from private.staff_documents where id = d.id;
  insert into private.storage_purge_queue (bucket_id, path) values ('staff-docs', d.path)
  on conflict (bucket_id, path) where done_at is null do nothing;
  perform private.hr_log(d.organisation_id, d.membership_id, 'remove_document',
                         jsonb_build_object('document_id', d.id, 'kind', d.kind));
  -- The caller removes the file at once (the storage policy allows unreferenced files only);
  -- the queue is the backstop.
  return d.path;
end;
$function$;

create or replace function public.pay_history(p_membership uuid)
 RETURNS TABLE(id uuid, pay_type text, amount_pence integer, effective_from date, note text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.membership_org(p_membership);
  v_self boolean;
begin
  if v_org is null or not private.module_member(v_org, 'hr_pay') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_self := private.my_membership(v_org) = p_membership;
  if not v_self and not private.hr_can_person(p_membership, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not v_self then
    perform private.hr_log(v_org, p_membership, 'view_pay');
  end if;
  return query
    select pr.id, pr.pay_type, pr.amount_pence, pr.effective_from, pr.note, pr.created_at
    from private.pay_rates pr
    where pr.membership_id = p_membership
    order by pr.effective_from desc, pr.created_at desc;
end;
$function$;

create or replace function public.pay_rate_minimum(p_membership uuid, p_amount_pence integer, p_effective_from date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.membership_org(p_membership);
  v_day date;
  v_dob date;
  w record;
begin
  if v_org is null or not private.hr_can_person(p_membership, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_day := greatest(p_effective_from, private.org_today(v_org));
  select sp.date_of_birth into v_dob from private.staff_personal sp where sp.membership_id = p_membership;
  select x.* into w from (select 1) one
  left join public.staff_profiles pf on pf.membership_id = p_membership
  cross join lateral private.minimum_wage_on(v_dob, coalesce(pf.employment_type = 'apprentice', false),
                                             pf.apprenticeship_start, v_day) x;
  if w.min_pence is not null and p_amount_pence < w.min_pence then
    return jsonb_build_object('check', 'below_minimum', 'minimum_pence', w.min_pence);
  elsif v_dob is null and p_amount_pence < w.adult_pence then
    return jsonb_build_object('check', 'min_wage_no_dob', 'minimum_pence', w.adult_pence);
  elsif v_dob is not null and not w.certain and p_amount_pence < w.band_pence then
    return jsonb_build_object('check', 'apprentice_year', 'minimum_pence', w.band_pence);
  end if;
  return null;
end;
$function$;

create or replace function public.pay_set_rate(p_membership uuid, p_pay_type text, p_amount_pence integer, p_effective_from date, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.membership_org(p_membership);
  v_id uuid;
begin
  if v_org is null or not private.hr_can_person(p_membership, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if private.my_membership(v_org) = p_membership then
    raise exception 'You cannot set your own pay. Ask another person with pay access.' using errcode = 'P0001';
  end if;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from, note, created_by)
  values (v_org, p_membership, p_pay_type, p_amount_pence, p_effective_from,
          nullif(btrim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'set_pay',
    jsonb_build_object('pay_type', p_pay_type, 'effective_from', p_effective_from));
  return v_id;
end;
$function$;

create or replace function public.pay_current(p_org uuid)
 RETURNS TABLE(membership_id uuid, pay_type text, amount_pence integer, effective_from date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.hr_log(p_org, null, 'view_pay_list');
  return query
    select m.id, r.pay_type, r.amount_pence, r.effective_from
    from public.memberships m
    cross join lateral private.rate_on(m.id, (now() at time zone 'Europe/London')::date) r
    where m.organisation_id = p_org and m.status = 'active' and r.id is not null
      and m.id in (select private.rls_hr_people('pay.manage'));
end;
$function$;

create or replace function public.hr_access_log_list(p_org uuid, p_limit integer DEFAULT 100)
 RETURNS TABLE(created_at timestamp with time zone, actor_name text, member_name text, action text, detail jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'audit.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select l.created_at, coalesce(ap.full_name, ''), coalesce(mp.full_name, ''), l.action, l.detail
    from private.hr_access_log l
    left join public.profiles ap on ap.id = l.actor_id
    left join public.memberships m on m.id = l.membership_id
    left join public.profiles mp on mp.id = m.user_id
    where l.organisation_id = p_org
      -- Someone limited to certain properties: lines about the people they cover, and what they did themselves.
      and (private.has_permission(p_org, 'locations.access_all')
           or l.actor_id = (select auth.uid())
           or l.membership_id in (select private.rls_hr_people('audit.view')))
    order by l.created_at desc
    limit least(greatest(p_limit, 1), 500);
end;
$function$;

-- The files follow the same rule as the list of documents (the second folder is the person).
alter policy "HR managers and the person can view staff documents" on storage.objects using (
  ((bucket_id = 'staff-docs'::text) AND ((COALESCE((private.try_uuid((storage.foldername(name))[1]) IN ( SELECT private.rls_hr_document_orgs() AS rls_hr_document_orgs)), false) AND COALESCE((private.try_uuid((storage.foldername(name))[2]) IN ( SELECT private.rls_hr_people('hr.view'::text) AS rls_hr_people)), false)) OR COALESCE(((private.try_uuid((storage.foldername(name))[1]), private.try_uuid((storage.foldername(name))[2])) IN ( SELECT m.organisation_id,     m.id    FROM memberships m   WHERE ((m.user_id = ( SELECT auth.uid() AS uid)) AND (m.deleted_at IS NULL)))), false))));
alter policy "HR managers can delete unused staff documents" on storage.objects using (
  ((bucket_id = 'staff-docs'::text) AND (COALESCE((private.try_uuid((storage.foldername(name))[1]) IN ( SELECT private.rls_hr_document_orgs() AS rls_hr_document_orgs)), false) AND COALESCE((private.try_uuid((storage.foldername(name))[2]) IN ( SELECT private.rls_hr_people('hr.view'::text) AS rls_hr_people)), false)) AND (NOT COALESCE((name IN ( SELECT private.rls_staff_document_paths() AS rls_staff_document_paths)), false))));
alter policy "HR managers can upload staff documents" on storage.objects with check (
  ((bucket_id = 'staff-docs'::text) AND (COALESCE((private.try_uuid((storage.foldername(name))[1]) IN ( SELECT private.rls_hr_document_orgs() AS rls_hr_document_orgs)), false) AND COALESCE((private.try_uuid((storage.foldername(name))[2]) IN ( SELECT private.rls_hr_people('hr.view'::text) AS rls_hr_people)), false)) AND (EXISTS ( SELECT 1    FROM memberships m   WHERE ((m.id = private.try_uuid((storage.foldername(objects.name))[2])) AND (m.organisation_id = private.try_uuid((storage.foldername(objects.name))[1])) AND (m.deleted_at IS NULL))))));
