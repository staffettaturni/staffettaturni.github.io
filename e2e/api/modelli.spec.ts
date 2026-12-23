import { expect, test } from "@playwright/test";
import { anonimo, creaUtente, sigla, sql } from "../aiuto";
import { MODELLI } from "../../src/lib/catalogo";
import { INIZIO_CICLI, type Modello } from "../../src/lib/modelli";

const corpo = (m: Modello) => ({ id: m.id, nome: m.nome, categoria: m.categoria, regole: m.regole, reparti: m.reparti, turni: m.turni, ciclo: m.ciclo && { ...m.ciclo, inizio: INIZIO_CICLI } });
const vuoto = corpo(MODELLI.find((m) => m.id === "vuoto")!), polizia = corpo(MODELLI.find((m) => m.id === "polizia")!);
const gente = [{ first_name: "Anna", last_name: "Rossi" }, { first_name: "Bruno", last_name: null }];

test("ogni modello del catalogo diventa un team completo", async () => {
  test.setTimeout(120_000);
  const u = await creaUtente({ planner: true, max_teams: 200 });
  for (const m of MODELLI) {
    const { data: id, error } = await u.api.rpc("create_team_from_template", { p_name: m.nome, p_template: corpo(m), p_people: gente });
    expect(error, m.id).toBeNull();
    const [t] = await sql<{ category: string; settings: { modello: { id: string }; rules?: object; ciclo?: { sequenza: (string | null)[]; passo: number; inizio: string } }; persone: string[]; reparti: string[] }>(
      `select category, settings, (select array_agg(concat_ws(' ', first_name, last_name) order by sort_order) from public.people where team_id = t.id) persone,
        coalesce((select array_agg(name order by sort_order) from public.services where team_id = t.id), '{}') reparti from public.teams t where id = $1`, [id]);
    expect(t.category).toBe(m.categoria);
    expect(t.settings.modello.id).toBe(m.id);
    expect(t.settings.rules ?? {}).toEqual(m.regole);
    expect(t.persone).toEqual(["Anna Rossi", "Bruno"]);
    expect(t.reparti).toEqual(m.reparti);
    const tipi = await sql<{ id: string; sigla: string; nome: string; colore: string; inizio: string | null; fine: string | null; inizio2: string | null; fine2: string | null; lavoro: boolean; minimo: number | null; chiusi: number[] }>(
      `select id, code sigla, name nome, color colore, to_char(start_time, 'HH24:MI') inizio, to_char(end_time, 'HH24:MI') fine, to_char(start_time2, 'HH24:MI') inizio2, to_char(end_time2, 'HH24:MI') fine2,
        counts_as_work lavoro, min_staff minimo, closed_weekdays chiusi from public.shift_types where team_id = $1 order by sort_order`, [id]);
    const sigle = new Map(tipi.map((x) => [x.id, x.sigla]));
    if (m.categoria !== "farmacia") expect(tipi.filter((x) => x.sigla !== "RI")).toEqual(m.turni.map((x) => ({ ...x, id: expect.any(String) })));
    else expect(tipi.map((x) => x.nome).sort()).toEqual(["Ferie", "Reperibile", "Riposo", "Turno"]);
    expect(t.settings.ciclo?.sequenza.map((x) => (x ? sigle.get(x) : null)) ?? null).toEqual(m.ciclo?.sequenza ?? null);
    if (m.ciclo) expect(t.settings.ciclo).toMatchObject({ passo: m.ciclo.passo, inizio: INIZIO_CICLI });
  }
});

test("chi non può creare calendari non li crea nemmeno da un modello", async () => {
  const [membro, senza, farm, uno] = await Promise.all([creaUtente(), creaUtente({ planner: true, mfa: false }), creaUtente({ planner: true, categories: ["farmacia"] }), creaUtente({ planner: true, max_teams: 1, max_people: 2 })]);
  const prova = (u: { api: ReturnType<typeof anonimo> }, t: object = vuoto, p: object[] = []) => u.api.rpc("create_team_from_template", { p_name: "No", p_template: t, p_people: p });
  expect((await prova({ api: anonimo() })).error?.code).toBe("42501");
  expect((await prova(membro)).error?.message).toContain("Non autorizzato");
  expect((await prova(senza)).error?.message).toContain("Non autorizzato");
  expect((await prova(farm)).error?.message).toContain("categoria");
  expect((await farm.api.rpc("check_can_create_team", { p_category: "farmacia" })).error?.code).toBe("42501");
  // troppe persone: non resta un team a metà
  expect((await prova(uno, polizia, [...gente, { first_name: "Carla" }])).error?.message).toContain("limite di 2 persone");
  expect((await sql("select 1 from public.teams where owner_id = $1", [uno.id])).length).toBe(0);
  expect((await prova(uno, polizia, gente)).error).toBeNull();
  expect((await prova(uno)).error?.message).toContain("limite di calendari");
});

test("un modello malformato si rifiuta e non lascia niente", async () => {
  const u = await creaUtente({ planner: true });
  const no: object[] = [
    { ...vuoto, categoria: "inventata" }, { ...vuoto, turni: "x" }, { ...vuoto, regole: [] }, { ...vuoto, turni: Array(31).fill(polizia.turni[0]) },
    { ...polizia, ciclo: { ...polizia.ciclo, sequenza: ["ZZ"] } }, { ...polizia, ciclo: { ...polizia.ciclo, sequenza: [] } }, { ...polizia, ciclo: { sequenza: Array(201).fill("M"), passo: 1, inizio: INIZIO_CICLI } },
    { ...polizia, turni: [{ ...polizia.turni[0], colore: "rosso" }], ciclo: null }, { ...polizia, turni: [{ ...polizia.turni[0], sigla: "TROPPO" }], ciclo: null }, [],
  ];
  for (const t of no) expect((await u.api.rpc("create_team_from_template", { p_name: `T ${sigla()}`, p_template: t, p_people: [] })).error, JSON.stringify(t).slice(0, 80)).not.toBeNull();
  for (const p of [{}, [{ first_name: "" }], [{ first_name: "x".repeat(61) }]]) expect((await u.api.rpc("create_team_from_template", { p_name: "T", p_template: vuoto, p_people: p })).error).not.toBeNull();
  expect((await sql("select 1 from public.teams where owner_id = $1", [u.id])).length).toBe(0);
});
