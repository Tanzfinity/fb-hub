-- Taventra Hub · Closing ended demos and building a copy don't hold each other up (review of the demos, 30/12/2026).
-- The job closed the ended demos first and then built a copy in the same transaction, so their rows stayed locked for as long as
-- the building took (half a minute here, minutes on live): meanwhile their page and "Extend" in the Console ran into the time limit.
-- Now it builds first. And the page of an ended demo leaves the closing to whoever is already busy with it.
-- Roll back: docs/rollback/2027-01-20-demos-review.sql. Test: supabase/tests/demos_review_test.sql

CREATE OR REPLACE FUNCTION private.demo_work()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.demo_build_next();
  perform private.demo_pause_ended();
end;
$function$;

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
  if v_org is not null then
    perform 1 from private.demos d join public.organisations o on o.id = d.organisation_id where o.id = v_org for update of d, o skip locked;
    if found then perform private.demo_pause_ended(v_org); end if;
  end if;
  return v_out;
end;
$function$;
