-- Taventra Hub · Finance Part 4, money review 4: a credit that comes in part.
-- A credit note for less than what was asked could not be joined. Added without joining it, it took goods off the cost that were never in it, and
-- the whole amount was still chased. Now the note closes as much as it is for, the oldest first, and the rest stays asked for.
--  * One credit that was asked for can become several rows: at most one of a line is open.
--  * A note that lets go gives its part back to the open row.
--  * What never came is taken from the credits of a line in their order, together at most once.
-- Test: supabase/tests/fin_bill_money_test.sql

alter table private.fin_credits_asked drop constraint fin_credits_asked_line_id_part_key;
create unique index fin_credits_asked_open_once on private.fin_credits_asked (line_id, part) where credit_bill_id is null and dropped_in is null;
create index fin_credits_asked_line_idx on private.fin_credits_asked (line_id);

create or replace function private.fin_credit_never(b private.fin_bills)
returns bigint
language sql stable security definer set search_path = '' as $$
  select case when b.is_credit then coalesce((
    select sum(greatest(0, least(a.pence, c.missing_pence - e.pence))) from private.fin_credits_asked a join private.fin_bill_lines l on l.id = a.line_id
    cross join lateral private.fin_counted_lines(b.organisation_id, b.location_id, array[l.bill_id]) c
    cross join lateral (select coalesce(sum(x.pence), 0) as pence from private.fin_credits_asked x
                        where x.line_id = a.line_id and x.part = 'short' and x.credit_bill_id is not null and (x.created_at, x.id) < (a.created_at, a.id)) e
    where a.credit_bill_id = b.id and a.part = 'short' and c.line_id = l.id), 0)::bigint else 0 end;
$$;

