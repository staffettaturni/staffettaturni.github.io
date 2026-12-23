import { expect, test } from "@playwright/test";
import { aggiungiMembro, apri, creaTeam, creaUtente, entra, finestra, scriviCodice, sql } from "../aiuto";

test("membro: password sbagliata, poi giusta, poi esce @telefono", async ({ page }) => {
  const u = await creaUtente();
  await page.goto("/#/accedi");
  await page.getByLabel("Mail").fill(u.email.toUpperCase());
  await page.getByLabel("Password").fill("sbagliata sbagliata");
  await page.getByRole("button", { name: "Entra" }).click();
  await expect(page.getByRole("alert")).toHaveText("Mail o password sbagliate.");
  await page.getByLabel("Password").fill(u.password);
  await page.getByRole("button", { name: "Entra" }).click();
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
  await page.goto("/#/account");
  await page.getByRole("button", { name: "Esci" }).click();
  await expect(page.getByRole("link", { name: "Accedi" })).toBeVisible();
});

test("primo accesso del planner: password provvisoria, Authenticator, poi dentro", async ({ page }) => {
  const u = await creaUtente({ planner: true, mfa: false, provvisoria: true });
  await page.goto("/#/accedi");
  await page.getByLabel("Mail").fill(u.email);
  await page.getByLabel("Password").fill(u.password);
  await page.getByRole("button", { name: "Entra" }).click();
  await expect(page.getByRole("heading", { name: "Collega l'app Authenticator" })).toBeVisible();
  await expect(page.getByAltText("Codice QR per l'app Authenticator")).toBeVisible();
  await page.getByRole("button", { name: /Inserisci la chiave a mano/ }).click();
  const secret = (await page.locator("p.mono.break-all").innerText()).trim();
  await page.getByLabel("Codice a 6 cifre").fill("000000");
  await page.getByRole("button", { name: "Conferma" }).click();
  await expect(page.getByRole("alert")).toContainText("Codice sbagliato o scaduto");
  await scriviCodice(page, secret, "Conferma");

  await expect(page.getByRole("heading", { name: "Scegli la tua password" })).toBeVisible();
  const prova = async (a: string, b: string) => { await page.getByLabel("Nuova password").fill(a); await page.getByLabel("Ripetila").fill(b); await page.getByRole("button", { name: "Salva la password" }).click(); };
  await prova("corta", "corta"); await expect(page.getByRole("alert")).toHaveText("Almeno 12 caratteri.");
  await prova("una frase di prova", "un'altra frase qui"); await expect(page.getByRole("alert")).toHaveText("Le due password non coincidono.");
  await prova(u.password, u.password); await expect(page.getByRole("alert")).toContainText("diversa");
  await prova("una frase tutta nuova", "una frase tutta nuova");
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
  expect(await sql("select must_change_password from public.profiles where user_id = $1", [u.id])).toEqual([{ must_change_password: false }]);
});

test("planner: alla seconda volta serve il codice, e dopo si arriva dove si voleva andare", async ({ page }) => {
  const u = await creaUtente({ planner: true });
  await page.goto("/#/account");
  await page.getByRole("link", { name: "Accedi" }).click();
  await page.getByLabel("Mail").fill(u.email);
  await page.getByLabel("Password").fill(u.password);
  await page.getByRole("button", { name: "Entra" }).click();
  await expect(page.getByRole("heading", { name: "Codice dell'Authenticator" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Entra", exact: true })).toBeDisabled();
  await scriviCodice(page, u.secret!, "Entra");
  await expect(page.getByRole("heading", { name: "Cambia password" })).toBeVisible();
});

test("disabilitato mentre è dentro: esce da solo e legge il perché", async ({ page }) => {
  const u = await creaUtente();
  await entra(page, u);
  await sql("update public.profiles set disabled_at = now() where user_id = $1", [u.id]);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading", { name: "Accesso disabilitato" })).toBeVisible();
});

test("se la rete cade non si viene buttati fuori", async ({ page, context }) => {
  const u = await creaUtente();
  await apri(page, u);
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(3000);
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
  await context.setOffline(false);
  // apertura con il servizio irraggiungibile: si può riprovare, senza rifare l'accesso
  await page.route("**/rest/v1/rpc/my_profile", (r) => r.abort());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Non riesco a collegarmi" })).toBeVisible();
  await page.unroute("**/rest/v1/rpc/my_profile");
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByRole("heading", { name: "I miei turni" })).toBeVisible();
});

test("sullo stesso dispositivo il secondo utente non vede i dati del primo", async ({ page }) => {
  const [p, a, b] = await Promise.all([creaUtente({ planner: true }), creaUtente(), creaUtente()]);
  const t = await creaTeam(p); await aggiungiMembro(t, a, t.persone[0].id);
  await entra(page, a);
  await expect(page.getByRole("link", { name: new RegExp(t.nome) })).toBeVisible();
  await page.getByRole("link", { name: "Account" }).first().click();
  await page.getByRole("button", { name: "Esci" }).click();
  await page.getByRole("link", { name: "Accedi" }).click();
  // le risposte tardano: se la memoria non è stata svuotata si vedrebbero quelle vecchie
  await page.route("**/rest/v1/team_memberships*", async (r) => { await new Promise((k) => setTimeout(k, 1500)); await r.continue(); });
  await page.getByLabel("Mail").fill(b.email);
  await page.getByLabel("Password").fill(b.password);
  await page.getByRole("button", { name: "Entra" }).click();
  await expect(page.getByText("Caricamento…")).toBeVisible();
  await expect(page.getByText(t.nome)).toHaveCount(0);
  await expect(page.getByText("Non fai ancora parte di un team")).toBeVisible();
});

test("account: cambia password, poi si cancella solo scrivendo CANCELLA @telefono", async ({ page }) => {
  const u = await creaUtente({ nome: "Teresa Prova" });
  await apri(page, u, "/account");
  await expect(page.getByRole("heading", { name: "Teresa Prova" })).toBeVisible();
  await page.getByLabel("Nuova password").fill("un'altra bella frase");
  await page.getByLabel("Ripetila").fill("un'altra bella frase");
  await page.getByRole("button", { name: "Salva la password" }).click();
  await expect(page.getByText("Password cambiata.")).toBeVisible();
  await page.getByRole("button", { name: "Cancella l'account" }).click();
  const f = finestra(page, "Cancellare l'account?"), ok = f.getByRole("button", { name: "Cancella definitivamente" });
  await expect(ok).toBeDisabled();
  await f.getByLabel("Scrivi CANCELLA").fill("cancella");
  await expect(ok).toBeDisabled();
  await f.getByLabel("Scrivi CANCELLA").fill("CANCELLA");
  await ok.click();
  await expect(page.getByRole("link", { name: "Accedi" })).toBeVisible();
  expect(await sql("select 1 from auth.users where id = $1", [u.id])).toHaveLength(0);
});

test("il titolare di un calendario legge perché non può cancellarsi", async ({ page }) => {
  const u = await creaUtente({ planner: true }); await creaTeam(u);
  await apri(page, u, "/account");
  await page.getByRole("button", { name: "Cancella l'account" }).click();
  await page.getByLabel("Scrivi CANCELLA").fill("CANCELLA");
  await page.getByRole("button", { name: "Cancella definitivamente" }).click();
  await expect(page.getByRole("alert")).toContainText("Sei titolare di un calendario");
});
