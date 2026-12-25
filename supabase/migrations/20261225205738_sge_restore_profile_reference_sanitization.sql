begin;

create or replace function private.sge_backup_sanitize_restore_chunk()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog
as $$
declare
  v_rel oid;
  v_row jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_fk record;
  v_ref text;
  v_exists boolean;
  v_drop boolean;
  v_skipped integer := 0;
  v_detached integer := 0;
begin
  if tg_op = 'UPDATE' then
    return new;
  end if;

  v_rel := to_regclass(format('public.%I',new.table_name));
  if v_rel is null then
    raise exception 'Tabela de restauro desconhecida: %',new.table_name;
  end if;

  for v_row in
    select item from jsonb_array_elements(new.rows_data) as items(item)
  loop
    v_drop := false;

    if new.table_name = 'profiles' then
      v_ref := nullif(v_row->>'id','');
      v_exists := false;
      if v_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select exists(select 1 from public.profiles p where p.id=v_ref::uuid) into v_exists;
      end if;
      if not v_exists then
        v_drop := true;
      end if;
    end if;

    if not v_drop then
      for v_fk in
        select att.attname::text as column_name,att.attnotnull as is_required
        from pg_constraint con
        cross join lateral unnest(con.conkey) keycols(attnum)
        join pg_attribute att on att.attrelid=con.conrelid and att.attnum=keycols.attnum
        where con.contype='f'
          and con.conrelid=v_rel
          and con.confrelid='auth.users'::regclass
      loop
        v_ref := nullif(v_row->>v_fk.column_name,'');
        if v_ref is null then
          continue;
        end if;

        v_exists := false;
        if v_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          select exists(select 1 from auth.users au where au.id=v_ref::uuid) into v_exists;
        end if;

        if not v_exists then
          if v_fk.is_required then
            v_drop := true;
            exit;
          else
            v_row := jsonb_set(v_row,array[v_fk.column_name],'null'::jsonb,true);
            v_detached := v_detached + 1;
          end if;
        end if;
      end loop;
    end if;

    if not v_drop then
      for v_fk in
        select att.attname::text as column_name,att.attnotnull as is_required
        from pg_constraint con
        cross join lateral unnest(con.conkey) keycols(attnum)
        join pg_attribute att on att.attrelid=con.conrelid and att.attnum=keycols.attnum
        where con.contype='f'
          and con.conrelid=v_rel
          and con.confrelid='public.profiles'::regclass
      loop
        v_ref := nullif(v_row->>v_fk.column_name,'');
        if v_ref is null then
          continue;
        end if;

        v_exists := false;
        if v_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          select exists(select 1 from public.profiles p where p.id=v_ref::uuid) into v_exists;
        end if;

        if not v_exists then
          if v_fk.is_required then
            v_drop := true;
            exit;
          else
            v_row := jsonb_set(v_row,array[v_fk.column_name],'null'::jsonb,true);
            v_detached := v_detached + 1;
          end if;
        end if;
      end loop;
    end if;

    if v_drop then
      v_skipped := v_skipped + 1;
    else
      v_rows := v_rows || jsonb_build_array(v_row);
    end if;
  end loop;

  new.rows_data := v_rows;
  new.auth_rows_skipped := v_skipped;
  new.auth_references_detached := v_detached;
  return new;
end;
$$;

revoke all on function private.sge_backup_sanitize_restore_chunk() from public,anon,authenticated;

commit;