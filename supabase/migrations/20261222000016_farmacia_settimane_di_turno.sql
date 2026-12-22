-- Farmacia: settimane «di turno» (aperta anche domenica e festivi) come esigenza del piano (22/12/2026).
alter table public.plan_requests drop constraint plan_requests_kind_check;
alter table public.plan_requests add constraint plan_requests_kind_check
  check (kind in ('off', 'ferie', 'solo_mattina', 'solo_pomeriggio', 'non_disponibile', 'extra', 'chiuso', 'non_reperibile', 'di_turno'));
alter table public.plan_requests drop constraint plan_requests_check1;
alter table public.plan_requests add constraint plan_requests_check1 check ((kind in ('extra', 'chiuso', 'di_turno')) = (person_id is null));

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
