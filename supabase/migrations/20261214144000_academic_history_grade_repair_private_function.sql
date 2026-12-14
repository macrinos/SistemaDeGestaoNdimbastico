-- Manter a operação privilegiada fora do schema exposto pela Data API.
-- A função pública permanece SECURITY INVOKER e apenas delega para a função
-- privada, que valida explicitamente a identidade e o perfil autorizado.

create or replace function private.repair_academic_history_import_committed_grades(
  p_import_id uuid,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_grade jsonb;
  v_import_row public.academic_history_import_rows%rowtype;
  v_enrollment_id uuid;
  v_name text;
  v_grade_array jsonb;
  v_processed_rows integer := 0;
  v_skipped_rows integer := 0;
  v_upserted integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem reparar classificações históricas.';
  end if;
  if not exists(select 1 from public.academic_history_imports where id=p_import_id for update) then
    raise exception 'Importação histórica não encontrada.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' then
    raise exception 'As linhas reparadas têm de ser enviadas como uma lista.';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    select r.* into v_import_row
      from public.academic_history_import_rows r
      join public.academic_history_enrollments e on e.import_row_id=r.id and e.import_id=p_import_id
     where r.import_id=p_import_id
       and r.source_sheet=v_row->>'source_sheet'
       and r.source_row=(v_row->>'source_row')::integer
     for update of r;
    if not found then
      v_skipped_rows:=v_skipped_rows+1;
      continue;
    end if;

    v_name:=coalesce(v_row->>'source_full_name','');
    if v_name='' or v_name<>coalesce(v_import_row.source_full_name,'') then
      raise exception 'A identidade da linha % foi alterada; reparação cancelada.',v_import_row.source_row;
    end if;
    v_grade_array:=v_row->'raw_student_data'->'grades';
    if coalesce(jsonb_typeof(v_grade_array),'')<>'array' or jsonb_array_length(v_grade_array)=0 then
      v_skipped_rows:=v_skipped_rows+1;
      continue;
    end if;

    select e.id into v_enrollment_id
      from public.academic_history_enrollments e
     where e.import_row_id=v_import_row.id and e.import_id=p_import_id;
    if v_enrollment_id is null then
      v_skipped_rows:=v_skipped_rows+1;
      continue;
    end if;

    for v_grade in select value from jsonb_array_elements(v_grade_array)
    loop
      if coalesce(v_grade->>'discipline_code','')='' or coalesce(v_grade->>'discipline_name','')=''
         or coalesce(v_grade->>'grade_type','') not in ('MT1','MT2','MT3','MFD','NE','MFED','REC','FINAL','OTHER')
         or coalesce(v_grade->>'discipline_variant','') not in ('','frances','ingles') then
        raise exception 'Classificação inválida na linha % (%).',v_import_row.source_row,v_grade->>'discipline_name';
      end if;
      insert into public.academic_history_grades(
        enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,
        discipline_variant,grade_value,raw_value,raw_formula,is_applicable,
        source_sheet,source_cell,source_row,created_by
      ) values (
        v_enrollment_id,v_grade->>'discipline_code',v_grade->>'discipline_name',
        v_grade->>'grade_type',coalesce(v_grade->>'assessment_period',''),
        coalesce(v_grade->>'discipline_variant',''),nullif(v_grade->>'grade_value','')::numeric,
        v_grade->>'raw_value',v_grade->>'raw_formula',
        coalesce((v_grade->>'is_applicable')::boolean,true),
        v_grade->>'source_sheet',v_grade->>'source_cell',
        nullif(v_grade->>'source_row','')::integer,auth.uid()
      )
      on conflict (enrollment_id,discipline_code,discipline_variant,grade_type)
      do update set
        discipline_name=excluded.discipline_name,
        assessment_period=excluded.assessment_period,
        grade_value=coalesce(excluded.grade_value,public.academic_history_grades.grade_value),
        raw_value=coalesce(excluded.raw_value,public.academic_history_grades.raw_value),
        raw_formula=coalesce(excluded.raw_formula,public.academic_history_grades.raw_formula),
        is_applicable=excluded.is_applicable,
        source_sheet=excluded.source_sheet,
        source_cell=excluded.source_cell,
        source_row=excluded.source_row;
      v_upserted:=v_upserted+1;
    end loop;

    update public.academic_history_import_rows
       set raw_student_data=coalesce(v_row->'raw_student_data','{}'::jsonb)
     where id=v_import_row.id;
    v_processed_rows:=v_processed_rows+1;
  end loop;

  return jsonb_build_object(
    'processed_rows',v_processed_rows,'skipped_rows',v_skipped_rows,
    'grade_rows_upserted',v_upserted
  );
end;
$$;
revoke all on function private.repair_academic_history_import_committed_grades(uuid,jsonb) from public,anon;
grant execute on function private.repair_academic_history_import_committed_grades(uuid,jsonb) to authenticated;

create or replace function public.repair_academic_history_import_committed_grades(
  p_import_id uuid,
  p_rows jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.repair_academic_history_import_committed_grades(p_import_id,p_rows);
$$;
revoke all on function public.repair_academic_history_import_committed_grades(uuid,jsonb) from public,anon;
grant execute on function public.repair_academic_history_import_committed_grades(uuid,jsonb) to authenticated;
