-- Elimina uma importação em revisão apenas quando ainda não gravou
-- qualquer matrícula histórica. Nunca remove dados académicos confirmados.
create or replace function public.delete_academic_history_import_pending(p_import_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_import public.academic_history_imports%rowtype;
  v_deleted_rows integer := 0;
  v_preserved_rows integer := 0;
  v_preserved_enrollments integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem eliminar importações.';
  end if;
  select * into v_import from public.academic_history_imports where id=p_import_id for update;
  if not found then raise exception 'Importação não encontrada.'; end if;
  if v_import.import_status <> 'review' then
    raise exception 'Só é possível limpar importações que ainda estejam em revisão.';
  end if;

  select count(*) into v_preserved_enrollments
    from public.academic_history_enrollments where import_id=p_import_id;

  -- Remove todas as linhas que ainda não produziram matrícula. Linhas com
  -- matrícula ficam intactas, incluindo as respectivas classificações.
  delete from public.academic_history_import_rows r
   where r.import_id=p_import_id
     and not exists (
       select 1 from public.academic_history_enrollments e where e.import_row_id=r.id
     );
  get diagnostics v_deleted_rows = row_count;

  if v_preserved_enrollments > 0 then
    select count(*) into v_preserved_rows
      from public.academic_history_import_rows where import_id=p_import_id;
    update public.academic_history_imports
       set import_status='committed',
           file_sha256=null,
           total_rows=v_preserved_rows,
           committed_at=coalesce(committed_at,now()),
           committed_by=coalesce(committed_by,auth.uid()),
           notes=concat_ws(E'\n',nullif(notes,''),'Linhas pendentes removidas a pedido da Secretaria; históricos já gravados preservados.'),
           updated_at=now()
     where id=p_import_id;
  else
    delete from public.academic_history_imports where id=p_import_id;
  end if;

  return jsonb_build_object(
    'deleted_rows',v_deleted_rows,
    'preserved_enrollments',v_preserved_enrollments,
    'import_deleted',(v_preserved_enrollments=0),
    'import_id',p_import_id
  );
end;
$$;

revoke all on function public.delete_academic_history_import_pending(uuid) from public, anon;
grant execute on function public.delete_academic_history_import_pending(uuid) to authenticated;
grant delete on table public.academic_history_imports, public.academic_history_import_rows to authenticated;

-- Os candidatos históricos são agora filtrados por pelo menos dois nomes coincidentes
-- (incluindo iniciais inequívocas), sem fuzzy matching nem limite arbitrário de 30.
create or replace function public.get_academic_history_import_review_context(p_import_id uuid)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar a revisão automática.';
  end if;

  select jsonb_build_object(
    'import', to_jsonb(i),
    'rows', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'row_id', r.id,
          'candidates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', c.id,
              'process_number', c.process_number,
              'full_name', c.full_name,
              'process_number_normalized', c.process_number_normalized,
              'full_name_normalized', c.full_name_normalized
            ) order by c.full_name)
            from (
              select s.*
              from public.academic_history_students s
              where (
                select count(distinct src.token)
                from regexp_split_to_table(coalesce(r.source_name_normalized,''), '\s+') as src(token)
                where exists (
                  select 1
                  from regexp_split_to_table(coalesce(s.full_name_normalized,''), '\s+') as dst(token)
                  where src.token = dst.token
                     or (length(src.token)=1 and dst.token like src.token || '%')
                     or (length(dst.token)=1 and src.token like dst.token || '%')
                )
              ) >= 2
            ) c
          ), '[]'::jsonb),
          'duplicates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'student_id', s.id,
              'full_name', s.full_name,
              'enrollment_id', e.id,
              'source_file_name', e.source_file_name,
              'source_sheet', e.source_sheet,
              'source_row', e.source_row
            ) order by e.created_at desc)
            from public.academic_history_students s
            join public.academic_history_enrollments e on e.academic_student_id = s.id
            where s.full_name_normalized = r.source_name_normalized
              and (nullif(r.source_process_normalized, '') is null
                   or s.process_number_normalized = r.source_process_normalized)
              and e.class_code = i.source_class_code
              and e.school_year = i.source_school_year
          ), '[]'::jsonb)
        )
        order by r.source_sheet, r.source_row
      ) filter (where r.id is not null),
      '[]'::jsonb
    )
  )
  into v_result
  from public.academic_history_imports i
  left join public.academic_history_import_rows r on r.import_id = i.id
  where i.id = p_import_id
  group by i.id;

  if v_result is null then
    raise exception 'Importação não encontrada.';
  end if;
  return v_result;
end;
$function$;

-- A RPC é SECURITY INVOKER; o acesso DELETE é concedido apenas ao papel
-- autenticado e continua limitado pelas políticas RLS admin_all existentes.
grant delete on table public.academic_history_imports, public.academic_history_import_rows to authenticated;


-- Permite que a revisão em lote registe como rejeitadas/ignoradas as linhas
-- sem qualquer correspondência válida. Assim deixam de aparecer na fila,
-- sem criar uma identidade histórica artificial.
create or replace function public.review_academic_history_rows_bulk(p_import_id uuid, p_decisions jsonb)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_decision jsonb;
  v_row_id uuid;
  v_action text;
  v_reviewed integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem rever correspondências.';
  end if;
  if coalesce(jsonb_typeof(p_decisions), '') <> 'array' then
    raise exception 'As decisões automáticas têm de ser enviadas como uma lista.';
  end if;
  if not exists (
    select 1 from public.academic_history_imports i
    where i.id = p_import_id and i.import_status = 'review'
  ) then
    raise exception 'Importação inexistente ou fora do estado de revisão.';
  end if;
  for v_decision in select value from jsonb_array_elements(p_decisions)
  loop
    v_row_id := nullif(v_decision->>'row_id', '')::uuid;
    v_action := v_decision->>'action';
    if v_row_id is null or v_action not in ('confirmed_existing', 'create_new', 'duplicate', 'rejected') then
      raise exception 'Decisão automática inválida.';
    end if;
    if not exists (
      select 1 from public.academic_history_import_rows r
      where r.id = v_row_id and r.import_id = p_import_id
        and r.match_status in ('candidate', 'pending')
    ) then
      raise exception 'Uma das linhas já não pertence à importação ou já foi revista.';
    end if;
    perform public.review_academic_history_row(
      v_row_id, v_action,
      nullif(v_decision->>'student_id', '')::uuid,
      v_decision->'current_student',
      v_decision->'new_student',
      nullif(v_decision->>'note', '')
    );
    v_reviewed := v_reviewed + 1;
  end loop;
  return jsonb_build_object('reviewed_rows', v_reviewed);
end;
$function$;
