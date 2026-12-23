import { describe, expect, it } from "vitest";
import { MODELLI } from "./catalogo";
import { comeTeam, esempio, leggiPersone, riempiConCiclo, SETTORI, trovaModelli } from "./modelli";
import { COLORS } from "./colors";
import { eachDay, addDays } from "./dates";
import { check, isoWeekday, propose, restBetween, type Ctx } from "./rules";
import { hours, isNight, segments } from "./shifts";

const LUN = "2031-01-06"; // un lunedì, senza cambi d'ora nelle settimane che seguono
const giri = MODELLI.filter((m) => m.ciclo), proposte = MODELLI.filter((m) => !m.ciclo && m.turni.some((t) => t.minimo));

describe("catalogo dei modelli", () => {
  it("ce ne sono almeno sessanta, in tutti i settori, senza doppioni", () => {
    expect(MODELLI.length).toBeGreaterThanOrEqual(60);
    expect(new Set(MODELLI.map((m) => m.id)).size).toBe(MODELLI.length);
    expect(new Set(MODELLI.map((m) => m.nome)).size).toBe(MODELLI.length);
    for (const s of SETTORI) expect(MODELLI.some((m) => m.settore === s), s).toBe(true);
  });

  it.each(MODELLI.map((m) => [m.id, m] as const))("%s: dati che il database accetta", (_, m) => {
    const sigle = m.turni.map((t) => t.sigla);
    expect(new Set([...sigle, "RI"]).size).toBe(sigle.length + 1);
    expect(new Set(m.turni.map((t) => t.nome)).size).toBe(m.turni.length);
    for (const t of m.turni) {
      expect(t.sigla).toMatch(/^[A-Z0-9]{1,3}$/);
      expect(t.nome.length).toBeLessThanOrEqual(40);
      expect(COLORS).toContain(t.colore);
      for (const h of [t.inizio, t.fine, t.inizio2, t.fine2]) if (h) expect(h).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      expect(!t.inizio).toBe(!t.fine); expect(!t.inizio2).toBe(!t.fine2);
      if (t.minimo) expect(t.lavoro && !!t.inizio).toBe(true);
    }
    for (const c of m.ciclo?.sequenza ?? []) if (c) expect([...sigle, "RI"]).toContain(c);
    expect(m.persone).toBeLessThanOrEqual(20); // il limite di base di un planner
  });
});

describe.each(giri.map((m) => [m.id, m] as const))("rotazione %s", (_, m) => {
  const { types, people, rules, ciclo } = comeTeam(m);
  const n = m.ciclo!.sequenza.length, giorni = Math.max(n % 7 ? n * 7 : n, 14), days = eachDay(LUN, addDays(LUN, giorni - 1)); // tutti gli incroci tra rotazione e giorni della settimana
  const turni = riempiConCiclo(ciclo!, people, days[0], days[days.length - 1]);
  const tipo = new Map(types.map((t) => [t.id, t]));
  const di = new Map(turni.map((a) => [`${a.person_id}|${a.day}`, tipo.get(a.shift_type_id)!]));

  it("ogni turno è coperto ogni giorno e il controllo del sito non trova errori", () => {
    expect(check({ days, people, slots: types, requests: [], rules }, turni)).toEqual([]);
  });
  it("ogni sigla della rotazione che non è un riposo ha qualcuno ogni giorno in cui è aperta", () => {
    for (const c of new Set(m.ciclo!.sequenza)) {
      const t = c ? tipo.get(c)! : null;
      if (!t || ["RI", "SM"].includes(t.id)) continue;
      if (m.id === "ufficio-smart-working" && t.id === "CS") continue; // il mercoledì sono tutti in ufficio
      const con = new Set(turni.filter((a) => a.shift_type_id === t.id).map((a) => a.day));
      expect(days.filter((d) => !t.closed_weekdays?.includes(isoWeekday(d)) && !con.has(d)), t.name).toEqual([]);
    }
  });
  it("tra due turni ci sono almeno 11 ore e ogni 14 giorni almeno due liberi", () => {
    for (const p of people) {
      days.slice(1).forEach((d, i) => {
        const a = di.get(`${p.id}|${days[i]}`), b = di.get(`${p.id}|${d}`);
        if (!a?.counts_as_work || !b?.counts_as_work) return;
        if (restBetween([a], [b])! < 11 * 60) throw new Error(`${a.name} e poi ${b.name}: meno di 11 ore`);
      });
      const lavora = days.map((d) => (di.get(`${p.id}|${d}`)?.counts_as_work ? 1 : 0));
      for (let i = 0; i + 14 <= days.length; i++) if (lavora.slice(i, i + 14).reduce<number>((x, y) => x + y, 0) > 12) throw new Error(`${p.first_name}: meno di due giorni liberi in due settimane`);
    }
  });
  it("le ore a settimana stanno entro 42 di media", () => {
    const tot = turni.reduce((h, a) => h + (tipo.get(a.shift_type_id)!.counts_as_work ? hours(a.day, tipo.get(a.shift_type_id)!) : 0), 0);
    expect(tot / people.length / (days.length / 7)).toBeLessThanOrEqual(42);
  });
  it("prosegue da un mese all'altro come se il piano fosse uno solo", () => {
    const meta = days[Math.floor(days.length / 3)];
    const due = [...riempiConCiclo(ciclo!, people, days[0], meta), ...riempiConCiclo(ciclo!, people, addDays(meta, 1), days[days.length - 1])];
    expect(JSON.stringify(due)).toBe(JSON.stringify(turni));
  });
});

