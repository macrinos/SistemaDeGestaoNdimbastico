-- Restringe a reimportação de matrículas existentes à alteração exclusiva do turno.
-- A migração normaliza CRLF para LF e falha de forma segura se a função-base
-- não corresponder à implementação verificada na base de destino.
do $migration$
declare
  v_definition text;
  v_old_conflict text := $old$
    on conflict (academic_student_id,class_code,school_year)
    do update set
      import_id=excluded.import_id,
      import_row_id=excluded.import_row_id,
      curriculum_id=excluded.curriculum_id,
      group_name=excluded.group_name,
      order_number=excluded.order_number,
      order_number_source=excluded.order_number_source,
      shift=excluded.shift,
      learning_path=excluded.learning_path,
      foreign_language=excluded.foreign_language,
      final_status=excluded.final_status,
      final_observation=excluded.final_observation,
      source_file_name=excluded.source_file_name,
      source_sheet=excluded.source_sheet,
      source_row=excluded.source_row,
      source_record_key=excluded.source_record_key
    returning id into v_enrollment_id;$old$;
  v_new_conflict text := $new$
    on conflict (academic_student_id,class_code,school_year)
    do nothing
    returning id into v_enrollment_id;

    if v_enrollment_id is null then
      select e.id into v_enrollment_id
      from public.academic_history_enrollments e
      where e.academic_student_id = v_student_id
        and e.class_code = v_import.source_class_code
        and e.school_year = v_import.source_school_year
      for update;

      if not found then
        raise exception 'A matrícula existente não pôde ser localizada para actualizar o turno.';
      end if;

      if nullif(btrim(coalesce(v_import.source_group,'')),'') is null
         or nullif(btrim(coalesce((select e.group_name from public.academic_history_enrollments e where e.id = v_enrollment_id),'')),'') is null
         or upper(btrim((select e.group_name from public.academic_history_enrollments e where e.id = v_enrollment_id)))
            <> upper(btrim(v_import.source_group)) then
        raise exception 'A turma existente não coincide com a turma da reimportação; nenhuma informação foi alterada.';
      end if;

      if nullif(btrim(coalesce(v_import.source_shift,'')),'') is null
         or lower(btrim((select e.shift from public.academic_history_enrollments e where e.id = v_enrollment_id)))
            = lower(btrim(v_import.source_shift)) then
        raise exception 'A matrícula existente não apresenta uma mudança válida de turno; nenhuma informação foi alterada.';
      end if;

      update public.academic_history_enrollments
      set shift = v_import.source_shift
      where id = v_enrollment_id;

      v_shift_only := true;
    end if;$new$;
  v_occurrences integer;
  v_old_shift_update text := $old_shift$
    if v_shift_update then
      -- Mudança segura de turno: preservar a matrícula e todas as classificações.
      update public.academic_history_enrollments
      set shift = v_import.source_shift,
          import_id = p_import_id,
          import_row_id = v_row.id,
          source_file_name = v_import.file_name,
          source_sheet = v_row.source_sheet,
          source_row = v_row.source_row,
          source_record_key = p_import_id::text || ':' || v_row.source_sheet || ':' || v_row.source_row,
          updated_at = now()
      where id = v_enrollment_id;
    else
$old_shift$;
  v_new_shift_update text := $new_shift$
    if v_shift_update then
      update public.academic_history_enrollments
      set shift = v_import.source_shift
      where id = v_enrollment_id;
    else
