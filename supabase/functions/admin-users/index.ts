// Gestione degli account (serve la chiave di servizio, quindi sta qui e non nel sito).
// Si entra con mail e password; nessuna mail parte da Supabase (account creati già confermati).
// - superamministratore con secondo fattore: tutto, su tutti gli utenti e tutti i team;
// - planner con secondo fattore: crea e reimposta solo gli account dei membri dei suoi team.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINS = ["https://staffettaturni.github.io", "http://localhost:5173"];
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const CATEGORIES = ["generico", "hotel_ristoranti", "ricevimento", "ristorazione", "farmacia"];
// null = tutte le categorie; altrimenti solo quelle indicate
function cleanCategories(v: unknown): string[] | null {
  if (v === null) return null;
  if (!Array.isArray(v) || v.some((x) => !CATEGORIES.includes(x))) throw new Fail("Categoria non valida");
  return [...new Set(v as string[])];
}

class Fail extends Error {
  constructor(msg: string, public status = 400) { super(msg); }
}

function tempPassword(): string {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(b, (x) => a[x % a.length]).join("").replace(/(.{4})(.{4})(.{6})/, "$1-$2-$3");
}

function claims(jwt: string): Record<string, unknown> {
  const p = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(p + "=".repeat((4 - (p.length % 4)) % 4)));
}

const cleanEmail = (e: unknown) => {
  const s = String(e ?? "").trim().toLowerCase();
  if (!EMAIL.test(s) || s.length > 254) throw new Fail("Mail non valida");
  return s;
};

async function caller(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) throw new Fail("Serve l'accesso", 401);
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data.user) throw new Fail("Sessione non valida", 401);
  const { data: prof } = await admin.from("profiles").select("*").eq("user_id", data.user.id).maybeSingle();
  if (!prof || prof.disabled_at) throw new Fail("Account non attivo", 403);
  if (claims(jwt).aal !== "aal2") throw new Fail("Serve il secondo fattore", 403);
  return { id: data.user.id as string, prof };
}

async function plannerOf(userId: string, teamId: string) {
  const { data } = await admin.from("team_memberships").select("id").eq("team_id", teamId).eq("user_id", userId)
    .eq("role", "planner").is("deleted_at", null).maybeSingle();
  return !!data;
}

async function createAccount(email: string, displayName: string, by: string, flags: { can_create_teams?: boolean; is_superadmin?: boolean } = {}) {
  email = cleanEmail(email);
  if (!String(displayName ?? "").trim()) throw new Fail("Manca il nome");
  const { data: exists } = await admin.from("profiles").select("user_id").eq("email", email).maybeSingle();
  if (exists) throw new Fail("Questa mail ha già un account");
  const password = tempPassword();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Fail(/already/i.test(error?.message ?? "") ? "Questa mail ha già un account" : error?.message ?? "Creazione non riuscita");
  const { error: e2 } = await admin.from("profiles").insert({
    user_id: data.user.id, email, display_name: String(displayName).trim(),
    can_create_teams: !!flags.can_create_teams || !!flags.is_superadmin, is_superadmin: !!flags.is_superadmin,
    must_change_password: true, created_by: by,
  });
  if (e2) { await admin.auth.admin.deleteUser(data.user.id); throw new Fail(e2.message); }
  return { user_id: data.user.id, email, password };
}

// Chiude tutte le sessioni dell'utente (signOut dell'API vuole il suo token, qui non c'è).
async function kick(userId: string) {
  const { error } = await admin.rpc("kick_user", { p_user: userId });
  if (error) throw new Fail(error.message);
}

const limit = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Fail(`Limite non valido (${min}-${max})`);
  return n;
};

async function resetPassword(userId: string) {
  const password = tempPassword();
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) throw new Fail(error.message);
  await admin.from("profiles").update({ must_change_password: true }).eq("user_id", userId);
  await kick(userId);
  return { password };
}

async function resetMfa(userId: string) {
  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Fail(error.message);
  for (const f of data.factors) await admin.auth.admin.mfa.deleteFactor({ userId, id: f.id });
  return { removed: data.factors.length };
}

