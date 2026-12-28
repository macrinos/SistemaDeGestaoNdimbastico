-- O marcador deve acompanhar o manifesto actual de migrações, sem fixar o total
-- histórico no número 86 da reconstrução inicial.
BEGIN;

ALTER TABLE public.sge_manual_installation_marker
  DROP CONSTRAINT IF EXISTS sge_manual_installation_marker_migration_count_check;

ALTER TABLE public.sge_manual_installation_marker
  ADD CONSTRAINT sge_manual_installation_marker_migration_count_check
  CHECK (migration_count >= 0);

COMMIT;
