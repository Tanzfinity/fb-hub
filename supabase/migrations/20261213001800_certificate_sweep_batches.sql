-- Taventra Hub · certificate expiry sweep in batches (10/12/2026, follow-up to 20261213001700).
-- The daily sweep updated every due certificate of every business in one statement. It now works
-- through at most p_limit certificates per run (default 500), soonest expiry first, skipping rows
-- another run has locked, and runs every hour, so a large backlog is spread over small
-- transactions instead of one long one. Each certificate is still announced once per expiry date.
-- A partial index on the expiry date keeps the hourly look-up cheap.
-- Tests: supabase/tests/ai_readiness_test.sql (E19, E21, E22, E25).

create index certificates_expiry_due_idx on public.certificates (expires_on)
  where expires_on is not null;

drop function private.certificate_expiry_sweep();

create function private.certificate_expiry_sweep(p_limit integer default 500)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    with due as (
      select c.id
      from public.certificates c
      where c.expires_on is not null
        and c.expires_on between current_date and current_date + 30
        and (c.expiry_event_sent_on is null or c.expiry_event_sent_on < c.expires_on - 30)
      order by c.expires_on, c.id
      limit greatest(coalesce(p_limit, 500), 1)
      for update skip locked
    )
    update public.certificates c set expiry_event_sent_on = current_date
    from due where c.id = due.id
    returning c.id, c.organisation_id, c.membership_id, c.expires_on
  loop
    perform private.emit_business_event(r.organisation_id, 'certificate.expiring', 'certificate', r.id,
      p_payload => jsonb_build_object('certificate_id', r.id, 'expires_on', r.expires_on),
      p_sensitivity => 'personal', p_subject_membership_id => r.membership_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.certificate_expiry_sweep(integer) from public, anon, authenticated;

select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'certificate-expiry-sweep';
select cron.schedule('certificate-expiry-sweep', '23 * * * *', 'select private.certificate_expiry_sweep()');
