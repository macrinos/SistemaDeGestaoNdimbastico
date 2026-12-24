CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare first_admin boolean;
declare profile_name text;
begin
  select not exists (
    select 1 from public.profiles p where p.role='admin' and p.status='active'
  ) into first_admin;

  profile_name := case
    when lower(coalesce(new.email,''))='macrinondimba@gmail.com'
      then 'Macrino Gregório Ndimba Salvador'
    else coalesce(new.raw_user_meta_data ->> 'full_name','')
  end;

  insert into public.profiles (id, full_name, email, role, status)
  values (
    new.id,
    profile_name,
    coalesce(new.email, ''),
    case when first_admin and lower(coalesce(new.email,''))='macrinondimba@gmail.com' then 'admin' else 'pending' end,
    case when first_admin and lower(coalesce(new.email,''))='macrinondimba@gmail.com' then 'active' else 'pending' end
  )
  on conflict (id) do update set email = excluded.email, full_name = excluded.full_name;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_academic_history_imports()
 RETURNS TABLE(id uuid, file_name text, source_school_year text, source_class_code text, import_status text, total_rows integer, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem listar importações.';
  end if;
  return query
  select i.id,i.file_name,i.source_school_year,i.source_class_code,
         i.import_status,i.total_rows,i.created_at
  from public.academic_history_imports i
  order by i.created_at desc
  limit 30;
end;
$function$;
