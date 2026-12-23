import { expect, test } from "@playwright/test";
import { aggiungiMembro, anonimo, apri, creaPiano, creaTeam, creaUtente, finestra, LUN, metti, piu, sigla, sql } from "../aiuto";

test("nuovo team per ogni tipo di lavoro, poi si rinomina", async ({ page }) => {
  const u = await creaUtente({ planner: true, max_teams: 10 });
  const tipi: [string, string, string[]][] = [
    ["Hotel con più ristoranti", "Servizi", []], ["Ricevimento", "Turni", ["Mattina", "Pomeriggio", "Notte"]], ["Ristorante", "Turni", ["Pranzo", "Cena", "Spezzato"]],
    ["Service desk 24 ore su 24", "Turni", ["Mattina", "Notte", "Reperibilità"]], ["Negozio", "Turni", ["Apertura", "Chiusura"]], ["Da zero", "Turni", ["Riposo"]],
  ];
  await apri(page, u);
  for (const [tipo, scheda, turni] of tipi) {
    await page.goto("/#/");
    await page.getByRole("link", { name: "Nuovo team" }).click();
    const nome = `T ${sigla()}`;
    await page.getByRole("link", { name: new RegExp(`^${tipo}`) }).first().click();
    await expect(page.getByRole("heading", { name: tipo, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Crea il team" })).toBeDisabled();
    await page.getByLabel("Nome del team").fill(nome);
    await page.getByRole("button", { name: "Crea il team" }).click();
    await expect(page.getByRole("heading", { name: nome })).toBeVisible();
    await page.getByRole("tab", { name: scheda, exact: true }).click();
    for (const t of turni) await expect(page.getByRole("button", { name: new RegExp(t) }).first()).toBeVisible();
  }
  await page.getByRole("button", { name: "Cambia il nome del team" }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Nome nuovo");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("heading", { name: "Nome nuovo" })).toBeVisible();
});

test("si vedono solo i tipi di calendario concessi e il limite si spiega", async ({ page }) => {
  const u = await creaUtente({ planner: true, max_teams: 1, categories: ["farmacia"] });
  await apri(page, u);
  for (const giro of [1, 2]) {
    await page.goto("/#/nuovo");
    await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
    await page.getByRole("link", { name: /^Farmacia/ }).click();
    await page.getByLabel("Nome del team").fill(`F ${giro}`);
    await page.getByRole("button", { name: "Crea il team" }).click();
    if (giro === 1) await expect(page.getByRole("heading", { name: "F 1" })).toBeVisible();
    else await expect(page.getByRole("alert")).toContainText("limite di calendari");
  }
});

test("persone: aggiungi, scheda completa, «Sono io», togli", async ({ page }) => {
  const u = await creaUtente({ planner: true }), t = await creaTeam(u, "ricevimento", ["Anna"]);
  await apri(page, u, `/team/${t.id}?tab=persone`);
  await expect(page.getByText("1 persona", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Aggiungi", exact: true }).click();
  let f = finestra(page, "Nuova persona");
  await expect(f.getByRole("button", { name: "Salva" })).toBeDisabled();
  await f.getByLabel("Nome", { exact: true }).fill("Dino");
  await f.getByLabel("Cognome (facoltativo)").fill("Verdi");
  await f.getByRole("button", { name: "Part time" }).click();
  await f.getByLabel(/^Responsabile/).check();
  await f.getByLabel(/^Notte/).uncheck();
  await f.getByLabel("Giorno della settimana").selectOption({ label: "Martedì" });
  await f.getByLabel("Quando lavora").selectOption({ label: "non lavora" });
  await f.getByLabel("Motivo").fill("corso");
  await f.getByRole("button", { name: "Aggiungi" }).click();
  await expect(f.getByText("Martedì: non lavora · corso")).toBeVisible();
  await f.getByLabel(/^Contatto/).fill("333 0000000");
  await f.getByRole("button", { name: "Salva" }).click();
  const riga = page.getByRole("button", { name: /^Dino Verdi/ });
  await expect(riga).toContainText("Responsabile · Part time · non fa 1 servizio · mar no · Senza account");
  await riga.click();
  f = finestra(page, "Modifica persona");
  await expect(f.getByLabel(/^Contatto/)).toHaveValue("333 0000000");
  await f.getByLabel("Cognome (facoltativo)").fill("Bianchi");
  await f.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("button", { name: /^Dino Bianchi/ })).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: "Anna" }).first().getByRole("button", { name: "Sono io" }).click();
  await expect(page.getByText("Sei tu")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sono io" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Dino Bianchi/ }).click();
  await finestra(page, "Modifica persona").getByRole("button", { name: "Togli", exact: true }).last().click();
  await finestra(page, "Togliere la persona?").getByRole("button", { name: "Togli" }).click();
  await expect(page.getByRole("button", { name: /^Dino/ })).toHaveCount(0);
});

test("accessi: crea, password provvisoria, ruolo, togli e ricrea; invita un account esistente", async ({ page }) => {
  const [u, altro] = await Promise.all([creaUtente({ planner: true }), creaUtente({ nome: "Gino Altrove" })]);
  const t = await creaTeam(u), email = `a-${sigla()}@prova.invalid`;
  await apri(page, u, `/team/${t.id}?tab=persone`);
  const crea = async (mail: string) => {
    await page.getByRole("listitem").filter({ hasText: /^Anna/ }).getByRole("button", { name: "Crea accesso" }).click();
    const f = finestra(page, "Accesso per Anna");
    await f.getByLabel("Mail").fill(mail);
    await f.getByRole("button", { name: "Crea" }).click();
    return f;
  };
  let f = await crea(email);
  const pw = (await f.locator("dd").nth(1).innerText()).trim();
  await f.getByRole("button", { name: "Fatto" }).click();
  expect((await anonimo().auth.signInWithPassword({ email, password: pw })).error).toBeNull();
  const riga = page.getByRole("listitem").filter({ hasText: email });
  await expect(riga).toContainText("nei piani come Anna");

  await riga.getByRole("button", { name: "Password" }).click();
  await finestra(page, "Reimpostare la password?").getByRole("button", { name: "Reimposta" }).click();
  const n = finestra(page, "Nuova password provvisoria");
  const pw2 = (await n.locator("dd").nth(1).innerText()).trim();
  expect(pw2).not.toBe(pw);
  await n.getByRole("button", { name: "Fatto" }).click();

  await riga.getByRole("combobox").selectOption("planner");
  await expect(riga.getByRole("button", { name: "Password" })).toHaveCount(0);
  await riga.getByRole("button", { name: "Togli" }).click();
  await finestra(page, "Togliere dal team?").getByRole("button", { name: "Togli" }).click();
  await expect(riga).toHaveCount(0);
  // la persona è di nuovo libera; la mail invece ha già un account
  f = await crea(email);
  await expect(f.getByRole("alert")).toHaveText("Questa mail ha già un account");
  await f.getByRole("button", { name: "Annulla" }).click();

  await page.getByRole("button", { name: "Invita un account esistente" }).click();
  const g = finestra(page, "Invita un account esistente");
  await g.getByLabel("Mail").fill(altro.email);
  await g.getByLabel(/È questa persona/).selectOption({ label: "Bruno" });
  await g.getByRole("button", { name: "Invita" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: altro.email })).toContainText("In attesa");
  expect(await sql("select 1 from public.team_memberships where team_id = $1 and user_id = $2", [t.id, altro.id])).toHaveLength(0);
});

test("turni: nuovo, spezzato, senza orario, chiusure, modifica, togli", async ({ page }) => {
  const u = await creaUtente({ planner: true }), t = await creaTeam(u, "vuoto");
  await apri(page, u, `/team/${t.id}?tab=turni`);
  const nuovo = async (nome: string, sigla: string) => { await page.getByRole("button", { name: "Nuovo turno" }).click(); const f = finestra(page, "Nuovo turno"); await f.getByLabel("Nome").fill(nome); await f.getByLabel("Sigla").fill(sigla); return f; };
  let f = await nuovo("Doppio", "dp");
  await f.getByLabel("#a63d40").click();
  await f.getByLabel("Inizio", { exact: true }).fill("10:00");
  await f.getByLabel(/^Fine/).first().fill("14:00");
  await f.getByLabel(/Turno spezzato/).check();
  await f.getByLabel("Inizio seconda parte").fill("18:00");
  await f.getByLabel("Fine seconda parte").fill("22:00");
  await f.getByLabel(/Persone minime/).fill("2");
  await f.getByRole("button", { name: "lun", exact: true }).click();
  await f.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("button", { name: /Doppio/ })).toContainText("DP");
  await expect(page.getByRole("button", { name: /Doppio/ })).toContainText("10:00-14:00 e 18:00-22:00 · 2 persone · chiuso lun");
  f = await nuovo("Malattia", "ML");
  await f.getByLabel(/^Ha un orario/).uncheck();
  await f.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("button", { name: /Malattia/ })).toContainText("Senza orario");
  // orario svuotato: si legge un messaggio comprensibile
  f = await nuovo("Rotto", "X");
  await f.getByLabel("Inizio", { exact: true }).fill("");
  await f.getByRole("button", { name: "Salva" }).click();
  await expect(f.getByRole("alert")).toBeVisible();
  await expect(f.getByRole("alert")).not.toContainText(/violates|constraint|relation/);
  await f.getByRole("button", { name: "Annulla" }).click();
  await page.getByRole("button", { name: /Doppio/ }).click();
  await finestra(page, "Modifica turno").getByRole("button", { name: "Togli" }).click();
  await finestra(page, "Togliere il turno?").getByRole("button", { name: "Togli" }).click();
  await expect(page.getByRole("button", { name: /Doppio/ })).toHaveCount(0);
});

test("reparti: aggiungi, rinomina, togli", async ({ page }) => {
  const u = await creaUtente({ planner: true }), t = await creaTeam(u, "ristorazione");
  await apri(page, u, `/team/${t.id}?tab=turni`);
  await page.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await finestra(page, "Nuovo reparto").getByLabel("Nome").fill("Terrazza");
  await page.getByRole("button", { name: "Salva" }).click();
  await page.getByRole("button", { name: "Terrazza" }).click();
  await finestra(page, "Modifica reparto").getByLabel("Nome").fill("Giardino");
  await page.getByRole("button", { name: "Salva" }).click();
  await page.getByRole("button", { name: "Giardino" }).click();
  await finestra(page, "Modifica reparto").getByRole("button", { name: "Togli" }).click();
  await finestra(page, "Togliere il reparto?").getByRole("button", { name: "Togli" }).click();
  await expect(page.getByRole("button", { name: "Giardino" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sala" })).toBeVisible();
});

test("regole: si salvano e restano, per hotel e farmacia", async ({ page }) => {
  const u = await creaUtente({ planner: true });
  const h = await creaTeam(u, "hotel_ristoranti"), f = await creaTeam(u, "farmacia");
  await apri(page, u, `/team/${h.id}?tab=regole`);
  await page.getByLabel(/^Mezza giornata prima/).uncheck();
  await page.getByRole("button", { name: "Almeno 11 ore" }).click();
  await page.getByLabel("Servizi al giorno part time").fill("2");
  await page.getByRole("button", { name: "Salva le regole" }).click();
  await expect(page.getByText("Salvate.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/^Mezza giornata prima/)).not.toBeChecked();
  await expect(page.getByLabel("Servizi al giorno part time")).toHaveValue("2");
  await page.goto(`/#/team/${f.id}?tab=regole`);
  await page.getByLabel("Apre").fill("08:00");
  await page.getByLabel(/^Persone in farmacia/).fill("3");
  await page.getByLabel(/^Gestisci la reperibilità/).uncheck();
  await page.getByRole("button", { name: "sab", exact: true }).click();
  await page.getByRole("button", { name: "Salva le regole" }).click();
  await expect(page.getByText("Salvate.")).toBeVisible();
  const [r] = await sql<{ f: Record<string, unknown> }>("select settings->'farmacia' as f from public.teams where id = $1", [f.id]);
  expect(r.f).toMatchObject({ open: "08:00", min_people: 3, reperibilita: false });
});

test("un membro non arriva alle schede del planner nemmeno dall'indirizzo", async ({ page }) => {
  const [p, m, x] = await Promise.all([creaUtente({ planner: true }), creaUtente(), creaUtente()]);
  const t = await creaTeam(p); await aggiungiMembro(t, m, t.persone[0].id);
  await apri(page, m, `/team/${t.id}?tab=persone`);
  for (const tab of ["persone", "piani", "regole", "turni", "boh"]) {
    await page.goto(`/#/team/${t.id}?tab=${tab}`);
    await expect(page.getByRole("tab", { name: "Piani pubblicati" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: /Aggiungi|Nuovo/ })).toHaveCount(0);
  }
  const pl = await creaPiano(t, LUN, piu(LUN, 6)); await metti(t, pl, [[0, LUN, "Mattina"]]);
  await page.goto(`/#/team/${t.id}/piano/${pl}`);
  await expect(page.getByRole("alert")).toContainText("Non trovato");
  // chi non è del team non lo apre proprio
  await page.goto("about:blank");
  const altra = await page.context().browser()!.newContext({ baseURL: "http://localhost:5173" });
  const q = await altra.newPage();
  await apri(q, x, `/team/${t.id}`);
  await expect(q.getByText("Team non trovato.")).toBeVisible();
  await altra.close();
});
