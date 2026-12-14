-- Registo transaccional do arquivo anual depois de upload e verificação SHA-256.
create unique index if not exists academic_year_archives_one_verified_per_closure
  on public.academic_year_archives(closure_id)
  where archive_status='verified';

create or replace function public.register_academic_year_archive(
  p_closure_id uuid,
  p_storage_path text,
  p_file_name text,
  p_sha256 text,
  p_file_size_bytes bigint,
  p_manifest jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_closure public.academic_year_closures%rowtype;
  v_existing public.academic_year_archives%rowtype;
  v_archive_id uuid;
  v_object_size bigint;
  v_pending_identities integer;
  v_unlinked_results integer;
  v_pending_transitions integer;
  v_unresolved_results integer;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode registar o arquivo anual.';
  end if;

  if p_closure_id is null
     or p_storage_path is null
     or p_storage_path not like 'closures/' || p_closure_id::text || '/%'
     or nullif(trim(p_file_name),'') is null
     or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}
     or p_file_size_bytes is null
     or p_file_size_bytes <= 0
     or p_file_size_bytes > 104857600
     or coalesce(jsonb_typeof(p_manifest),'') <> 'object'
     or p_manifest->>'closure_id' is distinct from p_closure_id::text
     or jsonb_typeof(p_manifest->'files') is distinct from 'array'
     or nullif(p_manifest->>'schema_version','') is null then
    raise exception 'Metadados do arquivo inválidos ou fora dos limites permitidos.';
  end if;

  -- Bloqueia primeiro a versão anual para serializar tentativas concorrentes.
  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then
    raise exception 'Processo anual não encontrado.';
  end if;

  select * into v_existing
  from public.academic_year_archives
  where closure_id=p_closure_id and archive_status='verified'
  for update;

  if found then
    if v_existing.sha256=p_sha256 and v_existing.storage_path=p_storage_path then
      return jsonb_build_object(
        'archive_id',v_existing.id,'archive_status','verified',
        'sha256',v_existing.sha256,'idempotent',true
      );
    end if;
    raise exception 'Esta versão do Ano Lectivo já tem um arquivo verificado. Reabra o processo para criar uma nova versão.';
  end if;

  if v_closure.status <> 'reviewing' then
    raise exception 'O processo tem de estar em revisão administrativa para ser arquivado.';
  end if;
  if p_manifest->>'school_year' is distinct from v_closure.school_year
     or p_manifest->>'next_school_year' is distinct from v_closure.next_school_year then
    raise exception 'O manifesto não corresponde ao Ano Lectivo desta versão.';
  end if;

  select count(*) into v_pending_identities
  from public.academic_year_identity_reviews
  where closure_id=p_closure_id and review_status='pending';

  select count(*) into v_unlinked_results
  from public.academic_year_results
  where closure_id=p_closure_id and identity_status not in ('linked','created_new');

  select count(*) into v_pending_transitions
  from public.academic_year_transitions
  where closure_id=p_closure_id and review_status='pending';

  select count(*) into v_unresolved_results
  from public.academic_year_results
  where closure_id=p_closure_id and final_status='por_apurar';

  if v_pending_identities>0 or v_unlinked_results>0
     or v_pending_transitions>0 or v_unresolved_results>0 then
    raise exception 'Arquivo bloqueado: identidades pendentes %, resultados sem identidade %, revisões administrativas pendentes %, resultados por apurar %.',
      v_pending_identities,v_unlinked_results,v_pending_transitions,v_unresolved_results;
  end if;

  select nullif(o.metadata->>'size','')::bigint
    into v_object_size
    from storage.objects o
   where o.bucket_id='academic-year-archives'
     and o.name=p_storage_path;

  if not found or v_object_size is distinct from p_file_size_bytes then
    raise exception 'O ficheiro não existe no bucket privado ou o tamanho não corresponde ao arquivo verificado.';
  end if;

  insert into public.academic_year_archives (
    closure_id,storage_bucket,storage_path,file_name,sha256,file_size_bytes,
    manifest,archive_status,uploaded_by,verified_at
  ) values (
    p_closure_id,'academic-year-archives',p_storage_path,p_file_name,p_sha256,
    p_file_size_bytes,p_manifest,'verified',auth.uid(),now()
  ) returning id into v_archive_id;

  update public.academic_year_closures
     set status='archived',archived_at=now(),updated_at=now(),updated_by=auth.uid()
   where id=p_closure_id;

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_archive',v_archive_id::text,'archive_uploaded_verified',
    jsonb_build_object(
      'storage_path',p_storage_path,'sha256',p_sha256,
      'file_size_bytes',p_file_size_bytes,'manifest',p_manifest
    ),
    'Arquivo integral enviado para Storage privado e verificado por SHA-256 após download.',auth.uid()
  );

  return jsonb_build_object(
    'archive_id',v_archive_id,'archive_status','verified',
    'sha256',p_sha256,'file_size_bytes',p_file_size_bytes,'idempotent',false
  );
