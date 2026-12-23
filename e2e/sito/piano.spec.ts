import { expect, test, type Page } from "@playwright/test";
import { apri, casella, creaPiano, creaTeam, creaUtente, finestra, LUN, metti, piu, pubblica, sql, turniDi, type Squadra } from "../aiuto";

const apriPiano = async (page: Page, s: Squadra, piano: string) => { await apri(page, s.planner, `/team/${s.id}/piano/${piano}`); await expect(page.getByRole("tab", { name: "Griglia" })).toBeVisible(); };
const strumento = async (page: Page, nome: string) => { await page.getByRole("button", { name: "Strumenti" }).click(); await finestra(page, "Strumenti").getByRole("button", { name: nome }).click(); };
const semplice = async (preset = "7x24", nomi?: string[]) => { const s = await creaTeam(await creaUtente({ planner: true }), preset, nomi); return { s, p: await creaPiano(s, LUN, piu(LUN, 6)) }; };

test("nuovo piano: mese, settimana e periodo libero; una data svuotata non fa cadere la pagina", async ({ page }) => {
  const s = await creaTeam(await creaUtente({ planner: true }));
  await apri(page, s.planner, `/team/${s.id}`);
  const crea = async (f: () => Promise<void>, titolo: string) => {
    await page.goto(`/#/team/${s.id}`);
    await page.getByRole("button", { name: "Nuovo piano" }).click();
    await f();
    await page.getByRole("button", { name: "Crea" }).click();
    await expect(page.getByRole("heading", { name: titolo, exact: true })).toBeVisible();
  };
  await crea(async () => { await page.getByLabel(/^Data di inizio/).fill("2031-02-14"); }, "Febbraio 2031");
  await crea(async () => { await page.getByRole("button", { name: "settimana" }).click(); await page.getByLabel(/^Data di inizio/).fill("2031-03-06"); }, "3 mar - 9 mar");
  await crea(async () => {
    await page.getByRole("button", { name: "libero" }).click();
    const ok = page.getByRole("button", { name: "Crea" });
    await page.getByLabel("Dal").fill("");
    await expect(ok).toBeDisabled();
    await page.getByLabel("Dal").fill("2031-05-01"); await page.getByLabel(/^Al/).fill("2031-04-01");
    await expect(ok).toBeDisabled();
    await page.getByLabel(/^Al/).fill("2031-09-01");
    await expect(ok).toBeDisabled();
    await page.getByLabel(/^Al/).fill("2031-05-10");
    await page.getByLabel(/^Nome/).fill("Ponte");
  }, "Ponte");
  expect((await sql("select start_date::text s, end_date::text e from public.plans where team_id = $1 order by start_date", [s.id]))).toEqual([{ s: "2031-02-01", e: "2031-02-28" }, { s: "2031-03-03", e: "2031-03-09" }, { s: "2031-05-01", e: "2031-05-10" }]);
});

