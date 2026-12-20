-- Si entra con la mail (Filippo, 20/12/2026): il nome utente è la mail, che
-- è anche quella dell'account. Nessuna mail viene inviata.
alter table public.profiles rename column username to email;
alter table public.profiles drop constraint profiles_username_check;
update public.profiles p set email = lower(u.email) from auth.users u where u.id = p.user_id;
alter table public.profiles add constraint profiles_email_check
  check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254);

create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'user_id', p.user_id, 'email', p.email, 'display_name', p.display_name,
    'is_superadmin', p.is_superadmin, 'can_create_teams', p.can_create_teams,
    'must_change_password', p.must_change_password, 'disabled', p.disabled_at is not null,
    'plans_somewhere', exists (select 1 from public.team_memberships m where m.user_id = p.user_id and m.deleted_at is null and m.role = 'planner'),
    'needs_mfa', p.is_superadmin or p.can_create_teams or exists (
      select 1 from public.team_memberships m where m.user_id = p.user_id and m.deleted_at is null and m.role = 'planner'))
  from public.profiles p where p.user_id = auth.uid();
$$;
