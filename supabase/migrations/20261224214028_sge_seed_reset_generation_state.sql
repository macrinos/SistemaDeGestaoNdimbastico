-- Seed the initial generation row required by authenticated SGE operations.
-- The reset trigger permits this controlled initial seed only inside this transaction.
do $$
begin
  perform set_config('sge.allow_reset', 'on', true);
  insert into public.sge_system_reset_state (id, generation)
  values (true, 0)
  on conflict (id) do nothing;
end;
$$;
