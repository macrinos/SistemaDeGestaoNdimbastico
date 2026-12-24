-- Histórico Escolar: validação no SERVIDOR da ligação a um aluno actual.
--
-- PROPOSTA PARA REVISÃO — não aplicada em nenhum projecto Supabase.
--
-- Problema: review_academic_history_row, review_academic_history_rows_bulk
-- (que delega na anterior) e commit_academic_history_import aceitam o objecto
-- `current_student` enviado pelo browser sem o comparar com public.alunos.
-- Um cliente alterado (ou um erro) podia associar um registo histórico a um
-- aluno cujo nome não tem nada a ver com o nome do Excel.
--
-- Solução: um trigger BEFORE INSERT/UPDATE em academic_history_import_rows,
-- que cobre todos os caminhos (revisão individual, lote, commit e o restauro
-- de estados feito por commit_academic_history_import_ready_rows), sem
-- reescrever funções longas já em produção.
--   * `create_new` é recusado: nunca se criam identidades a partir de
--     registos históricos.
--   * `confirmed_existing` exige um aluno actual (`current_student`): uma
--     ligação só a uma identidade histórica é recusada.
--   * Com `current_student`:
--       1. o aluno tem de existir em public.alunos;
--       2. o nome real tem de ser compatível com o nome de origem: primeiro
--          nome EXACTAMENTE igual e pelo menos mais um nome igual, abreviado
--          por inicial compatível ou com erro de escrita (partículas
--          de/da/do/dos/das/di/du/e são ignoradas);
--       3. os campos de identidade (id, nome, nome normalizado) passam a ser
--          os da base de dados, nunca os do browser.
-- ATENÇÃO: linhas já guardadas como `create_new` ou como `confirmed_existing`
-- sem aluno actual deixam de poder ser gravadas e têm de ser revistas de novo.

create schema if not exists private;

create or replace function private.history_normalize_name(p_name text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select btrim(regexp_replace(
    upper(translate(coalesce(p_name, ''),
      'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
      'AAAAAAAAAAEEEEEEEEIIIIIIIIOOOOOOOOOOUUUUUUUUCCNN')),
    '[^A-Z0-9]+', ' ', 'g'));
$$;

create or replace function private.history_name_tokens(p_name text)
returns text[]
language sql
immutable
set search_path = pg_catalog, private
as $$
  select coalesce(array_agg(t order by ord), array[]::text[])
  from unnest(string_to_array(private.history_normalize_name(p_name), ' '))
       with ordinality as x(t, ord)
  where t <> '' and t not in ('DE', 'DA', 'DO', 'DAS', 'DOS', 'DI', 'DU', 'E');
$$;

-- Compatibilidade conservadora entre o nome de origem e o nome do aluno actual.
create or replace function private.history_names_compatible(p_source text, p_current text)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog, private, extensions
as $$
declare
  s text[] := private.history_name_tokens(p_source);
  c text[] := private.history_name_tokens(p_current);
  matched integer := 1;
  token text;
  used boolean[];
  j integer;
  found boolean;
begin
  if coalesce(array_length(s, 1), 0) < 2 or coalesce(array_length(c, 1), 0) < 2 then
    return false;
  end if;

  -- Mesmos nomes, em qualquer ordem.
  if (select array_agg(x order by x) from unnest(s) x) = (select array_agg(x order by x) from unnest(c) x) then
    return true;
  end if;

  -- O primeiro nome decide: tem de ser exactamente igual.
  if s[1] <> c[1] then
    return false;
  end if;

  used := array_fill(false, array[array_length(c, 1)]);
  used[1] := true;
  for i in 2..array_length(s, 1) loop
    token := s[i];
    found := false;
    -- 1.º igual; 2.º inicial compatível; 3.º erro de escrita.
    for pass in 1..3 loop
      exit when found;
      for j in 2..array_length(c, 1) loop
        continue when used[j];
        if (pass = 1 and c[j] = token)
           or (pass = 2 and ((length(token) = 1 and left(c[j], 1) = token)
                          or (length(c[j]) = 1 and left(token, 1) = c[j])))
           or (pass = 3 and length(token) > 1 and length(c[j]) > 1
               and extensions.similarity(token, c[j]) >= 0.5) then
          used[j] := true;
          matched := matched + 1;
          found := true;
          exit;
        end if;
      end loop;
    end loop;
  end loop;

  return matched >= 2;
end;
$$;

create or replace function private.enforce_history_current_student()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare
  v_review jsonb;
  v_current jsonb;
  v_current_id text;
  v_aluno record;
  v_real_name text;
  v_real_process text;
  v_client_process text;
begin
  v_review := coalesce(new.raw_student_data -> 'review', '{}'::jsonb);
  v_current := v_review -> 'current_student';
  v_current_id := nullif(v_current ->> 'id', '');

  if new.match_status = 'create_new' then
    raise exception 'Não é permitido criar identidades a partir de registos históricos (linha %). Rejeite a linha ou associe-a a um aluno actual.', new.id;
  end if;

  if v_current_id is null then
    raise exception 'Não é permitido associar uma linha apenas a uma identidade histórica (linha %). Seleccione um aluno actual.', new.id;
  end if;

  -- Nunca ligar por identidade histórica escolhida pelo cliente.
  new.proposed_student_id := null;

  select a.id::text as id,
         a.data ->> 'nome' as nome,
         coalesce(a.data ->> 'processo', '') as processo
    into v_aluno
    from public.alunos a
   where a.id::text = v_current_id;

  if not found then
    raise exception 'O aluno actual seleccionado já não existe; a linha % não pode ser confirmada.', new.id;
  end if;

  v_real_name := coalesce(v_aluno.nome, '');
  if not private.history_names_compatible(new.source_full_name, v_real_name) then
    raise exception 'O nome do registo histórico (%) não corresponde ao aluno actual seleccionado (%). A associação foi recusada.',
      new.source_full_name, v_real_name;
  end if;

  -- O número de processo enviado pelo browser, quando existe, tem de coincidir.
  v_real_process := regexp_replace(upper(v_aluno.processo), '[^A-Z0-9]', '', 'g');
  v_client_process := regexp_replace(upper(coalesce(v_current ->> 'process_number', '')), '[^A-Z0-9]', '', 'g');
  if v_client_process <> '' and v_real_process <> '' and v_client_process <> v_real_process then
    raise exception 'O número de processo enviado não coincide com o do aluno actual seleccionado.';
  end if;

  -- A identidade passa a vir da base de dados, não do browser.
  new.raw_student_data := jsonb_set(
    new.raw_student_data,
    '{review,current_student}',
    v_current || jsonb_build_object(
      'id', v_aluno.id,
      'full_name', v_real_name,
      'full_name_normalized', private.history_normalize_name(v_real_name)
    ),
    true
  );
  return new;
end;
$$;

revoke all on function private.history_normalize_name(text) from public, anon, authenticated;
revoke all on function private.history_name_tokens(text) from public, anon, authenticated;
revoke all on function private.history_names_compatible(text, text) from public, anon, authenticated;
revoke all on function private.enforce_history_current_student() from public, anon, authenticated;

drop trigger if exists enforce_history_current_student on public.academic_history_import_rows;
create trigger enforce_history_current_student
  before insert or update of match_status, raw_student_data, proposed_student_id
  on public.academic_history_import_rows
  for each row
  when (new.match_status in ('confirmed_existing', 'create_new'))
  execute function private.enforce_history_current_student();
