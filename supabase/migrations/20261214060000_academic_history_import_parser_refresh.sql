-- Reconciliar importações antigas após a correcção da origem do nome.
-- Só actualiza linhas pendentes/candidatas, identificadas por folha + número de linha.
-- Decisões humanas e matrículas já gravadas nunca são reescritas.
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
  v_updated integer := 0;
  v_inserted integer := 0;
  v_retired integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem actualizar importações.';
  end if;
  select * into v_import from public.academic_history_imports
   where id=p_import_id for update;
  if not found or v_import.import_status <> 'review' then
    raise exception 'Importação inexistente ou fora do estado de revisão.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' then
    raise exception 'As linhas actualizadas têm de ser enviadas como uma lista.';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    if coalesce(v_row->>'source_sheet','') <> 'Pauta Final'
       or coalesce((v_row->>'source_row')::integer,0) < 16
       or nullif(trim(v_row->>'source_full_name'),'') is null
       or coalesce(v_row->'raw_student_data'->>'source_name_cell','') !~ '^C[0-9]+ 'Linha incompatível com o formato oficial da Pauta Final (nome na coluna C, a partir da linha 16).';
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
       and r.match_status in ('candidate','pending');
    if found then v_updated:=v_updated+1;
    else
      insert into public.academic_history_import_rows(
       import_id,source_sheet,source_row,source_full_name,source_name_normalized,
       raw_student_data,match_status,match_method
      ) values (
       p_import_id,v_row->>'source_sheet',(v_row->>'source_row')::integer,
       v_row->>'source_full_name',nullif(v_row->>'source_name_normalized',''),
       coalesce(v_row->'raw_student_data','{}'::jsonb),'candidate','parser_refresh'
      ) on conflict(import_id,source_sheet,source_row) do nothing;
      if found then v_inserted:=v_inserted+1; end if;
    end if;
  end loop;

  update public.academic_history_import_rows r
     set match_status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),
         review_note='Linha retirada da revisão após correcção do leitor: não corresponde a um nome válido na coluna C.'
   where r.import_id=p_import_id and r.match_status in ('candidate','pending')
     and not exists (
       select 1 from jsonb_array_elements(p_rows) x
       where x->>'source_sheet'=r.source_sheet
         and (x->>'source_row')::integer=r.source_row
     );
  get diagnostics v_retired = row_count;

  update public.academic_history_imports
     set total_rows=(select count(*) from public.academic_history_import_rows where import_id=p_import_id),
         parser_version='academic-history-ui/1.3.0-column-c-resumable',
         updated_at=now()
   where id=p_import_id;
  return jsonb_build_object('updated_rows',v_updated,'inserted_rows',v_inserted,'retired_invalid_rows',v_retired);
end;
$$;
revoke all on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) from public,anon;
grant execute on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) to authenticated;

       or (v_row->>'source_row')::integer <> substring(v_row->'raw_student_data'->>'source_name_cell' from 2)::integer then
      raise exception 'Linha incompatível com o formato oficial da Pauta Final (nome na coluna C, a partir da linha 16).';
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
       and r.match_status in ('candidate','pending');
    if found then v_updated:=v_updated+1;
    else
      insert into public.academic_history_import_rows(
       import_id,source_sheet,source_row,source_full_name,source_name_normalized,
       raw_student_data,match_status,match_method
      ) values (
       p_import_id,v_row->>'source_sheet',(v_row->>'source_row')::integer,
       v_row->>'source_full_name',nullif(v_row->>'source_name_normalized',''),
       coalesce(v_row->'raw_student_data','{}'::jsonb),'candidate','parser_refresh'
      ) on conflict(import_id,source_sheet,source_row) do nothing;
      if found then v_inserted:=v_inserted+1; end if;
    end if;
  end loop;

  update public.academic_history_import_rows r
     set match_status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),
         review_note='Linha retirada da revisão após correcção do leitor: não corresponde a um nome válido na coluna C.'
   where r.import_id=p_import_id and r.match_status in ('candidate','pending')
     and not exists (
       select 1 from jsonb_array_elements(p_rows) x
       where x->>'source_sheet'=r.source_sheet
         and (x->>'source_row')::integer=r.source_row
     );
  get diagnostics v_retired = row_count;

  update public.academic_history_imports
     set total_rows=(select count(*) from public.academic_history_import_rows where import_id=p_import_id),
         parser_version='academic-history-ui/1.3.0-column-c-resumable',
         updated_at=now()
   where id=p_import_id;
  return jsonb_build_object('updated_rows',v_updated,'inserted_rows',v_inserted,'retired_invalid_rows',v_retired);
