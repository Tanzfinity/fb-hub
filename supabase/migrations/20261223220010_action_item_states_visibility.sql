-- Taventra Hub · Who reads the Action Centre's owner and snooze notes (22/12/2026).
-- Before: anyone with actions.manage could read every row of action_item_states, so a kitchen manager
-- could read the titles and notes of spa, HR or other properties' items straight from the table.
-- Now a row is read directly only by the item's owner, whoever changed it last, and people who cover
-- the item's whole property (or the whole business for an item without a property).
-- Everybody else gets the state through the Action Centre, for the items it already shows them.
--
-- The table did not say which property an item is at. New rows carry it. Rows written before this
-- migration have no property, so only people who cover the whole business read those directly; they are
-- not filled in because an item's property is known only while the item is open.
--
-- private.action_item_states_of() and private.action_item_state_put() run as their owner so the Action
-- Centre keeps working for people who cannot read the table: the first is joined only to the items the
-- caller may see (private.action_items_scoped), the second is called only by public.set_action_item
-- after it has checked that the caller can see the item. Neither is reachable through the API.
-- Previous definitions: policy and set_action_item 20261204140644_bugfix_action_centre_items (policy
-- first made in 20261204020412_p6a_action_centre), private.action_centre_for
-- 20261207032226_speed_action_centre (patched here at one join, so later changes to it are kept).
-- Rollback: docs/rollback/2026-12-22-department-home-security-fixes.sql.

alter table public.action_item_states add column location_id uuid;
alter table public.action_item_states add constraint action_item_states_location_fkey
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id)
  on delete set null (location_id);
create index action_item_states_location_idx on public.action_item_states (location_id, organisation_id);
comment on column public.action_item_states.location_id is
  'The item''s property when it was last changed; null for an item of the whole business and for rows from before 22/12/2026.';

alter policy "Managers see item owners; people see items given to them" on public.action_item_states
  using (
    coalesce(organisation_id in (select private.rls_member_orgs()), false)
    and (
      coalesce(owner_id = (select auth.uid()), false)
      or coalesce(updated_by = (select auth.uid()), false)
      or (
        coalesce(organisation_id in (select private.rls_permission_orgs('actions.manage')), false)
        and (
          coalesce(organisation_id in (select private.rls_whole_business_orgs()), false)
          or coalesce((organisation_id, location_id) in (
               select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false)
        )
      )
    )
  );
alter policy "Managers see item owners; people see items given to them" on public.action_item_states
  rename to "Owners, editors and whole-property managers see item states";

-- The states of a business, for people who work the Action Centre; only their own for anyone else.
create function private.action_item_states_of(p_org uuid)
returns table (kind text, ref_id uuid, owner_id uuid, snoozed_until timestamptz, snooze_note text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_me uuid := (select auth.uid());
  v_manages boolean := coalesce(private.has_permission(p_org, 'actions.manage'), false);
begin
  if v_me is null or not (v_manages or coalesce(private.is_org_member(p_org), false)) then
    return;
  end if;
  return query
  select s.kind, s.ref_id, s.owner_id, s.snoozed_until, s.snooze_note
  from public.action_item_states s
  where s.organisation_id = p_org and (v_manages or s.owner_id = v_me);
end;
$$;
revoke all on function private.action_item_states_of(uuid) from public, anon;
grant execute on function private.action_item_states_of(uuid) to authenticated;

-- Writes one state. Called by public.set_action_item, which has checked the item is one the caller sees.
create function private.action_item_state_put(
  p_org uuid, p_kind text, p_ref uuid, p_action text, p_title text, p_location uuid,
  p_owner uuid, p_until timestamptz, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null or not coalesce(private.has_permission(p_org, 'actions.manage'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  insert into public.action_item_states as st
    (organisation_id, kind, ref_id, location_id, title, owner_id, snoozed_until, snooze_note)
  values (p_org, p_kind, p_ref, p_location, left(p_title, 200),
          case p_action when 'take' then v_me when 'assign' then p_owner end,
          case when p_action = 'snooze' then p_until end,
          case when p_action = 'snooze' then nullif(btrim(coalesce(p_note, '')), '') end)
  on conflict (organisation_id, kind, ref_id) do update set
    title = excluded.title,
    location_id = excluded.location_id,
    owner_id = case p_action when 'take' then v_me when 'assign' then p_owner
                             when 'release' then null else st.owner_id end,
    snoozed_until = case p_action when 'snooze' then p_until when 'unsnooze' then null
                                  else st.snoozed_until end,
    snooze_note = case p_action when 'snooze' then nullif(btrim(coalesce(p_note, '')), '')
                                when 'unsnooze' then null else st.snooze_note end;
end;
$$;
revoke all on function private.action_item_state_put(uuid, text, uuid, text, text, uuid, uuid, timestamptz, text) from public, anon;
grant execute on function private.action_item_state_put(uuid, text, uuid, text, text, uuid, uuid, timestamptz, text) to authenticated;

create or replace function public.set_action_item(p_org uuid, p_kind text, p_ref uuid, p_action text, p_owner uuid default null, p_until timestamptz default null, p_note text default null)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_title text;
  v_location uuid;
begin
  if p_action is null or p_action not in ('take', 'assign', 'release', 'snooze', 'unsnooze') then
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  if not private.has_permission(p_org, 'actions.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  -- Only items the caller can see right now (their own RLS and permissions apply).
  select i.title, i.location_id into v_title, v_location from public.action_items(p_org) i
  where i.kind = p_kind and i.ref_id = p_ref limit 1;
  if not found then
    raise exception 'This item is no longer open.' using errcode = 'P0002';
  end if;
  if p_action = 'assign' and p_owner is null then
    raise exception 'Choose who should deal with it.' using errcode = '22023';
  end if;
  perform private.action_item_state_put(p_org, p_kind, p_ref, p_action, v_title, v_location, p_owner, p_until, p_note);
end;
$$;

-- The Action Centre reads the states through the function instead of the table.
do $p$
declare
  v_def text := pg_get_functiondef('private.action_centre_for(uuid, text[])'::regprocedure);
  c_old constant text := 'left join public.action_item_states st
    on st.organisation_id = p_org and st.kind = i.kind and st.ref_id = i.ref_id';
begin
  if (length(v_def) - length(replace(v_def, c_old, ''))) <> length(c_old) then
    raise exception 'private.action_centre_for has changed: its join to action_item_states was not found once';
  end if;
  execute replace(v_def, c_old, 'left join private.action_item_states_of(p_org) st
    on st.kind = i.kind and st.ref_id = i.ref_id');
end;
$p$;
