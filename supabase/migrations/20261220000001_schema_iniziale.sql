-- Staffetta: schema iniziale (20/12/2026)
-- Regole: i dati non si cancellano mai (cancellazione logica con deleted_at),
-- nessun DELETE per anon/authenticated, versioni pubblicate immutabili,
-- registro delle modifiche, RLS su ogni tabella.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tabelle
-- ---------------------------------------------------------------------------

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  first_name text not null check (char_length(first_name) between 1 and 60),
  last_name text check (char_length(last_name) <= 60),
  contact text check (char_length(contact) <= 120),
  user_id uuid references auth.users(id) on delete set null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);
create index people_team_idx on public.people(team_id);
create index people_user_idx on public.people(user_id);

create table public.team_memberships (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  user_id uuid references auth.users(id) on delete set null,
  role text not null check (role in ('planner', 'member')),
  person_id uuid references public.people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);
create unique index team_memberships_unique_active
  on public.team_memberships(team_id, user_id) where deleted_at is null;
create index team_memberships_user_idx on public.team_memberships(user_id);

create table public.shift_types (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  name text not null check (char_length(name) between 1 and 40),
  code text not null check (char_length(code) between 1 and 3),
  color text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  start_time time,
  end_time time,
  start_time2 time,
  end_time2 time,
  counts_as_work boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz,
  check ((start_time is null) = (end_time is null)),
  check ((start_time2 is null) = (end_time2 is null)),
  check (start_time2 is null or start_time is not null)
);
create index shift_types_team_idx on public.shift_types(team_id);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  name text not null check (char_length(name) between 1 and 40),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);
create index services_team_idx on public.services(team_id);

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  name text not null check (char_length(name) between 1 and 80),
  start_date date not null,
  end_date date not null,
  current_version int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz,
  check (end_date >= start_date and end_date - start_date <= 92)
);
create index plans_team_idx on public.plans(team_id);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id),
  team_id uuid not null references public.teams(id),
  person_id uuid not null references public.people(id),
  day date not null,
  shift_type_id uuid not null references public.shift_types(id),
  service_id uuid references public.services(id),
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);
create index assignments_plan_idx on public.assignments(plan_id) where deleted_at is null;

create table public.plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id),
  team_id uuid not null references public.teams(id),
  version int not null,
  snapshot jsonb not null,
  published_at timestamptz not null default now(),
  published_by uuid default auth.uid(),
  unique (plan_id, version)
);
create index plan_versions_team_idx on public.plan_versions(team_id);

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id),
  team_id uuid not null references public.teams(id),
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  revoked_at timestamptz
);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  person_id uuid references public.people(id),
  role text not null default 'member' check (role in ('planner', 'member')),
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  expires_at timestamptz not null default now() + interval '30 days',
  used_at timestamptz,
  used_by uuid,
  revoked_at timestamptz
);

create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  table_name text not null,
  row_id uuid,
  action text not null,
  old_row jsonb,
  new_row jsonb
);

-- ---------------------------------------------------------------------------
-- Trigger: updated_at, registro, immutabilità
-- ---------------------------------------------------------------------------

