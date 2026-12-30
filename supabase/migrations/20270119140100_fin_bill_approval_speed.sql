-- Taventra Hub · Finance Part 4, money review 10: many waiting bills.
-- For each bill the people who can approve were looked up three times, with every person's modules, properties and limit: 300 waiting bills took
-- 1.6 seconds. They are the same for all bills of a property, so they are looked up once. The rule is in one place, for one bill or for many;
-- fin_bill_approval() asks that. Every answer stays the same.
-- Test: supabase/tests/fin_bill_approval_test.sql

/* Whether this person can approve these bills, and why not. why: cant, over (the limit), author (somebody else does it), photo, alone, yes.
   waits_for: up to three names of people who can approve it: somebody who did not write it, or, when there is nobody else, the one who did. */
create function private.fin_bills_approval(p_org uuid, p_bills uuid[])
returns table (bill_id uuid, why text, pence bigint, together integer, max_pence bigint, authors uuid[], waits_for text[])
language sql stable security definer set search_path = '' as $$
  with me as materialized (
    select (select auth.uid()) as id, coalesce(private.fin_can(p_org, 'finance.approve_bills'), false) as can, (private.fin_bill_settings_of(p_org)).needs_photo as needs_photo
  ), b as materialized (
    select x.id, x.location_id, cardinality(x.pages) as pages, private.fin_bill_authors(x) as authors, coalesce(private.fin_sees_bill(x), false) as seen, t.pence, t.together,
      case when not exists (select 1 from private.fin_lines l where l.key = x.line and l.section = 'below') then x.location_id end as place, coalesce(private.fin_line_figure(x.line) = 'wages', false) as pay
    from private.fin_bills x cross join lateral (select sum(q.pence)::bigint as pence, count(*)::integer as together from private.fin_bill_together(x) q) t
    where x.organisation_id = p_org and x.id = any (p_bills)
  ), mine as materialized (
    select d.location_id, l.allowed, l.max_pence from (select distinct b.location_id from b) d cross join lateral private.fin_bill_limit(p_org, d.location_id, (select me.id from me)) l
  ), who as materialized (
    select d.place, d.pay, u.id, q.max_pence, f.id is not null as named, f.full_name
    from (select distinct b.place, b.pay from b) d
    cross join lateral private.fin_people_who(p_org, d.place, array['finance.approve_bills'] || case when d.pay then array['pay.manage'] else '{}' end) u(id)
    join public.memberships m on m.organisation_id = p_org and m.user_id = u.id
    cross join lateral private.fin_role_limit(m.role_id) q
    left join public.profiles f on f.id = u.id
    where q.allowed
  )
  select b.id,
    case when not l.allowed or not me.can or not b.seen then 'cant'
      when l.max_pence < b.pence then 'over'
      when coalesce(me.id = any (b.authors), false) and w.others then 'author'
      when me.needs_photo and b.pages = 0 then 'photo'
      when coalesce(me.id = any (b.authors), false) then 'alone' else 'yes' end,
    b.pence, b.together, l.max_pence, b.authors,
    array(select n from unnest(case when w.other_names is not null then w.other_names else w.own_names end) with ordinality z(n, i) order by z.i limit 3)
  from b cross join me join mine l on l.location_id is not distinct from b.location_id
  cross join lateral (
    select coalesce(bool_or(p.id <> all (b.authors)), false) as others, array_agg(p.full_name order by p.full_name) filter (where p.named and p.id <> all (b.authors)) as other_names,
      array_agg(p.full_name order by p.full_name) filter (where p.named and p.id = any (b.authors)) as own_names
    from who p where p.place is not distinct from b.place and p.pay = b.pay and (p.max_pence is null or p.max_pence >= b.pence)) w;
$$;
revoke all on function private.fin_bills_approval(uuid, uuid[]) from public, anon, authenticated, service_role;

create or replace function private.fin_bill_approval(b private.fin_bills)
returns table (why text, pence bigint, together integer, max_pence bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query select a.why, a.pence, a.together, a.max_pence from private.fin_bills_approval(b.organisation_id, array[b.id]) a;
end;
$$;

do $mig$
declare d text; v_missing constant text := ' is not the expected version; nothing changed.';
begin
  d := pg_get_functiondef('public.fin_bills_to_approve(uuid,uuid)'::regprocedure);
  if position('from private.fin_bills b cross join lateral private.fin_bill_approval(b) a' in d) = 0 or position('(select auth.uid()) = any (private.fin_bill_authors(b))' in d) = 0
     or position('private.fin_bill_waits_for(b, a.pence)' in d) = 0 then raise exception 'fin_bills_to_approve%', v_missing; end if;
  d := replace(d, 'from private.fin_bills b cross join lateral private.fin_bill_approval(b) a', 'from private.fin_bills b join private.fin_bills_approval(p_org, array(select x.id from private.fin_bills x
      where x.organisation_id = p_org and x.approval in (''waiting'', ''sent_back'') and x.voided_at is null and (p_location is null or x.location_id = p_location))) a on a.bill_id = b.id');
  d := replace(d, '(select auth.uid()) = any (private.fin_bill_authors(b))', '(select auth.uid()) = any (a.authors)');
  execute replace(d, 'private.fin_bill_waits_for(b, a.pence)', 'a.waits_for');

  d := pg_get_functiondef('private.finance_attention(uuid)'::regprocedure);
  if position('from private.fin_bills b cross join lateral private.fin_bill_approval(b) a' in d) = 0 then raise exception 'finance_attention%', v_missing; end if;
  execute replace(d, 'from private.fin_bills b cross join lateral private.fin_bill_approval(b) a', 'from private.fin_bills b join private.fin_bills_approval(p_org, array(select x.id from private.fin_bills x
      where x.organisation_id = p_org and x.approval = ''waiting'' and x.voided_at is null)) a on a.bill_id = b.id');

  d := pg_get_functiondef('private.finance_bills_waiting(uuid)'::regprocedure);
  if position('from private.fin_bills b cross join lateral private.fin_bill_approval(b) a' in d) = 0 then raise exception 'finance_bills_waiting%', v_missing; end if;
  execute replace(d, 'from private.fin_bills b cross join lateral private.fin_bill_approval(b) a', 'from private.fin_bills b join private.fin_bills_approval(p_org, array(select x.id from private.fin_bills x
      where x.organisation_id = p_org and x.approval = ''waiting'' and x.voided_at is null)) a on a.bill_id = b.id');
end
$mig$;