end;
$$;

revoke all on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb) from public, anon;
grant execute on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb) to authenticated;
grant select, insert on public.academic_year_archives to authenticated;
grant select, update on public.academic_year_closures to authenticated;
grant select, insert on public.academic_year_audit_log to authenticated;
grant usage, select on sequence public.academic_year_audit_log_id_seq to authenticated;

comment on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb)
is 'Regista o arquivo apenas após verificação SHA-256, bloqueia pendências e fecha a versão anual de forma auditada.';

     or p_file_size_bytes is null
     or p_file_size_bytes <= 0
     or p_file_size_bytes > 104857600
     or coalesce(jsonb_typeof(p_manifest),'') <> 'object'
     or p_manifest->>'closure_id' <> p_closure_id::text then
    raise exception 'Metadados do arquivo inválidos ou fora dos limites permitidos.';
  end if;

  select * into v_existing
  from public.academic_year_archives
  where closure_id=p_closure_id and archive_status='verified'
  for update;

  if found then
    if v_existing.sha256=p_sha256 and v_existing.storage_path=p_storage_path then
      return jsonb_build_object(
        'archive_id',v_existing.id,'archive_status','verified',
        'sha256',v_existing.sha256,'idempotent',true
      );
    end if;
    raise exception 'Esta versão do Ano Lectivo já tem um arquivo verificado. Reabra o processo para criar uma nova versão.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;

  if not found or v_closure.status <> 'reviewing' then
    raise exception 'O processo tem de estar em revisão administrativa para ser arquivado.';
  end if;

  select count(*) into v_pending_identities
  from public.academic_year_identity_reviews
  where closure_id=p_closure_id and review_status='pending';

  select count(*) into v_unlinked_results
  from public.academic_year_results
  where closure_id=p_closure_id and identity_status not in ('linked','created_new');

  select count(*) into v_pending_transitions
  from public.academic_year_transitions
  where closure_id=p_closure_id and review_status='pending';

  select count(*) into v_unresolved_results
  from public.academic_year_results
  where closure_id=p_closure_id and final_status='por_apurar';

  if v_pending_identities>0 or v_unlinked_results>0
     or v_pending_transitions>0 or v_unresolved_results>0 then
    raise exception 'Arquivo bloqueado: identidades pendentes %, resultados sem identidade %, revisões administrativas pendentes %, resultados por apurar %.',
      v_pending_identities,v_unlinked_results,v_pending_transitions,v_unresolved_results;
  end if;

  select nullif(o.metadata->>'size','')::bigint
    into v_object_size
    from storage.objects o
   where o.bucket_id='academic-year-archives'
     and o.name=p_storage_path;

  if not found or v_object_size is distinct from p_file_size_bytes then
    raise exception 'O ficheiro não existe no bucket privado ou o tamanho não corresponde ao arquivo verificado.';
  end if;

  insert into public.academic_year_archives (
    closure_id,storage_bucket,storage_path,file_name,sha256,file_size_bytes,
    manifest,archive_status,uploaded_by,verified_at
  ) values (
    p_closure_id,'academic-year-archives',p_storage_path,p_file_name,p_sha256,
    p_file_size_bytes,p_manifest,'verified',auth.uid(),now()
  ) returning id into v_archive_id;

  update public.academic_year_closures
     set status='archived',archived_at=now(),updated_at=now(),updated_by=auth.uid()
   where id=p_closure_id;

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_archive',v_archive_id::text,'archive_uploaded_verified',
    jsonb_build_object(
      'storage_path',p_storage_path,'sha256',p_sha256,
      'file_size_bytes',p_file_size_bytes,'manifest',p_manifest
    ),
    'Arquivo integral enviado para Storage privado e verificado por SHA-256 após download.',auth.uid()
  );

  return jsonb_build_object(
    'archive_id',v_archive_id,'archive_status','verified',
    'sha256',p_sha256,'file_size_bytes',p_file_size_bytes,'idempotent',false
  );
end;
$$;

revoke all on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb) from public, anon;
grant execute on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb) to authenticated;
grant select, insert on public.academic_year_archives to authenticated;
grant select, update on public.academic_year_closures to authenticated;
grant select, insert on public.academic_year_audit_log to authenticated;
grant usage, select on sequence public.academic_year_audit_log_id_seq to authenticated;

comment on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb)
is 'Regista o arquivo apenas após verificação SHA-256, bloqueia pendências e fecha a versão anual de forma auditada.';
