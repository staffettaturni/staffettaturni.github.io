-- Notifiche nell'app, richieste dei membri, terzo turno, categorie di team (22/12/2026).
-- Regole come prima: nessun DELETE, scritture solo tramite funzioni controllate.

-- ---------- categorie ----------
alter table public.teams drop constraint if exists teams_category_check;
alter table public.teams add constraint teams_category_check
  check (category in ('generico', 'hotel_ristoranti', 'ricevimento', 'ristorazione', 'farmacia'));

-- Categorie che un utente può usare quando crea un calendario (null = tutte).
alter table public.profiles add column if not exists categories text[]
  check (categories is null or categories <@ array['generico', 'hotel_ristoranti', 'ricevimento', 'ristorazione', 'farmacia']);

-- ---------- terzo turno ----------
alter table public.assignments add column if not exists extra_turn boolean not null default false;
grant insert (extra_turn) on public.assignments to authenticated;

-- ---------- notifiche ----------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  team_id uuid references public.teams(id),
  kind text not null check (kind in ('piano', 'richiesta', 'esito')),
  title text not null check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 600),
  link text check (char_length(link) <= 200),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);
create trigger no_delete before delete on public.notifications for each row execute function public.tg_no_delete();
alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void language sql security definer set search_path = public as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids));
$$;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- ---------- richieste dei membri ----------
create table public.member_requests (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  person_id uuid not null references public.people(id),
  user_id uuid not null references auth.users(id),
  kind text not null check (kind in ('off', 'ferie', 'solo_mattina', 'solo_pomeriggio', 'non_disponibile')),
  day date not null,
  day_to date,
  note text check (char_length(note) <= 200),
  status text not null default 'in_attesa' check (status in ('in_attesa', 'accettata', 'rifiutata', 'annullata', 'revocata')),
  answer text check (char_length(answer) <= 200),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (day_to is null or (day_to >= day and day_to - day <= 62))
);
create index member_requests_team_idx on public.member_requests(team_id, status);
create trigger no_delete before delete on public.member_requests for each row execute function public.tg_no_delete();
create trigger audit after insert or update on public.member_requests for each row execute function public.tg_audit();
alter table public.member_requests enable row level security;
create policy member_requests_select on public.member_requests for select to authenticated
  using (public.is_team_planner(team_id) or (user_id = auth.uid() and public.is_active_user()));
revoke all on public.member_requests from anon, authenticated;
grant select on public.member_requests to authenticated;

create or replace function public.person_label(p uuid) returns text language sql stable security definer set search_path = public as $$
  select trim(first_name || ' ' || coalesce(last_name, '')) from public.people where id = p;
$$;

