-- Bloqueio global de edição das Mini-Pautas, exclusivo do Admin VIP.
-- O estado fica em public.cfg e é propagado pelo mecanismo Realtime existente.

-- Esta configuração é metadado inicial do esquema. A tabela cfg está
-- protegida pelo trigger de geração; usar a excepção transaccional apenas
-- durante esta inserção e desligá-la imediatamente.
DO $migration$
BEGIN
  PERFORM set_config('sge.allow_reset', 'on', true);
  INSERT INTO public.cfg (id, data)
  VALUES ('minipautas_edicao_bloqueada', jsonb_build_object(
    'k', 'minipautas_edicao_bloqueada', 'bloqueado', false, 'versao', 0
  ))
  ON CONFLICT (id) DO NOTHING;
  PERFORM set_config('sge.allow_reset', 'off', true);
END;
$migration$;

create or replace function private.enforce_minipauta_global_lock_cfg_vip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_protected boolean := false;
  v_uid uuid := (select auth.uid());
  v_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_protected := old.id = 'minipautas_edicao_bloqueada';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_protected := v_protected or new.id = 'minipautas_edicao_bloqueada';
  end if;
  if v_protected and v_uid is not null
     and (v_email <> 'macrinondimba@gmail.com' or not coalesce(private.is_admin(), false)) then
    raise exception 'Só o Admin VIP pode alterar o bloqueio global das Mini-Pautas.'
      using errcode = '42501';
  end if;
  if v_protected and tg_op = 'INSERT' then
    new.data := coalesce(new.data, '{}'::jsonb) || jsonb_build_object(
      'versao', greatest(coalesce(nullif(new.data ->> 'versao', '')::bigint, 1), 1)
    );
  elsif v_protected and tg_op = 'UPDATE' then
    if coalesce(new.data ->> 'bloqueado', 'false') is distinct from coalesce(old.data ->> 'bloqueado', 'false') then
      new.data := coalesce(new.data, '{}'::jsonb) || jsonb_build_object(
        'versao', coalesce(nullif(old.data ->> 'versao', '')::bigint, 0) + 1
      );
    else
      new.data := coalesce(new.data, '{}'::jsonb) || jsonb_build_object(
        'versao', coalesce(nullif(old.data ->> 'versao', '')::bigint, 0)
      );
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.enforce_minipauta_global_lock_cfg_vip() from public, anon, authenticated;
drop trigger if exists cfg_minipauta_global_lock_vip on public.cfg;
create trigger cfg_minipauta_global_lock_vip
  before insert or update or delete on public.cfg
  for each row execute function private.enforce_minipauta_global_lock_cfg_vip();

create or replace function private.enforce_minipauta_global_edit_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  v_bloqueado boolean := false;
  v_versao_actual bigint := 0;
  v_versao_nota bigint := 0;
  v_campo text;
  v_mudou boolean := false;
  v_campos constant text[] := array[
    'mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'
  ];
begin
  if v_uid is null then return new; end if;
  if v_email = 'macrinondimba@gmail.com'
     and coalesce(private.is_admin(), false) then return new; end if;

  select coalesce((c.data ->> 'bloqueado')::boolean, false),
         coalesce((c.data ->> 'versao')::bigint, 0)
    into v_bloqueado, v_versao_actual
  from public.cfg c
  where c.id = 'minipautas_edicao_bloqueada'
  for share;
  if not coalesce(v_bloqueado, false) and coalesce(new.data ->> '_mpEditLockVersion', '0')::bigint = coalesce(v_versao_actual, 0) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    foreach v_campo in array v_campos loop
      if nullif(new.data ->> v_campo, '') is not null then
        v_mudou := true; exit;
      end if;
    end loop;
  elsif tg_op = 'UPDATE' then
    foreach v_campo in array v_campos loop
      if coalesce(old.data -> v_campo, 'null'::jsonb)
         is distinct from coalesce(new.data -> v_campo, 'null'::jsonb) then
        v_mudou := true; exit;
      end if;
    end loop;
  end if;

  if v_mudou then
    v_versao_nota := coalesce(nullif(new.data ->> '_mpEditLockVersion', '')::bigint, 0);
    if coalesce(v_bloqueado, false) or v_versao_nota <> coalesce(v_versao_actual, 0) then
      raise exception 'A edição das Mini-Pautas está bloqueada ou a nota foi alterada durante um período de bloqueio. Volte a lançar a classificação após o desbloqueio.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_minipauta_global_edit_lock() from public, anon, authenticated;
