-- Il piano pubblicato porta con sé categoria e regole del team (per il resoconto di ognuno: spezzati, riposi).
-- Le versioni già pubblicate non cambiano: chi le apre usa i valori di base della categoria.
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
    'category', (select category from public.teams where id = p.team_id),
    'rules', coalesce((select settings -> 'rules' from public.teams where id = p.team_id), '{}'::jsonb),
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
