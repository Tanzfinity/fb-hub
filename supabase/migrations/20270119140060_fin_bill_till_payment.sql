-- Taventra Hub · Finance Part 4, money review 6: cash out of a till is recorded whenever its bill stops waiting.
-- The payment was only recorded when somebody approved the bill. When approval was turned off, or the bill was changed to one that needs none,
-- the bill stayed owed although the till had paid it. A payment that somebody undid is not recorded a second time.
-- Test: supabase/tests/fin_bill_money_test.sql

create function private.fin_till_payment(p_bill uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare b private.fin_bills; o record; v_left bigint;
begin
  select * into b from private.fin_bills x where x.id = p_bill;
  select c.day, t.pence into o from private.fin_paid_out t join private.fin_till_counts c on c.id = t.count_id where t.bill_id = b.id order by c.version desc limit 1;
  if b.voided_at is not null or b.approval in ('waiting', 'sent_back') or o.day is null or (private.fin_settings_of(b.organisation_id)).payments_from is null or private.fin_bill_paid(b.id) > 0
     or exists (select 1 from private.fin_bill_payments q where q.bill_id = b.id and q.method = 'cash' and q.paid_on = o.day) then return; end if;
  v_left := least(o.pence, private.fin_bill_left(b));
  if v_left > 0 then
    insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method, recorded_by) values (b.organisation_id, b.id, o.day, v_left, 'cash', b.created_by);
    perform private.fin_audit(b.organisation_id, 'insert', 'fin_bill_payments', b.id, array['paid_on', 'amount_pence', 'method']);
  end if;
end;
$$;
revoke all on function private.fin_till_payment(uuid) from public, anon, authenticated;

do $mig$
declare d text; o text; i integer; j integer; v_missing constant text := ' is not the expected version; nothing changed.';
begin
  d := pg_get_functiondef('public.fin_decide_bill(uuid,uuid,text,text,text)'::regprocedure);
  i := position('      select c.day, t.pence into o from private.fin_paid_out t' in d);
  o := '          perform private.fin_audit(p_org, ''insert'', ''fin_bill_payments'', b.id, array[''paid_on'', ''amount_pence'', ''method'']);
        end if;
      end if;
';
  j := position(o in d);
  if i = 0 or j < i or position('  a record; o record;' in d) = 0 or position('  v_left bigint;' || E'\n' in d) = 0 then raise exception 'fin_decide_bill%', v_missing; end if;
  d := substr(d, 1, i - 1) || '      perform private.fin_till_payment(b.id);' || E'\n' || substr(d, j + length(o));
  execute replace(replace(d, '  a record; o record;', '  a record;'), '  v_left bigint;' || E'\n', '');

  d := pg_get_functiondef('private.fin_ask_approval(uuid)'::regprocedure);
  o := '      perform private.fin_bill_step(b, ''changed'', (select auth.uid()));
    end if;
    return;';
  if position(o in d) = 0 then raise exception 'fin_ask_approval%', v_missing; end if;
  execute replace(d, o, '      perform private.fin_bill_step(b, ''changed'', (select auth.uid()));
      perform private.fin_till_payment(b.id);
    end if;
    return;');

  d := pg_get_functiondef('public.fin_save_bill_setup(uuid,jsonb)'::regprocedure);
  o := '    update private.fin_bills b set approval = ''not_needed'', updated_at = clock_timestamp() where b.organisation_id = p_org and b.approval in (''waiting'', ''sent_back'');';
  if position(o in d) = 0 then raise exception 'fin_save_bill_setup%', v_missing; end if;
  d := replace(d, '  v_fields text[];' || E'\n', '  v_fields text[]; v_waited uuid[];' || E'\n');
  if position('v_waited uuid[]' in d) = 0 then raise exception 'fin_save_bill_setup%', v_missing; end if;
  execute replace(d, o, '    with w as (update private.fin_bills b set approval = ''not_needed'', updated_at = clock_timestamp() where b.organisation_id = p_org and b.approval in (''waiting'', ''sent_back'') returning b.id)
    select array_agg(w.id) into v_waited from w;
    perform private.fin_till_payment(x) from unnest(v_waited) x;');
end
$mig$;
