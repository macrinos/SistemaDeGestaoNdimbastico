-- Activa Postgres Changes nas tabelas operacionais consumidas pelo SGE.
-- Idempotente: só adiciona tabelas existentes que ainda não pertencem à publicação.
DO $$
DECLARE
  v_table text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    RAISE EXCEPTION 'A publicação supabase_realtime não existe neste projecto.';
  END IF;

  FOREACH v_table IN ARRAY ARRAY['alunos', 'notas', 'users', 'cfg', 'config']
  LOOP
    IF to_regclass(format('public.%I', v_table)) IS NOT NULL
       AND NOT EXISTS (
         SELECT 1
         FROM pg_publication_tables
         WHERE pubname = 'supabase_realtime'
           AND schemaname = 'public'
           AND tablename = v_table
       )
    THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END
$$;
