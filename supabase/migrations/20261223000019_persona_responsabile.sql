-- Persona «responsabile»: nella proposta automatica fa solo turni continuati (lo spezzato, se serve, lo mette a mano il planner). 23/12/2026
alter table public.people add column if not exists is_responsible boolean not null default false;
grant select (is_responsible), insert (is_responsible), update (is_responsible) on public.people to authenticated;
