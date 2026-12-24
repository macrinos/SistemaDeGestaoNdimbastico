-- O bucket é infraestrutura necessária para as políticas abaixo.
-- Reconciliar a configuração com a MCN sem apagar objectos existentes.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'school-assets',
  'school-assets',
  true,
  5242880,
  ARRAY['image/png','image/jpeg','image/webp','image/gif','image/svg+xml']
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

drop policy if exists school_assets_insignia_admin_select on storage.objects;
create policy school_assets_insignia_admin_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'school-assets'
  and name in (
    'school/insignia.png',
    'school/insignia.jpg',
    'school/insignia.svg',
    'school/insignia.webp',
    'school/insignia.gif'
  )
  and private.is_admin()
);

drop policy if exists school_assets_insignia_admin_insert on storage.objects;
create policy school_assets_insignia_admin_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'school-assets'
  and name in (
    'school/insignia.png',
    'school/insignia.jpg',
    'school/insignia.svg',
    'school/insignia.webp',
    'school/insignia.gif'
  )
  and private.is_admin()
);

drop policy if exists school_assets_insignia_admin_update on storage.objects;
create policy school_assets_insignia_admin_update
on storage.objects
for update
to authenticated
using (
  bucket_id = 'school-assets'
  and name in (
    'school/insignia.png',
    'school/insignia.jpg',
    'school/insignia.svg',
    'school/insignia.webp',
    'school/insignia.gif'
  )
  and private.is_admin()
)
with check (
  bucket_id = 'school-assets'
  and name in (
    'school/insignia.png',
    'school/insignia.jpg',
    'school/insignia.svg',
    'school/insignia.webp',
    'school/insignia.gif'
  )
  and private.is_admin()
);