drop trigger if exists notas_minipauta_global_edit_lock on public.notas;
create trigger notas_minipauta_global_edit_lock
  before insert or update on public.notas
  for each row execute function private.enforce_minipauta_global_edit_lock();

comment on function private.enforce_minipauta_global_lock_cfg_vip() is
  'Impede que utilizadores diferentes do Admin VIP alterem ou removam o estado do bloqueio global das Mini-Pautas.';
comment on function private.enforce_minipauta_global_edit_lock() is
  'Quando o bloqueio global está activo, impede alterações aos campos de classificação das notas por utilizadores que não sejam o Admin VIP.';

create or replace function public.sge_sync_minipauta_notes(p_notes jsonb)
returns jsonb
language plpgsql
set search_path to ''
as $function$
declare
  v_item jsonb;
  v_result jsonb := '[]'::jsonb;
  v_id text;
  v_aluno_id text;
  v_disciplina text;
  v_ano_lectivo text;
  v_trimestre integer;
  v_keys text[];
  v_key text;
  v_fields jsonb;
  v_expected jsonb;
  v_lock_version bigint;
  v_create_only boolean := false;
  v_current_lock_version bigint := 0;
  v_lock_blocked boolean := false;
  v_is_vip boolean := false;
  v_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  v_updated_at bigint;
  v_updated_by text;
  v_updated_by_name text;
  v_updated_by_role text;
  v_data jsonb;
  v_status text;
  v_error text;
