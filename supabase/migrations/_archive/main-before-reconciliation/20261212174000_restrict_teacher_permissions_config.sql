-- Only active administrators may create or update the global teacher permissions.
-- Other application configuration remains writable by active staff as before.
drop policy if exists active_staff_insert on public.config;
create policy active_staff_insert
  on public.config
  for insert
  to authenticated
  with check (
    (private.is_active_staff() and id <> 'permissoes_professores')
    or private.is_admin()
  );

drop policy if exists active_staff_update on public.config;
create policy active_staff_update
  on public.config
  for update
  to authenticated
  using (
    (private.is_active_staff() and id <> 'permissoes_professores')
    or private.is_admin()
  )
  with check (
    (private.is_active_staff() and id <> 'permissoes_professores')
    or private.is_admin()
  );
