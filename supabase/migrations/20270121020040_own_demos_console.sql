-- Taventra Hub · The Console says when an own workspace is deleted, and keeps it for 90 more days when asked (owner decision of 30/12/2026).
-- Roll back: docs/rollback/2027-01-21-demos-finish.sql. Test: supabase/tests/demos_finish_test.sql

-- Only while the Console warns, so a second click keeps it no longer than the first.
create function public.admin_demo_keep(p_demo uuid) returns void
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos := private.require_demo(p_demo);
begin
  if d.kind <> 'own' or d.ends_at > now() then raise exception 'Only a business''s own workspace that has ended can be kept longer.' using errcode = 'P0001'; end if;
  if d.delete_warned_at is null then return; end if;
  update private.demos set keep_until = private.uk_day_start(private.uk_last_day(greatest(private.demo_delete_due(d), now())) + 90, true), delete_warned_at = null, delete_tried_at = null
  where id = p_demo;
  perform private.platform_log('demo.kept', d.organisation_id, jsonb_build_object('business', d.business_name));
end;
$function$;
revoke all on function public.admin_demo_keep(uuid) from public, anon;
grant execute on function public.admin_demo_keep(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.admin_demos()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_demo_admin();
  return jsonb_build_object('copies', private.demo_copies_now(), 'copies_max', private.demo_copies_max(), 'demos', coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'business', d.business_name, 'contact', d.contact_name, 'email', d.contact_email, 'modules', d.modules,
        'ends_at', d.ends_at, 'created_at', d.created_at, 'organisation_id', d.organisation_id, 'opened_at', d.opened_at,
        'last_opened_at', greatest(d.last_opened_at, (select max(u.last_sign_in_at) from public.memberships m join auth.users u on u.id = m.user_id where m.organisation_id = d.organisation_id)),
        'has_account', d.kind = 'own' and d.login_user_id is not null,
        'state', case when d.delete_asked_at is not null then 'deleting' when d.bought_at is not null then 'bought' when d.ends_at <= now() then 'ended'
                      when d.build_state = 'failed' then 'failed' when d.build_state = 'waiting' then 'preparing' when d.opened_at is null then 'not_opened' else 'running' end,
        'bought_at', d.bought_at, 'kept_until', private.demo_delete_due(d), 'delete_warning', d.delete_warned_at is not null, 'delete_failed', d.delete_tried_at is not null) order by d.bought_at is not null, d.ends_at <= now(), d.created_at desc)
    from private.demos d), '[]'::jsonb));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_platform_admin();
  return jsonb_build_object(
    'businesses', (select count(*) from public.organisations where archived_at is null and not is_demo),
    'demos', (select count(*) from public.organisations where archived_at is null and is_demo),
    'suspended', (select count(*) from public.organisations where suspended_at is not null and archived_at is null and not is_demo),
    'new_this_month', (select count(*) from public.organisations
                       where not is_demo and created_at >= date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London'),
    'active_this_week', (select count(distinct a.organisation_id) from public.audit_logs a
                         join public.organisations o on o.id = a.organisation_id and not o.is_demo
                         where a.occurred_at > now() - interval '7 days'),
    'people', (select count(*) from public.memberships m join public.organisations o on o.id = m.organisation_id
               where m.status = 'active' and not o.is_demo and o.archived_at is null),
    'demos_to_delete', (select count(*) from private.demos d where d.delete_warned_at is not null and d.delete_asked_at is null),
    'requests_waiting', (select count(*) from public.access_requests where status = 'new'));
end;
$function$;
