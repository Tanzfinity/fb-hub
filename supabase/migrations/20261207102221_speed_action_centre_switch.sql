-- Taventra Hub · Action Centre: switch the public functions to the faster versions (07/12/2026).
--
-- public.action_items(uuid) and public.action_centre(uuid) keep their signatures, columns,
-- grants and ORDER BY, and now return private.action_items_for(org, null) and
-- private.action_centre_for(org, null) (20261207032125, 20261207032226). Before this switch the
-- old and new functions were compared inside one transaction (same now()) for the demo owner,
-- general manager, department manager and a team member: the same rows, and the same values of
-- the ORDER BY keys at every position. Rows that tie on every ORDER BY key may come back in a
-- different order (as they could after any plan change); the app sorts on kind and ref_id after
-- the ORDER BY keys, so its list order is unchanged.

create or replace function public.action_items(p_organisation_id uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz,
               link text, ref_id uuid, location_id uuid)
language plpgsql
stable
set search_path = ''
as $$
begin
  return query select * from private.action_items_for(p_organisation_id, null);
end;
$$;
revoke all on function public.action_items(uuid) from public, anon;
grant execute on function public.action_items(uuid) to authenticated;

create or replace function public.action_centre(p_org uuid)
returns table (kind text, base_severity integer, severity integer, escalated boolean, title text,
               detail text, due_at timestamptz, link text, ref_id uuid, location_id uuid,
               owner_id uuid, owner_name text, snoozed_until timestamptz, snooze_note text)
language plpgsql
stable
set search_path = ''
as $$
begin
  return query select * from private.action_centre_for(p_org, null);
end;
$$;
revoke all on function public.action_centre(uuid) from public, anon;
grant execute on function public.action_centre(uuid) to authenticated;
comment on function public.action_centre(uuid) is
  'Action Centre for the signed-in person: action_items() plus raised priority, owner and snooze.';