test("una casella: metti, cambia, svuota; i conteggi seguono @telefono", async ({ page }) => {
  const { s, p } = await semplice();
  await apriPiano(page, s, p);
  await casella(page, "Anna", "lunedì 3 marzo").click();
  await finestra(page, "Anna, lunedì 3 marzo").getByRole("button", { name: /Mattina/ }).click();
  await expect(casella(page, "Anna", "lunedì 3 marzo")).toHaveAccessibleName(/Mattina$/);
  await casella(page, "Anna", "lunedì 3 marzo").click();
  await page.getByRole("dialog").getByRole("button", { name: /Notte/ }).click();
  await expect(casella(page, "Anna", "lunedì 3 marzo")).toHaveAccessibleName(/Notte$/);
  expect((await turniDi(p)).map((t) => t.name)).toEqual(["Notte"]);
  await page.getByRole("tab", { name: "Giorno" }).click();
  await page.getByRole("button", { name: "3 mar", exact: true }).click();
  await expect(page.getByText("Senza turno: Bruno, Carla")).toBeVisible();
  await page.getByRole("button", { name: "Anna", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Svuota" }).click();
  await expect(page.getByText("Senza turno: Anna, Bruno, Carla")).toBeVisible();
  expect(await turniDi(p)).toEqual([]);
});

test("tocchi rapidi: ogni casella resta con un turno solo, l'ultimo scelto", async ({ page }) => {
  const { s, p } = await semplice();
  await page.route("**/rest/v1/rpc/write_cells", async (r) => { await new Promise((k) => setTimeout(k, 600)); await r.continue(); });
  await apriPiano(page, s, p);
  for (const t of ["Mattina", "Pomeriggio", "Notte"]) { await casella(page, "Bruno", "martedì 4 marzo").click(); await page.getByRole("dialog").getByRole("button", { name: new RegExp(t) }).click(); }
  await expect(casella(page, "Bruno", "martedì 4 marzo")).toHaveAccessibleName(/Notte$/);
  await expect(page.getByText("Salvataggio…")).toHaveCount(0);
  expect((await turniDi(p)).map((t) => t.name)).toEqual(["Notte"]);
});

test("se il salvataggio non riesce si legge e la casella resta com'era", async ({ page }) => {
  const { s, p } = await semplice();
  await metti(s, p, [[0, LUN, "Mattina"]]);
  await apriPiano(page, s, p);
  await page.route("**/rest/v1/rpc/write_cells", (r) => r.abort());
  await casella(page, "Anna", "lunedì 3 marzo").click();
  await page.getByRole("dialog").getByRole("button", { name: /Notte/ }).click();
  await expect(page.getByRole("alert")).toContainText("Connessione assente");
  await expect(casella(page, "Anna", "lunedì 3 marzo")).toHaveAccessibleName(/Mattina$/);
  expect((await turniDi(p)).map((t) => t.name)).toEqual(["Mattina"]);
});

test("più caselle insieme, con il reparto", async ({ page }) => {
  const { s, p } = await semplice("ristorazione");
  await apriPiano(page, s, p);
  await strumento(page, "Seleziona più caselle insieme");
  await expect(page.getByRole("button", { name: "Scegli turno" })).toBeDisabled();
  for (const n of ["Anna", "Bruno"]) await casella(page, n, "mercoledì 5 marzo").click();
  await casella(page, "Carla", "mercoledì 5 marzo").click(); await casella(page, "Carla", "mercoledì 5 marzo").click();
  await expect(page.getByText("2 caselle selezionate")).toBeVisible();
  await page.getByRole("button", { name: "Scegli turno" }).click();
  await finestra(page, "2 caselle").getByRole("button", { name: "Sala" }).click();
  await finestra(page, "2 caselle").getByRole("button", { name: /^C Cena/ }).click();
  await expect(casella(page, "Bruno", "mercoledì 5 marzo")).toHaveAccessibleName(/Cena$/);
  expect((await turniDi(p)).map((t) => [t.name, t.service])).toEqual([["Cena", "Sala"], ["Cena", "Sala"]]);
});

test("riempi con un ciclo: sfasamento, persone scelte, periodo controllato", async ({ page }) => {
  const { s, p } = await semplice();
  await apriPiano(page, s, p);
  await strumento(page, "Riempi con un ciclo");
  const f = finestra(page, "Riempi con un ciclo"), ok = f.getByRole("button", { name: "Riempi" });
  await expect(ok).toBeDisabled();
  await f.getByRole("button", { name: /Mattina/ }).click();
  await f.getByRole("button", { name: /Notte/ }).click();
  await f.getByRole("button", { name: "Vuoto" }).click();
  await f.getByRole("button", { name: "Vuoto" }).click();
  await f.getByRole("button", { name: "Togli l'ultimo" }).click();
  await f.getByLabel("Carla").uncheck();
  await f.getByLabel("Dal").fill(""); await expect(ok).toBeDisabled();
  await f.getByLabel("Dal").fill("2031-03-03"); await f.getByLabel("Al", { exact: true }).fill("2031-03-05");
  await f.getByLabel(/^Sfasamento/).fill("1");
  await ok.click();
  await expect(casella(page, "Bruno", "lunedì 3 marzo")).toHaveAccessibleName(/Notte$/);
  const nome = (id: string) => s.persone.find((x) => x.id === id)!.nome;
  expect((await turniDi(p)).map((t) => `${t.day.slice(8)} ${nome(t.person_id)} ${t.name}`).sort()).toEqual(["03 Anna Mattina", "03 Bruno Notte", "04 Anna Notte", "05 Bruno Mattina"]);
});

test("copia da un altro piano: reparti e note seguono, chi non c'è più no", async ({ page }) => {
  const { s, p } = await semplice("ristorazione");
  const vecchio = await creaPiano(s, piu(LUN, -7), piu(LUN, -1), "Settimana prima");
  await metti(s, vecchio, [[0, piu(LUN, -7), "Pranzo"], [1, piu(LUN, -6), "Cena"], [2, piu(LUN, -6), "Cena"]]);
  await sql("update public.assignments set service_id = (select id from public.services where team_id = $1 and name = 'Cucina'), note = 'apre lui' where plan_id = $2 and person_id = $3", [s.id, vecchio, s.persone[0].id]);
  await sql("update public.people set deleted_at = now() where id = $1", [s.persone[2].id]);
  await metti(s, p, [[0, piu(LUN, 3), "Cena"]]);
  await apriPiano(page, s, p);
  await strumento(page, "Copia i turni da un altro piano");
  await page.getByLabel(/^Piano da copiare/).selectOption(vecchio);
  await page.getByRole("button", { name: "Copia", exact: true }).click();
  await expect(casella(page, "Bruno", "martedì 4 marzo")).toHaveAccessibleName(/Cena$/);
  expect((await turniDi(p)).map((t) => [t.day, t.name, t.service, t.note])).toEqual([["2031-03-03", "Pranzo", "Cucina", "apre lui"], ["2031-03-04", "Cena", null, null]]);
});

test("totali, controllo delle regole e nome del piano", async ({ page }) => {
  const { s, p } = await semplice();
  await metti(s, p, [[0, LUN, "Notte"], [0, piu(LUN, 1), "Mattina"]]);
  await apriPiano(page, s, p);
  await strumento(page, "Totali del periodo");
  await expect(finestra(page, "Totali del periodo").getByRole("row", { name: /^Anna/ })).toContainText("161");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Regole ok|avvis|da sistemare/ }).click();
  await expect(finestra(page, "Controllo delle regole")).toBeVisible();
  await page.getByRole("button", { name: "Chiudi" }).click();
  await page.getByRole("button", { name: "Strumenti" }).click();
  await page.getByLabel("Nome del piano").fill("Marzo bis");
  await page.getByRole("button", { name: "Salva il nome" }).click();
  await expect(page.getByRole("heading", { name: "Marzo bis" })).toBeVisible();
});

