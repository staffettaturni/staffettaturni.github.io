-- Il registro delle modifiche legge l'identificativo da id o da user_id
-- (la tabella profiles ha user_id come chiave).
create or replace function public.tg_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log(table_name, row_id, action, old_row, new_row)
  values (
    tg_table_name,
    coalesce(r->>'id', r->>'user_id')::uuid,
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;
