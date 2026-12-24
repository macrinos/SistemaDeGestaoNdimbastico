CREATE OR REPLACE FUNCTION public.sge_commit_operational_year_import(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '45s'
AS $function$
declare
  v_batch_id text;
  v_year text;
  v_fingerprint text;
  v_item jsonb;
  v_student jsonb;
  v_note jsonb;
  v_grade jsonb;
  v_student_id text;
  v_note_id text;
  v_matched_id text;
  v_academic_id uuid;
  v_identity_created boolean;
  v_link_id uuid;
  v_enrollment_id uuid;
  v_curriculum_id uuid;
  v_class text;
  v_path text;
  v_language text;
  v_final_status text;
  v_grade_type text;
  v_grade_value numeric(5,2);
  v_created_students text[] := '{}';
  v_created_notes text[] := '{}';
  v_created_identities uuid[] := '{}';
  v_created_links uuid[] := '{}';
  v_created_enrollments uuid[] := '{}';
  v_count integer := 0;
  v_is_first_operational_year boolean := false;
  v_existing public.operational_year_import_batches%rowtype;
begin
  if auth.uid() is null or not private.can_manage_operational_year_import() then
    raise exception 'Apenas Administração/Secretaria podem importar anos lectivos.' using errcode='42501';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
     or jsonb_typeof(p_payload->'students') is distinct from 'array'
     or (jsonb_array_length(coalesce(p_payload->'students','[]'::jsonb))=0
         and jsonb_array_length(coalesce(p_payload->'pending_review_students','[]'::jsonb))=0) then
    raise exception 'Pré-visualização vazia ou inválida.';
  end if;
  v_batch_id := nullif(trim(p_payload->>'id'),'');
  v_year := nullif(trim(p_payload->>'school_year'),'');
  v_fingerprint := nullif(trim(p_payload->>'fingerprint'),'');
  if v_batch_id is null or v_year is null or v_fingerprint is null then
    raise exception 'Identificador, ano lectivo ou fingerprint em falta.';
  end if;
  if length(v_fingerprint)>160 then raise exception 'Fingerprint inválido.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_year||':'||v_fingerprint,0));
  select * into v_existing from public.operational_year_import_batches
    where school_year=v_year and fingerprint=v_fingerprint and status='committed'
    limit 1 for update;
  if found then
    return jsonb_build_object('batch_id',v_existing.batch_id,'status','already_imported','school_year',v_year,
      'pending_review_count',(select count(*) from public.operational_year_import_pending_reviews where batch_id=v_existing.batch_id and status='pending'));
  end if;
  if exists(select 1 from public.operational_year_import_batches where batch_id=v_batch_id) then
    raise exception 'Identificador de lote já utilizado.';
  end if;
  if exists(select 1 from public.operational_academic_years where school_year=v_year and status<>'rolled_back') then
    raise exception 'Este ano lectivo já foi importado. Reverta o lote anterior antes de o substituir.';
  end if;
  select not exists(select 1 from public.operational_academic_years where status<>'rolled_back')
    into v_is_first_operational_year;

  insert into public.operational_year_import_batches(batch_id,school_year,fingerprint,payload,created_by)
  values(v_batch_id,v_year,v_fingerprint,p_payload,auth.uid());

  insert into public.operational_year_import_pending_reviews(
    review_id,batch_id,school_year,student_name,class_code,group_name,file_name,reasons,candidates,item
  )
  select
    pending.review->>'review_id',v_batch_id,v_year,coalesce(pending.review->>'student_name','Aluno sem nome'),
    coalesce(pending.review->>'class_code',''),coalesce(pending.review->>'group_name',''),coalesce(pending.review->>'file_name',''),
    coalesce(pending.review->'reasons','[]'::jsonb),coalesce(pending.review->'candidates','[]'::jsonb),pending.review->'item'
  from jsonb_array_elements(coalesce(p_payload->'pending_review_students','[]'::jsonb)) as pending(review)
  where nullif(pending.review->>'review_id','') is not null and jsonb_typeof(pending.review->'item')='object';

  for v_item in select value from jsonb_array_elements(p_payload->'students')
  loop
    v_student := v_item->'student';
    v_student_id := nullif(trim(v_student->>'id'),'');
    v_class := nullif(trim(v_student->>'classe'),'');
    v_path := case when v_class in ('EJA1','EJA2') then 'eja' else 'regular' end;
    if v_student_id is null or v_class is null or coalesce(v_student->>'anoLectivo','')<>v_year then
      raise exception 'Matrícula inválida no lote para o aluno %.',coalesce(v_student->>'nome','sem nome');
    end if;
    if exists(select 1 from public.alunos where id=v_student_id) then
      raise exception 'O identificador operacional do aluno % já existe.',v_student_id;
    end if;
    insert into public.alunos(id,data) values(v_student_id,v_student);
    v_created_students := array_append(v_created_students,v_student_id);

    v_matched_id := nullif(trim(v_item->>'matched_existing_id'),'');
    v_academic_id := null;
    if v_matched_id is not null then
      select l.academic_student_id into v_academic_id
      from public.academic_history_student_links l
      where l.current_student_id=v_matched_id
      order by l.linked_at desc limit 1;
    end if;
    v_identity_created := false;
    if v_academic_id is null then
      insert into public.academic_history_students(
        process_number,process_number_normalized,full_name,full_name_normalized,birth_date,sex,identity_data,created_by
      ) values(
        nullif(v_student->>'processo',''),
        nullif(regexp_replace(lower(coalesce(v_student->>'processo','')),'[^a-z0-9]','','g'),''),
        coalesce(nullif(trim(v_student->>'nome'),''),'Aluno sem nome'),
        regexp_replace(lower(coalesce(v_student->>'nome','')),'[^a-z0-9]+',' ','g'),
        case when nullif(v_student->>'dnasc','') is null then null else (v_student->>'dnasc')::date end,
        nullif(v_student->>'sexo',''),
        jsonb_build_object('operational_import_batch_id',v_batch_id,'source',v_item->'source','masterId',v_student->>'masterId'),
        auth.uid()
      ) returning id into v_academic_id;
      v_identity_created := true;
      v_created_identities := array_append(v_created_identities,v_academic_id);
    end if;

    insert into public.academic_history_student_links(academic_student_id,current_student_id,current_school_year,linked_by,link_method)
    values(v_academic_id,v_student_id,v_year,auth.uid(),case when v_matched_id is null then 'migration' else 'reviewed_candidate' end)
    returning id into v_link_id;
    v_created_links := array_append(v_created_links,v_link_id);

    select id into v_curriculum_id from public.academic_history_curricula
    where class_code=v_class and learning_path=v_path and is_active=true
    order by created_at desc limit 1;
    if v_curriculum_id is null then
      raise exception 'Currículo activo não encontrado para a classe %.',v_class;
    end if;

    v_final_status := case
      when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'desist' then 'desistente'
      when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'nao apto|não apto|nao transita|não transita|reprov' then 'reprovado'
      when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'apto|transita|aprov' then 'aprovado'
      else 'por_apurar' end;
    v_language := case
      when lower(coalesce(v_student->>'lingua','')) ~ 'fran' then 'frances'
      when lower(coalesce(v_student->>'lingua','')) ~ 'ingl' then 'ingles'
      else null end;
    insert into public.academic_history_enrollments(
      academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,shift,
      learning_path,foreign_language,attempt_number,final_status,source_file_name,source_sheet,source_row,source_record_key,created_by
    ) values(
      v_academic_id,v_curriculum_id,v_year,v_class,nullif(v_student->>'turma',''),
      nullif(v_item->'source'->>'order_number',''),nullif(v_student->>'periodo',''),
      v_path,v_language,
      greatest(1,coalesce(nullif(regexp_replace(coalesce(v_student->>'vez',''),'[^0-9]','','g'),'')::integer,1)),
      v_final_status,nullif(v_item->'source'->>'file',''),nullif(v_item->'source'->>'sheet',''),
      nullif(v_item->'source'->>'row','')::integer,v_batch_id||':'||v_student_id,auth.uid()
    ) returning id into v_enrollment_id;
    v_created_enrollments := array_append(v_created_enrollments,v_enrollment_id);

    for v_note in select value from jsonb_array_elements(coalesce(v_item->'notes','[]'::jsonb))
    loop
      v_note_id := nullif(trim(v_note->>'id'),'');
      if v_note_id is null or coalesce(v_note->>'alunoId','')<>v_student_id then
        raise exception 'Nota inválida para o aluno %.',v_student_id;
      end if;
      if exists(select 1 from public.notas where id=v_note_id) then
        raise exception 'O identificador da nota % já existe.',v_note_id;
      end if;
      insert into public.notas(id,data) values(v_note_id,v_note);
      v_created_notes := array_append(v_created_notes,v_note_id);

      for v_grade in select value from jsonb_array_elements(coalesce(v_note->'_sourceGrades','[]'::jsonb))
      loop
        v_grade_type := upper(coalesce(v_grade->>'grade_type',''));
        if v_grade_type !~ '^(MAC[123]|NPT[123]|NPP[123]|NP[123]|MT[123]|MFD|MF|NE|REC)$' then
          raise exception 'Tipo de classificação inválido (%) no lote %.',v_grade_type,v_batch_id;
        end if;
        v_grade_value := nullif(v_grade->>'grade_value','')::numeric;
        if v_grade_value is null then continue; end if;
        insert into public.academic_history_grades(
          enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,discipline_variant,
          grade_value,raw_value,raw_formula,is_applicable,source_sheet,source_cell,source_row
        ) values(
          v_enrollment_id,coalesce(nullif(v_grade->>'discipline_code',''),nullif(v_note->>'discipline_code',''),regexp_replace(lower(v_note->>'disciplina'),'[^a-z0-9]+','_','g')),
          coalesce(nullif(v_grade->>'discipline_name',''),v_note->>'disciplina'),
          case when v_grade_type ~ '^(MAC|NPT|NPP|NP)[123]$' or v_grade_type='MF' then 'OTHER' else v_grade_type end,
          case when v_grade_type ~ '^(MAC|NPT|NPP|NP)[123]$' then v_grade_type when v_grade_type='MF' then 'MF' else '' end,
          coalesce(v_grade->>'discipline_variant',''),v_grade_value,
          coalesce(v_grade->>'raw_value',v_grade->>'grade_value'),nullif(v_grade->>'raw_formula',''),
          coalesce((v_grade->>'is_applicable')::boolean,true),nullif(v_grade->>'source_sheet',''),
          nullif(v_grade->>'source_cell',''),nullif(v_grade->>'source_row','')::integer
        );
      end loop;
      if nullif(v_note->>'_officialMfd','') is not null then
        insert into public.academic_history_grades(
          enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,discipline_variant,grade_value,is_applicable
        ) values(
          v_enrollment_id,coalesce(nullif(v_note->>'discipline_code',''),regexp_replace(lower(v_note->>'disciplina'),'[^a-z0-9]+','_','g')),
          v_note->>'disciplina','MFD','',coalesce(v_note->>'discipline_variant',''),
          coalesce(nullif(v_note->>'_officialMfdRaw','')::numeric,(v_note->>'_officialMfd')::numeric),true
        ) on conflict(enrollment_id,discipline_code,discipline_variant,grade_type,assessment_period)
          do update set grade_value=excluded.grade_value;
      end if;
    end loop;
    insert into public.academic_history_audit_log(entity_type,entity_id,action,after_data,reason,actor_id)
    values('operational_year_import',v_batch_id,'created',
      jsonb_build_object('student_id',v_student_id,'academic_student_id',v_academic_id,'enrollment_id',v_enrollment_id,'source',v_item->'source',
        'grade_audit',coalesce(v_item->'source'->'grade_audit','[]'::jsonb)),
      'Importação operacional XLSM',auth.uid());
    v_count := v_count+1;
  end loop;

  insert into public.operational_academic_years(school_year,status,is_first_operational_year,source_fingerprint,imported_by,last_import_batch_id)
  values(v_year,'imported',v_is_first_operational_year,v_fingerprint,auth.uid(),v_batch_id)
  on conflict(school_year) do update set status='imported',source_fingerprint=excluded.source_fingerprint,
    imported_by=excluded.imported_by,last_import_batch_id=excluded.last_import_batch_id;

  update public.operational_year_import_batches set
    created_student_ids=v_created_students,created_note_ids=v_created_notes,
    created_identity_ids=v_created_identities,created_link_ids=v_created_links,
    created_enrollment_ids=v_created_enrollments,
    created_link_snapshot=(select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb)
      from public.academic_history_student_links l where l.id=any(v_created_links)),
    created_identity_snapshot=(select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb)
      from public.academic_history_students s where s.id=any(v_created_identities)),
    created_enrollment_snapshot=(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb)
      from public.academic_history_enrollments e where e.id=any(v_created_enrollments)),
    created_grade_snapshot=(select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb)
      from public.academic_history_grades g where g.enrollment_id=any(v_created_enrollments))
  where batch_id=v_batch_id;
  return jsonb_build_object('batch_id',v_batch_id,'school_year',v_year,'status','committed',
    'students_imported',v_count,'notes_imported',cardinality(v_created_notes),
    'pending_review_count',(select count(*) from public.operational_year_import_pending_reviews where batch_id=v_batch_id and status='pending'),
    'reversible',true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.sge_conselho_concluir(p_ano text, p_classe text, p_turma text, p_texto text, p_votos_esperados jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_draft_id text;
  v_acta_id text;
  v_acta_cfg_id text;
  v_draft jsonb;
  v_acta jsonb;
  v_votos jsonb;
  v_voto jsonb;
  v_aluno_id text;
  v_aluno jsonb;
  v_disc text;
  v_nota jsonb;
  v_mt1 numeric;
  v_mt2 numeric;
  v_mt3 numeric;
  v_ne numeric;
  v_rec numeric;
  v_mfd numeric;
  v_original numeric;
  v_decisoes jsonb := '[]'::jsonb;
  v_decisao_id text;
  v_qtd integer := 0;
  v_now timestamptz := clock_timestamp();
begin
  if not private.is_admin() then
    raise exception 'Apenas o administrador pode concluir o Conselho.' using errcode = '42501';
  end if;
  if coalesce(trim(p_ano), '') = '' or coalesce(trim(p_classe), '') = ''
     or coalesce(trim(p_turma), '') = '' then
    raise exception 'Ano, classe e turma são obrigatórios.' using errcode = '22023';
  end if;

  v_acta_id := 'acta_' || p_ano || '_' || p_classe || '_' || p_turma;
  v_acta_cfg_id := '__acta_' || v_acta_id;
  v_draft_id := '__cn_votos_' || p_ano || '_' || p_classe || '_' || p_turma;

  select data into v_acta from public.cfg where id = v_acta_cfg_id for update;
  if found and (v_acta ? 'concluidoEm' or v_acta->>'estado' = 'concluido' or v_acta->>'status' = 'concluido') then
    return v_acta;
  end if;

  select data into v_draft from public.cfg where id = v_draft_id for update;
  if not found then
    raise exception 'Não existe um rascunho persistido para esta turma. Registe os votos antes de concluir.' using errcode = 'P0002';
  end if;
  if v_draft->>'estado' = 'concluido' then
    raise exception 'O rascunho já foi concluído.' using errcode = '55000';
  end if;

  v_votos := coalesce(v_draft->'votos', '{}'::jsonb);

  if p_votos_esperados is null or v_votos is distinct from p_votos_esperados then
    raise exception 'Os votos foram alterados depois da última leitura. Actualize o Conselho e tente novamente.'
      using errcode = '40001';
  end if;

  for v_aluno_id, v_voto in
    select key, value from jsonb_each(v_votos)
  loop
    if jsonb_typeof(v_voto->'discsVotadas') <> 'array' then
      raise exception 'Voto inválido para o aluno %: disciplinas votadas ausentes.', v_aluno_id using errcode = '22023';
    end if;

    select a.data into v_aluno
      from public.alunos a
     where a.id = v_aluno_id
       and a.data->>'anoLectivo' = p_ano
       and a.data->>'classe' = p_classe
       and a.data->>'turma' = p_turma;
    if not found then
      raise exception 'O aluno % já não pertence a esta turma/ano lectivo.', v_aluno_id using errcode = '23503';
    end if;

    for v_disc in select jsonb_array_elements_text(v_voto->'discsVotadas')
    loop
      select n.data into v_nota
        from public.notas n
       where n.id = v_aluno_id || '__' || v_disc || '__' || replace(p_ano, '/', '_')
         and n.data->>'alunoId' = v_aluno_id
         and n.data->>'anoLectivo' = p_ano
         and n.data->>'disciplina' = v_disc
       for update;
      if not found then
        raise exception 'Não foi encontrada a nota original de % na disciplina %.', v_aluno_id, v_disc using errcode = 'P0002';
      end if;

      v_mt1 := nullif(v_nota->>'mt1', '')::numeric;
      v_mt2 := nullif(v_nota->>'mt2', '')::numeric;
      v_mt3 := nullif(v_nota->>'mt3', '')::numeric;
      v_ne := nullif(v_nota->>'ne', '')::numeric;
      v_rec := nullif(v_nota->>'rec', '')::numeric;

      if v_mt1 is null and v_mt2 is null and v_mt3 is null then
        v_mfd := null;
      else
        v_mfd := round((coalesce(v_mt1, 0) + coalesce(v_mt2, 0) + coalesce(v_mt3, 0)) / 3.0);
      end if;

      if p_classe in ('9', 'EJA2') then
        if v_rec is not null then
          v_original := round(v_rec);
        elsif v_mfd is null and v_ne is null then
          v_original := null;
        else
          v_original := round(round(coalesce(v_mfd, 0)) * 0.6 + coalesce(v_ne, 0) * 0.4);
        end if;
      else
        v_original := v_mfd;
      end if;

      if v_original is null or v_original >= 10 then
        raise exception 'A nota de % em % já não é negativa (nota actual: %). Actualize a votação antes de concluir.',
          v_aluno_id, v_disc, coalesce(v_original::text, 'sem nota') using errcode = '23514';
      end if;

      v_decisao_id := md5(p_ano || '|' || v_aluno_id || '|' || v_disc);
      insert into private.conselho_decisoes(
        id, ano, classe, turma, aluno_id, disciplina,
        nota_original, nota_oficial, dados_nota_original, voto,
        acta_id, aprovado_por, aprovado_em
      ) values (
        v_decisao_id, p_ano, p_classe, p_turma, v_aluno_id, v_disc,
        v_original, 10, v_nota, v_voto, v_acta_id, (select auth.uid()), v_now
      );

      v_decisoes := v_decisoes || jsonb_build_array(jsonb_build_object(
        'alunoId', v_aluno_id,
        'disciplina', v_disc,
        'notaOriginal', v_original,
        'notaOficial', 10,
        'actaId', v_acta_id
      ));
      v_qtd := v_qtd + 1;
    end loop;
  end loop;

  v_acta := jsonb_build_object(
    'id', v_acta_id,
    'ano', p_ano,
    'classe', p_classe,
    'turma', p_turma,
    'votos', v_votos,
    'texto', coalesce(p_texto, ''),
    'estado', 'concluido',
    'status', 'concluido',
    'decisoes', v_decisoes,
    'totalDisciplinasAprovadas', v_qtd,
    'concluidoEm', floor(extract(epoch from v_now) * 1000)::bigint,
    'concluidoPor', (select auth.uid())::text
  );

  insert into public.cfg(id, data)
  values (v_acta_cfg_id, v_acta)
  on conflict (id) do update set data = excluded.data;

  update public.cfg
     set data = data || jsonb_build_object(
       'estado', 'concluido',
       'concluidoEm', floor(extract(epoch from v_now) * 1000)::bigint,
       'actaId', v_acta_id
     )
   where id = v_draft_id;

  return v_acta;
end;
$function$;
