// Unico punto di accesso ai dati: i componenti non usano Supabase direttamente.
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./client";
import { INIZIO_CICLI, riempiConCiclo, type Modello } from "@/lib/modelli";
import type { AppNotification, Assignment, Ciclo, MemberRequest, MemberRequestKind, Person, Plan, PlanRequest, PlanVersion, Service, ShiftType, Team, MyInvite, TeamInvite } from "@/types";

export type { Session };



interface DbError { message: string; code?: string }

function check<T>(res: { data: T; error: DbError | null }): T {
  if (res.error) throw new Error(traduci(res.error));
  return res.data;
}

const OFFLINE = "Connessione assente o servizio non raggiungibile: riprova tra poco.";
const isOffline = (msg: string) => /failed to fetch|networkerror|load failed|fetch failed|failed to send a request|network connection/i.test(msg);

/** Messaggi per chi usa l'app: in italiano e senza nomi di tabelle. Quelli scritti da noi nel database (P0001) passano come sono. */
function traduci({ message: msg, code }: DbError): string {
  if (isOffline(msg)) return OFFLINE;
  if (code === "P0001") return msg;
  if (/rate limit/i.test(msg)) return "Troppe richieste ravvicinate: riprova tra qualche minuto.";
  if (/plans_check/.test(msg)) return "La fine deve venire dopo l'inizio e il piano può durare al massimo tre mesi.";
  if (/shift_types_periodo|plan_requests_check|member_requests_check/.test(msg)) return "Controlla le date: la fine deve venire dopo l'inizio.";
  if (/value too long|_(name|note|code|contact)_check|dimensione/.test(msg)) return "Un testo è vuoto o troppo lungo.";
  if (code === "23505") return "C'è già: ricarica la pagina per vederlo.";
  if (code === "PGRST116" || code === "22P02") return "Non trovato: forse è stato tolto, oppure non hai più il permesso di vederlo.";
  if (code === "42501") return "Non hai il permesso per questa operazione.";
  if (code === "22007" || code === "22008") return "Data o orario non validi.";
  if (code === "PGRST301" || code === "PGRST303") return "La sessione è scaduta: esci e rientra.";
  return `Operazione non riuscita${code ? ` (codice ${code})` : ""}: riprova.`;
}

/** Messaggio d'errore di una Edge Function. */
async function fnError(error: unknown, fallback: string): Promise<Error> {
  const e = error as { message?: string; context?: Response };
  if (isOffline(e.message ?? "")) return new Error(OFFLINE);
  try { const j = await e.context?.json(); if (j?.error) return new Error(j.error); } catch { /* niente */ }
  return new Error(fallback);
}

// ---------- accesso ----------

export interface Profile {
  user_id: string; email: string; display_name: string; is_superadmin: boolean; can_create_teams: boolean;
  must_change_password: boolean; disabled: boolean; plans_somewhere: boolean; needs_mfa: boolean;
  categories: string[] | null; // categorie di calendario che può creare (null = tutte)
}

