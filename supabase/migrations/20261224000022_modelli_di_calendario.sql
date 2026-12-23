-- Un team nasce da un modello: turni, reparti, regole, rotazione e persone, tutto insieme o niente.
-- Il catalogo sta nel sito (src/lib/catalogo.ts); qui si controllano permessi, limiti e forma dei dati.

-- Chi può creare un calendario di una categoria: stesse regole di prima, in un posto solo.
create or replace function public.check_can_create_team(p_category text) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.profiles;
begin
  select * into pr from public.profiles where user_id = auth.uid() and disabled_at is null for update;
  if not public.has_aal2() or pr.user_id is null or not (pr.can_create_teams or pr.is_superadmin) then
    raise exception 'Non autorizzato a creare calendari';
  end if;
  if not pr.is_superadmin and (select count(*) from public.teams where owner_id = auth.uid() and deleted_at is null) >= pr.max_teams then
    raise exception 'Hai raggiunto il limite di calendari (%). Contatta l''amministratore.', pr.max_teams;
  end if;
  if pr.categories is not null and not pr.is_superadmin and not (p_category = any(pr.categories)) then
    raise exception 'Questa categoria non è abilitata per il tuo account. Contatta l''amministratore.';
  end if;
end $$;
revoke execute on function public.check_can_create_team(text) from public, anon, authenticated;

-- p_template: {id, nome, categoria, regole, reparti: [nome], turni: [{sigla, nome, colore, inizio, fine, inizio2, fine2, lavoro, minimo, chiusi}],
--              ciclo: {sequenza: [sigla o null], passo, inizio} o null}
-- p_people:   [{first_name, last_name}]
create or replace function public.create_team_from_template(p_name text, p_template jsonb, p_people jsonb default '[]')
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid; cat text := coalesce(p_template ->> 'categoria', 'generico'); ciclo jsonb := null; ids jsonb; seq jsonb;
begin
  perform public.check_can_create_team(cat);
  if cat not in ('generico', 'hotel_ristoranti', 'ricevimento', 'ristorazione', 'farmacia')
     or jsonb_typeof(p_template) is distinct from 'object' or pg_column_size(p_template) > 60000
     or jsonb_typeof(coalesce(p_template -> 'turni', '[]')) <> 'array' or jsonb_array_length(coalesce(p_template -> 'turni', '[]')) > 30
     or jsonb_typeof(coalesce(p_template -> 'reparti', '[]')) <> 'array' or jsonb_array_length(coalesce(p_template -> 'reparti', '[]')) > 30
     or jsonb_typeof(coalesce(p_template -> 'regole', '{}')) <> 'object'
     or jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people) > 1000 then
    raise exception 'Modello non valido';
  end if;

  t := public.create_team(p_name, 'vuoto');  -- crea anche il turno Riposo
  if cat = 'farmacia' then perform public.seed_farmacia(t); end if;

  insert into public.services(team_id, name, sort_order)
  select t, x, n from jsonb_array_elements_text(coalesce(p_template -> 'reparti', '[]')) with ordinality r(x, n);

  insert into public.shift_types(team_id, name, code, color, start_time, end_time, start_time2, end_time2, counts_as_work, min_staff, closed_weekdays, sort_order)
  select t, x ->> 'nome', x ->> 'sigla', x ->> 'colore', (x ->> 'inizio')::time, (x ->> 'fine')::time, (x ->> 'inizio2')::time, (x ->> 'fine2')::time,
    coalesce((x ->> 'lavoro')::boolean, true), (x ->> 'minimo')::int,
    coalesce((select array_agg(g::int order by g::int) from jsonb_array_elements_text(coalesce(x -> 'chiusi', '[]')) g), '{}'), n + 1
  from jsonb_array_elements(coalesce(p_template -> 'turni', '[]')) with ordinality r(x, n);

  -- la rotazione si salva con gli identificativi dei turni: rinominarli o cambiare sigla non la rompe
  if jsonb_typeof(p_template -> 'ciclo') = 'object' then
    if jsonb_typeof(p_template #> '{ciclo,sequenza}') is distinct from 'array' or jsonb_array_length(p_template #> '{ciclo,sequenza}') not between 1 and 200 then
      raise exception 'Modello non valido';
    end if;
    select jsonb_object_agg(code, id) into ids from public.shift_types where team_id = t;
    select jsonb_agg(case when x is null then 'null'::jsonb else ids -> x end order by n) into seq
      from jsonb_array_elements_text(p_template #> '{ciclo,sequenza}') with ordinality r(x, n);
    if exists (select 1 from jsonb_array_elements_text(p_template #> '{ciclo,sequenza}') x where x is not null and not ids ? x) then
      raise exception 'Modello non valido: la rotazione usa un turno che non c''è';
    end if;
    ciclo := jsonb_build_object('sequenza', seq, 'passo', (p_template #>> '{ciclo,passo}')::int, 'inizio', (p_template #>> '{ciclo,inizio}')::date);
  end if;

  update public.teams set category = cat, settings = jsonb_strip_nulls(jsonb_build_object(
      'modello', jsonb_build_object('id', left(p_template ->> 'id', 60), 'nome', left(p_template ->> 'nome', 80)),
      'rules', nullif(coalesce(p_template -> 'regole', '{}'), '{}')))
    || case when ciclo is null then '{}'::jsonb else jsonb_build_object('ciclo', ciclo) end
  where id = t;

  insert into public.people(team_id, first_name, last_name, contract, sort_order)
  select t, trim(x ->> 'first_name'), nullif(trim(x ->> 'last_name'), ''), case when cat = 'hotel_ristoranti' then 'full' end, n - 1
  from jsonb_array_elements(p_people) with ordinality r(x, n);
  return t;
end $$;
revoke execute on function public.create_team_from_template(text, jsonb, jsonb) from public, anon;
grant execute on function public.create_team_from_template(text, jsonb, jsonb) to authenticated;

-- create_team_checked resta per il sito già aperto nei browser: stessi controlli, stesso risultato di prima.
create or replace function public.create_team_checked(p_name text, p_preset text default 'vuoto')
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid; cat text;
begin
  cat := case when p_preset in ('hotel_ristoranti', 'ricevimento', 'ristorazione', 'farmacia') then p_preset else 'generico' end;
  perform public.check_can_create_team(cat);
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
