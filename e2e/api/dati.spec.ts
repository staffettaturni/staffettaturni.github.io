import { expect, test } from "@playwright/test";
import { aggiungiMembro, creaPiano, creaTeam, creaUtente, LUN, metti, oggi, piu, pubblica, sql, turniDi } from "../aiuto";

const chiedi = (u: Awaited<ReturnType<typeof creaUtente>>, team: string, v: Record<string, unknown> = {}) =>
  u.api.rpc("create_member_request", { p_team: team, p_kind: "off", p_day: piu(LUN, 1), ...v });

test.describe("account e ruoli", () => {
  test("chi ha deciso delle richieste può cancellare il proprio account", async () => {
    const [a, b, m] = await Promise.all([creaUtente({ planner: true }), creaUtente(), creaUtente()]);
    await sql("select 1"); const t = await creaTeam(a);
    await aggiungiMembro(t, m, t.persone[0].id); await aggiungiMembro(t, b, t.persone[1].id, "planner");
    const { data: q } = await chiedi(m, t.id);
    await sql("update public.member_requests set status = 'accettata', decided_by = $1, decided_at = now() where id = $2", [b.id, q]);
    expect((await b.api.rpc("delete_my_account")).error).toBeNull();
    expect(await sql("select 1 from auth.users where id = $1", [b.id])).toHaveLength(0);
  });

  test("cancellato l'account, nome e contatti non restano nemmeno nel registro delle modifiche", async () => {
    const a = await creaUtente({ planner: true }), m = await creaUtente({ nome: "Zelinda Quasimodo" });
    const t = await creaTeam(a, "7x24", ["Zelinda", "Bruno"]); await aggiungiMembro(t, m, t.persone[0].id);
    await a.api.from("people").update({ last_name: "Quasimodo" }).eq("id", t.persone[0].id);
    await a.api.from("people_private").insert({ person_id: t.persone[0].id, team_id: t.id, contact: "zelinda@segreta.invalid" });
    await chiedi(m, t.id, { p_note: "visita dal dottor Quasimodo" });
    expect((await m.api.rpc("delete_my_account")).error).toBeNull();
    const resti = await sql("select table_name from public.audit_log where coalesce(old_row::text, '') || coalesce(new_row::text, '') ~* 'zelinda|quasimodo' or coalesce(old_row::text, '') || coalesce(new_row::text, '') like $1", [`%${m.email}%`]);
    expect(resti).toEqual([]);
    expect(await sql("select 1 from public.member_requests where note ~* 'quasimodo'")).toHaveLength(0);
    expect(await sql("select 1 from public.notifications where title ~* 'zelinda' or body ~* 'quasimodo'")).toHaveLength(0);
  });

  test("il titolare di un calendario e l'ultimo amministratore non si cancellano da soli lasciando tutto senza nessuno", async () => {
    const a = await creaUtente({ planner: true }); await creaTeam(a);
    const r = await a.api.rpc("delete_my_account");
    expect(r.error?.message).toContain("titolare");
    expect(await sql("select 1 from auth.users where id = $1", [a.id])).toHaveLength(1);
  });

  test("un team non resta mai senza planner", async () => {
    const a = await creaUtente({ planner: true }), t = await creaTeam(a);
    const [m] = await sql<{ id: string }>("select id from public.team_memberships where team_id = $1", [t.id]);
    expect((await a.api.from("team_memberships").update({ role: "member" }).eq("id", m.id)).error?.message).toContain("planner");
    expect((await a.api.from("team_memberships").update({ deleted_at: new Date().toISOString() }).eq("id", m.id)).error?.message).toContain("planner");
  });

  test("un secondo planner non toglie né retrocede il titolare", async () => {
    const [a, b] = await Promise.all([creaUtente({ planner: true }), creaUtente({ planner: true })]);
    const t = await creaTeam(a); await aggiungiMembro(t, b, undefined, "planner");
    const [m] = await sql<{ id: string }>("select id from public.team_memberships where team_id = $1 and user_id = $2", [t.id, a.id]);
    expect((await b.api.from("team_memberships").update({ role: "member" }).eq("id", m.id)).error?.message).toContain("titolare");
  });

  test("la categoria del calendario non si cambia dopo la creazione", async () => {
    const a = await creaUtente({ planner: true, categories: ["generico"] }), t = await creaTeam(a);
    await a.api.from("teams").update({ category: "farmacia" }).eq("id", t.id);
    expect((await sql("select category from public.teams where id = $1", [t.id]))[0]).toEqual({ category: "generico" });
    expect((await a.api.rpc("create_team_checked", { p_name: "No", p_preset: "farmacia" })).error?.message).toContain("categoria");
  });

  test("limiti del piano: numero di calendari e di persone", async () => {
    const a = await creaUtente({ planner: true, max_teams: 1, max_people: 3 }), t = await creaTeam(a);
    expect((await a.api.rpc("create_team_checked", { p_name: "Due", p_preset: "vuoto" })).error?.message).toContain("limite di calendari");
    expect((await a.api.from("people").insert({ team_id: t.id, first_name: "Quarta" })).error?.message).toContain("limite di 3 persone");
    await a.api.from("profiles").update({ max_people: 99 }).eq("user_id", a.id);
    expect((await sql("select max_people from public.profiles where user_id = $1", [a.id]))[0]).toEqual({ max_people: 3 });
  });

  test("tolto dal team dal planner, la persona torna libera", async () => {
    const a = await creaUtente({ planner: true }), m = await creaUtente(), t = await creaTeam(a);
    await aggiungiMembro(t, m, t.persone[0].id);
    await a.api.from("team_memberships").update({ deleted_at: new Date().toISOString() }).eq("team_id", t.id).eq("user_id", m.id);
    expect((await sql("select user_id from public.people where id = $1", [t.persone[0].id]))[0]).toEqual({ user_id: null });
    expect((await m.api.from("teams").select("id")).data).toEqual([]);
  });

  test("disabilitato: non legge più niente anche con la sessione ancora aperta", async () => {
    const a = await creaUtente({ planner: true }), m = await creaUtente(), t = await creaTeam(a);
    await aggiungiMembro(t, m, t.persone[0].id);
    const p = await creaPiano(t, LUN, piu(LUN, 6)); await pubblica(t, p);
    expect((await m.api.from("notifications").select("id")).data).toHaveLength(1);
    await sql("update public.profiles set disabled_at = now() where user_id = $1", [m.id]);
    for (const x of ["teams", "people", "plan_versions", "notifications", "member_requests"]) expect((await m.api.from(x).select("id")).data, x).toEqual([]);
    expect((await chiedi(m, t.id)).error).not.toBeNull();
  });
});