end;
$$;
revoke all on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) from public,anon;
grant execute on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) to authenticated;

       or (v_row->>'source_row')::integer <> substring(v_row->'raw_student_data'->>'source_name_cell' from 2)::integer then
      raise exception 'Linha incompatível com o formato oficial da Pauta Final (nome na coluna C, a partir da linha 16).';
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
       and r.match_status in ('candidate','pending');
    if found then v_updated:=v_updated+1;
    else
      insert into public.academic_history_import_rows(
       import_id,source_sheet,source_row,source_full_name,source_name_normalized,
       raw_student_data,match_status,match_method
      ) values (
       p_import_id,v_row->>'source_sheet',(v_row->>'source_row')::integer,
       v_row->>'source_full_name',nullif(v_row->>'source_name_normalized',''),
       coalesce(v_row->'raw_student_data','{}'::jsonb),'candidate','parser_refresh'
      ) on conflict(import_id,source_sheet,source_row) do nothing;
      if found then v_inserted:=v_inserted+1; end if;
    end if;
  end loop;

  update public.academic_history_import_rows r
     set match_status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),
         review_note='Linha retirada da revisão após correcção do leitor: não corresponde a um nome válido na coluna C.'
   where r.import_id=p_import_id and r.match_status in ('candidate','pending')
     and not exists (
       select 1 from jsonb_array_elements(p_rows) x
       where x->>'source_sheet'=r.source_sheet
         and (x->>'source_row')::integer=r.source_row
     );
  get diagnostics v_retired = row_count;

  update public.academic_history_imports
     set total_rows=(select count(*) from public.academic_history_import_rows where import_id=p_import_id),
         parser_version='academic-history-ui/1.3.0-column-c-resumable',
         updated_at=now()
   where id=p_import_id;
  return jsonb_build_object('updated_rows',v_updated,'inserted_rows',v_inserted,'retired_invalid_rows',v_retired);
end;
$$;
revoke all on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) from public,anon;
grant execute on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) to authenticated;

       or (v_row->>'source_row')::integer <> substring(v_row->'raw_student_data'->>'source_name_cell' from 2)::integer then
      raise exception 'Linha incompatível com o formato oficial da Pauta Final (nome na coluna C, a partir da linha 16).';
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
       and r.match_status in ('candidate','pending');
    if found then v_updated:=v_updated+1;
    else
      insert into public.academic_history_import_rows(
       import_id,source_sheet,source_row,source_full_name,source_name_normalized,
       raw_student_data,match_status,match_method
      ) values (
       p_import_id,v_row->>'source_sheet',(v_row->>'source_row')::integer,
       v_row->>'source_full_name',nullif(v_row->>'source_name_normalized',''),
       coalesce(v_row->'raw_student_data','{}'::jsonb),'candidate','parser_refresh'
      ) on conflict(import_id,source_sheet,source_row) do nothing;
      if found then v_inserted:=v_inserted+1; end if;
    end if;
  end loop;

  update public.academic_history_import_rows r
     set match_status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),
         review_note='Linha retirada da revisão após correcção do leitor: não corresponde a um nome válido na coluna C.'
   where r.import_id=p_import_id and r.match_status in ('candidate','pending')
     and not exists (
       select 1 from jsonb_array_elements(p_rows) x
       where x->>'source_sheet'=r.source_sheet
         and (x->>'source_row')::integer=r.source_row
     );
  get diagnostics v_retired = row_count;

  update public.academic_history_imports
     set total_rows=(select count(*) from public.academic_history_import_rows where import_id=p_import_id),
         parser_version='academic-history-ui/1.3.0-column-c-resumable',
         updated_at=now()
   where id=p_import_id;
  return jsonb_build_object('updated_rows',v_updated,'inserted_rows',v_inserted,'retired_invalid_rows',v_retired);
end;
$$;
revoke all on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) from public,anon;
grant execute on function public.refresh_academic_history_import_pending_rows(uuid,jsonb) to authenticated;
