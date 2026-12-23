-- Revisione del 23/12/2026: errori e buchi trovati con le prove in e2e/api. Ogni punto ha la sua prova.

-- 1) Chi ha deciso delle richieste si può eliminare ----------------------------------------------------------
alter table public.member_requests drop constraint member_requests_decided_by_fkey;
alter table public.member_requests add constraint member_requests_decided_by_fkey foreign key (decided_by) references auth.users(id) on delete set null;

-- 2) Un calendario non resta mai senza planner, e il titolare lo cambia solo l'amministratore -----------------
create or replace function public.tg_membership_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.deleted_at is null and old.user_id is not null and old.role = 'planner' and (new.role <> 'planner' or new.deleted_at is not null) then
    -- due planner che si tolgono a vicenda nello stesso momento: si passa uno alla volta
    perform 1 from public.teams where id = old.team_id for update;
    if exists (select 1 from public.teams where id = old.team_id and owner_id = old.user_id and deleted_at is null) then
      raise exception 'È il planner titolare del calendario: il titolare lo cambia l''amministratore';
    end if;
    if exists (select 1 from public.teams where id = old.team_id and deleted_at is null) and not exists (
      select 1 from public.team_memberships where team_id = old.team_id and id <> old.id and role = 'planner' and user_id is not null and deleted_at is null) then
      raise exception 'È l''unico planner del calendario: prima nominane un altro';
    end if;
  end if;
  return new;
end $$;
create trigger membership_guard before update on public.team_memberships for each row execute function public.tg_membership_guard();

-- chi esce dal team lascia libera la sua persona nei piani, che può ricevere un altro accesso
create or replace function public.tg_membership_unlink() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.deleted_at is null and new.deleted_at is not null and old.user_id is not null then
    update public.people set user_id = null where team_id = old.team_id and user_id = old.user_id;
  end if;
  return new;
end $$;
create trigger membership_unlink after update on public.team_memberships for each row execute function public.tg_membership_unlink();
revoke execute on function public.tg_membership_guard(), public.tg_membership_unlink() from public, anon, authenticated;
-- quelle rimaste collegate a chi è già uscito
update public.people p set user_id = null where user_id is not null
  and not exists (select 1 from public.team_memberships m where m.team_id = p.team_id and m.user_id = p.user_id and m.deleted_at is null);

-- 3) La categoria si sceglie solo alla creazione; niente impostazioni di dimensione illimitata -----------------
revoke update (category) on public.teams from authenticated;
alter table public.teams add constraint teams_settings_dimensione check (octet_length(settings::text) <= 20000);
alter table public.people_private add constraint people_private_disponibilita_dimensione check (octet_length(availability::text) <= 20000);

-- 4) Il periodo del piano non può lasciare fuori turni già messi ----------------------------------------------
create or replace function public.tg_plan_period_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.assignments where plan_id = new.id and deleted_at is null and (day < new.start_date or day > new.end_date)) then
    raise exception 'Ci sono turni fuori dal nuovo periodo del piano';
  end if;
  return new;
end $$;
create trigger plan_period_check before update of start_date, end_date on public.plans for each row execute function public.tg_plan_period_check();
revoke execute on function public.tg_plan_period_check() from public, anon, authenticated;

-- 5) Chi è disabilitato non legge nemmeno le notifiche -------------------------------------------------------
drop policy notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid() and public.is_active_user());
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void language sql security definer set search_path = public as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and public.is_active_user() and read_at is null and (p_ids is null or id = any(p_ids));
$$;

