import { expect, test, type Page } from "@playwright/test";
import { apri, casella, creaUtente, finestra, sigla, sql, turniDi } from "../aiuto";

const crea = async (page: Page, id: string, persone: string) => {
  const nome = `T ${sigla()}`;
  await page.goto(`/#/nuovo/${id}`);
  await page.getByLabel("Nome del team").fill(nome);
  await page.getByLabel(/^Persone/).fill(persone);
  await page.getByRole("button", { name: "Crea il team" }).click();
  await expect(page.getByRole("heading", { name: nome })).toBeVisible();
};
const nuovoPiano = async (page: Page, inizio: string) => {
  await page.getByRole("button", { name: "Nuovo piano" }).click();
  await finestra(page, "Nuovo piano").getByLabel("Data di inizio").fill(inizio);
};
const idPiano = (page: Page) => page.url().split("/piano/")[1];

test("catalogo: si cerca, si filtra per settore, si torna dove si era @telefono", async ({ page }) => {
  await apri(page, await creaUtente({ planner: true }));
  await page.getByRole("link", { name: "Nuovo team" }).click();
  await expect(page.getByRole("heading", { name: "Nuovo team" })).toBeVisible();
  const voci = page.getByRole("main").getByRole("listitem");
  expect(await voci.count()).toBeGreaterThanOrEqual(60);
  await page.getByLabel("Cerca").fill("pompieri");
  await expect(voci).toHaveCount(1);
  await page.getByRole("link", { name: /^Vigili del fuoco/ }).click();
  await expect(page.getByRole("heading", { name: "Rotazione" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Turni" })).toContainText("Persona 1");
  await page.getByRole("link", { name: "Tutti i modelli" }).click();
  await expect(page.getByLabel("Cerca")).toHaveValue("pompieri");
  await page.getByLabel("Cerca").fill("qqq");
  await expect(page.getByText("Nessun modello con queste parole")).toBeVisible();
  await page.getByLabel("Cerca").fill("");
  await page.getByRole("button", { name: "Commercio" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Commercio"]);
  await expect(page.getByRole("link", { name: /^Supermercato/ })).toBeVisible();
});

test("da un modello con rotazione al piano già pieno, che prosegue il mese dopo @telefono", async ({ page }) => {
  const u = await creaUtente({ planner: true });
  await apri(page, u);
  await page.goto("/#/nuovo/7x24");
  await expect(page.getByRole("button", { name: "Crea il team" })).toBeDisabled();
  await page.getByLabel(/^Persone/).fill("Anna Rossi\nBruno");
  await expect(page.getByText("2 persone. Per coprire tutti i turni ne servono almeno 5.")).toBeVisible();
  await crea(page, "7x24", "Anna Rossi\nBruno\nCarla\nDino\nElsa");
  for (const inizio of ["2031-03-01", "2031-04-01"]) {
    await nuovoPiano(page, inizio);
    await expect(page.getByLabel(/^Riempi subito con la rotazione/)).toBeChecked();
    await finestra(page, "Nuovo piano").getByRole("button", { name: "Crea" }).click();
    await expect(page.getByRole("button", { name: "Regole ok" })).toBeVisible();
    const turni = await turniDi(idPiano(page));
    const giorni = inizio === "2031-03-01" ? 31 : 30;
    for (const t of ["Mattina", "Pomeriggio", "Notte"]) expect(turni.filter((x) => x.name === t)).toHaveLength(giorni);
    expect(turni).toHaveLength(giorni * 5);
    await page.getByRole("link", { name: "Piani" }).click();
  }
  // tra il 31 marzo e il 1° aprile la sequenza di ognuno va avanti di un passo
  const giro = ["Mattina", "Mattina", "Pomeriggio", "Pomeriggio", "Notte", "Notte", "Riposo", "Riposo", "Riposo", "Riposo"].join();
  const righe = await sql<{ s: string }>(`select string_agg(t.name, ',' order by a.day) s from public.assignments a join public.shift_types t on t.id = a.shift_type_id
    join public.teams x on x.id = a.team_id where x.owner_id = $1 and a.deleted_at is null and a.day between '2031-03-27' and '2031-04-05' group by a.person_id`, [u.id]);
  expect(righe).toHaveLength(5);
  for (const r of righe) expect(`${giro},${giro}`).toContain(r.s);
});

test("rotazione facoltativa, usata da Strumenti e cambiata per i prossimi piani", async ({ page }) => {
  const u = await creaUtente({ planner: true });
  await apri(page, u);
  await crea(page, "portineria", "Anna\nBruno\nCarla");
  await nuovoPiano(page, "2031-03-01");
  await page.getByLabel(/^Riempi subito con la rotazione/).uncheck();
  await finestra(page, "Nuovo piano").getByRole("button", { name: "Crea" }).click();
  await expect(casella(page, "Anna", "sabato 1 marzo")).toHaveAccessibleName(/vuoto/);
  await page.getByRole("button", { name: "Proponi" }).click();
  await page.getByRole("button", { name: "Riempi con la rotazione" }).click();
  let f = finestra(page, "Riempi con un ciclo");
  await expect(f.getByText("Sequenza (6 giorni)")).toBeVisible();
  await f.getByRole("button", { name: "Riempi", exact: true }).click();
  await expect(page.getByRole("button", { name: "Regole ok" })).toBeVisible();
  const primo = idPiano(page);
  expect((await turniDi(primo)).filter((t) => t.name === "Mattina")).toHaveLength(31);
  await page.getByRole("button", { name: "Strumenti" }).click();
  await page.getByRole("button", { name: "Riempi con un ciclo" }).click();
  f = finestra(page, "Riempi con un ciclo");
  await f.getByRole("button", { name: "Svuota la sequenza" }).click();
  await f.getByRole("button", { name: /Mattina$/ }).click();
  await f.getByRole("button", { name: /Pomeriggio$/ }).click();
  await f.getByRole("button", { name: /Riposo$/ }).click();
  await f.getByLabel("Tieni questa rotazione anche per i prossimi piani").check();
  await f.getByRole("button", { name: "Riempi", exact: true }).click();
  await expect(casella(page, "Anna", "domenica 2 marzo")).toHaveAccessibleName(/Pomeriggio/);
  await page.getByRole("link", { name: "Piani" }).click();
  await nuovoPiano(page, "2031-04-01");
  await finestra(page, "Nuovo piano").getByRole("button", { name: "Crea" }).click();
  // 31 giorni dopo il 1° marzo, su una sequenza di 3: Anna è al secondo posto
  await expect(casella(page, "Anna", "martedì 1 aprile")).toHaveAccessibleName(/Pomeriggio/);
  await expect(casella(page, "Bruno", "martedì 1 aprile")).toHaveAccessibleName(/Riposo/);
});

test("da un modello senza rotazione i turni li mette «Proponi»", async ({ page }) => {
  await apri(page, await creaUtente({ planner: true }));
  await crea(page, "parrucchiere", "Anna\nBruno\nCarla\nDino");
  await page.getByRole("tab", { name: "Regole" }).click();
  await expect(page.getByText("Parrucchiere e centro estetico")).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Giorni off a settimana" })).toHaveValue("2");
  await expect(page.getByLabel(/^Solo le persone che servono/)).toBeChecked();
  await page.getByRole("tab", { name: "Piani" }).click();
  await page.getByRole("button", { name: "Nuovo piano" }).click();
  const f = finestra(page, "Nuovo piano");
  await f.getByRole("button", { name: "settimana" }).click();
  await f.getByLabel("Data di inizio").fill("2031-03-03");
  await expect(f.getByText("rotazione")).toHaveCount(0);
  await f.getByRole("button", { name: "Crea" }).click();
  await page.getByRole("button", { name: "Proponi" }).click();
  await page.getByRole("button", { name: "Prepara la proposta" }).click();
  await page.getByRole("button", { name: "Usa questa proposta" }).click();
  await expect(page.getByRole("button", { name: "Regole ok" })).toBeVisible();
  await expect(casella(page, "Anna", "lunedì 3 marzo")).toHaveAccessibleName(/Riposo/);
  expect((await turniDi(idPiano(page))).filter((t) => t.name !== "Riposo")).toHaveLength(20);
});

test("chi non può creare team non apre il catalogo", async ({ page }) => {
  await apri(page, await creaUtente(), "/nuovo/polizia");
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Nuovo team" })).toHaveCount(0);
});