begin
  if (select auth.uid()) is null then
    raise exception 'É necessária uma sessão autenticada para sincronizar notas.'
      using errcode = '42501';
  end if;
  if jsonb_typeof(p_notes) is distinct from 'array' then
    raise exception 'A lista de notas da Mini-Pauta tem de ser um array JSON.';
  end if;
  if jsonb_array_length(p_notes) < 1 or jsonb_array_length(p_notes) > 200 then
    raise exception 'A sincronização da Mini-Pauta aceita entre 1 e 200 notas por lote.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_notes) as item(value)
    group by item.value ->> 'id' having count(*) > 1
  ) then
    raise exception 'O lote da Mini-Pauta contém identificadores de nota duplicados.';
  end if;

  select coalesce((c.data ->> 'versao')::bigint, 0),
         coalesce((c.data ->> 'bloqueado')::boolean, false)
    into v_current_lock_version, v_lock_blocked
  from public.cfg c
  where c.id = 'minipautas_edicao_bloqueada'
  for share;
  v_current_lock_version := coalesce(v_current_lock_version, 0);
  v_lock_blocked := coalesce(v_lock_blocked, false);
  v_is_vip := v_email = 'macrinondimba@gmail.com' and coalesce(private.is_admin(), false);

  for v_item in select value from jsonb_array_elements(p_notes)
  loop
    v_id := nullif(btrim(v_item ->> 'id'), '');
    v_aluno_id := nullif(btrim(v_item ->> 'alunoId'), '');
    v_disciplina := nullif(btrim(v_item ->> 'disciplina'), '');
    v_ano_lectivo := nullif(btrim(v_item ->> 'anoLectivo'), '');
    v_trimestre := nullif(v_item ->> 'trimestre', '')::integer;
    v_fields := v_item -> 'fields';
    v_expected := nullif(v_item -> 'expected', 'null'::jsonb);
    if v_item ? 'lockVersion' and coalesce(v_item ->> 'lockVersion', '') !~ '^[0-9]{1,18}$' then
      raise exception 'A versão do bloqueio das Mini-Pautas é inválida.';
    end if;
    v_lock_version := coalesce(nullif(v_item ->> 'lockVersion', '')::bigint, 0);
    v_create_only := coalesce((v_item ->> 'createOnly')::boolean, false);

    if v_id is null or v_aluno_id is null or v_disciplina is null or v_ano_lectivo is null then
      raise exception 'Uma nota da Mini-Pauta não identifica aluno, disciplina, ano lectivo e registo.';
    end if;
    if v_trimestre is null or v_trimestre not in (1, 2, 3) then
      raise exception 'O trimestre indicado para a Mini-Pauta é inválido.';
    end if;
    v_keys := array['mac' || v_trimestre::text, 'npt' || v_trimestre::text, 'mt' || v_trimestre::text];
    if jsonb_typeof(v_fields) is distinct from 'object'
       or not (v_fields ?| v_keys)
       or (v_fields - v_keys) <> '{}'::jsonb then
      raise exception 'A nota contém campos fora do trimestre seleccionado.';
    end if;
    if not v_create_only and (
      v_expected is null
      or jsonb_typeof(v_expected) is distinct from 'object'
      or not (v_expected ?& array(select jsonb_object_keys(v_fields)))
      or (v_expected - v_keys) <> '{}'::jsonb
    ) then
      raise exception 'A versão de referência da nota não corresponde ao trimestre seleccionado.';
    end if;
    foreach v_key in array v_keys loop
      if jsonb_typeof(v_fields -> v_key) not in ('number', 'null') then
        raise exception 'Os valores do trimestre seleccionado têm de ser números ou nulos.';
      end if;
    end loop;

    v_data := null;
    v_status := 'conflict';
    v_error := null;
    if not v_is_vip and (v_lock_blocked or v_lock_version <> v_current_lock_version) then
      v_status := 'error';
      v_error := 'A edição das Mini-Pautas está bloqueada ou esta nota foi alterada durante um período de bloqueio. Volte a lançar a classificação após o desbloqueio.';
      v_result := v_result || jsonb_build_array(jsonb_build_object(
        'id', v_id, 'status', v_status, 'data', null, 'error', v_error
      ));
      continue;
    end if;

    v_updated_at := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_updated_by := (select auth.uid())::text;
    v_updated_by_name := nullif(v_item ->> 'updatedByName', '');
    v_updated_by_role := nullif(v_item ->> 'updatedByRole', '');

    begin
      if v_create_only then
        -- A criação só é aceite se o identificador ainda não existir.
        -- Nunca actualizar um registo existente sem comparação optimista.
        insert into public.notas (id, data)
        values (
          v_id,
          jsonb_build_object('alunoId',v_aluno_id,'disciplina',v_disciplina,'anoLectivo',v_ano_lectivo)
          || v_fields || jsonb_build_object(
            '_updatedAt',v_updated_at,
            '_updatedBy',v_updated_by,
            '_updatedByName',v_updated_by_name,
            '_updatedByRole',v_updated_by_role,
            '_mpEditLockVersion',v_lock_version
          )
        )
        on conflict (id) do nothing
        returning data into v_data;
        if found then
          v_status := 'inserted';
        else
          select n.data into v_data from public.notas as n where n.id = v_id;
          v_status := 'conflict';
          v_error := 'A nota já existe no servidor; é necessária reconciliação.';
        end if;
      else
        update public.notas as n
        set data = n.data || v_fields || jsonb_build_object(
          '_updatedAt',v_updated_at,
          '_updatedBy',v_updated_by,
          '_updatedByName',v_updated_by_name,
          '_updatedByRole',v_updated_by_role,
          '_mpEditLockVersion',v_lock_version
        )
        where n.id = v_id
          and n.data ->> 'alunoId' = v_aluno_id
          and n.data ->> 'disciplina' = v_disciplina
          and n.data ->> 'anoLectivo' = v_ano_lectivo
          and not exists (
            select 1
            from jsonb_object_keys(v_fields) as k(key)
            where coalesce(n.data -> k.key, 'null'::jsonb)
              is distinct from coalesce(v_expected -> k.key, 'null'::jsonb)
          )
        returning n.data into v_data;
        if found then
          v_status := 'updated';
        else
          select n.data into v_data from public.notas as n where n.id = v_id;
          v_status := 'conflict';
          v_error := 'A classificação foi alterada noutro dispositivo ou a identidade da nota não corresponde; é necessária reconciliação.';
        end if;
      end if;
    exception when others then
      v_status := 'error';
      v_data := null;
      v_error := sqlerrm;
    end;

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'status', v_status, 'data', v_data, 'error', v_error
    ));
  end loop;
  return v_result;
end;
$function$;

revoke all on function public.sge_sync_minipauta_notes(jsonb) from public, anon;
grant execute on function public.sge_sync_minipauta_notes(jsonb) to authenticated;
