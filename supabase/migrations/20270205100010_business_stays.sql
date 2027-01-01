-- Taventra Hub · A real business, its properties and its people are never deleted by accident (data safety plan, stage 1).
-- 337 tables go with a business and 124 with a property, so one wrong line in a server function or a migration could take years of records.
-- People using the app could never do it: they have no right to delete these rows. This stops our own code, and the service role.
-- What may still go: demos; a deleted person whose kept-until date has passed (private.purge_deleted_members); rows made in the same transaction.
-- Departments have the same rule: shifts and stations go with one.
-- A business that leaves is closed on purpose in a migration of its own, until the closing steps of stage 4 exist.
-- No change for the app's users. Roll back: docs/rollback/2027-02-05-business-stays.sql

create function private.business_stays() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.created_at = now() or old.is_demo and not exists (select 1 from private.demos d where d.organisation_id = old.id and d.bought_at is not null) then
    return old;
  end if;
  raise exception '"%" is a real business, so it can''t be deleted. Nothing was changed.', old.name
    using errcode = 'P0001', hint = 'See docs/SECURITY.md, "Nothing is deleted by accident".';
end $$;

-- Deleting a business deletes these rows after the business itself has gone: then there is no business to find, and they may go too.
create function private.property_or_person_stays() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.created_at = now() or not exists (select 1 from public.organisations o where o.id = old.organisation_id and not o.is_demo) then
    return old;
  end if;
  if tg_table_name = 'memberships' and exists (select 1 from public.deleted_members d
      where d.membership_id = old.id and d.restored_at is null and d.retain_until <= (now() at time zone 'Europe/London')::date)
     and not exists (select 1 from private.hr_holds h where h.membership_id = old.id and h.released_at is null) then
    return old;
  end if;
  raise exception 'A % of a real business can''t be deleted: its records would go with it. Archive it instead. Nothing was changed.',
    case tg_table_name when 'locations' then 'property' when 'departments' then 'department' else 'person' end
    using errcode = 'P0001', hint = 'See docs/SECURITY.md, "Nothing is deleted by accident".';
end $$;

create function private.never_emptied() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'The table % is never emptied. Nothing was changed.', tg_table_name using errcode = 'P0001';
end $$;

-- An ended demo is deleted at night, so a real business must never be marked as one. Only the transaction that makes a business may do it.
create function private.real_stays_real() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.created_at = now() then return new; end if;
  raise exception '"%" is a real business, so it can''t become a demo.', old.name using errcode = 'P0001';
end $$;

-- The two columns that the rules above read can't be changed on a real business's rows: that would be a way round them.
create function private.same_business() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.created_at = now() or new.created_at is not distinct from old.created_at and to_jsonb(new) ->> 'organisation_id' is not distinct from to_jsonb(old) ->> 'organisation_id' then
    return new;
  end if;
  if not exists (select 1 from public.organisations o where o.id = coalesce((to_jsonb(old) ->> 'organisation_id')::uuid, old.id) and not o.is_demo) then return new; end if;
  raise exception 'A row of a real business keeps its business and the day it was made. Nothing was changed.' using errcode = 'P0001';
end $$;

revoke all on function private.same_business(), private.business_stays(), private.property_or_person_stays(), private.never_emptied(), private.real_stays_real() from public, anon, authenticated;

create trigger a_business_stays before delete on public.organisations for each row execute function private.business_stays();
create trigger a_property_stays before delete on public.locations for each row execute function private.property_or_person_stays();
create trigger a_person_stays before delete on public.memberships for each row execute function private.property_or_person_stays();
create trigger a_department_stays before delete on public.departments for each row execute function private.property_or_person_stays();
create trigger a_same_business before update of created_at on public.organisations for each row execute function private.same_business();
create trigger a_same_business before update of created_at, organisation_id on public.locations for each row execute function private.same_business();
create trigger a_same_business before update of created_at, organisation_id on public.departments for each row execute function private.same_business();
create trigger a_same_business before update of created_at, organisation_id on public.memberships for each row execute function private.same_business();
create trigger a_never_emptied before truncate on public.organisations for each statement execute function private.never_emptied();
create trigger a_never_emptied before truncate on public.locations for each statement execute function private.never_emptied();
create trigger a_never_emptied before truncate on public.departments for each statement execute function private.never_emptied();
create trigger a_never_emptied before truncate on public.memberships for each statement execute function private.never_emptied();
-- beside bought_is_for_good, which comes later in the alphabet and keeps its own message for a demo that was bought in this transaction
create trigger real_stays_real before update of is_demo on public.organisations for each row
  when (new.is_demo and not old.is_demo) execute function private.real_stays_real();

-- Rooms and guests a day, without names. Deleted after 400 days until now, although Finance counts a month again from them and compares years.
create or replace function private.pms_purge() returns void
language sql security definer set search_path = '' as $$
  delete from private.pms_sync_log where ran_at < now() - interval '30 days';
  delete from private.pms_sync_jobs where queued_at < now() - interval '2 days';
$$;
