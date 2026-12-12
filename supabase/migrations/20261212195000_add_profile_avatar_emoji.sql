-- Preferência visual individual do perfil (professores e administradores).
-- Os privilégios de role/status/permissões continuam protegidos pelo trigger existente.
alter table public.profiles
  add column if not exists avatar_emoji text;

alter table public.profiles
  drop constraint if exists profiles_avatar_emoji_length_check;

alter table public.profiles
  add constraint profiles_avatar_emoji_length_check
  check (avatar_emoji is null or char_length(avatar_emoji) <= 16);
