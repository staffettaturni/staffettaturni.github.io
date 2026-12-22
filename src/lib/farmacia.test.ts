import { describe, expect, it } from "vitest";
import type { Assignment, Person, ShiftType } from "@/types";
import { FARMACIA_DEFAULT, isOpenDay, checkFarmacia, coverageOf, dayInfoMap, hoursOf, patternsFor, proposeFarmacia, summarizeFarmacia, toMin, weeklyHours } from "./farmacia";
import { eachDay } from "./dates";

const T: ShiftType = { id: "t", name: "Turno", code: "T", color: "#000000", start_time: null, end_time: null, start_time2: null, end_time2: null, counts_as_work: true };
const types = [T];
const S = FARMACIA_DEFAULT;
const WEEK = eachDay("2027-01-11", "2027-01-16"); // lunedì-sabato, come nel foglio, senza festivi
const person = (id: string, h: number): Person => ({ id, team_id: "x", first_name: id, last_name: null, weekly_hours: h });
const PEOPLE = [person("Ornella", 40), person("Antonio", 26), person("Basilio", 34), person("Erika", 18), person("Cinzia", 30)];

// La tabella di carta, letta come «dalla prima all'ultima x»
const SHEET: Record<string, Record<string, string>> = {
  Ornella: { 0: "9-16", 1: "8:30-13:30", 2: "8:30-19", 3: "9-13:30", 4: "9-13:30", 5: "8:30-13,16:30-20:30" },
  Antonio: { 0: "16:30-20:30", 1: "16:30-20:30", 3: "16:30-20:30", 4: "10-13:30", 5: "9:30-20" },
  Basilio: { 0: "8:30-13,16-20", 1: "15-20:30", 2: "9:30-13:30,16:30-20:30", 3: "8:30-13:30", 4: "13:30-20:30" },
  Erika: { 1: "16-20", 2: "9-13,17-20:30", 3: "16:30-20", 5: "9-12" },
  Cinzia: { 0: "9:30-13:30,16:30-20:30", 1: "9-15", 3: "13:30-20:30", 4: "8:30-13,16-20:30" },
};
const t2 = (x: string) => { const [h, m] = x.split(":").map(Number); return `${String(h).padStart(2, "0")}:${String(m || 0).padStart(2, "0")}`; };
function sheet(): Assignment[] {
  const out: Assignment[] = [];
  for (const [pid, days] of Object.entries(SHEET)) for (const [di, txt] of Object.entries(days)) {
    const [a, b] = txt.split(",").map((r) => r.split("-").map(t2));
    out.push({ person_id: pid, day: WEEK[Number(di)], shift_type_id: "t", service_id: null, start_time: a[0], end_time: a[1], start_time2: b?.[0] ?? null, end_time2: b?.[1] ?? null });
  }
  return out;
}

describe("farmacia: la tabella di carta", () => {
  const info = dayInfoMap(sheet(), types);
  it("le ore di ogni giorno sono quelle scritte in fondo alla tabella", () => {
    const h = (p: string, d: number) => info.get(`${p}|${WEEK[d]}`)?.hours ?? 0;
    expect([0, 1, 2, 3, 4, 5].map((d) => h("Ornella", d))).toEqual([7, 5, 10.5, 4.5, 4.5, 8.5]);
    expect([0, 1, 2, 3, 4, 5].map((d) => h("Antonio", d))).toEqual([4, 4, 0, 4, 3.5, 10.5]);
    expect([0, 1, 2, 3, 4, 5].map((d) => h("Basilio", d))).toEqual([8.5, 5.5, 8, 5, 7, 0]);
    expect([0, 1, 2, 3, 4, 5].map((d) => h("Erika", d))).toEqual([0, 4, 7.5, 3.5, 0, 3]);
    expect([0, 1, 2, 3, 4, 5].map((d) => h("Cinzia", d))).toEqual([8, 6, 0, 7, 9, 0]);
  });
  it("le ore della settimana coincidono con i contratti", () => {
    const rows = summarizeFarmacia(WEEK, PEOPLE, sheet(), types, S);
    expect(rows.map((r) => r.hours)).toEqual([40, 26, 34, 18, 30]);
    expect(rows.every((r) => r.extra === 0 && r.missing === 0)).toBe(true);
  });
  it("nessun buco: sempre qualcuno in farmacia, e nella pausa pranzo c'è sempre una persona", () => {
    const issues = checkFarmacia({ days: WEEK, people: PEOPLE, requests: [], settings: S, riposo_ore: 0 }, sheet(), types);
    expect(issues.filter((i) => i.level === "errore")).toEqual([]);
    for (const d of WEEK) for (const s of coverageOf(d, PEOPLE, info, S)) expect(s.n).toBeGreaterThanOrEqual(1);
  });
});