create or replace function public.tg_set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function public.tg_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(table_name, row_id, action, old_row, new_row)
  values (
    tg_table_name,
    coalesce((case when tg_op = 'DELETE' then old.id else new.id end), null),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

-- Le versioni pubblicate non si modificano; unica eccezione l'anonimizzazione
-- per la cancellazione di un account (variabile di sessione impostata solo
-- dalla funzione delete_my_account).
create or replace function public.tg_plan_versions_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Le versioni pubblicate non si cancellano';
  end if;
  if coalesce(current_setting('staffetta.anonimizza', true), '') <> 'si' then
    raise exception 'Le versioni pubblicate non si modificano';
  end if;
  return new;
end $$;

-- Nessuna cancellazione fisica sulle tabelle dei dati, per nessun ruolo.
create or replace function public.tg_no_delete() returns trigger
language plpgsql as $$
begin
  raise exception 'In Staffetta i dati non si cancellano: usare deleted_at';
end $$;

do $$
declare t text;
begin
  foreach t in array array['teams','people','team_memberships','shift_types','services','plans','assignments'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.tg_set_updated_at()', t);
  end loop;
  foreach t in array array['teams','people','team_memberships','shift_types','services','plans','assignments','plan_versions','share_links','invites'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.tg_audit()', t);
    execute format('create trigger no_delete before delete on public.%I for each row execute function public.tg_no_delete()', t);
  end loop;
end $$;

create trigger immutable before update on public.plan_versions
  for each row execute function public.tg_plan_versions_immutable();

create or replace function public.tg_audit_log_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'Il registro delle modifiche non si modifica';
end $$;
create trigger append_only before update or delete on public.audit_log
  for each row execute function public.tg_audit_log_append_only();

-- Coerenza: l'assegnazione appartiene allo stesso team del piano, della
-- persona, del tipo di turno e del servizio; il giorno sta nel periodo.
create or replace function public.tg_assignment_check() returns trigger
language plpgsql as $$
declare p public.plans;
begin
  select * into p from public.plans where id = new.plan_id;
  if p.team_id <> new.team_id then raise exception 'Team del piano diverso'; end if;
  if new.day < p.start_date or new.day > p.end_date then raise exception 'Giorno fuori dal periodo del piano'; end if;
  if not exists (select 1 from public.people where id = new.person_id and team_id = new.team_id) then raise exception 'Persona di un altro team'; end if;
  if not exists (select 1 from public.shift_types where id = new.shift_type_id and team_id = new.team_id) then raise exception 'Turno di un altro team'; end if;
  if new.service_id is not null and not exists (select 1 from public.services where id = new.service_id and team_id = new.team_id) then raise exception 'Servizio di un altro team'; end if;
  return new;
end $$;
create trigger assignment_check before insert or update on public.assignments
  for each row execute function public.tg_assignment_check();

-- ---------------------------------------------------------------------------
-- Funzioni di appoggio per la RLS
-- ---------------------------------------------------------------------------

create or replace function public.is_team_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.team_memberships m
    join public.teams tm on tm.id = m.team_id and tm.deleted_at is null
    where m.team_id = t and m.user_id = auth.uid() and m.deleted_at is null
  );
$$;

create or replace function public.is_team_planner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.team_memberships m
    join public.teams tm on tm.id = m.team_id and tm.deleted_at is null
    where m.team_id = t and m.user_id = auth.uid() and m.deleted_at is null and m.role = 'planner'
  );
$$;

-- ---------------------------------------------------------------------------
-- Permessi e RLS
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, public;

alter table public.teams enable row level security;
alter table public.people enable row level security;
alter table public.team_memberships enable row level security;
alter table public.shift_types enable row level security;
alter table public.services enable row level security;
alter table public.plans enable row level security;
alter table public.assignments enable row level security;
alter table public.plan_versions enable row level security;
alter table public.share_links enable row level security;
alter table public.invites enable row level security;
alter table public.audit_log enable row level security;

-- teams: i membri leggono, i planner rinominano o archiviano; si crea con create_team()
grant select, update (name, deleted_at) on public.teams to authenticated;
create policy teams_select on public.teams for select to authenticated using (public.is_team_member(id));
create policy teams_update on public.teams for update to authenticated using (public.is_team_planner(id)) with check (public.is_team_planner(id));

-- memberships: ognuno vede quelle dei propri team; i planner cambiano ruolo o tolgono
grant select, update (role, person_id, deleted_at) on public.team_memberships to authenticated;
create policy memberships_select on public.team_memberships for select to authenticated using (public.is_team_member(team_id));
create policy memberships_update on public.team_memberships for update to authenticated using (public.is_team_planner(team_id)) with check (public.is_team_planner(team_id));

-- people, shift_types, services: membri leggono, planner scrivono
grant select, insert (team_id, first_name, last_name, contact, sort_order),
  update (first_name, last_name, contact, sort_order, deleted_at) on public.people to authenticated;
create policy people_select on public.people for select to authenticated using (public.is_team_member(team_id));
create policy people_insert on public.people for insert to authenticated with check (public.is_team_planner(team_id));
create policy people_update on public.people for update to authenticated using (public.is_team_planner(team_id)) with check (public.is_team_planner(team_id));

grant select, insert (team_id, name, code, color, start_time, end_time, start_time2, end_time2, counts_as_work, sort_order),
  update (name, code, color, start_time, end_time, start_time2, end_time2, counts_as_work, sort_order, deleted_at) on public.shift_types to authenticated;
create policy shift_types_select on public.shift_types for select to authenticated using (public.is_team_member(team_id));
create policy shift_types_insert on public.shift_types for insert to authenticated with check (public.is_team_planner(team_id));
create policy shift_types_update on public.shift_types for update to authenticated using (public.is_team_planner(team_id)) with check (public.is_team_planner(team_id));

grant select, insert (team_id, name, sort_order), update (name, sort_order, deleted_at) on public.services to authenticated;
create policy services_select on public.services for select to authenticated using (public.is_team_member(team_id));
create policy services_insert on public.services for insert to authenticated with check (public.is_team_planner(team_id));
create policy services_update on public.services for update to authenticated using (public.is_team_planner(team_id)) with check (public.is_team_planner(team_id));

-- plans e assignments (bozze): solo i planner
grant select, insert (team_id, name, start_date, end_date), update (name, start_date, end_date, deleted_at) on public.plans to authenticated;
create policy plans_select on public.plans for select to authenticated using (public.is_team_planner(team_id));
create policy plans_insert on public.plans for insert to authenticated with check (public.is_team_planner(team_id));
create policy plans_update on public.plans for update to authenticated using (public.is_team_planner(team_id)) with check (public.is_team_planner(team_id));

grant select, insert (plan_id, team_id, person_id, day, shift_type_id, service_id, note),
  update (shift_type_id, service_id, note, deleted_at) on public.assignments to authenticated;
create policy assignments_select on public.assignments for select to authenticated using (public.is_team_planner(team_id));
create policy assignments_insert on public.assignments for insert to authenticated with check (public.is_team_planner(team_id));
create policy assignments_update on public.assignments for update to authenticated using (public.is_team_planner(team_id)) with check (public.is_team_planner(team_id));

-- versioni pubblicate: lettura per tutti i membri; si creano con publish_plan()
grant select on public.plan_versions to authenticated;
create policy plan_versions_select on public.plan_versions for select to authenticated using (public.is_team_member(team_id));

-- link e inviti: solo i planner li vedono; si creano e revocano con le funzioni
grant select on public.share_links to authenticated;
create policy share_links_select on public.share_links for select to authenticated using (public.is_team_planner(team_id));
grant select on public.invites to authenticated;
create policy invites_select on public.invites for select to authenticated using (public.is_team_planner(team_id));

-- audit_log: nessun accesso dall'app (si legge con l'utenza di servizio)

