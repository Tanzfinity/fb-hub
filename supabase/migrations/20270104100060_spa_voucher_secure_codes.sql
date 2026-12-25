-- Voucher codes come from the secure generator (security check 25/12/2026, F6). random() can be
-- predicted, and a code is worth money. Same 31 characters and length. A byte of 248 or more is thrown
-- away (248 = 8 x 31), so every character is equally likely.
-- Previous version: 20261222100500_spa_vouchers.
create or replace function public.spa_issue_voucher(p_org uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_location uuid := nullif(p_payload ->> 'location_id', '')::uuid;
  v_kind text := coalesce(p_payload ->> 'kind', '');
  v_value integer;
  v_treat uuid := nullif(p_payload ->> 'treatment_id', '')::uuid;
  v_expires date;
  v_buyer text := nullif(btrim(coalesce(p_payload ->> 'buyer_name', '')), '');
  v_purpose text := coalesce(p_payload ->> 'purpose', 'multi');
  v_balance integer;
  v_code text;
  v_chars constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_id uuid;
  v_byte int;
  i int;
begin
  if not private.spa_voucher_can(p_org, v_location, 'spa.manage')
     or (v_location is not null and not exists (select 1 from public.locations l
                                                where l.id = v_location and l.organisation_id = p_org)) then
    raise exception 'You cannot issue vouchers here.' using errcode = '42501';
  end if;
  if v_kind not in ('value', 'treatment') or v_purpose not in ('single', 'multi') then
    raise exception 'Choose a value or a treatment voucher.' using errcode = '22023';
  end if;
  begin
    v_expires := (p_payload ->> 'expires_on')::date;
    v_value := (p_payload ->> 'value_pence')::integer;
  exception when others then
    raise exception 'Check the value and expiry date.' using errcode = '22023';
  end;
  if v_expires is null or v_expires < (now() at time zone 'Europe/London')::date then
    raise exception 'Give an expiry date that is not in the past.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_buyer, '')) > 80 then
    raise exception 'The buyer''s name is up to 80 characters.' using errcode = '22023';
  end if;
  if v_kind = 'value' then
    if v_value is null or v_value not between 1 and 1000000 then
      raise exception 'Give the voucher value.' using errcode = '22023';
    end if;
    v_treat := null;
    v_balance := v_value;
  else
    select t.price_pence into v_balance from public.spa_treatments t
    where t.id = v_treat and t.organisation_id = p_org and t.archived_at is null
      and (v_location is null or t.location_id = v_location);
    if v_balance is null then
      raise exception 'Choose a treatment for this voucher.' using errcode = '22023';
    end if;
    v_value := null;
  end if;
  loop
    v_code := '';
    for i in 1..8 loop
      loop
        v_byte := get_byte(extensions.gen_random_bytes(1), 0);
        exit when v_byte < 248;
      end loop;
      v_code := v_code || substr(v_chars, 1 + v_byte % 31, 1);
    end loop;
    exit when not exists (select 1 from public.spa_vouchers v where v.organisation_id = p_org and v.code = v_code);
  end loop;
  insert into public.spa_vouchers (organisation_id, location_id, department_id, code, kind, value_pence, treatment_id,
    purpose, expires_on, buyer_name, balance_pence, issued_by)
  values (p_org, v_location,
          (select s.department_id from public.spa_settings s where s.location_id = v_location and s.organisation_id = p_org),
          v_code, v_kind, v_value, v_treat, v_purpose, v_expires, v_buyer, v_balance,
          (select auth.uid()))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$function$;
