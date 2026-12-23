import { expect, test } from "@playwright/test";
import { apri, creaTeam, creaUtente, finestra } from "../aiuto";

test("invito: il planner invita e ritira, la persona accetta o rifiuta dalla pagina iniziale @telefono", async ({ page, browser }, info) => {
  const [p, u] = await Promise.all([creaUtente({ planner: true }), creaUtente()]), t = await creaTeam(p);
  await apri(page, p, `/team/${t.id}?tab=persone`);
  const invita = async (persona?: string) => {
    await page.getByRole("button", { name: "Invita un account esistente" }).click();
    const f = finestra(page, "Invita un account esistente");
    await f.getByLabel("Mail").fill(u.email);
    if (persona) await f.getByLabel(/È questa persona/).selectOption({ label: persona });
    await f.getByRole("button", { name: "Invita" }).click();
    await expect(f).toHaveCount(0);
  };
  const riga = page.getByRole("listitem").filter({ hasText: u.email });
  await invita();
  await expect(riga).toContainText("In attesa");
  await riga.getByRole("button", { name: "Ritira l'invito" }).click();
  await expect(riga).toHaveCount(0);
  await invita("Anna");

  const c = await browser.newContext({ ...info.project.use, baseURL: "http://localhost:5173" }), q = await c.newPage();
  await apri(q, u);
  await expect(q.getByText("ti invita come membro, nei piani sei Anna")).toBeVisible();
  await q.getByRole("button", { name: "Rifiuta" }).click();
  await expect(q.getByRole("heading", { name: "Inviti" })).toHaveCount(0);
  await page.reload();
  await expect(riga).toContainText("Rifiutato");
  await invita("Anna");
  await q.goto("/#/notifiche"); await q.reload();
  await q.getByRole("link", { name: new RegExp(`Invito nel team ${t.nome}`) }).first().click();
  await q.getByRole("button", { name: "Accetta" }).click();
  await expect(q.getByRole("link", { name: new RegExp(t.nome) })).toBeVisible();
  await expect(q.getByRole("heading", { name: "Inviti" })).toHaveCount(0);
  await c.close();
  await page.reload();
  await expect(riga).toContainText("nei piani come Anna");
  await expect(page.getByRole("link", { name: /^Notifiche, \d da leggere/ }).first()).toBeVisible();
});
