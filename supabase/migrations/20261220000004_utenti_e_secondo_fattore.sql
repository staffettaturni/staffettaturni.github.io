-- Utenti creati dagli amministratori (iscrizione chiusa), nome utente al
-- posto della mail, superamministratore, permesso di creare team, utenti
-- sospesi, password provvisoria da cambiare. Chi pianifica deve aver
-- verificato il secondo fattore (app Authenticator, sessione aal2) per
-- leggere le bozze e scrivere qualunque cosa.

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  is_superadmin boolean not null default false,
  can_create_teams boolean not null default false,
  must_change_password boolean not null default true,
  disabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create trigger set_updated_at before update on public.profiles for each row execute function public.tg_set_updated_at();
create trigger audit after insert or update or delete on public.profiles for each row execute function public.tg_audit();

alter table public.profiles enable row level security;
grant select on public.profiles to authenticated;

create or replace function public.has_aal2() returns boolean
language sql stable as $$
  select coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2';
$$;

create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and disabled_at is null);
$$;

create or replace function public.is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_aal2() and exists (
    select 1 from public.profiles where user_id = auth.uid() and is_superadmin and disabled_at is null);
$$;

-- Ognuno vede il proprio profilo e quelli delle persone dei propri team;
-- il superamministratore vede tutti.
create policy profiles_select on public.profiles for select to authenticated using (
  user_id = auth.uid()
  or public.is_superadmin()
  or exists (select 1 from public.team_memberships a join public.team_memberships b on a.team_id = b.team_id
             where a.user_id = auth.uid() and a.deleted_at is null and b.user_id = profiles.user_id and b.deleted_at is null)
);

-- Membri: utente attivo. Planner: utente attivo e secondo fattore verificato.
create or replace function public.is_team_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_active_user() and exists (
    select 1 from public.team_memberships m
    join public.teams tm on tm.id = m.team_id and tm.deleted_at is null
    where m.team_id = t and m.user_id = auth.uid() and m.deleted_at is null
  );
$$;

create or replace function public.is_team_planner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_aal2() and public.is_active_user() and exists (
    select 1 from public.team_memberships m
    join public.teams tm on tm.id = m.team_id and tm.deleted_at is null
    where m.team_id = t and m.user_id = auth.uid() and m.deleted_at is null and m.role = 'planner'
  );
$$;

-- Il profilo di chi è collegato (con le informazioni per l'app).
create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'user_id', p.user_id, 'username', p.username, 'display_name', p.display_name,
    'is_superadmin', p.is_superadmin, 'can_create_teams', p.can_create_teams,
    'must_change_password', p.must_change_password, 'disabled', p.disabled_at is not null,
    'plans_somewhere', exists (select 1 from public.team_memberships m where m.user_id = p.user_id and m.deleted_at is null and m.role = 'planner'),
    'needs_mfa', p.is_superadmin or p.can_create_teams or exists (
      select 1 from public.team_memberships m where m.user_id = p.user_id and m.deleted_at is null and m.role = 'planner'))
  from public.profiles p where p.user_id = auth.uid();
$$;

create or replace function public.password_changed() returns void
language sql security definer set search_path = public as $$
  update public.profiles set must_change_password = false where user_id = auth.uid();
$$;

-- Si crea un team solo con il permesso e il secondo fattore verificato.
create or replace function public.create_team_checked(p_name text, p_preset text default 'vuoto')
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.has_aal2() or not exists (
    select 1 from public.profiles where user_id = auth.uid() and disabled_at is null and (can_create_teams or is_superadmin)) then
    raise exception 'Non autorizzato a creare team';
  end if;
  return public.create_team(p_name, p_preset);
end $$;

revoke execute on function public.create_team(text, text) from authenticated;
grant execute on function public.create_team_checked(text, text) to authenticated;
grant execute on function public.my_profile() to authenticated;
grant execute on function public.password_changed() to authenticated;
grant execute on function public.has_aal2() to authenticated;
grant execute on function public.is_superadmin() to authenticated;
grant execute on function public.is_active_user() to authenticated;

-- Gli inviti con link non servono più: gli account li creano gli admin.
revoke execute on function public.accept_invite(text) from authenticated;
revoke execute on function public.create_invite(uuid, uuid, text) from authenticated;
revoke execute on function public.invite_info(text) from anon, authenticated;
