-- Holiday and unavailability requests v2 (stream L), review fix M4 for unavailability.
-- Unavailability tells the rota about the future, so a one-off period may not start before
-- today (organisation time zone) and a weekly rule may not end before today. A weekly rule may
-- still carry a start date in the past (it is simply in force already). This applies to
-- public.request_unavailability and to direct inserts alike.

create or replace function private.availability_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date;
begin
  new.membership_id := private.my_membership(new.organisation_id);
  if new.membership_id is null then
    raise exception 'You are not a member of this organisation.' using errcode = '42501';
  end if;
  v_today := private.org_today(new.organisation_id);
  if new.weekday is null and new.starts_on < v_today then
    raise exception 'Unavailability cannot start in the past.' using errcode = 'P0001';
  end if;
  if new.weekday is not null and new.ends_on < v_today then
    raise exception 'A weekly rule cannot end in the past.' using errcode = 'P0001';
  end if;
  new.status := case when coalesce((select rs.availability_needs_approval from public.rota_settings rs
                                    where rs.organisation_id = new.organisation_id), false)
                     then 'pending' else 'approved' end;
  new.decided_by := null;
  new.decided_at := null;
  new.decision_note := null;
  new.internal_note := null;
  return new;
end;
$$;
revoke all on function private.availability_before_insert() from public;
