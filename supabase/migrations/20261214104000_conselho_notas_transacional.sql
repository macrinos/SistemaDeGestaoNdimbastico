-- Conselho de Notas: votos persistentes e encerramento atómico.
-- As notas originais nunca são alteradas nesta fase. A decisão oficial fica
-- registada separadamente para ser consumida pelo resolvedor académico.

create table if not exists private.conselho_decisoes (
  id text primary key,
  ano text not null,
  classe text not null,
  turma text not null,
  aluno_id text not null,
  disciplina text not null,
  nota_original numeric(5,2) not null,
  nota_oficial numeric(5,2) not null default 10,
  dados_nota_original jsonb not null,
  voto jsonb not null,
  acta_id text not null,
  aprovado_por uuid not null,
  aprovado_em timestamptz not null default now(),
  constraint conselho_decisoes_nota_oficial_10 check (nota_oficial = 10),
  constraint conselho_decisoes_ano_aluno_disc_unique unique (ano, aluno_id, disciplina)
);

alter table private.conselho_decisoes enable row level security;
grant usage on schema private to authenticated;
grant select, insert, update, delete on private.conselho_decisoes to authenticated;

drop policy if exists conselho_decisoes_read_staff on private.conselho_decisoes;
create policy conselho_decisoes_read_staff
  on private.conselho_decisoes for select to authenticated
  using (private.is_active_staff());

drop policy if exists conselho_decisoes_insert_admin on private.conselho_decisoes;
create policy conselho_decisoes_insert_admin
  on private.conselho_decisoes for insert to authenticated
  with check (private.is_admin() and aprovado_por = (select auth.uid()));

drop policy if exists conselho_decisoes_update_admin on private.conselho_decisoes;
create policy conselho_decisoes_update_admin
  on private.conselho_decisoes for update to authenticated
  using (private.is_admin())
  with check (private.is_admin() and aprovado_por = (select auth.uid()));

drop policy if exists conselho_decisoes_delete_admin on private.conselho_decisoes;
create policy conselho_decisoes_delete_admin
  on private.conselho_decisoes for delete to authenticated
  using (private.is_admin());

