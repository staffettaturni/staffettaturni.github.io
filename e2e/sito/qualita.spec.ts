import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { aggiungiMembro, apri, creaPiano, creaTeam, creaUtente, LUN, metti, piu, pubblica } from "../aiuto";

// Regole di accessibilità WCAG A e AA, e nessun errore nella console, su ogni pagina.
async function pulita(page: Page, dove: string) {
  await expect(page.getByText("Caricamento…")).toHaveCount(0);
  await page.waitForTimeout(400);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .disableRules(["label-content-name-mismatch"]) // le caselle mostrano la sigla e si chiamano col nome intero del turno: è voluto
    .analyze();
  expect.soft(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`), dove).toEqual([]);
}
const errori = (page: Page) => { const e: string[] = []; page.on("pageerror", (x) => e.push(x.message)); page.on("console", (m) => { if (m.type() === "error") e.push(m.text()); }); return e; };

for (const tema of ["light", "dark"] as const) {
  test(`pagine pubbliche accessibili e senza errori (${tema})`, async ({ page }) => {
    const e = errori(page);
    await page.emulateMedia({ colorScheme: tema, reducedMotion: "reduce" });
    await page.goto("/"); await pulita(page, "vetrina");
    await page.goto("/#/accedi"); await pulita(page, "accesso");
    await page.goto("/privacy.html"); await pulita(page, "privacy");
    expect(e).toEqual([]);
  });

  test(`pagine interne accessibili e senza errori (${tema}) @telefono`, async ({ page }) => {
    test.setTimeout(90_000);
    const sa = await creaUtente({ admin: true }), m = await creaUtente();
    const s = await creaTeam(sa, "ristorazione"), f = await creaTeam(sa, "farmacia"); await aggiungiMembro(s, m, s.persone[0].id);
    const p = await creaPiano(s, LUN, piu(LUN, 6)); await metti(s, p, [[0, LUN, "Pranzo"], [1, LUN, "Riposo"]]); await pubblica(s, p);
    const pf = await creaPiano(f, LUN, piu(LUN, 6)); await metti(f, pf, [[0, LUN, "Riposo"], [1, LUN, "Reperibile"]]);
    await m.api.rpc("create_member_request", { p_team: s.id, p_kind: "off", p_day: LUN });
    const e = errori(page);
    await page.emulateMedia({ colorScheme: tema, reducedMotion: "reduce" });
    await apri(page, sa);
    for (const via of ["/", "/nuovo", "/nuovo/polizia", "/nuovo/autobus", "/nuovo/supermercato", "/account", "/notifiche", "/admin", ...["piani", "persone", "turni", "regole", "richieste", "storico"].map((t) => `/team/${s.id}?tab=${t}`), `/team/${f.id}?tab=regole`, `/team/${s.id}/piano/${p}`, `/team/${f.id}/piano/${pf}`]) {
      await page.goto(`/#${via}`);
      await pulita(page, via);
    }
    await page.goto(`/#/team/${s.id}?tab=persone`);
    await page.getByRole("button", { name: "Aggiungi", exact: true }).click(); await pulita(page, "scheda persona");
    expect(e).toEqual([]);
  });
}

test("un errore in una pagina non lascia lo schermo bianco", async ({ page }) => {
  const u = await creaUtente({ planner: true }), s = await creaTeam(u);
  await page.route("**/rest/v1/plans?*", (r) => r.fulfill({ json: [{ id: "x", name: {}, start_date: LUN, end_date: LUN, current_version: 0 }] }));
  await apri(page, u, `/team/${s.id}`);
  await expect(page.getByRole("heading", { name: "Qualcosa è andato storto" })).toBeVisible();
  await page.getByRole("link", { name: "Account" }).first().click();
  await expect(page.getByRole("heading", { name: "Cambia password" })).toBeVisible();
});

test.describe("app installata", () => {
  test.use({ serviceWorkers: "allow" });
  test("senza rete la pagina si apre lo stesso, e i dati non finiscono in memoria", async ({ page, context }) => {
    await page.goto("/");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const chiavi = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
    expect(chiavi.length).toBeGreaterThan(1);
    expect(chiavi.filter((u) => /\/(rest|auth|functions)\/v1/.test(u))).toEqual([]);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // un file che manca resta mancante: non torna la pagina iniziale al suo posto
    expect(await page.evaluate(() => fetch("./non-esiste.js").then(() => "risposta", () => "errore"))).toBe("errore");
  });
});
