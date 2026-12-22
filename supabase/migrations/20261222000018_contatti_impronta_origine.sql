-- Modulo contatti: impronta (hash) dell'origine per limitare gli abusi, senza salvare l'indirizzo IP (22/12/2026, VAPT).
alter table public.contact_requests add column if not exists ip_hash text;
create index if not exists contact_requests_ip_idx on public.contact_requests (ip_hash, created_at);
