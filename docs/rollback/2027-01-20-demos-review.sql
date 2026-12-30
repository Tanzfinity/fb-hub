-- Taventra Hub · Undoes 20270120020010 to 20270120020050 (review of the demos). Run before 2027-01-20-console-demos.sql.
-- The functions as 20270120010060 left them. Lost property entries that got their business in the change record keep it.
CREATE OR REPLACE FUNCTION private.shares_organisation_with(other_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.organisation_id = mine.organisation_id
    where mine.user_id = (select auth.uid())
      and mine.status = 'active'
      and theirs.user_id = other_user
  );
$function$
;
CREATE OR REPLACE FUNCTION public.accept_invitation(p_token text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_inv public.invitations;
  v_existing public.memberships;
  v_membership uuid;
  v_slug text;
  v_elsewhere boolean;
begin
  if v_user is null then
    raise exception 'You must be signed in to accept an invitation.' using errcode = '28000';
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    raise exception 'This invitation link is invalid.' using errcode = '22023';
  end if;

  select * into v_inv from public.invitations
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  for update;

  if not found or v_inv.revoked_at is not null then
    raise exception 'This invitation link is invalid or has been withdrawn.' using errcode = '22023';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'This invitation has already been used.' using errcode = '22023';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'This invitation has expired. Ask your manager for a new link.' using errcode = '22023';
  end if;

  select u.email into v_email from auth.users u
  where u.id = v_user and u.email_confirmed_at is not null;
  if v_email is null or lower(v_email) <> lower(v_inv.email::text) then
    raise exception 'This invitation was sent to a different email address.' using errcode = '42501';
  end if;

  select slug into v_slug from public.organisations
  where id = v_inv.organisation_id and archived_at is null;
  if v_slug is null then
    raise exception 'This organisation is no longer available.' using errcode = '22023';
  end if;

  select * into v_existing from public.memberships
  where organisation_id = v_inv.organisation_id and user_id = v_user
  for update;

  if found then
    if v_existing.deleted_at is not null then
      -- Re-joining after being deleted: same membership (records stay linked), new role.
      -- Dates are left as they are (a manager changes them with set_member_dates).
      update public.memberships
      set status = 'active', deleted_at = null, role_id = v_inv.role_id, joined_at = now()
      where id = v_existing.id;
      update public.deleted_members set restored_at = now()
      where membership_id = v_existing.id and restored_at is null;
      if v_inv.location_id is not null and not exists (
           select 1 from public.employee_assignments ea
           where ea.membership_id = v_existing.id and ea.location_id = v_inv.location_id and not ea.added_from_elsewhere) then
        delete from public.employee_assignments ea where ea.membership_id = v_existing.id;
      end if;
    elsif v_existing.status <> 'active' then
      raise exception 'Your access to this organisation is suspended.' using errcode = '42501';
    end if;
    v_membership := v_existing.id;
  else
    insert into public.profiles (id) values (v_user) on conflict (id) do nothing;
    insert into public.memberships (organisation_id, user_id, role_id, starts_on)
    values (v_inv.organisation_id, v_user, v_inv.role_id,
            coalesce(v_inv.starts_on, (now() at time zone 'Europe/London')::date))
    returning id into v_membership;
  end if;

  if v_inv.full_name is not null then
    update public.profiles set full_name = v_inv.full_name
    where id = v_user and (full_name is null or btrim(full_name) = '');
  end if;

  if v_inv.location_id is not null then
    v_elsewhere := exists (select 1 from public.employee_assignments ea
                           where ea.membership_id = v_membership and ea.location_id <> v_inv.location_id and not ea.added_from_elsewhere)
      and not exists (select 1 from public.employee_assignments ea
                      where ea.membership_id = v_membership and ea.location_id = v_inv.location_id and not ea.added_from_elsewhere)
      and not exists (select 1 from public.memberships i
                      join public.role_permissions rp on rp.role_id = i.role_id and rp.permission_key = 'locations.access_all'
                      where i.organisation_id = v_inv.organisation_id and i.user_id = v_inv.invited_by and i.status = 'active');
    -- Home row only when they have none anywhere; main department only when the property has
    -- none for them yet (someone re-invited keeps their home and main department).
    insert into public.employee_assignments
      (organisation_id, membership_id, location_id, department_id, job_position_id, is_primary, is_main_department, added_from_elsewhere)
    values (v_inv.organisation_id, v_membership, v_inv.location_id, v_inv.department_id, v_inv.job_position_id,
            not v_elsewhere and not exists (select 1 from public.employee_assignments ea
                        where ea.membership_id = v_membership and ea.is_primary),
            v_inv.department_id is not null and not exists (
              select 1 from public.employee_assignments ea
              where ea.membership_id = v_membership and ea.location_id = v_inv.location_id
                and ea.is_main_department), v_elsewhere)
    on conflict do nothing;
    -- additional: the other departments (still current and at that property).
    if v_inv.department_id is not null then
      insert into public.employee_assignments
        (organisation_id, membership_id, location_id, department_id, job_position_id, is_primary, added_from_elsewhere)
      select v_inv.organisation_id, v_membership, v_inv.location_id, d.id, v_inv.job_position_id, false, v_elsewhere
      from public.departments d
      where d.id = any (v_inv.additional_department_ids)
        and d.organisation_id = v_inv.organisation_id and d.location_id = v_inv.location_id
        and d.archived_at is null
      on conflict do nothing;
    end if;
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_user where id = v_inv.id;
  perform private.hr_joined(v_inv.id, v_membership);

  return v_slug;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.demo_work()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.demo_pause_ended();
  perform private.demo_build_next();
end;
$function$
;
CREATE OR REPLACE FUNCTION public.my_ended_demo(p_slug text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_org uuid; v_out jsonb;
begin
  select o.id, jsonb_build_object('slug', o.slug, 'name', o.name, 'kind', d.kind, 'ended_at', o.demo_expires_at) into v_org, v_out
  from public.organisations o join public.memberships m on m.organisation_id = o.id join private.demos d on d.organisation_id = o.id
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.deleted_at is null and o.is_demo and o.archived_at is null and o.demo_expires_at <= now()
    and (p_slug is null or o.slug = lower(p_slug))
  order by o.demo_expires_at desc limit 1;
  if v_org is not null then perform private.demo_pause_ended(v_org); end if;
  return v_out;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.admin_create_demo(p_id uuid, p_kind text, p_business text, p_contact text, p_email text, p_modules text[], p_last_day date, p_request uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ends timestamptz;
  v_modules text[];
  v_email extensions.citext := lower(btrim(p_email));
  v_token text;
begin
  perform private.require_demo_admin();
  if p_id is null or p_kind is null or p_kind not in ('own', 'sample') then raise exception 'Choose the kind of demo.' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_business, ''))) not between 2 and 120 then raise exception 'Enter the name of the business.' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_contact, ''))) not between 2 and 120 then raise exception 'Enter the name of the contact.' using errcode = 'P0001'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then raise exception 'Enter a valid email address.' using errcode = 'P0001'; end if;
  -- one administrator at a time from here: the limit and the "already has one" look at the other demos
  perform pg_advisory_xact_lock(hashtextextended('demo_create', 0));
  if exists (select 1 from private.demos d where d.id = p_id) then
    if not exists (select 1 from private.demos d where d.id = p_id and d.created_by = (select auth.uid()) and d.opened_at is null and d.created_at > now() - interval '10 minutes') then
      raise exception 'This demo has already been made. It is in the list.' using errcode = 'P0001';
    end if;
    return private.demo_new_link(p_id);
  end if;
  v_ends := private.demo_last_day(p_last_day);
  v_modules := private.demo_check_modules(p_modules);
  if exists (select 1 from private.demos d where d.contact_email = v_email and d.kind = p_kind and d.bought_at is null and d.delete_asked_at is null and d.ends_at > now()) then
    raise exception 'This email already has a demo like this one that is still running. Extend that one, or end it first.' using errcode = 'P0001';
  end if;
  if p_kind = 'sample' and private.demo_copies_now() >= private.demo_copies_max() then
    raise exception 'There are already % example demos, the most at once. End one first.', private.demo_copies_max() using errcode = 'P0001';
  end if;
  insert into private.demos (id, kind, business_name, contact_name, contact_email, modules, ends_at, build_state, created_by, request_id)
  values (p_id, p_kind, btrim(p_business), btrim(p_contact), v_email, v_modules, v_ends, case when p_kind = 'sample' then 'waiting' end, (select auth.uid()),
    (select r.id from public.access_requests r where r.id = p_request));
  v_token := private.demo_new_link(p_id);
  update public.access_requests set status = 'granted', handled_by = (select auth.uid()), handled_at = now() where id = p_request and status = 'new';
  perform private.platform_log('demo.created', null, jsonb_build_object('business', btrim(p_business), 'kind', p_kind, 'last_day', p_last_day));
  return v_token;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.admin_demo_set_modules(p_demo uuid, p_modules text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d private.demos := private.require_demo(p_demo);
begin
  update private.demos set modules = private.demo_check_modules(p_modules) where id = p_demo;
  perform private.demo_apply_modules(p_demo);
  perform private.platform_log('demo.modules', d.organisation_id, jsonb_build_object('business', d.business_name));
end;
$function$
;
CREATE OR REPLACE FUNCTION private.demo_delete_business(p_demo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d private.demos;
  v_people uuid[];
begin
  select * into d from private.demos where id = p_demo for update;
  if d.id is null or d.bought_at is not null or not (d.delete_asked_at is not null or d.kind = 'sample' and d.ends_at <= now()) then
    raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
  end if;
  if d.organisation_id is not null then
    if not exists (select 1 from public.organisations o where o.id = d.organisation_id and o.is_demo) then
      raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(m.user_id), '{}') into v_people from public.memberships m where m.organisation_id = d.organisation_id;
    insert into private.storage_purge_queue (bucket_id, path)
    select s.bucket_id, s.name from storage.objects s where split_part(s.name, '/', 1) = d.organisation_id::text on conflict do nothing;
    delete from public.organisations where id = d.organisation_id;
    delete from public.audit_logs where organisation_id = d.organisation_id;
  end if;
  v_people := coalesce(v_people, '{}') || case when d.login_user_id is null then '{}'::uuid[] else array[d.login_user_id] end;
  delete from auth.users u where u.id = any (v_people)
    and (d.kind = 'sample' and u.email like '%.oakmere-demo.test' or d.kind = 'own')
    and not exists (select 1 from public.memberships m where m.user_id = u.id)
    and not exists (select 1 from private.platform_admins a where a.user_id = u.id)
    and not exists (select 1 from public.access_grants g where g.email = u.email::extensions.citext)
    and not exists (select 1 from private.demos o where o.login_user_id = u.id and o.id <> d.id);
  if d.kind = 'own' or d.delete_asked_at is not null then
    delete from private.demos where id = d.id;
  end if;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.keep_demo_login_out()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from private.showcase_demo d where d.login_user_id = new.user_id)
    and not exists (select 1 from public.organisations o where o.id = new.organisation_id and o.is_demo)
    or exists (select 1 from private.demos d where d.kind = 'sample' and d.login_user_id = new.user_id and d.organisation_id is not null and d.organisation_id <> new.organisation_id) then
    raise exception 'This is the sign-in of the example business, which many people use. It cannot join a real business. Use your own email address.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.demo_open_sample(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d private.demos := private.demo_by_token(p_token);
begin
  if d.id is null or d.kind <> 'sample' or d.build_state <> 'ready' or d.ends_at <= now() or d.delete_asked_at is not null or d.organisation_id is null then
    raise exception 'This link does not open a demo.' using errcode = 'P0002';
  end if;
  update private.demos set opened_at = coalesce(opened_at, now()), last_opened_at = now() where id = d.id;
  return (select jsonb_build_object('email', u.email, 'password', private.demo_link_password(p_token), 'slug', o.slug)
          from auth.users u, public.organisations o where u.id = d.login_user_id and o.id = d.organisation_id);
end;
$function$;
drop trigger if exists hk_lost_items_audit on public.hk_lost_items;
create trigger hk_lost_items_audit after insert or delete or update on public.hk_lost_items for each row execute function private.audit_row_change();
