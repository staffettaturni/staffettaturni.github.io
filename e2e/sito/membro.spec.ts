import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { aggiungiMembro, apri, creaPiano, creaTeam, creaUtente, finestra, metti, oggi, piu, pubblica, sql } from "../aiuto";

const monta = async (preset = "7x24") => {
  const [p, m] = await Promise.all([creaUtente({ planner: true }), creaUtente({ nome: "Anna Prova" })]);
  const s = await creaTeam(p, preset); await aggiungiMembro(s, m, s.persone[0].id);
  return { s, p, m };
};
const senzaScorrimento = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("i miei turni: oggi e domani, solo dai piani pubblicati e non archiviati @telefono", async ({ page }) => {
  const { s, m } = await monta();
  const buono = await creaPiano(s, oggi(), piu(oggi(), 6), "Buono"), bozza = await creaPiano(s, oggi(), piu(oggi(), 6), "Bozza"), via = await creaPiano(s, oggi(), piu(oggi(), 6), "Via");
  await metti(s, buono, [[0, oggi(), "Mattina"], [0, piu(oggi(), 1), "Notte"], [1, oggi(), "Pomeriggio"]]);
  await metti(s, bozza, [[0, oggi(), "Reperibilità"]]);
  await metti(s, via, [[0, oggi(), "Ferie"]]);
  await pubblica(s, buono); await pubblica(s, via);
  await s.planner.api.from("plans").update({ deleted_at: new Date().toISOString() }).eq("id", via);
  await apri(page, m);
  const righe = page.getByRole("region", { name: "I miei turni" }).or(page.locator("section").first()).getByRole("listitem");
  await expect(righe).toHaveCount(2);
  await expect(righe.first()).toContainText("Oggi"); await expect(righe.first()).toContainText("06:00-14:00");
  await expect(righe.nth(1)).toContainText("Domani"); await expect(righe.nth(1)).toContainText("22:00-06:00");
  await senzaScorrimento(page);
  await page.getByRole("link", { name: new RegExp(s.nome) }).click();
  await expect(page.getByRole("button", { name: /^Buono/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Bozza|Via)/ })).toHaveCount(0);
});

test("farmacia: i miei turni e il calendario hanno l'orario della casella", async ({ page }) => {
  const { s, m } = await monta("farmacia");
  const p = await creaPiano(s, oggi(), piu(oggi(), 6)); await metti(s, p, [[0, oggi(), "Turno"]]);
  await sql("update public.assignments set start_time = '09:00', end_time = '12:30', start_time2 = '16:00', end_time2 = '19:30' where plan_id = $1", [p]);
  await pubblica(s, p);
  await apri(page, m);
  await expect(page.getByText("09:00-12:30 e 16:00-19:30")).toBeVisible();
  await page.goto(`/#/team/${s.id}`);
  await page.getByRole("button", { name: /Piano di prova/ }).click();
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Aggiungi al calendario" }).click()]);
  expect(readFileSync(await d.path(), "utf8").match(/BEGIN:VEVENT/g)).toHaveLength(2);
});