test.describe("richieste dei membri", () => {
  test("nomi lunghi, giorni passati, periodi sbagliati, limite in attesa", async () => {
    const a = await creaUtente({ planner: true }), m = await creaUtente(), t = await creaTeam(a, "7x24", ["N".repeat(60), "Bruno"]);
    await a.api.from("people").update({ last_name: "C".repeat(60) }).eq("id", t.persone[0].id);
    await aggiungiMembro(t, m, t.persone[0].id);
    expect((await chiedi(m, t.id)).error).toBeNull();
    expect((await chiedi(m, t.id, { p_day: piu(oggi(), -1) })).error?.message).toContain("passato");
    expect((await chiedi(m, t.id, { p_day_to: LUN })).error?.message).toContain("Periodo");
    for (let i = 0; i < 19; i++) await chiedi(m, t.id, { p_day: piu(LUN, i) });
    expect((await chiedi(m, t.id)).error?.message).toContain("troppe richieste");
  });

  test("«oggi» è quello di Roma, non quello del server", async () => {
    const [r] = await sql<{ def: string }>("select pg_get_functiondef('public.create_member_request(uuid,text,date,date,text)'::regprocedure) as def");
    expect(r.def).toContain("Europe/Rome");
  });

  test("solo il planner decide, una volta sola; il membro annulla solo le sue", async () => {
    const [a, m, x] = await Promise.all([creaUtente({ planner: true }), creaUtente(), creaUtente()]);
    const t = await creaTeam(a); await aggiungiMembro(t, m, t.persone[0].id); await aggiungiMembro(t, x, t.persone[1].id);
    const { data: q } = await chiedi(m, t.id);
    expect((await m.api.rpc("answer_member_request", { p_id: q, p_accept: true })).error).not.toBeNull();
    expect((await x.api.rpc("cancel_member_request", { p_id: q })).error).not.toBeNull();
    expect((await x.api.from("member_requests").select("id")).data).toEqual([]);
    expect((await a.api.rpc("answer_member_request", { p_id: q, p_accept: true, p_answer: "va bene" })).error).toBeNull();
    expect((await a.api.rpc("answer_member_request", { p_id: q, p_accept: false })).error?.message).toContain("già una risposta");
    expect((await m.api.rpc("cancel_member_request", { p_id: q })).error).not.toBeNull();
    expect((await a.api.rpc("revoke_member_request", { p_id: q, p_answer: "serve gente" })).error).toBeNull();
    expect((await m.api.from("notifications").select("title").order("created_at")).data!.map((n) => n.title)).toEqual(["Richiesta accettata", "Richiesta tolta dal planner"]);
  });
});

