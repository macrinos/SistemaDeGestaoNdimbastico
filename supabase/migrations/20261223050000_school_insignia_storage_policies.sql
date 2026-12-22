-- Permissões de Storage para a insígnia institucional do SGE.
-- Apenas administradores activos podem criar ou substituir os ficheiros conhecidos.
-- A leitura pública mantém-se através da configuração public do bucket.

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
