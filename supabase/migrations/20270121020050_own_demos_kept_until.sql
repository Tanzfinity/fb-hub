-- Taventra Hub · A business whose own demo ended reads until which day its data is kept (owner decision of 30/12/2026).
-- Roll back: docs/rollback/2027-01-21-demos-finish.sql. Test: supabase/tests/demos_finish_test.sql

CREATE OR REPLACE FUNCTION public.my_ended_demo(p_slug text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_org uuid; v_out jsonb;
begin
  select o.id, jsonb_build_object('slug', o.slug, 'name', o.name, 'kind', d.kind, 'ended_at', o.demo_expires_at, 'kept_until', private.demo_delete_due(d)) into v_org, v_out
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

CREATE OR REPLACE FUNCTION public.demo_link(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d private.demos := private.demo_by_token(p_token);
  v_user uuid := (select auth.uid());
  v_account uuid;
begin
  if d.id is null or d.bought_at is not null then return jsonb_build_object('state', 'none'); end if;
  if d.ends_at <= now() or d.delete_asked_at is not null then 
    return jsonb_build_object('state', 'ended', 'kind', d.kind, 'kept_until', case when d.organisation_id is not null then private.demo_delete_due(d) end);
  end if;
  if d.kind = 'sample' then
    return jsonb_build_object('kind', d.kind, 'ends_at', d.ends_at,
      'state', case d.build_state when 'ready' then 'open' when 'failed' then 'failed' else 'preparing' end,
      -- whoever is signed in as somebody else is asked before the link signs them out
      'signed_in', v_user is not null and v_user is distinct from d.login_user_id);
  end if;
  v_account := coalesce(d.login_user_id, private.demo_account(d.contact_email));
  return jsonb_build_object('kind', d.kind, 'ends_at', d.ends_at, 'business', d.business_name, 'name', d.contact_name, 'email', d.contact_email,
    'state', case when v_account is null then 'account' when v_user = v_account then 'open' else 'sign_in' end,
    'signed_in', v_user is not null and v_user is distinct from v_account);
end;
$function$;