test.describe("piani e versioni", () => {
  test("il piano archiviato sparisce dai turni dei membri, lo storico resta", async () => {
    const a = await creaUtente({ planner: true }), m = await creaUtente(), t = await creaTeam(a);
    await aggiungiMembro(t, m, t.persone[0].id);
    const p = await creaPiano(t, LUN, piu(LUN, 6)); await metti(t, p, [[0, LUN, "Mattina"]]); await pubblica(t, p); await pubblica(t, p);
    const ultime = async () => (await m.api.rpc("latest_versions", { p_teams: [t.id] })).data as { version: number }[];
    expect((await ultime()).map((v) => v.version)).toEqual([2]);
    await a.api.from("plans").update({ deleted_at: new Date().toISOString() }).eq("id", p);
    expect(await ultime()).toEqual([]);
    expect((await m.api.from("plan_versions").select("version")).data).toHaveLength(2);
  });

  test("nella versione pubblicata non ci sono turni e reparti eliminati e mai usati", async () => {
    const a = await creaUtente({ planner: true }), t = await creaTeam(a);
    const p = await creaPiano(t, LUN, piu(LUN, 6)); await metti(t, p, [[0, LUN, "Notte"]]);
    await a.api.from("shift_types").update({ deleted_at: new Date().toISOString() }).in("id", [t.tipi.Notte, t.tipi.Mattina]);
    await pubblica(t, p);
    const [v] = await sql<{ nomi: string[] }>("select array(select e->>'name' from jsonb_array_elements(snapshot->'shift_types') e) as nomi from public.plan_versions where plan_id = $1", [p]);
    expect(v.nomi).toContain("Notte"); // usato: serve per leggere il piano
    expect(v.nomi).not.toContain("Mattina");
  });

  test("date del piano: massimo tre mesi, fine dopo l'inizio, niente turni che restano fuori", async () => {
    const a = await creaUtente({ planner: true }), t = await creaTeam(a);
    await expect(creaPiano(t, LUN, piu(LUN, -1))).rejects.toBeTruthy();
    await expect(creaPiano(t, LUN, piu(LUN, 200))).rejects.toBeTruthy();
    const p = await creaPiano(t, LUN, piu(LUN, 6)); await metti(t, p, [[0, piu(LUN, 6), "Mattina"]]);
    expect((await a.api.from("plans").update({ end_date: piu(LUN, 3) }).eq("id", p)).error).not.toBeNull();
    await expect(metti(t, p, [[0, piu(LUN, 9), "Mattina"]])).rejects.toBeTruthy();
  });

  test("le caselle si scrivono tutte insieme o per niente", async () => {
    const a = await creaUtente({ planner: true }), t = await creaTeam(a);
    const p = await creaPiano(t, LUN, piu(LUN, 6)); await metti(t, p, [[0, LUN, "Mattina"], [1, LUN, "Notte"]]);
    const riga = (i: number, tipo?: string) => ({ person_id: t.persone[i].id, day: LUN, shifts: tipo ? [{ shift_type_id: tipo }] : [] });
    const r = await a.api.rpc("write_cells", { p_plan: p, p_cells: [riga(0, t.tipi.Pomeriggio), riga(1, crypto.randomUUID())] });
    expect(r.error).not.toBeNull();
    expect((await turniDi(p)).map((x) => x.name).sort()).toEqual(["Mattina", "Notte"]);
    expect((await a.api.rpc("write_cells", { p_plan: p, p_cells: [riga(0, t.tipi.Pomeriggio), riga(1)] })).error).toBeNull();
    expect((await turniDi(p)).map((x) => x.name)).toEqual(["Pomeriggio"]);
  });

  test("due scritture insieme sulla stessa casella: resta un turno solo", async () => {
    const a = await creaUtente({ planner: true }), t = await creaTeam(a), p = await creaPiano(t, LUN, piu(LUN, 6));
    const w = (tipo: string) => a.api.rpc("write_cells", { p_plan: p, p_cells: [{ person_id: t.persone[0].id, day: LUN, shifts: [{ shift_type_id: t.tipi[tipo] }] }] });
    const r = await Promise.all([w("Mattina"), w("Pomeriggio"), w("Notte")]);
    expect(r.map((x) => x.error)).toEqual([null, null, null]);
    expect(await turniDi(p)).toHaveLength(1);
  });

  test("solo il planner del team scrive le caselle", async () => {
    const [a, b, m] = await Promise.all([creaUtente({ planner: true }), creaUtente({ planner: true }), creaUtente()]);
    const t = await creaTeam(a); await aggiungiMembro(t, m, t.persone[0].id);
    const p = await creaPiano(t, LUN, piu(LUN, 6));
    for (const u of [b, m]) expect((await u.api.rpc("write_cells", { p_plan: p, p_cells: [{ person_id: t.persone[0].id, day: LUN, shifts: [{ shift_type_id: t.tipi.Mattina }] }] })).error?.message).toBe("Non autorizzato");
  });
});
