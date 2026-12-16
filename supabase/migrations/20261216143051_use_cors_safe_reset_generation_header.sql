-- O cabeçalho x-client-info é permitido pelo CORS padrão do Supabase.
-- Mantém compatibilidade com o x-sge-generation durante a transição.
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
