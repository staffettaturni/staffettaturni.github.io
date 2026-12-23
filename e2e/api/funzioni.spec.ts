import { expect, test } from "@playwright/test";
import { aggiungiMembro, anonimo, creaTeam, creaUtente, funzione, PASSWORD, sigla, sql, stack } from "../aiuto";

const appartenenza = async (team: string, u: string) => (await sql<{ role: string; person_id: string | null }>("select role, person_id from public.team_memberships where team_id = $1 and user_id = $2 and deleted_at is null", [team, u]))[0];
const persona = async (id: string) => (await sql<{ user_id: string | null }>("select user_id from public.people where id = $1", [id]))[0];

test.describe("funzione admin-users: chi può fare cosa", () => {
  test("senza accesso, senza secondo fattore o da membro non si amministra", async () => {
    expect((await funzione(null, { action: "list" })).status).toBe(401);
    const senzaCodice = await creaUtente({ admin: true, mfa: false });
    expect(await funzione(senzaCodice, { action: "list" })).toMatchObject({ status: 403, body: { error: "Serve il secondo fattore" } });
    const planner = await creaUtente({ planner: true });
    for (const action of ["list", "team_people", "create", "set", "set_team", "delete_preview", "delete", "set_membership", "reset_mfa"])
      expect((await funzione(planner, { action, user_id: planner.id })).status, action).toBe(403);
  });

  test("il planner crea l'accesso solo per le persone dei suoi team", async () => {
    const [a, b] = await Promise.all([creaUtente({ planner: true }), creaUtente({ planner: true })]);
    const ta = await creaTeam(a), tb = await creaTeam(b);
    expect((await funzione(a, { action: "create_member", team_id: tb.id, person_id: tb.persone[0].id, email: `x-${sigla()}@prova.invalid` })).status).toBe(403);
    expect((await funzione(a, { action: "create_member", team_id: ta.id, person_id: tb.persone[0].id, email: `x-${sigla()}@prova.invalid` })).body.error).toBe("Persona non del team");
    const email = `nuovo-${sigla()}@prova.invalid`;
    const r = await funzione(a, { action: "create_member", team_id: ta.id, person_id: ta.persone[0].id, email: email.toUpperCase() });
    expect(r.status).toBe(200);
    const { data, error } = await anonimo().auth.signInWithPassword({ email, password: String(r.body.password) });
    expect(error).toBeNull();
    expect(await appartenenza(ta.id, data.user!.id)).toEqual({ role: "member", person_id: ta.persone[0].id });
    expect((await funzione(a, { action: "create_member", team_id: ta.id, person_id: ta.persone[1].id, email })).body.error).toBe("Questa mail ha già un account");
  });

  test("password reimpostata: vecchia inutile, sessioni chiuse, da cambiare al primo accesso", async () => {
    const a = await creaUtente({ planner: true }), m = await creaUtente();
    const t = await creaTeam(a); await aggiungiMembro(t, m, t.persone[0].id);
    await sql("update public.profiles set created_by = $1 where user_id = $2", [a.id, m.id]);
    const r = await funzione(a, { action: "reset_password", user_id: m.id });
    expect(r.status).toBe(200);
    expect((await anonimo().auth.signInWithPassword({ email: m.email, password: PASSWORD })).error).not.toBeNull();
    expect((await m.api.auth.refreshSession()).error).not.toBeNull();
    expect((await sql("select must_change_password from public.profiles where user_id = $1", [m.id]))[0]).toEqual({ must_change_password: true });
  });

  test("il planner non reimposta la password a chi è anche in un team altrui, a un planner o a un amministratore", async () => {
    const [a, b, m, sa] = await Promise.all([creaUtente({ planner: true }), creaUtente({ planner: true }), creaUtente(), creaUtente({ admin: true })]);
    const ta = await creaTeam(a), tb = await creaTeam(b);
    await aggiungiMembro(ta, m); await aggiungiMembro(tb, m); await aggiungiMembro(ta, b); await aggiungiMembro(ta, sa);
    for (const u of [m, b, sa]) expect((await funzione(a, { action: "reset_password", user_id: u.id })).status).toBe(403);
  });

  test("un account entrato con un invito non diventa prendibile dal planner", async () => {
    const a = await creaUtente({ planner: true }), libero = await creaUtente({ nome: "Senza Team" });
    const t = await creaTeam(a);
    expect((await funzione(a, { action: "add_existing", team_id: t.id, email: libero.email, role: "member" })).status).toBe(400); // tolta: aggiungeva senza consenso
    await a.api.rpc("invite_account", { p_team: t.id, p_email: libero.email });
    const { data } = await libero.api.rpc("my_invites");
    expect((await libero.api.rpc("answer_invite", { p_id: data![0].id, p_accept: true })).error).toBeNull();
    expect((await funzione(a, { action: "reset_password", user_id: libero.id })).status).toBe(403);
  });
});

