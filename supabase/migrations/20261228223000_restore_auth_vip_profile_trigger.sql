-- Restore the Auth -> profiles trigger and backfill the already-created VIP account.
-- The existing handle_new_auth_user() function remains the sole source of role assignment.
begin;

drop trigger if exists on_auth_user_created_sge on auth.users;

create trigger on_auth_user_created_sge
  after insert on auth.users
  for each row
  execute function public.handle_new_auth_user();

-- This migration is an audited administrative repair. The local setting is
-- transaction-scoped and only permits the targeted backfill through the
-- existing reset-generation guard; it does not persist beyond this transaction.
set local sge.allow_reset = 'on';

insert into public.profiles (id, full_name, email, role, status)
select
  u.id,
  'Macrino Gregório Ndimba Salvador',
  u.email,
  case
    when not exists (
      select 1
      from public.profiles p
      where p.role = 'admin' and p.status = 'active'
    ) then 'admin'
    else 'pending'
  end,
  case
    when not exists (
      select 1
      from public.profiles p
      where p.role = 'admin' and p.status = 'active'
    ) then 'active'
    else 'pending'
  end
from auth.users u
where lower(coalesce(u.email, '')) = 'macrinondimba@gmail.com'
  and not exists (
    select 1 from public.profiles p where p.id = u.id
  );

commit;
