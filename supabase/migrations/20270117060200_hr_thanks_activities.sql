-- Taventra Hub · Listening: the switches, thank-yous, activities and Well-being (plan "HR: the 7 pillars", task 20).
--  * Every part starts off. HR of every property switches it (private.hr_listening); hr_save_setup stays as it is.
--  * A thank-you is read by the person thanked, and by their team only when set-up said so on the day it was sent: a later
--    change never shows an old one. No counts, no "most thanked".
--  * How many are coming to an activity is for everybody it is for; names only for those coming, HR included.
--  * Opening Well-being writes nothing: hr_well_being is a stable function and nothing counts it.
-- Test: supabase/tests/hr_listening_test.sql. Rollback: docs/rollback/2027-01-17-hr-listening.sql.
insert into private.hr_log_actions (action) values ('post_activity'), ('cancel_activity') on conflict do nothing;

create table private.hr_listening (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  parts_on text[] not null default '{}' check (parts_on <@ '{thanks,activities,well_being,ask_hr}'::text[])
);
create table private.hr_thanks (
  id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  from_membership_id uuid,
  from_name text not null,
  membership_id uuid not null,                              -- the person thanked
  words text not null check (char_length(words) between 2 and 300),
  sent_on date not null,
  team boolean not null,                                    -- as set-up was that day
  hidden boolean not null default false,                    -- the person thanked hid it from the team
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (from_membership_id, organisation_id) references public.memberships (id, organisation_id) on delete set null (from_membership_id)
);
create index hr_thanks_org_idx on private.hr_thanks (organisation_id, sent_on);
create index hr_thanks_member_idx on private.hr_thanks (membership_id, organisation_id);
create index hr_thanks_from_idx on private.hr_thanks (from_membership_id, organisation_id);
create table private.hr_activities (
  id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,
  whole boolean not null,
  title text not null check (title = btrim(title) and char_length(title) between 2 and 80),
  happens_on date not null,
  happens_at time,
  place text check (char_length(place) between 2 and 120),
  details text check (char_length(details) between 2 and 500),
  cancelled boolean not null default false,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index hr_activities_org_idx on private.hr_activities (organisation_id, happens_on);
create index hr_activities_location_idx on private.hr_activities (location_id, organisation_id);
create table private.hr_activity_coming (
  activity_id uuid not null references private.hr_activities (id) on delete cascade,
  membership_id uuid not null,
  organisation_id uuid not null,
  primary key (activity_id, membership_id),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index hr_activity_coming_member_idx on private.hr_activity_coming (membership_id, organisation_id);
alter table private.hr_listening enable row level security;
alter table private.hr_thanks enable row level security;
alter table private.hr_activities enable row level security;
alter table private.hr_activity_coming enable row level security;
revoke all on private.hr_listening, private.hr_thanks, private.hr_activities, private.hr_activity_coming from public, anon, authenticated, service_role;

create function private.hr_listening_on(p_org uuid, p_part text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.module_enabled(p_org, 'hr_pay') and exists (select 1 from private.hr_listening l where l.organisation_id = p_org and p_part = any (l.parts_on));
$$;
-- A member of the business who has HR & Payroll.
create function private.require_hr_member(p_org uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.module_member(p_org, 'hr_pay') then raise exception 'This was not found.' using errcode = 'P0002'; end if;
end;
$$;
-- The same, with the part on.
create function private.require_listening(p_org uuid, p_part text)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_hr_member(p_org);
  if not private.hr_listening_on(p_org, p_part) then raise exception 'This is off.' using errcode = 'P0001'; end if;
end;
$$;

-- For HR set-up.
create function public.hr_listening(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see HR set-up.' using errcode = '42501'; end if;
  return (select jsonb_object_agg(x, private.hr_listening_on(p_org, x)) from unnest('{thanks,activities,well_being,ask_hr}'::text[]) x);
end;
$$;
create function public.hr_save_listening(p_org uuid, p_parts jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare v text[];
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then raise exception 'You cannot change HR set-up.' using errcode = '42501'; end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'object'
     or exists (select 1 from jsonb_each(p_parts) e where e.key <> all ('{thanks,activities,well_being,ask_hr}'::text[]) or jsonb_typeof(e.value) <> 'boolean') then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  insert into private.hr_listening (organisation_id) values (p_org) on conflict do nothing;
  select l.parts_on into v from private.hr_listening l where l.organisation_id = p_org for update;
  update private.hr_listening set parts_on = array(select x from unnest('{thanks,activities,well_being,ask_hr}'::text[]) x where coalesce((p_parts ->> x)::boolean, x = any (v)))
  where organisation_id = p_org;
  perform private.hr_log(p_org, null, 'save_setup', jsonb_build_object('changed', (select jsonb_agg(k order by k) from jsonb_object_keys(p_parts) k)));
end;
$$;

-- What the person's own pages show: the parts that are on, and surveys waiting for them.
create function public.hr_listening_mine(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_in boolean := coalesce(private.module_member(p_org, 'hr_pay'), false); v_me uuid := private.my_membership(p_org);
begin
  return (select jsonb_object_agg(x, v_in and private.hr_listening_on(p_org, x)) from unnest('{thanks,activities,well_being,ask_hr}'::text[]) x)
    || jsonb_build_object('surveys', case when v_in and private.hr_part_on(p_org, 'surveys') then (
         select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'ends_on', s.ends_on) order by s.ends_on, s.id), '[]')
         from private.hr_survey_done d join private.hr_surveys s on s.id = d.survey_id
         where d.membership_id = v_me and not d.done and not s.finished and s.ends_on >= private.org_today(p_org)) else '[]' end);
end;
$$;

create function private.hr_main_place(p_membership uuid)
returns table (location_id uuid, department_id uuid)
language sql stable security definer set search_path = '' as $$
  select ea.location_id, ea.department_id from public.employee_assignments ea where ea.membership_id = p_membership
  order by ea.added_from_elsewhere, ea.is_primary desc, ea.is_main_department desc, ea.created_at, ea.id limit 1;
$$;

create function public.hr_send_thanks(p_org uuid, p_to uuid, p_words text, p_client_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org); v_today date := private.org_today(p_org); v_user uuid; v_words text;
begin
  perform private.require_listening(p_org, 'thanks');
  select m.user_id into v_user from public.memberships m where m.id = p_to and m.organisation_id = p_org and m.id <> v_me and m.status = 'active' and m.deleted_at is null and private.covers_person(m.id);
  if v_user is null then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  v_words := private.hr_words(p_words, 300);
  if p_client_id is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hr_thanks:' || v_me, 0));
  if exists (select 1 from private.hr_thanks t where t.id = p_client_id and t.from_membership_id = v_me) then return; end if;
  if (select count(*) from private.hr_thanks t where t.from_membership_id = v_me and t.sent_on = v_today) >= 20 then
    raise exception 'You can send 20 thank-yous a day. Send the rest tomorrow.' using errcode = 'P0001';
  end if;
  insert into private.hr_thanks (id, organisation_id, from_membership_id, from_name, membership_id, words, sent_on, team)
  values (p_client_id, p_org, v_me, private.my_name(), p_to, v_words, v_today, (private.hr_settings_of(p_org)).thanks_seen_by = 'team');
  perform private.notify(p_org, v_user, 'hr.thanks', 'Somebody thanked you', 'Open it in Taventra Hub to read it.', '/me/for-me');
end;
$$;

-- Yours; your team's when set-up says so; and the colleagues you can thank.
create function public.hr_thanks(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org); v_loc uuid; v_dep uuid; v_team boolean;
begin
  perform private.require_listening(p_org, 'thanks');
  select w.location_id, w.department_id into v_loc, v_dep from private.hr_main_place(v_me) w;
  v_team := (private.hr_settings_of(p_org)).thanks_seen_by = 'team';
  return jsonb_build_object('team_sees', v_team,
    'mine', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'from', t.from_name, 'words', t.words, 'on', t.sent_on, 'team', t.team and v_team, 'hidden', t.hidden) order by t.sent_on desc, t.id), '[]')
             from (select * from private.hr_thanks z where z.membership_id = v_me order by z.sent_on desc, z.id limit 50) t),
    'team', case when not v_team or v_loc is null then '[]'::jsonb else (
      select coalesce(jsonb_agg(jsonb_build_object('from', t.from_name, 'to', t.name, 'words', t.words, 'on', t.sent_on) order by t.sent_on desc, t.id), '[]')
      from (select z.id, z.from_name, z.words, z.sent_on, private.person_name(p.preferred_name, p.full_name) as name
            from private.hr_thanks z join public.memberships m on m.id = z.membership_id and m.status = 'active' and m.deleted_at is null
            join public.profiles p on p.id = m.user_id cross join lateral private.hr_main_place(m.id) w
            where z.organisation_id = p_org and z.team and not z.hidden and z.membership_id <> v_me and z.sent_on > private.org_today(p_org) - 28
              and w.location_id = v_loc and w.department_id is not distinct from v_dep
            order by z.sent_on desc, z.id limit 20) t) end,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by lower(x.name), x.id), '[]')
               from (select m.id, private.person_name(p.preferred_name, p.full_name) as name from public.memberships m join public.profiles p on p.id = m.user_id
                     where m.organisation_id = p_org and m.id <> v_me and m.status = 'active' and m.deleted_at is null and private.covers_person(m.id)) x));