-- 6) Scrittura delle caselle: tutte insieme o nessuna ---------------------------------------------------------
-- p_cells: [{person_id, day, shifts: [{shift_type_id, service_id?, extra_turn?, note?, start_time?, end_time?, start_time2?, end_time2?}]}]
-- La casella diventa esattamente quell'elenco (vuoto = svuota). Una chiave che manca vuol dire «lascia com'è».
create or replace function public.write_cells(p_plan uuid, p_cells jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare p public.plans;
begin
  -- il blocco sul piano mette in fila chi scrive nello stesso momento
  select * into p from public.plans where id = p_plan and deleted_at is null for update;
  if p.id is null or not public.is_team_planner(p.team_id) then raise exception 'Non autorizzato'; end if;
  if jsonb_typeof(p_cells) is distinct from 'array' or jsonb_array_length(p_cells) > 20000 then raise exception 'Caselle non valide'; end if;

  with c as (select (x ->> 'person_id')::uuid person_id, (x ->> 'day')::date as day, x -> 'shifts' shifts from jsonb_array_elements(p_cells) x),
  w as (select c.person_id, c.day, s, (s ->> 'shift_type_id')::uuid shift_type_id from c, jsonb_array_elements(c.shifts) s)
  update public.assignments a set deleted_at = now() from c
  where a.plan_id = p.id and a.deleted_at is null and a.person_id = c.person_id and a.day = c.day
    and not exists (select 1 from w where w.person_id = a.person_id and w.day = a.day and w.shift_type_id = a.shift_type_id
      and (not w.s ? 'service_id' or (w.s ->> 'service_id')::uuid is not distinct from a.service_id)
      and (not w.s ? 'extra_turn' or (w.s ->> 'extra_turn')::boolean = a.extra_turn)
      and (not w.s ? 'note' or w.s ->> 'note' is not distinct from a.note)
      and (not w.s ? 'start_time' or ((w.s ->> 'start_time')::time is not distinct from a.start_time and (w.s ->> 'end_time')::time is not distinct from a.end_time
        and (w.s ->> 'start_time2')::time is not distinct from a.start_time2 and (w.s ->> 'end_time2')::time is not distinct from a.end_time2)));

  -- quello che è rimasto coincide già con la richiesta: si aggiunge solo ciò che manca
  insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id, service_id, extra_turn, note, start_time, end_time, start_time2, end_time2)
  select distinct on (person_id, day, st) p.id, p.team_id, person_id, day, st, (s ->> 'service_id')::uuid, coalesce((s ->> 'extra_turn')::boolean, false), s ->> 'note',
    (s ->> 'start_time')::time, (s ->> 'end_time')::time, (s ->> 'start_time2')::time, (s ->> 'end_time2')::time
  from (select (x ->> 'person_id')::uuid person_id, (x ->> 'day')::date as day, s, (s ->> 'shift_type_id')::uuid st
        from jsonb_array_elements(p_cells) x, jsonb_array_elements(x -> 'shifts') s) q
  where not exists (select 1 from public.assignments a where a.plan_id = p.id and a.deleted_at is null and a.person_id = q.person_id and a.day = q.day and a.shift_type_id = q.st);
end $$;
revoke execute on function public.write_cells(uuid, jsonb) from public, anon;
grant execute on function public.write_cells(uuid, jsonb) to authenticated;

-- 7) Ultima versione di ogni piano ancora attivo: è quello che i membri devono vedere --------------------------
-- (chi è membro non legge la tabella dei piani, quindi non può sapere da solo che uno è archiviato)
create or replace function public.latest_versions(p_teams uuid[]) returns setof public.plan_versions
language sql stable security definer set search_path = public as $$
  select v.* from public.plans p join public.plan_versions v on v.plan_id = p.id and v.version = p.current_version
  where p.team_id = any(p_teams) and p.deleted_at is null and public.is_team_member(p.team_id);
$$;
revoke execute on function public.latest_versions(uuid[]) from public, anon;
grant execute on function public.latest_versions(uuid[]) to authenticated;

