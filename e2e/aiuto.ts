// Aiuti comuni delle prove: utenti e team finti sullo stack locale, codici TOTP, accesso dal sito.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

interface Stack { url: string; anon: string; service: string; db: string }
const file = path.resolve(import.meta.dirname, ".stack.json");
const env = process.env;
export const stack: Stack = env.STACK_URL
  ? { url: env.STACK_URL, anon: env.STACK_ANON!, service: env.STACK_SERVICE!, db: env.STACK_DB! }
  : existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { url: "", anon: "", service: "", db: "" };
// le prove creano ed eliminano dati: mai fuori dalla macchina su cui girano
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(stack.url)) throw new Error("Stack di prova non trovato (o non locale): vedi e2e/LEGGIMI.md");

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
export const servizio = createClient(stack.url, stack.service, opts);
export const anonimo = () => createClient(stack.url, stack.anon, opts);

/** Query dirette da proprietario del database: solo per preparare i dati e per controllare cosa è stato scritto. */
export async function sql<T = Record<string, unknown>>(q: string, p: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: stack.db });
  await c.connect();
  try { return (await c.query(q, p)).rows as T[]; } finally { await c.end(); }
}

// ---------- secondo fattore ----------
export function totp(secret: string, shift = 0): string {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/=+$/, "")].map((c) => a.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + shift));
  const h = createHmac("sha1", key).update(n).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

// ---------- utenti ----------
export interface Utente { id: string; email: string; password: string; nome: string; secret?: string; api: SupabaseClient }
export const PASSWORD = "quattro parole di prova";
let n = 0;
export const sigla = () => `${Date.now().toString(36)}${process.pid.toString(36)}${(n++).toString(36)}`;