-- A credit note lets go of the credits that it closed, except these.
create function private.fin_free_credits(p_credit uuid, p_keep uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.fin_credits_asked; v_open uuid;
begin
  for a in select * from private.fin_credits_asked x where x.credit_bill_id = p_credit and x.id <> all (p_keep) order by x.id for update loop
    update private.fin_credits_asked x set pence = x.pence + a.pence, asked_on = least(x.asked_on, a.asked_on)
    where x.line_id = a.line_id and x.part = a.part and x.credit_bill_id is null and x.dropped_in is null returning x.id into v_open;
    if v_open is null then
      update private.fin_credits_asked x set credit_bill_id = null where x.id = a.id;
    else
      delete from private.fin_credits_asked x where x.id = a.id;
      perform private.fin_ask_approval(p_credit);
    end if;
  end loop;
end;
$$;
revoke all on function private.fin_free_credits(uuid, uuid[]) from public, anon, authenticated;

do $mig$
declare d text; o text; n text; v_missing constant text := ' is not the expected version; nothing changed.';
begin
  d := pg_get_functiondef('private.fin_put_credits(private.fin_bills,jsonb)'::regprocedure);
  o := '  update private.fin_credits_asked a set credit_bill_id = null where a.credit_bill_id = b.id and a.id <> all (v_ids);';
  if position(o in d) = 0 then raise exception 'fin_put_credits%', v_missing; end if;
  d := replace(d, o, '  perform private.fin_free_credits(b.id, v_ids);');
  o := '  if v_sum > b.net_pence then';
  if position(o in d) = 0 or position('declare v_ids uuid[]; v_sum numeric; v_n integer; x record;' in d) = 0 then raise exception 'fin_put_credits%', v_missing; end if;
  -- every credit that is chosen gets some of it
  d := replace(d, o, '  if v_sum - (select a.pence from private.fin_credits_asked a where a.id = any (v_ids) order by a.asked_on desc, a.created_at desc, a.id desc limit 1) >= b.net_pence then');
  d := replace(d, 'v_n integer; x record;', 'v_n integer; x private.fin_credits_asked; v_left bigint := b.net_pence;');
  o := '  update private.fin_credits_asked a set credit_bill_id = b.id where a.id = any (v_ids);';
  if position(o in d) = 0 then raise exception 'fin_put_credits%', v_missing; end if;
  d := replace(d, o, '  for x in select * from private.fin_credits_asked a where a.id = any (v_ids) order by a.asked_on, a.created_at, a.id loop
    update private.fin_credits_asked a set credit_bill_id = b.id, pence = least(x.pence, v_left) where a.id = x.id;
    if x.pence > v_left then
      -- the rest is still asked for
      insert into private.fin_credits_asked (organisation_id, bill_id, line_id, part, pence, asked_on, asked_by, created_at)
      values (x.organisation_id, x.bill_id, x.line_id, x.part, x.pence - v_left, x.asked_on, x.asked_by, clock_timestamp())
      on conflict (line_id, part) where credit_bill_id is null and dropped_in is null do update set pence = private.fin_credits_asked.pence + excluded.pence;
    end if;
    v_left := v_left - least(x.pence, v_left);
  end loop;');
  execute d;

  d := pg_get_functiondef('public.fin_void_bill(uuid,uuid,text)'::regprocedure);
  o := '    update private.fin_credits_asked a set credit_bill_id = null where a.credit_bill_id = p_id;';
  if position(o in d) = 0 then raise exception 'fin_void_bill%', v_missing; end if;
  execute replace(d, o, '    perform private.fin_free_credits(p_id, ''{}'');');

  d := pg_get_functiondef('public.fin_decide_line(uuid,uuid,text,uuid,text,text,text,boolean)'::regprocedure);
  o := '  select * into a from private.fin_credits_asked q where q.line_id = p_line and q.part = p_part;
  if a.credit_bill_id is not null then raise exception ''The credit note for this is in already.'' using errcode = ''22023''; end if;';
  if position(o in d) = 0 then raise exception 'fin_decide_line%', v_missing; end if;
  d := replace(d, o, '  -- what is open, or else what nobody asks for any more; what came in, in part, is done
  select * into a from private.fin_credits_asked q where q.line_id = p_line and q.part = p_part and q.credit_bill_id is null order by q.dropped_in is not null, q.created_at desc, q.id limit 1;
  v_pence := v_pence - coalesce((select sum(q.pence) from private.fin_credits_asked q where q.line_id = p_line and q.part = p_part and q.id is distinct from a.id), 0);
  if v_pence <= 0 then raise exception ''The credit note for this is in already.'' using errcode = ''22023''; end if;');
  o := '    insert into private.fin_credits_asked as q (organisation_id, bill_id, line_id, part, pence, asked_on, asked_by) values (p_org, b.id, p_line, p_part, v_pence, private.org_today(p_org), (select auth.uid()))
    on conflict (line_id, part) do update set pence = excluded.pence, asked_on = case when q.dropped_in is null then q.asked_on else excluded.asked_on end, asked_by = excluded.asked_by, dropped_reason = null, dropped_in = null, dropped_by = null;';
  if position(o in d) = 0 then raise exception 'fin_decide_line%', v_missing; end if;
  d := replace(d, o, '    update private.fin_credits_asked q set pence = v_pence, asked_on = case when q.dropped_in is null then q.asked_on else private.org_today(p_org) end, asked_by = (select auth.uid()), dropped_reason = null, dropped_in = null, dropped_by = null where q.id = a.id;
    if a.id is null then insert into private.fin_credits_asked (organisation_id, bill_id, line_id, part, pence, asked_on, asked_by) values (p_org, b.id, p_line, p_part, v_pence, private.org_today(p_org), (select auth.uid())); end if;');
  o := '    insert into private.fin_credits_asked (organisation_id, bill_id, line_id, part, pence, asked_on, asked_by, dropped_reason, dropped_in, dropped_by)
    values (p_org, b.id, p_line, p_part, v_pence, private.org_today(p_org), (select auth.uid()), v_reason, v_in, (select auth.uid()))
    on conflict (line_id, part) do update set dropped_reason = excluded.dropped_reason, dropped_in = excluded.dropped_in, dropped_by = excluded.dropped_by;';
  if position(o in d) = 0 then raise exception 'fin_decide_line%', v_missing; end if;
  execute replace(d, o, '    update private.fin_credits_asked q set pence = v_pence, dropped_reason = v_reason, dropped_in = v_in, dropped_by = (select auth.uid()) where q.id = a.id;
    if a.id is null then
      insert into private.fin_credits_asked (organisation_id, bill_id, line_id, part, pence, asked_on, asked_by, dropped_reason, dropped_in, dropped_by)
      values (p_org, b.id, p_line, p_part, v_pence, private.org_today(p_org), (select auth.uid()), v_reason, v_in, (select auth.uid()));
    end if;');
end
$mig$;
