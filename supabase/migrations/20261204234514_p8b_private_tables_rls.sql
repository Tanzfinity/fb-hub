-- Phase 8B (security): row level security on the last six private tables that had none.
-- None of them is granted to anon, authenticated or service_role, and every use is through
-- SECURITY DEFINER functions or scheduled jobs owned by postgres, which bypass RLS as the
-- table owner. With RLS on and no policies, a grant added by mistake later still exposes
-- nothing. `catalogue_test.sql` checks every table in public and private has RLS.
alter table private.platform_admins enable row level security;
alter table private.demo_sessions enable row level security;
alter table private.platform_audit_log enable row level security;
alter table private.app_settings enable row level security;
alter table private.showcase_demo enable row level security;
alter table private.action_alerts enable row level security;
