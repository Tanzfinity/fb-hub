-- F&B Hub · Push notifications read the Edge Function address from a setting
-- instead of a hard-coded project URL, so the same migrations work on any
-- project (needed for the move to the London region).

create table if not exists private.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
revoke all on private.app_settings from public, anon, authenticated;

create or replace function private.queue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select value from private.app_settings where key = 'functions_base_url');
begin
  if v_url is not null and exists (select 1 from public.push_subscriptions where user_id = new.recipient_id) then
    perform net.http_post(
      url := v_url || '/send-push',
      body := jsonb_build_object('notification_id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
  return new;
end;
$$;

revoke all on function private.queue_push() from public;
