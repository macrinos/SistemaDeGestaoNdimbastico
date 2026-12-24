-- Harden public-schema row-level security and client table privileges.
-- The MCN has an ensure_rls event trigger which was not represented in the
-- recovered migration history. Recreate that protection for clean projects.

BEGIN;

-- Remove DDL/destructive table privileges from API client roles while
-- preserving the SELECT/INSERT/UPDATE/DELETE grants used by the SGE.
REVOKE TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public
  FROM anon, authenticated;

-- PostgreSQL 17+ adds MAINTAIN (VACUUM, ANALYZE, CLUSTER, REINDEX,
-- REFRESH MATERIALIZED VIEW and LOCK TABLE). Keep compatibility with PG15/16.
DO $
BEGIN
  IF current_setting('server_version_num')::integer >= 170000 THEN
    EXECUTE 'REVOKE MAINTAIN ON ALL TABLES IN SCHEMA public FROM anon, authenticated';
  END IF;
END;
$;

-- Supabase projects may create public tables as either postgres or
-- supabase_admin. Apply the same least-privilege rule to future tables.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'supabase_admin') THEN
    RAISE EXCEPTION 'Required Supabase owner roles postgres/supabase_admin are missing';
  END IF;
END;
$$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;

DO $
BEGIN
  IF current_setting('server_version_num')::integer >= 170000 THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE MAINTAIN ON TABLES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE MAINTAIN ON TABLES FROM anon, authenticated';
  END IF;
END;
$;

-- Enable RLS on every current public table. Do not FORCE RLS: table owners
-- and service_role retain the established administrative behaviour.
DO $$
DECLARE
  v_table record;
BEGIN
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

-- Keep future public tables protected automatically. The function uses a
-- fixed search_path and fails closed: an RLS activation error aborts the DDL
-- instead of silently leaving a newly-created table exposed.
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
RETURNS event_trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_command record;
  v_table name;
BEGIN
  FOR v_command IN
    SELECT *
    FROM pg_catalog.pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table', 'partitioned table')
      AND schema_name = 'public'
  LOOP
    SELECT c.relname
      INTO v_table
    FROM pg_catalog.pg_class AS c
    WHERE c.oid = v_command.objid
      AND c.relkind IN ('r', 'p');

    IF FOUND THEN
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

-- CREATE EVENT TRIGGER has no IF NOT EXISTS. Reuse only a matching trigger;
-- refuse to silently replace an unrelated trigger with the same name.
DO $$
DECLARE
  v_function oid := pg_catalog.to_regprocedure('public.rls_auto_enable()');
  v_existing_function oid;
  v_existing_tags text[];
  v_existing_event text;
BEGIN
  SELECT evtfoid, evttags, evtevent
    INTO v_existing_function, v_existing_tags, v_existing_event
  FROM pg_catalog.pg_event_trigger
  WHERE evtname = 'ensure_rls';

  IF FOUND THEN
    IF v_existing_function <> v_function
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

-- Fail the migration if any public table remains without RLS or if a client
-- role still has a destructive/DDL table privilege through direct or
-- inherited grants.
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

  IF current_setting('server_version_num')::integer >= 170000 AND EXISTS (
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

  -- A per-schema REVOKE cannot cancel a global default GRANT. Also
  -- inspect schema-local PUBLIC grants and grants inherited through roles.
  -- Fail closed if future public tables could regain prohibited privileges.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_default_acl AS d
    CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) AS a
    WHERE d.defaclobjtype = 'r'
      AND d.defaclnamespace IN (0, 'public'::regnamespace)
      AND d.defaclrole IN ('postgres'::regrole, 'supabase_admin'::regrole)
      AND CASE
        WHEN a.grantee = 0 THEN true
        ELSE pg_catalog.pg_has_role('anon', a.grantee, 'USAGE')
          OR pg_catalog.pg_has_role('authenticated', a.grantee, 'USAGE')
      END
      AND a.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')
  ) THEN
    RAISE EXCEPTION 'Default ACL grants prohibited table privileges to PUBLIC/anon/authenticated or inherited roles';
  END IF;

  IF current_setting('server_version_num')::integer >= 170000 AND EXISTS (
    SELECT 1
    FROM pg_catalog.pg_default_acl AS d
    CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) AS a
    WHERE d.defaclobjtype = 'r'
      AND d.defaclnamespace IN (0, 'public'::regnamespace)
      AND d.defaclrole IN ('postgres'::regrole, 'supabase_admin'::regrole)
      AND CASE
        WHEN a.grantee = 0 THEN true
        ELSE pg_catalog.pg_has_role('anon', a.grantee, 'USAGE')
          OR pg_catalog.pg_has_role('authenticated', a.grantee, 'USAGE')
      END
      AND a.privilege_type = 'MAINTAIN'
  ) THEN
    RAISE EXCEPTION 'Default ACL grants MAINTAIN to PUBLIC/anon/authenticated or inherited roles';
  END IF;
END;
$$;

COMMIT;
