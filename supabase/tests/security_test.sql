-- Prove di attacco (VAPT 22/12/2026): chi non deve vedere o fare qualcosa, non lo vede e non lo fa.
-- Si lancia come proprietario del database; tutto dentro una transazione annullata alla fine.
begin;
create temp table esito(n serial, test text, ok boolean);
grant all on esito to authenticated, anon;
grant usage on sequence esito_n_seq to authenticated, anon;
create temp table ctx(k text primary key, v text);
grant all on ctx to authenticated, anon;

-- utenti: P1 planner del team A, P2 planner del team B, M1 membro del team A, X senza team
insert into auth.users(id, email, instance_id, aud, role, encrypted_password, email_confirmed_at, created_at, updated_at)
  select u, 'sec-'||n||'@prova.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '', now(), now(), now()
  from (values ('00000000-0000-0000-0000-0000000000c1'::uuid, 'p1'), ('00000000-0000-0000-0000-0000000000c2', 'p2'),
               ('00000000-0000-0000-0000-0000000000c3', 'm1'), ('00000000-0000-0000-0000-0000000000c4', 'x')) v(u, n);
insert into public.profiles(user_id, email, display_name, can_create_teams, must_change_password, max_teams, max_people)
  select u, 'sec-'||n||'@prova.invalid', n, n in ('p1', 'p2'), false, 3, 50
  from (values ('00000000-0000-0000-0000-0000000000c1'::uuid, 'p1'), ('00000000-0000-0000-0000-0000000000c2', 'p2'),
               ('00000000-0000-0000-0000-0000000000c3', 'm1'), ('00000000-0000-0000-0000-0000000000c4', 'x')) v(u, n);

do $$
declare ta uuid; tb uuid; pa uuid; pb uuid; plan_a uuid; plan_b uuid; st uuid; tok text;
begin
  insert into public.teams(name, category, created_by, owner_id) values ('Team A', 'generico', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1') returning id into ta;
  insert into public.teams(name, category, created_by, owner_id) values ('Team B', 'generico', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c2') returning id into tb;
  insert into public.people(team_id, first_name) values (ta, 'Anna') returning id into pa;
  insert into public.people(team_id, first_name) values (tb, 'Bruno') returning id into pb;
  insert into public.people_private(person_id, team_id, contact, availability) values (pa, ta, 'anna@segreta.invalid', '[{"weekday":1,"part":"mattina","note":"visita medica"}]');
  insert into public.team_memberships(team_id, user_id, role) values (ta, '00000000-0000-0000-0000-0000000000c1', 'planner'), (tb, '00000000-0000-0000-0000-0000000000c2', 'planner'),
    (ta, '00000000-0000-0000-0000-0000000000c3', 'member');
  insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work) values (ta, 'M', 'M', '#000000', '08:00', '14:00', true) returning id into st;
  insert into public.plans(team_id, name, start_date, end_date) values (ta, 'Piano A', '2027-03-01', '2027-03-07') returning id into plan_a;
  insert into public.plans(team_id, name, start_date, end_date) values (tb, 'Piano B', '2027-03-01', '2027-03-07') returning id into plan_b;
  insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id) values (plan_a, ta, pa, '2027-03-02', st);
  insert into ctx values ('ta', ta), ('tb', tb), ('pa', pa), ('pb', pb), ('plan_a', plan_a), ('plan_b', plan_b), ('st', st);
end $$;

-- pubblico il piano A come planner A e creo il link
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal2"}';
do $$
declare tok text; ver int;
begin
  ver := public.publish_plan((select v from ctx where k = 'plan_a')::uuid);
  tok := public.create_share_link((select v from ctx where k = 'plan_a')::uuid);
  insert into ctx values ('tok', tok);
  insert into esito(test, ok) values ('planner A legge il suo link', public.get_shared_plan(tok) is not null);
end $$;
reset role;

