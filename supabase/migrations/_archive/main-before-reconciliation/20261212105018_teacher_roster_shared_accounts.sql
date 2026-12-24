create table if not exists public.teachers (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists teacher_id text;

create unique index if not exists profiles_teacher_id_uidx
  on public.profiles (teacher_id)
  where teacher_id is not null;

alter table public.teachers enable row level security;
revoke all on table public.teachers from anon;
grant select, insert, update, delete on table public.teachers to authenticated;

drop policy if exists teachers_admin_all on public.teachers;
create policy teachers_admin_all
  on public.teachers
  for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());
