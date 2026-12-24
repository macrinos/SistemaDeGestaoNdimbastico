CREATE OR REPLACE FUNCTION public.sge_delete_students_with_grades(p_student_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ids text[];
  v_deleted_grades bigint := 0;
  v_deleted_students bigint := 0;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o Administrador pode eliminar alunos e notas.'
      using errcode = '42501';
  end if;

  select array_agg(x.id)
    into v_ids
    from (
      select distinct btrim(u.id) as id
      from unnest(coalesce(p_student_ids, array[]::text[])) as u(id)
      where nullif(btrim(u.id), '') is not null
    ) x;

  if v_ids is null or cardinality(v_ids) = 0 then
    raise exception 'Nenhum aluno válido foi indicado.';
  end if;

  delete from public.notas n
   where n.data ->> 'alunoId' = any(v_ids);

  get diagnostics v_deleted_grades = row_count;

  delete from public.alunos a
   where a.id::text = any(v_ids);

  get diagnostics v_deleted_students = row_count;

  return jsonb_build_object(
    'deleted_students', v_deleted_students,
    'deleted_grades', v_deleted_grades
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.sge_enforce_reset_generation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_generation bigint;
  v_header text;
  v_client_info text;
  v_client_generation bigint;
begin
  -- Operações administrativas do backend de gestão de utilizadores.
  -- O service_role só é aceite nestas tabelas; os restantes dados continuam
  -- protegidos pela validação da geração enviada pelo cliente.
  if current_setting('request.jwt.claim.role', true) = 'service_role'
     and tg_table_schema = 'public'
     and tg_table_name in ('users', 'teachers', 'teacher_permissions', 'profiles') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  -- O Supabase Auth cria e elimina perfis através do seu próprio processo.
  if tg_table_schema = 'public'
     and tg_table_name = 'profiles'
     and session_user = 'supabase_auth_admin' then
    if tg_op = 'INSERT'
       and exists (
         select 1
           from auth.users au
          where au.id::text = new.id::text
       ) then
      return new;
    end if;

    if tg_op = 'DELETE' then
      return old;
    end if;
  end if;

  -- Excepção transaccional exclusiva do procedimento administrativo de reset.
  if current_setting('sge.allow_reset', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  select generation into v_generation
    from public.sge_system_reset_state
   where id = true;

  v_client_info := coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-client-info';
  v_header := coalesce(
    coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-sge-generation',
    substring(coalesce(v_client_info, '') from 'sge-generation=([0-9]+)')
  );

  if v_header is null or v_header !~ '^[0-9]+$' then
    raise exception using
      errcode = '42501',
      message = 'SGE_RESET_GENERATION_REQUIRED',
      detail = 'O cliente tem de validar a geração de segurança antes de escrever.';
  end if;

  v_client_generation := v_header::bigint;
  if v_generation is null or v_client_generation <> v_generation then
    raise exception using
      errcode = '42501',
      message = 'SGE_RESET_GENERATION_MISMATCH',
      detail = 'A geração local é antiga. Recarregue a aplicação e sincronize novamente.';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;
