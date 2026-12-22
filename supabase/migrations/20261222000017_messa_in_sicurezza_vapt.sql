-- Messa in sicurezza (22/12/2026, VAPT): link condivisi solo per chi ha accesso, funzioni non più
-- eseguibili dagli sconosciuti, contatti e disponibilità riservati al planner, profili dei colleghi solo al planner.

-- 1) Il link di un piano non apre più niente a chi non ha un account del team ----------------------------
create or replace function public.get_shared_plan(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select v.snapshot
  from public.share_links l
  join public.plans p on p.id = l.plan_id and p.deleted_at is null
  join public.teams t on t.id = l.team_id and t.deleted_at is null
  join public.plan_versions v on v.plan_id = l.plan_id
  where l.token = p_token and l.revoked_at is null
    and auth.uid() is not null and public.is_team_member(l.team_id)
  order by v.version desc
  limit 1;
$$;

-- 2) Funzioni: niente esecuzione per PUBLIC e anon (di base Postgres la concede a tutti) ------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' loop
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public, anon;
-- i controlli interni e le etichette non servono al sito: li usano solo le funzioni del database
revoke execute on function public.person_label(uuid) from authenticated;
revoke execute on function public.tg_people_limit(), public.tg_plan_request_check(), public.tg_shift_type_check() from authenticated;
revoke execute on function public.create_team(text, text) from authenticated;      -- si passa da create_team_checked
revoke execute on function public.create_invite(uuid, uuid, text) from authenticated;
revoke execute on function public.revoke_invite(uuid) from authenticated;
revoke execute on function public.invite_info(text) from authenticated;
revoke execute on function public.accept_invite(text) from authenticated;          -- inviti non usati dal sito: account solo dall'amministrazione

-- 3) Contatto e disponibilità fissa: li vede solo il planner ----------------------------------------------
create table public.people_private (
  person_id uuid primary key references public.people(id),
  team_id uuid not null references public.teams(id),
  contact text check (char_length(contact) <= 200),
  availability jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.people_private(person_id, team_id, contact, availability)
  select id, team_id, contact, availability from public.people;
update public.people set contact = null, availability = '[]'::jsonb;
alter table public.people_private enable row level security;
create policy people_private_select on public.people_private for select to authenticated using (public.is_team_planner(team_id));
create policy people_private_insert on public.people_private for insert to authenticated with check (public.is_team_planner(team_id));
create policy people_private_update on public.people_private for update to authenticated using (public.is_team_planner(team_id)) with check (public.is_team_planner(team_id));
grant select, insert (person_id, team_id, contact, availability), update (contact, availability) on public.people_private to authenticated;
create trigger set_updated_at before update on public.people_private for each row execute function public.tg_set_updated_at();
create trigger audit after insert or update or delete on public.people_private for each row execute function public.tg_audit();
create trigger no_delete before delete on public.people_private for each row execute function public.tg_no_delete();
create or replace function public.tg_people_private_check() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.people where id = new.person_id and team_id = new.team_id) then raise exception 'Persona di un altro team'; end if;
  return new;
end $$;
create trigger people_private_check before insert on public.people_private for each row execute function public.tg_people_private_check();
revoke execute on function public.tg_people_private_check() from public, anon, authenticated;
revoke select (contact, availability) on public.people from authenticated;
revoke insert (contact, availability), update (contact, availability) on public.people from authenticated;

CREATE OR REPLACE FUNCTION public.delete_my_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare uid uuid := auth.uid(); r record; n int := 0; old_name text;
begin
  if uid is null then raise exception 'Serve l''accesso'; end if;
  perform set_config('staffetta.anonimizza', 'si', true);
  for r in select id, team_id from public.people where user_id = uid loop
    n := n + 1;
    old_name := public.person_label(r.id);
    update public.notifications set title = 'Nuova richiesta di Ex membro' where title = 'Nuova richiesta di ' || old_name and team_id = r.team_id;
    update public.people set first_name = 'Ex membro', last_name = left(r.id::text, 4), contact = null, user_id = null where id = r.id;
    update public.people_private set contact = null, availability = '[]'::jsonb where person_id = r.id;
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
end $function$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 4) Profili dei colleghi (mail, permessi): li vede solo chi pianifica nel team --------------------------------
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  user_id = auth.uid() or public.is_superadmin() or exists (
    select 1 from public.team_memberships a join public.team_memberships b on b.team_id = a.team_id
    where a.user_id = auth.uid() and a.deleted_at is null and a.role = 'planner' and public.is_team_planner(a.team_id)
      and b.user_id = profiles.user_id and b.deleted_at is null));

-- 5) Tutto quello che il sito usa resta eseguibile da chi ha fatto l'accesso ------------------------------------
do $$
declare f text;
begin
  foreach f in array array['answer_member_request(uuid,boolean,text)','cancel_member_request(uuid)','create_member_request(uuid,text,date,date,text)',
    'create_share_link(uuid)','create_team_checked(text,text)','get_shared_plan(text)','link_me_to_person(uuid)','mark_notifications_read(uuid[])',
    'my_profile()','password_changed()','publish_plan(uuid,text)','revoke_member_request(uuid,text)','revoke_share_link(uuid)',
    'has_aal2()','is_active_user()','is_superadmin()','purging()'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- 6) Un planner non può collegare a un membro una persona di un altro team -------------------------------------
create or replace function public.tg_membership_person_check() returns trigger language plpgsql as $$
begin
  if new.person_id is not null and not exists (select 1 from public.people where id = new.person_id and team_id = new.team_id) then
    raise exception 'Persona di un altro team';
  end if;
  return new;
end $$;
create trigger membership_person_check before insert or update of person_id on public.team_memberships for each row execute function public.tg_membership_person_check();
revoke execute on function public.tg_membership_person_check() from public, anon, authenticated;
