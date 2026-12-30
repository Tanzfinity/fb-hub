-- Undo supabase/migrations/20270119100010_fin_bill_photos.sql.
-- Run docs/rollback/2027-01-19-fin-bill-pages.sql first. The photos that people sent are lost: copy the bucket bill-files before.
-- The permission stays when a business's own roles use it; nothing asks for it any more.
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.storage_purge_due(integer)'::regprocedure);
  execute replace(d, $q$    and not (q.bucket_id = 'bill-files' and exists (select 1 from private.fin_bill_photos b where b.pages @> array[q.path]))
$q$, '');
  d := pg_get_functiondef('private.storage_purge()'::regprocedure);
  execute replace(d, E'  perform private.fin_bill_files_sweep();\n', '');
end
$mig$;
drop policy if exists "People who send or type in bills can upload their own photos" on storage.objects;
drop policy if exists "Bill photos open for who sent them and for the office" on storage.objects;
drop function if exists public.fin_send_bill(uuid, uuid, uuid, jsonb), public.fin_send_bill_choices(uuid), public.fin_my_sent_bills(uuid), public.fin_bill_photos(uuid, uuid),
  public.fin_set_photo_aside(uuid, uuid, text), private.require_send_bill(uuid, uuid), private.fin_new_pages(uuid, jsonb), private.require_fin_photo(uuid, uuid),
  private.rls_can_see_bill_file(text), private.fin_bill_files_sweep();
drop table if exists private.fin_bill_photos;
drop function if exists private.tg_fin_bill_photo_gone();
delete from public.role_permissions where permission_key = 'finance.send_bill';
delete from public.role_template_permissions where permission_key = 'finance.send_bill';
delete from public.permissions where key = 'finance.send_bill';
