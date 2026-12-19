create or replace function public.sge_delete_students_with_grades(p_student_ids text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids text[];
  v_deleted_grades bigint := 0;
  v_deleted_students bigint := 0;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o Administrador pode eliminar alunos e notas.'
      using errcode = '42501';
  end if;

  select array_agg(x.id)
    into v_ids
    from (
      select distinct btrim(u.id) as id
      from unnest(coalesce(p_student_ids, array[]::text[])) as u(id)
      where nullif(btrim(u.id), '') is not null
    ) x;

  if v_ids is null or cardinality(v_ids) = 0 then
    raise exception 'Nenhum aluno válido foi indicado.';
  end if;

  delete from public.notas n
   where n.data ->> 'alunoId' = any(v_ids);

  get diagnostics v_deleted_grades = row_count;

  delete from public.alunos a
   where a.id::text = any(v_ids);

  get diagnostics v_deleted_students = row_count;

  return jsonb_build_object(
    'deleted_students', v_deleted_students,
    'deleted_grades', v_deleted_grades
  );
end;
$$;

revoke all on function public.sge_delete_students_with_grades(text[]) from public, anon;
grant execute on function public.sge_delete_students_with_grades(text[]) to authenticated;