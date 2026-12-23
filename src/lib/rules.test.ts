import { describe, expect, it } from "vitest";
import type { Person, PlanRequest, ShiftType } from "@/types";
import { HOTEL_RULES, check, findSingles, isSplitDay, partOf, propose, spans, summarize, restBetween, splitSpread, rulesFor, RULE_FIELDS } from "./rules";
import { eachDay } from "./dates";

const R = HOTEL_RULES;
let n = 0;
const slot = (name: string, venue: string, a: string, b: string, min: number, extra: Partial<ShiftType> = {}): ShiftType => ({
  id: `s${++n}`, name, code: name.slice(0, 2), color: "#000000", start_time: a, end_time: b, start_time2: null, end_time2: null,
  counts_as_work: true, service_id: venue, min_staff: min, ...extra,
});
// Sicania colazione pranzo cena, Portofino pranzo cena, Chantai colazione cena, El Dorado cena
const SC = slot("Colazione Sicania", "sic", "07:00", "11:00", 2), SP = slot("Pranzo Sicania", "sic", "12:00", "15:00", 2), SD = slot("Cena Sicania", "sic", "19:00", "23:00", 2);
const PP = slot("Pranzo Portofino", "por", "12:00", "15:00", 1), PD = slot("Cena Portofino", "por", "19:00", "23:00", 1);
const CC = slot("Colazione Chantai", "cha", "07:00", "11:00", 1), CD = slot("Cena Chantai", "cha", "19:00", "23:00", 1);
const ED = slot("Cena El Dorado", "eld", "19:30", "23:30", 1);
const SLOTS = [SC, SP, SD, PP, PD, CC, CD, ED];
const WEEK = eachDay("2027-01-04", "2027-01-10"); // lunedì-domenica
const people = (k: number, extra: (i: number) => Partial<Person> = () => ({})): Person[] =>
  Array.from({ length: k }, (_, i) => ({ id: `p${i}`, team_id: "t", first_name: `P${i}`, last_name: null, contract: "full", excluded_shift_types: [], availability: [], ...extra(i) }));

describe("orari", () => {
  it("mattina e pomeriggio rispetto alle 15", () => {
    expect(partOf(SP, R)).toBe("mattina");
    expect(partOf(SD, R)).toBe("pomeriggio");
  });
  it("pranzo e cena fanno uno spezzato, colazione e pranzo no", () => {
    expect(isSplitDay([SP, SD], R)).toBe(true);
    expect(isSplitDay([SC, SP], R)).toBe(false);
  });
  it("turno oltre mezzanotte", () => {
    expect(spans(slot("Notte", "x", "22:00", "06:00", 1))).toEqual([[1320, 1800]]);
  });
});