end;
$$;

-- p_do: hide, show or delete. The person thanked only.
create function public.hr_change_thanks(p_id uuid, p_do text)
returns void
language plpgsql security definer set search_path = '' as $$
declare t private.hr_thanks;
begin
  select * into t from private.hr_thanks where id = p_id;
  if t.id is null or private.my_membership(t.organisation_id) is distinct from t.membership_id or not private.module_member(t.organisation_id, 'hr_pay') then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  if p_do = 'delete' then delete from private.hr_thanks where id = t.id;
  elsif p_do in ('hide', 'show') then update private.hr_thanks set hidden = p_do = 'hide' where id = t.id;
  else raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
end;
$$;

-- p_payload: title, on, at, place, details, location_id (empty: the whole business).
create function public.hr_post_activity(p_org uuid, p_payload jsonb, p_client_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_loc uuid := private.try_uuid(p_payload ->> 'location_id'); v_on date; v_at time; v_today date := private.org_today(p_org);
begin
  if p_org is null or not private.can_reach_hr_place(p_org, v_loc, p_payload ->> 'location_id' is null) then raise exception 'You cannot do this.' using errcode = '42501'; end if;
  if not private.hr_listening_on(p_org, 'activities') then raise exception 'This is off.' using errcode = 'P0001'; end if;
  begin v_on := (p_payload ->> 'on')::date; v_at := nullif(p_payload ->> 'at', '')::time;
  exception when others then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end;
  if p_client_id is null or char_length(btrim(coalesce(p_payload ->> 'title', ''))) not between 2 and 80 or char_length(btrim(p_payload ->> 'place')) not in (0) and char_length(btrim(p_payload ->> 'place')) not between 2 and 120
     or char_length(btrim(p_payload ->> 'details')) not in (0) and char_length(btrim(p_payload ->> 'details')) not between 2 and 500 then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if v_on is null or v_on not between v_today and v_today + 365 then raise exception 'Choose a day in the next 12 months.' using errcode = 'P0001'; end if;
  insert into private.hr_activities (id, organisation_id, location_id, whole, title, happens_on, happens_at, place, details)
  values (p_client_id, p_org, v_loc, v_loc is null, btrim(p_payload ->> 'title'), v_on, v_at, nullif(btrim(p_payload ->> 'place'), ''), nullif(btrim(p_payload ->> 'details'), ''))
  on conflict (id) do nothing;
  if found then perform private.hr_log(p_org, null, 'post_activity', null); end if;
end;
$$;

create function private.hr_my_activity(a private.hr_activities)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(a.id is not null and private.module_member(a.organisation_id, 'hr_pay') and (a.whole or private.can_access_location(a.organisation_id, a.location_id)), false);
$$;

create function public.hr_activities(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org);
begin
  perform private.require_listening(p_org, 'activities');
  return jsonb_build_object('coming', (
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'on', a.happens_on, 'at', to_char(a.happens_at, 'HH24:MI'), 'place', a.place, 'details', a.details,
        'property', (select l.name from public.locations l where l.id = a.location_id), 'cancelled', a.cancelled, 'count', c.n, 'in', c.me,
        'names', case when c.me then c.names else '[]'::jsonb end, 'can_cancel', not a.cancelled and private.can_reach_hr_place(p_org, a.location_id, a.whole))
      order by a.happens_on, a.happens_at nulls first, a.id), '[]')
    from private.hr_activities a
    cross join lateral (select count(*) as n, coalesce(bool_or(x.membership_id = v_me), false) as me,
                          coalesce(jsonb_agg(private.person_name(p.preferred_name, p.full_name) order by lower(private.person_name(p.preferred_name, p.full_name))), '[]') as names
                        from private.hr_activity_coming x join public.memberships m on m.id = x.membership_id and m.status = 'active' and m.deleted_at is null
                        join public.profiles p on p.id = m.user_id where x.activity_id = a.id) c
    where a.organisation_id = p_org and a.happens_on >= private.org_today(p_org) and private.hr_my_activity(a)));
