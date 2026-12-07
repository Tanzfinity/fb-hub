-- Taventra Hub · Faster Action Centre, same rows (07/12/2026).
--
-- public.action_centre() was a LANGUAGE sql function (planned again on every call) reading the
-- whole of public.action_items(). private.action_centre_for() is the same query word for word,
-- in PL/pgSQL (the plan is kept for the session), reading private.action_items_for() with an
-- optional list of kinds (null = every kind; the escalation sweep passes the kinds it alerts
-- on). SECURITY INVOKER as before: owners, snoozes and names are read under the caller's RLS.
-- public.action_centre(uuid) switches to it in 20261207030200_speed_action_centre_switch.sql.

create or replace function private.action_centre_for(p_org uuid, p_kinds text[])
returns table (kind text, base_severity integer, severity integer, escalated boolean, title text,
               detail text, due_at timestamptz, link text, ref_id uuid, location_id uuid,
               owner_id uuid, owner_name text, snoozed_until timestamptz, snooze_note text)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  with cfg as (
    select coalesce((select s.raise_after_hours from public.action_settings s where s.organisation_id = p_org), 4) as raise_h
  )
  select i.kind, i.severity,
         case when e.esc then greatest(i.severity - 1, 1) else i.severity end,
         e.esc, i.title, i.detail, i.due_at, i.link, i.ref_id, i.location_id,
         st.owner_id, coalesce(p.preferred_name, p.full_name, p.email),
         case when st.snoozed_until > now() then st.snoozed_until end,
         case when st.snoozed_until > now() then st.snooze_note end
  from private.action_items_for(p_org, p_kinds) i
  cross join cfg
  left join public.action_item_states st
    on st.organisation_id = p_org and st.kind = i.kind and st.ref_id = i.ref_id
  left join public.profiles p on p.id = st.owner_id
  cross join lateral (
    select i.severity > 1
       and i.kind = any (private.action_operational_kinds())
       and i.due_at is not null
       and i.due_at <= now() - make_interval(hours => cfg.raise_h)
       and not coalesce(st.snoozed_until > now(), false) as esc
  ) e
  order by 3, 4 desc, 7 nulls last;
end;
$$;
revoke all on function private.action_centre_for(uuid, text[]) from public, anon;
grant execute on function private.action_centre_for(uuid, text[]) to authenticated;
