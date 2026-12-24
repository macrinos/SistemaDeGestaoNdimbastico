CREATE OR REPLACE FUNCTION private.rotate_academic_history_archive_batch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.file_sha256 is not null and new.file_sha256 is null then
    new.row_archive_batch_id := gen_random_uuid();
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.save_manual_academic_history_term_internal(p_current_student_id text, p_enrollment jsonb, p_grades jsonb, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_current_data jsonb;
  v_full_name text;
  v_process_number text;
  v_process_normalized text;
  v_name_normalized text;
  v_academic_student_id uuid;
  v_curriculum_id uuid;
  v_enrollment_id uuid;
  v_existing public.academic_history_enrollments%rowtype;
  v_class_code text;
  v_school_year text;
  v_learning_path text;
  v_foreign_language text;
  v_grade jsonb;
  v_code text;
  v_name text;
  v_variant text;
  v_mt1 numeric(5,2);
  v_mt2 numeric(5,2);
  v_mt3 numeric(5,2);
  v_mfd numeric(5,2);
  v_before jsonb;
  v_after jsonb;
  v_created boolean := false;
  v_existing_found boolean := false;
  v_grade_count integer := 0;
  v_attempt integer;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem editar Termos de Frequência.';
  end if;
  if nullif(trim(p_current_student_id),'') is null
     or jsonb_typeof(p_enrollment) is distinct from 'object'
     or jsonb_typeof(p_grades) is distinct from 'array'
     or jsonb_array_length(coalesce(p_grades,'[]'::jsonb))=0 then
    raise exception 'Dados incompletos para guardar o Termo de Frequência.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_current_student_id,0));
  select a.data into v_current_data
  from public.alunos a
  where a.id::text=p_current_student_id
  for update;
  if not found then
    raise exception 'O aluno actual seleccionado já não existe.';
  end if;
  v_full_name := coalesce(nullif(trim(v_current_data->>'nome'),''),'Aluno sem nome');
  v_process_number := nullif(trim(v_current_data->>'processo'),'');
  v_process_normalized := case when v_process_number is null then null else upper(regexp_replace(v_process_number,'[[:space:]]+','','g')) end;
  v_name_normalized := trim(upper(regexp_replace(
    translate(v_full_name,
      'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç',
      'AAAAAEEEEIIIIOOOOOUUUUCAAAAAEEEEIIIIOOOOOUUUUC'),
    '[^A-Z0-9]+',' ','g'
  )));

  v_class_code := nullif(trim(p_enrollment->>'class_code'),'');
  v_school_year := nullif(trim(p_enrollment->>'school_year'),'');
  if v_class_code is null or v_class_code not in ('7','8','EJA1') then
    raise exception 'Só é possível editar o histórico da 7.ª Classe, 8.ª Classe ou 1.º Ano EJA.';
  end if;
  if v_school_year is null then
    raise exception 'Indique o ano lectivo da matrícula histórica.';
  end if;
  v_learning_path := case when v_class_code='EJA1' then 'eja' else 'regular' end;
  v_foreign_language := case lower(coalesce(p_enrollment->>'foreign_language',''))
    when 'frances' then 'frances' when 'francês' then 'frances'
    when 'ingles' then 'ingles' when 'inglês' then 'ingles'
    else null end;
  if exists (
    select 1 from jsonb_array_elements(p_grades) supplied
    where supplied->>'discipline_code'='lingua_estrangeira'
  ) and v_foreign_language is null then
    raise exception 'Indique se o aluno frequentou Francês ou Inglês no ano histórico.';
  end if;

  select l.academic_student_id into v_academic_student_id
  from public.academic_history_student_links l
  where l.current_student_id=p_current_student_id
  order by (l.current_school_year=coalesce(v_current_data->>'anoLectivo','')) desc,
           l.linked_at desc
  limit 1
  for update;

  if v_academic_student_id is null then
    insert into public.academic_history_students (
      process_number,process_number_normalized,full_name,full_name_normalized,
      birth_date,sex,created_by
    ) values (
      v_process_number,
      v_process_normalized,
      v_full_name,
      v_name_normalized,
      case when coalesce(v_current_data->>'dnasc','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (v_current_data->>'dnasc')::date else null end,
      nullif(v_current_data->>'sexo',''),
      auth.uid()
    ) returning id into v_academic_student_id;

    insert into public.academic_history_student_links (
      academic_student_id,current_student_id,current_school_year,linked_by,link_method
    ) values (
      v_academic_student_id,p_current_student_id,
      coalesce(nullif(v_current_data->>'anoLectivo',''),v_school_year),
      auth.uid(),'manual'
    )
    on conflict (current_student_id,current_school_year) do nothing;

    select l.academic_student_id into v_academic_student_id
    from public.academic_history_student_links l
    where l.current_student_id=p_current_student_id
    order by (l.current_school_year=coalesce(v_current_data->>'anoLectivo','')) desc,
             l.linked_at desc
    limit 1;
  end if;

  if nullif(p_enrollment->>'enrollment_id','') is not null then
    select * into v_existing
    from public.academic_history_enrollments e
    where e.id=(p_enrollment->>'enrollment_id')::uuid
      and e.academic_student_id=v_academic_student_id
    for update;
    if not found then
      raise exception 'A matrícula histórica indicada não pertence a este aluno ou já não existe.';
    end if;
  else
    select * into v_existing
    from public.academic_history_enrollments e
    where e.academic_student_id=v_academic_student_id
      and e.class_code=v_class_code
      and e.school_year=v_school_year
    for update;
  end if;
  v_existing_found := found;

  if v_existing_found and v_existing.class_code=v_class_code and v_existing.school_year=v_school_year then
    v_curriculum_id := v_existing.curriculum_id;
  else
    select c.id into v_curriculum_id
    from public.academic_history_curricula c
    where c.learning_path=v_learning_path
      and c.class_code=v_class_code
      and c.is_active=true
      and (c.valid_from_school_year is null or c.valid_from_school_year<=v_school_year)
      and (c.valid_to_school_year is null or c.valid_to_school_year>=v_school_year)
    order by c.created_at desc
    limit 1;
  end if;
  if v_curriculum_id is null then
    raise exception 'Não existe currículo activo para a classe % no ano lectivo %.',v_class_code,v_school_year;
  end if;
  if exists (
    select 1 from public.academic_history_curriculum_disciplines d
    where d.curriculum_id=v_curriculum_id
      and d.required_for_enrollment=true
      and not exists (
        select 1 from jsonb_array_elements(p_grades) supplied
        where supplied->>'discipline_code'=d.discipline_code
      )
  ) then
    raise exception 'O Termo não contém todas as disciplinas obrigatórias do currículo da classe %.',v_class_code;
  end if;

  if v_existing_found then
    v_enrollment_id := v_existing.id;
    select jsonb_build_object(
      'enrollment',to_jsonb(v_existing),
      'grades',coalesce((select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type)
                         from public.academic_history_grades g where g.enrollment_id=v_existing.id),'[]'::jsonb)
    ) into v_before;
    if v_existing.class_code is distinct from v_class_code
       or v_existing.school_year is distinct from v_school_year then
      select coalesce(max(e.attempt_number),0)+1 into v_attempt
      from public.academic_history_enrollments e
      where e.academic_student_id=v_academic_student_id
        and e.class_code=v_class_code
        and e.id<>v_enrollment_id;
    end if;
    update public.academic_history_enrollments
       set class_code=v_class_code,
           school_year=v_school_year,
           attempt_number=coalesce(v_attempt,v_existing.attempt_number),
           learning_path=v_learning_path,
           group_name=nullif(trim(p_enrollment->>'group_name'),''),
           order_number=nullif(trim(p_enrollment->>'order_number'),''),
           order_number_source=case when nullif(trim(p_enrollment->>'order_number'),'') is null then null else 'manual' end,
           shift=nullif(trim(p_enrollment->>'shift'),''),
           foreign_language=v_foreign_language,
           curriculum_id=v_curriculum_id,
           record_source=case when record_source='manual' then 'manual' else record_source end,
           updated_at=now()
     where id=v_enrollment_id;
  else
    select coalesce(max(e.attempt_number),0)+1 into v_attempt
    from public.academic_history_enrollments e
    where e.academic_student_id=v_academic_student_id and e.class_code=v_class_code;
    insert into public.academic_history_enrollments (
      academic_student_id,curriculum_id,school_year,class_code,group_name,
      order_number,order_number_source,shift,learning_path,foreign_language,
      attempt_number,final_status,record_source,created_by
    ) values (
      v_academic_student_id,v_curriculum_id,v_school_year,v_class_code,
      nullif(trim(p_enrollment->>'group_name'),''),
      nullif(trim(p_enrollment->>'order_number'),''),
      case when nullif(trim(p_enrollment->>'order_number'),'') is null then null else 'manual' end,
      nullif(trim(p_enrollment->>'shift'),''),
      v_learning_path,v_foreign_language,
      v_attempt,'por_apurar','manual',auth.uid()
    ) returning id into v_enrollment_id;
    v_created := true;
    v_before := null;
  end if;

  for v_grade in select value from jsonb_array_elements(p_grades)
  loop
    v_code := nullif(trim(v_grade->>'discipline_code'),'');
    v_name := nullif(trim(v_grade->>'discipline_name'),'');
    if v_code is null or v_name is null then
      raise exception 'Cada disciplina deve ter código e designação.';
    end if;
    if not exists (
      select 1 from public.academic_history_curriculum_disciplines d
      where d.curriculum_id=v_curriculum_id and d.discipline_code=v_code
    ) then
      raise exception 'A disciplina % não pertence ao currículo da classe %.',v_name,v_class_code;
    end if;
    v_variant := case
      when v_code='lingua_estrangeira' then coalesce(
        case lower(coalesce(v_grade->>'discipline_variant',''))
          when 'frances' then 'frances' when 'francês' then 'frances'
          when 'ingles' then 'ingles' when 'inglês' then 'ingles' else null end,
        v_foreign_language
      )
      else '' end;
    if v_code='lingua_estrangeira' and v_variant is null then
      raise exception 'Indique se o aluno frequentou Francês ou Inglês no ano histórico.';
    end if;
    if v_code<>'lingua_estrangeira' then v_variant:=''; end if;

    if v_code='lingua_estrangeira' then
      update public.academic_history_grades g
         set discipline_variant=v_variant
       where g.enrollment_id=v_enrollment_id
         and g.discipline_code=v_code
         and g.discipline_variant=''
         and not exists (
           select 1 from public.academic_history_grades existing
           where existing.enrollment_id=g.enrollment_id
             and existing.discipline_code=g.discipline_code
             and existing.discipline_variant=v_variant
             and existing.grade_type=g.grade_type
         );
    end if;

    v_mt1 := nullif(trim(v_grade->>'mt1'),'')::numeric;
    v_mt2 := nullif(trim(v_grade->>'mt2'),'')::numeric;
    v_mt3 := nullif(trim(v_grade->>'mt3'),'')::numeric;
    if v_mt1 not between 0 and 20 or v_mt2 not between 0 and 20 or v_mt3 not between 0 and 20 then
      raise exception 'As notas de % têm de estar entre 0 e 20.',v_name;
    end if;
    v_mfd := case
      when v_mt1 is null and v_mt2 is null and v_mt3 is null then null
      else round((coalesce(v_mt1,0)+coalesce(v_mt2,0)+coalesce(v_mt3,0))/3,0)
    end;

    insert into public.academic_history_grades as current_grade (
      enrollment_id,discipline_code,discipline_name,grade_type,discipline_variant,
      grade_value,raw_value,raw_formula,is_applicable,grade_source,created_by
    ) values
      (v_enrollment_id,v_code,v_name,'MT1',v_variant,v_mt1,v_mt1::text,null,true,'manual',auth.uid()),
      (v_enrollment_id,v_code,v_name,'MT2',v_variant,v_mt2,v_mt2::text,null,true,'manual',auth.uid()),
      (v_enrollment_id,v_code,v_name,'MT3',v_variant,v_mt3,v_mt3::text,null,true,'manual',auth.uid()),
      (v_enrollment_id,v_code,v_name,'MFD',v_variant,v_mfd,v_mfd::text,'(MT1+MT2+MT3)/3; arredondamento padrão do sistema',true,'manual',auth.uid())
    on conflict (enrollment_id,discipline_code,discipline_variant,grade_type)
    do update set
      discipline_name=excluded.discipline_name,
      grade_value=excluded.grade_value,
      raw_value=excluded.raw_value,
      raw_formula=excluded.raw_formula,
      grade_source=case when current_grade.grade_value is distinct from excluded.grade_value then 'manual' else current_grade.grade_source end;
    v_grade_count := v_grade_count+1;
  end loop;

  select jsonb_build_object(
    'enrollment',to_jsonb(e),
    'grades',coalesce((select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type)
                       from public.academic_history_grades g where g.enrollment_id=e.id),'[]'::jsonb)
  ) into v_after
  from public.academic_history_enrollments e where e.id=v_enrollment_id;

  insert into public.academic_history_audit_log (
    entity_type,entity_id,action,before_data,after_data,reason,actor_id
  ) values (
    'academic_history_enrollment',v_enrollment_id::text,
    case when v_created then 'created' else 'corrected' end,
    v_before,v_after,
    coalesce(nullif(trim(p_reason),''),'Edição manual no Termo de Frequência'),
    auth.uid()
  );

  return jsonb_build_object(
    'enrollment_id',v_enrollment_id,
    'academic_student_id',v_academic_student_id,
    'created',v_created,
    'grades_updated',v_grade_count,
    'mfd_formula','(MT1+MT2+MT3)/3'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.sge_guard_note_deadline_and_dropout()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_grade_keys text[] := ARRAY[
    'mac1', 'npt1', 'mt1',
    'mac2', 'npt2', 'mt2',
    'mac3', 'npt3', 'mt3',
    'ne', 'rec'
  ];
  v_key text;
  v_old_value jsonb;
  v_new_value jsonb;
  v_note_changed boolean := false;
  v_max_dropout_tri integer := NULL;
  v_dropout_enabled boolean := false;
  v_dropout_tri integer := NULL;
  v_deadline_text text := NULL;
  v_deadline_date date := NULL;
  v_now_luanda timestamp without time zone;
BEGIN
  -- Every stored note must remain a JSON object, including during reset.
  IF NEW.data IS NULL OR jsonb_typeof(NEW.data) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'SGE_NOTE_DATA_INVALID',
      DETAIL = 'Os dados da nota têm de ser um objecto JSON válido.';
  END IF;

  -- Preserve the existing, explicitly scoped system-reset bypass.
  IF current_setting('sge.allow_reset', true) = 'on' THEN
    RETURN NEW;
  END IF;

  FOREACH v_key IN ARRAY v_grade_keys LOOP
    v_old_value := NULL;
    IF TG_OP = 'UPDATE' THEN
      v_old_value := NULLIF(OLD.data -> v_key, 'null'::jsonb);
    END IF;
    v_new_value := NULLIF(NEW.data -> v_key, 'null'::jsonb);

    IF TG_OP = 'INSERT' THEN
      -- An empty note row is not a grade launch.
      IF v_new_value IS NOT NULL
         AND NULLIF(btrim(v_new_value #>> '{}'), '') IS NOT NULL THEN
        v_note_changed := true;
        IF v_key ~ '^(mac|npt|mt)[1-3]$' THEN
          v_max_dropout_tri := GREATEST(
            COALESCE(v_max_dropout_tri, 0),
            right(v_key, 1)::integer
          );
        END IF;
      END IF;
    ELSIF v_old_value IS DISTINCT FROM v_new_value THEN
      -- A changed grade includes edits and clearing an existing grade.
      v_note_changed := true;
      IF v_key ~ '^(mac|npt|mt)[1-3]$' THEN
        v_max_dropout_tri := GREATEST(
          COALESCE(v_max_dropout_tri, 0),
          right(v_key, 1)::integer
        );
      END IF;
    END IF;
  END LOOP;

  -- A identidade de uma nota não pode ser deslocada para outro aluno,
  -- disciplina ou ano lectivo por um UPDATE. Campos legados nulos podem ser
  -- preenchidos, mas uma identidade já definida torna-se imutável.
  IF TG_OP = 'UPDATE' THEN
    IF NULLIF(btrim(OLD.data ->> 'alunoId'), '') IS NOT NULL
       AND NEW.data ->> 'alunoId' IS DISTINCT FROM OLD.data ->> 'alunoId' THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'SGE_NOTE_IDENTITY_IMMUTABLE',
        DETAIL = 'O aluno associado a uma nota existente não pode ser alterado.';
    END IF;
    IF NULLIF(btrim(OLD.data ->> 'disciplina'), '') IS NOT NULL
       AND NEW.data ->> 'disciplina' IS DISTINCT FROM OLD.data ->> 'disciplina' THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'SGE_NOTE_IDENTITY_IMMUTABLE',
        DETAIL = 'A disciplina associada a uma nota existente não pode ser alterada.';
    END IF;
    IF NULLIF(btrim(OLD.data ->> 'anoLectivo'), '') IS NOT NULL
       AND NEW.data ->> 'anoLectivo' IS DISTINCT FROM OLD.data ->> 'anoLectivo' THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'SGE_NOTE_IDENTITY_IMMUTABLE',
        DETAIL = 'O ano lectivo associado a uma nota existente não pode ser alterado.';
    END IF;
  END IF;

  IF v_note_changed AND (
    NULLIF(btrim(NEW.data ->> 'alunoId'), '') IS NULL
    OR NULLIF(btrim(NEW.data ->> 'disciplina'), '') IS NULL
    OR NULLIF(btrim(NEW.data ->> 'anoLectivo'), '') IS NULL
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'SGE_NOTE_IDENTITY_REQUIRED',
      DETAIL = 'Uma nota com classificações tem de identificar o aluno, a disciplina e o ano lectivo, tanto na criação como na actualização.';
  END IF;

  IF NOT v_note_changed THEN
    RETURN NEW;
  END IF;

  -- The manual dropout lock is shared with the existing UI setting.
  -- NE and REC are deliberately excluded from the dropout restriction,
  -- matching saveNota()/salvarNotaLocal() in the client.
  IF current_setting('sge.allow_xlsm_import', true) IS DISTINCT FROM 'on'
     AND v_max_dropout_tri IS NOT NULL
     AND NULLIF(btrim(NEW.data ->> 'alunoId'), '') IS NOT NULL THEN

    SELECT COALESCE(c.data ->> 'bloqueado' = 'true', false)
      INTO v_dropout_enabled
      FROM public.cfg AS c
     WHERE c.id = 'desistidos_bloqueio';

    IF COALESCE(v_dropout_enabled, false) THEN
      SELECT CASE
               WHEN COALESCE(a.data ->> '_desistidoTri', '') ~ '^[1-3]$'
                 THEN (a.data ->> '_desistidoTri')::integer
               ELSE NULL
             END
        INTO v_dropout_tri
        FROM public.alunos AS a
       WHERE a.id = NEW.data ->> 'alunoId';

      IF v_dropout_tri IS NOT NULL
         AND v_max_dropout_tri >= v_dropout_tri THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DROPOUT_BLOCKED',
          DETAIL = 'O aluno está marcado como desistente e o bloqueio de edição está activo para este trimestre.';
      END IF;
    END IF;
  END IF;

  -- The configured deadline is stored in cfg.main.data.v.prazoLancamento.
  -- Compare against Angola local time, independently of the device timezone.
  -- Active administrators retain the same deadline exemption as the UI.
  IF NOT private.is_admin() THEN
    SELECT NULLIF(btrim(c.data #>> '{v,prazoLancamento}'), '')
      INTO v_deadline_text
      FROM public.cfg AS c
     WHERE c.id = 'main';

    -- A ausência de prazo é válida; qualquer valor preenchido tem de ser uma
    -- data civil real. Uma configuração inválida bloqueia a alteração de notas.
    IF v_deadline_text IS NOT NULL THEN
      IF v_deadline_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END IF;

      BEGIN
        v_deadline_date := v_deadline_text::date;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END;

      IF v_deadline_date IS NULL THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END IF;

      v_now_luanda := clock_timestamp() AT TIME ZONE 'Africa/Luanda';

      IF v_now_luanda > (v_deadline_date + time '23:59:59.999999') THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_EXPIRED',
          DETAIL = 'O prazo de lançamento de notas terminou. Contacte o administrador.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.teacher_has_assignment(p_class text, p_turma text, p_disciplina text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.teacher_permissions tp
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(tp.data->'assignments') = 'array' then tp.data->'assignments'
        else '[]'::jsonb
      end
    ) as assignment(item)
    where tp.user_id = (select auth.uid())
      and assignment.item->>'classe' = p_class
      and upper(coalesce(assignment.item->>'turma', '')) = upper(coalesce(p_turma, ''))
      and (
        p_disciplina is null
        or private.normalize_teacher_disc(assignment.item->>'disciplina')
           = private.normalize_teacher_disc(p_disciplina)
      )
  );
$function$;
