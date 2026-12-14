-- A revisão em lote tem de aceitar as mesmas decisões suportadas pela revisão individual.
-- A importação automática classifica duplicados como "duplicate"; sem esta opção,
-- uma única linha duplicada rejeita toda a chamada RPC e reverte as restantes decisões.
create or replace function public.review_academic_history_rows_bulk(
  p_import_id uuid,
  p_decisions jsonb
)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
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
    select 1
    from public.academic_history_imports i
    where i.id = p_import_id and i.import_status = 'review'
  ) then
    raise exception 'Importação inexistente ou fora do estado de revisão.';
  end if;

  for v_decision in select value from jsonb_array_elements(p_decisions)
  loop
    v_row_id := nullif(v_decision->>'row_id', '')::uuid;
    v_action := v_decision->>'action';

    if v_row_id is null or v_action not in ('confirmed_existing', 'create_new', 'duplicate') then
      raise exception 'Decisão automática inválida.';
    end if;

    if not exists (
      select 1 from public.academic_history_import_rows r
      where r.id = v_row_id
        and r.import_id = p_import_id
        and r.match_status in ('candidate', 'pending')
    ) then
      raise exception 'Uma das linhas já não pertence à importação ou já foi revista.';
    end if;

    perform public.review_academic_history_row(
      v_row_id,
      v_action,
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
