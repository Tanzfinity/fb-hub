-- Taventra Hub · Regulatory Intelligence R1: the dashboard reads and the header button's count.
-- Design: docs/superpowers/specs/2026-12-11-regulatory-intelligence-design.md §11.
--
-- reg_badge_count(org): for people with regulatory.assess, the verified items the business has not yet
-- decided on (as reg_awaiting_assessment); for view-only people, verified items for the business's
-- nations confirmed since their last visit (reg_notification_prefs.last_seen_at, else 14 days).
-- Anyone else gets 0, never an error, so the shell can always ask.
-- Tests: supabase/tests/regulatory_test.sql (B1).

create or replace function public.reg_badge_count(p_org uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nations text[];
  v_unknown boolean;
  v_since timestamptz;
  v_count integer;
begin
  if not private.can_reg(p_org, 'regulatory.view') then
    return 0;
  end if;
  if private.has_permission(p_org, 'regulatory.assess') then
    select count(*)::integer into v_count from public.reg_awaiting_assessment(p_org);
    return v_count;
  end if;
  select coalesce(array_agg(distinct l.nation) filter (where l.nation is not null), '{}'),
         count(*) = 0 or bool_or(l.nation is null)
  into v_nations, v_unknown
  from public.locations l
  where l.organisation_id = p_org and l.archived_at is null;
  select coalesce(p.last_seen_at, now() - interval '14 days') into v_since
  from (select 1) one
  left join public.reg_notification_prefs p on p.organisation_id = p_org and p.user_id = (select auth.uid());
  select count(*)::integer into v_count
  from public.reg_items i
  where i.status = 'verified'
    and (v_unknown or cardinality(i.jurisdictions) = 0 or i.jurisdictions && v_nations)
    and exists (select 1 from public.reg_verifications v
                join public.reg_item_versions iv on iv.id = v.version_id
                where iv.item_id = i.id and v.decision = 'verified' and v.created_at > v_since);
  return v_count;
end;
$$;
revoke all on function public.reg_badge_count(uuid) from public, anon;
grant execute on function public.reg_badge_count(uuid) to authenticated;

-- The Feed's 11 cards: up to three items per category first seen or changed in the last 90 days, newest
-- first. Runs as the caller (RLS decides what they read); only fetched items (with a version) are shown.
create or replace function public.reg_dashboard()
returns table (category text, item_id uuid, title text, authority text, doc_type text, status text,
               published_at timestamptz, first_seen_at timestamptz, latest_version_at timestamptz,
               version_count integer, canonical_url text, jurisdictions text[])
language sql
stable
security invoker
set search_path = ''
as $$
  with recent as (
    select i.*, v.latest_at, v.n
    from public.reg_items i
    cross join lateral (select max(iv.retrieved_at) as latest_at, count(*)::integer as n
                        from public.reg_item_versions iv where iv.item_id = i.id) v
    where i.current_version_id is not null
      and greatest(i.first_seen_at, v.latest_at) >= now() - interval '90 days'
  ), ranked as (
    select c.category, r.*, row_number() over (partition by c.category
                                               order by greatest(r.first_seen_at, r.latest_at) desc, r.id) as rn
    from recent r cross join lateral unnest(r.categories) as c(category)
  )
  select category, id, title, authority, doc_type, status, published_at, first_seen_at, latest_at, n,
         canonical_url, jurisdictions
  from ranked where rn <= 3;
$$;
revoke all on function public.reg_dashboard() from public, anon;
grant execute on function public.reg_dashboard() to authenticated;

-- The Library tab: documents in force per category (fetched Library items not superseded or withdrawn).
create or replace function public.reg_library_counts()
returns table (category text, documents integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.category, count(*)::integer
  from public.reg_items i cross join lateral unnest(i.categories) as c(category)
  where i.in_library and i.current_version_id is not null and i.status not in ('superseded', 'withdrawn')
  group by c.category;
$$;
revoke all on function public.reg_library_counts() from public, anon;
grant execute on function public.reg_library_counts() to authenticated;
