CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin' and p.status = 'active'
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_active_staff()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select 1 from public.profiles p
 where p.id=(select auth.uid()) and p.status='active'
 and p.role in ('admin','director','subdirector_pedagogico','subdirector_administrativo','chefe_secretaria','secretario_administrativo','secretario_pedagogico','teacher'));
$function$;

CREATE OR REPLACE FUNCTION private.normalize_teacher_disc(p_value text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  select case
    when v like '%port%' then 'linguaportuguesa'
    when v like '%ingl%' then 'linguainglesa'
    when v like '%franc%' then 'linguafrancesa'
    when v like '%mat%' then 'matematica'
    when v like '%biolog%' then 'biologia'
    when v like '%quim%' then 'quimica'
    when v like '%edfis%' or v like '%educacaofis%' then 'edf'
    when v like '%fis%' then 'fisica'
    when v like '%geo%' then 'geografia'
    when v like '%hist%' then 'historia'
    when v like '%laboral%' then 'edlaboral'
    when v like '%evp%' or v like '%visual%' then 'evp'
    when v like '%emc%' or v like '%moral%' or v like '%cidadania%' then 'emc'
    else v
  end
  from (
    select regexp_replace(
      translate(lower(coalesce(p_value, '')),
        'áàâãéêíóôõúç',
        'aaaaeeiooouc'),
      '[^a-z0-9]', '', 'g'
    ) as v
  ) normalized;
$function$;
