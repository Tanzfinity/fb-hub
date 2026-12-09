-- Holiday and unavailability requests v2 (stream L), 3/6: confirmations to the person acting.
-- private.notify(...) never notifies the signed-in person (they did the thing). A request's
-- submission and withdrawal confirmations go to the requester, who is the person acting, so
-- this overload takes p_self: when true, the recipient may be the caller. Otherwise identical
-- (module and per-person module checks, link built from the organisation's slug); push still
-- goes through the existing send-push path on the notifications table.

create or replace function private.notify(
  p_org uuid, p_recipient uuid, p_kind text, p_title text, p_body text, p_path text, p_self boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slug text;
  v_module text;
begin
  if p_recipient is null or (not coalesce(p_self, false) and p_recipient = (select auth.uid())) then
    return;
  end if;
  select k.module_key into v_module
  from private.notification_kind_modules k where k.kind_prefix = split_part(p_kind, '.', 1);
  if v_module is not null
     and not (private.module_enabled(p_org, v_module) and private.person_module_ok(p_org, p_recipient, v_module)) then
    return;
  end if;
  select slug into v_slug from public.organisations where id = p_org;
  insert into public.notifications (organisation_id, recipient_id, kind, title, body, link)
  values (p_org, p_recipient, p_kind, left(p_title, 200), left(p_body, 2000),
          case when p_path is null then null else '/app/' || v_slug || p_path end);
end;
$$;
revoke all on function private.notify(uuid, uuid, text, text, text, text, boolean) from public, anon, authenticated;