test("esigenze: ferie e servizio chiuso, evento, poi si tolgono", async ({ page }) => {
  const { s, p } = await semplice("ristorazione");
  await apriPiano(page, s, p);
  await page.getByRole("button", { name: /^Esigenze e richieste/ }).click();
  const f = finestra(page, "Esigenze e richieste di questo piano"), ok = f.getByRole("button", { name: "Aggiungi", exact: true });
  await f.getByLabel("Persona").selectOption({ label: "Anna" });
  await f.getByLabel("Esigenza").selectOption({ label: "Ferie" });
  await f.getByLabel("Dal").fill(""); await expect(ok).toBeDisabled();
  await f.getByLabel("Dal").fill("2031-03-04"); await f.getByLabel("Al (facoltativo)").fill("2031-03-03"); await expect(ok).toBeDisabled();
  await f.getByLabel("Al (facoltativo)").fill("2031-03-06");
  await f.getByLabel("Nota (facoltativa)").fill("mare");
  await ok.click();
  await expect(f.getByRole("listitem")).toContainText("Anna · Ferie · 4 mar - 6 mar · mare");
  await f.getByRole("tab", { name: "Del servizio" }).click();
  await f.getByLabel("Esigenza").selectOption("chiuso");
  await f.getByLabel(/^Servizio/).selectOption({ label: "Pranzo" });
  await ok.click();
  await expect(f.getByText("Servizio chiuso · 3 mar")).toBeVisible();
  await f.getByLabel("Nome").fill("Cena di gala");
  await f.getByRole("button", { name: "Aggiungi l'evento" }).click();
  await expect(f.getByText("Cena di gala · 3 mar · 18:00-23:00 · 1 persone")).toBeVisible();
  await f.getByRole("listitem").filter({ hasText: "Servizio chiuso" }).getByRole("button", { name: "Togli" }).click();
  await expect(f.getByText("Servizio chiuso · 3 mar")).toHaveCount(0);
});