-- 8) Nella versione pubblicata i turni e i reparti eliminati ci sono solo se il piano li usa ---------------------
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
    'pharmacy', coalesce((select settings -> 'farmacia' from public.teams where id = p.team_id), '{}'::jsonb)
      || jsonb_build_object('duty_days', coalesce((select jsonb_agg(g::date order by g) from public.plan_requests pq,
           generate_series(pq.day::timestamp, coalesce(pq.day_to, pq.day)::timestamp, interval '1 day') g
           where pq.plan_id = p.id and pq.kind = 'di_turno' and pq.deleted_at is null), '[]'::jsonb)),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'first_name', first_name, 'last_name', last_name, 'weekly_hours', weekly_hours) order by sort_order, first_name)
                        from public.people where team_id = p.team_id and (deleted_at is null or id in (select person_id from public.assignments where plan_id = p.id and deleted_at is null))), '[]'),
    'shift_types', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'code', code, 'color', color,
                        'start_time', start_time, 'end_time', end_time, 'start_time2', start_time2, 'end_time2', end_time2,
                        'counts_as_work', counts_as_work) order by sort_order, name)
                        from public.shift_types where team_id = p.team_id and (deleted_at is null or id in (select shift_type_id from public.assignments where plan_id = p.id and deleted_at is null))), '[]'),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order, name)
                        from public.services where team_id = p.team_id and (deleted_at is null or id in (select service_id from public.assignments where plan_id = p.id and deleted_at is null))), '[]'),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('person_id', person_id, 'day', day, 'shift_type_id', shift_type_id,
                        'service_id', service_id, 'note', note, 'extra_turn', extra_turn,
                        'start_time', start_time, 'end_time', end_time, 'start_time2', start_time2, 'end_time2', end_time2) order by day, person_id)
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
      with n as (select (a ->> 'day')::date d, a ->> 'shift_type_id' s, coalesce(a ->> 'service_id', '') sv,
                        coalesce(a ->> 'start_time', '') || '-' || coalesce(a ->> 'end_time', '') || '/' || coalesce(a ->> 'start_time2', '') || '-' || coalesce(a ->> 'end_time2', '') t
                 from jsonb_array_elements(snap -> 'assignments') a where a ->> 'person_id' = r.person_id::text),
           o as (select (a ->> 'day')::date d, a ->> 'shift_type_id' s, coalesce(a ->> 'service_id', '') sv,
                        coalesce(a ->> 'start_time', '') || '-' || coalesce(a ->> 'end_time', '') || '/' || coalesce(a ->> 'start_time2', '') || '-' || coalesce(a ->> 'end_time2', '') t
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

-- 9) Richieste: «oggi» è quello italiano (il server è in UTC) e un nome lungo non fa fallire l'avviso -------------
create or replace function public.create_member_request(p_team uuid, p_kind text, p_day date, p_day_to date default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare m public.team_memberships; rid uuid; who text; r record;
begin
  if not public.is_active_user() then raise exception 'Accesso non attivo'; end if;
  select * into m from public.team_memberships where team_id = p_team and user_id = auth.uid() and deleted_at is null;
  if m.id is null or m.person_id is null then raise exception 'Il tuo account non è collegato a una persona del team'; end if;
  if p_day < (now() at time zone 'Europe/Rome')::date then raise exception 'Il giorno è già passato'; end if;
  if p_day_to is not null and (p_day_to < p_day or p_day_to - p_day > 62) then raise exception 'Periodo non valido'; end if;
  if (select count(*) from public.member_requests where user_id = auth.uid() and status = 'in_attesa') >= 20 then
    raise exception 'Hai già troppe richieste in attesa';
  end if;
  insert into public.member_requests(team_id, person_id, user_id, kind, day, day_to, note)
  values (p_team, m.person_id, auth.uid(), p_kind, p_day, nullif(p_day_to, p_day), nullif(trim(p_note), '')) returning member_requests.id into rid;
  who := public.person_label(m.person_id);
  for r in select user_id from public.team_memberships where team_id = p_team and role = 'planner' and deleted_at is null and user_id is not null loop
    insert into public.notifications(user_id, team_id, kind, title, body, link)
    values (r.user_id, p_team, 'richiesta', left('Nuova richiesta di ' || who, 120),
      case p_kind when 'off' then 'Giorno libero' when 'ferie' then 'Ferie' when 'solo_mattina' then 'Solo mattina'
        when 'solo_pomeriggio' then 'Solo pomeriggio' else 'Non disponibile' end
        || ' dal ' || to_char(p_day, 'DD/MM/YYYY') || case when p_day_to is not null and p_day_to <> p_day then ' al ' || to_char(p_day_to, 'DD/MM/YYYY') else '' end
        || coalesce('. ' || nullif(trim(p_note), ''), ''),
      '/team/' || p_team || '?tab=richieste');
  end loop;
  return rid;
end $$;

-- 10) I team nuovi nascono con i colori della palette «carta e inchiostro», come gli altri ----------------------
create or replace function public.seed_farmacia(t uuid) returns void language sql security definer set search_path = public as $$
  insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order) values
    (t, 'Turno', 'T', '#1f7a8c', null, null, true, 1),
    (t, 'Reperibile', 'R', '#7b4b94', null, null, false, 2),
    (t, 'Ferie', 'F', '#6a994e', null, null, false, 4);  -- il Riposo c'è già dal preset vuoto
$$;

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
      (t, 'Mattina', 'M', '#d9a21b', '07:00', '15:00', true, 2, 1),
      (t, 'Pomeriggio', 'P', '#1f7a8c', '15:00', '23:00', true, 3, 1),
      (t, 'Notte', 'N', '#2e3250', '23:00', '07:00', true, 4, 1),
      (t, 'Ferie', 'F', '#6a994e', null, null, false, 5, null);
  elsif cat = 'ristorazione' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, start_time2, end_time2, counts_as_work, sort_order, min_staff) values
      (t, 'Pranzo', 'PR', '#d9a21b', '11:00', '15:30', null, null, true, 2, 1),
      (t, 'Cena', 'C', '#3d5a98', '18:30', '23:30', null, null, true, 3, 1),
      (t, 'Spezzato', 'S', '#c04e37', '11:00', '15:00', '19:00', '23:00', true, 4, null),
      (t, 'Ferie', 'F', '#6a994e', null, null, null, null, false, 5, null);
    insert into public.services(team_id, name, sort_order) values (t, 'Sala', 1), (t, 'Cucina', 2);
  elsif cat = 'farmacia' then
    perform public.seed_farmacia(t);
  end if;
  return t;