create or replace function public.sge_conselho_guardar_voto(
  p_ano text,
  p_classe text,
  p_turma text,
  p_aluno_id text,
  p_voto jsonb
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $function$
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

create or replace function public.sge_conselho_concluir(
  p_ano text,
  p_classe text,
  p_turma text,
  p_texto text
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $function$
declare
  v_draft_id text;
  v_acta_id text;
  v_acta_cfg_id text;
  v_draft jsonb;
  v_acta jsonb;
  v_votos jsonb;
  v_voto jsonb;
  v_aluno_id text;
  v_aluno jsonb;
  v_disc text;
  v_nota jsonb;
  v_mt1 numeric;
  v_mt2 numeric;
  v_mt3 numeric;
  v_ne numeric;
  v_rec numeric;
  v_mfd numeric;
  v_original numeric;
  v_decisoes jsonb := '[]'::jsonb;
  v_decisao_id text;
  v_qtd integer := 0;
  v_now timestamptz := clock_timestamp();
begin
  if not private.is_admin() then
    raise exception 'Apenas o administrador pode concluir o Conselho.' using errcode = '42501';
  end if;
  if coalesce(trim(p_ano), '') = '' or coalesce(trim(p_classe), '') = ''
     or coalesce(trim(p_turma), '') = '' then
    raise exception 'Ano, classe e turma são obrigatórios.' using errcode = '22023';
  end if;

  v_acta_id := 'acta_' || p_ano || '_' || p_classe || '_' || p_turma;
  v_acta_cfg_id := '__acta_' || v_acta_id;
  v_draft_id := '__cn_votos_' || p_ano || '_' || p_classe || '_' || p_turma;

  select data into v_acta from public.cfg where id = v_acta_cfg_id for update;
  if found and (v_acta ? 'concluidoEm' or v_acta->>'estado' = 'concluido' or v_acta->>'status' = 'concluido') then
    return v_acta;
  end if;

  select data into v_draft from public.cfg where id = v_draft_id for update;
  if not found then
    raise exception 'Não existe um rascunho persistido para esta turma. Registe os votos antes de concluir.' using errcode = 'P0002';
  end if;
  if v_draft->>'estado' = 'concluido' then
    raise exception 'O rascunho já foi concluído.' using errcode = '55000';
  end if;

  v_votos := coalesce(v_draft->'votos', '{}'::jsonb);

  for v_aluno_id, v_voto in
    select key, value from jsonb_each(v_votos)
  loop
    if jsonb_typeof(v_voto->'discsVotadas') <> 'array' then
      raise exception 'Voto inválido para o aluno %: disciplinas votadas ausentes.', v_aluno_id using errcode = '22023';
    end if;

    select a.data into v_aluno
      from public.alunos a
     where a.id = v_aluno_id
       and a.data->>'anoLectivo' = p_ano
       and a.data->>'classe' = p_classe
       and a.data->>'turma' = p_turma;
    if not found then
      raise exception 'O aluno % já não pertence a esta turma/ano lectivo.', v_aluno_id using errcode = '23503';
    end if;

    for v_disc in select jsonb_array_elements_text(v_voto->'discsVotadas')
    loop
      select n.data into v_nota
        from public.notas n
       where n.id = v_aluno_id || '__' || v_disc || '__' || replace(p_ano, '/', '_')
         and n.data->>'alunoId' = v_aluno_id
         and n.data->>'anoLectivo' = p_ano
         and n.data->>'disciplina' = v_disc
       for update;
      if not found then
        raise exception 'Não foi encontrada a nota original de % na disciplina %.', v_aluno_id, v_disc using errcode = 'P0002';
      end if;

      v_mt1 := nullif(v_nota->>'mt1', '')::numeric;
      v_mt2 := nullif(v_nota->>'mt2', '')::numeric;
      v_mt3 := nullif(v_nota->>'mt3', '')::numeric;
      v_ne := nullif(v_nota->>'ne', '')::numeric;
      v_rec := nullif(v_nota->>'rec', '')::numeric;

      if v_mt1 is null and v_mt2 is null and v_mt3 is null then
        v_mfd := null;
      else
        v_mfd := round((coalesce(v_mt1, 0) + coalesce(v_mt2, 0) + coalesce(v_mt3, 0)) / 3.0);
      end if;

      if p_classe in ('9', 'EJA2') then
        if v_rec is not null then
          v_original := round(v_rec);
        elsif v_mfd is null and v_ne is null then
          v_original := null;
        else
          v_original := round(round(coalesce(v_mfd, 0)) * 0.6 + coalesce(v_ne, 0) * 0.4);
        end if;
      else
        v_original := v_mfd;
      end if;

      if v_original is null or v_original >= 10 then
        raise exception 'A nota de % em % já não é negativa (nota actual: %). Actualize a votação antes de concluir.',
          v_aluno_id, v_disc, coalesce(v_original::text, 'sem nota') using errcode = '23514';
      end if;

      v_decisao_id := md5(p_ano || '|' || v_aluno_id || '|' || v_disc);
      insert into private.conselho_decisoes(
        id, ano, classe, turma, aluno_id, disciplina,
        nota_original, nota_oficial, dados_nota_original, voto,
        acta_id, aprovado_por, aprovado_em
      ) values (
        v_decisao_id, p_ano, p_classe, p_turma, v_aluno_id, v_disc,
        v_original, 10, v_nota, v_voto, v_acta_id, (select auth.uid()), v_now
      );

      v_decisoes := v_decisoes || jsonb_build_array(jsonb_build_object(
        'alunoId', v_aluno_id,
        'disciplina', v_disc,
        'notaOriginal', v_original,
        'notaOficial', 10,
        'actaId', v_acta_id
      ));
      v_qtd := v_qtd + 1;
    end loop;
  end loop;

  v_acta := jsonb_build_object(
    'id', v_acta_id,
    'ano', p_ano,
    'classe', p_classe,
    'turma', p_turma,
    'votos', v_votos,
    'texto', coalesce(p_texto, ''),
    'estado', 'concluido',
    'status', 'concluido',
    'decisoes', v_decisoes,
    'totalDisciplinasAprovadas', v_qtd,
    'concluidoEm', floor(extract(epoch from v_now) * 1000)::bigint,
    'concluidoPor', (select auth.uid())::text
  );

  insert into public.cfg(id, data)
  values (v_acta_cfg_id, v_acta)
  on conflict (id) do update set data = excluded.data;

  update public.cfg
     set data = data || jsonb_build_object(
       'estado', 'concluido',
       'concluidoEm', floor(extract(epoch from v_now) * 1000)::bigint,
       'actaId', v_acta_id
     )
   where id = v_draft_id;

  return v_acta;
end;
$function$;

revoke all on function public.sge_conselho_guardar_voto(text,text,text,text,jsonb) from public, anon;
grant execute on function public.sge_conselho_guardar_voto(text,text,text,text,jsonb) to authenticated;
revoke all on function public.sge_conselho_concluir(text,text,text,text) from public, anon;
grant execute on function public.sge_conselho_concluir(text,text,text,text) to authenticated;