-- ---------------------------------------------------------------------------
-- Funzioni dell'app (RPC)
-- ---------------------------------------------------------------------------

-- Crea un team con un modello di turni; chi lo crea è planner.
create or replace function public.create_team(p_name text, p_preset text default 'vuoto')
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  insert into public.teams(name) values (trim(p_name)) returning id into t;
  insert into public.team_memberships(team_id, user_id, role) values (t, auth.uid(), 'planner');

  if p_preset = '7x24' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order) values
      (t, 'Mattina', 'M', '#f59e0b', '06:00', '14:00', true, 1),
      (t, 'Pomeriggio', 'P', '#3b82f6', '14:00', '22:00', true, 2),
      (t, 'Notte', 'N', '#6366f1', '22:00', '06:00', true, 3),
      (t, 'Reperibilità', 'R', '#a855f7', '00:00', '00:00', false, 4),
      (t, 'Riposo', 'RI', '#94a3b8', null, null, false, 5),
      (t, 'Ferie', 'F', '#10b981', null, null, false, 6);
  elsif p_preset = 'pranzo_cena' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, start_time2, end_time2, counts_as_work, sort_order) values
      (t, 'Pranzo', 'PR', '#f59e0b', '11:00', '15:30', null, null, true, 1),
      (t, 'Cena', 'C', '#6366f1', '18:30', '23:30', null, null, true, 2),
      (t, 'Spezzato', 'S', '#ec4899', '11:00', '15:00', '19:00', '23:00', true, 3),
      (t, 'Riposo', 'RI', '#94a3b8', null, null, null, null, false, 4),
      (t, 'Ferie', 'F', '#10b981', null, null, null, null, false, 5);
    insert into public.services(team_id, name, sort_order) values (t, 'Sala', 1), (t, 'Cucina', 2);
  elsif p_preset = 'negozio' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order) values
      (t, 'Apertura', 'A', '#f59e0b', '08:30', '14:30', true, 1),
      (t, 'Chiusura', 'CH', '#3b82f6', '14:00', '20:00', true, 2),
      (t, 'Giornata', 'G', '#0ea5e9', '09:00', '18:00', true, 3),
      (t, 'Riposo', 'RI', '#94a3b8', null, null, false, 4),
      (t, 'Ferie', 'F', '#10b981', null, null, false, 5);
  else
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order) values
      (t, 'Riposo', 'RI', '#94a3b8', null, null, false, 1);
  end if;
  return t;
