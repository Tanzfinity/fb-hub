-- Taventra Hub · The sign-ins of the example businesses (review of the demos, 30/12/2026).
-- 1. The sign-in of a copy is deleted with it whatever address it has: whoever is signed in can ask Supabase Auth for another one,
--    and then the account stayed and the clean-up came back to it for ever.
-- 2. The sign-in that visitors of the shared example use can't join a business's own workspace, which may be bought.
-- 3. The link opens the copy also after somebody inside changed the password through Supabase Auth: it is put back.
-- Roll back: docs/rollback/2027-01-20-demos-review.sql. Test: supabase/tests/demos_review_test.sql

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
    and (d.kind = 'own' or u.id = d.login_user_id or u.email like '%.oakmere-demo.test')
    and not exists (select 1 from public.memberships m where m.user_id = u.id)
    and not exists (select 1 from private.platform_admins a where a.user_id = u.id)
    and not exists (select 1 from public.access_grants g where g.email = u.email::extensions.citext)
    and not exists (select 1 from private.demos o where o.login_user_id = u.id and o.id <> d.id);
  if d.kind = 'own' or d.delete_asked_at is not null then
    delete from private.demos where id = d.id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.keep_demo_login_out()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from private.showcase_demo d where d.login_user_id = new.user_id)
    and not exists (select 1 from public.organisations o where o.id = new.organisation_id and o.is_demo and private.demo_kind(o.id) <> 'own')
    or exists (select 1 from private.demos d where d.kind = 'sample' and d.login_user_id = new.user_id and d.organisation_id is not null and d.organisation_id <> new.organisation_id) then
    raise exception 'This is the sign-in of the example business, which many people use. It cannot join a real business. Use your own email address.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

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
  update auth.users u set encrypted_password = extensions.crypt(private.demo_link_password(p_token), extensions.gen_salt('bf', 10)), updated_at = now()
  where u.id = d.login_user_id and u.encrypted_password is distinct from extensions.crypt(private.demo_link_password(p_token), u.encrypted_password);
  return (select jsonb_build_object('email', u.email, 'password', private.demo_link_password(p_token), 'slug', o.slug)
          from auth.users u, public.organisations o where u.id = d.login_user_id and o.id = d.organisation_id);
end;
$function$;
