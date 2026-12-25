-- Push addresses: only the browsers' own services (security audit, 25/12/2026). A signed-in person
-- could register any https address, and send-push would then post to it.
-- Chrome, Edge on Android, Opera and Samsung use Google (FCM); Firefox uses Mozilla; Safari uses
-- Apple; Edge on Windows uses Windows (WNS). The host must be followed directly by "/", so a user
-- name, port or look-alike domain does not pass. Same list in src/lib/push-services.ts.
-- Devices registered before this stay as they are. save_push_subscription() is otherwise copied
-- unchanged from 20261202110020_push_notifications.sql.

create or replace function private.is_push_service(p_endpoint text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_endpoint ~ ('^https://(fcm\.googleapis\.com'
    || '|jmt17\.google\.com'  -- also Google's: some Chrome versions hand it out
    || '|([a-z0-9-]+\.)+push\.services\.mozilla\.com'
    || '|([a-z0-9-]+\.)+push\.apple\.com'
    || '|([a-z0-9-]+\.)+notify\.windows\.com)/'), false);
$$;
revoke all on function private.is_push_service(text) from public, anon, authenticated;

create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or coalesce((select is_anonymous from auth.users where id = v_user), false) then
    raise exception 'Sign in to turn on notifications.' using errcode = 'P0001';
  end if;
  if not private.is_push_service(p_endpoint) then
    raise exception 'Notifications are not available in this browser.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = v_user) >= 10 then
    delete from public.push_subscriptions
    where id = (select id from public.push_subscriptions where user_id = v_user
                order by coalesce(last_used_at, created_at) limit 1);
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_user, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300));
end;
$$;