export const auth = {
  /** true dopo «Esci»: chi entra dopo parte dall'inizio, non dalla pagina dov'era l'altro. */
  left: false,
  async session(): Promise<Session | null> {
    const { data, error } = await supabase.auth.getSession();
    // sessione da rinnovare ma rete assente: non è un'uscita
    if (error && error.name === "AuthRetryableFetchError") throw new Error(OFFLINE);
    return data.session;
  },
  /** Avvisa quando la sessione cambia. Fuori dal callback: chiamare Supabase lì dentro può bloccare la libreria. */
  onChange(cb: () => void) {
    const { data } = supabase.auth.onAuthStateChange(() => { setTimeout(cb, 0); });
    return () => data.subscription.unsubscribe();
  },
  async signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) throw new Error(/invalid login credentials/i.test(error.message) ? "Mail o password sbagliate." : /banned/i.test(error.message) ? "Il tuo accesso è stato disabilitato. Contatta l'amministratore per ulteriori spiegazioni." : traduci(error));
  },
  async profile(): Promise<Profile | null> {
    return check(await supabase.rpc("my_profile")) as Profile | null;
  },
  async aal(): Promise<{ current: string | null; next: string | null }> {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw new Error(traduci(error));
    return { current: data.currentLevel, next: data.nextLevel };
  },
  async factors() {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) throw new Error(traduci(error));
    return data.totp;
  },
  async enrollTotp(): Promise<{ id: string; qr: string; secret: string }> {
    // toglie eventuali tentativi lasciati a metà
    const { data: all } = await supabase.auth.mfa.listFactors();
    for (const f of all?.all ?? []) if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Staffetta ${new Date().toISOString().slice(0, 10)}` });
    if (error) throw new Error(traduci(error));
    return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
  },
  async verifyTotp(factorId: string, code: string) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (error) throw new Error(/invalid|expired/i.test(error.message) ? "Codice sbagliato o scaduto: usa quello che vedi adesso nell'app." : traduci(error));
  },
  async changePassword(password: string) {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(/should be different/i.test(error.message) ? "La nuova password deve essere diversa da quella provvisoria." : /at least/i.test(error.message) ? "Almeno 12 caratteri." : /weak|pwned|leaked/i.test(error.message) ? "Password troppo semplice o già comparsa in una violazione: scegline un'altra." : traduci(error));
    check(await supabase.rpc("password_changed"));
  },
  async signOut() {
    // solo questo dispositivo: uscire dal computer non deve far uscire anche il telefono
    auth.left = true;
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) { auth.left = false; throw new Error(traduci(error)); }
  },
  async deleteAccount() {
    check(await supabase.rpc("delete_my_account"));
    auth.left = true;
    await supabase.auth.signOut({ scope: "local" });
  },
};

// ---------- amministrazione (funzione admin-users) ----------

export interface AdminMembership { team_id: string; team_name: string; role: "planner" | "member"; person_id: string | null }
export interface AdminUser {
  memberships: AdminMembership[];
  max_teams: number; max_people: number; categories: string[] | null;
  user_id: string; email: string; display_name: string; is_superadmin: boolean; can_create_teams: boolean;
  must_change_password: boolean; disabled_at: string | null; last_sign_in_at: string | null; has_mfa: boolean; created_at: string;
}

export async function adminCall<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke("admin-users", { body: { action, ...body } });
  if (error) throw await fnError(error, "Operazione non riuscita: riprova.");
  return data as T;
}

// ---------- team ----------

export async function listTeams(): Promise<Team[]> {
  const uid = (await supabase.auth.getUser()).data.user?.id;
  const me = await auth.profile();
  const rows = check(
    await supabase
      .from("team_memberships")
      .select("role, person_id, teams!inner(id, name, category, settings, deleted_at)")
      .eq("user_id", uid ?? "")
      .is("deleted_at", null),
  ) as unknown as { role: Team["role"]; person_id: string | null; teams: { id: string; name: string; category: Team["category"]; settings: Team["settings"]; deleted_at: string | null } }[];
  if (me?.is_superadmin) {
    // l'amministratore vede e gestisce tutti i calendari
    const all = check(await supabase.from("teams").select("id, name, category, settings, deleted_at").is("deleted_at", null)) as unknown as (typeof rows)[number]["teams"][];
    for (const t of all) {
      const mine = rows.find((r) => r.teams.id === t.id);
      if (mine) mine.role = "planner";
      else rows.push({ role: "planner", person_id: null, teams: t });
    }
  }
  return rows
    .filter((r) => !r.teams.deleted_at)
    .map((r) => ({ id: r.teams.id, name: r.teams.name, role: r.role, person_id: r.person_id, category: r.teams.category, settings: r.teams.settings ?? {} }))
    .sort((a, b) => a.name.localeCompare(b.name, "it"));
}

// ---------- pagina pubblica ----------

export async function sendContact(email: string, message: string, website: string) {
  const { error } = await supabase.functions.invoke("contact", { body: { email, message, website } });
  if (error) throw await fnError(error, "Invio non riuscito, riprova.");
}

export interface ContactRequest { id: string; email: string; message: string; created_at: string; mailed_at: string | null; handled_at: string | null }

export async function listContactRequests(): Promise<ContactRequest[]> {
  return check(await supabase.from("contact_requests").select("*").order("created_at", { ascending: false }).limit(200)) as ContactRequest[];
}
export async function setRequestHandled(id: string, handled: boolean) {
  check(await supabase.from("contact_requests").update({ handled_at: handled ? new Date().toISOString() : null }).eq("id", id));
}
export async function deleteContactRequest(id: string) {
  check(await supabase.from("contact_requests").delete().eq("id", id));
}

/** Il team nasce dal modello con le sue persone: tutto insieme o niente. */
export async function createTeam(name: string, m: Modello, people: { first_name: string; last_name: string | null }[]): Promise<string> {
  const modello = { id: m.id, nome: m.nome, categoria: m.categoria, regole: m.regole, reparti: m.reparti, turni: m.turni, ciclo: m.ciclo && { ...m.ciclo, inizio: INIZIO_CICLI } };
  return check(await supabase.rpc("create_team_from_template", { p_name: name, p_template: modello, p_people: people })) as string;
}

export async function renameTeam(id: string, name: string) {
  check(await supabase.from("teams").update({ name }).eq("id", id));
}

export async function saveTeamSettings(id: string, v: { settings: Team["settings"] }) {
  check(await supabase.from("teams").update(v).eq("id", id));
}

export async function archiveTeam(id: string) {
  check(await supabase.from("teams").update({ deleted_at: new Date().toISOString() }).eq("id", id));
}

// ---------- persone, turni, servizi ----------

export async function listPeople(teamId: string): Promise<Person[]> {
  const rows = check(
    await supabase.from("people").select("id, team_id, first_name, last_name, user_id, sort_order, deleted_at, contract, excluded_shift_types, weekly_hours, is_responsible")
      .eq("team_id", teamId).is("deleted_at", null).order("sort_order").order("first_name"),
  ) as Person[];
  // contatto e disponibilità fissa stanno in una tabella riservata al planner: ai membri non arriva niente
  const priv = check(await supabase.from("people_private").select("person_id, contact, availability").eq("team_id", teamId)) as { person_id: string; contact: string | null; availability: Person["availability"] }[];
  const by = new Map(priv.map((x) => [x.person_id, x]));
  return rows.map((p) => ({ ...p, contact: by.get(p.id)?.contact ?? null, availability: by.get(p.id)?.availability ?? [] }));
}

export async function savePerson(p: Partial<Person> & { team_id: string; first_name: string }) {
  const row: Record<string, unknown> = { first_name: p.first_name, last_name: p.last_name || null, sort_order: p.sort_order ?? 0 };
  if (p.contract !== undefined) row.contract = p.contract;
  if (p.excluded_shift_types !== undefined) row.excluded_shift_types = p.excluded_shift_types;
  if (p.weekly_hours !== undefined) row.weekly_hours = p.weekly_hours;
  if (p.is_responsible !== undefined) row.is_responsible = p.is_responsible;
  let id = p.id;
  if (id) check(await supabase.from("people").update(row).eq("id", id));
  else id = (check(await supabase.from("people").insert({ ...row, team_id: p.team_id }).select("id").single()) as { id: string }).id;
  if (p.contact !== undefined || p.availability !== undefined) {
    const priv: Record<string, unknown> = {};
    if (p.contact !== undefined) priv.contact = p.contact || null;
    if (p.availability !== undefined) priv.availability = p.availability;
    const { data: ex } = await supabase.from("people_private").select("person_id").eq("person_id", id).maybeSingle();
    if (ex) check(await supabase.from("people_private").update(priv).eq("person_id", id));
    else check(await supabase.from("people_private").insert({ ...priv, person_id: id, team_id: p.team_id }));
  }
}

export async function removePerson(id: string) {
  check(await supabase.from("people").update({ deleted_at: new Date().toISOString() }).eq("id", id));
}

export async function linkMeToPerson(personId: string) {
  check(await supabase.rpc("link_me_to_person", { p_person: personId }));
}

export async function listShiftTypes(teamId: string): Promise<ShiftType[]> {
  return check(
    await supabase.from("shift_types").select("*").eq("team_id", teamId).is("deleted_at", null).order("sort_order").order("name"),
  ) as ShiftType[];
}

export async function saveShiftType(t: Partial<ShiftType> & { team_id: string }) {
  const row = {
    name: t.name, code: t.code, color: t.color, counts_as_work: t.counts_as_work, sort_order: t.sort_order ?? 0,
    start_time: t.start_time || null, end_time: t.end_time || null,
    start_time2: t.start_time2 || null, end_time2: t.end_time2 || null,
    service_id: t.service_id || null, min_staff: t.min_staff ?? null,
    active_from: t.active_from || null, active_to: t.active_to || null,
    closed_weekdays: t.closed_weekdays ?? [],
  };
  if (t.id) check(await supabase.from("shift_types").update(row).eq("id", t.id));
  else check(await supabase.from("shift_types").insert({ ...row, team_id: t.team_id }));
}

export async function removeShiftType(id: string) {
  check(await supabase.from("shift_types").update({ deleted_at: new Date().toISOString() }).eq("id", id));
}

export async function listServices(teamId: string): Promise<Service[]> {
  return check(
    await supabase.from("services").select("*").eq("team_id", teamId).is("deleted_at", null).order("sort_order").order("name"),
  ) as Service[];
}

export async function saveService(s: Partial<Service> & { team_id: string; name: string }) {
  if (s.id) check(await supabase.from("services").update({ name: s.name, sort_order: s.sort_order ?? 0 }).eq("id", s.id));
  else check(await supabase.from("services").insert({ team_id: s.team_id, name: s.name, sort_order: s.sort_order ?? 0 }));
}

export async function removeService(id: string) {
  check(await supabase.from("services").update({ deleted_at: new Date().toISOString() }).eq("id", id));
}

// ---------- piani ----------

export async function listPlans(teamId: string): Promise<Plan[]> {
  return check(
    await supabase.from("plans").select("*").eq("team_id", teamId).is("deleted_at", null).order("start_date", { ascending: false }),
  ) as Plan[];
}

export async function getPlan(id: string): Promise<Plan> {
  return check(await supabase.from("plans").select("*").eq("id", id).single()) as Plan;
}

export async function createPlan(p: { team_id: string; name: string; start_date: string; end_date: string }): Promise<string> {
  return (check(await supabase.from("plans").insert(p).select("id").single()) as { id: string }).id;
}

export async function updatePlan(id: string, p: { name: string }) {
  check(await supabase.from("plans").update(p).eq("id", id));
}

export async function archivePlan(id: string) {
  check(await supabase.from("plans").update({ deleted_at: new Date().toISOString() }).eq("id", id));
}

export async function listAssignments(planId: string): Promise<Assignment[]> {
  const out: Assignment[] = [];
  for (let from = 0; ; from += 1000) {
    const page = check(
      await supabase.from("assignments").select("id, person_id, day, shift_type_id, service_id, note, extra_turn, start_time, end_time, start_time2, end_time2")
        .eq("plan_id", planId).is("deleted_at", null).order("day").range(from, from + 999),
    ) as Assignment[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

export interface CellShift { shift_type_id: string; service_id?: string | null; extra_turn?: boolean; note?: string | null; start_time?: string | null; end_time?: string | null; start_time2?: string | null; end_time2?: string | null }
/**
 * Una casella (persona e giorno) diventa esattamente l'elenco di turni dato; elenco vuoto = svuota.
 * Con `shifts` ogni turno porta con sé reparto, nota e orari (copia da un altro piano).
 */
export interface CellWrite { person_id: string; day: string; shift_type_ids: string[]; service_id?: string | null; third?: { shift_type_id: string; note: string } | null; shifts?: CellShift[] }

/** Il database scrive tutte le caselle insieme o nessuna: niente caselle a metà se cade la rete, niente doppioni se si tocca due volte. */
async function writeCells(planId: string, cells: { person_id: string; day: string; shifts: CellShift[] }[]) {
  if (cells.length > 0) check(await supabase.rpc("write_cells", { p_plan: planId, p_cells: cells }));
}

export async function setCells(plan: Plan, cells: CellWrite[]) {
  await writeCells(plan.id, cells.map((c) => ({
    person_id: c.person_id, day: c.day,
    shifts: c.shifts ?? [...new Set(c.shift_type_ids)].map((id) => ({
      shift_type_id: id,
      ...(c.service_id !== undefined ? { service_id: c.service_id } : {}),
      ...(c.third !== undefined ? { extra_turn: c.third?.shift_type_id === id } : {}),
      ...(c.third?.shift_type_id === id ? { note: c.third.note.slice(0, 200) } : {}),
    })),
  })));
}

/** Riempie un piano appena creato con la rotazione del team; i turni tolti nel frattempo restano caselle vuote. */
export async function fillWithTeamCycle(teamId: string, planId: string, ciclo: Ciclo, start: string, end: string) {
  const [people, types] = await Promise.all([listPeople(teamId), listShiftTypes(teamId)]);
  const alive = new Set(types.map((t) => t.id));
  await writeCells(planId, riempiConCiclo(ciclo, people, start, end).filter((a) => alive.has(a.shift_type_id))
    .map((a) => ({ person_id: a.person_id, day: a.day, shifts: [{ shift_type_id: a.shift_type_id, service_id: null }] })));
}

/** Farmacia: ogni casella diventa un turno a orario libero (uno o due blocchi), la reperibilità, il riposo o le ferie. */
export interface FarmaciaWrite { person_id: string; day: string; blocks: [number, number][]; onCall: boolean; kind: "turno" | "off" | "ferie" | "" }
export interface FarmaciaTypes { turno?: string; reperibile?: string; off?: string; ferie?: string }

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export async function setFarmaciaCells(plan: Plan, cells: FarmaciaWrite[], ids: FarmaciaTypes) {
  await writeCells(plan.id, cells.map((c) => {
    const want: { type: string; b: [number, number][] }[] = [];
    if (c.blocks.length > 0 && ids.turno) want.push({ type: ids.turno, b: c.blocks.slice(0, 2) });
    else if (c.kind === "ferie" && ids.ferie) want.push({ type: ids.ferie, b: [] });
    else if (c.kind === "off" && ids.off) want.push({ type: ids.off, b: [] });
    if (c.onCall && ids.reperibile) want.push({ type: ids.reperibile, b: [] });
    return { person_id: c.person_id, day: c.day, shifts: want.map((w) => ({
      shift_type_id: w.type,
      start_time: w.b[0] ? hhmm(w.b[0][0]) : null, end_time: w.b[0] ? hhmm(w.b[0][1]) : null,
      start_time2: w.b[1] ? hhmm(w.b[1][0]) : null, end_time2: w.b[1] ? hhmm(w.b[1][1]) : null,
    })) };
  }));
}

// ---------- esigenze del piano ----------

export async function listRequests(planId: string): Promise<PlanRequest[]> {
  return check(await supabase.from("plan_requests").select("id, plan_id, team_id, kind, person_id, shift_type_id, day, day_to, extra, note")
    .eq("plan_id", planId).is("deleted_at", null).order("day")) as PlanRequest[];
}

export async function saveRequest(plan: Plan, r: PlanRequest) {
  const row = { kind: r.kind, person_id: r.person_id, shift_type_id: r.shift_type_id, day: r.day, day_to: r.day_to || null, extra: r.extra, note: r.note || null };
  if (r.id) check(await supabase.from("plan_requests").update(row).eq("id", r.id));
  else check(await supabase.from("plan_requests").insert({ ...row, plan_id: plan.id, team_id: plan.team_id }));
}

export async function removeRequest(id: string) {
  check(await supabase.from("plan_requests").update({ deleted_at: new Date().toISOString() }).eq("id", id));
}

export async function publishPlan(planId: string, note?: string): Promise<number> {
  return check(await supabase.rpc("publish_plan", { p_plan: planId, p_note: note?.trim() || null })) as number;
}

// ---------- notifiche ----------

export async function listNotifications(): Promise<AppNotification[]> {
  return check(await supabase.from("notifications").select("id, team_id, kind, title, body, link, read_at, created_at")
    .order("created_at", { ascending: false }).limit(100)) as AppNotification[];
}

export async function markNotificationsRead(ids?: string[]) {
  check(await supabase.rpc("mark_notifications_read", { p_ids: ids ?? null }));
}

// ---------- richieste dei membri ----------

export async function listMemberRequests(teamId: string): Promise<MemberRequest[]> {
  return check(await supabase.from("member_requests")
    .select("id, team_id, person_id, kind, day, day_to, note, status, answer, created_at, decided_at")
    .eq("team_id", teamId).order("created_at", { ascending: false }).limit(300)) as MemberRequest[];
}

export async function createMemberRequest(teamId: string, kind: MemberRequestKind, day: string, dayTo: string | null, note: string) {
  check(await supabase.rpc("create_member_request", { p_team: teamId, p_kind: kind, p_day: day, p_day_to: dayTo || null, p_note: note.trim() || null }));
}
export async function answerMemberRequest(id: string, accept: boolean, answer: string) {
  check(await supabase.rpc("answer_member_request", { p_id: id, p_accept: accept, p_answer: answer.trim() || null }));
}
export async function revokeMemberRequest(id: string, answer: string) {
  check(await supabase.rpc("revoke_member_request", { p_id: id, p_answer: answer.trim() || null }));
}
export async function cancelMemberRequest(id: string) {
  check(await supabase.rpc("cancel_member_request", { p_id: id }));
}

// ---------- versioni pubblicate ----------

const VERSION = "id, plan_id, team_id, version, snapshot, published_at";

/** Le ultime due versioni di un piano: quella in vigore e la precedente, per il confronto. */
export async function lastVersions(planId: string): Promise<PlanVersion[]> {
  return check(await supabase.from("plan_versions").select(VERSION).eq("plan_id", planId).order("version", { ascending: false }).limit(2)) as PlanVersion[];
}

export interface VersionInfo { id: string; plan_id: string; version: number; published_at: string; name: string; note: string | null }

/** Tutte le pubblicazioni di un team, senza il contenuto (che pesa). */
export async function listPublications(teamId: string): Promise<VersionInfo[]> {
  return check(await supabase.from("plan_versions").select("id, plan_id, version, published_at, name:snapshot->plan->>name, note:snapshot->>note")
    .eq("team_id", teamId).order("published_at", { ascending: false })) as VersionInfo[];
}

/** Storico: l'ultima versione di ogni piano, compresi quelli archiviati. */
export async function historyVersions(teamId: string): Promise<{ log: VersionInfo[]; latest: PlanVersion[] }> {
  const log = await listPublications(teamId);
  const top = new Map<string, VersionInfo>();
  for (const v of log) if ((top.get(v.plan_id)?.version ?? 0) < v.version) top.set(v.plan_id, v);
  const ids = [...top.values()].map((v) => v.id);
  const latest: PlanVersion[] = [];
  for (let i = 0; i < ids.length; i += 50) latest.push(...check(await supabase.from("plan_versions").select(VERSION).in("id", ids.slice(i, i + 50))) as PlanVersion[]);
  return { log, latest };
}

/** Ultima versione di ogni piano attivo (non archiviato) nei team indicati. */
export async function latestVersions(teamIds: string[]): Promise<PlanVersion[]> {
  if (teamIds.length === 0) return [];
  return check(await supabase.rpc("latest_versions", { p_teams: teamIds })) as PlanVersion[];
}

// ---------- accessi ----------

export async function listMemberships(teamId: string): Promise<{ id: string; user_id: string | null; role: string; person_id: string | null }[]> {
  return check(
    await supabase.from("team_memberships").select("id, user_id, role, person_id").eq("team_id", teamId).is("deleted_at", null),
  ) as { id: string; user_id: string | null; role: string; person_id: string | null }[];
}

export async function setMembershipRole(id: string, role: string) {
  check(await supabase.from("team_memberships").update({ role }).eq("id", id));
}

export async function removeMembership(id: string) {
  check(await supabase.from("team_memberships").update({ deleted_at: new Date().toISOString() }).eq("id", id));
}

export async function listProfiles(userIds: string[]): Promise<{ user_id: string; email: string; display_name: string }[]> {
  if (userIds.length === 0) return [];
  return check(await supabase.from("profiles").select("user_id, email, display_name").in("user_id", userIds)) as { user_id: string; email: string; display_name: string }[];
}

// ---------- inviti ----------
export async function inviteAccount(teamId: string, email: string, role: string, personId: string | null) {
  check(await supabase.rpc("invite_account", { p_team: teamId, p_email: email, p_role: role, p_person: personId }));
}
/** Inviti in attesa di risposta e rifiutati, non ancora scaduti. */
export async function listInvites(teamId: string): Promise<TeamInvite[]> {
  return check(await supabase.from("invites").select("id, email, role, person_id, created_at, expires_at, declined_at")
    .eq("team_id", teamId).not("email", "is", null).is("used_at", null).is("revoked_at", null)
    .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false })) as TeamInvite[];
}
export async function withdrawInvite(id: string) {
  check(await supabase.rpc("withdraw_invite", { p_id: id }));
}
export async function myInvites(): Promise<MyInvite[]> {
  return check(await supabase.rpc("my_invites")) as MyInvite[];
}
export async function answerInvite(id: string, accept: boolean): Promise<string | null> {
  return check(await supabase.rpc("answer_invite", { p_id: id, p_accept: accept })) as string | null;
}