test.describe("funzione admin-users: amministratore", () => {
  test("cambiare titolare non scollega la persona dal suo account", async () => {
    const [sa, a, b] = await Promise.all([creaUtente({ admin: true }), creaUtente({ planner: true }), creaUtente({ planner: true })]);
    const t = await creaTeam(a); await aggiungiMembro(t, b, t.persone[1].id, "planner");
    expect((await funzione(sa, { action: "set_team", team_id: t.id, owner_id: b.id })).status).toBe(200);
    expect(await appartenenza(t.id, b.id)).toEqual({ role: "planner", person_id: t.persone[1].id });
  });

  test("tolto dal team, la persona torna senza account e se ne può creare un altro", async () => {
    const [sa, a, m] = await Promise.all([creaUtente({ admin: true }), creaUtente({ planner: true }), creaUtente()]);
    const t = await creaTeam(a); await aggiungiMembro(t, m, t.persone[0].id);
    await funzione(sa, { action: "set_membership", team_id: t.id, user_id: m.id, role: null });
    expect(await appartenenza(t.id, m.id)).toBeUndefined();
    expect(await persona(t.persone[0].id)).toEqual({ user_id: null });
    expect((await funzione(a, { action: "create_member", team_id: t.id, person_id: t.persone[0].id, email: `n-${sigla()}@prova.invalid` })).status).toBe(200);
  });

  test("crea, limita, disabilita e riattiva un planner", async () => {
    const sa = await creaUtente({ admin: true }), email = `p-${sigla()}@prova.invalid`;
    const r = await funzione(sa, { action: "create", email, display_name: "Paola", can_create_teams: true, max_teams: 1, max_people: 2, categories: ["farmacia"] });
    expect(r.status).toBe(200);
    const id = String(r.body.user_id);
    expect((await sql("select max_teams, max_people, categories, can_create_teams, is_superadmin from public.profiles where user_id = $1", [id]))[0])
      .toEqual({ max_teams: 1, max_people: 2, categories: ["farmacia"], can_create_teams: true, is_superadmin: false });
    await funzione(sa, { action: "set", user_id: id, disabled: true });
    expect((await anonimo().auth.signInWithPassword({ email, password: String(r.body.password) })).error?.message).toMatch(/banned/i);
    await funzione(sa, { action: "set", user_id: id, disabled: false });
    expect((await anonimo().auth.signInWithPassword({ email, password: String(r.body.password) })).error).toBeNull();
  });

  test("dati non validi: messaggio chiaro, niente account a metà né dettagli del database", async () => {
    const sa = await creaUtente({ admin: true }), email = `q-${sigla()}@prova.invalid`;
    expect((await funzione(sa, { action: "create", email, display_name: "Q", can_create_teams: true, max_teams: 9999, max_people: 1 })).status).toBe(400);
    expect(await sql("select 1 from auth.users where email = $1", [email])).toHaveLength(0);
    for (const body of [{ action: "set", user_id: "non-un-id", display_name: "x" }, { action: "team_people", team_id: "x'" }, { action: "create", email, display_name: "n".repeat(500) }, { action: "boh" }]) {
      const r = await funzione(sa, body);
      expect(r.body.error ?? "", JSON.stringify(body)).not.toMatch(/uuid|syntax|constraint|relation|violates|column/i);
      expect(r.status).toBeGreaterThanOrEqual(400);
    }
    expect(await sql("select 1 from auth.users where email = $1", [email])).toHaveLength(0);
  });

  test("non può togliersi i permessi, sospendersi o eliminarsi", async () => {
    const sa = await creaUtente({ admin: true });
    for (const b of [{ action: "set", is_superadmin: false }, { action: "set", disabled: true }, { action: "delete", confirm: sa.email }])
      expect((await funzione(sa, { ...b, user_id: sa.id })).status).toBe(400);
  });

  test("elimina per sempre: vuole la mail scritta giusta e porta via calendari e membri", async () => {
    const [sa, a, m] = await Promise.all([creaUtente({ admin: true }), creaUtente({ planner: true }), creaUtente()]);
    const t = await creaTeam(a); await aggiungiMembro(t, m, t.persone[0].id);
    const p = await funzione(sa, { action: "delete_preview", user_id: a.id });
    expect(p.body).toMatchObject({ teams: [t.nome], plans: 0 });
    expect((await funzione(sa, { action: "delete", user_id: a.id, confirm: "altra@prova.invalid" })).status).toBe(400);
    expect((await funzione(sa, { action: "delete", user_id: a.id, confirm: a.email })).status).toBe(200);
    expect(await sql("select 1 from auth.users where id = any($1)", [[a.id, m.id]])).toHaveLength(0);
    expect(await sql("select 1 from public.teams where id = $1", [t.id])).toHaveLength(0);
    // nemmeno il registro delle modifiche ricorda chi era
    expect(await sql("select table_name from public.audit_log where coalesce(old_row::text, '') || coalesce(new_row::text, '') ~ $1", [`${a.email}|${m.email}|${t.nome}`])).toEqual([]);
  });

  test("si elimina anche un planner che ha deciso richieste in un team altrui", async () => {
    const [sa, a, b, m] = await Promise.all([creaUtente({ admin: true }), creaUtente({ planner: true }), creaUtente({ planner: true }), creaUtente()]);
    const t = await creaTeam(a); await aggiungiMembro(t, m, t.persone[0].id); await aggiungiMembro(t, b, undefined, "planner");
    const { data: q } = await m.api.rpc("create_member_request", { p_team: t.id, p_kind: "off", p_day: "2031-03-04" });
    expect((await b.api.rpc("answer_member_request", { p_id: q, p_accept: true })).error).toBeNull();
    expect(await funzione(sa, { action: "delete", user_id: b.id, confirm: b.email })).toMatchObject({ status: 200 });
    expect((await sql("select status from public.member_requests where id = $1", [q]))[0]).toEqual({ status: "accettata" });
  });
});

