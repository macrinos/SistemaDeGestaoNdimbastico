-- SGE — Publicar apenas os registos de identidade/permissões necessários
-- para que cada dispositivo receba alterações de segurança da sua própria conta.
begin;

do $$
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    raise exception 'A publicação supabase_realtime não existe neste projecto.';
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    execute 'alter publication supabase_realtime add table public.profiles';
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'teacher_permissions'
  ) then
    execute 'alter publication supabase_realtime add table public.teacher_permissions';
  end if;
end;
$$;

commit;
