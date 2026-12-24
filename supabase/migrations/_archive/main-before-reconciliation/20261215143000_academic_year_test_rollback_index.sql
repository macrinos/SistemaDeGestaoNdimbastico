-- Indexa a FK created_by do snapshot para evitar varrimentos ao eliminar utilizadores.
create index if not exists academic_year_test_snapshots_created_by_idx
  on public.academic_year_test_snapshots(created_by);
