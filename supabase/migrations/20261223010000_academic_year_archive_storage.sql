-- Arquivo anual privado do SGE.
-- A migração apenas prepara o Storage; não altera dados escolares existentes.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'academic-year-archives',
  'academic-year-archives',
  false,
  104857600,
  array['application/zip']
)
on conflict (id) do update
set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists academic_year_archives_storage_admin_select on storage.objects;
create policy academic_year_archives_storage_admin_select
on storage.objects
for select
to authenticated
using (bucket_id = 'academic-year-archives' and private.is_admin());

drop policy if exists academic_year_archives_storage_admin_insert on storage.objects;
create policy academic_year_archives_storage_admin_insert
on storage.objects
for insert
to authenticated
with check (bucket_id = 'academic-year-archives' and private.is_admin());

drop policy if exists academic_year_archives_storage_admin_update on storage.objects;
create policy academic_year_archives_storage_admin_update
on storage.objects
for update
to authenticated
using (bucket_id = 'academic-year-archives' and private.is_admin())
with check (bucket_id = 'academic-year-archives' and private.is_admin());

drop policy if exists academic_year_archives_storage_admin_delete on storage.objects;
create policy academic_year_archives_storage_admin_delete
on storage.objects
for delete
to authenticated
using (bucket_id = 'academic-year-archives' and private.is_admin());
