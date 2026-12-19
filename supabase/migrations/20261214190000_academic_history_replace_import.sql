-- Reimportação substitutiva por origem (classe/ano/turma/turno).
-- A operação é transaccional: remove apenas os registos produzidos pela importação
-- anterior da mesma origem e prepara integralmente o novo ficheiro.
create or replace function public.replace_academic_history_import_with_rows(
  p_metadata jsonb,
  p_rows jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_import public.academic_history_imports%rowtype;
  v_import_id uuid;
  v_before jsonb;
  v_class text;
  v_year text;
  v_group text;
  v_shift text;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem actualizar históricos escolares.';
  end if;
  if coalesce(p_metadata->>'file_name','') = ''
     or nullif(p_metadata->>'source_class_code','') is null
     or nullif(p_metadata->>'source_school_year','') is null then
    raise exception 'Ficheiro, classe e ano lectivo são obrigatórios.';
  end if;
  if nullif(p_metadata->>'file_sha256','') is null
     or (p_metadata->>'file_sha256') !~ '^[0-9a-fA-F]{64}$' then
    raise exception 'A assinatura SHA-256 do ficheiro é inválida.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' or jsonb_array_length(p_rows)=0 then
    raise exception 'O ficheiro não contém linhas de alunos para actualizar.';
  end if;

  v_class := p_metadata->>'source_class_code';
  v_year := p_metadata->>'source_school_year';
  v_group := nullif(trim(p_metadata->>'source_group'),'');
  v_shift := nullif(trim(p_metadata->>'source_shift'),'');

  perform pg_advisory_xact_lock(hashtextextended(
    concat_ws('|','academic-history-reimport',v_class,v_year,coalesce(v_group,''),coalesce(v_shift,'')),0
  ));

  select * into v_import
    from public.academic_history_imports i
   where i.source_class_code=v_class
     and i.source_school_year=v_year
     and i.import_status in ('review','committed')
     and (
       i.file_name=p_metadata->>'file_name'
       or (
         coalesce(i.source_group,'')=coalesce(v_group,'')
         and coalesce(i.source_shift,'')=coalesce(v_shift,'')
       )
     )
   order by
     case when i.file_name=p_metadata->>'file_name' then 0 else 1 end,
     i.updated_at desc
   limit 1
   for update;

  if found then
    v_import_id := v_import.id;
    v_before := to_jsonb(v_import);

    -- Apagar primeiro as classificações e matrículas pertencentes a esta origem.
    -- As identidades dos alunos e ligações ao sistema actual são preservadas.
    delete from public.academic_history_grades g
     using public.academic_history_enrollments e
     where g.enrollment_id=e.id and e.import_id=v_import_id;

    delete from public.academic_history_enrollments
     where import_id=v_import_id;

    delete from public.academic_history_import_rows
     where import_id=v_import_id;

    -- Libertar a assinatura antiga antes de guardar a nova (índice SHA único).
    update public.academic_history_imports
       set file_sha256=null,
           file_name=p_metadata->>'file_name',
           file_size_bytes=nullif(p_metadata->>'file_size_bytes','')::bigint,
           source_system='excel_xlsm',
           source_school_year=v_year,
           source_class_code=v_class,
           source_group=v_group,
           source_shift=v_shift,
           import_status='parsing',
           total_rows=0,accepted_rows=0,rejected_rows=0,duplicate_rows=0,
           parser_version=coalesce(p_metadata->>'parser_version','academic-history-xlsm/1.0.0'),
           notes=concat_ws(E'\n',nullif(notes,''),'Dados substituídos por nova leitura integral do ficheiro em '||now()::text||'.'),
           committed_at=null,committed_by=null,updated_at=now()
     where id=v_import_id;

    update public.academic_history_imports
       set file_sha256=lower(p_metadata->>'file_sha256')
     where id=v_import_id;

    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    values
      ('import',v_import_id::text,'updated',v_before,
       jsonb_build_object('file_name',p_metadata->>'file_name','file_sha256',lower(p_metadata->>'file_sha256'),
         'source_class_code',v_class,'source_school_year',v_year,'source_group',v_group,'source_shift',v_shift),
       'Reimportação substitutiva: classificações e matrículas da origem anterior foram substituídas.',auth.uid());
  else
    v_import_id := public.create_academic_history_import(p_metadata);
  end if;

  perform public.stage_academic_history_rows(v_import_id,p_rows);
  return v_import_id;
end;
$$;

revoke all on function public.replace_academic_history_import_with_rows(jsonb,jsonb) from public,anon;
grant execute on function public.replace_academic_history_import_with_rows(jsonb,jsonb) to authenticated;
