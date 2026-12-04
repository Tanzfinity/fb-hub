-- Phase 8B (performance): a covering index for every foreign key in public and private.
-- Without one, deleting or updating a parent row (a property, a person, a template) scans
-- the whole child table, and joins from parent to child cannot use an index. Supabase's
-- performance advisor listed these on 04/12/2026. The index name is
-- <table>_<columns>_fk_idx (cut to fit). `catalogue_test.sql` now fails if a new foreign
-- key arrives without one.
do $$
declare
  r record;
begin
  for r in
    with fks as (
      select c.conrelid, n.nspname, t.relname, c.conkey,
             (select string_agg(quote_ident(a.attname), ', ' order by k.ord)
                from unnest(c.conkey) with ordinality k(attnum, ord)
                join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols,
             (select string_agg(a.attname, '_' order by k.ord)
                from unnest(c.conkey) with ordinality k(attnum, ord)
                join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as colsu
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      where c.contype = 'f' and n.nspname in ('public', 'private')
    )
    select distinct on (conrelid, cols) * from fks f
    where not exists (
      select 1 from pg_index i
      where i.indrelid = f.conrelid
        and (i.indkey::int2[])[0:array_length(f.conkey, 1) - 1] @> f.conkey
        and (i.indkey::int2[])[0:array_length(f.conkey, 1) - 1] <@ f.conkey
    )
  loop
    execute format('create index if not exists %I on %I.%I (%s)',
      left(r.relname || '_' || r.colsu, 56) || '_fk_idx', r.nspname, r.relname, r.cols);
  end loop;
end;
$$;
