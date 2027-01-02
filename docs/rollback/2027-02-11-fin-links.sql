-- Roll back 20270211100010_fin_links.sql. Roll back the later parts of Finance Part 5 first.
-- Every link and every key of a link is deleted: Xero still lists Taventra Hub as a connected app until somebody removes it there.
-- Figures, accounts and bills are not touched.
select cron.unschedule('fin-link-tidy');

do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('private.finance_attention(uuid)'::regprocedure);
  v := replace(s, $q$  if private.fin_links_can(p_org) then
    return query
    select 'accounts_sign_in', 2, 'Sign in to ' || case l.provider when 'mock_xero' then 'the practice Xero' else 'Xero' end || ' again for ' || c.name, null::text, l.lost_at, '/finance/setup/accounts', l.id, null::uuid
    from private.fin_links l join private.fin_companies c on c.id = l.company_id
    where l.organisation_id = p_org and l.status = 'sign_in_again' and c.archived_at is null and private.fin_link_off(p_org, l.provider) is null;
  end if;
$q$, '');
  if v = s then raise exception 'finance_attention has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  v := replace(s, $q$array['bill_to_approve', 'bill_question', 'accounts_sign_in']::text[]$q$, $q$array['bill_to_approve', 'bill_question']::text[]$q$);
  if v = s then raise exception 'action_items_for has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  v := replace(s, $q$    ('accounts_sign_in',             array['mine']),
$q$, '');
  if v = s then raise exception 'action_kind_departments has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.require_integration_connection(uuid)'::regprocedure);
  v := replace(s, $q$  if v.provider in ('xero', 'mock_xero') then
    raise exception 'This connection is managed in Finance: Settings, then Xero.' using errcode = 'P0001', hint = 'fin_link_finance';
  end if;
$q$, '');
  if v = s then raise exception 'require_integration_connection has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('public.integration_save_connection(uuid,uuid,text,jsonb)'::regprocedure);
  v := replace(s, $q$  if p_provider in ('xero', 'mock_xero') then
    raise exception 'This connection is managed in Finance: Settings, then Xero.' using errcode = 'P0001', hint = 'fin_link_finance';
  end if;
$q$, '');
  if v = s then raise exception 'integration_save_connection has changed: read it again.'; end if;
  execute v;
end $p$;

drop trigger memberships_fin_links_left on public.memberships;
drop trigger memberships_fin_links_gone on public.memberships;
drop trigger organisations_fin_links on public.organisations;
drop function public.fin_link_start(uuid, uuid, text), public.fin_link_exchange(text, uuid), public.fin_link_keep_start(uuid, text, timestamptz, text[], jsonb), public.fin_link_found(uuid, uuid),
  public.fin_link_choose(uuid, uuid, text), public.fin_links(uuid), public.fin_link_options(uuid, uuid, text, jsonb), public.fin_links_switch(uuid, boolean), public.fin_link_check(uuid, uuid),
  public.fin_link_may_end(uuid, uuid), public.fin_link_end(uuid, uuid), public.fin_link_take_key(uuid, text, boolean), public.fin_link_keep_key(uuid, text, text, timestamptz), public.fin_link_lost(uuid, text),
  public.fin_link_checked(uuid, text);
drop function private.fin_link_waiting_start(uuid, uuid), private.require_fin_link(uuid, uuid), private.fin_link_tidy(), private.fin_link_checks_a_day();
-- their keys go by themselves (tg_fin_link_key_gone), so the lines go before the tables
delete from private.fin_link_starts;
delete from private.fin_links;
drop table private.fin_link_starts, private.fin_links;
drop function private.tg_fin_link_side(), private.tg_fin_link_rules(), private.tg_fin_link_key_gone(), private.tg_fin_link_member_gone(), private.tg_fin_link_business(), private.require_fin_links(uuid), private.fin_links_can(uuid), private.fin_link_check_on(uuid, text),
  private.fin_link_off_words(text, text), private.fin_link_off(uuid, text);
delete from public.integration_connections where provider in ('xero', 'mock_xero');
delete from private.integration_providers where key in ('xero', 'mock_xero');
