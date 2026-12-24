CREATE OR REPLACE FUNCTION private.teacher_has_council(p_class text, p_turma text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
      from public.users u
     where u.id = (select auth.uid())::text
       and u.data->>'role' = 'teacher'
       and u.data->>'conselhoClasse' = p_class
       and coalesce(u.data->'conselhoTurmas', '[]'::jsonb)
           @> jsonb_build_array(p_turma)
  );
$function$;

CREATE OR REPLACE FUNCTION private.upsert_academic_year_grades_batch(p_enrollment_id uuid, p_grades jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_rows integer := 0;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode materializar classificações históricas.';
  end if;
  if p_enrollment_id is null or jsonb_typeof(p_grades) is distinct from 'array' then
    raise exception 'Lote de classificações inválido.';
  end if;
  if jsonb_array_length(p_grades)=0 then return 0; end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_grades) as g(
      discipline_code text,discipline_name text,discipline_variant text,
      grade_type text,assessment_period text,grade_value numeric,
      raw_value text,raw_formula text
    )
    where nullif(trim(g.discipline_code),'') is null
       or nullif(trim(g.discipline_name),'') is null
       or g.grade_type is null or g.grade_type not in ('MT1','MT2','MT3','MFD','NE','REC','FINAL')
       or coalesce(g.discipline_variant,'') not in ('','ingles','frances')
       or g.grade_value is null or g.grade_value<0 or g.grade_value>20
  ) then
    raise exception 'O lote contém classificações fora do formato ou intervalo permitido.';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_grades) as g(
      discipline_code text,discipline_name text,discipline_variant text,
      grade_type text,assessment_period text,grade_value numeric,
      raw_value text,raw_formula text
    )
    group by g.discipline_code,coalesce(g.discipline_variant,''),g.grade_type
    having count(*)>1
  ) then
    raise exception 'O lote contém classificações duplicadas para a mesma disciplina e componente.';
  end if;

  insert into public.academic_history_grades as current_grade (
    enrollment_id,discipline_code,discipline_name,discipline_variant,
    grade_type,assessment_period,grade_value,raw_value,raw_formula,
    is_applicable,created_by
  )
  select
    p_enrollment_id,g.discipline_code,g.discipline_name,coalesce(g.discipline_variant,''),
    g.grade_type,coalesce(g.assessment_period,''),g.grade_value,g.raw_value,g.raw_formula,
    true,auth.uid()
  from jsonb_to_recordset(p_grades) as g(
    discipline_code text,discipline_name text,discipline_variant text,
    grade_type text,assessment_period text,grade_value numeric,
    raw_value text,raw_formula text
  )
  on conflict (enrollment_id,discipline_code,discipline_variant,grade_type)
  do update set
    discipline_name=excluded.discipline_name,
    assessment_period=excluded.assessment_period,
    grade_value=excluded.grade_value,
    raw_value=excluded.raw_value,
    raw_formula=excluded.raw_formula,
    is_applicable=true
  where current_grade.discipline_name is distinct from excluded.discipline_name
     or current_grade.assessment_period is distinct from excluded.assessment_period
     or current_grade.grade_value is distinct from excluded.grade_value
     or current_grade.raw_value is distinct from excluded.raw_value
     or current_grade.raw_formula is distinct from excluded.raw_formula
     or current_grade.is_applicable is distinct from true;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Helper de leitura usado pelas políticas de sincronização incremental.
-- Reproduz a definição e o âmbito de execução existentes na MCN.
CREATE OR REPLACE FUNCTION private.can_read_note(p_aluno_id text, p_disciplina text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_active_staff();
$function$;

REVOKE ALL ON FUNCTION private.can_read_note(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_read_note(text, text) TO authenticated;
