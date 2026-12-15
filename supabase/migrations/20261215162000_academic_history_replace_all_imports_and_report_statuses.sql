-- Reimportação substitutiva integral por ano/classe/turma/turno.
-- Uma nova versão substitui todas as importações anteriores da mesma origem.
-- A operação é atómica; identidades centrais dos alunos e ligações actuais são preservadas.

create or replace function private.replace_academic_history_import_with_rows(p_metadata jsonb,p_rows jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_import_id uuid;
  v_import_ids uuid[];
  v_before jsonb;
  v_class text;
  v_year text;
  v_group text;
  v_shift text;
  v_deleted_grades integer := 0;
  v_deleted_enrollments integer := 0;
  v_deleted_rows integer := 0;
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

  -- Serializa reimportações simultâneas da mesma combinação académica.
  perform pg_advisory_xact_lock(hashtextextended(
    concat_ws('|','academic-history-reimport',v_class,v_year,coalesce(v_group,''),coalesce(v_shift,'')),0
  ));

  -- Bloqueia todos os registos anteriores exactamente da mesma origem.
  perform i.id
    from public.academic_history_imports i
   where i.source_class_code=v_class
     and i.source_school_year=v_year
     and coalesce(i.source_group,'')=coalesce(v_group,'')
     and coalesce(i.source_shift,'')=coalesce(v_shift,'')
   order by i.created_at, i.id
   for update;

  select array_agg(i.id order by i.created_at, i.id)
    into v_import_ids
    from public.academic_history_imports i
   where i.source_class_code=v_class
     and i.source_school_year=v_year
     and coalesce(i.source_group,'')=coalesce(v_group,'')
     and coalesce(i.source_shift,'')=coalesce(v_shift,'');

  if coalesce(cardinality(v_import_ids),0)>0 then
    -- Mantém um único registo de importação (o mais recentemente actualizado).
    select i.id into v_import_id
      from public.academic_history_imports i
     where i.id=any(v_import_ids)
     order by i.updated_at desc nulls last, i.created_at desc, i.id desc
     limit 1;

    -- Regista cada versão anterior antes de remover os seus dados dependentes.
    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    select 'import',i.id::text,'replaced',to_jsonb(i),
      jsonb_build_object(
        'replacement_file',p_metadata->>'file_name',
        'school_year',v_year,'class_code',v_class,'group_name',v_group,'shift',v_shift
      ),
      'Importação substituída por nova versão da mesma combinação ano/classe/turma/turno.',auth.uid()
    from public.academic_history_imports i
    where i.id=any(v_import_ids);

    -- As FKs são RESTRICT: eliminar primeiro classificações, depois matrículas e linhas.
    delete from public.academic_history_grades g
     using public.academic_history_enrollments e
     where g.enrollment_id=e.id and e.import_id=any(v_import_ids);
    get diagnostics v_deleted_grades = row_count;

    delete from public.academic_history_enrollments
     where import_id=any(v_import_ids);
    get diagnostics v_deleted_enrollments = row_count;

    delete from public.academic_history_import_rows
     where import_id=any(v_import_ids);
    get diagnostics v_deleted_rows = row_count;

    -- Remove cabeçalhos redundantes; conserva apenas o registo que será reutilizado.
    delete from public.academic_history_imports
     where id=any(v_import_ids) and id<>v_import_id;

    select to_jsonb(i) into v_before
      from public.academic_history_imports i where i.id=v_import_id;

    -- Libertar primeiro a assinatura anterior para respeitar eventual índice único.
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
           notes=concat_ws(E'\\n',nullif(notes,''),'Todas as versões anteriores desta turma foram substituídas em '||now()::text||
             '. Removidos: '||v_deleted_rows||' linhas, '||v_deleted_enrollments||' matrículas e '||v_deleted_grades||' classificações.'),
           committed_at=null,committed_by=null,updated_at=now()
     where id=v_import_id;

    update public.academic_history_imports
       set file_sha256=lower(p_metadata->>'file_sha256')
     where id=v_import_id;

    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    values
      ('import',v_import_id::text,'updated',v_before,
       jsonb_build_object(
         'file_name',p_metadata->>'file_name',
         'file_sha256',lower(p_metadata->>'file_sha256'),
         'source_class_code',v_class,'source_school_year',v_year,
         'source_group',v_group,'source_shift',v_shift,
         'replaced_import_ids',to_jsonb(v_import_ids),
         'deleted_import_rows',v_deleted_rows,
         'deleted_enrollments',v_deleted_enrollments,
         'deleted_grades',v_deleted_grades
       ),
       'Reimportação integral: todas as importações anteriores da mesma origem foram substituídas.',auth.uid());
  else
    v_import_id := public.create_academic_history_import(p_metadata);
  end if;

  perform public.stage_academic_history_rows(v_import_id,p_rows);
  return v_import_id;
end;
$function$;

revoke all on function private.replace_academic_history_import_with_rows(jsonb,jsonb) from public,anon;
grant execute on function private.replace_academic_history_import_with_rows(jsonb,jsonb) to authenticated;

create or replace function public.replace_academic_history_import_with_rows(p_metadata jsonb,p_rows jsonb)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.replace_academic_history_import_with_rows(p_metadata,p_rows);
$function$;

revoke all on function public.replace_academic_history_import_with_rows(jsonb,jsonb) from public,anon;
grant execute on function public.replace_academic_history_import_with_rows(jsonb,jsonb) to authenticated;

-- Relatório agregado: totais por estado e detalhe de todas as linhas não copiadas.
create or replace function public.get_academic_history_import_report()
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, private, pg_temp
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar o relatório de importações.';
  end if;

  with row_stats as (
    select r.import_id,
      count(*)::integer as total,
      count(*) filter (where r.match_status='committed')::integer as copied,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'classCode',i.source_class_code,
        'group',coalesce(i.source_group,'—'),
        'year',i.source_school_year
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status='rejected'
          and r.review_note ilike '%Ignorado automaticamente: aluno não encontrado na lista actual do sistema%'
      ),'[]'::jsonb) as missing,
      coalesce(jsonb_agg(jsonb_build_object(
        'sourceRow',r.source_row,
        'sourceSheet',r.source_sheet,
        'processNumber',coalesce(r.source_process_number,''),
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'status',coalesce(r.match_status,'<NULL>'),
        'reason',coalesce(nullif(btrim(r.review_note),''),'Sem motivo registado')
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status is distinct from 'committed'
      ),'[]'::jsonb) as exceptions
    from public.academic_history_import_rows r
    join public.academic_history_imports i on i.id=r.import_id
    group by r.import_id
  ),
  status_stats as (
    select r.import_id,
      jsonb_object_agg(coalesce(r.match_status,'<NULL>'),s.amount) as status_counts
    from public.academic_history_import_rows r
    join (
      select import_id,match_status,count(*)::integer as amount
      from public.academic_history_import_rows
      group by import_id,match_status
    ) s on s.import_id=r.import_id and s.match_status is not distinct from r.match_status
    group by r.import_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,
    'fileName',i.file_name,
    'year',coalesce(i.source_school_year,''),
    'classCode',coalesce(i.source_class_code,''),
    'group',coalesce(i.source_group,''),
    'shift',coalesce(i.source_shift,''),
    'total',coalesce(rs.total,0),
    'copied',coalesce(rs.copied,0),
    'missing',coalesce(rs.missing,'[]'::jsonb),
    'statusCounts',coalesce(ss.status_counts,'{}'::jsonb),
    'exceptions',coalesce(rs.exceptions,'[]'::jsonb)
  ) order by i.source_school_year,i.source_class_code,i.source_group,i.source_shift,i.created_at),'[]'::jsonb)
    into v_result
    from public.academic_history_imports i
    left join row_stats rs on rs.import_id=i.id
    left join status_stats ss on ss.import_id=i.id;

  return v_result;
end;
$function$;

revoke all on function public.get_academic_history_import_report() from public,anon;
grant execute on function public.get_academic_history_import_report() to authenticated;
