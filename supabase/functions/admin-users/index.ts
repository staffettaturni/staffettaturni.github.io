// Gestione degli account (serve la chiave di servizio, quindi sta qui e non nel sito).
// - superamministratore con secondo fattore: tutto;
// - planner con secondo fattore: crea e reimposta solo gli account dei membri dei suoi team.
import { createClient } from "npm:@supabase/supabase-js@2";

const DOMAIN = "utenti.staffetta.invalid"; // indirizzo interno: nessuna mail parte mai
const ORIGINS = ["https://fceraolo.github.io", "http://localhost:5173"];

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;

function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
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

async function caller(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) throw new Fail("Serve l'accesso", 401);
  const { data, error } = await admin.auth.getUser(jwt); // verifica la firma lato server
  if (error || !data.user) throw new Fail("Sessione non valida", 401);
  const aal2 = claims(jwt).aal === "aal2";
  const { data: prof } = await admin.from("profiles").select("*").eq("user_id", data.user.id).maybeSingle();
  if (!prof || prof.disabled_at) throw new Fail("Account non attivo", 403);
  if (!aal2) throw new Fail("Serve il secondo fattore", 403);
  return { id: data.user.id, prof };
}

async function plannerOf(userId: string, teamId: string) {
  const { data } = await admin.from("team_memberships").select("id").eq("team_id", teamId).eq("user_id", userId)
    .eq("role", "planner").is("deleted_at", null).maybeSingle();
  return !!data;
}

async function createAccount(username: string, displayName: string, by: string, flags: { can_create_teams?: boolean } = {}) {
  username = (username ?? "").trim().toLowerCase();
  if (!USERNAME.test(username)) throw new Fail("Nome utente: 3-30 caratteri tra lettere minuscole, numeri, punto, trattino");
  if (!displayName?.trim()) throw new Fail("Manca il nome");
  const { data: exists } = await admin.from("profiles").select("user_id").eq("username", username).maybeSingle();
  if (exists) throw new Fail("Nome utente già usato");
  const password = tempPassword();
  const { data, error } = await admin.auth.admin.createUser({ email: `${username}@${DOMAIN}`, password, email_confirm: true });
  if (error || !data.user) throw new Fail(error?.message ?? "Creazione non riuscita");
  const { error: e2 } = await admin.from("profiles").insert({
    user_id: data.user.id, username, display_name: displayName.trim(), can_create_teams: !!flags.can_create_teams,
    must_change_password: true, created_by: by,
  });
  if (e2) { await admin.auth.admin.deleteUser(data.user.id); throw new Fail(e2.message); }
  return { user_id: data.user.id, username, password };
}

async function resetPassword(userId: string) {
  const password = tempPassword();
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) throw new Fail(error.message);
  await admin.from("profiles").update({ must_change_password: true }).eq("user_id", userId);
  await admin.auth.admin.signOut(userId).catch(() => undefined);
  return { password };
}

