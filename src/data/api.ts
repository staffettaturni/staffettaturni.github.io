// Unico punto di accesso ai dati: i componenti non usano Supabase direttamente.
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./client";
import type { AppNotification, Assignment, MemberRequest, MemberRequestKind, Person, Plan, PlanRequest, PlanVersion, Service, ShiftType, Snapshot, Team } from "@/types";

export type { Session };



function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(traduci(res.error.message));
  return res.data;
}

function traduci(msg: string): string {
  if (/rate limit/i.test(msg)) return "Troppe richieste ravvicinate: riprova tra qualche minuto.";
  if (/token has expired or is invalid|otp/i.test(msg)) return "Codice non valido o scaduto.";
  if (/assignments_cella_unica/.test(msg)) return "Quella casella è già occupata: ricarica la pagina.";
  return msg;
}

// ---------- accesso ----------

export interface Profile {
  user_id: string; email: string; display_name: string; is_superadmin: boolean; can_create_teams: boolean;
  must_change_password: boolean; disabled: boolean; plans_somewhere: boolean; needs_mfa: boolean;
  categories: string[] | null; // categorie di calendario che può creare (null = tutte)
}

export const auth = {
  async session(): Promise<Session | null> {
    return (await supabase.auth.getSession()).data.session;
  },
  onChange(cb: (s: Session | null) => void) {
    const { data } = supabase.auth.onAuthStateChange((_e, s) => cb(s));
    return () => data.subscription.unsubscribe();
  },
  async signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) throw new Error(/invalid login credentials/i.test(error.message) ? "Mail o password sbagliate." : /banned/i.test(error.message) ? "Il tuo accesso è stato disabilitato. Contatta l'amministratore per ulteriori spiegazioni." : traduci(error.message));
  },
  async profile(): Promise<Profile | null> {
    return check(await supabase.rpc("my_profile")) as Profile | null;
  },
  async aal(): Promise<{ current: string | null; next: string | null }> {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw new Error(error.message);
    return { current: data.currentLevel, next: data.nextLevel };
  },
  async factors() {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) throw new Error(error.message);
    return data.totp;
  },
  async enrollTotp(): Promise<{ id: string; qr: string; secret: string }> {
    // toglie eventuali tentativi lasciati a metà
    const { data: all } = await supabase.auth.mfa.listFactors();
    for (const f of all?.all ?? []) if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Staffetta ${new Date().toISOString().slice(0, 10)}` });
    if (error) throw new Error(error.message);
    return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
  },
  async verifyTotp(factorId: string, code: string) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (error) throw new Error(/invalid|expired/i.test(error.message) ? "Codice sbagliato o scaduto: usa quello che vedi adesso nell'app." : error.message);
  },
  async changePassword(password: string) {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(/should be different/i.test(error.message) ? "La nuova password deve essere diversa da quella provvisoria." : /at least/i.test(error.message) ? "Almeno 12 caratteri." : error.message);
    check(await supabase.rpc("password_changed"));
  },
  async signOut() {
    await supabase.auth.signOut();
  },
  async deleteAccount() {
    check(await supabase.rpc("delete_my_account"));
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
  if (error) {
    let msg = error.message;
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* niente */ }
    throw new Error(msg);
  }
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
  if (error) {
    let msg = "Invio non riuscito, riprova.";
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* niente */ }
    throw new Error(msg);
  }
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

export async function createTeam(name: string, preset: string): Promise<string> {
  return check(await supabase.rpc("create_team_checked", { p_name: name, p_preset: preset })) as string;
}

export async function renameTeam(id: string, name: string) {
  check(await supabase.from("teams").update({ name }).eq("id", id));
}

export async function saveTeamSettings(id: string, v: { category?: Team["category"]; settings?: Team["settings"] }) {
  check(await supabase.from("teams").update(v).eq("id", id));
}

export async function archiveTeam(id: string) {
  check(await supabase.from("teams").update({ deleted_at: new Date().toISOString() }).eq("id", id));
}

// ---------- persone, turni, servizi ----------

export async function listPeople(teamId: string): Promise<Person[]> {
  const rows = check(
    await supabase.from("people").select("id, team_id, first_name, last_name, user_id, sort_order, deleted_at, contract, excluded_shift_types, weekly_hours")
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

/**
 * Scrive un gruppo di caselle: per ognuna la vecchia assegnazione diventa
 * cancellata (logicamente) e la nuova viene inserita. shift_type_id null = svuota.
 */
/** Una casella (persona e giorno) diventa esattamente l'elenco di turni dato; elenco vuoto = svuota. */
export interface CellWrite { person_id: string; day: string; shift_type_ids: string[]; service_id?: string | null; third?: { shift_type_id: string; note: string } | null }

export async function setCells(plan: Plan, cells: CellWrite[], current: Assignment[]) {
  if (cells.length === 0) return;
  const byCell = new Map<string, Assignment[]>();
  for (const a of current) byCell.set(`${a.person_id}|${a.day}`, [...(byCell.get(`${a.person_id}|${a.day}`) ?? []), a]);
  const toRemove: string[] = [];
  const toInsert: object[] = [];
  for (const c of cells) {
    const old = byCell.get(`${c.person_id}|${c.day}`) ?? [];
    const want = [...new Set(c.shift_type_ids)];
    for (const a of old) {
      const isThird = c.third?.shift_type_id === a.shift_type_id;
      const keep = want.includes(a.shift_type_id) && (c.service_id === undefined || (a.service_id ?? null) === (c.service_id ?? null))
        && (c.third === undefined || !!a.extra_turn === isThird);
      if (!keep && a.id) toRemove.push(a.id);
    }
    for (const id of want) {
      const isThird = c.third?.shift_type_id === id;
      const exists = old.some((a) => a.shift_type_id === id && (c.service_id === undefined || (a.service_id ?? null) === (c.service_id ?? null))
        && (c.third === undefined || !!a.extra_turn === isThird));
      if (!exists) toInsert.push({ plan_id: plan.id, team_id: plan.team_id, person_id: c.person_id, day: c.day, shift_type_id: id, service_id: c.service_id ?? null,
        extra_turn: isThird, note: isThird ? c.third!.note.slice(0, 200) : null });
    }
  }
  const now = new Date().toISOString();
  for (let i = 0; i < toRemove.length; i += 200) {
    check(await supabase.from("assignments").update({ deleted_at: now }).in("id", toRemove.slice(i, i + 200)));
  }
  for (let i = 0; i < toInsert.length; i += 500) {
    check(await supabase.from("assignments").insert(toInsert.slice(i, i + 500)));
  }
}

/** Farmacia: ogni casella diventa un turno a orario libero (uno o due blocchi), la reperibilità, il riposo o le ferie. */
export interface FarmaciaWrite { person_id: string; day: string; blocks: [number, number][]; onCall: boolean; kind: "turno" | "off" | "ferie" | "" }
export interface FarmaciaTypes { turno?: string; reperibile?: string; off?: string; ferie?: string }

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export async function setFarmaciaCells(plan: Plan, cells: FarmaciaWrite[], current: Assignment[], ids: FarmaciaTypes) {
  const byCell = new Map<string, Assignment[]>();
  for (const a of current) byCell.set(`${a.person_id}|${a.day}`, [...(byCell.get(`${a.person_id}|${a.day}`) ?? []), a]);
  const toRemove: string[] = [];
  const toInsert: object[] = [];
  const sigOld = (a: Assignment) => `${a.shift_type_id}|${(a.start_time ?? "").slice(0, 5)}|${(a.end_time ?? "").slice(0, 5)}|${(a.start_time2 ?? "").slice(0, 5)}|${(a.end_time2 ?? "").slice(0, 5)}`;
  for (const c of cells) {
    const want: { type: string; b: [number, number][] }[] = [];
    if (c.blocks.length > 0 && ids.turno) want.push({ type: ids.turno, b: c.blocks.slice(0, 2) });
    else if (c.kind === "ferie" && ids.ferie) want.push({ type: ids.ferie, b: [] });
    else if (c.kind === "off" && ids.off) want.push({ type: ids.off, b: [] });
    if (c.onCall && ids.reperibile) want.push({ type: ids.reperibile, b: [] });
    const rows = want.map((w) => ({
      plan_id: plan.id, team_id: plan.team_id, person_id: c.person_id, day: c.day, shift_type_id: w.type, service_id: null, extra_turn: false, note: null,
      start_time: w.b[0] ? hhmm(w.b[0][0]) : null, end_time: w.b[0] ? hhmm(w.b[0][1]) : null,
      start_time2: w.b[1] ? hhmm(w.b[1][0]) : null, end_time2: w.b[1] ? hhmm(w.b[1][1]) : null,
    }));
    const old = byCell.get(`${c.person_id}|${c.day}`) ?? [];
    const a = old.map(sigOld).sort().join(",");
    const b = rows.map((r) => `${r.shift_type_id}|${r.start_time ?? ""}|${r.end_time ?? ""}|${r.start_time2 ?? ""}|${r.end_time2 ?? ""}`).sort().join(",");
    if (a === b) continue;
    for (const o of old) if (o.id) toRemove.push(o.id);
    toInsert.push(...rows);
  }
  const now = new Date().toISOString();
  for (let i = 0; i < toRemove.length; i += 200) check(await supabase.from("assignments").update({ deleted_at: now }).in("id", toRemove.slice(i, i + 200)));
  for (let i = 0; i < toInsert.length; i += 500) check(await supabase.from("assignments").insert(toInsert.slice(i, i + 500)));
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

export async function listVersions(teamId: string, planId?: string): Promise<PlanVersion[]> {
  let q = supabase.from("plan_versions").select("id, plan_id, team_id, version, snapshot, published_at").eq("team_id", teamId);
  if (planId) q = q.eq("plan_id", planId);
  return check(await q.order("version", { ascending: false })) as PlanVersion[];
}

/** Ultima versione di ogni piano nei team indicati. */
export async function latestVersions(teamIds: string[]): Promise<PlanVersion[]> {
  if (teamIds.length === 0) return [];
  const rows = check(
    await supabase.from("plan_versions").select("id, plan_id, team_id, version, snapshot, published_at")
      .in("team_id", teamIds).order("version", { ascending: false }),
  ) as PlanVersion[];
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.plan_id) ? false : (seen.add(r.plan_id), true)));
}

// ---------- link e inviti ----------

export interface ShareLink { id: string; plan_id: string; token: string; created_at: string; revoked_at: string | null }

export async function listShareLinks(planId: string): Promise<ShareLink[]> {
  return check(
    await supabase.from("share_links").select("id, plan_id, token, created_at, revoked_at").eq("plan_id", planId).order("created_at", { ascending: false }),
  ) as ShareLink[];
}

export async function createShareLink(planId: string): Promise<string> {
  return check(await supabase.rpc("create_share_link", { p_plan: planId })) as string;
}

export async function revokeShareLink(id: string) {
  check(await supabase.rpc("revoke_share_link", { p_link: id }));
}

export async function getSharedPlan(token: string): Promise<Snapshot | null> {
  return check(await supabase.rpc("get_shared_plan", { p_token: token })) as Snapshot | null;
}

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
