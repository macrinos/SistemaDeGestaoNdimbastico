-- Harden public-schema row-level security and client table privileges.
-- Recreate the MCN's RLS protection as part of the clean-project migration chain.

BEGIN;

-- The ALL TABLES revokes below require ownership or membership in the owner.
-- Fail with a clear message before touching any ACL if public objects are
-- owned by a role other than the migration role.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND c.relowner <> 'postgres'::regrole
  ) THEN
    RAISE EXCEPTION 'Public tables/views must be owned by postgres before privilege hardening';
  END IF;
END;
$$;

-- Keep only the DML privileges required by the SGE on API client roles.
REVOKE TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public
  FROM anon, authenticated;

-- PostgreSQL 17+ adds MAINTAIN (VACUUM, ANALYZE, CLUSTER, REINDEX,
-- REFRESH MATERIALIZED VIEW and LOCK TABLE). Keep compatibility with PG15/16.
DO $$
BEGIN
  IF current_setting('server_version_num')::integer >= 170000 THEN
    EXECUTE 'REVOKE MAINTAIN ON ALL TABLES IN SCHEMA public FROM anon, authenticated';
  END IF;
END;
$$;

-- All SGE public tables in the baseline are created by the migration role.
-- Supabase's postgres role is not a member of supabase_admin, so this
-- migration cannot alter supabase_admin's default privileges.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres'
  ) THEN
    RAISE EXCEPTION 'Required Supabase migration role postgres is missing';
  END IF;
END;
$$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;

DO $$
BEGIN
  IF current_setting('server_version_num')::integer >= 170000 THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE MAINTAIN ON TABLES FROM anon, authenticated';
  END IF;
END;
$$;

-- Enable RLS on every existing public table. Do not FORCE RLS: preserve the
-- established owner/service_role administrative behaviour.
DO $$
DECLARE
  v_table record;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relowner <> 'postgres'::regrole
  ) THEN
    RAISE EXCEPTION 'Public schema contains a table not owned by postgres; default ACL hardening cannot be guaranteed';
  END IF;

  FOR v_table IN
    SELECT n.nspname, c.relname
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',
      v_table.nspname,
      v_table.relname
    );
  END LOOP;
END;
$$;

-- Protect future public tables. Only postgres may create them: the migration
-- role cannot safely change supabase_admin's default ACLs.
DO $$
DECLARE
  v_existing_function_owner oid;
BEGIN
  SELECT p.proowner
    INTO v_existing_function_owner
  FROM pg_catalog.pg_proc AS p
  WHERE p.oid = pg_catalog.to_regprocedure('public.rls_auto_enable()');

  IF FOUND AND v_existing_function_owner <> 'postgres'::regrole THEN
    RAISE EXCEPTION 'Existing public.rls_auto_enable() is not owned by postgres';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
RETURNS event_trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_command record;
  v_table name;
  v_owner oid;
BEGIN
  FOR v_command IN
    SELECT *
    FROM pg_catalog.pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table', 'partitioned table')
      AND schema_name = 'public'
  LOOP
    SELECT c.relname, c.relowner
      INTO v_table, v_owner
    FROM pg_catalog.pg_class AS c
    WHERE c.oid = v_command.objid
      AND c.relkind IN ('r', 'p');

    IF FOUND THEN
      IF v_owner <> 'postgres'::regrole THEN
        RAISE EXCEPTION 'Public tables must be created by postgres; refusing owner % for %',
          pg_catalog.pg_get_userbyid(v_owner), v_command.object_identity;
      END IF;

      EXECUTE pg_catalog.format(
        'ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',
        v_command.schema_name,
        v_table
      );
    END IF;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- CREATE EVENT TRIGGER has no IF NOT EXISTS. Reuse only a matching trigger.
DO $$
DECLARE
  v_function oid := pg_catalog.to_regprocedure('public.rls_auto_enable()');
  v_existing_function oid;
  v_existing_tags text[];
  v_existing_event text;
  v_existing_owner oid;
