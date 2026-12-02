-- F&B Hub · Push: minimal privileges for the send-push Edge Function.
-- Earlier migrations revoke default table privileges, so the Supabase service
-- role (used only inside Edge Functions, never by the app) gets exactly what
-- sending needs and nothing more.
grant select on public.notifications to service_role;
grant update (pushed_at) on public.notifications to service_role;
grant select, delete on public.push_subscriptions to service_role;
grant update (last_used_at) on public.push_subscriptions to service_role;
