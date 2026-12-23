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

-- ---------- richieste dei membri, notifiche, ripubblicazione ----------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
do $$
declare t uuid := (select v from ctx where k = 'team')::uuid; rq uuid;
begin
  rq := public.create_member_request(t, 'off', current_date + 5, null, 'visita');
  insert into ctx values ('richiesta', rq);
  insert into esito(test, ok) values ('il membro crea una richiesta', (select status from public.member_requests where id = rq) = 'in_attesa');
  begin
    perform public.create_member_request(t, 'off', current_date - 1);
    insert into esito(test, ok) values ('richiesta nel passato rifiutata', false);
  exception when others then insert into esito(test, ok) values ('richiesta nel passato rifiutata', true);
  end;
  begin
    perform public.answer_member_request(rq, true, null);
    insert into esito(test, ok) values ('il membro non risponde da solo', false);
  exception when others then insert into esito(test, ok) values ('il membro non risponde da solo', true);
  end;
end $$;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal2"}';
do $$
declare t uuid := (select v from ctx where k = 'team')::uuid; rq uuid := (select v from ctx where k = 'richiesta')::uuid;
begin
  insert into esito(test, ok) values ('il planner riceve la notifica della richiesta', exists (select 1 from public.notifications where kind = 'richiesta' and user_id = auth.uid()));
  insert into esito(test, ok) values ('il planner vede la richiesta', (select count(*) from public.member_requests where team_id = t) = 1);
  perform public.answer_member_request(rq, true, 'ok');
  insert into esito(test, ok) values ('richiesta accettata', (select status from public.member_requests where id = rq) = 'accettata');
  begin
    perform public.answer_member_request(rq, false, null);
    insert into esito(test, ok) values ('una richiesta decisa non si decide due volte', false);
  exception when others then insert into esito(test, ok) values ('una richiesta decisa non si decide due volte', true);
  end;
  perform public.revoke_member_request(rq, 'cambio piano');
  insert into esito(test, ok) values ('il planner può togliere una richiesta accettata', (select status from public.member_requests where id = rq) = 'revocata');
  -- seconda pubblicazione con una variazione e una nota
  insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id, extra_turn, note)
    values ((select v from ctx where k = 'piano')::uuid, t, (select v from ctx where k = 'persona')::uuid, '2027-01-05',
            (select id from public.shift_types where team_id = t and code = 'M'), true, 'emergenza');
  insert into esito(test, ok) values ('ripubblicazione crea la versione 2', public.publish_plan((select v from ctx where k = 'piano')::uuid, 'Scambio per malattia') = 2);
  insert into esito(test, ok) values ('la versione 2 porta nota e terzo turno', exists (
    select 1 from public.plan_versions v, jsonb_array_elements(v.snapshot->'assignments') a
    where v.team_id = t and v.version = 2 and v.snapshot->>'note' = 'Scambio per malattia' and (a->>'extra_turn')::boolean));
end $$;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
do $$
declare b text;
begin
  select body into b from public.notifications where user_id = auth.uid() and kind = 'piano' order by created_at desc limit 1;
  insert into esito(test, ok) values ('il membro riceve la notifica con i suoi giorni cambiati', b like '%Ti è cambiato: 05/01%' and b like '%Scambio per malattia%');
  insert into esito(test, ok) values ('il membro riceve gli esiti', (select count(*) from public.notifications where user_id = auth.uid() and kind = 'esito') = 2);
  insert into esito(test, ok) values ('il membro non vede le notifiche altrui', (select count(*) from public.notifications where user_id <> auth.uid()) = 0);
  perform public.mark_notifications_read();
  insert into esito(test, ok) values ('notifiche segnate come lette', (select count(*) from public.notifications where user_id = auth.uid() and read_at is null) = 0);
  begin
    delete from public.notifications;
    insert into esito(test, ok) values ('le notifiche non si cancellano', false);
  exception when others then insert into esito(test, ok) values ('le notifiche non si cancellano', true);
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

-- ---------- anonimo: il link NON si apre; chi ha l'accesso al team sì ----------
reset request.jwt.claims;
set local role anon;

do $$
begin
  begin
    perform public.get_shared_plan((select v from ctx where k = 'link'));
    insert into esito(test, ok) values ('anonimo non apre il link', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('anonimo non apre il link', true);
  end;
  begin
    perform 1 from public.teams;
    insert into esito(test, ok) values ('anonimo non legge le tabelle', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('anonimo non legge le tabelle', true);
  end;
end $$;

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal2"}';
do $$
begin
  insert into esito(test, ok) values ('il link apre l''ultima versione pubblicata a chi è del team', (public.get_shared_plan((select v from ctx where k = 'link'))->'plan'->>'version')::int = 2);
  insert into esito(test, ok) values ('token sbagliato non apre nulla', public.get_shared_plan('sbagliato') is null);
end $$;

-- ---------- farmacia: orari liberi e ore di contratto ----------
reset role;
update public.profiles set max_teams = 5 where user_id = '00000000-0000-0000-0000-0000000000a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal2"}';

do $$
declare t uuid; p uuid; per uuid; st uuid; rep uuid; v int; snap jsonb;
begin
  t := public.create_team_checked('Farmacia prova', 'farmacia');
  insert into esito(test, ok) values ('preset farmacia: riposo, turno, reperibile, ferie', (select count(*) from public.shift_types where team_id = t) = 4);
  insert into public.people(team_id, first_name, weekly_hours) values (t, 'Ornella', 40) returning id into per;
  insert into esito(test, ok) values ('ore di contratto salvate', (select weekly_hours from public.people where id = per) = 40);
  insert into public.plans(team_id, name, start_date, end_date) values (t, 'Settimana', '2027-02-01', '2027-02-07') returning id into p;
  select id into st from public.shift_types where team_id = t and name = 'Turno';
  select id into rep from public.shift_types where team_id = t and name = 'Reperibile';
  insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id, start_time, end_time, start_time2, end_time2)
    values (p, t, per, '2027-02-01', st, '08:30', '13:00', '16:00', '20:00');
  insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id) values (p, t, per, '2027-02-01', rep);
  insert into esito(test, ok) values ('turno spezzato e reperibilità nello stesso giorno', (select count(*) from public.assignments where plan_id = p) = 2);
  begin
    insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id, start_time) values (p, t, per, '2027-02-02', st, '09:00');
    insert into esito(test, ok) values ('inizio senza fine rifiutato', false);
  exception when check_violation then insert into esito(test, ok) values ('inizio senza fine rifiutato', true);
  end;
  v := public.publish_plan(p);
  select snapshot into snap from public.plan_versions where plan_id = p and version = v;
  insert into esito(test, ok) values ('versione pubblicata con gli orari', exists (select 1 from jsonb_array_elements(snap->'assignments') a where a->>'start_time2' = '16:00:00' and a->>'end_time' = '13:00:00'));
  insert into esito(test, ok) values ('versione pubblicata con le ore di contratto', (snap->'people'->0->>'weekly_hours')::numeric = 40);
  insert into esito(test, ok) values ('versione pubblicata con le impostazioni della farmacia', snap ? 'pharmacy');
end $$;

reset role;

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
    select 1 from public.plan_versions v, jsonb_array_elements(v.snapshot->'people') e
    where v.team_id = (select team_id from public.people where id = per) and e->>'first_name' = 'Anna'));
  insert into esito(test, ok) values ('la persona era davvero in una versione', exists (
    select 1 from public.plan_versions v, jsonb_array_elements(v.snapshot->'people') e where e->>'id' = per::text));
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