test("piano pubblicato: i miei turni, tutto il team, giorno, griglia, cambi evidenziati, file del calendario @telefono", async ({ page }) => {
  const { s, m } = await monta();
  const g = oggi(), p = await creaPiano(s, g, piu(g, 6));
  await metti(s, p, [[0, g, "Mattina"], [1, g, "Notte"]]); await pubblica(s, p);
  await metti(s, p, [[0, piu(g, 2), "Notte"]]); await pubblica(s, p, "Scambio di turno");
  await apri(page, m, `/team/${s.id}`);
  await page.getByRole("button", { name: /Piano di prova/ }).click();
  await expect(page.getByLabel("Persona")).toHaveValue(s.persone[0].id);
  await expect(page.getByText("Nota del planner: Scambio di turno")).toBeVisible();
  await expect(page.getByText("16 ore · 1 notti nel periodo")).toBeVisible();
  await expect(page.getByText("cambiato rispetto alla versione 1")).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Aggiungi al calendario" }).click()]);
  expect(d.suggestedFilename()).toBe(`turni-anna-${g}.ics`);
  const ics = readFileSync(await d.path(), "utf8");
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(ics).toContain(`SUMMARY:Mattina · ${s.nome}`);
  await page.getByRole("tab", { name: "Griglia" }).click();
  await expect(page.getByRole("row", { name: /^Bruno/ }).first()).toBeVisible();
  await senzaScorrimento(page);
  await page.getByRole("tab", { name: "Giorno" }).click();
  await page.getByRole("button", { name: "Bruno", exact: true }).click();
  await expect(page.getByText("8 ore · 1 notti nel periodo")).toBeVisible();
  await page.getByLabel("Persona").selectOption("");
  await expect(page.getByRole("button", { name: "Aggiungi al calendario" })).toHaveCount(0);
});

test("richiesta: il membro chiede, il planner accetta e poi toglie, le notifiche arrivano a tutti e due @telefono", async ({ page, browser }, info) => {
  const { s, p, m } = await monta();
  await apri(page, m, `/team/${s.id}?tab=richieste`);
  const invia = page.getByRole("button", { name: "Invia la richiesta" });
  await page.getByRole("button", { name: "Ferie" }).click();
  await page.getByLabel("Dal giorno").fill(piu(oggi(), -2)); await expect(invia).toBeDisabled();
  await page.getByLabel("Dal giorno").fill(piu(oggi(), 10));
  await page.getByLabel(/^Al giorno/).fill(piu(oggi(), 8)); await expect(invia).toBeDisabled();
  await page.getByLabel(/^Al giorno/).fill(piu(oggi(), 12));
  await page.getByLabel("Nota (facoltativa)").fill("matrimonio");
  await invia.click();
  await expect(page.getByText("Inviata: il planner riceve una notifica.")).toBeVisible();
  await expect(page.getByText("In attesa")).toBeVisible();
  // una seconda, annullata da chi l'ha fatta
  await page.getByRole("button", { name: "Solo mattina" }).click();
  await invia.click();
  const seconda = page.getByRole("listitem").filter({ hasText: "Solo mattina" });
  await seconda.getByRole("button", { name: "Annulla la richiesta" }).click();
  await expect(seconda.getByText("Annullata")).toBeVisible();

  const c2 = await browser.newContext({ ...info.project.use, baseURL: "http://localhost:5173" }), q = await c2.newPage();
  await apri(q, p);
  await q.getByRole("link", { name: /^Notifiche, \d da leggere/ }).click();
  await q.getByRole("link", { name: /Ferie.*matrimonio|matrimonio/ }).first().click();
  await expect(q.getByRole("tab", { name: "Richieste (1)" })).toHaveAttribute("aria-selected", "true");
  await q.getByRole("button", { name: "Accetta" }).click();
  await finestra(q, "Accettare la richiesta?").getByLabel(/^Nota per/).fill("auguri");
  await finestra(q, "Accettare la richiesta?").getByRole("button", { name: "Accetta" }).click();
  await expect(q.getByText("Accettata", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Nota del planner: «auguri»")).toBeVisible();
  await q.getByRole("button", { name: "Togli" }).click();
  await finestra(q, "Togliere la richiesta?").getByRole("button", { name: "Togli" }).click();
  await expect(q.getByText("Tolta dal planner")).toBeVisible();
  await c2.close();
  await page.goto("/#/notifiche");
  await page.reload();
  await expect(page.getByText("Richiesta accettata")).toBeVisible();
  await expect(page.getByText("Richiesta tolta dal planner")).toBeVisible();
});

test("richiesta accettata: nel piano vale come esigenza e il planner la può togliere da lì", async ({ page }) => {
  const { s, p, m } = await monta("ricevimento"), g = piu(oggi(), 3);
  const { data: id } = await m.api.rpc("create_member_request", { p_team: s.id, p_kind: "ferie", p_day: g });
  await p.api.rpc("answer_member_request", { p_id: id, p_accept: true });
  const pl = await creaPiano(s, oggi(), piu(oggi(), 6)); await metti(s, pl, [[0, g, "Mattina"]]);
  await apri(page, p, `/team/${s.id}/piano/${pl}`);
  await page.getByRole("button", { name: /da sistemare/ }).click();
  await expect(finestra(page, "Controllo delle regole")).toContainText(/Anna.*ferie/i);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Esigenze e richieste/ }).click();
  await page.getByText("Chieste dai membri e accettate").scrollIntoViewIfNeeded();
  await page.getByRole("listitem").filter({ hasText: "Ferie" }).getByRole("button", { name: "Togli" }).click();
  await finestra(page, "Togliere la richiesta accettata?").getByRole("button", { name: "Togli" }).click();
  await expect(page.getByText("Chieste dai membri e accettate")).toHaveCount(0);
});

