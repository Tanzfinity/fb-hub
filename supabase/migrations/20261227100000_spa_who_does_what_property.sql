-- Who does which treatment is saved for one property at a time (owner approved the fix, 24/12/2026).
-- Before this, the save removed every treatment it was not sent, while the page lists one property:
-- saving there removed the person's treatments at every other property.
-- Now p_location says which property is being saved, and only its treatments change. Without it
-- (the page as published before this change) only the properties of the treatments sent change, and
-- nothing ticked is refused rather than clearing them all.
-- The old three-argument function is dropped so that the two do not overlap.
drop function public.spa_set_therapist_treatments(uuid, uuid, uuid[]);

create function public.spa_set_therapist_treatments(
  p_org uuid, p_membership uuid, p_treatments uuid[], p_location uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_treatments uuid[] := coalesce(p_treatments, '{}');
  v_locations uuid[];
  v_loc uuid;
begin
  if not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = p_org) then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(v_treatments) x
             where not exists (select 1 from public.spa_treatments t
                               where t.id = x and t.organisation_id = p_org
                                 and (p_location is null or t.location_id = p_location))) then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  if p_location is not null then
    v_locations := array[p_location];
  else
    select array_agg(distinct t.location_id) into v_locations
    from public.spa_treatments t where t.id = any (v_treatments);
    if v_locations is null then
      raise exception 'Reload the page and save again.' using errcode = '22023';
    end if;
  end if;
  foreach v_loc in array v_locations loop
    perform private.spa_require_manage(p_org, v_loc);
  end loop;

  delete from public.spa_therapist_treatments l
  using public.spa_treatments t
  where t.id = l.treatment_id
    and l.membership_id = p_membership
    and l.organisation_id = p_org
    and t.location_id = any (v_locations)
    and l.treatment_id <> all (v_treatments);
  insert into public.spa_therapist_treatments (organisation_id, membership_id, treatment_id)
  select p_org, p_membership, x from unnest(v_treatments) x
  on conflict do nothing;
end;
$$;
revoke all on function public.spa_set_therapist_treatments(uuid, uuid, uuid[], uuid) from public, anon;
grant execute on function public.spa_set_therapist_treatments(uuid, uuid, uuid[], uuid) to authenticated;
