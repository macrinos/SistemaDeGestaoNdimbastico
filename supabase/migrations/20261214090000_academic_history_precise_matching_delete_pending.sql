-- Elimina uma importação em revisão apenas quando ainda não gravou
-- qualquer matrícula histórica. Nunca remove dados académicos confirmados.
create or replace function public.delete_academic_history_import_pending(p_import_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_import public.academic_history_imports%rowtype;
  v_rows integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem eliminar importações.';
  end if;
  select * into v_import from public.academic_history_imports where id=p_import_id for update;
  if not found then raise exception 'Importação não encontrada.'; end if;
  if v_import.import_status <> 'review' then
    raise exception 'Só é possível eliminar importações que ainda estejam em revisão.';
  end if;
  if exists (select 1 from public.academic_history_enrollments where import_id=p_import_id) then
    raise exception 'Esta importação já contém históricos gravados. Por segurança, não pode ser eliminada; os dados confirmados foram preservados.';
  end if;
  delete from public.academic_history_import_rows where import_id=p_import_id;
  get diagnostics v_rows = row_count;
  delete from public.academic_history_imports where id=p_import_id;
  return jsonb_build_object('deleted',true,'deleted_rows',v_rows,'import_id',p_import_id);
end;
$$;
revoke all on function public.delete_academic_history_import_pending(uuid) from public, anon;
grant execute on function public.delete_academic_history_import_pending(uuid) to authenticated;