describe.each(proposte.map((m) => [m.id, m] as const))("proposta %s", (_, m) => {
  it("con le persone indicate copre tutto e rispetta i giorni liberi", () => {
    const { types, people, rules } = comeTeam(m);
    const ctx: Ctx = { days: eachDay(LUN, addDays(LUN, 13)), people, slots: types, requests: [], rules };
    const r = propose(ctx, [], 4);
    expect(r.uncovered).toEqual([]);
    expect(check(ctx, r.assignments).filter((i) => i.level === "errore")).toEqual([]);
    const corti = people.reduce((k, p) => k + ctx.days.slice(1).filter((d, i) => {
      const di = (g: string) => r.assignments.filter((a) => a.person_id === p.id && a.day === g).map((a) => types.find((t) => t.id === a.shift_type_id)!);
      const x = restBetween(di(ctx.days[i]), di(d)); return x !== null && x < rules.riposo_ore * 60;
    }).length, 0);
    expect(corti).toBeLessThanOrEqual(m.id === "ristorazione" ? 99 : 1);
  }, 60_000);
});

describe("uso dei modelli", () => {
  it("si cerca senza badare ad accenti e maiuscole, anche con altre parole", () => {
    const ids = (q: string) => trovaModelli(MODELLI, q).map((m) => m.id);
    expect(ids("POMPIERI")).toEqual(["vigili-del-fuoco"]);
    expect(ids("sanita veterinaria")).toEqual(["clinica-veterinaria"]);
    expect(ids("help desk")).toEqual(["7x24", "service-desk-esteso"]);
    expect(ids("xyz")).toEqual([]);
    expect(ids(" ")).toHaveLength(MODELLI.length);
  });
  it("le persone si scrivono o si incollano da un elenco", () => {
    expect(leggiPersone("Anna Rossi\n 2. Bruno\n\n- Maria  Grazia De Luca; Ugo, Ida ")).toEqual([
      { first_name: "Anna", last_name: "Rossi" }, { first_name: "Bruno", last_name: null }, { first_name: "Maria", last_name: "Grazia De Luca" },
      { first_name: "Ugo", last_name: null }, { first_name: "Ida", last_name: null }]);
    expect(leggiPersone(" \n ")).toEqual([]);
  });
  it("ogni modello con turni ha un esempio da mostrare", () => {
    for (const m of MODELLI.filter((x) => x.ciclo || x.turni.some((t) => t.minimo))) expect(esempio(m, eachDay(LUN, addDays(LUN, 6))).assignments.length, m.id).toBeGreaterThan(0);
  });
  it("chi finisce a mezzanotte fa sera, non notte", () => {
    const st = (a: string, b: string) => ({ ...comeTeam(MODELLI[0]).types[1], start_time: a, end_time: b });
    expect(isNight(st("19:00", "00:00"))).toBe(false);
    expect(isNight(st("18:30", "01:00"))).toBe(true);
    expect(isNight(st("00:00", "07:00"))).toBe(true);
    expect(isNight(st("08:00", "08:00"))).toBe(true);
    expect(segments(LUN, st("19:00", "00:00"))[0].end - segments(LUN, st("19:00", "00:00"))[0].start).toBe(5 * 3600000);
  });
});
