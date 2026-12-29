-- Taventra Hub · Somebody is told when the app breaks (code audit M7), with no outside service.
-- The server reports each error it meets: which kind of work, which route PATTERN (/app/[orgSlug]/rota),
-- which error (Next.js's digest or a database code), which release, and how many. No person, business,
-- address, message text or typed value is accepted: anything that does not look like a pattern or a
-- code is stored as "unknown". Kept 30 days, shown only in the Taventra Console.
--
-- The server has no secret key, so visitors' requests may call this too. That is why it is so narrow:
-- one row per fault per day, at most 100 faults a day (the rest are counted together), one writer at a
-- time (the others are dropped, never queued) and at most 5 phone notices a day. The owner can close
-- it to the server alone: store the SHA-256 of a random value as the app setting 'fault_report_sha256'
-- and the value itself as FAULT_REPORT_SECRET on the server (docs/ACTIVATION.md).
create table private.app_faults (
  on_day date not null,
  kind text not null check (kind in ('page', 'route', 'action', 'proxy', 'part')),
  route text not null check (char_length(route) between 1 and 200),
  digest text not null check (char_length(digest) between 1 and 64),
  release text not null check (char_length(release) between 1 and 40),
  seen integer not null check (seen > 0),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  noticed boolean not null default false,
  primary key (on_day, kind, route, digest)
);
comment on table private.app_faults is
  'Server errors, one row per fault per London day. No personal data. Written by record_app_fault(), read by admin_faults(), deleted after 30 days.';
alter table private.app_faults enable row level security;
revoke all on private.app_faults from public, anon, authenticated;

create function public.record_app_fault(
  p_kind text, p_route text, p_digest text, p_release text, p_count integer default 1, p_proof text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Europe/London')::date;
  v_kind text := case when p_kind in ('page', 'route', 'action', 'proxy', 'part') then p_kind else 'part' end;
  v_route text := coalesce(p_route, '');
  v_digest text := coalesce(p_digest, '');
  v_release text := case when p_release ~ '^[A-Za-z0-9._-]{1,40}$' then p_release else 'unknown' end;
  v_count integer := least(greatest(coalesce(p_count, 1), 1), 1000);
  v_proof text := (select value from private.app_settings where key = 'fault_report_sha256');
  v_new boolean;
  v_id constant text := '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-|[0-9]{5}';
begin
  if v_proof is not null
     and v_proof is distinct from encode(sha256(convert_to(coalesce(p_proof, ''), 'UTF8')), 'hex') then
    return;
  end if;
  -- a pattern or the name of a part, never an address with somebody's id or number in it
  if v_route !~ '^[A-Za-z0-9 _./:()\[\]@-]{1,200}$' or v_route ~ v_id then v_route := 'unknown'; end if;
  if v_digest !~ '^[A-Za-z0-9_.:;@-]{1,64}$' then v_digest := 'unknown'; end if;

  -- One at a time, and nobody waits: in a storm the count is "at least".
  if not pg_try_advisory_xact_lock(hashtext('app_faults')) then return; end if;

  if not exists (select 1 from private.app_faults f
                 where f.on_day = v_day and f.kind = v_kind and f.route = v_route and f.digest = v_digest) then
    if (select count(*) from private.app_faults f where f.on_day = v_day and f.kind = v_kind and f.route = v_route) >= 20 then
      v_digest := 'others';
    end if;
    if (select count(*) from private.app_faults f where f.on_day = v_day) >= 100 then
      v_kind := 'part'; v_route := 'others'; v_digest := 'others';
    end if;
  end if;
  insert into private.app_faults as f (on_day, kind, route, digest, release, seen)
  values (v_day, v_kind, v_route, v_digest, v_release, v_count)
  on conflict (on_day, kind, route, digest) do update
    set seen = least(f.seen::bigint + v_count, 1000000000)::integer, last_at = clock_timestamp(), release = excluded.release
  returning not f.noticed and f.seen = v_count into v_new;

  if v_new and (select count(*) from private.app_faults f where f.on_day = v_day and f.noticed) < 5 then
    update private.app_faults f set noticed = true
    where f.on_day = v_day and f.kind = v_kind and f.route = v_route and f.digest = v_digest;
    -- A notice belongs to a business: each platform admin gets it in the first one they joined.
    perform private.notify(m.organisation_id, m.user_id, 'platform.fault', 'Part of Taventra stopped working',
      'Where: ' || v_route || '. Open Faults in the Taventra Console to see how often.', null, true)
    from (select distinct on (a.user_id) a.user_id, ms.organisation_id
          from private.platform_admins a
          join public.memberships ms on ms.user_id = a.user_id and ms.status = 'active' and ms.deleted_at is null
          order by a.user_id, ms.created_at, ms.id) m;
  end if;
end;
$$;
comment on function public.record_app_fault(text, text, text, text, integer, text) is
  'The server reports an error it met: route pattern, digest, release and count only. Deliberately callable without signing in; see the migration for its limits.';
revoke all on function public.record_app_fault(text, text, text, text, integer, text) from public;
grant execute on function public.record_app_fault(text, text, text, text, integer, text) to anon, authenticated;

create function public.admin_faults()
returns table (kind text, route text, digest text, release text, seen bigint, days integer, first_at timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  return query
  select f.kind, f.route, f.digest, (array_agg(f.release order by f.last_at desc))[1], sum(f.seen),
         count(*)::integer, min(f.first_at), max(f.last_at)
  from private.app_faults f
  where f.last_at > now() - interval '30 days'
  group by f.kind, f.route, f.digest
  order by max(f.last_at) desc
  limit 200;
end;
$$;
revoke all on function public.admin_faults() from public, anon;
grant execute on function public.admin_faults() to authenticated;

create function private.purge_app_faults() returns void
language sql security definer set search_path = '' as $$
  delete from private.app_faults where last_at < now() - interval '30 days';
$$;
revoke all on function private.purge_app_faults() from public, anon, authenticated;
select cron.schedule('purge-app-faults', '37 4 * * *', 'select private.purge_app_faults()');

-- /api/health asks this: that the database answers, and nothing else.
create function public.health() returns boolean
language sql stable set search_path = '' as $$ select true $$;
comment on function public.health() is 'Always true: /api/health checks that the database answers.';
revoke all on function public.health() from public;
grant execute on function public.health() to anon, authenticated;
