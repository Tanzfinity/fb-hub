-- Rollback of 20270207100050_hours_of_leavers.sql: hours can only be added for active people again.
do $p$
declare
  d text := pg_get_functiondef('public.add_time_entry(uuid,uuid,timestamptz,timestamptz,integer,text)'::regprocedure);
  was1 constant text := $q$     -- somebody who left: the days up to their last one
     or not (private.member_at_location(p_membership, p_location) or private.member_works_on(p_membership, p_location, least(v_day, (select m.ends_on from public.memberships m where m.id = p_membership)))) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  select m.ends_on into v_last from public.memberships m where m.id = p_membership and m.status <> 'active';
  if v_day > v_last then
    raise exception 'Their last day was %. Choose a day up to then.', to_char(v_last, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;$q$;
  now1 constant text := $q$     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;$q$;
  was2 constant text := $q$  v_id uuid;
  v_day date;
  v_last date;
begin
  select (p_in at time zone coalesce(o.timezone, 'Europe/London'))::date into v_day from public.organisations o where o.id = v_org;$q$;
  now2 constant text := $q$  v_id uuid;
begin$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'public.add_time_entry has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  if (length(d) - length(replace(d, was2, ''))) / length(was2) <> 1 then raise exception 'public.add_time_entry has changed: read it again.'; end if;
  d := replace(d, was2, now2);
  execute d;
end $p$;