end $$;

-- Pubblica la bozza come nuova versione immutabile.
create or replace function public.publish_plan(p_plan uuid)
returns int language plpgsql security definer set search_path = public as $$
declare p public.plans; v int; snap jsonb;
begin
  select * into p from public.plans where id = p_plan and deleted_at is null for update;
  if p.id is null or not public.is_team_planner(p.team_id) then raise exception 'Non autorizzato'; end if;
  v := p.current_version + 1;
  snap := jsonb_build_object(
    'format', 1,
    'team', (select jsonb_build_object('id', id, 'name', name) from public.teams where id = p.team_id),
    'plan', jsonb_build_object('id', p.id, 'name', p.name, 'start_date', p.start_date, 'end_date', p.end_date, 'version', v),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'first_name', first_name, 'last_name', last_name) order by sort_order, first_name)
                        from public.people where team_id = p.team_id and (deleted_at is null or id in (select person_id from public.assignments where plan_id = p.id and deleted_at is null))), '[]'),
    'shift_types', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'code', code, 'color', color,
                        'start_time', start_time, 'end_time', end_time, 'start_time2', start_time2, 'end_time2', end_time2,
                        'counts_as_work', counts_as_work) order by sort_order, name)
                        from public.shift_types where team_id = p.team_id), '[]'),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order, name)
                        from public.services where team_id = p.team_id), '[]'),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('person_id', person_id, 'day', day, 'shift_type_id', shift_type_id,
                        'service_id', service_id, 'note', note) order by day, person_id)
                        from public.assignments where plan_id = p.id and deleted_at is null), '[]')
  );
  insert into public.plan_versions(plan_id, team_id, version, snapshot) values (p.id, p.team_id, v, snap);
  update public.plans set current_version = v where id = p.id;
  return v;
end $$;

-- Link di sola lettura
create or replace function public.create_share_link(p_plan uuid)
returns text language plpgsql security definer set search_path = public as $$
declare p public.plans; tok text;
begin
  select * into p from public.plans where id = p_plan and deleted_at is null;
  if p.id is null or not public.is_team_planner(p.team_id) then raise exception 'Non autorizzato'; end if;
  insert into public.share_links(plan_id, team_id) values (p.id, p.team_id) returning token into tok;
  return tok;
end $$;

