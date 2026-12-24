-- As definições, permissões e currículos são preservados pelo reset,
-- mas clientes antigos também não podem repor versões locais desactualizadas.
do $$
declare v_name text; v_table regclass;
v_tables text[] := array[
  'cfg','config','school_settings',
  'academic_history_curricula','academic_history_curriculum_disciplines',
  'sge_system_reset_state'
];
begin
  foreach v_name in array v_tables loop
    v_table := to_regclass('public.' || v_name);
    if v_table is not null then
      execute format('drop trigger if exists sge_reset_generation_guard on %s',v_table);
      execute format(
        'create trigger sge_reset_generation_guard before insert or update or delete on %s for each row execute function public.sge_enforce_reset_generation()',
        v_table
      );
    end if;
  end loop;
end;
$$;
