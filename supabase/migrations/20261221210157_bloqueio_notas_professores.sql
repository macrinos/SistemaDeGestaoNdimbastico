-- Bloqueio da edição de notas por professor (aba Professores).
-- Estado em public.cfg, id 'bloqueio_notas'.
-- Apenas administradores podem alterar ou remover esta configuração.

create or replace function private.enforce_grade_lock_cfg_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_protected boolean := false;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_protected := old.id = 'bloqueio_notas';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_protected := v_protected or new.id = 'bloqueio_notas';
  end if;

  if v_protected and not coalesce(private.is_admin(), false) then
    raise exception 'Só um administrador pode alterar a configuração de bloqueio de notas.'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.enforce_grade_lock_cfg_admin() from public, anon, authenticated;
drop trigger if exists cfg_grade_lock_admin on public.cfg;
create trigger cfg_grade_lock_admin
  before insert or update or delete on public.cfg
  for each row execute function private.enforce_grade_lock_cfg_admin();

create or replace function private.enforce_grade_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cfg jsonb;
  v_campo text;
  v_mudou boolean := false;
begin
  if v_uid is null or not exists (
    select 1 from public.profiles p where p.id = v_uid and p.role = 'teacher'
  ) then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    foreach v_campo in array array['alunoId','disciplina','anoLectivo','mac1','npt1','mt1',
      'mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'] loop
      if coalesce(old.data -> v_campo, 'null'::jsonb) is distinct from coalesce(new.data -> v_campo, 'null'::jsonb) then
        v_mudou := true;
      end if;
    end loop;
    if not v_mudou then return null; end if;
  end if;

  select c.data into v_cfg from public.cfg c where c.id = 'bloqueio_notas';

  if (coalesce((v_cfg ->> 'todos')::boolean, false)
        and not coalesce((v_cfg -> 'desbloqueados') ? v_uid::text, false))
     or (not coalesce((v_cfg ->> 'todos')::boolean, false)
        and coalesce((v_cfg -> 'bloqueados') ? v_uid::text, false)) then
    raise exception 'A edição das suas notas está bloqueada pelo administrador.'
      using errcode = '42501';
  end if;

  return null;
end;
$$;

revoke all on function private.enforce_grade_lock() from public, anon, authenticated;

drop trigger if exists notas_grade_lock on public.notas;
create trigger notas_grade_lock
  after insert or update or delete on public.notas
  for each row execute function private.enforce_grade_lock();
