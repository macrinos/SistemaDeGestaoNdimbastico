-- Restringe a reimportação segura à alteração exclusiva do turno.
-- A migração falha de forma segura se a implementação-base não for a esperada.
do $migration$
declare
  v_definition text;
  v_old text := $old$set shift = v_import.source_shift,
          import_id = p_import_id,
          import_row_id = v_row.id,
          source_file_name = v_import.file_name,
          source_sheet = v_row.source_sheet,
          source_row = v_row.source_row,
          source_record_key = p_import_id::text || ':' || v_row.source_sheet || ':' || v_row.source_row,
          updated_at = now()$old$;
  v_new text := 'set shift = v_import.source_shift';
  v_occurrences integer;
begin
  select pg_get_functiondef(
    'public.commit_academic_history_import(uuid)'::regprocedure
  ) into v_definition;

  if v_definition is null then
    raise exception 'A função public.commit_academic_history_import(uuid) não existe.';
  end if;

  v_occurrences :=
    (length(v_definition) - length(replace(v_definition, v_old, '')))
    / length(v_old);

  if v_occurrences <> 1 then
    raise exception
      'Esperava-se encontrar exactamente uma actualização ampla do turno; encontradas: %.',
      v_occurrences;
  end if;

  v_definition := replace(v_definition, v_old, v_new);

  if position(v_old in v_definition) > 0 then
    raise exception 'A substituição da actualização do turno não ficou completa.';
  end if;

  execute v_definition;
end;
$migration$;

-- Verificação estrutural: o ramo de mudança de turno só pode atribuir shift.
do $verification$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.commit_academic_history_import(uuid)'::regprocedure
  ) into v_definition;

  if position('set shift = v_import.source_shift' in v_definition) = 0
     or position('set shift = v_import.source_shift,' in v_definition) > 0
     or position('import_id = p_import_id' in v_definition) > 0
     or position('import_row_id = v_row.id' in v_definition) > 0
     or position('source_file_name = v_import.file_name' in v_definition) > 0
     or position('source_record_key = p_import_id::text' in v_definition) > 0 then
    raise exception 'A função não passou a verificação estrutural de actualização exclusiva do turno.';
  end if;
end;
$verification$;