end $$;

-- 11) «Cancella l'account» toglie davvero nome, mail e contatti, anche dal registro delle modifiche -------------
create or replace function public.tg_audit_log_append_only() returns trigger language plpgsql as $$
begin
  if public.purging() and tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('staffetta.anonimizza', true), '') = 'si'
     and (new.id, new.at, new.table_name, new.row_id, new.action) is not distinct from (old.id, old.at, old.table_name, old.row_id, old.action) then return new; end if;
  raise exception 'Il registro delle modifiche non si modifica';
end $$;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid(); r record; persone uuid[]; richieste uuid[]; personali text[] := array['first_name', 'last_name', 'contact', 'availability', 'note', 'answer'];
begin
  if uid is null then raise exception 'Serve l''accesso'; end if;
  if exists (select 1 from public.teams where owner_id = uid and deleted_at is null) then
    raise exception 'Sei titolare di un calendario: prima chiedi all''amministratore di passarlo a un altro planner o di eliminare tutto';
  end if;
  if exists (select 1 from public.profiles where user_id = uid and is_superadmin)
     and not exists (select 1 from public.profiles where user_id <> uid and is_superadmin and disabled_at is null) then
    raise exception 'Sei l''unico amministratore: prima nominane un altro';
  end if;
  perform set_config('staffetta.anonimizza', 'si', true);
  select coalesce(array_agg(id), '{}') into persone from public.people where user_id = uid;
  select coalesce(array_agg(id), '{}') into richieste from public.member_requests where user_id = uid or person_id = any(persone);
  for r in select id, team_id, public.person_label(id) as nome from public.people where id = any(persone) loop
    -- avvisi ricevuti dai planner per le sue richieste: via il nome e la nota scritta da lui
    update public.notifications set title = 'Nuova richiesta di Ex membro', body = split_part(body, '. ', 1)
      where team_id = r.team_id and title = left('Nuova richiesta di ' || r.nome, 120);
    update public.people set first_name = 'Ex membro', last_name = left(r.id::text, 4), contact = null, user_id = null where id = r.id;
    update public.people_private set contact = null, availability = '[]'::jsonb where person_id = r.id;
    update public.plan_versions v
       set snapshot = jsonb_set(v.snapshot, '{people}', (
         select coalesce(jsonb_agg(case when e->>'id' = r.id::text
                  then e || jsonb_build_object('first_name', 'Ex membro', 'last_name', left(r.id::text, 4)) else e end), '[]')
         from jsonb_array_elements(v.snapshot->'people') e))
     where v.team_id = r.team_id;
  end loop;
  update public.member_requests set note = null, answer = null where id = any(richieste) and (note is not null or answer is not null);
  update public.team_memberships set deleted_at = now() where user_id = uid and deleted_at is null;
  update public.invites set used_by = null where used_by = uid;
  -- le sue notifiche personali si tolgono insieme all'account
  perform set_config('staffetta.elimina', 'si', true);
  delete from public.notifications where user_id = uid;
  delete from auth.users where id = uid;
  -- registro delle modifiche: resta cosa è cambiato e quando, senza i dati della persona
  delete from public.audit_log where table_name = 'profiles' and row_id = uid;
  perform set_config('staffetta.elimina', '', true);
  update public.audit_log set old_row = old_row - personali, new_row = new_row - personali
    where (table_name = 'people' and row_id = any(persone))
       or (table_name = 'people_private' and coalesce(new_row ->> 'person_id', old_row ->> 'person_id') = any(persone::text[]))
       or (table_name = 'member_requests' and row_id = any(richieste));
  perform set_config('staffetta.anonimizza', '', true);
end $$;

-- 12) L'eliminazione definitiva non riscrive nel registro i dati che sta togliendo -------------------------------
create or replace function public.tg_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  if tg_op = 'DELETE' and public.purging() then return old; end if;
  insert into public.audit_log(table_name, row_id, action, old_row, new_row)
  values (tg_table_name, coalesce(r->>'id', r->>'user_id')::uuid, tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
