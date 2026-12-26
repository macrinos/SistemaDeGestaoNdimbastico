-- Preserva o Director de Turma por matrícula histórica sem alterar a estrutura
-- de tabelas protegidas pelo diagnóstico de compatibilidade do backup integral.
-- O nome é lido da fotografia imutável do encerramento anual em result_data.
create or replace function public.get_student_academic_history(p_current_student_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar históricos escolares.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'enrollment',
        to_jsonb(e) || jsonb_build_object(
          'director_name', (
            select nullif(btrim(r.result_data->>'director_name'),'')
            from public.academic_year_results r
            where e.source_record_key =
              'academic-year-closure:' || r.closure_id::text || ':' || r.current_student_id
            limit 1
          )
        ),
      'curriculum', jsonb_build_object('key',c.curriculum_key,'name',c.curriculum_name),
      'grades', coalesce((
        select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type,g.assessment_period)
        from public.academic_history_grades g where g.enrollment_id=e.id
      ),'[]'::jsonb)
    ) order by e.school_year,e.class_code,e.attempt_number
  ),'[]'::jsonb) into v_result
  from (
    select distinct l.academic_student_id
    from public.academic_history_student_links l
    where l.current_student_id=p_current_student_id
  ) l
  join public.academic_history_enrollments e on e.academic_student_id=l.academic_student_id
  join public.academic_history_curricula c on c.id=e.curriculum_id;

  return v_result;
end;
$$;