BEGIN
  SELECT evtfoid, evttags, evtevent, evtowner
    INTO v_existing_function, v_existing_tags, v_existing_event, v_existing_owner
  FROM pg_catalog.pg_event_trigger
  WHERE evtname = 'ensure_rls';

  IF FOUND THEN
    IF v_existing_function <> v_function
       OR v_existing_owner <> 'postgres'::regrole
       OR v_existing_event IS DISTINCT FROM 'ddl_command_end'
       OR v_existing_tags IS DISTINCT FROM ARRAY['CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO']::text[] THEN
      RAISE EXCEPTION 'Event trigger ensure_rls already exists with an unexpected definition';
    END IF;
    EXECUTE 'ALTER EVENT TRIGGER ensure_rls ENABLE';
  ELSE
    EXECUTE $ddl$
      CREATE EVENT TRIGGER ensure_rls
      ON ddl_command_end
      WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      EXECUTE FUNCTION public.rls_auto_enable()
    $ddl$;
  END IF;
END;
$$;

-- Fail closed if any existing table or effective client privilege is unsafe.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Public schema contains a table without row-level security';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relowner <> 'postgres'::regrole
  ) THEN
    RAISE EXCEPTION 'Public schema contains a table not owned by postgres';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND (
        pg_catalog.has_table_privilege('anon', c.oid, 'TRUNCATE')
        OR pg_catalog.has_table_privilege('authenticated', c.oid, 'TRUNCATE')
        OR pg_catalog.has_table_privilege('anon', c.oid, 'REFERENCES')
        OR pg_catalog.has_table_privilege('authenticated', c.oid, 'REFERENCES')
        OR pg_catalog.has_table_privilege('anon', c.oid, 'TRIGGER')
        OR pg_catalog.has_table_privilege('authenticated', c.oid, 'TRIGGER')
      )
  ) THEN
    RAISE EXCEPTION 'anon/authenticated retain TRUNCATE, REFERENCES or TRIGGER on a public table';
  END IF;

  IF current_setting('server_version_num')::integer >= 170000 THEN
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p')
        AND (
          pg_catalog.has_table_privilege('anon', c.oid, 'MAINTAIN')
          OR pg_catalog.has_table_privilege('authenticated', c.oid, 'MAINTAIN')
        )
    ) THEN
      RAISE EXCEPTION 'anon/authenticated retain MAINTAIN on a public table';
    END IF;
  END IF;

  -- Per-schema REVOKE cannot cancel global default GRANTs. Inspect both
  -- global and public-schema ACLs, including PUBLIC and inherited role grants.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_default_acl AS d
    CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) AS a
    WHERE d.defaclobjtype = 'r'
      AND d.defaclnamespace IN (0, 'public'::regnamespace)
      AND d.defaclrole = 'postgres'::regrole
      AND CASE
        WHEN a.grantee = 0 THEN true
        ELSE pg_catalog.pg_has_role('anon', a.grantee, 'USAGE')
          OR pg_catalog.pg_has_role('authenticated', a.grantee, 'USAGE')
      END
      AND a.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')
  ) THEN
    RAISE EXCEPTION 'postgres default ACL grants prohibited table privileges to PUBLIC/anon/authenticated or inherited roles';
  END IF;

  IF current_setting('server_version_num')::integer >= 170000 THEN
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_default_acl AS d
      CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) AS a
      WHERE d.defaclobjtype = 'r'
        AND d.defaclnamespace IN (0, 'public'::regnamespace)
        AND d.defaclrole = 'postgres'::regrole
        AND CASE
          WHEN a.grantee = 0 THEN true
          ELSE pg_catalog.pg_has_role('anon', a.grantee, 'USAGE')
            OR pg_catalog.pg_has_role('authenticated', a.grantee, 'USAGE')
        END
        AND a.privilege_type = 'MAINTAIN'
    ) THEN
      RAISE EXCEPTION 'postgres default ACL grants MAINTAIN to PUBLIC/anon/authenticated or inherited roles';
    END IF;
  END IF;
END;
$$;

COMMIT;