create or replace function public.create_member_request(p_team uuid, p_kind text, p_day date, p_day_to date default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare m public.team_memberships; rid uuid; who text; r record;
begin
  if not public.is_active_user() then raise exception 'Accesso non attivo'; end if;
  select * into m from public.team_memberships where team_id = p_team and user_id = auth.uid() and deleted_at is null;
  if m.id is null or m.person_id is null then raise exception 'Il tuo account non è collegato a una persona del team'; end if;
  if p_day < current_date then raise exception 'Il giorno è già passato'; end if;
  if p_day_to is not null and (p_day_to < p_day or p_day_to - p_day > 62) then raise exception 'Periodo non valido'; end if;
  if (select count(*) from public.member_requests where user_id = auth.uid() and status = 'in_attesa') >= 20 then
    raise exception 'Hai già troppe richieste in attesa';
  end if;
  insert into public.member_requests(team_id, person_id, user_id, kind, day, day_to, note)
  values (p_team, m.person_id, auth.uid(), p_kind, p_day, nullif(p_day_to, p_day), nullif(trim(p_note), '')) returning member_requests.id into rid;
  who := public.person_label(m.person_id);
  for r in select user_id from public.team_memberships where team_id = p_team and role = 'planner' and deleted_at is null and user_id is not null loop
    insert into public.notifications(user_id, team_id, kind, title, body, link)
    values (r.user_id, p_team, 'richiesta', 'Nuova richiesta di ' || who,
      case p_kind when 'off' then 'Giorno libero' when 'ferie' then 'Ferie' when 'solo_mattina' then 'Solo mattina'
        when 'solo_pomeriggio' then 'Solo pomeriggio' else 'Non disponibile' end
        || ' dal ' || to_char(p_day, 'DD/MM/YYYY') || case when p_day_to is not null and p_day_to <> p_day then ' al ' || to_char(p_day_to, 'DD/MM/YYYY') else '' end
        || coalesce('. ' || nullif(trim(p_note), ''), ''),
      '/team/' || p_team || '?tab=richieste');
  end loop;
  return rid;
end $$;

create or replace function public.answer_member_request(p_id uuid, p_accept boolean, p_answer text default null)
returns void language plpgsql security definer set search_path = public as $$
declare q public.member_requests; plan_name text;
begin
  select * into q from public.member_requests where id = p_id for update;
  if q.id is null or not public.is_team_planner(q.team_id) then raise exception 'Non autorizzato'; end if;
  if q.status <> 'in_attesa' then raise exception 'La richiesta ha già una risposta'; end if;
  update public.member_requests set status = case when p_accept then 'accettata' else 'rifiutata' end,
    answer = nullif(trim(p_answer), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into public.notifications(user_id, team_id, kind, title, body, link)
  values (q.user_id, q.team_id, 'esito', case when p_accept then 'Richiesta accettata' else 'Richiesta non accettata' end,
    to_char(q.day, 'DD/MM/YYYY') || case when q.day_to is not null then ' - ' || to_char(q.day_to, 'DD/MM/YYYY') else '' end
      || coalesce('. Nota del planner: ' || nullif(trim(p_answer), ''), ''), '/team/' || q.team_id || '?tab=richieste');
end $$;

create or replace function public.revoke_member_request(p_id uuid, p_answer text default null)
returns void language plpgsql security definer set search_path = public as $$
declare q public.member_requests;
begin
  select * into q from public.member_requests where id = p_id for update;
  if q.id is null or not public.is_team_planner(q.team_id) then raise exception 'Non autorizzato'; end if;
  if q.status <> 'accettata' then raise exception 'Si può togliere solo una richiesta accettata'; end if;
  update public.member_requests set status = 'revocata', answer = nullif(trim(p_answer), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into public.notifications(user_id, team_id, kind, title, body, link)
  values (q.user_id, q.team_id, 'esito', 'Richiesta tolta dal planner',
    to_char(q.day, 'DD/MM/YYYY') || case when q.day_to is not null then ' - ' || to_char(q.day_to, 'DD/MM/YYYY') else '' end
      || coalesce('. Nota del planner: ' || nullif(trim(p_answer), ''), ''), '/team/' || q.team_id || '?tab=richieste');
end $$;

create or replace function public.cancel_member_request(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.member_requests set status = 'annullata' where id = p_id and user_id = auth.uid() and status = 'in_attesa';
  if not found then raise exception 'Richiesta non trovata o già decisa'; end if;
end $$;

grant execute on function public.create_member_request(uuid, text, date, date, text) to authenticated;
grant execute on function public.answer_member_request(uuid, boolean, text) to authenticated;
grant execute on function public.revoke_member_request(uuid, text) to authenticated;
grant execute on function public.cancel_member_request(uuid) to authenticated;

-- ---------- pubblicazione con nota e notifiche ----------
drop function if exists public.publish_plan(uuid);
create or replace function public.publish_plan(p_plan uuid, p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare p public.plans; v int; snap jsonb; prev jsonb; r record; lst date[]; txt text; base text; cnt int;
begin
  select * into p from public.plans where id = p_plan and deleted_at is null for update;
  if p.id is null or not public.is_team_planner(p.team_id) then raise exception 'Non autorizzato'; end if;
  v := p.current_version + 1;
  snap := jsonb_build_object(
    'format', 1,
    'team', (select jsonb_build_object('id', id, 'name', name) from public.teams where id = p.team_id),
    'category', (select category from public.teams where id = p.team_id),
    'rules', coalesce((select settings -> 'rules' from public.teams where id = p.team_id), '{}'::jsonb),
    'note', nullif(trim(p_note), ''),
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
                        'service_id', service_id, 'note', note, 'extra_turn', extra_turn) order by day, person_id)
                        from public.assignments where plan_id = p.id and deleted_at is null), '[]')
  );
  select snapshot into prev from public.plan_versions where plan_id = p.id and version = v - 1;
  insert into public.plan_versions(plan_id, team_id, version, snapshot) values (p.id, p.team_id, v, snap);
  update public.plans set current_version = v where id = p.id;

  -- notifica a tutti i membri del team (planner compresi), tranne chi pubblica
  base := case when v = 1 then 'Il piano «' || p.name || '» è stato pubblicato.'
               else 'Il piano «' || p.name || '» è stato aggiornato (versione ' || v || ').' end;
  for r in select user_id, person_id from public.team_memberships
           where team_id = p.team_id and deleted_at is null and user_id is not null and user_id <> auth.uid() loop
    txt := base;
    if v > 1 and r.person_id is not null then
      with n as (select (a ->> 'day')::date d, a ->> 'shift_type_id' s, coalesce(a ->> 'service_id', '') sv
                 from jsonb_array_elements(snap -> 'assignments') a where a ->> 'person_id' = r.person_id::text),
           o as (select (a ->> 'day')::date d, a ->> 'shift_type_id' s, coalesce(a ->> 'service_id', '') sv
                 from jsonb_array_elements(coalesce(prev -> 'assignments', '[]'::jsonb)) a where a ->> 'person_id' = r.person_id::text),
           df as ((select * from n except select * from o) union (select * from o except select * from n))
      select array_agg(distinct d order by d) into lst from df;
      if lst is null then
        txt := txt || ' A te non è cambiato niente.';
      else
        cnt := array_length(lst, 1);
        txt := txt || ' Ti è cambiato: ' || (select string_agg(to_char(x, 'DD/MM'), ', ' order by x) from unnest(lst[1:8]) x)
               || case when cnt > 8 then ' e altri ' || (cnt - 8) else '' end || '.';
      end if;
    end if;
    if nullif(trim(p_note), '') is not null then txt := txt || ' Nota: ' || trim(p_note); end if;
    insert into public.notifications(user_id, team_id, kind, title, body, link)
    values (r.user_id, p.team_id, 'piano', case when v = 1 then 'Nuovo piano pubblicato' else 'Piano aggiornato' end, left(txt, 600), '/team/' || p.team_id);
  end loop;
  return v;
end $$;
grant execute on function public.publish_plan(uuid, text) to authenticated;

-- ---------- creazione calendario per categoria ----------
create or replace function public.create_team_checked(p_name text, p_preset text default 'vuoto')
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid; pr public.profiles; cat text;
begin
  select * into pr from public.profiles where user_id = auth.uid() and disabled_at is null for update;
  if not public.has_aal2() or pr.user_id is null or not (pr.can_create_teams or pr.is_superadmin) then
    raise exception 'Non autorizzato a creare calendari';
  end if;
  if not pr.is_superadmin and (select count(*) from public.teams where owner_id = auth.uid() and deleted_at is null) >= pr.max_teams then
    raise exception 'Hai raggiunto il limite di calendari (%). Contatta l''amministratore.', pr.max_teams;
  end if;
  cat := case when p_preset in ('hotel_ristoranti', 'ricevimento', 'ristorazione', 'farmacia') then p_preset else 'generico' end;
  if pr.categories is not null and not pr.is_superadmin and not (cat = any(pr.categories)) then
    raise exception 'Questa categoria non è abilitata per il tuo account. Contatta l''amministratore.';
  end if;
  if cat = 'generico' then return public.create_team(p_name, p_preset); end if;
  t := public.create_team(p_name, 'vuoto');
  update public.teams set category = cat where id = t;
  if cat = 'ricevimento' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order, min_staff) values
      (t, 'Mattina', 'M', '#f59e0b', '07:00', '15:00', true, 2, 1),
      (t, 'Pomeriggio', 'P', '#3b82f6', '15:00', '23:00', true, 3, 1),
      (t, 'Notte', 'N', '#6366f1', '23:00', '07:00', true, 4, 1),
      (t, 'Ferie', 'F', '#10b981', null, null, false, 5, null);
  elsif cat = 'ristorazione' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, start_time2, end_time2, counts_as_work, sort_order, min_staff) values
      (t, 'Pranzo', 'PR', '#f59e0b', '11:00', '15:30', null, null, true, 2, 1),
      (t, 'Cena', 'C', '#6366f1', '18:30', '23:30', null, null, true, 3, 1),
      (t, 'Spezzato', 'S', '#ec4899', '11:00', '15:00', '19:00', '23:00', true, 4, null),
      (t, 'Ferie', 'F', '#10b981', null, null, null, null, false, 5, null);
    insert into public.services(team_id, name, sort_order) values (t, 'Sala', 1), (t, 'Cucina', 2);
  elsif cat = 'farmacia' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, start_time2, end_time2, counts_as_work, sort_order, min_staff) values
      (t, 'Mattina', 'M', '#f59e0b', '08:00', '14:00', null, null, true, 2, 1),
      (t, 'Pomeriggio', 'P', '#3b82f6', '14:00', '20:00', null, null, true, 3, 1),
      (t, 'Orario spezzato', 'S', '#ec4899', '08:30', '12:30', '16:00', '19:30', true, 4, null),
      (t, 'Guardia notturna', 'G', '#6366f1', '20:00', '08:00', null, null, true, 5, null),
      (t, 'Ferie', 'F', '#10b981', null, null, null, null, false, 6, null);
  end if;
  return t;
end $$;