export async function creaUtente(v: { nome?: string; planner?: boolean; admin?: boolean; provvisoria?: boolean; mfa?: boolean; max_teams?: number; max_people?: number; categories?: string[] } = {}): Promise<Utente> {
  const nome = v.nome ?? "Utente Prova", email = `u-${sigla()}@prova.invalid`;
  const { data, error } = await servizio.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  const id = data.user.id;
  await sql(`insert into public.profiles(user_id, email, display_name, is_superadmin, can_create_teams, must_change_password, max_teams, max_people, categories)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [id, email, nome, !!v.admin, !!(v.planner || v.admin), !!v.provvisoria, v.max_teams ?? 5, v.max_people ?? 50, v.categories ?? null]);
  const api = anonimo();
  const { error: e2 } = await api.auth.signInWithPassword({ email, password: PASSWORD });
  if (e2) throw e2;
  const u: Utente = { id, email, password: PASSWORD, nome, api };
  if (v.mfa ?? (v.planner || v.admin)) await collegaTotp(u);
  return u;
}
export async function collegaTotp(u: Utente) {
  const { data, error } = await u.api.auth.mfa.enroll({ factorType: "totp", friendlyName: `prova ${randomUUID()}` });
  if (error) throw error;
  u.secret = data.totp.secret;
  const r = await u.api.auth.mfa.challengeAndVerify({ factorId: data.id, code: totp(u.secret) });
  if (r.error) throw r.error;
}
/** Risposta di una Edge Function, con il messaggio d'errore in chiaro. */
export async function funzione(u: Utente | null, body: Record<string, unknown>, nome = "admin-users"): Promise<{ status: number; body: Record<string, never> & { error?: string } }> {
  const jwt = u ? (await u.api.auth.getSession()).data.session!.access_token : stack.anon;
  const r = await fetch(`${stack.url}/functions/v1/${nome}`, { method: "POST", headers: { authorization: `Bearer ${jwt}`, apikey: stack.anon, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}

// ---------- team ----------
export interface Squadra { id: string; nome: string; planner: Utente; persone: { id: string; nome: string }[]; tipi: Record<string, string> }
export async function creaTeam(planner: Utente, preset = "7x24", nomi = ["Anna", "Bruno", "Carla"]): Promise<Squadra> {
  const nome = `Team ${sigla()}`;
  const { data: id, error } = await planner.api.rpc("create_team_checked", { p_name: nome, p_preset: preset });
  if (error) throw error;
  const { data: persone, error: e2 } = await planner.api.from("people").insert(nomi.map((first_name, sort_order) => ({ team_id: id, first_name, sort_order }))).select("id, first_name, sort_order").order("sort_order");
  if (e2) throw e2;
  const { data: tipi } = await planner.api.from("shift_types").select("id, name").eq("team_id", id);
  return { id, nome, planner, persone: persone.map((p) => ({ id: p.id, nome: p.first_name })), tipi: Object.fromEntries((tipi ?? []).map((t) => [t.name, t.id])) };
}
export async function aggiungiMembro(s: Squadra, u: Utente, persona?: string, ruolo = "member") {
  await sql("insert into public.team_memberships(team_id, user_id, role, person_id) values ($1, $2, $3, $4)", [s.id, u.id, ruolo, persona ?? null]);
  if (persona) await sql("update public.people set user_id = $1 where id = $2", [u.id, persona]);
}
export async function creaPiano(s: Squadra, dal: string, al: string, nome = "Piano di prova"): Promise<string> {
  const { data, error } = await s.planner.api.from("plans").insert({ team_id: s.id, name: nome, start_date: dal, end_date: al }).select("id").single();
  if (error) throw error;
  return data.id;
}
export async function metti(s: Squadra, piano: string, turni: [persona: number, giorno: string, tipo: string][]) {
  const { error } = await s.planner.api.from("assignments").insert(turni.map(([p, day, t]) => ({ plan_id: piano, team_id: s.id, person_id: s.persone[p].id, day, shift_type_id: s.tipi[t] })));
  if (error) throw error;
}
export async function pubblica(s: Squadra, piano: string, nota?: string) {
  const { error } = await s.planner.api.rpc("publish_plan", { p_plan: piano, p_note: nota ?? null });
  if (error) throw error;
}
export const turniDi = (piano: string) => sql<{ person_id: string; day: string; name: string; extra_turn: boolean; note: string | null; start_time: string | null; end_time: string | null; start_time2: string | null; end_time2: string | null; service: string | null }>(
  `select a.person_id, a.day::text, t.name, a.extra_turn, a.note, a.start_time::text, a.end_time::text, a.start_time2::text, a.end_time2::text, s.name as service
   from public.assignments a join public.shift_types t on t.id = a.shift_type_id left join public.services s on s.id = a.service_id
   where a.plan_id = $1 and a.deleted_at is null order by a.day, t.sort_order`, [piano]);

// ---------- giorni ----------
const roma = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
export const piu = (d: string, k: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
export const oggi = () => roma();
/** Un lunedì futuro, sempre lo stesso: le prove non dipendono dal giorno in cui girano. */
export const LUN = "2031-03-03";

// ---------- sito ----------
/** Apre il sito già dentro: mette nel browser la sessione creata dall'API. Il modulo di accesso ha le sue prove in accesso.spec.ts. */
export async function apri(page: Page, u: Utente, percorso = "/") {
  const { data } = await u.api.auth.getSession();
  await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem("prova-dentro")) { localStorage.setItem(k, v); sessionStorage.setItem("prova-dentro", "1"); } },
    [`sb-${new URL(stack.url).hostname.split(".")[0]}-auth-token`, JSON.stringify(data.session)] as const);
  await page.goto(`/#${percorso}`);
}
/** Entra dal modulo vero, codice compreso. */
export async function entra(page: Page, u: Utente) {
  await page.goto("/#/accedi");
  await page.getByLabel("Mail").fill(u.email);
  await page.getByLabel("Password").fill(u.password);
  await page.getByRole("button", { name: "Entra" }).click();
  if (u.secret) await scriviCodice(page, u.secret, "Entra");
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
}
export async function scriviCodice(page: Page, secret: string, bottone: string) {
  await page.getByLabel("Codice a 6 cifre").fill(totp(secret));
  await page.getByRole("button", { name: bottone, exact: true }).click();
}
export const finestra = (page: Page, titolo: string | RegExp) => page.getByRole("dialog", { name: titolo });
/** Casella della griglia: «Anna, lunedì 3 marzo: vuoto». */
export const casella = (page: Page, persona: string, giorno: string) => page.getByRole("button", { name: new RegExp(`^${persona}, ${giorno}:`) });
