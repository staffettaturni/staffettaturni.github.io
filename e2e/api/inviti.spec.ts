import { expect, test } from "@playwright/test";
import { creaTeam, creaUtente, sigla, sql, type Utente } from "../aiuto";

const invita = (u: Utente, team: string, email: string, altro: Record<string, unknown> = {}) => u.api.rpc("invite_account", { p_team: team, p_email: email, ...altro });
const suoi = async (u: Utente) => (await u.api.rpc("my_invites")).data as { id: string; team_name: string; role: string; person: string | null }[];
const dentro = (team: string, u: Utente) => sql<{ role: string; person_id: string | null }>("select role, person_id from public.team_memberships where team_id = $1 and user_id = $2 and deleted_at is null", [team, u.id]);

test("chi invita non capisce se la mail ha un account", async () => {
  const [p, c] = await Promise.all([creaUtente({ planner: true }), creaUtente()]), t = await creaTeam(p);
  const nessuno = `x-${sigla()}@prova.invalid`;
  const a = await invita(p, t.id, c.email), b = await invita(p, t.id, nessuno);
  expect([a.error, a.data, a.status]).toEqual([b.error, b.data, b.status]);
  const campi = "team_id, person_id, role, used_at, revoked_at, declined_at";
  const { data } = await p.api.from("invites").select(`email, ${campi}`).eq("team_id", t.id);
  const togli = (e: string) => ({ ...(data as unknown as Record<string, unknown>[]).find((x) => x.email === e), email: "" });
  expect(togli(c.email)).toEqual(togli(nessuno));
  for (const col of ["invited_user", "token", "used_by", "*"]) expect((await p.api.from("invites").select(col)).error).not.toBeNull();
  // chi si registra dopo con quella mail non trova l'invito: potrebbe averlo creato qualcun altro
  const dopo = await creaUtente();
  await sql("update public.profiles set email = $1 where user_id = $2", [nessuno, dopo.id]);
  expect(await suoi(dopo)).toEqual([]);
});

test("si entra solo accettando, col ruolo e la persona scritti nell'invito", async () => {
  const [p, u, altro] = await Promise.all([creaUtente({ planner: true }), creaUtente(), creaUtente()]), t = await creaTeam(p);
  await invita(p, t.id, u.email.toUpperCase(), { p_person: t.persone[0].id });
  expect(await dentro(t.id, u)).toEqual([]);
  const [i] = await suoi(u);
  expect(i).toMatchObject({ team_name: t.nome, role: "member", person: "Anna" });
  expect(await suoi(altro)).toEqual([]);
  for (const x of [altro, p]) expect((await x.api.rpc("answer_invite", { p_id: i.id, p_accept: true })).error).not.toBeNull();
  // due risposte insieme: ne vale una
  const r = await Promise.all([1, 2].map(() => u.api.rpc("answer_invite", { p_id: i.id, p_accept: true })));
  expect(r.filter((x) => !x.error)).toHaveLength(1);
  expect(await dentro(t.id, u)).toEqual([{ role: "member", person_id: t.persone[0].id }]);
  expect(await sql("select user_id from public.people where id = $1", [t.persone[0].id])).toEqual([{ user_id: u.id }]);
  expect((await sql<{ title: string }>("select title from public.notifications where user_id = $1", [p.id])).map((x) => x.title)).toEqual([expect.stringContaining("Invito accettato")]);
  expect((await invita(p, t.id, u.email)).error!.message).toContain("già nel team");
});

test("rifiutato, ritirato, sostituito o scaduto non vale più", async () => {
  const [p, u] = await Promise.all([creaUtente({ planner: true }), creaUtente()]), t = await creaTeam(p);
  const accetta = async (id: string) => (await u.api.rpc("answer_invite", { p_id: id, p_accept: true })).error;
  await invita(p, t.id, u.email); const [a] = await suoi(u);
  expect((await u.api.rpc("answer_invite", { p_id: a.id, p_accept: false })).error).toBeNull(); expect(await accetta(a.id)).not.toBeNull();
  await invita(p, t.id, u.email); const [b] = await suoi(u);
  await invita(p, t.id, u.email, { p_role: "planner" }); const c = await suoi(u);
  expect(c).toHaveLength(1); expect(c[0].role).toBe("planner"); expect(await accetta(b.id)).not.toBeNull();
  expect((await p.api.rpc("withdraw_invite", { p_id: c[0].id })).error).toBeNull(); expect(await accetta(c[0].id)).not.toBeNull();
  await invita(p, t.id, u.email); const [d] = await suoi(u);
  await sql("update public.invites set expires_at = now() - interval '1 minute' where id = $1", [d.id]);
  expect(await suoi(u)).toEqual([]); expect(await accetta(d.id)).not.toBeNull();
  expect(await dentro(t.id, u)).toEqual([]);
});

test("invita solo il planner del team, con dati validi e senza esagerare", async () => {
  const [p, q, m] = await Promise.all([creaUtente({ planner: true }), creaUtente({ planner: true }), creaUtente()]);
  const t = await creaTeam(p), t2 = await creaTeam(q);
  for (const x of [q, m]) expect((await invita(x, t.id, m.email)).error).not.toBeNull();
  for (const [e, v] of [["non-mail", {}], [m.email, { p_role: "admin" }], [m.email, { p_person: t2.persone[0].id }]] as const) expect((await invita(p, t.id, e, v)).error).not.toBeNull();
  await invita(p, t.id, m.email);
  const [{ id }] = await suoi(m);
  expect((await q.api.rpc("withdraw_invite", { p_id: id })).error).not.toBeNull();
  expect((await q.api.from("invites").select("id").eq("id", id)).data).toEqual([]);
  expect((await p.api.from("invites").insert({ team_id: t.id, email: m.email })).error).not.toBeNull();
  await sql("insert into public.invites(team_id, email, created_by) select $1, 'n' || g || '@prova.invalid', $2 from generate_series(1, 30) g", [t.id, p.id]);
  expect((await invita(p, t.id, m.email)).error!.message).toContain("troppi inviti");
});

test("la persona presa nel frattempo non blocca; un account disabilitato non risponde; cancellato l'account sparisce la mail", async () => {
  const [p, u, v] = await Promise.all([creaUtente({ planner: true }), creaUtente(), creaUtente()]), t = await creaTeam(p);
  await invita(p, t.id, u.email, { p_person: t.persone[0].id }); await invita(p, t.id, v.email, { p_person: t.persone[0].id });
  const [iu] = await suoi(u), [iv] = await suoi(v);
  await u.api.rpc("answer_invite", { p_id: iu.id, p_accept: true });
  await sql("update public.profiles set disabled_at = now() where user_id = $1", [v.id]);
  expect((await v.api.rpc("answer_invite", { p_id: iv.id, p_accept: true })).error).not.toBeNull();
  await sql("update public.profiles set disabled_at = null where user_id = $1", [v.id]);
  expect((await v.api.rpc("answer_invite", { p_id: iv.id, p_accept: true })).error).toBeNull();
  expect(await dentro(t.id, v)).toEqual([{ role: "member", person_id: null }]);
  expect((await v.api.rpc("delete_my_account")).error).toBeNull();
  expect(await sql("select 1 from public.invites where email = $1", [v.email])).toHaveLength(0);
  expect(await sql("select 1 from public.audit_log where table_name = 'invites' and (old_row->>'email' = $1 or new_row->>'email' = $1)", [v.email])).toHaveLength(0);
});
