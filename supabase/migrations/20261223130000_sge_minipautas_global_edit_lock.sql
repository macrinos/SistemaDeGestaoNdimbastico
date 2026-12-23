-- Bloqueio global de edição das Mini-Pautas, exclusivo do Admin VIP.
-- O estado fica em public.cfg e é propagado pelo mecanismo Realtime existente.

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
  v_campo text;
  v_mudou boolean := false;
  v_campos constant text[] := array[
    'mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'
  ];
begin
  if v_uid is null then return new; end if;
  if v_email = 'macrinondimba@gmail.com'
     and coalesce(private.is_admin(), false) then return new; end if;

  select coalesce((c.data ->> 'bloqueado')::boolean, false)
    into v_bloqueado
  from public.cfg c
  where c.id = 'minipautas_edicao_bloqueada';
  if not coalesce(v_bloqueado, false) then return new; end if;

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
    raise exception 'A edição das Mini-Pautas está bloqueada pelo Admin VIP.'
      using errcode = '42501';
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