describe("proposta per le hostess", { timeout: 90_000 }, () => {
  it("con 9 persone copre tutto, un off a settimana per tutti, nessun errore", () => {
    const ps = people(9);
    const ctx = { days: WEEK, people: ps, slots: SLOTS, requests: [], rules: R };
    const res = propose(ctx, []);
    expect(res.uncovered).toEqual([]);
    const issues = check(ctx, res.assignments);
    expect(issues.filter((i) => i.level === "errore")).toEqual([]);
    for (const p of ps) {
      const worked = new Set(res.assignments.filter((a) => a.person_id === p.id).map((a) => a.day));
      expect(worked.size).toBe(6);
    }
  });

  it("rispetta disponibilità fissa, richieste, servizi esclusi e part time", () => {
    const ps = people(9, (i) => (i === 0 ? { availability: [{ weekday: 1, part: "mattina" }, { weekday: 5, part: "mattina" }] }
      : i === 1 ? { excluded_shift_types: [ED.id, CC.id] } : i === 2 ? { contract: "part" } : {}));
    const requests: PlanRequest[] = [
      { kind: "ferie", person_id: "p3", shift_type_id: null, day: "2027-01-06", day_to: "2027-01-07", extra: null, note: null },
      { kind: "off", person_id: "p4", shift_type_id: null, day: "2027-01-09", day_to: null, extra: null, note: null },
    ];
    const ctx = { days: WEEK, people: ps, slots: SLOTS, requests, rules: R };
    const res = propose(ctx, []);
    const of = (pid: string, d: string) => res.assignments.filter((a) => a.person_id === pid && a.day === d).map((a) => SLOTS.find((s) => s.id === a.shift_type_id)!);
    for (const d of ["2027-01-04", "2027-01-08"]) expect(of("p0", d).every((s) => partOf(s, R) === "mattina")).toBe(true);
    expect(res.assignments.some((a) => a.person_id === "p1" && (a.shift_type_id === ED.id || a.shift_type_id === CC.id))).toBe(false);
    for (const d of WEEK) expect(of("p2", d).length).toBeLessThanOrEqual(1);
    expect(of("p3", "2027-01-06").length + of("p3", "2027-01-07").length).toBe(0);
    expect(of("p4", "2027-01-09").length).toBe(0);
    expect(check(ctx, res.assignments).filter((i) => i.level === "errore" && i.person_id)).toEqual([]);
  });

  it("servizio aperto solo in un periodo ed evento extra", () => {
    const stagionale = slot("Cena Terrazza", "ter", "19:00", "23:00", 1, { active_from: "2027-01-08" });
    const ctx = {
      days: WEEK, people: people(10), slots: [...SLOTS, stagionale], rules: R,
      requests: [{ kind: "extra", person_id: null, shift_type_id: SD.id, day: "2027-01-05", day_to: null, extra: 2, note: "Evento" }] as PlanRequest[],
    };
    const res = propose(ctx, []);
    expect(res.assignments.filter((a) => a.shift_type_id === stagionale.id && a.day < "2027-01-08")).toEqual([]);
    expect(res.assignments.filter((a) => a.shift_type_id === SD.id && a.day === "2027-01-05").length).toBeGreaterThanOrEqual(4);
  });

  it("con poche persone dice cosa resta scoperto", () => {
    const ctx = { days: WEEK, people: people(5), slots: SLOTS, requests: [], rules: R };
    const res = propose(ctx, []);
    expect(res.uncovered.length).toBeGreaterThan(0);
    expect(check(ctx, res.assignments).some((i) => i.text.includes("scoperto"))).toBe(true);
  });

  it("gli spezzati, se servono, sono divisi in modo uguale", () => {
    const ctx = { days: WEEK, people: people(8), slots: SLOTS, requests: [], rules: R };
    const res = propose(ctx, []);
    const per = new Map<string, number>();
    for (const d of WEEK) for (const p of ctx.people) {
      const sts = res.assignments.filter((a) => a.person_id === p.id && a.day === d).map((a) => SLOTS.find((s) => s.id === a.shift_type_id)!);
      if (isSplitDay(sts, R)) per.set(p.id, (per.get(p.id) ?? 0) + 1);
    }
    const counts = ctx.people.map((p) => per.get(p.id) ?? 0);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  it("nei giorni di chiusura settimanale non mette nessuno", () => {
    const chiuso = { ...ED, closed_weekdays: [1] }; // El Dorado chiuso il lunedì
    const slots = [...SLOTS.filter((x) => x.id !== ED.id), chiuso];
    const ctx = { days: WEEK, people: people(9), slots, requests: [], rules: R };
    const res = propose(ctx, []);
    expect(res.assignments.filter((a) => a.shift_type_id === ED.id && a.day === "2027-01-04")).toEqual([]);
    expect(res.assignments.filter((a) => a.shift_type_id === ED.id).length).toBeGreaterThanOrEqual(6);
    expect(check(ctx, res.assignments).filter((i) => i.level === "errore")).toEqual([]);
  });

  it("con gli stessi dati la proposta è sempre la stessa, senza avvisi se le persone bastano", () => {
    const ctx = { days: WEEK, people: people(10), slots: SLOTS, requests: [], rules: R };
    const a = propose(ctx, []), b = propose(ctx, []);
    expect(b.assignments).toEqual(a.assignments);
    expect(a.splits).toBe(0);
    expect(check(ctx, a.assignments)).toEqual([]);
  });

  it("segnala le full time con un turno solo e propone solo servizi compatibili", () => {
    const ps = people(10);
    const ctx = { days: WEEK, people: ps, slots: SLOTS, requests: [], rules: R };
    const res = propose(ctx, []);
    const singles = findSingles(ctx, res.assignments);
    expect(singles.length).toBeGreaterThan(0);
    for (const s of singles) {
      expect(s.has.length).toBe(1);
      expect(ps.find((p) => p.id === s.person_id)!.contract).not.toBe("part");
      for (const o of s.options) {
        const added = [...res.assignments, { ...res.assignments[0], person_id: s.person_id, day: s.day, shift_type_id: o.slot.id }];
        const more = { ...ctx, requests: [{ kind: "extra" as const, person_id: null, shift_type_id: o.slot.id, day: s.day, day_to: null, extra: 1, note: null }] };
        expect(check(more, added).filter((i) => i.level === "errore" || (i.person_id === s.person_id && i.day === s.day))).toEqual([]);
      }
    }
  });

  it("su due settimane gli spezzati sono uguali per tutti anche nel totale", () => {
    const days = eachDay("2027-01-04", "2027-01-17");
    const ctx = { days, people: people(8), slots: SLOTS, requests: [], rules: R };
    const res = propose(ctx, [], 4);
    const tot = summarize(ctx, res.assignments).map((x) => x.splits);
    expect(Math.max(...tot) - Math.min(...tot)).toBeLessThanOrEqual(1);
  });

  it("il riposo tra i turni: con «non conta» non peggiora, con 10 ore i riposi corti non aumentano", () => {
    const ctx = { days: WEEK, people: people(9), slots: SLOTS, requests: [], rules: R };
    const con = summarize(ctx, propose(ctx, []).assignments).reduce((n, x) => n + x.shortRests, 0);
    const off = { ...ctx, rules: { ...R, riposo_ore: 0 } };
    const senza = summarize({ ...off, rules: R }, propose(off, []).assignments).reduce((n, x) => n + x.shortRests, 0);
    expect(con).toBeLessThanOrEqual(senza);
  });

  it("restBetween e riepilogo di weekend e festivi", () => {
    expect(restBetween([SD], [SC])).toBe(480);
    expect(restBetween([SD], [])).toBeNull();
    const days = eachDay("2026-12-24", "2026-12-28");
    const ctx = { days, people: people(1), slots: SLOTS, requests: [], rules: R };
    const asg = ["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"].map((day) => ({ person_id: "p0", day, shift_type_id: SC.id, service_id: null }));
    const [x] = summarize(ctx, asg);
    expect(x).toMatchObject({ days: 4, weekends: 1, holidays: 2 });
  });

  it("spezzati scelti a mano: nessun blocco, solo un avviso per il periodo", () => {
    const days = eachDay("2027-01-04", "2027-01-17");
    const ctx = { days, people: people(2), slots: SLOTS, requests: [], rules: R };
    const asg = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"].flatMap((day) => [SP, SD].map((s) => ({ person_id: "p0", day, shift_type_id: s.id, service_id: null })));
    expect(splitSpread(ctx, asg)).toMatchObject({ max: 4, min: 0, hi: ["P0"], lo: ["P1"] });
    const issues = check(ctx, asg);
    expect(issues.some((i) => i.level === "avviso" && i.text.includes("Spezzati non uguali nel periodo"))).toBe(true);
    expect(issues.some((i) => i.text.includes("Spezzati non uguali nel periodo") && i.level === "errore")).toBe(false);
  });

  it("il terzo turno messo a mano non genera avvisi e si conta a parte", () => {
    const ctx = { days: eachDay("2027-01-04", "2027-01-05"), people: people(1), slots: SLOTS, requests: [], rules: R };
    const base = [SC, SP, SD].map((s) => ({ person_id: "p0", day: "2027-01-04", shift_type_id: s.id, service_id: null }));
    expect(check(ctx, base).some((i) => i.text.includes("ha 3 servizi"))).toBe(true);
    const flagged = base.map((a, i) => (i === 2 ? { ...a, extra_turn: true } : a));
    expect(check(ctx, flagged).some((i) => i.text.includes("ha 3 servizi"))).toBe(false);
    expect(summarize(ctx, flagged)[0].thirds).toBe(1);
  });

  it("ogni categoria ha le sue regole e i suoi campi", () => {
    expect(rulesFor("hotel_ristoranti").mezza_giornata).toBe(true);
    expect(rulesFor("ricevimento")).toMatchObject({ off_settimanale: true, spezzati: false, riposo_ore: 11, servizi_full: 1 });
    expect(rulesFor("ristorazione").spezzati).toBe(true);
    expect(rulesFor("farmacia").off_settimanale).toBe(true);
    expect(rulesFor("farmacia", { riposo_ore: 12 }).riposo_ore).toBe(12);
    expect(RULE_FIELDS.ricevimento.rules).not.toContain("mezza_giornata");
    expect(RULE_FIELDS.hotel_ristoranti.params).toContain("servizi_full");
  });
});

describe("ristorazione: un turno per persona, continuato o spezzato", { timeout: 90_000 }, () => {
  const RR = rulesFor("ristorazione");
  const B1 = slot("Colazione-pranzo", "sala", "06:15", "14:15", 2), D1 = slot("Cena", "sala", "17:00", "23:30", 2), SP = slot("Spezzato", "sala", "08:00", "11:00", 1, { start_time2: "19:00", end_time2: "23:00" });
  it("un solo turno al giorno e lo spezzato è riconosciuto dai due blocchi", () => {
    expect(RR.servizi_full).toBe(1);
    expect(isSplitDay([SP], RR)).toBe(true);
    expect(isSplitDay([B1], RR)).toBe(false);
    const ctx = { days: WEEK, people: people(6), slots: [B1, D1, SP], requests: [], rules: RR };
    const res = propose(ctx, []);
    expect(findSingles(ctx, res.assignments)).toEqual([]);
    expect(check(ctx, res.assignments).filter((i) => i.level === "errore")).toEqual([]);
  });
});

describe("responsabile: solo turni continuati", { timeout: 90_000 }, () => {
  const RR = rulesFor("ristorazione");
  const A = slot("Continuato mattina", "sala", "06:15", "14:15", 2), B = slot("Continuato sera", "sala", "15:00", "23:30", 2), SPZ = slot("Spezzato", "sala", "08:00", "11:00", 1, { start_time2: "19:00", end_time2: "23:00" });
  it("la proposta non gli dà mai lo spezzato, agli altri sì se serve", () => {
    const ps = people(5, (i) => (i < 2 ? { is_responsible: true } : {}));
    const ctx = { days: WEEK, people: ps, slots: [A, B, SPZ], requests: [], rules: RR };
    const res = propose(ctx, []);
    const mine = res.assignments.filter((a) => a.person_id === "p0" || a.person_id === "p1");
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.some((a) => a.shift_type_id === SPZ.id)).toBe(false);
  });
  it("a mano il planner può metterglielo e il controllo non lo segnala come errore", () => {
    const ps = people(3, (i) => (i === 0 ? { is_responsible: true } : {}));
    const ctx = { days: WEEK, people: ps, slots: [A, B, SPZ], requests: [], rules: RR };
    const asg = [{ person_id: "p0", day: WEEK[0], shift_type_id: SPZ.id, service_id: null, extra_turn: false }] as never;
    expect(check(ctx, asg).filter((i) => i.person_id === "p0" && i.level === "errore")).toEqual([]);
  });
});
