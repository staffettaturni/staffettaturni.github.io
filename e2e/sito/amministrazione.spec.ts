import { expect, test } from "@playwright/test";
import { anonimo, apri, creaTeam, creaUtente, finestra, sigla, sql } from "../aiuto";

const cerca = async (page: import("@playwright/test").Page, email: string) => {
  const campo = page.getByLabel("Cerca un utente");
  if (await campo.isVisible()) await campo.fill(email);
  await page.getByRole("button", { name: new RegExp(email) }).click();
};

test("solo l'amministratore vede «Utenti»", async ({ page }) => {
  const p = await creaUtente({ planner: true });
  await apri(page, p, "/admin");
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Utenti" })).toHaveCount(0);
});

test("invita un planner con i suoi limiti: le credenziali funzionano", async ({ page }) => {
  const sa = await creaUtente({ admin: true }), email = `inv-${sigla()}@prova.invalid`;
  await apri(page, sa, "/admin");
  await page.getByRole("button", { name: "Invita", exact: true }).click();
  const f = finestra(page, "Invita un utente");
  await expect(f.getByRole("button", { name: "Crea l'account" })).toBeDisabled();
  await f.getByLabel("Nome e cognome").fill("Paola Prova");
  await f.getByLabel("Mail").fill(email);
  await f.getByLabel("Tipo di account").selectOption("creator");
  await f.getByLabel("Calendari che può creare").fill("2");
  await f.getByLabel("Persone per calendario").fill("7");
  for (const c of ["Hostess", "Ricevimento", "Ristorazione", "Generico"]) await f.getByRole("button", { name: c, exact: true }).click();
  await f.getByRole("button", { name: "Crea l'account" }).click();
  const pw = (await f.locator("dd").nth(1).innerText()).trim();
  await f.getByRole("button", { name: "Fatto" }).click();
  expect((await anonimo().auth.signInWithPassword({ email, password: pw })).error).toBeNull();
  expect(await sql("select max_teams, max_people, categories from public.profiles where email = $1", [email])).toEqual([{ max_teams: 2, max_people: 7, categories: ["farmacia"] }]);
});

test("scheda utente: nome, mail, tipo, limiti, team, password, Authenticator, disabilita", async ({ page }) => {
  const [sa, p, u] = await Promise.all([creaUtente({ admin: true }), creaUtente({ planner: true }), creaUtente({ planner: true, nome: "Ugo Prova" })]);
  const t = await creaTeam(p), nuova = `m-${sigla()}@prova.invalid`;
  const riga = async () => (await sql<Record<string, unknown>>("select display_name, email, can_create_teams, max_people, disabled_at is not null as off, must_change_password from public.profiles where user_id = $1", [u.id]))[0];
  await apri(page, sa, "/admin");
  await cerca(page, u.email);
  const f = finestra(page, /^Ugo/);
  await f.getByLabel("Nome e cognome").fill("Ugo Nuovo");
  await f.getByRole("button", { name: "Salva" }).click();
  await expect.poll(async () => (await riga()).display_name).toBe("Ugo Nuovo");
  await expect(f.getByRole("button", { name: "Salva" })).toHaveCount(0);
  await f.getByLabel("Mail (nome utente)").fill(nuova);
  await f.getByRole("button", { name: "Salva" }).click();
  await expect.poll(async () => (await riga()).email).toBe(nuova);
  await expect(f.getByRole("button", { name: "Salva" })).toHaveCount(0);
  expect((await anonimo().auth.signInWithPassword({ email: nuova, password: u.password })).error).toBeNull();
  await f.getByLabel("Persone per calendario").fill("9");
  await f.getByRole("button", { name: "Salva i limiti" }).click();
  await expect.poll(async () => (await riga()).max_people).toBe(9);

  await f.getByLabel("Aggiungi a un team").selectOption({ label: t.nome });
  await f.getByLabel("Persona dei piani").selectOption({ label: "È Bruno nei piani" });
  await f.getByRole("button", { name: "Aggiungi" }).click();
  const ruolo = f.getByLabel(`Ruolo in ${t.nome}`);
  await expect(ruolo).toHaveValue("member");
  await ruolo.selectOption("planner");
  await expect.poll(async () => sql("select role, person_id from public.team_memberships where user_id = $1 and deleted_at is null", [u.id])).toEqual([{ role: "planner", person_id: t.persone[1].id }]);
  await f.getByRole("button", { name: "Togli" }).click();
  await expect(f.getByText("In nessun team.")).toBeVisible();

  await f.getByRole("button", { name: "Azzera l'Authenticator" }).click();
  await finestra(page, "Azzerare l'Authenticator?").getByRole("button", { name: "Azzera" }).click();
  await expect.poll(async () => sql("select 1 from auth.mfa_factors where user_id = $1", [u.id])).toHaveLength(0);
  await f.getByRole("button", { name: "Disabilita l'accesso" }).click();
  await finestra(page, "Disabilitare l'accesso?").getByRole("button", { name: "Disabilita" }).click();
  await expect(f.getByRole("button", { name: "Riattiva l'accesso" })).toBeVisible();
  expect((await riga()).off).toBe(true);
  await f.getByRole("button", { name: "Riattiva l'accesso" }).click();
  await finestra(page, "Riattivare l'accesso?").getByRole("button", { name: "Riattiva" }).click();
  await expect.poll(async () => (await riga()).off).toBe(false);
  await f.getByLabel("Tipo di account").selectOption("member");
  await expect.poll(async () => (await riga()).can_create_teams).toBe(false);
  await f.getByRole("button", { name: "Reimposta la password" }).click();
  await finestra(page, "Reimpostare la password?").getByRole("button", { name: "Reimposta" }).click();
  await expect(f.getByText("Consegnale tu")).toBeVisible();
  expect((await riga()).must_change_password).toBe(true);
});