describe("farmacia: ore e controlli", () => {
  it("ore in più e in meno si segnano", () => {
    const a = sheet().filter((x) => x.person_id !== "Erika");
    a.push({ person_id: "Erika", day: WEEK[1], shift_type_id: "t", service_id: null, start_time: "09:00", end_time: "20:00", start_time2: null, end_time2: null });
    const rows = summarizeFarmacia(WEEK, PEOPLE, a, types, S);
    const e = rows.find((r) => r.person_id === "Erika")!;
    expect(e.hours).toBe(11);
    expect(e.missing).toBe(7);
    const msg = checkFarmacia({ days: WEEK, people: PEOPLE, requests: [], settings: S, riposo_ore: 0 }, a, types).map((i) => i.text);
    expect(msg.some((t) => t.includes("Erika") && t.includes("giornata lunga"))).toBe(true);
    expect(msg.some((t) => t.includes("Erika") && t.includes("contratto 18"))).toBe(true);
  });
  it("settimana parziale: le ore di contratto si riducono in proporzione", () => {
    const w = weeklyHours(WEEK.slice(0, 3), PEOPLE[0], new Map(), S);
    expect(w[0].target).toBe(20);
  });
  it("i patterns coprono gli orari che usavano", () => {
    const set = new Set(patternsFor(S).map((p) => JSON.stringify(p.blocks)));
    for (const b of [[[toMin("9:00"), toMin("16:00")]], [[toMin("8:30"), toMin("13:30")]], [[toMin("16:30"), toMin("20:30")]], [[toMin("8:30"), toMin("13:00")], [toMin("16:00"), toMin("20:00")]]]) expect(set.has(JSON.stringify(b))).toBe(true);
    expect(hoursOf([[540, 960]])).toBe(7);
  });
});

describe("farmacia: proposta", { timeout: 60_000 }, () => {
  const ctx = { days: WEEK, people: PEOPLE, requests: [], settings: S, riposo_ore: 11 };
  const apply = (cells: ReturnType<typeof proposeFarmacia>): Assignment[] => cells.filter((c) => c.blocks.length > 0).map((c) => ({
    person_id: c.person_id, day: c.day, shift_type_id: "t", service_id: null,
    start_time: `${String(Math.floor(c.blocks[0][0] / 60)).padStart(2, "0")}:${String(c.blocks[0][0] % 60).padStart(2, "0")}`,
    end_time: `${String(Math.floor(c.blocks[0][1] / 60)).padStart(2, "0")}:${String(c.blocks[0][1] % 60).padStart(2, "0")}`,
    start_time2: c.blocks[1] ? `${String(Math.floor(c.blocks[1][0] / 60)).padStart(2, "0")}:${String(c.blocks[1][0] % 60).padStart(2, "0")}` : null,
    end_time2: c.blocks[1] ? `${String(Math.floor(c.blocks[1][1] / 60)).padStart(2, "0")}:${String(c.blocks[1][1] % 60).padStart(2, "0")}` : null,
  }));
  it("copre sempre la farmacia e si avvicina alle ore di contratto", () => {
    const cells = proposeFarmacia(ctx, [], types);
    const a = apply(cells);
    const issues = checkFarmacia(ctx, a, types);
    expect(issues.filter((i) => i.level === "errore")).toEqual([]);
    const rows = summarizeFarmacia(WEEK, PEOPLE, a, types, S);
    for (const r of rows) expect(Math.abs(r.hours - (r.target ?? 0))).toBeLessThanOrEqual(3);
    // una persona reperibile ogni giorno, a giro
    const calls = cells.filter((c) => c.onCall);
    expect(new Set(calls.map((c) => c.day)).size).toBe(WEEK.length);
    expect(new Set(calls.map((c) => c.person_id)).size).toBeGreaterThan(2);
  });
  it("sempre la stessa con gli stessi dati, e rispetta ferie e disponibilità", () => {
    const requests = [
      { kind: "ferie" as const, person_id: "Ornella", shift_type_id: null, day: WEEK[2], day_to: null, extra: null, note: null },
      { kind: "solo_mattina" as const, person_id: "Cinzia", shift_type_id: null, day: WEEK[3], day_to: null, extra: null, note: null },
    ];
    const c2 = { ...ctx, requests };
    const a = proposeFarmacia(c2, [], types), b = proposeFarmacia(c2, [], types);
    expect(b).toEqual(a);
    const asg = apply(a);
    expect(checkFarmacia(c2, asg, types).filter((i) => i.level === "errore")).toEqual([]);
    expect(asg.some((x) => x.person_id === "Ornella" && x.day === WEEK[2])).toBe(false);
  });
});

