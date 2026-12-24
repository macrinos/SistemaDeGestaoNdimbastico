-- Storage da insígnia oficial da escola.
-- O ficheiro é público apenas para leitura; escrita/substituição exige Administrador activo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('school-assets','school-assets',true,5242880,array['image/png','image/jpeg','image/webp','image/gif','image/svg+xml'])
on conflict (id) do update
set public=true,
    file_size_limit=excluded.file_size_limit,
    allowed_mime_types=excluded.allowed_mime_types;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='school_assets_public_read') then
    create policy school_assets_public_read on storage.objects
      for select to public using (bucket_id='school-assets');
  end if;

  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='school_assets_admin_insert') then
    create policy school_assets_admin_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id='school-assets'
        and exists (
          select 1 from public.profiles p
          where p.id=auth.uid() and p.role='admin' and p.status='active'
        )
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='school_assets_admin_update') then
    create policy school_assets_admin_update on storage.objects
      for update to authenticated
      using (
        bucket_id='school-assets'
        and exists (
          select 1 from public.profiles p
          where p.id=auth.uid() and p.role='admin' and p.status='active'
        )
      )
      with check (
        bucket_id='school-assets'
        and exists (
          select 1 from public.profiles p
          where p.id=auth.uid() and p.role='admin' and p.status='active'
        )
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='school_assets_admin_delete') then
    create policy school_assets_admin_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id='school-assets'
        and exists (
          select 1 from public.profiles p
          where p.id=auth.uid() and p.role='admin' and p.status='active'
        )
      );
  end if;
end $$;
