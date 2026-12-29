-- Taventra Hub · The job page (plan "HR: the 7 pillars", task 16): one public page a business, with its open vacancies.
--
--  * Text, questions and the switch live in private.hr_settings.job_page, as HR set-up saves them (hr_save_setup decides who may).
--    private.hr_job_pages holds the rest: the page's name, the phone number, the privacy notice and the limit a day.
--  * private.hr_job_org() is the one door: page on, DPIA recorded, business open, module on, and either a demo business or
--    private.app_settings 'jobs_public' = 'on'. The setting is not there: no real business has a public page until Taventra says so.
--  * job_public_page() gives null for "off", "unknown" and "not yet": a visitor cannot tell which. No staff name, reason, who is being
--    replaced, note or number of applicants; pay only where the business chose to show it.
--  * A page's name stays with the first business that used it (private.hr_job_names), so an old link never leads to another employer.
-- Test: supabase/tests/hr_apply_test.sql.
create table private.hr_job_names (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  organisation_id uuid references public.organisations (id) on delete set null
);
create index hr_job_names_org_idx on private.hr_job_names (organisation_id);
create table private.hr_job_pages (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  slug text not null unique references private.hr_job_names (slug),
  phone text not null check (phone ~ '^[0-9+() ]{5,30}$'),
  privacy_url text not null check (privacy_url ~ '^https://[^[:space:]/?#@<>"]+\.[^[:space:]@<>"]+$' and char_length(privacy_url) <= 300),
  daily_limit integer not null default 40 check (daily_limit between 1 and 200)
);
alter table private.hr_job_names enable row level security;
alter table private.hr_job_pages enable row level security;
revoke all on private.hr_job_names, private.hr_job_pages from public, anon, authenticated, service_role;

create function private.hr_job_org(p_slug text)
returns uuid
language sql stable security definer set search_path = '' as $$
  select o.id from private.hr_job_pages j
  join public.organisations o on o.id = j.organisation_id and o.archived_at is null and o.suspended_at is null
  where j.slug = p_slug and private.hr_part_on(o.id, 'job_page')
    and (o.is_demo or exists (select 1 from private.app_settings a where a.key = 'jobs_public' and a.value = 'on'));
$$;

create function public.job_public_page(p_slug text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('business', o.name, 'text', s.job_page ->> 'text', 'questions', s.job_page -> 'questions', 'phone', j.phone, 'privacy_url', j.privacy_url,
    'months', private.hr_keep_months(o.id, 'applicants'), 'demo', o.is_demo,
    'vacancies', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'job', p.name, 'place', l.name, 'places', v.places, 'hours', v.hours, 'about', v.about,
          'pay_from_pence', case when v.show_pay then v.pay_from_pence end, 'pay_to_pence', case when v.show_pay then v.pay_to_pence end, 'pay_per', case when v.show_pay then v.pay_per end)
          order by v.opened_on desc, lower(p.name), v.id), '[]')
        from private.hr_vacancies v join public.job_positions p on p.id = v.position_id join public.locations l on l.id = v.location_id and l.archived_at is null
        where v.organisation_id = o.id and v.state = 'open' and v.on_page))
  from public.organisations o
  join private.hr_job_pages j on j.organisation_id = o.id
  cross join lateral private.hr_settings_of(o.id) s
  where o.id = private.hr_job_org(p_slug);
$$;

create function public.hr_job_page(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s private.hr_settings; j private.hr_job_pages;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') and not private.hr_can(p_org, 'hr.hire') then raise exception 'You cannot see the job page.' using errcode = '42501'; end if;
  s := private.hr_settings_of(p_org);
  select * into j from private.hr_job_pages where organisation_id = p_org;
  return jsonb_build_object('part_on', private.hr_part_on(p_org, 'applicants'), 'version', s.version, 'can_edit', private.hr_can(p_org, 'hr.view') and private.has_permission(p_org, 'locations.access_all'),
    'on', coalesce((s.job_page ->> 'on')::boolean, false), 'open', j.slug is not null and private.hr_job_org(j.slug) is not distinct from p_org, 'text', s.job_page ->> 'text',
    'questions', s.job_page -> 'questions', 'slug', j.slug, 'phone', j.phone, 'privacy_url', j.privacy_url, 'daily_limit', coalesce(j.daily_limit, 40), 'months', private.hr_keep_months(p_org, 'applicants'));
end;
$$;

-- {on, text, questions, slug, phone, privacy_url, daily_limit}. hr_save_setup() asks who may, checks the text and questions, and refuses an old page.
create function public.hr_save_job_page(p_org uuid, p_seen integer, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_on boolean := coalesce(p_payload -> 'on' = 'true'::jsonb, false);
  v_slug text := lower(btrim(coalesce(p_payload ->> 'slug', ''))); v_phone text := btrim(coalesce(p_payload ->> 'phone', '')); v_url text := btrim(coalesce(p_payload ->> 'privacy_url', ''));
  v_limit integer; v_out jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot change the job page.' using errcode = '42501'; end if;
  v_out := public.hr_save_setup(p_org, p_seen, jsonb_build_object('job_page', jsonb_build_object('on', v_on, 'text', coalesce(p_payload -> 'text', '""'),
    'questions', coalesce(p_payload -> 'questions', '[]'), 'pictures', '[]'::jsonb)));
  if not v_on and v_slug = '' and v_phone = '' and v_url = '' then return v_out; end if;
  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$' then raise exception 'The page''s name needs 3 to 48 small letters, numbers and dashes.' using errcode = 'P0001'; end if;
  if v_phone !~ '^[0-9+() ]{5,30}$' then raise exception 'Give a phone number for applicants.' using errcode = 'P0001'; end if;
  if char_length(v_url) > 300 or v_url !~ '^https://[^[:space:]/?#@<>"]+\.[^[:space:]@<>"]+$' then
    raise exception 'Give the address of your privacy notice. It starts with https://' using errcode = 'P0001'; end if;
  if coalesce(p_payload ->> 'daily_limit', '') !~ '^[0-9]{1,3}$' or (p_payload ->> 'daily_limit')::integer not between 1 and 200 then
    raise exception 'Choose 1 to 200 applications a day.' using errcode = 'P0001'; end if;
  v_limit := (p_payload ->> 'daily_limit')::integer;
  insert into private.hr_job_names (slug, organisation_id) values (v_slug, p_org) on conflict do nothing;
  if not exists (select 1 from private.hr_job_names n where n.slug = v_slug and n.organisation_id = p_org) then
    raise exception 'That name is taken. Choose another one.' using errcode = 'P0001'; end if;
  insert into private.hr_job_pages as j (organisation_id, slug, phone, privacy_url, daily_limit) values (p_org, v_slug, v_phone, v_url, v_limit)
  on conflict (organisation_id) do update set slug = excluded.slug, phone = excluded.phone, privacy_url = excluded.privacy_url, daily_limit = excluded.daily_limit;
  return v_out;
end;
$$;

revoke all on function private.hr_job_org(text) from public, anon, authenticated;
revoke all on function public.job_public_page(text) from public;
grant execute on function public.job_public_page(text) to anon, authenticated;
revoke all on function public.hr_job_page(uuid), public.hr_save_job_page(uuid, integer, jsonb) from public, anon;
grant execute on function public.hr_job_page(uuid), public.hr_save_job_page(uuid, integer, jsonb) to authenticated;
