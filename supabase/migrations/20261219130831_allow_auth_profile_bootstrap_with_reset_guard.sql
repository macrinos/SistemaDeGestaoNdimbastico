-- Permite apenas o bootstrap do perfil executado pelo serviço interno do Supabase Auth.
-- A excepção é limitada a INSERT em public.profiles, com session_user interno
-- supabase_auth_admin e com o utilizador já presente em auth.users.
-- Todas as restantes escritas continuam sujeitas ao handshake de geração.

create or replace function public.sge_enforce_reset_generation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_generation bigint;
  v_header text;
  v_client_info text;
  v_client_generation bigint;
begin
  -- Supabase Auth cria auth.users e, através de handle_new_auth_user(),
  -- insere o perfil correspondente. Esta ligação interna não transporta
  -- os cabeçalhos HTTP do browser/Edge Function.
  --
  -- session_user mantém a identidade da ligação mesmo dentro desta função
  -- SECURITY DEFINER. Não usar current_user, que passa a ser o owner da função.
  if tg_table_schema = 'public'
     and tg_table_name = 'profiles'
     and tg_op = 'INSERT'
     and session_user = 'supabase_auth_admin'
     and exists (
       select 1
         from auth.users au
        where au.id = new.id
     ) then
    return new;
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
$$;

revoke all on function public.sge_enforce_reset_generation() from public;
