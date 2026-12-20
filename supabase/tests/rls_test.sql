-- Test delle regole di accesso e del divieto di cancellazione.
-- Gira in una transazione annullata alla fine: non lascia dati.
-- Uso: psql ... -v ON_ERROR_STOP=1 -f supabase/tests/rls_test.sql

begin;

create temp table esito(n serial, test text, ok boolean);
grant all on esito to authenticated, anon;
grant usage on sequence esito_n_seq to authenticated, anon;

-- utenti di prova
insert into auth.users(id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'planner@test.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'membro@test.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'estraneo@test.invalid', 'authenticated', 'authenticated');

insert into public.profiles(user_id, email, display_name, can_create_teams, must_change_password) values
  ('00000000-0000-0000-0000-0000000000a1', 'planner@prova.it', 'Planner', true, false),
  ('00000000-0000-0000-0000-0000000000b2', 'membro@prova.it', 'Membro', false, false),
  ('00000000-0000-0000-0000-0000000000c3', 'estraneo@prova.it', 'Estraneo', false, false);

create temp table ctx(k text primary key, v text);
grant all on ctx to authenticated, anon;

-- ---------- planner ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';

do $$
begin
  begin
    perform public.create_team_checked('Senza secondo fattore', '7x24');
    insert into esito(test, ok) values ('senza secondo fattore non si crea un team', false);
  exception when others then insert into esito(test, ok) values ('senza secondo fattore non si crea un team', true);
  end;
end $$;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal2"}';

