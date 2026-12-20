-- Giorni di chiusura settimanale di un servizio (1 = lunedì … 7 = domenica).
alter table public.shift_types
  add column closed_weekdays smallint[] not null default '{}'
  check (closed_weekdays <@ array[1,2,3,4,5,6,7]::smallint[]);
grant insert (closed_weekdays), update (closed_weekdays) on public.shift_types to authenticated;
