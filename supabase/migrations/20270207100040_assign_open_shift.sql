-- Taventra Hub · A manager gives an open shift to one person, in one step.
-- Before: the app filled the shift and then declined everybody who had asked, the person who got it included, and a failure there was ignored.
-- Runs as the person who calls it: the rules on shifts and shift_claims decide, as before.
-- Roll back: docs/rollback/2027-02-07-assign-open-shift.sql
create function public.assign_open_shift(p_org uuid, p_shift uuid, p_membership uuid) returns boolean
language plpgsql set search_path to '' as $function$
declare
  v_claim uuid;
begin
  -- The requests first and then the shift, in the order in which a request is decided.
  perform 1 from public.shift_claims c where c.organisation_id = p_org and c.shift_id = p_shift and c.status = 'pending' order by c.id for update;
  perform 1 from public.shifts s where s.id = p_shift and s.organisation_id = p_org and s.membership_id is null for update;
  if not found then return false; end if; -- taken, gone, or not theirs to fill
  select c.id into v_claim from public.shift_claims c
    where c.organisation_id = p_org and c.shift_id = p_shift and c.membership_id = p_membership and c.status = 'pending';
  if v_claim is not null then
    -- They asked for it: approving fills the shift, tells them and declines the others (shift_claim_after_write).
    update public.shift_claims set status = 'approved' where id = v_claim;
  else
    update public.shifts set membership_id = p_membership where id = p_shift;
    update public.shift_claims set status = 'declined' where organisation_id = p_org and shift_id = p_shift and status = 'pending';
  end if;
  return true;
end;
$function$;
revoke all on function public.assign_open_shift(uuid, uuid, uuid) from public, anon;
grant execute on function public.assign_open_shift(uuid, uuid, uuid) to authenticated, service_role;