describe("farmacia: non disponibile alla reperibilità", { timeout: 60_000 }, () => {
  const requests = PEOPLE.slice(0, 4).map((p) => ({ kind: "non_reperibile" as const, person_id: p.id, shift_type_id: null, day: WEEK[2], day_to: null, extra: null, note: null }));
  const ctx = { days: WEEK, people: PEOPLE, requests, settings: S, riposo_ore: 0 };
  it("la proposta non assegna la reperibilità a chi non può", () => {
    const cells = proposeFarmacia(ctx, [], types);
    const call = cells.filter((c) => c.onCall && c.day === WEEK[2]);
    expect(call.map((c) => c.person_id)).toEqual(["Cinzia"]);
  });
  it("il controllo segnala chi è reperibile pur avendo detto di no", () => {
    const a: Assignment[] = [{ person_id: "Ornella", day: WEEK[2], shift_type_id: "r", service_id: null }];
    const issues = checkFarmacia(ctx, a, [...types, { ...T, id: "r", name: "Reperibile", code: "R", counts_as_work: false }]);
    expect(issues.some((i) => i.level === "errore" && i.text.includes("reperibilità") && i.person_id === "Ornella")).toBe(true);
  });
});

describe("farmacia: settimane di turno, festivi, reperibilità facoltativa", { timeout: 60_000 }, () => {
  const sunday = "2026-12-27"; // domenica
  it("domenica e festivi chiusi, salvo settimana di turno", () => {
    expect(isOpenDay("2026-12-27", S)).toBe(false);
    expect(isOpenDay("2026-12-25", S)).toBe(false); // Natale di venerdì
    expect(isOpenDay("2026-12-24", S)).toBe(true);
    expect(isOpenDay("2026-12-27", { ...S, duty_days: ["2026-12-27"] })).toBe(true);
    expect(isOpenDay("2026-12-25", { ...S, duty_days: ["2026-12-25"] })).toBe(true);
    expect(sunday).toBe("2026-12-27");
  });
  it("in settimana di turno il contratto resta intero", () => {
    const week = eachDay("2026-12-28", "2027-01-03");
    const w = weeklyHours(week, PEOPLE[0], new Map(), { ...S, duty_days: week });
    expect(w[0].target).toBe(40);
  });
  it("senza reperibilità la proposta non la assegna", () => {
    const cells = proposeFarmacia({ days: WEEK, people: PEOPLE, requests: [], settings: { ...S, reperibilita: false }, riposo_ore: 0 }, [], types);
    expect(cells.some((c) => c.onCall)).toBe(false);
  });
});

describe("farmacia: persone in pausa pranzo, minimo e massimo", { timeout: 60_000 }, () => {
  const ctx = { days: WEEK, people: PEOPLE, requests: [], settings: { ...S, min_lunch: 1, max_lunch: 1 }, riposo_ore: 0 };
  const apply = (cells: ReturnType<typeof proposeFarmacia>): Assignment[] => cells.filter((x) => x.blocks.length > 0).map((x) => ({
    person_id: x.person_id, day: x.day, shift_type_id: "t", service_id: null,
    start_time: x.blocks[0] ? `${String(Math.floor(x.blocks[0][0] / 60)).padStart(2, "0")}:${String(x.blocks[0][0] % 60).padStart(2, "0")}` : null,
    end_time: x.blocks[0] ? `${String(Math.floor(x.blocks[0][1] / 60)).padStart(2, "0")}:${String(x.blocks[0][1] % 60).padStart(2, "0")}` : null,
    start_time2: x.blocks[1] ? `${String(Math.floor(x.blocks[1][0] / 60)).padStart(2, "0")}:${String(x.blocks[1][0] % 60).padStart(2, "0")}` : null,
    end_time2: x.blocks[1] ? `${String(Math.floor(x.blocks[1][1] / 60)).padStart(2, "0")}:${String(x.blocks[1][1] % 60).padStart(2, "0")}` : null,
  }));
  it("con minimo 1 e massimo 1 il controllo segnala chi è in più", () => {
    const two: Assignment[] = ["Ornella", "Antonio"].map((p) => ({ person_id: p, day: WEEK[0], shift_type_id: "t", service_id: null, start_time: "13:00", end_time: "17:00", start_time2: null, end_time2: null }));
    const issues = checkFarmacia(ctx, two, types).filter((i) => i.day === WEEK[0] && /al massimo 1/.test(i.text));
    expect(issues.length).toBeGreaterThan(0);
  });
  it("la proposta tiene una sola persona nella pausa pranzo", () => {
    const asg = apply(proposeFarmacia(ctx, [], types));
    const info = dayInfoMap(asg, types);
    const lunch = WEEK.flatMap((d) => coverageOf(d, PEOPLE, info, ctx.settings).filter((x) => x.t >= toMin("14:00") && x.t < toMin("16:00")));
    const over = lunch.filter((x) => x.n > 1).length;
    expect(over).toBe(0);
    expect(lunch.filter((x) => x.n === 0).length).toBe(0);
  });
});