$new_shift$;
begin
  select replace(
    pg_get_functiondef('public.commit_academic_history_import(uuid)'::regprocedure),
    E'\r\n',
    E'\n'
  ) into v_definition;

  if v_definition is null then
    raise exception 'A função public.commit_academic_history_import(uuid) não existe.';
  end if;

  v_occurrences :=
    (length(v_definition) - length(replace(v_definition, v_old_conflict, '')))
    / length(v_old_conflict);

  if v_occurrences <> 1 then
    raise exception
      'Esperava-se encontrar exactamente um bloco ON CONFLICT amplo; encontrados: %.',
      v_occurrences;
  end if;

  v_definition := replace(v_definition, v_old_conflict, v_new_conflict);

  if position('v_shift_only boolean := false;' in v_definition) > 0 then
    raise exception 'A variável de controlo de turno já existe; revisão manual necessária.';
  end if;

  v_occurrences := (length(v_definition) - length(replace(v_definition, '  v_grade_count integer := 0;', ''))) / length('  v_grade_count integer := 0;');
  if v_occurrences <> 1 then
    raise exception 'Não foi encontrada exactamente uma declaração do contador de classificações.';
  end if;
  v_definition := replace(
    v_definition,
    '  v_grade_count integer := 0;',
    '  v_grade_count integer := 0;' || E'\n' ||
    '  v_shift_only boolean := false;'
  );

  v_occurrences := (length(v_definition) - length(replace(v_definition, '    insert into public.academic_history_enrollments (', ''))) / length('    insert into public.academic_history_enrollments (');
  if v_occurrences <> 1 then
    raise exception 'Não foi encontrado exactamente um ponto de inserção da matrícula.';
  end if;
  v_definition := replace(
    v_definition,
    '    insert into public.academic_history_enrollments (',
    '    v_shift_only := false;' || E'\n' ||
    '    insert into public.academic_history_enrollments ('
  );

  v_occurrences := (length(v_definition) - length(replace(
    v_definition,
    '    perform private.clear_academic_history_enrollment_grades(v_enrollment_id);' || E'\n' ||
    E'\n' || '    for v_grade in',
    ''
  ))) / length(
    '    perform private.clear_academic_history_enrollment_grades(v_enrollment_id);' || E'\n' ||
    E'\n' || '    for v_grade in'
  );
  if v_occurrences <> 1 then
    raise exception 'Não foi encontrado exactamente um bloco de substituição das classificações.';
  end if;
  v_definition := replace(
    v_definition,
    '    perform private.clear_academic_history_enrollment_grades(v_enrollment_id);' || E'\n' ||
    E'\n' || '    for v_grade in',
    '    if not v_shift_only then' || E'\n' ||
    '      perform private.clear_academic_history_enrollment_grades(v_enrollment_id);' || E'\n' ||
    E'\n' || '      for v_grade in'
  );

  v_occurrences := (length(v_definition) - length(replace(
    v_definition,
    '      v_grade_count := v_grade_count + 1;' || E'\n' ||
    '    end loop;',
    ''
  ))) / length('      v_grade_count := v_grade_count + 1;' || E'\n' || '    end loop;');
  if v_occurrences <> 1 then
    raise exception 'Não foi encontrado exactamente o fim do ciclo de gravação das classificações.';
  end if;
  v_definition := replace(
    v_definition,
    '      v_grade_count := v_grade_count + 1;' || E'\n' ||
    '    end loop;',
    '        v_grade_count := v_grade_count + 1;' || E'\n' ||
    '      end loop;' || E'\n' ||
    '    end if;'
  );

  if position('v_shift_only boolean := false;' in v_definition) > 0 then
    -- A versão já protegida está instalada; manter a função sem alterações.
    null;
  elsif position('v_shift_update boolean := false;' in v_definition) > 0 then
    -- Compatibilidade com a função criada pela migração 20261226150000:
    -- conserva a validação de turma/turno e o bloqueio da regravação de notas,
    -- mas restringe o UPDATE da matrícula exclusivamente à coluna shift.
    v_occurrences :=
      (length(v_definition) - length(replace(v_definition, v_old_shift_update, '')))
      / length(v_old_shift_update);
    if v_occurrences <> 1 then
      raise exception
        'Esperava-se encontrar exactamente um bloco de actualização de turno; encontrados: %.',
        v_occurrences;
    end if;
    v_definition := replace(v_definition, v_old_shift_update, v_new_shift_update);
  else
  v_occurrences :=
    (length(v_definition) - length(replace(v_definition, v_old_conflict, '')))
    / length(v_old_conflict);

  if v_occurrences <> 1 then
    raise exception
      'Esperava-se encontrar exactamente um bloco ON CONFLICT amplo; encontrados: %.',
      v_occurrences;
  end if;

  v_definition := replace(v_definition, v_old_conflict, v_new_conflict);

  if position('v_shift_only boolean := false;' in v_definition) > 0 then
    raise exception 'A variável de controlo de turno já existe; revisão manual necessária.';
  end if;

  v_occurrences := (length(v_definition) - length(replace(v_definition, '  v_grade_count integer := 0;', ''))) / length('  v_grade_count integer := 0;');
  if v_occurrences <> 1 then
    raise exception 'Não foi encontrada exactamente uma declaração do contador de classificações.';
  end if;
  v_definition := replace(
    v_definition,
    '  v_grade_count integer := 0;',
    '  v_grade_count integer := 0;' || E'\n' ||
    '  v_shift_only boolean := false;'
  );

  v_occurrences := (length(v_definition) - length(replace(v_definition, '    insert into public.academic_history_enrollments (', ''))) / length('    insert into public.academic_history_enrollments (');
  if v_occurrences <> 1 then
    raise exception 'Não foi encontrado exactamente um ponto de inserção da matrícula.';
  end if;
  v_definition := replace(
    v_definition,
    '    insert into public.academic_history_enrollments (',
    '    v_shift_only := false;' || E'\n' ||
    '    insert into public.academic_history_enrollments ('
  );

  v_occurrences := (length(v_definition) - length(replace(
    v_definition,
    '    perform private.clear_academic_history_enrollment_grades(v_enrollment_id);' || E'\n' ||
    E'\n' || '    for v_grade in',
    ''
  ))) / length(
    '    perform private.clear_academic_history_enrollment_grades(v_enrollment_id);' || E'\n' ||
    E'\n' || '    for v_grade in'
  );
  if v_occurrences <> 1 then
    raise exception 'Não foi encontrado exactamente um bloco de substituição das classificações.';
  end if;
  v_definition := replace(
    v_definition,
    '    perform private.clear_academic_history_enrollment_grades(v_enrollment_id);' || E'\n' ||
    E'\n' || '    for v_grade in',
    '    if not v_shift_only then' || E'\n' ||
    '      perform private.clear_academic_history_enrollment_grades(v_enrollment_id);' || E'\n' ||
    E'\n' || '      for v_grade in'
  );

  v_occurrences := (length(v_definition) - length(replace(
    v_definition,
    '      v_grade_count := v_grade_count + 1;' || E'\n' ||
    '    end loop;',
    ''
  ))) / length('      v_grade_count := v_grade_count + 1;' || E'\n' || '    end loop;');
  if v_occurrences <> 1 then
    raise exception 'Não foi encontrado exactamente o fim do ciclo de gravação das classificações.';
  end if;
  v_definition := replace(
    v_definition,
    '      v_grade_count := v_grade_count + 1;' || E'\n' ||
    '    end loop;',
    '        v_grade_count := v_grade_count + 1;' || E'\n' ||
    '      end loop;' || E'\n' ||
    '    end if;'
  );
  end if;

  if (position('if not v_shift_only then' in v_definition) = 0
      and position('if not v_shift_update then' in v_definition) = 0)
     or position('v_grade_count := v_grade_count + 1;' in v_definition) = 0
     or position('set shift = v_import.source_shift' in v_definition) = 0
     or position('set shift = v_import.source_shift,' in v_definition) > 0
     or position('on conflict (academic_student_id,class_code,school_year)' || E'\n' || '    do update set' in v_definition) > 0 then
    raise exception 'A protecção das classificações ou a actualização exclusiva do turno não foi instalada.';
  end if;

  execute v_definition;
end;
$migration$;

-- Verificação estrutural pós-instalação.
do $verification$
declare
  v_definition text;
begin
  select replace(
    pg_get_functiondef('public.commit_academic_history_import(uuid)'::regprocedure),
    E'\r\n',
    E'\n'
  ) into v_definition;

  if position('set shift = v_import.source_shift' in v_definition) = 0
     or position('set shift = v_import.source_shift,' in v_definition) > 0
     or position('private.clear_academic_history_enrollment_grades(v_enrollment_id)' in v_definition) = 0
     or (position('if not v_shift_only then' in v_definition) = 0
         and position('if not v_shift_update then' in v_definition) = 0)
     or position('on conflict (academic_student_id,class_code,school_year)' || E'\n' || '    do update set' in v_definition) > 0 then
    raise exception 'A função não passou a verificação estrutural da actualização exclusiva do turno.';
  end if;
end;
$verification$;