test("proposta: rispetta le ferie, tiene i turni già messi e non pubblica nulla", async ({ page }) => {
  const { s, p } = await semplice("ricevimento", ["Anna", "Bruno", "Carla", "Dino", "Elsa"]);
  await metti(s, p, [[1, LUN, "Notte"]]);
  await sql("insert into public.plan_requests(plan_id, team_id, kind, person_id, day, day_to) values ($1, $2, 'ferie', $3, $4, $5)", [p, s.id, s.persone[0].id, LUN, piu(LUN, 2)]);
  await apriPiano(page, s, p);
  await page.getByRole("button", { name: "Proponi" }).click();
  await page.getByRole("button", { name: "Prepara la proposta" }).click();
  await page.getByRole("button", { name: "Usa questa proposta" }).click({ timeout: 30_000 });
  await expect(casella(page, "Anna", "lunedì 3 marzo")).toHaveAccessibleName(/Ferie$/);
  const t = await turniDi(p);
  expect(t.filter((x) => x.person_id === s.persone[0].id).slice(0, 3).map((x) => x.name)).toEqual(["Ferie", "Ferie", "Ferie"]);
  expect(t.find((x) => x.person_id === s.persone[1].id && x.day === LUN)!.name).toBe("Notte");
  for (let i = 0; i < 7; i++) expect(new Set(t.filter((x) => x.day === piu(LUN, i)).map((x) => x.name))).toEqual(new Set([...["Mattina", "Pomeriggio", "Notte"], ...t.filter((x) => x.day === piu(LUN, i)).map((x) => x.name)]));
  expect(await sql("select 1 from public.plan_versions where plan_id = $1", [p])).toHaveLength(0);
});

test("hotel: più servizi in un giorno, terzo turno col motivo che si può correggere, turni singoli", async ({ page }) => {
  const s = await creaTeam(await creaUtente({ planner: true }), "hotel_ristoranti", ["Anna", "Bruno"]);
  await sql("update public.people set contract = 'full' where team_id = $1", [s.id]);
  await sql("update public.teams set settings = '{\"rules\":{\"mezza_giornata\":false}}' where id = $1", [s.id]);
  await s.planner.api.from("shift_types").insert([["Colazione", "C", "06:30", "10:30"], ["Pranzo", "P", "12:00", "15:00"], ["Cena", "S", "19:00", "23:00"]].map(([name, code, start_time, end_time], i) => ({ team_id: s.id, name, code, start_time, end_time, color: "#1f7a8c", counts_as_work: true, min_staff: 1, sort_order: i + 2 })));
  const p = await creaPiano(s, LUN, piu(LUN, 6));
  await apriPiano(page, s, p);
  await casella(page, "Anna", "lunedì 3 marzo").click();
  const f = finestra(page, "Anna, lunedì 3 marzo");
  for (const t of ["Colazione", "Pranzo", "Cena"]) await f.getByRole("button", { name: new RegExp(t) }).first().click();
  await expect(f.getByRole("button", { name: /^Salva/ })).toBeDisabled();
  await f.getByPlaceholder(/^Perché/).fill("collega malata");
  await f.getByRole("button", { name: "Salva (3 servizi)" }).click();
  await expect(casella(page, "Anna", "lunedì 3 marzo")).toHaveAccessibleName(/Colazione e Pranzo e Cena, con terzo turno$/);
  await casella(page, "Anna", "lunedì 3 marzo").click();
  await f.getByPlaceholder(/^Perché/).fill("banchetto");
  await f.getByRole("button", { name: /^Salva/ }).click();
  await expect.poll(async () => (await turniDi(p)).filter((x) => x.extra_turn).map((x) => [x.name, x.note])).toEqual([["Cena", "banchetto"]]);
  await casella(page, "Bruno", "martedì 4 marzo").click();
  await page.getByRole("dialog").getByRole("button", { name: /Colazione/ }).click();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page.getByRole("button", { name: /^Turni singoli/ }).click();
  await finestra(page, "Chi ha un turno solo").getByLabel("Dove mettere Bruno").selectOption({ label: "Pranzo (scoperto)" });
  await expect.poll(async () => (await turniDi(p)).filter((x) => x.day === "2031-03-04").map((x) => x.name)).toEqual(["Colazione", "Pranzo"]);
});

