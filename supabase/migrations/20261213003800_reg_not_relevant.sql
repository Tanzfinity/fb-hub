-- Regulatory Intelligence: a rejected item no longer reads "awaiting verification".
-- Rejecting a version marks a feed item 'not_relevant' (kept for the record, hidden from businesses'
-- dashboard cards and Updates), returns a Library item to 'analysed' (its next version is reviewed
-- again) and leaves a verified item verified (its verified facts still stand). A new version of a
-- not_relevant item is reviewed again as before (reg_record_version sets awaiting_verification).

alter table public.reg_items drop constraint reg_items_status_check;
alter table public.reg_items add constraint reg_items_status_check
  check (status in ('detected', 'retrieved', 'analysed', 'awaiting_verification', 'verified', 'not_relevant',
                    'superseded', 'withdrawn'));

create or replace function public.reg_admin_verify(p_version uuid, p_decision text, p_facts jsonb, p_notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item uuid;
  v_facts jsonb := coalesce(p_facts, '{}') - 'title' - 'text';
begin
  perform private.check_reg_admin();
  if p_decision is null or p_decision not in ('verified', 'rejected', 'needs_more') then
    raise exception 'invalid_decision' using errcode = 'P0001';
  end if;
  if p_notes is not null and char_length(p_notes) > 4000 then
    raise exception 'invalid_notes' using errcode = 'P0001';
  end if;
  select item_id into v_item from public.reg_item_versions where id = p_version;
  if v_item is null then
    raise exception 'version_not_found' using errcode = 'P0001';
  end if;
  insert into public.reg_verifications (version_id, verifier, decision, facts, notes)
  values (p_version, (select auth.uid()), p_decision, v_facts, nullif(btrim(coalesce(p_notes, '')), ''));
  if p_decision = 'verified' then
    perform private.reg_apply_facts(v_item, v_facts);
    update public.reg_items set status = 'verified', updated_at = now()
    where id = v_item and status not in ('superseded', 'withdrawn');
  elsif p_decision = 'needs_more' then
    update public.reg_items set status = 'awaiting_verification', updated_at = now()
    where id = v_item and status not in ('verified', 'superseded', 'withdrawn');
  else
    update public.reg_items set status = case when in_library then 'analysed' else 'not_relevant' end,
                                updated_at = now()
    where id = v_item and status not in ('verified', 'superseded', 'withdrawn');
  end if;
  insert into public.reg_events (item_id, version_id, kind, actor, detail)
  values (v_item, p_version, p_decision, (select auth.uid()), jsonb_build_object('facts', v_facts));
end;
$$;
revoke all on function public.reg_admin_verify(uuid, text, jsonb, text) from public, anon;
grant execute on function public.reg_admin_verify(uuid, text, jsonb, text) to authenticated;

-- The Feed's 11 cards, as before, without items a platform admin found not relevant.
create or replace function public.reg_dashboard()
returns table (category text, item_id uuid, title text, authority text, doc_type text, status text,
               published_at timestamptz, first_seen_at timestamptz, latest_version_at timestamptz,
               version_count integer, canonical_url text, jurisdictions text[])
language sql
stable
security invoker
set search_path = ''
as $$
  with recent as (
    select i.*, v.latest_at, v.n
    from public.reg_items i
    cross join lateral (select max(iv.retrieved_at) as latest_at, count(*)::integer as n
                        from public.reg_item_versions iv where iv.item_id = i.id) v
    where i.current_version_id is not null
      and i.status <> 'not_relevant'
      and greatest(i.first_seen_at, v.latest_at) >= now() - interval '90 days'
  ), ranked as (
    select c.category, r.*, row_number() over (partition by c.category
                                               order by greatest(r.first_seen_at, r.latest_at) desc, r.id) as rn
    from recent r cross join lateral unnest(r.categories) as c(category)
  )
  select category, id, title, authority, doc_type, status, published_at, first_seen_at, latest_at, n,
         canonical_url, jurisdictions
  from ranked where rn <= 3;
$$;
revoke all on function public.reg_dashboard() from public, anon;
grant execute on function public.reg_dashboard() to authenticated;

-- Items already rejected (their current version's latest decision is 'rejected').
update public.reg_items i
set status = case when i.in_library then 'analysed' else 'not_relevant' end, updated_at = now()
where i.status = 'awaiting_verification'
  and (select v.decision from public.reg_verifications v
       where v.version_id = i.current_version_id order by v.created_at desc limit 1) = 'rejected';