end;
$$;

create function public.hr_join_activity(p_id uuid, p_in boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_activities; v_me uuid;
begin
  select * into a from private.hr_activities where id = p_id;
  if not private.hr_my_activity(a) then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  perform private.require_listening(a.organisation_id, 'activities');
  if a.cancelled or a.happens_on < private.org_today(a.organisation_id) then raise exception 'This activity is cancelled or over.' using errcode = 'P0001'; end if;
  v_me := private.my_membership(a.organisation_id);
  if p_in then insert into private.hr_activity_coming (activity_id, membership_id, organisation_id) values (a.id, v_me, a.organisation_id) on conflict do nothing;
  else delete from private.hr_activity_coming where activity_id = a.id and membership_id = v_me; end if;
end;
$$;

-- People coming are told.
create function public.hr_cancel_activity(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_activities;
begin
  select * into a from private.hr_activities where id = p_id for update;
  if a.id is null or not private.can_reach_hr_place(a.organisation_id, a.location_id, a.whole) then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  if a.cancelled then return; end if;
  update private.hr_activities set cancelled = true where id = a.id;
  perform private.hr_log(a.organisation_id, null, 'cancel_activity', null);
  perform private.notify(a.organisation_id, m.user_id, 'hr.activity', 'An activity is cancelled', 'Open it in Taventra Hub to see which one.', '/me/for-me')
  from private.hr_activity_coming c join public.memberships m on m.id = c.membership_id and m.status = 'active' where c.activity_id = a.id;
end;
$$;

-- Nobody is recorded as having read this: stable, no log, no count.
create function public.hr_well_being(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_hr_member(p_org);
  return jsonb_build_object('on', private.hr_listening_on(p_org, 'well_being'), 'help_lines', (private.hr_settings_of(p_org)).help_lines, 'speak_up', private.hr_part_on(p_org, 'speak_up'));
end;
$$;

-- Every night: who came goes 28 days after an activity, the activity and thank-yous after a year.
create function private.hr_listening_night(p_today date default null)
returns void
language sql security definer set search_path = '' as $$
  delete from private.hr_activity_coming c using private.hr_activities a where a.id = c.activity_id and a.happens_on < coalesce(p_today, private.org_today(a.organisation_id)) - 28;
  delete from private.hr_activities a where a.happens_on < coalesce(p_today, private.org_today(a.organisation_id)) - 365;
  delete from private.hr_thanks t where t.sent_on < coalesce(p_today, private.org_today(t.organisation_id)) - 365;
$$;

revoke all on function private.hr_listening_on(uuid, text), private.require_hr_member(uuid), private.require_listening(uuid, text), private.hr_main_place(uuid), private.hr_my_activity(private.hr_activities), private.hr_listening_night(date) from public, anon, authenticated;
revoke all on function public.hr_listening(uuid), public.hr_save_listening(uuid, jsonb), public.hr_listening_mine(uuid), public.hr_send_thanks(uuid, uuid, text, uuid), public.hr_thanks(uuid), public.hr_change_thanks(uuid, text),
  public.hr_post_activity(uuid, jsonb, uuid), public.hr_activities(uuid), public.hr_join_activity(uuid, boolean), public.hr_cancel_activity(uuid), public.hr_well_being(uuid) from public, anon;
grant execute on function public.hr_listening(uuid), public.hr_save_listening(uuid, jsonb), public.hr_listening_mine(uuid), public.hr_send_thanks(uuid, uuid, text, uuid), public.hr_thanks(uuid), public.hr_change_thanks(uuid, text),
  public.hr_post_activity(uuid, jsonb, uuid), public.hr_activities(uuid), public.hr_join_activity(uuid, boolean), public.hr_cancel_activity(uuid), public.hr_well_being(uuid) to authenticated;

select cron.schedule('hr-listening-night', '26 5 * * *', 'select private.hr_listening_night()');
