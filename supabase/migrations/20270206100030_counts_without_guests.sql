-- Taventra Hub · Figures about guests stay when the guests' details go (owner, 01/01/2027: a business sees its figures for as long as it uses Taventra Hub).
-- An enquiry for an event is deleted after the time the business chose (3 to 36 months), a place on the spa's waiting list 30 days after its day, and both are counted
-- in reports. Their times don't change. What the report counts stays: for an enquiry the day, the property, the kind of event, whether and how fast it was answered
-- and the event it became; for the waiting list how many were not booked that day. No name, email, phone, message, number of guests or wanted date.
-- Roll back: docs/rollback/2027-02-06-counts-without-guests.sql
create table private.ev_enquiries_past (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  location_id uuid not null,
  event_type text not null,
  created_on date not null,
  answered boolean not null,
  hours numeric(8, 2),
  event_id uuid,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete set null (event_id)
);
comment on table private.ev_enquiries_past is 'Deleted event enquiries without the guest: one line each, because the report shows the middle time to answer. Read by report_event_enquiries() only.';
create index ev_enquiries_past_location_idx on private.ev_enquiries_past (location_id, organisation_id, created_on);
create index ev_enquiries_past_org_idx on private.ev_enquiries_past (organisation_id, created_on);
create index ev_enquiries_past_event_idx on private.ev_enquiries_past (event_id, organisation_id);
alter table private.ev_enquiries_past enable row level security;
revoke all on private.ev_enquiries_past from public, anon, authenticated;

create table private.spa_waitlist_past (
  location_id uuid not null,
  organisation_id uuid not null,
  on_date date not null,
  not_booked integer not null check (not_booked > 0),
  primary key (location_id, on_date),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table private.spa_waitlist_past is 'How many guests on the spa''s waiting list were not booked, per day, once their places are deleted. Read by spa_booking_summary() only.';
create index spa_waitlist_past_location_idx on private.spa_waitlist_past (location_id, organisation_id);
create index spa_waitlist_past_org_idx on private.spa_waitlist_past (organisation_id, on_date);
alter table private.spa_waitlist_past enable row level security;
revoke all on private.spa_waitlist_past from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.ev_enquiries_purge()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
begin
  with gone as (
    delete from public.ev_enquiries e
    where (e.status = 'spam' and e.answered_at < now() - interval '30 days')
       or e.created_at < now() - make_interval(months => coalesce(
            (select s.retention_months from public.ev_online_settings s where s.location_id = e.location_id), 12))
    returning e.*
  ), kept as (
    insert into private.ev_enquiries_past (organisation_id, location_id, event_type, created_on, answered, hours, event_id)
    select g.organisation_id, g.location_id, g.event_type, (g.created_at at time zone 'Europe/London')::date, g.answered_at is not null,
           case when g.answered_at is not null then least(extract(epoch from g.first_answered_at - g.created_at) / 3600.0, 999999) end, g.event_id
    from gone g where g.status <> 'spam'
  )
  select count(*) into n from gone;
  return n;
end;
$function$;

-- The three functions below change in one place each. The reports ask the same of the new lines as of the enquiries themselves: property and department.
do $p$
declare
  d text; was text;
begin
  d := pg_get_functiondef('private.spa_guest_purge(date)'::regprocedure);
  was := $q$  delete from public.spa_waitlist w where w.on_date < p_today - 30;$q$;
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'private.spa_guest_purge has changed: read it again.'; end if;
  execute replace(d, was, $q$  with gone as (
    delete from public.spa_waitlist w where w.on_date < p_today - 30 returning w.location_id, w.organisation_id, w.on_date, w.status
  )
  insert into private.spa_waitlist_past as k (location_id, organisation_id, on_date, not_booked)
  select g.location_id, g.organisation_id, g.on_date, count(*) from gone g where g.status <> 'booked' group by 1, 2, 3
  on conflict (location_id, on_date) do update set not_booked = k.not_booked + excluded.not_booked;$q$);

  d := pg_get_functiondef('public.spa_booking_summary(uuid, uuid[], date, date)'::regprocedure);
  was := $q$    and w.status <> 'booked';$q$;
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'public.spa_booking_summary has changed: read it again.'; end if;
  execute replace(d, was, was || $q$
  v_waitlist := v_waitlist + coalesce((select sum(k.not_booked) from private.spa_waitlist_past k where k.location_id = any (v_locs) and k.on_date between p_from and p_to), 0);$q$);

  d := pg_get_functiondef('public.report_event_enquiries(uuid, date, date, uuid)'::regprocedure);
  was := $q$    with q as (
      select to_char(x.created_at at time zone 'Europe/London', 'YYYY-MM') as month, x.event_type,
             x.answered_at is not null as answered,
             case when x.answered_at is not null then extract(epoch from x.first_answered_at - x.created_at) / 3600.0 end as hours,
             coalesce(e.status in ('confirmed', 'completed'), false) as won
      from public.ev_enquiries x left join public.ev_events e on e.id = x.event_id
      where x.organisation_id = p_org and x.status <> 'spam'
        and (p_location is null or x.location_id = p_location)
        and (x.created_at at time zone 'Europe/London')::date between p_from and p_to$q$;
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'public.report_event_enquiries has changed: read it again.'; end if;
  execute replace(d, was, $q$    with both_kinds as (
      select n.organisation_id, n.location_id, n.event_type, (n.created_at at time zone 'Europe/London')::date as created_on, n.answered_at is not null as answered,
             case when n.answered_at is not null then extract(epoch from n.first_answered_at - n.created_at) / 3600.0 end as hours, n.event_id
      from public.ev_enquiries n where n.organisation_id = p_org and n.status <> 'spam'
      union all
      -- deleted at the end of their time: counted without the guest
      select k.organisation_id, k.location_id, k.event_type, k.created_on, k.answered, k.hours, k.event_id
      from private.ev_enquiries_past k where k.organisation_id = p_org
    ), q as (
      select to_char(x.created_on, 'YYYY-MM') as month, x.event_type, x.answered, x.hours,
             coalesce(e.status in ('confirmed', 'completed'), false) as won
      from both_kinds x left join public.ev_events e on e.id = x.event_id
      where (p_location is null or x.location_id = p_location)
        and x.created_on between p_from and p_to$q$);
end $p$;
