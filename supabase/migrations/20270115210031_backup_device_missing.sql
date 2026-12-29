-- Taventra Hub · Owners are asked for a second authenticator (walk S11). Someone with one device who
-- loses it cannot sign in at all until Taventra has removed it, so an owner's Home says so until there
-- are two. True only for the signed-in person themselves, with full owner access here and one device.
create function public.backup_device_missing(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_full_owner_access(p_org)
    and (select count(*) = 1 from auth.mfa_factors f
         where f.user_id = (select auth.uid()) and f.factor_type = 'totp' and f.status = 'verified');
$$;
revoke all on function public.backup_device_missing(uuid) from public, anon;
grant execute on function public.backup_device_missing(uuid) to authenticated;
