CREATE OR REPLACE FUNCTION public.resolve_academic_year_identity(p_review_id uuid, p_resolution_type text, p_academic_student_id uuid DEFAULT NULL::uuid, p_decision_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_review public.academic_year_identity_reviews%rowtype;
  v_result public.academic_year_results%rowtype;
  v_closure public.academic_year_closures%rowtype;
  v_student_id uuid;
  v_process text;
  v_process_norm text;
  v_name text;
  v_name_norm text;
  v_birth_date date;
  v_sex text;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode resolver identidades.';
  end if;
  if p_resolution_type is null or p_resolution_type not in ('link_existing','create_new') then
    raise exception 'Tipo de resolução inválido.';
  end if;
  if length(trim(coalesce(p_decision_note,''))) < 5 then
    raise exception 'Registe uma justificação com pelo menos 5 caracteres.';
  end if;

  select * into v_review
  from public.academic_year_identity_reviews
  where id = p_review_id
  for update;
  if not found or v_review.review_status <> 'pending' then
    raise exception 'A revisão não existe ou já foi resolvida.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id = v_review.closure_id
  for update;
  if not found or v_closure.status not in ('reviewing','blocked','results_consolidated') then
    raise exception 'O encerramento não permite resolver identidades neste estado.';
  end if;
  perform set_config('app.academic_year_test_closure_id',v_closure.id::text,true);

  select * into v_result
  from public.academic_year_results
  where closure_id = v_review.closure_id
    and current_student_id = v_review.current_student_id
  for update;
  if not found then raise exception 'Resultado anual associado à revisão não encontrado.'; end if;

  if p_resolution_type = 'link_existing' then
    if p_academic_student_id is null or not exists (
      select 1 from public.academic_history_students s where s.id = p_academic_student_id
    ) then
      raise exception 'Seleccione uma identidade existente válida.';
    end if;
    v_student_id := p_academic_student_id;
  else
    v_process := nullif(v_result.process_number,'');
    v_process_norm := nullif(v_result.result_data->>'process_number_normalized','');
    v_name := nullif(trim(v_result.student_name),'');
    v_name_norm := nullif(v_result.result_data->>'full_name_normalized','');
    v_birth_date := nullif(v_result.result_data->>'birth_date','')::date;
    v_sex := nullif(v_result.result_data->>'sex','');

    if v_name is null or v_name_norm is null then
      raise exception 'Os dados do aluno não permitem criar uma identidade permanente.';
    end if;
    if v_process_norm is not null and exists (
      select 1 from public.academic_history_students s
      where s.process_number_normalized = v_process_norm
    ) then
      raise exception 'Já existe uma identidade histórica com este número de processo. Pesquise e associe a identidade existente.';
    end if;

    insert into public.academic_history_students (
      process_number, process_number_normalized, full_name, full_name_normalized,
      birth_date, sex, identity_data, created_by
    ) values (
      v_process, v_process_norm, v_name, v_name_norm,
      v_birth_date, v_sex,
      jsonb_build_object(
        'created_from','academic_year_closure',
        'closure_id',v_review.closure_id,
        'current_student_id',v_review.current_student_id,
        'school_year',v_closure.school_year
      ),
      auth.uid()
    ) returning id into v_student_id;
  end if;

  insert into public.academic_history_student_links (
    academic_student_id,current_student_id,current_school_year,linked_by,link_method
  ) values (
    v_student_id,v_review.current_student_id,v_closure.school_year,auth.uid(),'manual'
  )
  on conflict (current_student_id,current_school_year) do nothing;

  if exists (
    select 1 from public.academic_history_student_links l
    where l.current_student_id = v_review.current_student_id
      and l.current_school_year = v_closure.school_year
      and l.academic_student_id <> v_student_id
  ) then
    raise exception 'Este aluno operacional já está associado a outra identidade histórica neste Ano Lectivo.';
  end if;

  update public.academic_year_results
     set academic_student_id = v_student_id,
         identity_status = case when p_resolution_type = 'create_new' then 'created_new' else 'linked' end
   where id = v_result.id;

  update public.academic_year_identity_reviews
     set selected_academic_student_id = v_student_id,
         resolution_type = p_resolution_type,
         review_status = 'resolved',
         decision_note = trim(p_decision_note),
         decided_by = auth.uid(),
         decided_at = now(),
         updated_at = now()
   where id = v_review.id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    v_review.closure_id,'academic_year_identity',v_review.current_student_id,
    'identity_resolved',
    jsonb_build_object('identity_status',v_result.identity_status),
    jsonb_build_object('academic_student_id',v_student_id,'resolution_type',p_resolution_type),
    trim(p_decision_note),auth.uid()
  );

  return jsonb_build_object(
    'academic_student_id',v_student_id,
    'resolution_type',p_resolution_type,
    'review_status','resolved'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_academic_history_row(p_row_id uuid, p_action text, p_student_id uuid DEFAULT NULL::uuid, p_current_student jsonb DEFAULT NULL::jsonb, p_new_student jsonb DEFAULT NULL::jsonb, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row public.academic_history_import_rows%rowtype;
  v_import_id uuid;
  v_import_status text;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem rever correspondências.';
  end if;
  if p_action not in ('confirmed_existing','create_new','rejected','duplicate') then
    raise exception 'Decisão de revisão inválida.';
  end if;

  select import_id into v_import_id
  from public.academic_history_import_rows
  where id = p_row_id;
  if not found then raise exception 'Linha de importação não encontrada.'; end if;

  -- Mesma ordem de bloqueio do commit: primeiro importação, depois linha.
  select import_status into v_import_status
  from public.academic_history_imports
  where id = v_import_id
  for update;
  if not found or v_import_status <> 'review' then
    raise exception 'A importação já não está em revisão; a decisão não pode ser alterada.';
  end if;

  select * into v_row
  from public.academic_history_import_rows
  where id = p_row_id and import_id = v_import_id
  for update;
  if not found then raise exception 'Linha de importação não encontrada.'; end if;

  if p_action = 'confirmed_existing' and p_student_id is null and
     (p_current_student is null or coalesce(p_current_student->>'id','') = '') then
    raise exception 'Seleccione uma identidade histórica ou um aluno actual.';
  end if;
  if p_action = 'create_new' and coalesce(p_new_student->>'full_name',v_row.source_full_name,'') = '' then
    raise exception 'Nome obrigatório para criar uma identidade.';
  end if;

  update public.academic_history_import_rows
  set match_status = p_action,
      proposed_student_id = case when p_action = 'confirmed_existing' then p_student_id else null end,
      raw_student_data = raw_student_data || jsonb_build_object(
        'review', jsonb_build_object(
          'current_student', case when p_action = 'confirmed_existing' then p_current_student else null end,
          'new_student', case when p_action = 'create_new' then p_new_student else null end
        )
      ),
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_note = p_note
  where id = p_row_id;

  insert into public.academic_history_audit_log
    (entity_type, entity_id, action, after_data, reason, actor_id)
  values
    ('import_row', p_row_id::text, 'matched',
     jsonb_build_object('decision',p_action,'student_id',p_student_id),
     p_note, auth.uid());
end;
$function$;
