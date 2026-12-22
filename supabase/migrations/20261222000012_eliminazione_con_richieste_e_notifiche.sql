-- L'eliminazione di un account o di un calendario deve tenere conto di richieste dei membri e notifiche.
alter table public.member_requests alter column user_id drop not null;
alter table public.member_requests drop constraint member_requests_user_id_fkey;
alter table public.member_requests add constraint member_requests_user_id_fkey foreign key (user_id) references auth.users(id) on delete set null;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid(); r record; n int := 0; old_name text;
begin
  if uid is null then raise exception 'Serve l''accesso'; end if;
  perform set_config('staffetta.anonimizza', 'si', true);
  for r in select id, team_id from public.people where user_id = uid loop
    n := n + 1;
    old_name := public.person_label(r.id);
    update public.notifications set title = 'Nuova richiesta di Ex membro' where title = 'Nuova richiesta di ' || old_name and team_id = r.team_id;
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
  -- le sue notifiche personali si tolgono insieme all'account
  perform set_config('staffetta.elimina', 'si', true);
  delete from public.notifications where user_id = uid;
  perform set_config('staffetta.elimina', '', true);
  delete from auth.users where id = uid;
end $$;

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
  delete from public.notifications where team_id = any(teams_ids) or user_id = any(users_ids);
  delete from public.member_requests where team_id = any(teams_ids) or user_id = any(users_ids);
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

-- le risposte non devono fallire se l'account di chi ha chiesto è stato eliminato
create or replace function public.answer_member_request(p_id uuid, p_accept boolean, p_answer text default null)
returns void language plpgsql security definer set search_path = public as $$
declare q public.member_requests;
begin
  select * into q from public.member_requests where id = p_id for update;
  if q.id is null or not public.is_team_planner(q.team_id) then raise exception 'Non autorizzato'; end if;
  if q.status <> 'in_attesa' then raise exception 'La richiesta ha già una risposta'; end if;
  update public.member_requests set status = case when p_accept then 'accettata' else 'rifiutata' end,
    answer = nullif(trim(p_answer), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
  if q.user_id is not null then
    insert into public.notifications(user_id, team_id, kind, title, body, link)
    values (q.user_id, q.team_id, 'esito', case when p_accept then 'Richiesta accettata' else 'Richiesta non accettata' end,
      to_char(q.day, 'DD/MM/YYYY') || case when q.day_to is not null then ' - ' || to_char(q.day_to, 'DD/MM/YYYY') else '' end
        || coalesce('. Nota del planner: ' || nullif(trim(p_answer), ''), ''), '/team/' || q.team_id || '?tab=richieste');
  end if;
end $$;

create or replace function public.revoke_member_request(p_id uuid, p_answer text default null)
returns void language plpgsql security definer set search_path = public as $$
declare q public.member_requests;
begin
  select * into q from public.member_requests where id = p_id for update;
  if q.id is null or not public.is_team_planner(q.team_id) then raise exception 'Non autorizzato'; end if;
  if q.status <> 'accettata' then raise exception 'Si può togliere solo una richiesta accettata'; end if;
  update public.member_requests set status = 'revocata', answer = nullif(trim(p_answer), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
  if q.user_id is not null then
    insert into public.notifications(user_id, team_id, kind, title, body, link)
    values (q.user_id, q.team_id, 'esito', 'Richiesta tolta dal planner',
      to_char(q.day, 'DD/MM/YYYY') || case when q.day_to is not null then ' - ' || to_char(q.day_to, 'DD/MM/YYYY') else '' end
        || coalesce('. Nota del planner: ' || nullif(trim(p_answer), ''), ''), '/team/' || q.team_id || '?tab=richieste');
  end if;
end $$;