do $$
declare t uuid; p uuid; per uuid; st uuid; v int; tok text; inv text;
begin
  t := public.create_team_checked('Service desk', '7x24');
  insert into ctx values ('team', t);
  insert into esito(test, ok) values ('preset 7x24 crea 6 turni', (select count(*) from public.shift_types where team_id = t) = 6);

  insert into public.people(team_id, first_name) values (t, 'Anna') returning id into per;
  insert into ctx values ('persona', per);
  insert into public.plans(team_id, name, start_date, end_date) values (t, 'Gennaio', '2027-01-01', '2027-01-31') returning id into p;
  insert into ctx values ('piano', p);
  select id into st from public.shift_types where team_id = t and code = 'N';
  insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id) values (p, t, per, '2027-01-02', st);

  begin
    insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id) values (p, t, per, '2027-02-02', st);
    insert into esito(test, ok) values ('giorno fuori periodo rifiutato', false);
  exception when others then insert into esito(test, ok) values ('giorno fuori periodo rifiutato', true);
  end;

  begin
    delete from public.people where id = per;
    insert into esito(test, ok) values ('planner non puo cancellare', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('planner non puo cancellare', true);
  end;

  v := public.publish_plan(p);
  insert into esito(test, ok) values ('pubblicazione versione 1', v = 1);

  begin
    update public.plan_versions set snapshot = '{}' where plan_id = p;
    insert into esito(test, ok) values ('versione pubblicata immutabile', false);
  exception when others then insert into esito(test, ok) values ('versione pubblicata immutabile', true);
  end;

  tok := public.create_share_link(p);
  insert into ctx values ('link', tok);
  update public.shift_types set closed_weekdays = '{1}' where id = st;
  insert into esito(test, ok) values ('planner imposta il giorno di chiusura', (select closed_weekdays from public.shift_types where id = st) = '{1}');
end $$;

-- il membro entra nel team come lo creerebbe la funzione degli admin
reset role;
insert into public.team_memberships(team_id, user_id, role, person_id)
  select (select v from ctx where k = 'team')::uuid, '00000000-0000-0000-0000-0000000000b2', 'member', (select v from ctx where k = 'persona')::uuid;
update public.people set user_id = '00000000-0000-0000-0000-0000000000b2' where id = (select v from ctx where k = 'persona')::uuid;
set local role authenticated;

-- lo stesso planner con la sola password: legge da membro, non scrive
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
do $$
declare t uuid := (select v from ctx where k = 'team')::uuid;
begin
  insert into esito(test, ok) values ('planner senza secondo fattore non vede le bozze', (select count(*) from public.plans where team_id = t) = 0);
  begin
    insert into public.people(team_id, first_name) values (t, 'Prova');
    insert into esito(test, ok) values ('planner senza secondo fattore non scrive', false);
  exception when others then insert into esito(test, ok) values ('planner senza secondo fattore non scrive', true);
  end;
  insert into esito(test, ok) values ('planner senza secondo fattore legge le versioni', (select count(*) from public.plan_versions where team_id = t) = 1);
end $$;

-- ---------- membro: accetta l'invito ----------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';

do $$
declare t uuid := (select v from ctx where k = 'team')::uuid;
begin
  insert into esito(test, ok) values ('il membro vede il team', (select count(*) from public.teams where id = t) = 1);
  begin
    perform public.create_team_checked('Mio', 'vuoto');
    insert into esito(test, ok) values ('membro senza permesso non crea team', false);
  exception when others then insert into esito(test, ok) values ('membro senza permesso non crea team', true);
  end;
  insert into esito(test, ok) values ('membro vede le versioni pubblicate', (select count(*) from public.plan_versions where team_id = t) = 1);
  insert into esito(test, ok) values ('membro non vede le bozze', (select count(*) from public.plans where team_id = t) = 0);
  insert into esito(test, ok) values ('persona collegata al membro', (select user_id from public.people where id = (select v from ctx where k = 'persona')::uuid) = auth.uid());

  begin
    insert into public.people(team_id, first_name) values (t, 'Intruso');
    insert into esito(test, ok) values ('membro non aggiunge persone', false);
  exception when others then insert into esito(test, ok) values ('membro non aggiunge persone', true);
  end;

  update public.shift_types set name = 'X' where team_id = t;
  insert into esito(test, ok) values ('membro non modifica i turni', not exists (select 1 from public.shift_types where team_id = t and name = 'X'));

  begin
    perform public.publish_plan((select v from ctx where k = 'piano')::uuid);
    insert into esito(test, ok) values ('membro non pubblica', false);
  exception when others then insert into esito(test, ok) values ('membro non pubblica', true);
  end;
end $$;

-- ---------- estraneo ----------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c3","role":"authenticated"}';

do $$
declare t uuid := (select v from ctx where k = 'team')::uuid;
begin
  insert into esito(test, ok) values ('estraneo non vede il team', (select count(*) from public.teams where id = t) = 0);
  insert into esito(test, ok) values ('estraneo non vede i profili del team', (select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a1') = 0);
  insert into esito(test, ok) values ('estraneo non vede le persone', (select count(*) from public.people where team_id = t) = 0);
  insert into esito(test, ok) values ('estraneo non vede le versioni', (select count(*) from public.plan_versions where team_id = t) = 0);
  begin
    perform public.create_share_link((select v from ctx where k = 'piano')::uuid);
    insert into esito(test, ok) values ('estraneo non crea link', false);
  exception when others then insert into esito(test, ok) values ('estraneo non crea link', true);
  end;
end $$;

-- ---------- membro sospeso ----------
reset role;
update public.profiles set disabled_at = now() where user_id = '00000000-0000-0000-0000-0000000000b2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
do $$
begin
  insert into esito(test, ok) values ('utente sospeso non vede nulla', (select count(*) from public.teams) = 0 and (select count(*) from public.plan_versions) = 0);
end $$;
reset role;
update public.profiles set disabled_at = null where user_id = '00000000-0000-0000-0000-0000000000b2';
set local role authenticated;

-- ---------- limiti, amministratore, eliminazione ----------
reset role;
update public.profiles set max_teams = 1, max_people = 1 where user_id = '00000000-0000-0000-0000-0000000000a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal2"}';
do $$
declare t uuid := (select v from ctx where k = 'team')::uuid;
begin
  begin perform public.create_team_checked('Secondo', 'vuoto'); insert into esito(test, ok) values ('limite calendari', false);
  exception when others then insert into esito(test, ok) values ('limite calendari', sqlerrm like '%limite di calendari%'); end;
  begin insert into public.people(team_id, first_name) values (t, 'Troppo'); insert into esito(test, ok) values ('limite persone', false);
  exception when others then insert into esito(test, ok) values ('limite persone', sqlerrm like '%limite di%persone%'); end;
  begin update public.teams set max_people = 999 where id = t; insert into esito(test, ok) values ('il planner non alza il proprio limite', false);
  exception when others then insert into esito(test, ok) values ('il planner non alza il proprio limite', true); end;
  begin perform public.purge_account('00000000-0000-0000-0000-0000000000b2', false); insert into esito(test, ok) values ('il planner non elimina account', false);
  exception when others then insert into esito(test, ok) values ('il planner non elimina account', true); end;
end $$;
reset role;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d4', 'capo@prova.it');
insert into public.profiles(user_id, email, display_name, is_superadmin, must_change_password) values ('00000000-0000-0000-0000-0000000000d4', 'capo@prova.it', 'Capo', true, false);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d4","role":"authenticated","aal":"aal2"}';
do $$
declare t uuid := (select v from ctx where k = 'team')::uuid;
begin
  insert into esito(test, ok) values ('amministratore vede calendari di altri', (select count(*) from public.teams where id = t) = 1 and (select count(*) from public.plans where team_id = t) = 1);
end $$;
reset role;
do $$
declare t uuid := (select v from ctx where k = 'team')::uuid; r jsonb;
begin
  r := public.purge_account('00000000-0000-0000-0000-0000000000a1', true);
  insert into esito(test, ok) values ('anteprima non cancella', (select count(*) from public.teams where id = t) = 1 and jsonb_array_length(r->'accounts') = 2);
end $$;
savepoint prima_di_eliminare;
do $$
declare t uuid := (select v from ctx where k = 'team')::uuid;
begin
  perform public.purge_account('00000000-0000-0000-0000-0000000000a1', false);
  if not ((select count(*) from public.teams where id = t) = 0 and (select count(*) from public.plan_versions where team_id = t) = 0
    and (select count(*) from auth.users where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b2')) = 0
    and (select count(*) from auth.users where id = '00000000-0000-0000-0000-0000000000c3') = 1) then
    raise exception 'FAIL eliminazione';
  end if;
  raise notice 'eliminazione: PASS';
end $$;
rollback to savepoint prima_di_eliminare;
reset request.jwt.claims;
select set_config('staffetta.elimina', '', true);
set local role authenticated;

-- ---------- anonimo: link ----------
reset request.jwt.claims;
set local role anon;

do $$
begin
  insert into esito(test, ok) values ('link apre la versione pubblicata', (public.get_shared_plan((select v from ctx where k = 'link'))->'plan'->>'version')::int = 1);
  insert into esito(test, ok) values ('token sbagliato non apre nulla', public.get_shared_plan('sbagliato') is null);
  begin
    perform 1 from public.teams;
    insert into esito(test, ok) values ('anonimo non legge le tabelle', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('anonimo non legge le tabelle', true);
  end;
end $$;

-- ---------- cancellazione account del membro ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select public.delete_my_account();
reset role;

do $$
declare per uuid := (select v from ctx where k = 'persona')::uuid;
begin
  insert into esito(test, ok) values ('account cancellato', not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000b2'));
  insert into esito(test, ok) values ('persona anonimizzata', (select first_name from public.people where id = per) = 'Ex membro');
  insert into esito(test, ok) values ('turni conservati', exists (select 1 from public.assignments where person_id = per));
  insert into esito(test, ok) values ('nome tolto anche dalle versioni', not exists (
    select 1 from public.plan_versions v, jsonb_array_elements(v.snapshot->'people') e where e->>'first_name' = 'Anna'));
end $$;

-- nemmeno l'amministratore cancella fisicamente
do $$
begin
  begin
    delete from public.assignments;
    insert into esito(test, ok) values ('trigger blocca i DELETE anche da admin', false);
  exception when others then insert into esito(test, ok) values ('trigger blocca i DELETE anche da admin', true);
  end;
end $$;

select n, case when ok then 'OK  ' else 'FAIL' end as esito, test from esito order by n;
select case when bool_and(ok) then 'TUTTI I TEST PASSATI' else 'CI SONO TEST FALLITI' end as risultato from esito;

rollback;
