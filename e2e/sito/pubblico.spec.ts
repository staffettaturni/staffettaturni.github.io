import { expect, test } from "@playwright/test";
import { sigla, sql } from "../aiuto";

test("vetrina: i due pulsanti portano al modulo e «Accedi» all'accesso @telefono", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("I turni della settimana");
  for (const b of ["Richiedi l'accesso", "Fissa un incontro"]) {
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole("button", { name: b }).click();
    await expect(page.getByLabel("La tua mail")).toBeInViewport();
  }
  await expect(page.getByRole("link", { name: "Informativa sulla privacy" })).toHaveAttribute("href", "./privacy.html");
  await page.getByRole("link", { name: "Accedi" }).click();
  await expect(page.getByLabel("Mail")).toBeVisible();
});

test("vetrina: la demo si tocca, i passi cambiano e la cena scoperta si colora", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Controlli e ritocchi" }).click();
  await expect(page.getByText("Se qualcosa non torna lo vedi subito.")).toBeVisible();
  const conta = page.getByText("1/2");
  await expect(conta).toHaveCount(0);
  await page.getByRole("button", { name: "Bruno, lun: cambia turno" }).click();
  await expect(conta).toHaveCount(1);
  await page.getByRole("button", { name: "Ognuno ha i suoi turni" }).click();
  await expect(page.getByText("I miei turni")).toBeVisible();
});

test("contatti: richiesta inviata e salvata; messaggio troppo corto fermato; servizio giù spiegato", async ({ page }) => {
  const email = `v-${sigla()}@prova.example`;
  await page.goto("/");
  await page.getByLabel("La tua mail").fill(email);
  await page.getByLabel("Cosa ti serve").fill("ehi");
  await page.getByRole("button", { name: "Invia la richiesta" }).click();
  await expect(page.getByRole("button", { name: "Invia la richiesta" })).toBeVisible();
  expect(await sql("select 1 from public.contact_requests where email = $1", [email])).toHaveLength(0);
  await page.getByLabel("Cosa ti serve").fill("Siamo in dieci e facciamo i turni");
  await page.route("**/functions/v1/contact", (r) => r.abort());
  await page.getByRole("button", { name: "Invia la richiesta" }).click();
  await expect(page.getByRole("alert")).toContainText("Connessione assente");
  await page.unroute("**/functions/v1/contact");
  // il limite di richieste per indirizzo è provato in e2e/api: qui si riparte da zero
  await sql("delete from public.contact_requests where email like $1", ["%@prova.%"]);
  await page.getByRole("button", { name: "Invia la richiesta" }).click();
  await expect(page.getByRole("status")).toContainText("Richiesta inviata");
  expect(await sql("select message from public.contact_requests where email = $1", [email])).toEqual([{ message: "Siamo in dieci e facciamo i turni" }]);
});

test("senza accesso ogni pagina interna riporta alla vetrina", async ({ page }) => {
  for (const p of ["/admin", "/account", "/notifiche", "/team/00000000-0000-4000-8000-000000000000", "/boh"]) {
    await page.goto(`/#${p}`);
    await expect(page.getByRole("link", { name: "Accedi" })).toBeVisible();
    await page.goto("about:blank");
  }
});

test("la pagina non si apre dentro un altro sito e non chiama indirizzi estranei", async ({ page, baseURL }) => {
  const fuori: string[] = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (!["localhost", "127.0.0.1"].includes(u.hostname) && u.protocol.startsWith("http")) fuori.push(r.url()); });
  await page.goto("/privacy.html");
  await expect(page.locator("body")).toContainText("Staffetta");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(fuori).toEqual([]);
  await page.route("http://localhost:5173/cornice", (r) => r.fulfill({ contentType: "text/html", body: `<iframe sandbox="allow-scripts allow-same-origin" src="${baseURL}/"></iframe>` }));
  await page.goto("/cornice");
  await page.waitForTimeout(1000);
  await expect(page.frameLocator("iframe").getByRole("heading", { level: 1 })).toBeHidden();
});
