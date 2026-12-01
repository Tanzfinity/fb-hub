-- F&B Hub · Phase 1 · Extensions and shared helpers
--
-- `private` holds helper functions used by RLS policies and triggers. It is
-- NOT exposed through the Data API (PostgREST exposes `public` only), so these
-- functions cannot be called directly by clients.

create extension if not exists citext with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Keeps updated_at current on every UPDATE.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public;
