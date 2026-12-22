-- Farmacia: «non disponibile alla reperibilità» come esigenza del piano (22/12/2026).
alter table public.plan_requests drop constraint plan_requests_kind_check;
alter table public.plan_requests add constraint plan_requests_kind_check
  check (kind in ('off', 'ferie', 'solo_mattina', 'solo_pomeriggio', 'non_disponibile', 'extra', 'chiuso', 'non_reperibile'));