test("eliminazione definitiva: mostra cosa sparisce e vuole la mail riscritta", async ({ page }) => {
  const [sa, p] = await Promise.all([creaUtente({ admin: true }), creaUtente({ planner: true, nome: "Elio Prova" })]);
  const t = await creaTeam(p);
  await apri(page, sa, "/admin");
  await cerca(page, p.email);
  await page.getByRole("button", { name: "Elimina per sempre…" }).click();
  const f = finestra(page, "Eliminare per sempre?");
  await expect(f.getByText(t.nome)).toBeVisible();
  await expect(f.getByRole("button", { name: "Elimina tutto" })).toBeDisabled();
  await f.getByLabel(/Per confermare scrivi/).fill(p.email);
  await f.getByRole("button", { name: "Elimina tutto" }).click();
  await expect(f).toHaveCount(0);
  expect(await sql("select 1 from public.teams where id = $1", [t.id])).toHaveLength(0);
});

test("calendari: cambia titolare e numero massimo di persone", async ({ page }) => {
  const [sa, a, b] = await Promise.all([creaUtente({ admin: true }), creaUtente({ planner: true }), creaUtente({ planner: true, nome: `Bea ${sigla()}` })]);
  const t = await creaTeam(a);
  await apri(page, sa, "/admin");
  await page.getByRole("tab", { name: "Calendari" }).click();
  const riga = page.getByRole("listitem").filter({ hasText: t.nome });
  await riga.getByLabel("Titolare").selectOption({ label: b.nome });
  await expect.poll(async () => (await sql("select owner_id from public.teams where id = $1", [t.id]))[0]).toEqual({ owner_id: b.id });
  await riga.getByLabel("Max persone").fill("33");
  await riga.getByLabel("Max persone").blur();
  await expect(riga.getByText("3 persone su 33")).toBeVisible();
  await riga.getByRole("link", { name: new RegExp(t.nome) }).click();
  await expect(page.getByRole("heading", { name: t.nome })).toBeVisible();
});

test("richieste dalla vetrina: si segnano gestite e si eliminano", async ({ page }) => {
  const sa = await creaUtente({ admin: true }), email = `g-${sigla()}@prova.example`;
  await apri(page, sa, "/admin");
  await sql("insert into public.contact_requests(email, message) values ($1, 'vorrei informazioni')", [email]);
  await page.getByRole("tab", { name: "Richieste" }).click();
  const riga = page.getByRole("listitem").filter({ hasText: email });
  await riga.getByRole("button", { name: "Segna gestita" }).click();
  await expect(riga.getByRole("button", { name: "Da gestire" })).toBeVisible();
  await riga.getByRole("button", { name: "Elimina" }).click();
  await finestra(page, "Eliminare la richiesta?").getByRole("button", { name: "Elimina" }).click();
  await expect(riga).toHaveCount(0);
});
