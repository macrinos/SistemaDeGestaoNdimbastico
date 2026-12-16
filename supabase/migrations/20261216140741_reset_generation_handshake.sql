-- Publica apenas o número de geração do reset para permitir que o cliente
-- prepare o cabeçalho de escrita antes de iniciar qualquer sincronização.
-- Não altera dados escolares nem activa ainda o bloqueio de escrita.
create or replace function public.sge_get_reset_generation()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select generation
  from public.sge_system_reset_state
  where id = true;
$$;

revoke all on function public.sge_get_reset_generation() from public;
grant execute on function public.sge_get_reset_generation() to anon, authenticated;
