-- Il profilo dice anche quali categorie di calendario l'utente può creare (null = tutte).
create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'user_id', p.user_id, 'email', p.email, 'display_name', p.display_name,
    'is_superadmin', p.is_superadmin, 'can_create_teams', p.can_create_teams,
    'categories', to_jsonb(p.categories),
    'must_change_password', p.must_change_password, 'disabled', p.disabled_at is not null,
    'plans_somewhere', exists (select 1 from public.team_memberships m where m.user_id = p.user_id and m.deleted_at is null and m.role = 'planner'),
    'needs_mfa', p.is_superadmin or p.can_create_teams or exists (
      select 1 from public.team_memberships m where m.user_id = p.user_id and m.deleted_at is null and m.role = 'planner'))
  from public.profiles p where p.user_id = auth.uid();
$$;
