-- Taventra Hub · Policy pack and HR audit (plan "HR: the 7 pillars", task 4).
--  * The SOP library can take ready-made texts as ordinary drafts. sop_documents.starter_key remembers which text a document came from,
--    so pressing the button twice adds nothing, not even after the document was renamed or archived. Approval, versions and read
--    lists work as for any other SOP: nothing is ever published here.
--  * Audits get a type "People and HR" (people). Only the lists of allowed types change.
-- Previous au_save_template: 20270115210024 (it takes p_seen); only its list of types is patched.
-- Test: supabase/tests/hr_policy_pack_test.sql.
alter table public.sop_documents add column starter_key text check (starter_key ~ '^[a-z][a-z_]{2,39}$');
create unique index sop_documents_starter_key_idx on public.sop_documents (organisation_id, starter_key) where starter_key is not null;

create function public.sop_add_starters(p_org uuid, p_category text, p_items jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_category uuid; v_doc uuid; x jsonb; n integer := 0;
begin
  if p_org is null or not private.module_member(p_org, 'sop_library') or not private.has_permission(p_org, 'sops.edit') then
    raise exception 'You cannot add SOPs.' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 or char_length(btrim(coalesce(p_category, ''))) not between 2 and 80
     or exists (select 1 from jsonb_array_elements(p_items) i where jsonb_typeof(i) <> 'object' or coalesce(i ->> 'key', '') !~ '^[a-z][a-z_]{2,39}$'
                  or char_length(btrim(coalesce(i ->> 'title', ''))) not between 2 and 160 or char_length(coalesce(i ->> 'body', '')) not between 1 and 50000) then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  for x in select value from jsonb_array_elements(p_items) loop
    insert into public.sop_documents (organisation_id, title, owner_id, starter_key)
    values (p_org, btrim(x ->> 'title'), (select auth.uid()), x ->> 'key')
    on conflict (organisation_id, starter_key) where starter_key is not null do nothing returning id into v_doc;
    continue when v_doc is null;
    if v_category is null then
      insert into public.sop_categories (organisation_id, name)
      select p_org, btrim(p_category) where not exists (
        select 1 from public.sop_categories c where c.organisation_id = p_org and lower(c.name) = lower(btrim(p_category)))
      on conflict do nothing;
      select c.id into v_category from public.sop_categories c where c.organisation_id = p_org and lower(c.name) = lower(btrim(p_category)) order by c.id limit 1;
    end if;
    update public.sop_documents set category_id = v_category where id = v_doc;
    insert into public.sop_versions (organisation_id, document_id, version_no, body, requires_acknowledgement, created_by)
    values (p_org, v_doc, 1, x ->> 'body', true, (select auth.uid()));
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.sop_add_starters(uuid, text, jsonb) from public, anon;
grant execute on function public.sop_add_starters(uuid, text, jsonb) to authenticated;

alter table public.au_templates drop constraint au_templates_category_check;
alter table public.au_templates add constraint au_templates_category_check
  check (category in ('brand_standards', 'food_hygiene', 'health_safety', 'bar_cellar', 'housekeeping', 'people', 'other'));

do $mig$
declare d text := pg_get_functiondef('public.au_save_template(uuid,uuid,uuid,text,text,text,integer,text,jsonb,timestamptz)'::regprocedure);
  o constant text := $q$'bar_cellar', 'housekeeping', 'other')$q$;
begin
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'au_save_template is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$'bar_cellar', 'housekeeping', 'people', 'other')$q$);
end
$mig$;
