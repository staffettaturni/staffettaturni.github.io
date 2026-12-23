-- «Invita un account esistente»: la persona entra nel team solo se accetta.
-- Chi invita riceve sempre la stessa risposta e non può capire se una mail ha già un account.

alter table public.invites
  add column email text check (char_length(email) <= 254),
  add column invited_user uuid,        -- l'account che aveva quella mail al momento dell'invito; vuoto se non c'era
  add column declined_at timestamptz;
create index invites_invited_user_idx on public.invites(invited_user) where invited_user is not null;

-- il planner vede i suoi inviti, ma non il gettone né l'account trovato
revoke select on public.invites from authenticated;
grant select (id, team_id, person_id, role, email, created_at, expires_at, used_at, revoked_at, declined_at) on public.invites to authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('piano', 'richiesta', 'esito', 'invito'));

create function public.invite_account(p_team uuid, p_email text, p_role text default 'member', p_person uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare mail text := lower(trim(p_email)); u uuid; squadra text;
begin
  if not public.is_team_planner(p_team) then raise exception 'Non sei planner di questo team'; end if;
  if mail is null or char_length(mail) > 254 or mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Mail non valida'; end if;
  if p_role is null or p_role not in ('member', 'planner') then raise exception 'Ruolo non valido'; end if;
  if p_person is not null and not exists (select 1 from public.people where id = p_person and team_id = p_team and deleted_at is null and user_id is null) then
    raise exception 'Persona non disponibile: ha già un accesso o non è del team';
  end if;
  select name into squadra from public.teams where id = p_team and deleted_at is null for update;
  if squadra is null then raise exception 'Team non trovato'; end if;
  -- chi è nel team il planner lo vede già: dirlo non rivela niente
  if exists (select 1 from public.team_memberships m join public.profiles p on p.user_id = m.user_id
             where m.team_id = p_team and m.deleted_at is null and p.email = mail) then
    raise exception 'È già nel team';
  end if;
  if (select count(*) from public.invites where created_by = auth.uid() and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Hai mandato troppi inviti: riprova domani';
  end if;
  -- l'invito nuovo prende il posto di quelli in attesa e di quelli rifiutati
  update public.invites set revoked_at = now() where team_id = p_team and email = mail and used_at is null and revoked_at is null;
  select user_id into u from public.profiles where email = mail and disabled_at is null;
  insert into public.invites(team_id, person_id, role, email, invited_user, expires_at)
    values (p_team, p_person, p_role, mail, u, now() + interval '14 days');
  if u is not null then
    insert into public.notifications(user_id, team_id, kind, title, body, link)
      values (u, null, 'invito', left('Invito nel team ' || squadra, 120), 'Decidi tu se entrare: accetta o rifiuta dalla pagina iniziale.', '/');
  end if;
end $$;

create function public.withdraw_invite(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update public.invites set revoked_at = now()
    where id = p_id and used_at is null and revoked_at is null and declined_at is null and public.is_team_planner(team_id);
  if not found then raise exception 'Invito non trovato o già chiuso'; end if;
end $$;

create function public.my_invites()
returns table (id uuid, team_name text, role text, person text, invited_by text, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, t.name, i.role, public.person_label(i.person_id), p.display_name, i.expires_at
  from public.invites i
  join public.teams t on t.id = i.team_id and t.deleted_at is null
  left join public.profiles p on p.user_id = i.created_by
  where i.invited_user = auth.uid() and public.is_active_user()
    and i.used_at is null and i.revoked_at is null and i.declined_at is null and i.expires_at > now()
  order by i.created_at desc;
$$;

create function public.answer_invite(p_id uuid, p_accept boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare i public.invites; libera uuid; chi text;
begin
  if not public.is_active_user() then raise exception 'Accesso non attivo'; end if;
  if p_accept is null then raise exception 'Risposta mancante'; end if;
  select * into i from public.invites where id = p_id and invited_user = auth.uid()
    and used_at is null and revoked_at is null and declined_at is null and expires_at > now() for update;
  if i.id is null or not exists (select 1 from public.teams where id = i.team_id and deleted_at is null) then
    raise exception 'Invito non più valido';
  end if;
  if p_accept then
    if not exists (select 1 from public.team_memberships where team_id = i.team_id and user_id = auth.uid() and deleted_at is null) then
      -- se intanto la persona ha avuto un altro accesso si entra lo stesso, senza collegamento
      select id into libera from public.people where id = i.person_id and team_id = i.team_id and deleted_at is null and user_id is null for update;
      insert into public.team_memberships(team_id, user_id, role, person_id, created_by) values (i.team_id, auth.uid(), i.role, libera, i.created_by);
      if libera is not null then update public.people set user_id = auth.uid() where id = libera; end if;
    end if;
    update public.invites set used_at = now(), used_by = auth.uid() where id = i.id;
  else
    update public.invites set declined_at = now() where id = i.id;
  end if;
  select display_name into chi from public.profiles where user_id = auth.uid();
  insert into public.notifications(user_id, team_id, kind, title, body, link)
    select m.user_id, i.team_id, 'invito', left(case when p_accept then 'Invito accettato: ' || chi else 'Invito rifiutato: ' || i.email end, 120),
      case when p_accept then 'Ora fa parte del team.' else 'Non entra nel team.' end, '/team/' || i.team_id || '?tab=persone'
    from public.team_memberships m where m.team_id = i.team_id and m.user_id = i.created_by and m.role = 'planner' and m.deleted_at is null;
  return case when p_accept then i.team_id end;
end $$;

-- account cancellato: la sua mail sparisce anche dagli inviti e dal registro
create function public.tg_forget_invites() returns trigger language plpgsql security definer set search_path = public as $$
declare prima text := coalesce(current_setting('staffetta.anonimizza', true), '');
begin
  perform set_config('staffetta.anonimizza', 'si', true);
  update public.audit_log set old_row = old_row - 'email', new_row = new_row - 'email'
    where table_name = 'invites' and row_id in (select id from public.invites where invited_user = old.user_id or email = old.email);
  update public.invites set email = null, invited_user = null, revoked_at = coalesce(revoked_at, case when used_at is null and declined_at is null then now() end)
    where invited_user = old.user_id or email = old.email;
  update public.audit_log set old_row = old_row - 'email', new_row = new_row - 'email'
    where table_name = 'invites' and (old_row->>'email' = old.email or new_row->>'email' = old.email);
  perform set_config('staffetta.anonimizza', prima, true);
  return old;
end $$;
create trigger forget_invites after delete on public.profiles for each row execute function public.tg_forget_invites();

revoke execute on function public.invite_account(uuid, text, text, uuid), public.withdraw_invite(uuid), public.my_invites(), public.answer_invite(uuid, boolean), public.tg_forget_invites() from public, anon, authenticated;
grant execute on function public.invite_account(uuid, text, text, uuid), public.withdraw_invite(uuid), public.my_invites(), public.answer_invite(uuid, boolean) to authenticated;
