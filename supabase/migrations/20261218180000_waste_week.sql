-- Taventra Hub · Food waste log: the week's most wasted items (roadmap "Food waste log").
--
-- public.st_waste_week(org, site, monday): for each stock item at the site, the waste recorded
-- from that Monday to Sunday (in the business's time zone) and in the week before, valued at the
-- cost per unit at the time of each record (st_movements.unit_cost_pence). Costs are for stock
-- managers at that site only, like st_item_costs; kitchen staff (stock.count) record waste but get
-- 42501 here. Highest value this week first. Recording waste is unchanged (st_record_waste).
-- Tests: supabase/tests/waste_week_test.sql.

create or replace function public.st_waste_week(p_organisation_id uuid, p_location_id uuid, p_week_start date)
returns table (item_id uuid, records int, quantity numeric, value_pence bigint, prev_value_pence bigint)
language plpgsql
stable
security definer
set search_path = ''
-- Small query; just-in-time compiling would cost more than it saves (as for sickness_cost).
set jit = off
as $$
#variable_conflict use_column
declare
  v_tz text;
begin
  if p_location_id is null or not private.st_can(p_organisation_id, p_location_id, 'stock.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'Choose a week starting on a Monday.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_organisation_id;

  return query
  with mv as (
    select m.item_id, -m.quantity_change as qty, round(-m.quantity_change * m.unit_cost_pence) as value,
           m.occurred_at >= (p_week_start::timestamp at time zone v_tz) as this_week
    from public.st_movements m
    where m.organisation_id = p_organisation_id and m.location_id = p_location_id and m.kind = 'waste'
      and m.occurred_at >= ((p_week_start - 7)::timestamp at time zone v_tz)
      and m.occurred_at < ((p_week_start + 7)::timestamp at time zone v_tz)
  )
  select mv.item_id,
         (count(*) filter (where mv.this_week))::int,
         coalesce(sum(mv.qty) filter (where mv.this_week), 0)::numeric,
         coalesce(sum(mv.value) filter (where mv.this_week), 0)::bigint,
         coalesce(sum(mv.value) filter (where not mv.this_week), 0)::bigint
  from mv
  group by mv.item_id
  order by 4 desc, 5 desc, mv.item_id;
end;
$$;
revoke all on function public.st_waste_week(uuid, uuid, date) from public, anon;
grant execute on function public.st_waste_week(uuid, uuid, date) to authenticated;
comment on function public.st_waste_week(uuid, uuid, date) is
  'Waste per stock item at one site for a Monday-to-Sunday week and the week before, valued at the cost at the time. Stock managers only.';
