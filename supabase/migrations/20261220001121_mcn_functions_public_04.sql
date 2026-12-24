CREATE OR REPLACE FUNCTION public.consolidate_academic_year_results(p_closure_id uuid, p_school_year text, p_next_school_year text, p_results jsonb, p_validation_report jsonb DEFAULT '{}'::jsonb, p_council_decisions jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_count integer;
  v_pending integer;
  v_result jsonb;
  v_student_id text;
  v_status text;
  v_transition text;
  v_to_class text;
  v_finalist boolean;
  v_current_student_count integer;
  v_current_note_count integer;
  v_snapshot_note_count bigint;
  v_current_council jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consolidar resultados do Ano Lectivo.'
      using errcode = '42501';
  end if;

  if p_closure_id is null or nullif(trim(p_school_year), '') is null
     or nullif(trim(p_next_school_year), '') is null then
    raise exception 'Identificação do encerramento incompleta.' using errcode = '22023';
  end if;

  if p_results is null or jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) = 0 then
    raise exception 'A consolidação exige uma lista não vazia de resultados.' using errcode = '22023';
  end if;
  if p_council_decisions is null or jsonb_typeof(p_council_decisions) <> 'array' then
    raise exception 'A fotografia das decisões oficiais do Conselho tem de ser uma lista JSON.' using errcode = '22023';
  end if;

  select public.sge_conselho_decisoes_ano(p_school_year) into v_current_council;
  if v_current_council is distinct from p_council_decisions then
    raise exception 'As decisões do Conselho foram alteradas depois da análise. Actualize a análise antes de consolidar.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id = p_closure_id
  for update;

  if not found then
    raise exception 'Processo de encerramento não encontrado.' using errcode = 'P0002';
  end if;

  if v_closure.school_year <> p_school_year
     or v_closure.next_school_year <> p_next_school_year then
    raise exception 'O ano lectivo informado não corresponde ao processo de encerramento.'
      using errcode = '22023';
  end if;

  if v_closure.status not in ('draft','validating','blocked','results_consolidated','reopened') then
    raise exception 'O estado actual do encerramento não permite consolidar resultados: %', v_closure.status
      using errcode = '55000';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_results) as rows(e)
    where nullif(trim(e->>'current_student_id'), '') is null
       or nullif(trim(e->>'student_name'), '') is null
       or nullif(trim(e->>'class_code'), '') is null
       or coalesce(e->>'final_status','') not in
          ('aprovado','reprovado','recurso','transferido','desistente','anulado','por_apurar')
  ) then
    raise exception 'Existem resultados sem identidade, nome, classe ou situação válida.'
      using errcode = '22023';
  end if;

  if (
    select count(*) from jsonb_array_elements(p_results)
  ) <> (
    select count(distinct e->>'current_student_id') from jsonb_array_elements(p_results) as rows(e)
  ) then
    raise exception 'A lista contém identificadores de alunos repetidos.' using errcode = '23505';
  end if;

  -- Confirma, dentro da própria transacção, que a fotografia recebida ainda
  -- corresponde aos registos operacionais do ano. A validação no navegador é
  -- repetida para UX; esta verificação impede consolidar uma fotografia antiga.
  select count(*) into v_current_student_count
  from public.alunos a
  where a.data->>'anoLectivo'=p_school_year;

  if v_current_student_count <> jsonb_array_length(p_results) then
    raise exception 'Os alunos do Ano Lectivo foram alterados depois da análise. Actualize a análise antes de consolidar.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_results) as rows(e)
    where jsonb_typeof(e->'result_data'->'student_snapshot') is distinct from 'object'
       or not exists (
         select 1
         from public.alunos a
         where a.id::text=e->>'current_student_id'
           and a.data->>'anoLectivo'=p_school_year
           and (a.data - 'id') is not distinct from (e->'result_data'->'student_snapshot')
       )
  ) then
    raise exception 'Os dados de um ou mais alunos foram alterados depois da análise. Actualize a análise antes de consolidar.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_results) as rows(e)
    where jsonb_typeof(e->'result_data'->'grades') is distinct from 'array'
       or coalesce((
         select jsonb_agg(jsonb_build_object('id',n.id::text) || n.data order by n.id::text collate "C")
         from public.notas n
         where n.data->>'anoLectivo'=p_school_year
           and n.data->>'alunoId'=e->>'current_student_id'
       ),'[]'::jsonb) is distinct from coalesce(e->'result_data'->'grades','[]'::jsonb)
  ) then
    raise exception 'As classificações de um ou mais alunos foram alteradas depois da análise. Actualize a análise antes de consolidar.';
  end if;

  select count(*) into v_current_note_count
  from public.notas n
  where n.data->>'anoLectivo'=p_school_year;

  select coalesce(sum(jsonb_array_length(coalesce(e->'result_data'->'grades','[]'::jsonb))),0)
    into v_snapshot_note_count
  from jsonb_array_elements(p_results) as rows(e);

  if v_current_note_count <> v_snapshot_note_count then
    raise exception 'O conjunto de classificações do Ano Lectivo foi alterado depois da análise. Actualize a análise antes de consolidar.';
  end if;

  -- Limpa apenas os resultados desta versão, dentro da mesma transacção.
  delete from public.academic_year_transitions where closure_id = p_closure_id;
  delete from public.academic_year_identity_reviews where closure_id = p_closure_id;
  delete from public.academic_year_results where closure_id = p_closure_id;

  for v_result in select value from jsonb_array_elements(p_results)
  loop
    v_student_id := trim(v_result->>'current_student_id');
    v_status := v_result->>'final_status';
    v_finalist := coalesce(nullif(v_result->>'is_finalist','')::boolean, false);

    if v_finalist and not (
      (v_result->>'class_code' in ('9','9ª','9.ª','9ª Classe','9.ª Classe') and v_status='aprovado')
      or (upper(v_result->>'class_code') in ('EJA2','2º EJA','2.º EJA','2º ANO EJA','2.º ANO EJA') and v_status='aprovado')
    ) then
      raise exception 'Apenas alunos aprovados na 9.ª Classe ou no 2.º Ano EJA podem ser finalistas.'
        using errcode = '22023';
    end if;

    insert into public.academic_year_results (
      closure_id,current_student_id,academic_student_id,identity_status,
      process_number,student_name,class_code,group_name,shift,foreign_language,
      final_status,is_finalist,result_data
    ) values (
      p_closure_id,v_student_id,
      nullif(v_result->>'academic_student_id','')::uuid,
      coalesce(nullif(v_result->>'identity_status',''),'pending'),
      nullif(v_result->>'process_number',''),
      trim(v_result->>'student_name'),
      trim(v_result->>'class_code'),
      nullif(v_result->>'group_name',''),
      nullif(v_result->>'shift',''),
      nullif(v_result->>'foreign_language',''),
      v_status,v_finalist,
      coalesce(v_result->'result_data','{}'::jsonb)
    );

    v_transition := case
      when v_finalist then 'finalist'
      when v_status='aprovado' then 'promote'
      when v_status in ('reprovado','recurso','por_apurar') then 'manual_review'
      when v_status='transferido' then 'transfer'
      when v_status='desistente' then 'dropout'
      when v_status='anulado' then 'void'
      else 'pending'
    end;

    v_to_class := case
      when v_transition='promote' then
        case
          when trim(v_result->>'class_code') in ('7','7ª','7.ª','7ª Classe','7.ª Classe') then '8'
          when trim(v_result->>'class_code') in ('8','8ª','8.ª','8ª Classe','8.ª Classe') then '9'
          when upper(trim(v_result->>'class_code')) in ('EJA1','1º EJA','1.º EJA','1º ANO EJA','1.º ANO EJA') then 'EJA2'
          else null
        end
      when v_transition='manual_review' then trim(v_result->>'class_code')
      else null
    end;

    insert into public.academic_year_transitions (
      closure_id,current_student_id,from_class,to_class,transition_type,
      review_status,decision_reason
    ) values (
      p_closure_id,v_student_id,trim(v_result->>'class_code'),v_to_class,v_transition,
      case when v_transition='manual_review' then 'pending' else 'not_required' end,
      case when v_transition='manual_review' then 'Revisão administrativa obrigatória antes de qualquer matrícula.' else null end
    );
  end loop;

  select count(*) into v_count
  from public.academic_year_results where closure_id=p_closure_id;

  select count(*) into v_pending
  from public.academic_year_results
  where closure_id=p_closure_id and final_status='por_apurar';

  update public.academic_year_closures
  set status=case when v_pending>0 then 'blocked' else 'results_consolidated' end,
      result_counts=jsonb_build_object(
        'total',v_count,
        'approved',(select count(*) from public.academic_year_results where closure_id=p_closure_id and final_status='aprovado' and not is_finalist),
        'finalists',(select count(*) from public.academic_year_results where closure_id=p_closure_id and is_finalist),
        'administrative_review',(select count(*) from public.academic_year_transitions where closure_id=p_closure_id and review_status='pending'),
        'pending',v_pending
      ),
      validation_report=coalesce(p_validation_report,'{}'::jsonb),
      council_decisions_snapshot=p_council_decisions,
      results_consolidated_at=case when v_pending=0 then now() else null end,
      updated_by=auth.uid(),
      updated_at=now()
  where id=p_closure_id;

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_closure',p_closure_id::text,'results_consolidated',
    jsonb_build_object('school_year',p_school_year,'counts',(
      select result_counts from public.academic_year_closures where id=p_closure_id
    )),
    'Consolidação transaccional dos resultados oficiais.',auth.uid()
  );

  return jsonb_build_object(
    'closure_id',p_closure_id,
    'school_year',p_school_year,
    'total',v_count,
    'pending',v_pending,
    'status',case when v_pending>0 then 'blocked' else 'results_consolidated' end
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_academic_history_import(p_metadata jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id uuid;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem importar históricos escolares.';
  end if;

  if coalesce(p_metadata->>'file_name','') = '' then
    raise exception 'Nome do ficheiro obrigatório.';
  end if;

  if nullif(p_metadata->>'file_sha256','') is not null and exists (
    select 1 from public.academic_history_imports i
    where i.file_sha256 = lower(p_metadata->>'file_sha256')
      and i.import_status in ('parsing','review','validated','committed')
  ) then
    raise exception 'Este ficheiro já foi importado ou está em revisão (SHA-256 repetido).';
  end if;

  insert into public.academic_history_imports (
    file_name, file_sha256, file_size_bytes, source_system,
    source_school_year, source_class_code, source_group, source_shift,
    import_status, parser_version, created_by
  ) values (
    p_metadata->>'file_name',
    lower(nullif(p_metadata->>'file_sha256','')),
    nullif(p_metadata->>'file_size_bytes','')::bigint,
    'excel_xlsm',
    nullif(p_metadata->>'source_school_year',''),
    nullif(p_metadata->>'source_class_code',''),
    nullif(p_metadata->>'source_group',''),
    nullif(p_metadata->>'source_shift',''),
    'parsing',
    coalesce(p_metadata->>'parser_version','academic-history-xlsm/1.0.0'),
    auth.uid()
  ) returning id into v_id;

  return v_id;
end;
$function$;
