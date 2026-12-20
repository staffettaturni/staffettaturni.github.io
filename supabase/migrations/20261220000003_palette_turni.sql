-- Nuova palette dei turni (stampa: ocra, petrolio, notte, prugna, sabbia,
-- salvia, terracotta, indaco). Aggiorna i modelli e i colori dei turni già
-- creati con i colori dei vecchi modelli.

create or replace function public.create_team(p_name text, p_preset text default 'vuoto')
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  insert into public.teams(name) values (trim(p_name)) returning id into t;
  insert into public.team_memberships(team_id, user_id, role) values (t, auth.uid(), 'planner');

  if p_preset = '7x24' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order) values
      (t, 'Mattina', 'M', '#d9a21b', '06:00', '14:00', true, 1),
      (t, 'Pomeriggio', 'P', '#1f7a8c', '14:00', '22:00', true, 2),
      (t, 'Notte', 'N', '#2e3250', '22:00', '06:00', true, 3),
      (t, 'Reperibilità', 'R', '#7b4b94', '00:00', '00:00', false, 4),
      (t, 'Riposo', 'RI', '#c2a878', null, null, false, 5),
      (t, 'Ferie', 'F', '#6a994e', null, null, false, 6);
  elsif p_preset = 'pranzo_cena' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, start_time2, end_time2, counts_as_work, sort_order) values
      (t, 'Pranzo', 'PR', '#d9a21b', '11:00', '15:30', null, null, true, 1),
      (t, 'Cena', 'C', '#3d5a98', '18:30', '23:30', null, null, true, 2),
      (t, 'Spezzato', 'S', '#c8553d', '11:00', '15:00', '19:00', '23:00', true, 3),
      (t, 'Riposo', 'RI', '#c2a878', null, null, null, null, false, 4),
      (t, 'Ferie', 'F', '#6a994e', null, null, null, null, false, 5);
    insert into public.services(team_id, name, sort_order) values (t, 'Sala', 1), (t, 'Cucina', 2);
  elsif p_preset = 'negozio' then
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order) values
      (t, 'Apertura', 'A', '#d9a21b', '08:30', '14:30', true, 1),
      (t, 'Chiusura', 'CH', '#3d5a98', '14:00', '20:00', true, 2),
      (t, 'Giornata', 'G', '#1f7a8c', '09:00', '18:00', true, 3),
      (t, 'Riposo', 'RI', '#c2a878', null, null, false, 4),
      (t, 'Ferie', 'F', '#6a994e', null, null, false, 5);
  else
    insert into public.shift_types(team_id, name, code, color, start_time, end_time, counts_as_work, sort_order) values
      (t, 'Riposo', 'RI', '#c2a878', null, null, false, 1);
  end if;
  return t;
end $$;

update public.shift_types set color = case color
  when '#f59e0b' then '#d9a21b' when '#3b82f6' then '#1f7a8c' when '#6366f1' then '#2e3250'
  when '#a855f7' then '#7b4b94' when '#94a3b8' then '#c2a878' when '#10b981' then '#6a994e'
  when '#ec4899' then '#c8553d' when '#0ea5e9' then '#1f7a8c' else color end
where color in ('#f59e0b','#3b82f6','#6366f1','#a855f7','#94a3b8','#10b981','#ec4899','#0ea5e9');
