-- Quello che un progetto Supabase nuovo ha già prima delle migrazioni: ruoli, schemi e permessi di partenza.
-- Serve solo allo stack locale senza Docker (e2e/stack/locale.mjs); nella CI lo fa `supabase start`.
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password 'postgres';
grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login noinherit createrole password 'postgres';
create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema extensions to public;
create schema auth authorization supabase_auth_admin;
grant usage on schema auth to anon, authenticated, service_role;
alter role supabase_auth_admin set search_path = auth;
alter database postgres set search_path = "$user", public, extensions;
grant usage on schema public to anon, authenticated, service_role;
-- come su Supabase: ogni oggetto nuovo in public nasce aperto ai tre ruoli, quindi sono le migrazioni a doverlo chiudere
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