test("farmacia: orari liberi, reperibilità, settimana di turno, proposta a chi è solo reperibile", async ({ page }) => {
  const s = await creaTeam(await creaUtente({ planner: true }), "farmacia", ["Anna", "Bruno", "Carla"]);
  await sql("update public.people set weekly_hours = 36 where team_id = $1", [s.id]);
  const p = await creaPiano(s, LUN, piu(LUN, 6));
  await metti(s, p, [[1, piu(LUN, 1), "Reperibile"]]);
  await apriPiano(page, s, p);
  await page.getByRole("row", { name: /^Anna/ }).getByRole("button").first().click();
  let f = finestra(page, "Anna, lunedì 3 marzo");
  await f.getByRole("button", { name: /^Mattina/ }).first().click();
  await f.getByLabel("Dalle").selectOption({ label: "09:00" });
  await f.getByLabel("Alle", { exact: true }).selectOption({ label: "12:30" });
  await f.getByRole("button", { name: /Secondo blocco/ }).click();
  await f.getByLabel("Dalle").nth(1).selectOption({ label: "16:00" });
  await f.getByLabel("Alle", { exact: true }).nth(1).selectOption({ label: "20:00" });
  await f.getByLabel("Reperibile questo giorno").check();
  await f.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("row", { name: /^Anna/ }).first()).toContainText("reperibile");
  expect((await turniDi(p)).filter((x) => x.day === LUN).map((x) => [x.name, x.start_time, x.end_time, x.start_time2, x.end_time2])).toEqual([["Turno", "09:00:00", "12:30:00", "16:00:00", "20:00:00"], ["Reperibile", null, null, null, null]]);
  await page.getByRole("button", { name: /^Esigenze e richieste/ }).click();
  f = finestra(page, "Esigenze e richieste di questo piano");
  await f.getByLabel(/^Settimana del/).click();
  await expect.poll(async () => sql("select 1 from public.plan_requests where plan_id = $1 and kind = 'di_turno' and deleted_at is null", [p])).toHaveLength(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Proponi" }).click();
  await page.getByRole("button", { name: "Prepara la proposta" }).click();
  await page.getByRole("button", { name: "Usa questa proposta" }).click({ timeout: 40_000 });
  await expect.poll(async () => (await turniDi(p)).length).toBeGreaterThan(12);
  const t = await turniDi(p), lun = t.filter((x) => x.day === LUN && x.person_id === s.persone[0].id);
  expect(lun.find((x) => x.name === "Turno")!.start_time).toBe("09:00:00"); // tenuto
  const bruno = t.filter((x) => x.day === piu(LUN, 1) && x.person_id === s.persone[1].id).map((x) => x.name);
  expect(bruno).toContain("Reperibile"); expect(bruno.length).toBe(2); // ha anche un orario o il riposo
});

test("pubblica, ripubblica con nota, archivia; il conto delle caselle cambiate torna", async ({ page }) => {
  const { s, p } = await semplice();
  await metti(s, p, [[0, LUN, "Mattina"]]); await pubblica(s, p);
  await apriPiano(page, s, p);
  await expect(page.getByText("pubblicata la versione 1")).toBeVisible();
  await casella(page, "Carla", "domenica 9 marzo").click();
  await page.getByRole("dialog").getByRole("button", { name: /Notte/ }).click();
  await expect(page.getByText("1 casella cambiata da pubblicare")).toBeVisible();
  await page.getByRole("button", { name: "Pubblica" }).click();
  const f = finestra(page, "Pubblicare la versione 2?");
  await f.getByLabel(/^Nota per il team/).fill("Scambio");
  await f.getByRole("button", { name: "Pubblica" }).click();
  await expect(page.getByText("pubblicata la versione 2")).toBeVisible();
  await expect(page.getByText("da pubblicare")).toHaveCount(0);
  await page.getByRole("link", { name: "Piani" }).click();
  await page.getByRole("button", { name: /Piano di prova/ }).click();
  await expect(page.getByText("Nota del planner: Scambio")).toBeVisible();
  await page.getByRole("button", { name: "Piani pubblicati" }).click();
  await page.getByRole("link", { name: /Piano di prova/ }).click();
  await strumento(page, "Archivia il piano");
  await finestra(page, "Archiviare il piano?").getByRole("button", { name: "Archivia" }).click();
  await expect(page.getByText("Nessun piano.")).toBeVisible();
  await expect(page.getByText("Ancora nessun piano pubblicato.")).toBeVisible();
});

test("finestre: Esc chiude solo quella davanti, il fuoco resta dentro e poi torna", async ({ page }) => {
  const { s, p } = await semplice();
  await apriPiano(page, s, p);
  await strumento(page, "Archivia il piano");
  await expect(page.getByRole("dialog")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  for (let i = 0; i < 14; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Strumenti" })).toBeFocused();
});