-- ---------- sconosciuto (anon) ----------
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
declare r jsonb; n int;
begin
  begin r := public.get_shared_plan((select v from ctx where k = 'tok')); insert into esito(test, ok) values ('anon NON apre il link condiviso', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('anon NON apre il link condiviso', true); end;
  begin perform public.person_label((select v from ctx where k = 'pa')::uuid); insert into esito(test, ok) values ('anon NON legge i nomi', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('anon NON legge i nomi', true); end;
  begin perform public.my_profile(); insert into esito(test, ok) values ('anon NON chiama my_profile', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('anon NON chiama my_profile', true); end;
  begin select count(*) into n from public.plan_versions; insert into esito(test, ok) values ('anon NON legge le versioni', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('anon NON legge le versioni', true); end;
  begin select count(*) into n from public.people; insert into esito(test, ok) values ('anon NON legge le persone', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('anon NON legge le persone', true); end;
end $$;
reset role;

-- ---------- utente registrato ma di un altro team (planner B, e senza team) ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated","aal":"aal2"}';
do $$
declare ta uuid := (select v from ctx where k = 'ta')::uuid; n int; ok boolean;
begin
  insert into esito(test, ok) values ('planner B NON apre il link del team A', public.get_shared_plan((select v from ctx where k = 'tok')) is null);
  select count(*) into n from public.plan_versions where team_id = ta;      insert into esito(test, ok) values ('planner B non vede le versioni di A', n = 0);
  select count(*) into n from public.people where team_id = ta;             insert into esito(test, ok) values ('planner B non vede le persone di A', n = 0);
  select count(*) into n from public.people_private where team_id = ta;    insert into esito(test, ok) values ('planner B non vede contatti di A', n = 0);
  select count(*) into n from public.assignments where team_id = ta;       insert into esito(test, ok) values ('planner B non vede i turni di A', n = 0);
  select count(*) into n from public.plans where team_id = ta;             insert into esito(test, ok) values ('planner B non vede i piani di A', n = 0);
  select count(*) into n from public.share_links where team_id = ta;       insert into esito(test, ok) values ('planner B non vede i link di A', n = 0);
  select count(*) into n from public.profiles where user_id = '00000000-0000-0000-0000-0000000000c1'; insert into esito(test, ok) values ('planner B non vede il profilo di P1', n = 0);
  update public.people set first_name = 'Hackerato' where team_id = ta;
  get diagnostics n = row_count;
  insert into esito(test, ok) values ('planner B non modifica le persone di A', n = 0);
  begin insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id) values ((select v from ctx where k = 'plan_a')::uuid, ta, (select v from ctx where k = 'pa')::uuid, '2027-03-03', (select v from ctx where k = 'st')::uuid);
    insert into esito(test, ok) values ('planner B non scrive turni in A', false);
  exception when others then insert into esito(test, ok) values ('planner B non scrive turni in A', true); end;
  begin perform public.publish_plan((select v from ctx where k = 'plan_a')::uuid); insert into esito(test, ok) values ('planner B non pubblica il piano di A', false);
  exception when others then insert into esito(test, ok) values ('planner B non pubblica il piano di A', true); end;
  begin perform public.create_share_link((select v from ctx where k = 'plan_a')::uuid); insert into esito(test, ok) values ('planner B non crea link per A', false);
  exception when others then insert into esito(test, ok) values ('planner B non crea link per A', true); end;
  begin insert into public.plans(team_id, name, start_date, end_date) values (ta, 'Intruso', '2027-03-01', '2027-03-02'); insert into esito(test, ok) values ('planner B non crea piani in A', false);
  exception when others then insert into esito(test, ok) values ('planner B non crea piani in A', true); end;
  begin insert into public.team_memberships(team_id, user_id, role) values (ta, '00000000-0000-0000-0000-0000000000c2', 'planner'); insert into esito(test, ok) values ('planner B non si aggiunge ad A', false);
  exception when others then insert into esito(test, ok) values ('planner B non si aggiunge ad A', true); end;
  begin perform public.purge_account('00000000-0000-0000-0000-0000000000c3', true); insert into esito(test, ok) values ('nessuno chiama purge_account', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('nessuno chiama purge_account', true); end;
  begin perform public.kick_user('00000000-0000-0000-0000-0000000000c3'); insert into esito(test, ok) values ('nessuno chiama kick_user', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('nessuno chiama kick_user', true); end;
  begin perform public.person_label((select v from ctx where k = 'pa')::uuid); insert into esito(test, ok) values ('nessuno chiama person_label', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('nessuno chiama person_label', true); end;
  begin update public.profiles set is_superadmin = true where user_id = '00000000-0000-0000-0000-0000000000c2'; insert into esito(test, ok) values ('nessuno si fa superadmin', (select is_superadmin from public.profiles where user_id = '00000000-0000-0000-0000-0000000000c2') = false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('nessuno si fa superadmin', true); end;
  begin select count(*) into n from public.audit_log; insert into esito(test, ok) values ('nessuno legge il registro di audit', n = 0);
  exception when insufficient_privilege then insert into esito(test, ok) values ('nessuno legge il registro di audit', true); end;
end $$;
reset role;

-- ---------- utente senza team ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated","aal":"aal1"}';
do $$
begin
  insert into esito(test, ok) values ('utente senza team NON apre il link', public.get_shared_plan((select v from ctx where k = 'tok')) is null);
  insert into esito(test, ok) values ('utente senza team non vede team', not exists (select 1 from public.teams));
  begin perform public.create_team_checked('Abusivo', 'vuoto'); insert into esito(test, ok) values ('utente senza permesso non crea team', false);
  exception when others then insert into esito(test, ok) values ('utente senza permesso non crea team', true); end;
end $$;
reset role;

-- ---------- membro del team A ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c3","role":"authenticated","aal":"aal1"}';
do $$
declare ta uuid := (select v from ctx where k = 'ta')::uuid; n int;
begin
  insert into esito(test, ok) values ('il membro apre il link del suo team', public.get_shared_plan((select v from ctx where k = 'tok')) is not null);
  select count(*) into n from public.people_private;                        insert into esito(test, ok) values ('il membro NON vede contatti e disponibilità dei colleghi', n = 0);
  begin perform contact from public.people; insert into esito(test, ok) values ('il membro NON può chiedere la colonna contact', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('il membro NON può chiedere la colonna contact', true); end;
  begin perform availability from public.people; insert into esito(test, ok) values ('il membro NON può chiedere la colonna availability', false);
  exception when insufficient_privilege then insert into esito(test, ok) values ('il membro NON può chiedere la colonna availability', true); end;
  select count(*) into n from public.profiles where user_id <> auth.uid(); insert into esito(test, ok) values ('il membro NON vede le mail dei colleghi', n = 0);
  select count(*) into n from public.plans where team_id = ta;               insert into esito(test, ok) values ('il membro non vede i piani non pubblicati', n = 0);
  select count(*) into n from public.assignments;                           insert into esito(test, ok) values ('il membro non legge le bozze dei turni', n = 0);
  select count(*) into n from public.share_links;                           insert into esito(test, ok) values ('il membro non vede i token dei link', n = 0);
  begin insert into public.assignments(plan_id, team_id, person_id, day, shift_type_id) values ((select v from ctx where k = 'plan_a')::uuid, ta, (select v from ctx where k = 'pa')::uuid, '2027-03-04', (select v from ctx where k = 'st')::uuid);
    insert into esito(test, ok) values ('il membro non scrive turni', false);
  exception when others then insert into esito(test, ok) values ('il membro non scrive turni', true); end;
  begin perform public.publish_plan((select v from ctx where k = 'plan_a')::uuid); insert into esito(test, ok) values ('il membro non pubblica', false);
  exception when others then insert into esito(test, ok) values ('il membro non pubblica', true); end;
  begin insert into public.team_memberships(team_id, user_id, role) values (ta, '00000000-0000-0000-0000-0000000000c3', 'planner'); insert into esito(test, ok) values ('il membro non si promuove', false);
  exception when others then insert into esito(test, ok) values ('il membro non si promuove', true); end;
  update public.team_memberships set role = 'planner' where user_id = auth.uid();
  insert into esito(test, ok) values ('il membro non cambia il proprio ruolo', (select role from public.team_memberships where user_id = auth.uid() and team_id = ta) = 'member');
end $$;
reset role;

-- ---------- planner A: contatti e collegamenti ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal2"}';
do $$
declare ta uuid := (select v from ctx where k = 'ta')::uuid; n int;
begin
  select count(*) into n from public.people_private where team_id = ta; insert into esito(test, ok) values ('il planner A vede i contatti dei suoi', n = 1);
  begin update public.team_memberships set person_id = (select v from ctx where k = 'pb')::uuid where team_id = ta and user_id = '00000000-0000-0000-0000-0000000000c3';
    insert into esito(test, ok) values ('il planner non lega un membro a una persona di un altro team', false);
  exception when others then insert into esito(test, ok) values ('il planner non lega un membro a una persona di un altro team', true); end;
  begin insert into public.people_private(person_id, team_id, contact) values ((select v from ctx where k = 'pb')::uuid, ta, 'x');
    insert into esito(test, ok) values ('i contatti non si attaccano a persone di un altro team', false);
  exception when others then insert into esito(test, ok) values ('i contatti non si attaccano a persone di un altro team', true); end;
  select count(*) into n from public.profiles where user_id = '00000000-0000-0000-0000-0000000000c3'; insert into esito(test, ok) values ('il planner A vede il profilo del suo membro', n = 1);
  select count(*) into n from public.profiles where user_id = '00000000-0000-0000-0000-0000000000c2'; insert into esito(test, ok) values ('il planner A NON vede il profilo di P2', n = 0);
end $$;
reset role;

-- planner senza secondo fattore (aal1) non pianifica
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}';
do $$
declare n int;
begin
  select count(*) into n from public.plans; insert into esito(test, ok) values ('planner senza secondo fattore non vede i piani', n = 0);
  begin perform public.publish_plan((select v from ctx where k = 'plan_a')::uuid); insert into esito(test, ok) values ('planner senza secondo fattore non pubblica', false);
  exception when others then insert into esito(test, ok) values ('planner senza secondo fattore non pubblica', true); end;
end $$;
reset role;

select n, case when ok then 'OK  ' else 'FAIL' end as esito, test from esito order by n;
select case when bool_and(ok) then 'TUTTI I TEST DI SICUREZZA PASSATI' else 'CI SONO TEST FALLITI' end as risultato from esito;
rollback;