async function resetMfa(userId: string) {
  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Fail(error.message);
  for (const f of data.factors) await admin.auth.admin.mfa.deleteFactor({ userId, id: f.id });
  return { removed: data.factors.length };
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  try {
    const me = await caller(req);
    const body = await req.json();
    const sa = me.prof.is_superadmin;

    switch (body.action) {
      // ---------- superamministratore ----------
      case "list": {
        if (!sa) throw new Fail("Solo il superamministratore", 403);
        const { data: profs } = await admin.from("profiles").select("*").order("username");
        const { data: au } = await admin.auth.admin.listUsers({ perPage: 1000 });
        const byId = new Map(au.users.map((u) => [u.id, u]));
        return reply((profs ?? []).map((p) => {
          const u = byId.get(p.user_id);
          return { ...p, last_sign_in_at: u?.last_sign_in_at ?? null, has_mfa: !!u?.factors?.some((f) => f.status === "verified") };
        }));
      }
      case "create": {
        if (!sa) throw new Fail("Solo il superamministratore", 403);
        return reply(await createAccount(body.username, body.display_name, me.id, { can_create_teams: !!body.can_create_teams }));
      }
      case "set": {
        if (!sa) throw new Fail("Solo il superamministratore", 403);
        if (body.user_id === me.id) throw new Fail("Non puoi cambiare i tuoi permessi");
        const patch: Record<string, unknown> = {};
        if (typeof body.can_create_teams === "boolean") patch.can_create_teams = body.can_create_teams;
        if (typeof body.display_name === "string" && body.display_name.trim()) patch.display_name = body.display_name.trim();
        if (typeof body.disabled === "boolean") {
          patch.disabled_at = body.disabled ? new Date().toISOString() : null;
          await admin.auth.admin.updateUserById(body.user_id, { ban_duration: body.disabled ? "876000h" : "none" });
          if (body.disabled) await admin.auth.admin.signOut(body.user_id).catch(() => undefined);
        }
        const { error } = await admin.from("profiles").update(patch).eq("user_id", body.user_id);
        if (error) throw new Fail(error.message);
        return reply({ ok: true });
      }
      case "reset_password": {
        if (!sa) await checkMemberOfMyTeam(me.id, body.user_id);
        return reply(await resetPassword(body.user_id));
      }
      case "reset_mfa": {
        if (!sa) throw new Fail("Solo il superamministratore", 403);
        return reply(await resetMfa(body.user_id));
      }

      // ---------- planner: account per i membri del proprio team ----------
      case "create_member": {
        if (!sa && !(await plannerOf(me.id, body.team_id))) throw new Fail("Non sei planner di questo team", 403);
        const { data: person } = await admin.from("people").select("id, team_id, user_id, first_name, last_name")
          .eq("id", body.person_id).is("deleted_at", null).maybeSingle();
        if (!person || person.team_id !== body.team_id) throw new Fail("Persona non del team");
        if (person.user_id) throw new Fail("Questa persona ha già un account");
        const acc = await createAccount(body.username, [person.first_name, person.last_name].filter(Boolean).join(" "), me.id);
        await admin.from("people").update({ user_id: acc.user_id }).eq("id", person.id);
        await admin.from("team_memberships").insert({ team_id: body.team_id, user_id: acc.user_id, role: "member", person_id: person.id, created_by: me.id });
        return reply(acc);
      }
      case "add_existing": {
        // aggiunge al team un account che esiste già (per nome utente)
        if (!sa && !(await plannerOf(me.id, body.team_id))) throw new Fail("Non sei planner di questo team", 403);
        const { data: p } = await admin.from("profiles").select("user_id").eq("username", String(body.username ?? "").trim().toLowerCase()).maybeSingle();
        if (!p) throw new Fail("Nome utente inesistente");
        const { data: m } = await admin.from("team_memberships").select("id").eq("team_id", body.team_id).eq("user_id", p.user_id).is("deleted_at", null).maybeSingle();
        if (m) throw new Fail("È già nel team");
        const role = body.role === "planner" ? "planner" : "member";
        await admin.from("team_memberships").insert({ team_id: body.team_id, user_id: p.user_id, role, person_id: body.person_id ?? null, created_by: me.id });
        if (body.person_id) await admin.from("people").update({ user_id: p.user_id }).eq("id", body.person_id).eq("team_id", body.team_id).is("user_id", null);
        return reply({ ok: true });
      }
      default:
        throw new Fail("Azione sconosciuta");
    }
  } catch (e) {
    const status = e instanceof Fail ? e.status : 500;
    return reply({ error: e instanceof Error ? e.message : String(e) }, status);
  }
});

// Un planner può reimpostare la password solo a chi è semplice membro di un suo team.
async function checkMemberOfMyTeam(me: string, target: string) {
  const { data: prof } = await admin.from("profiles").select("is_superadmin, can_create_teams").eq("user_id", target).maybeSingle();
  if (!prof || prof.is_superadmin || prof.can_create_teams) throw new Fail("Non autorizzato", 403);
  const { data: theirs } = await admin.from("team_memberships").select("team_id, role").eq("user_id", target).is("deleted_at", null);
  if ((theirs ?? []).some((m) => m.role === "planner")) throw new Fail("Non autorizzato", 403);
  for (const m of theirs ?? []) if (await plannerOf(me, m.team_id)) return;
  throw new Fail("Non autorizzato", 403);
}
