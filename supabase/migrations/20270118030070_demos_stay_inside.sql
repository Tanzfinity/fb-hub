-- Taventra Hub · Nothing leads from a demo to another company (owner decision of 30/12/2026).
-- Storing a key or a password and switching a live connection on asked for two-step sign-in, which demos no longer do. In a demo they are
-- refused altogether; a practice connection works. Real businesses are not affected.
-- Roll back: docs/rollback/2027-01-18-owner-decisions.sql

create function private.demo_stays_inside() returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare v_org uuid; v_out boolean;
begin
  if tg_table_name = 'pms_credentials' then
    v_out := true;
    select c.organisation_id into v_org from public.pms_connections c where c.id = new.connection_id;
  elsif tg_table_name = 'pms_connections' then
    v_out := new.mode <> 'practice';
    v_org := new.organisation_id;
  else
    v_out := new.credential_secret_id is not null or new.webhook_secret_id is not null
      or new.status in ('active', 'error') and not exists (select 1 from private.integration_providers p where p.key = new.provider and p.is_mock);
    v_org := new.organisation_id;
  end if;
  if v_out and exists (select 1 from public.organisations o where o.id = v_org and o.is_demo) then
    raise exception 'A demo can''t be connected to another company. Use a practice connection.' using errcode = 'P0001', hint = 'demo_stays_inside';
  end if;
  return new;
end;
$function$;
revoke all on function private.demo_stays_inside() from public, anon;

create trigger demo_stays_inside before insert or update on public.integration_connections for each row execute function private.demo_stays_inside();
create trigger demo_stays_inside before insert or update on public.pms_connections for each row execute function private.demo_stays_inside();
create trigger demo_stays_inside before insert or update on private.pms_credentials for each row execute function private.demo_stays_inside();
