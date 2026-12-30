-- Taventra Hub · The Console never answers with the link of another demo (review of the demos, 30/12/2026).
-- 1. The same form sent twice gives a new link to the same demo. With other details typed in between (after a lost answer) it gave
--    the link of the first demo as if it were the new one. Now it says that the demo is already there.
-- 2. The modules of an ended demo can't be changed: "They bought it" would have kept the old ones while the Console showed the new ones.
-- Roll back: docs/rollback/2027-01-20-demos-review.sql. Test: supabase/tests/demos_review_test.sql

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
    if not exists (select 1 from private.demos d where d.id = p_id and d.created_by = (select auth.uid()) and d.opened_at is null and d.created_at > now() - interval '10 minutes'
        and d.kind = p_kind and d.business_name = btrim(p_business) and d.contact_name = btrim(p_contact) and d.contact_email = v_email and d.ends_at = private.uk_day_start(p_last_day, true)
        and d.modules @> private.demo_modules_with_needs(p_modules) and d.modules <@ private.demo_modules_with_needs(p_modules)) then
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_demo_set_modules(p_demo uuid, p_modules text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d private.demos := private.require_demo(p_demo);
begin
  if d.ends_at <= now() then raise exception 'This demo has ended. Extend it first.' using errcode = 'P0001'; end if;
  update private.demos set modules = private.demo_check_modules(p_modules) where id = p_demo;
  perform private.demo_apply_modules(p_demo);
  perform private.platform_log('demo.modules', d.organisation_id, jsonb_build_object('business', d.business_name));
end;
$function$;
