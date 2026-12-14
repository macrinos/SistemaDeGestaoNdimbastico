-- Corrige o leitor dos cabeçalhos 2025/2026 e permite reparar notas
-- já importadas sem recriar matrículas nem alterar identidades confirmadas.

create or replace function public.refresh_academic_history_import_pending_rows(
  p_import_id uuid,
  p_rows jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_import public.academic_history_imports%rowtype;
  v_row jsonb;
  v_name_cell text;
  v_identity_source text;
  v_expected_col text;
  v_updated integer := 0;
  v_inserted integer := 0;
  v_retired integer := 0;
  v_already_committed integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem actualizar importações.';
  end if;
  select * into v_import from public.academic_history_imports
   where id=p_import_id for update;
  if not found or v_import.import_status not in ('review','committed') then
    raise exception 'Importação inexistente ou num estado que não permite reconciliação.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' then
    raise exception 'As linhas actualizadas têm de ser enviadas como uma lista.';
  end if;

  update public.academic_history_import_rows r
     set match_status='duplicate',
         reviewed_by=coalesce(r.reviewed_by,auth.uid()),
         reviewed_at=coalesce(r.reviewed_at,now()),
         review_note=coalesce(r.review_note,'') ||
           case when coalesce(r.review_note,'')='' then '' else ' ' end ||
           'Já gravado anteriormente; registo histórico preservado.'
   where r.import_id=p_import_id
     and exists(select 1 from public.academic_history_enrollments e where e.import_row_id=r.id);
  get diagnostics v_already_committed = row_count;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_name_cell := coalesce(v_row->'raw_student_data'->>'source_name_cell','');
    v_identity_source := coalesce(v_row->'raw_student_data'->>'identity_source','');
    v_expected_col := case when v_identity_source='Lista dos alunos' then 'D' else 'C' end;
    if coalesce(v_row->>'source_sheet','') <> 'Pauta Final'
       or coalesce((v_row->>'source_row')::integer,0) < 16
       or nullif(trim(v_row->>'source_full_name'),'') is null
       or v_name_cell !~ ('^' || v_expected_col || '[0-9]+$')
       or (v_row->>'source_row')::integer <> substring(v_name_cell from 2)::integer then
      raise exception 'Linha incompatível com a folha de identidade do modelo histórico (coluna C ou D, a partir da linha 16).';
    end if;

    update public.academic_history_import_rows r
       set source_full_name=v_row->>'source_full_name',
           source_name_normalized=nullif(v_row->>'source_name_normalized',''),
           raw_student_data=coalesce(v_row->'raw_student_data','{}'::jsonb),
           match_status='candidate',match_method='parser_refresh',
           proposed_student_id=null,match_score=null,
           reviewed_by=null,reviewed_at=null,review_note=null
     where r.import_id=p_import_id and r.source_sheet=v_row->>'source_sheet'
       and r.source_row=(v_row->>'source_row')::integer
       and not exists(select 1 from public.academic_history_enrollments e where e.import_row_id=r.id)
       and (
         r.match_status in ('candidate','pending')
         or (r.match_status='rejected'
             and coalesce(r.raw_student_data->>'source_name_cell','') !~ '^[CD][0-9]+$')
       );
    if found then v_updated:=v_updated+1;
    elsif not exists(
      select 1 from public.academic_history_import_rows r
       where r.import_id=p_import_id and r.source_sheet=v_row->>'source_sheet'
         and r.source_row=(v_row->>'source_row')::integer
    ) then
      insert into public.academic_history_import_rows(
       import_id,source_sheet,source_row,source_full_name,source_name_normalized,
       raw_student_data,match_status,match_method
      ) values (
       p_import_id,v_row->>'source_sheet',(v_row->>'source_row')::integer,
       v_row->>'source_full_name',nullif(v_row->>'source_name_normalized',''),
       coalesce(v_row->'raw_student_data','{}'::jsonb),'candidate','parser_refresh'
      );
      v_inserted:=v_inserted+1;
    end if;
  end loop;

  update public.academic_history_import_rows r
     set match_status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),
         review_note='Linha retirada da revisão após correcção do leitor: não corresponde a um nome válido na coluna de identidade.'
   where r.import_id=p_import_id and r.match_status in ('candidate','pending')
     and not exists (
       select 1 from jsonb_array_elements(p_rows) x
       where x->>'source_sheet'=r.source_sheet
         and (x->>'source_row')::integer=r.source_row
     );
  get diagnostics v_retired = row_count;

  update public.academic_history_imports
     set import_status='review',
         total_rows=(select count(*) from public.academic_history_import_rows where import_id=p_import_id),
         parser_version='academic-history-ui/1.6.0-fixed-2025-headers',
         committed_at=null,committed_by=null,updated_at=now()
   where id=p_import_id;
  return jsonb_build_object(
    'updated_rows',v_updated,'inserted_rows',v_inserted,
    'retired_invalid_rows',v_retired,'already_committed_rows',v_already_committed
  );
end;
$$;
revoke all on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) from public,anon;
grant execute on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) to authenticated;


create or replace function public.repair_academic_history_import_committed_grades(
  p_import_id uuid,
  p_rows jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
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
  v_inserted integer := 0;
  v_updated integer := 0;
  v_before integer;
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
      v_before:=0;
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
      get diagnostics v_before = row_count;
      v_updated:=v_updated+1;
    end loop;

    update public.academic_history_import_rows
       set raw_student_data=coalesce(v_row->'raw_student_data','{}'::jsonb)
     where id=v_import_row.id;
    v_processed_rows:=v_processed_rows+1;
  end loop;

  return jsonb_build_object(
    'processed_rows',v_processed_rows,'skipped_rows',v_skipped_rows,
    'grade_rows_upserted',v_updated
  );
end;
$$;
revoke all on function public.repair_academic_history_import_committed_grades(uuid,jsonb) from public,anon;
grant execute on function public.repair_academic_history_import_committed_grades(uuid,jsonb) to authenticated;