test.describe("modulo contatti", () => {
  test.describe.configure({ mode: "serial" });
  const invia = (email: string, message = "Siamo in dieci, vorrei provare", extra = {}, ip = "") => fetch(`${stack.url}/functions/v1/contact`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${stack.anon}`, apikey: stack.anon, ...(ip ? { "x-forwarded-for": ip } : {}) }, body: JSON.stringify({ email, message, ...extra }) });

  test("salva la richiesta, scarta quelle sbagliate e i robot, frena gli abusi", async () => {
    await sql("delete from public.contact_requests");
    const email = `c-${sigla()}@prova.example`;
    expect((await invia(email)).status).toBe(200);
    expect(await sql("select email, message from public.contact_requests where email = $1", [email])).toEqual([{ email, message: "Siamo in dieci, vorrei provare" }]);
    expect((await invia("non una mail")).status).toBe(400);
    expect((await invia(email, "ehi")).status).toBe(400);
    expect((await invia(email, "x".repeat(2001))).status).toBe(400);
    const robot = `r-${sigla()}@prova.example`;
    expect((await invia(robot, undefined, { website: "http://spam" })).status).toBe(200);
    expect(await sql("select 1 from public.contact_requests where email = $1", [robot])).toHaveLength(0);
    await invia(email); await invia(email);
    expect((await invia(email)).status).toBe(429);
  });

  test("solo l'amministratore legge le richieste; solo il sito vero può chiamare dal browser", async () => {
    const [sa, p] = await Promise.all([creaUtente({ admin: true }), creaUtente({ planner: true })]);
    await sql("insert into public.contact_requests(email, message) values ($1, 'una prova qualsiasi')", [`v-${sigla()}@prova.example`]);
    expect((await sa.api.from("contact_requests").select("id")).data!.length).toBeGreaterThan(0);
    expect((await p.api.from("contact_requests").select("id")).data).toEqual([]);
    expect((await anonimo().from("contact_requests").select("id")).error).not.toBeNull();
    for (const f of ["contact", "admin-users"]) {
      const r = await fetch(`${stack.url}/functions/v1/${f}`, { method: "OPTIONS", headers: { origin: "https://sito-cattivo.example" } });
      expect(r.headers.get("access-control-allow-origin")).toBe("https://staffettaturni.github.io");
    }
  });
});