async function setMembership(teamId: string, userId: string, role: string | null, personId: string | null, by: string) {
  const { data: m } = await admin.from("team_memberships").select("id, person_id").eq("team_id", teamId).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (role === null) {
    if (m) await admin.from("team_memberships").update({ deleted_at: new Date().toISOString() }).eq("id", m.id);
    return;
  }
  if (role !== "planner" && role !== "member") throw new Fail("Ruolo non valido");
  if (personId) {
    const { data: pe } = await admin.from("people").select("id").eq("id", personId).eq("team_id", teamId).is("deleted_at", null).maybeSingle();
    if (!pe) throw new Fail("Persona non del team");
  }
  if (m) {
    const patch: Record<string, unknown> = { role };
    if (personId !== undefined && personId !== m.person_id) patch.person_id = personId;
    const { error } = await admin.from("team_memberships").update(patch).eq("id", m.id);
    if (error) throw new Fail(error.message);
  } else {
    const { error } = await admin.from("team_memberships").insert({ team_id: teamId, user_id: userId, role, person_id: personId, created_by: by });
    if (error) throw new Fail(error.message);
  }
  if (personId) await admin.from("people").update({ user_id: userId }).eq("id", personId).eq("team_id", teamId).is("user_id", null);
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  try {
    const me = await caller(req);
    const body = await req.json();
    const sa = !!me.prof.is_superadmin;
    const onlySa = () => { if (!sa) throw new Fail("Solo l'amministratore", 403); };

    switch (body.action) {
      // ---------- amministratore: tutti gli utenti e tutti i team ----------
      case "list": {
        onlySa();
        const [{ data: profs }, { data: au }, { data: ms }, { data: teams }] = await Promise.all([
          admin.from("profiles").select("*").order("email"),
          admin.auth.admin.listUsers({ perPage: 1000 }),
          admin.from("team_memberships").select("id, team_id, user_id, role, person_id").is("deleted_at", null).not("user_id", "is", null),
          admin.from("teams").select("id, name, owner_id, max_people").is("deleted_at", null).order("name"),
        ]);
        const byId = new Map(au.users.map((u) => [u.id, u]));
        const mfa = new Map<string, boolean>();
        await Promise.all((profs ?? []).map(async (p) => {
          const { data } = await admin.auth.admin.mfa.listFactors({ userId: p.user_id });
          mfa.set(p.user_id, !!data?.factors?.some((f) => f.status === "verified"));
        }));
        const tName = new Map((teams ?? []).map((t) => [t.id, t.name]));
        const counts = new Map<string, number>();
        const { data: ppl } = await admin.from("people").select("team_id").is("deleted_at", null);
        for (const x of ppl ?? []) counts.set(x.team_id, (counts.get(x.team_id) ?? 0) + 1);
        return reply({
          teams: (teams ?? []).map((t) => ({ ...t, people: counts.get(t.id) ?? 0 })),
          users: (profs ?? []).map((p) => {
            const u = byId.get(p.user_id);
            return {
              ...p, last_sign_in_at: u?.last_sign_in_at ?? null,
              has_mfa: mfa.get(p.user_id) ?? false,
              memberships: (ms ?? []).filter((m) => m.user_id === p.user_id && tName.has(m.team_id))
                .map((m) => ({ team_id: m.team_id, team_name: tName.get(m.team_id), role: m.role, person_id: m.person_id })),
            };
          }),
        });
      }
      case "team_people": {
        onlySa();
        const { data } = await admin.from("people").select("id, first_name, last_name, user_id").eq("team_id", body.team_id).is("deleted_at", null).order("first_name");
        return reply(data ?? []);
      }
      case "create": {
        onlySa();
        const acc = await createAccount(body.email, body.display_name, me.id, { can_create_teams: !!body.can_create_teams, is_superadmin: !!body.is_superadmin });
        if (body.max_teams !== undefined) await admin.from("profiles").update({ max_teams: limit(body.max_teams, 0, 500), max_people: limit(body.max_people, 1, 1000) }).eq("user_id", acc.user_id);
        if (body.categories !== undefined) await admin.from("profiles").update({ categories: cleanCategories(body.categories) }).eq("user_id", acc.user_id);
        for (const m of (body.memberships ?? []) as { team_id: string; role: string }[]) await setMembership(m.team_id, acc.user_id, m.role, null, me.id);
        return reply(acc);
      }
      case "set": {
        onlySa();
        const self = body.user_id === me.id;
        const patch: Record<string, unknown> = {};
        if (typeof body.display_name === "string" && body.display_name.trim()) patch.display_name = body.display_name.trim();
        if (typeof body.email === "string") {
          const email = cleanEmail(body.email);
          const { data: other } = await admin.from("profiles").select("user_id").eq("email", email).neq("user_id", body.user_id).maybeSingle();
          if (other) throw new Fail("Questa mail ha già un account");
          const { error } = await admin.auth.admin.updateUserById(body.user_id, { email, email_confirm: true });
          if (error) throw new Fail(error.message);
          patch.email = email;
        }
        if (typeof body.can_create_teams === "boolean") { if (self) throw new Fail("Non puoi cambiare i tuoi permessi"); patch.can_create_teams = body.can_create_teams; }
        if (typeof body.is_superadmin === "boolean") { if (self) throw new Fail("Non puoi cambiare i tuoi permessi"); patch.is_superadmin = body.is_superadmin; if (body.is_superadmin) patch.can_create_teams = true; }
        if (typeof body.disabled === "boolean") {
          if (self) throw new Fail("Non puoi sospendere te stesso");
          patch.disabled_at = body.disabled ? new Date().toISOString() : null;
          await admin.auth.admin.updateUserById(body.user_id, { ban_duration: body.disabled ? "876000h" : "none" });
          if (body.disabled) await kick(body.user_id);
        }
        if (body.max_teams !== undefined) patch.max_teams = limit(body.max_teams, 0, 500);
        if (body.max_people !== undefined) patch.max_people = limit(body.max_people, 1, 1000);
        if (body.categories !== undefined) patch.categories = cleanCategories(body.categories);
        const { error } = await admin.from("profiles").update(patch).eq("user_id", body.user_id);
        if (error) throw new Fail(error.message);
        return reply({ ok: true });
      }
      case "set_team": {
        // titolare del calendario e limite di persone del singolo calendario (null = quello del titolare)
        onlySa();
        const patch: Record<string, unknown> = {};
        if (body.max_people !== undefined) patch.max_people = body.max_people === null ? null : limit(body.max_people, 1, 1000);
        if (body.owner_id !== undefined) {
          await setMembership(body.team_id, body.owner_id, "planner", null, me.id);
          patch.owner_id = body.owner_id;
        }
        const { error } = await admin.from("teams").update(patch).eq("id", body.team_id);
        if (error) throw new Fail(error.message);
        return reply({ ok: true });
      }
      case "delete_preview":
      case "delete": {
        onlySa();
        if (body.user_id === me.id) throw new Fail("Non puoi eliminare te stesso");
        const dry = body.action === "delete_preview";
        if (!dry) {
          const { data: p } = await admin.from("profiles").select("email").eq("user_id", body.user_id).maybeSingle();
          if (!p || String(body.confirm ?? "").trim().toLowerCase() !== p.email) throw new Fail("Per confermare scrivi la mail dell'account");
        }
        const { data, error } = await admin.rpc("purge_account", { p_user: body.user_id, p_dry: dry });
        if (error) throw new Fail(error.message);
        return reply(data);
      }
      case "set_membership": {
        onlySa();
        await setMembership(body.team_id, body.user_id, body.role ?? null, body.person_id ?? null, me.id);
        return reply({ ok: true });
      }
      case "reset_mfa": {
        onlySa();
        return reply(await resetMfa(body.user_id));
      }
      case "reset_password": {
        if (!sa) await checkMemberOfMyTeam(me.id, body.user_id);
        return reply(await resetPassword(body.user_id));
      }

      // ---------- planner: account per i membri del proprio team ----------
      case "create_member": {
        if (!sa && !(await plannerOf(me.id, body.team_id))) throw new Fail("Non sei planner di questo team", 403);
        const { data: person } = await admin.from("people").select("id, team_id, user_id, first_name, last_name")
          .eq("id", body.person_id).is("deleted_at", null).maybeSingle();
        if (!person || person.team_id !== body.team_id) throw new Fail("Persona non del team");
        if (person.user_id) throw new Fail("Questa persona ha già un account");
        const acc = await createAccount(body.email, [person.first_name, person.last_name].filter(Boolean).join(" "), me.id);
        await setMembership(body.team_id, acc.user_id, "member", person.id, me.id);
        return reply(acc);
      }
      case "add_existing": {
        if (!sa && !(await plannerOf(me.id, body.team_id))) throw new Fail("Non sei planner di questo team", 403);
        const { data: p } = await admin.from("profiles").select("user_id").eq("email", cleanEmail(body.email)).maybeSingle();
        if (!p) throw new Fail("Nessun account con questa mail");
        const { data: m } = await admin.from("team_memberships").select("id").eq("team_id", body.team_id).eq("user_id", p.user_id).is("deleted_at", null).maybeSingle();
        if (m) throw new Fail("È già nel team");
        await setMembership(body.team_id, p.user_id, body.role === "planner" ? "planner" : "member", body.person_id ?? null, me.id);
        return reply({ ok: true });
      }
      default:
        throw new Fail("Azione sconosciuta");
    }
  } catch (e) {
    const status = e instanceof Fail ? e.status : 500;
    if (!(e instanceof Fail)) console.error(e); // i dettagli interni restano nei log, non vanno al browser
    return reply({ error: e instanceof Fail ? e.message : "Operazione non riuscita" }, status);
  }
});

// Un planner può reimpostare la password solo a chi è semplice membro di un suo team.
async function checkMemberOfMyTeam(me: string, target: string) {
  const { data: prof } = await admin.from("profiles").select("is_superadmin, can_create_teams").eq("user_id", target).maybeSingle();
  if (!prof || prof.is_superadmin || prof.can_create_teams) throw new Fail("Non autorizzato", 403);
  const { data: theirs } = await admin.from("team_memberships").select("team_id, role").eq("user_id", target).is("deleted_at", null);
  if ((theirs ?? []).some((m) => m.role === "planner")) throw new Fail("Non autorizzato", 403);
  // la password si reimposta solo se TUTTI i team della persona sono di questo planner: altrimenti si entrerebbe nei dati di un altro team
  if ((theirs ?? []).length === 0) throw new Fail("Non autorizzato", 403);
  for (const m of theirs ?? []) if (!(await plannerOf(me, m.team_id))) throw new Fail("Non autorizzato: la persona è anche in un team che non è tuo", 403);
}