create or replace function public.revoke_share_link(p_link uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l public.share_links;
begin
  select * into l from public.share_links where id = p_link;
  if l.id is null or not public.is_team_planner(l.team_id) then raise exception 'Non autorizzato'; end if;
  update public.share_links set revoked_at = now() where id = p_link and revoked_at is null;
end $$;

-- Apertura del link, anche senza account: ultima versione pubblicata.
create or replace function public.get_shared_plan(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select v.snapshot
  from public.share_links l
  join public.plans p on p.id = l.plan_id and p.deleted_at is null
  join public.teams t on t.id = l.team_id and t.deleted_at is null
  join public.plan_versions v on v.plan_id = l.plan_id
  where l.token = p_token and l.revoked_at is null
  order by v.version desc
  limit 1;
$$;

-- Inviti: il planner invita (eventualmente legando una persona del team)
create or replace function public.create_invite(p_team uuid, p_person uuid default null, p_role text default 'member')
returns text language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  if not public.is_team_planner(p_team) then raise exception 'Non autorizzato'; end if;
  if p_person is not null and not exists (select 1 from public.people where id = p_person and team_id = p_team and deleted_at is null) then
    raise exception 'Persona non del team';
  end if;
  insert into public.invites(team_id, person_id, role) values (p_team, p_person, p_role) returning token into tok;
  return tok;
end $$;

create or replace function public.revoke_invite(p_invite uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.invites;
begin
  select * into i from public.invites where id = p_invite;
  if i.id is null or not public.is_team_planner(i.team_id) then raise exception 'Non autorizzato'; end if;
  update public.invites set revoked_at = now() where id = p_invite and revoked_at is null;
end $$;

-- Anteprima dell'invito (nome del team e della persona) prima di accettare
create or replace function public.invite_info(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', t.name, 'person', p.first_name, 'role', i.role)
  from public.invites i
  join public.teams t on t.id = i.team_id and t.deleted_at is null
  left join public.people p on p.id = i.person_id
  where i.token = p_token and i.used_at is null and i.revoked_at is null and i.expires_at > now();
$$;

create or replace function public.accept_invite(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare i public.invites; m uuid;
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  select * into i from public.invites
   where token = p_token and used_at is null and revoked_at is null and expires_at > now() for update;
  if i.id is null then raise exception 'Invito non valido o scaduto'; end if;
  select id into m from public.team_memberships where team_id = i.team_id and user_id = auth.uid() and deleted_at is null;
  if m is null then
    insert into public.team_memberships(team_id, user_id, role, person_id) values (i.team_id, auth.uid(), i.role, i.person_id);
  elsif i.person_id is not null then
    update public.team_memberships set person_id = i.person_id where id = m;
  end if;
  if i.person_id is not null then
    update public.people set user_id = auth.uid() where id = i.person_id;
  end if;
  update public.invites set used_at = now(), used_by = auth.uid() where id = i.id;
  return i.team_id;
end $$;

-- Cancellazione dell'account (obbligo GDPR e Play Store): i turni restano,
-- la persona viene anonimizzata anche nelle versioni pubblicate.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid(); r record; n int := 0;
begin
  if uid is null then raise exception 'Serve l''accesso'; end if;
  perform set_config('staffetta.anonimizza', 'si', true);
  for r in select id, team_id from public.people where user_id = uid loop
    n := n + 1;
    update public.people set first_name = 'Ex membro', last_name = left(r.id::text, 4), contact = null, user_id = null where id = r.id;
    update public.plan_versions v
       set snapshot = jsonb_set(v.snapshot, '{people}', (
         select coalesce(jsonb_agg(case when e->>'id' = r.id::text
                  then e || jsonb_build_object('first_name', 'Ex membro', 'last_name', left(r.id::text, 4)) else e end), '[]')
         from jsonb_array_elements(v.snapshot->'people') e))
     where v.team_id = r.team_id;
  end loop;
  update public.team_memberships set deleted_at = now() where user_id = uid and deleted_at is null;
  update public.invites set used_by = null where used_by = uid;
  delete from auth.users where id = uid;
end $$;

grant execute on function public.create_team(text, text) to authenticated;
grant execute on function public.publish_plan(uuid) to authenticated;
grant execute on function public.create_share_link(uuid) to authenticated;
grant execute on function public.revoke_share_link(uuid) to authenticated;
grant execute on function public.get_shared_plan(text) to anon, authenticated;
grant execute on function public.create_invite(uuid, uuid, text) to authenticated;
grant execute on function public.revoke_invite(uuid) to authenticated;
grant execute on function public.invite_info(text) to anon, authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.is_team_member(uuid) to authenticated;
grant execute on function public.is_team_planner(uuid) to authenticated;

-- I nuovi oggetti creati in futuro non ricevono permessi automatici.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
