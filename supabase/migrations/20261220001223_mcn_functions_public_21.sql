CREATE OR REPLACE FUNCTION public.sge_conselho_decisoes_ano(p_ano text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'ano', d.ano,
        'classe', d.classe,
        'turma', d.turma,
        'alunoId', d.aluno_id,
        'disciplina', d.disciplina,
        'notaOriginal', d.nota_original,
        'notaOficial', d.nota_oficial,
        'actaId', d.acta_id,
        'aprovadoEm', d.aprovado_em
      )
      order by d.classe, d.turma, d.aluno_id, d.disciplina
    ),
    '[]'::jsonb
  )
  from private.conselho_decisoes d
  where d.ano = p_ano;
$function$;

CREATE OR REPLACE FUNCTION public.sge_conselho_guardar_voto(p_ano text, p_classe text, p_turma text, p_aluno_id text, p_voto jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id text;
  v_acta_id text;
  v_data jsonb;
  v_votos jsonb;
  v_user public.users%rowtype;
begin
  if not private.is_active_staff() then
    raise exception 'Sem sessão activa ou sem permissões para o Conselho.' using errcode = '42501';
  end if;

  if coalesce(trim(p_ano), '') = '' or coalesce(trim(p_classe), '') = ''
     or coalesce(trim(p_turma), '') = '' or coalesce(trim(p_aluno_id), '') = '' then
    raise exception 'Parâmetros obrigatórios do voto em falta.' using errcode = '22023';
  end if;

  if p_voto is not null and jsonb_typeof(p_voto) <> 'object' then
    raise exception 'O voto tem de ser um objecto JSON.' using errcode = '22023';
  end if;

  if p_voto is not null then
    if jsonb_typeof(p_voto->'discsVotadas') is distinct from 'array' then
      raise exception 'O voto tem de conter uma lista de disciplinas votadas.' using errcode = '22023';
    end if;
    if jsonb_array_length(p_voto->'discsVotadas') = 0 then
      raise exception 'O voto tem de conter pelo menos uma disciplina votada.' using errcode = '22023';
    end if;

    perform 1
      from public.alunos a
     where a.id = p_aluno_id
       and a.data->>'anoLectivo' = p_ano
       and a.data->>'classe' = p_classe
       and a.data->>'turma' = p_turma;
    if not found then
      raise exception 'O aluno não pertence à classe, turma e ano lectivo indicados.' using errcode = '23503';
    end if;
  end if;

  if not private.is_admin() then
    select * into v_user
      from public.users u
     where u.id = (select auth.uid())::text
       and u.data->>'role' = 'teacher';
    if not found
       or v_user.data->>'conselhoClasse' is distinct from p_classe
       or not coalesce(v_user.data->'conselhoTurmas', '[]'::jsonb) @> jsonb_build_array(p_turma) then
      raise exception 'O professor não tem autorização de júri para esta classe e turma.' using errcode = '42501';
    end if;
  end if;

  v_id := '__cn_votos_' || p_ano || '_' || p_classe || '_' || p_turma;
  v_acta_id := '__acta_acta_' || p_ano || '_' || p_classe || '_' || p_turma;

  perform 1 from public.cfg where id = v_acta_id for update;
  if found then
    select data into v_data from public.cfg where id = v_acta_id;
    if v_data ? 'concluidoEm' or v_data->>'estado' = 'concluido' or v_data->>'status' = 'concluido' then
      raise exception 'Este Conselho já foi concluído. Reabra a acta através do procedimento administrativo.' using errcode = '55000';
    end if;
  end if;

  insert into public.cfg(id, data)
  values (
    v_id,
    jsonb_build_object(
      'id', v_id, 'ano', p_ano, 'classe', p_classe, 'turma', p_turma,
      'estado', 'rascunho', 'votos', '{}'::jsonb
    )
  )
  on conflict (id) do nothing;

  select data into v_data from public.cfg where id = v_id for update;
  if not found then
    raise exception 'Não foi possível carregar o rascunho do Conselho.' using errcode = 'P0002';
  end if;
  if v_data->>'estado' = 'concluido' then
    raise exception 'Este rascunho já está concluído.' using errcode = '55000';
  end if;

  v_votos := coalesce(v_data->'votos', '{}'::jsonb);
  if p_voto is null then
    v_votos := v_votos - p_aluno_id;
  else
    v_votos := v_votos || jsonb_build_object(p_aluno_id, p_voto);
  end if;

  v_data := v_data || jsonb_build_object(
    'id', v_id,
    'ano', p_ano,
    'classe', p_classe,
    'turma', p_turma,
    'estado', 'rascunho',
    'votos', v_votos,
    'actualizadoEm', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'actualizadoPor', (select auth.uid())::text
  );

  update public.cfg set data = v_data where id = v_id;
  return v_data;
end;
$function$;
