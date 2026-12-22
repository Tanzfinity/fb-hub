-- Taventra Hub · Roll back of the fix release: 20261223260000 (tablet PIN attempts), 20261223260010
-- (save_rota_template) and 20261223260020 (spec sheet and supplier document uploads).
-- Put the previous app version back FIRST: the new one calls save_rota_template().
-- No table or data changes; saved templates and uploaded files stay. Afterwards PIN bursts can pass
-- the pause again, and every spec sheet and supplier document upload is refused again.

begin;

drop function if exists public.save_rota_template(uuid, uuid, date, text);

create or replace function private.kiosk_member(p_settings public.clock_settings, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid;
  v_failed int;
begin
  if p_settings.kiosk_locked_until is not null and p_settings.kiosk_locked_until > now() then
    return jsonb_build_object('error', 'locked',
      'retry_in', ceil(extract(epoch from p_settings.kiosk_locked_until - now()))::int);
  end if;
  if coalesce(p_pin, '') ~ '^\d{4}$' then
    select c.membership_id into v_member from public.clock_pins c
    where c.organisation_id = p_settings.organisation_id
      and c.pin_lookup = private.clock_pin_lookup(p_settings.organisation_id, p_pin);
  end if;
  if v_member is null then
    update public.clock_settings
      set kiosk_failed = case when kiosk_failed + 1 >= 5 then 0 else kiosk_failed + 1 end,
          kiosk_locked_until = case when kiosk_failed + 1 >= 5 then now() + interval '2 minutes' else kiosk_locked_until end
      where location_id = p_settings.location_id
      returning kiosk_failed into v_failed;
    if v_failed = 0 then
      return jsonb_build_object('error', 'locked', 'retry_in', 120);
    end if;
    return jsonb_build_object('error', 'wrong_pin');
  end if;
  if p_settings.kiosk_failed <> 0 then
    update public.clock_settings set kiosk_failed = 0 where location_id = p_settings.location_id;
  end if;
  if not exists (select 1 from public.memberships m where m.id = v_member and m.status = 'active')
     or not private.member_at_location(v_member, p_settings.location_id)
     or not exists (select 1 from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id
                    where m.id = v_member and rp.permission_key = 'time.clock') then
    return jsonb_build_object('error', 'not_here');
  end if;
  return jsonb_build_object('membership_id', v_member);
end;
$$;

drop policy if exists "Allergen managers can upload spec sheets" on storage.objects;
create policy "Allergen managers can upload spec sheets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'allergen-specs'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'allergens')
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'allergens.manage')
    and exists (select 1 from public.allergen_ingredients i
                where i.id = private.try_uuid((storage.foldername(name))[2])
                  and i.organisation_id = private.try_uuid((storage.foldername(name))[1]))
  );

drop policy if exists "Food safety managers can upload supplier documents" on storage.objects;
create policy "Food safety managers can upload supplier documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'supplier-docs'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('food_safety.manage')), false)
    and exists (select 1 from public.suppliers s
                where s.id = private.try_uuid((storage.foldername(name))[2])
                  and s.organisation_id = private.try_uuid((storage.foldername(name))[1]))
  );

commit;
