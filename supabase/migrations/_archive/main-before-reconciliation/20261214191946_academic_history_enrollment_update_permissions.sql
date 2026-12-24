-- A gravação do Histórico Escolar usa UPSERT para actualizar uma matrícula
-- existente (mesma identidade, classe e ano lectivo), sem criar nova matrícula.
-- A rejeição/limpeza controlada também pode precisar de DELETE.
-- RLS continua a limitar todas estas operações à Administração/Secretaria.
grant update, delete on table public.academic_history_enrollments to authenticated;
revoke update, delete on table public.academic_history_enrollments from anon;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname='public'
      and tablename='academic_history_enrollments'
      and policyname='academic_history_enrollments_admin_all'
      and cmd='ALL'
  ) then
    raise exception 'A política RLS de Administração/Secretaria não está presente; permissões não foram alteradas.';
  end if;
end $$;
