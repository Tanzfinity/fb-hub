-- F&B Hub · Push notifications (Web Push, owner approved Option A on 02/12/2026)
-- Each new notification for someone with a registered device is handed to the
-- `send-push` Edge Function by ID only. The function reads the notification with
-- its own privileged key (held only by Supabase), sends it once and records that.

create extension if not exists pg_net;

-- One row per device (browser) that asked for notifications. Not tied to an
-- organisation: a device belongs to a person, whichever workspace notifies them.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{20,200}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{8,100}$'),
  user_agent text check (user_agent is null or char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

comment on table public.push_subscriptions is
  'Web Push endpoints, one per device. Readable only by their owner; sending happens in the send-push Edge Function.';

create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

create policy "People see their own devices"
  on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "People remove their own devices"
  on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- Registers this device for the caller. A device that someone else registered
-- earlier (e.g. a shared kitchen tablet) moves to whoever is using it now.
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

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- Sent at most once: the Edge Function claims a notification by setting this.
alter table public.notifications add column pushed_at timestamptz;

create or replace function private.queue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.push_subscriptions where user_id = new.recipient_id) then
    perform net.http_post(
      url := 'https://rsunrzmqwyklcxfbjdlz.supabase.co/functions/v1/send-push',
      body := jsonb_build_object('notification_id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
  return new;
end;
$$;

revoke all on function private.queue_push() from public;

create trigger notifications_queue_push after insert on public.notifications
  for each row execute function private.queue_push();
