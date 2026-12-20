-- Limiti per planner (calendari e persone), amministratori che vedono tutto,
-- eliminazione definitiva di un account con i suoi calendari (decisione del
-- 20/12/2026: la cancellazione vera la può fare solo l'amministratore),
-- uscita immediata dalle sessioni, richieste dalla pagina pubblica.

-- ---------- limiti ----------
alter table public.profiles
  add column max_teams int not null default 1 check (max_teams between 0 and 500),
  add column max_people int not null default 20 check (max_people between 1 and 1000);
alter table public.teams
  add column owner_id uuid,
  add column max_people int check (max_people between 1 and 1000);
update public.teams set owner_id = created_by;
alter table public.teams alter column owner_id set default auth.uid();
-- chi pianifica non cambia i propri limiti: nessun grant su owner_id e max_people

create or replace function public.tg_people_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int;
begin
  if new.deleted_at is not null or (tg_op = 'UPDATE' and old.deleted_at is null) then return new; end if;
  select coalesce(t.max_people, p.max_people) into lim
    from public.teams t left join public.profiles p on p.user_id = t.owner_id and not p.is_superadmin
    where t.id = new.team_id;
  if lim is not null and (select count(*) from public.people where team_id = new.team_id and deleted_at is null and id <> new.id) >= lim then
    raise exception 'Hai raggiunto il limite di % persone per questo calendario. Contatta l''amministratore.', lim;
  end if;
  return new;
end $$;
create trigger people_limit before insert or update on public.people for each row execute function public.tg_people_limit();

create or replace function public.create_team_checked(p_name text, p_preset text default 'vuoto')
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid; pr public.profiles;
begin
  select * into pr from public.profiles where user_id = auth.uid() and disabled_at is null for update;
  if not public.has_aal2() or pr.user_id is null or not (pr.can_create_teams or pr.is_superadmin) then
    raise exception 'Non autorizzato a creare calendari';
  end if;
  if not pr.is_superadmin and (select count(*) from public.teams where owner_id = auth.uid() and deleted_at is null) >= pr.max_teams then
    raise exception 'Hai raggiunto il limite di calendari (%). Contatta l''amministratore.', pr.max_teams;
  end if;
  if p_preset = 'hotel_ristoranti' then
    t := public.create_team(p_name, 'vuoto');
    update public.teams set category = 'hotel_ristoranti' where id = t;
    return t;
  end if;
  return public.create_team(p_name, p_preset);
end $$;

-- ---------- l'amministratore vede e gestisce tutto ----------
create or replace function public.is_team_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_superadmin() or (public.is_active_user() and exists (
    select 1 from public.team_memberships m
    join public.teams tm on tm.id = m.team_id and tm.deleted_at is null
    where m.team_id = t and m.user_id = auth.uid() and m.deleted_at is null));
$$;
create or replace function public.is_team_planner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_superadmin() or (public.has_aal2() and public.is_active_user() and exists (
    select 1 from public.team_memberships m
    join public.teams tm on tm.id = m.team_id and tm.deleted_at is null
    where m.team_id = t and m.user_id = auth.uid() and m.deleted_at is null and m.role = 'planner'));
$$;

-- ---------- uscita immediata ----------
create or replace function public.kick_user(p_user uuid) returns void
language sql security definer set search_path = public, auth as $$
  delete from auth.sessions where user_id = p_user;
$$;
revoke execute on function public.kick_user(uuid) from public, anon, authenticated;
grant execute on function public.kick_user(uuid) to service_role;

-- ---------- eliminazione definitiva ----------
-- Solo dentro purge_account i blocchi sulle cancellazioni si aprono.
create or replace function public.purging() returns boolean
language sql stable as $$ select current_setting('staffetta.elimina', true) = 'si' $$;

create or replace function public.tg_no_delete() returns trigger
language plpgsql as $$
begin
  if public.purging() then return old; end if;
  raise exception 'In Staffetta i dati non si cancellano: usare deleted_at';
end $$;
create or replace function public.tg_audit_log_append_only() returns trigger
language plpgsql as $$
begin
  if public.purging() and tg_op = 'DELETE' then return old; end if;
  raise exception 'Il registro delle modifiche non si modifica';
end $$;
do $$
declare t text;
begin
  -- il registro non deve ricopiare ciò che si sta eliminando
  for t in select c.relname from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace n on n.oid = c.relnamespace
           where g.tgname = 'audit' and n.nspname = 'public' loop
    execute format('drop trigger audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row when (current_setting(''staffetta.elimina'', true) is distinct from ''si'') execute function public.tg_audit()', t);
  end loop;
end $$;

-- Elimina l'account, i calendari di cui è titolare e gli account che stavano
-- solo in quei calendari. Con p_dry = true conta soltanto.
create or replace function public.purge_account(p_user uuid, p_dry boolean default true)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare teams_ids uuid[]; users_ids uuid[]; res jsonb;
begin
  if exists (select 1 from public.profiles where user_id = p_user and is_superadmin) then
    raise exception 'Un amministratore non si elimina';
  end if;
  select coalesce(array_agg(id), '{}') into teams_ids from public.teams where owner_id = p_user;
  select array_agg(distinct u) into users_ids from (
    select p_user as u
    union
    select m.user_id from public.team_memberships m
    join public.profiles pr on pr.user_id = m.user_id and not pr.is_superadmin and not pr.can_create_teams
    where m.team_id = any(teams_ids) and m.user_id is not null
      and not exists (select 1 from public.team_memberships o where o.user_id = m.user_id and o.deleted_at is null and o.team_id <> all(teams_ids))
  ) x;
  res := jsonb_build_object(
    'teams', (select coalesce(jsonb_agg(name order by name), '[]') from public.teams where id = any(teams_ids)),
    'accounts', (select coalesce(jsonb_agg(email order by email), '[]') from public.profiles where user_id = any(users_ids)),
    'plans', (select count(*) from public.plans where team_id = any(teams_ids)));
  if p_dry then return res; end if;

  perform set_config('staffetta.elimina', 'si', true);
  delete from public.audit_log where row_id = any(users_ids) or user_id = any(users_ids)
    or coalesce(new_row->>'team_id', old_row->>'team_id') = any(teams_ids::text[]) or row_id = any(teams_ids);
  delete from public.assignments where team_id = any(teams_ids);
  delete from public.plan_requests where team_id = any(teams_ids);
  delete from public.plan_versions where team_id = any(teams_ids);
  delete from public.share_links where team_id = any(teams_ids);
  delete from public.invites where team_id = any(teams_ids);
  delete from public.plans where team_id = any(teams_ids);
  delete from public.team_memberships where team_id = any(teams_ids) or user_id = any(users_ids);
  update public.people set user_id = null where user_id = any(users_ids);
  delete from public.people where team_id = any(teams_ids);
  delete from public.shift_types where team_id = any(teams_ids);
  delete from public.services where team_id = any(teams_ids);
  delete from public.teams where id = any(teams_ids);
  delete from auth.users where id = any(users_ids);  -- il profilo cade a cascata
  return res;
end $$;
revoke execute on function public.purge_account(uuid, boolean) from public, anon, authenticated;
grant execute on function public.purge_account(uuid, boolean) to service_role;

-- ---------- richieste dalla pagina pubblica ----------
create table public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  message text not null check (char_length(message) between 5 and 2000),
  created_at timestamptz not null default now(),
  mailed_at timestamptz,
  handled_at timestamptz
);
alter table public.contact_requests enable row level security;
grant select, update (handled_at), delete on public.contact_requests to authenticated;
create policy contact_admin on public.contact_requests for all to authenticated using (public.is_superadmin()) with check (public.is_superadmin());
grant all on public.contact_requests to service_role;
