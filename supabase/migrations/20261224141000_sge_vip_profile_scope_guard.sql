BEGIN;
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
    NEW.disciplinas := OLD.disciplinas;
    NEW.teacher_id := OLD.teacher_id;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;
ALTER FUNCTION private.protect_profile_privileges() OWNER TO postgres;
COMMIT;