test("notifiche: restano evidenziate mentre si leggono, lette quando si esce", async ({ page }) => {
  const { s, m } = await monta(), p = await creaPiano(s, oggi(), piu(oggi(), 6)); await metti(s, p, [[0, oggi(), "Mattina"]]); await pubblica(s, p);
  const lette = async () => (await sql<{ n: number }>("select count(*)::int as n from public.notifications where user_id = $1 and read_at is not null", [m.id]))[0].n;
  await apri(page, m);
  await page.getByRole("link", { name: "Notifiche, 1 da leggere" }).first().click();
  await expect(page.getByRole("button", { name: "Segna tutte come lette" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(1500);
  expect(await lette()).toBe(0);
  await expect(page.getByRole("button", { name: "Segna tutte come lette" })).toBeVisible();
  await page.getByRole("button", { name: "Indietro" }).click();
  await expect(page.getByRole("link", { name: "Notifiche", exact: true }).first()).toBeVisible();
  expect(await lette()).toBe(1);
});

test("storico: mese, persona, pubblicazioni, anche dei piani archiviati", async ({ page }) => {
  const { s, m } = await monta(), p = await creaPiano(s, oggi(), oggi(), "Giornata");
  await metti(s, p, [[0, oggi(), "Mattina"], [1, oggi(), "Notte"]]); await pubblica(s, p); await pubblica(s, p, "Seconda");
  await s.planner.api.from("plans").update({ deleted_at: new Date().toISOString() }).eq("id", p);
  await apri(page, m, `/team/${s.id}?tab=storico`);
  await expect(page.getByRole("row", { name: /^Bruno/ })).toBeVisible();
  await expect(page.getByText("Nota: Seconda")).toBeVisible();
  await expect(page.getByText(/^Giornata · versione/)).toHaveCount(2);
  await page.getByLabel("Persona").selectOption({ label: "Anna" });
  await expect(page.getByRole("row", { name: /^Bruno/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Mese precedente" }).click();
  await expect(page.getByText("Nessun turno pubblicato in questo mese.")).toBeVisible();
});

test("telefono: la barra in basso porta dappertutto @telefono", async ({ page, isMobile }) => {
  const sa = await creaUtente({ admin: true });
  await apri(page, sa);
  const nav = page.getByRole("navigation").filter({ visible: true }).last();
  await nav.getByRole("link", { name: "Utenti" }).click();
  await expect(page.getByRole("heading", { name: "Utenti" })).toBeVisible();
  await senzaScorrimento(page);
  await nav.getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("heading", { name: "Cambia password" })).toBeVisible();
  await nav.getByRole("link", { name: "Turni e team" }).click();
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
  if (isMobile) expect((await nav.boundingBox())!.y).toBeGreaterThan(500);
});
