-- Una sola assegnazione attiva per persona e giorno in un piano (la
-- reperibilità si gestisce con un piano a parte), e collegamento del
-- planner a una persona del team («questa persona sono io»).

create unique index assignments_cella_unica
  on public.assignments(plan_id, person_id, day) where deleted_at is null;

create or replace function public.link_me_to_person(p_person uuid)
returns void language plpgsql security definer set search_path = public as $$
declare per public.people;
begin
  select * into per from public.people where id = p_person and deleted_at is null;
  if per.id is null or not public.is_team_planner(per.team_id) then raise exception 'Non autorizzato'; end if;
  if per.user_id is not null and per.user_id <> auth.uid() then raise exception 'Persona già collegata a un altro account'; end if;
  update public.people set user_id = null where team_id = per.team_id and user_id = auth.uid() and id <> per.id;
  update public.people set user_id = auth.uid() where id = per.id;
  update public.team_memberships set person_id = per.id where team_id = per.team_id and user_id = auth.uid() and deleted_at is null;
end $$;
grant execute on function public.link_me_to_person(uuid) to authenticated;
