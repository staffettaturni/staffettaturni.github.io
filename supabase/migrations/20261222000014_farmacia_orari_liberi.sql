-- Farmacia (22/12/2026): orari liberi per persona e giorno, ore di contratto, impostazioni di apertura.
alter table public.assignments
  add column if not exists start_time time, add column if not exists end_time time,
  add column if not exists start_time2 time, add column if not exists end_time2 time,
  add constraint assignments_orari_coppie check ((start_time is null) = (end_time is null) and (start_time2 is null) = (end_time2 is null)
    and (start_time2 is null or start_time is not null));
grant insert (start_time, end_time, start_time2, end_time2) on public.assignments to authenticated;

alter table public.people add column if not exists weekly_hours numeric(4,1) check (weekly_hours is null or weekly_hours between 0 and 80);
grant insert (weekly_hours), update (weekly_hours) on public.people to authenticated;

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
    'pharmacy', (select settings -> 'farmacia' from public.teams where id = p.team_id),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'first_name', first_name, 'last_name', last_name, 'weekly_hours', weekly_hours) order by sort_order, first_name)
                        from public.people where team_id = p.team_id and (deleted_at is null or id in (select person_id from public.assignments where plan_id = p.id and deleted_at is null))), '[]'),
    'shift_types', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'code', code, 'color', color,
                        'start_time', start_time, 'end_time', end_time, 'start_time2', start_time2, 'end_time2', end_time2,
                        'counts_as_work', counts_as_work) order by sort_order, name)
                        from public.shift_types where team_id = p.team_id), '[]'),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order, name)
                        from public.services where team_id = p.team_id), '[]'),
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
grant execute on function public.publish_plan(uuid, text) to authenticated;

-- Calendario di farmacia: un turno a orario libero, la reperibilità e le ferie (più il Riposo del preset vuoto).
create or replace function public.seed_farmacia(t uuid) returns void language sql security definer set search_path = public as $$
  insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order) values
    (t, 'Turno', 'T', '#2a7f62', null, null, true, 1),
    (t, 'Reperibile', 'R', '#7b4b94', null, null, false, 2),
    (t, 'Ferie', 'F', '#10b981', null, null, false, 4);  -- il Riposo c'è già dal preset vuoto
$$;
revoke execute on function public.seed_farmacia(uuid) from public, anon, authenticated;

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
    perform public.seed_farmacia(t);
  end if;
  return t;
end $$;
