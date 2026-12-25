BEGIN;

-- A identidade VIP é fixa e só é válida enquanto o perfil correspondente
-- continuar activo e com role admin. Não confiar em metadados enviados pelo cliente.
CREATE OR REPLACE FUNCTION private.is_admin_vip()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'admin'
      AND p.status = 'active'
      AND lower(btrim(coalesce(p.email, ''))) = 'macrinondimba@gmail.com'
  );
$function$;

ALTER FUNCTION private.is_admin_vip() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.is_admin_vip() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_admin_vip() FROM anon;
GRANT EXECUTE ON FUNCTION private.is_admin_vip() TO authenticated;

-- Impedir que administradores normais usem a API directa para alterar
-- privilégios de qualquer perfil, incluindo o próprio.
CREATE OR REPLACE FUNCTION private.protect_profile_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role'
     AND NOT private.is_admin_vip() THEN
    IF NEW.id IS DISTINCT FROM (SELECT auth.uid()) THEN
      RAISE EXCEPTION 'profile update not permitted';
    END IF;

    NEW.role := OLD.role;
    NEW.status := OLD.status;
    NEW.permissions := OLD.permissions;
    NEW.email := OLD.email;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

ALTER FUNCTION private.protect_profile_privileges() OWNER TO postgres;

-- Perfis: manter leitura administrativa, mas criação só pelo VIP.
DROP POLICY IF EXISTS profiles_admin_insert ON public.profiles;
CREATE POLICY profiles_admin_insert
  ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (private.is_admin_vip());

-- A actualização do próprio perfil continua permitida; alterações a outros
-- perfis só podem ser feitas pelo VIP. O trigger protege os campos privilegiados.
DROP POLICY IF EXISTS profiles_update_self_limited ON public.profiles;
CREATE POLICY profiles_update_self_limited
  ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR private.is_admin_vip())
  WITH CHECK (id = (SELECT auth.uid()) OR private.is_admin_vip());

-- Permissões de professores: leitura preservada; escrita reservada ao VIP.
DROP POLICY IF EXISTS teacher_permissions_admin_delete ON public.teacher_permissions;
DROP POLICY IF EXISTS teacher_permissions_admin_insert ON public.teacher_permissions;
DROP POLICY IF EXISTS teacher_permissions_admin_update ON public.teacher_permissions;

CREATE POLICY teacher_permissions_vip_delete
  ON public.teacher_permissions
  FOR DELETE TO authenticated
  USING (private.is_admin_vip());

CREATE POLICY teacher_permissions_vip_insert
  ON public.teacher_permissions
  FOR INSERT TO authenticated
  WITH CHECK (private.is_admin_vip());

CREATE POLICY teacher_permissions_vip_update
  ON public.teacher_permissions
  FOR UPDATE TO authenticated
  USING (private.is_admin_vip())
  WITH CHECK (private.is_admin_vip());

-- Roster: os administradores continuam a consultar; só o VIP altera.
DROP POLICY IF EXISTS teachers_admin_all ON public.teachers;
CREATE POLICY teachers_admin_read
  ON public.teachers
  FOR SELECT TO authenticated
  USING (private.is_admin());

CREATE POLICY teachers_vip_insert
  ON public.teachers
  FOR INSERT TO authenticated
  WITH CHECK (private.is_admin_vip());

CREATE POLICY teachers_vip_update
  ON public.teachers
  FOR UPDATE TO authenticated
  USING (private.is_admin_vip())
  WITH CHECK (private.is_admin_vip());

CREATE POLICY teachers_vip_delete
  ON public.teachers
  FOR DELETE TO authenticated
  USING (private.is_admin_vip());

-- Espelho de utilizadores: preservar leitura administrativa, restringir escrita.
DROP POLICY IF EXISTS users_admin_delete ON public.users;
DROP POLICY IF EXISTS users_admin_insert ON public.users;
DROP POLICY IF EXISTS users_admin_update ON public.users;

CREATE POLICY users_vip_delete
  ON public.users
  FOR DELETE TO authenticated
  USING (private.is_admin_vip());

CREATE POLICY users_vip_insert
  ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (private.is_admin_vip());

CREATE POLICY users_vip_update
  ON public.users
  FOR UPDATE TO authenticated
  USING (private.is_admin_vip())
  WITH CHECK (private.is_admin_vip());

COMMIT;
