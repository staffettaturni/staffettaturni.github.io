-- Regole del team per categoria (prima: Hotel e ristoranti), dati dei servizi
-- (ristorante, copertura minima, periodo di apertura), scheda della persona
-- (contratto, servizi che non fa, disponibilità fissa), esigenze del piano.
-- Una persona può fare più servizi nello stesso giorno (full time = 2).

-- ---------- team ----------
alter table public.teams
  add column category text not null default 'generico' check (category in ('generico', 'hotel_ristoranti')),
  add column settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object');
grant update (category, settings) on public.teams to authenticated;

-- ---------- servizi (shift_types): ristorante, copertura, apertura ----------
alter table public.shift_types
  add column service_id uuid references public.services(id),
  add column min_staff int check (min_staff between 0 and 50),
  add column active_from date,
  add column active_to date,
  add constraint shift_types_periodo check (active_from is null or active_to is null or active_to >= active_from);
grant insert (service_id, min_staff, active_from, active_to), update (service_id, min_staff, active_from, active_to) on public.shift_types to authenticated;

create or replace function public.tg_shift_type_check() returns trigger
language plpgsql as $$
begin
  if new.service_id is not null and not exists (select 1 from public.services where id = new.service_id and team_id = new.team_id) then
    raise exception 'Ristorante di un altro team';
  end if;
  return new;
end $$;
create trigger shift_type_check before insert or update on public.shift_types for each row execute function public.tg_shift_type_check();

-- ---------- persone ----------
alter table public.people
  add column contract text check (contract in ('full', 'part')),
  add column excluded_shift_types uuid[] not null default '{}',
  add column availability jsonb not null default '[]'::jsonb check (jsonb_typeof(availability) = 'array');
grant insert (contract, excluded_shift_types, availability), update (contract, excluded_shift_types, availability) on public.people to authenticated;

-- ---------- più servizi al giorno, mai lo stesso due volte ----------
drop index public.assignments_cella_unica;
create unique index assignments_servizio_unico on public.assignments (plan_id, person_id, day, shift_type_id) where deleted_at is null;

-- ---------- esigenze del piano ----------
-- persona: off, ferie, solo_mattina, solo_pomeriggio, non_disponibile
-- hotel:   extra (servono N persone in più su un servizio), chiuso (servizio chiuso quel giorno)
create table public.plan_requests (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id),
  team_id uuid not null references public.teams(id),
  kind text not null check (kind in ('off', 'ferie', 'solo_mattina', 'solo_pomeriggio', 'non_disponibile', 'extra', 'chiuso')),
  person_id uuid references public.people(id),
  shift_type_id uuid references public.shift_types(id),
  day date not null,
  day_to date,
  extra int check (extra between 1 and 50),
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz,
  check (day_to is null or day_to >= day),
  check ((kind in ('extra', 'chiuso')) = (person_id is null)),
  check (kind not in ('extra', 'chiuso') or shift_type_id is not null),
  check (kind <> 'extra' or extra is not null)
);
create index on public.plan_requests (plan_id) where deleted_at is null;
create trigger set_updated_at before update on public.plan_requests for each row execute function public.tg_set_updated_at();
create trigger audit after insert or update or delete on public.plan_requests for each row execute function public.tg_audit();
create trigger no_delete before delete on public.plan_requests for each row execute function public.tg_no_delete();

create or replace function public.tg_plan_request_check() returns trigger
language plpgsql as $$
declare p public.plans;
begin
  select * into p from public.plans where id = new.plan_id;
  if p.team_id <> new.team_id then raise exception 'Team del piano diverso'; end if;
  if new.person_id is not null and not exists (select 1 from public.people where id = new.person_id and team_id = new.team_id) then raise exception 'Persona di un altro team'; end if;
  if new.shift_type_id is not null and not exists (select 1 from public.shift_types where id = new.shift_type_id and team_id = new.team_id) then raise exception 'Servizio di un altro team'; end if;
  return new;
end $$;
create trigger plan_request_check before insert or update on public.plan_requests for each row execute function public.tg_plan_request_check();

alter table public.plan_requests enable row level security;
-- ferie e impegni sono dati personali: li vede solo chi pianifica
grant select, insert (plan_id, team_id, kind, person_id, shift_type_id, day, day_to, extra, note),
  update (kind, person_id, shift_type_id, day, day_to, extra, note, deleted_at) on public.plan_requests to authenticated;
create policy plan_requests_select on public.plan_requests for select to authenticated using (public.is_team_planner(team_id));
create policy plan_requests_insert on public.plan_requests for insert to authenticated with check (public.is_team_planner(team_id));
create policy plan_requests_update on public.plan_requests for update to authenticated using (public.is_team_planner(team_id)) with check (public.is_team_planner(team_id));

-- ---------- nuovo team per categoria ----------
create or replace function public.create_team_checked(p_name text, p_preset text default 'vuoto')
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if not public.has_aal2() or not exists (
    select 1 from public.profiles where user_id = auth.uid() and disabled_at is null and (can_create_teams or is_superadmin)) then
    raise exception 'Non autorizzato a creare team';
  end if;
  if p_preset = 'hotel_ristoranti' then
    t := public.create_team(p_name, 'vuoto');
    update public.teams set category = 'hotel_ristoranti' where id = t;
    return t;
  end if;
  return public.create_team(p_name, p_preset);
end $$;
