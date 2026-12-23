import { describe, expect, it } from "vitest";
import type { ShiftType } from "@/types";
import { addDays, dayLong, dayShort, eachDay, monthRange, validRange, weekRange, weekdayIndex } from "./dates";
import { COLORS, textOn } from "./colors";
import { romeToUtc } from "./time";
import { hours, isNight, segments, timeLabel, totals } from "./shifts";
import { fillCycle, suggestedShift } from "./cycle";
import { coverage, coverageByService } from "./coverage";
import { diffCells } from "./diff";
import { buildIcs } from "./ics";

const st = (p: Partial<ShiftType>): ShiftType => ({
  id: p.code ?? "x", name: p.name ?? "T", code: p.code ?? "T", color: "#000000",
  start_time: null, end_time: null, start_time2: null, end_time2: null, counts_as_work: true, ...p,
});
const M = st({ code: "M", start_time: "06:00", end_time: "14:00" });
export const P = st({ code: "P", start_time: "14:00", end_time: "22:00" });
const N = st({ code: "N", name: "Notte", start_time: "22:00", end_time: "06:00" });
const R = st({ code: "R", start_time: "00:00", end_time: "00:00", counts_as_work: false });
const RI = st({ code: "RI", counts_as_work: false });
const S = st({ code: "S", start_time: "11:00", end_time: "15:00", start_time2: "19:00", end_time2: "23:00" });

describe("date", () => {
  it("giorni e settimane", () => {
    expect(eachDay("2027-01-30", "2027-02-02")).toEqual(["2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02"]);
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(weekdayIndex("2026-12-21")).toBe(0); // lunedì
    expect(weekRange("2026-12-20")).toEqual(["2026-12-14", "2026-12-20"]);
    expect(monthRange("2027-02-10")).toEqual(["2027-02-01", "2027-02-28"]);
  });
});

describe("ora di Roma", () => {
  it("inverno +1, estate +2", () => {
    expect(new Date(romeToUtc("2027-01-10", "06:00")).toISOString()).toBe("2027-01-10T05:00:00.000Z");
    expect(new Date(romeToUtc("2027-07-10", "06:00")).toISOString()).toBe("2027-07-10T04:00:00.000Z");
  });
});

describe("turni", () => {
  it("ore normali, notte a cavallo della mezzanotte, spezzato, 24 ore", () => {
    expect(hours("2027-01-10", M)).toBe(8);
    expect(hours("2027-01-10", N)).toBe(8);
    expect(hours("2027-01-10", S)).toBe(8);
    expect(hours("2027-01-10", R)).toBe(24);
    expect(segments("2027-01-10", RI)).toEqual([]);
  });
  it("notte del cambio d'ora: 7 ore a marzo, 9 a ottobre", () => {
    expect(hours("2027-03-27", N)).toBe(7);
    expect(hours("2027-10-30", N)).toBe(9);
    expect(hours("2027-03-28", R)).toBe(23); // la domenica del cambio dura 23 ore
    expect(hours("2027-03-27", R)).toBe(24);
  });
  it("riconosce le notti", () => {
    expect(isNight(N)).toBe(true);
    expect(isNight(M)).toBe(false);
    expect(isNight(R)).toBe(false);
    expect(isNight(st({ start_time: "00:00", end_time: "08:00" }))).toBe(true);
  });
  it("etichette", () => {
    expect(timeLabel(N)).toBe("22:00-06:00");
    expect(timeLabel(S)).toBe("11:00-15:00 e 19:00-23:00");
    expect(timeLabel(R)).toBe("24 ore");
    expect(timeLabel(RI)).toBe("");
  });
  it("totali per persona", () => {
    const t = totals([
      { person_id: "a", day: "2027-01-01", shift_type_id: "M", service_id: null },
      { person_id: "a", day: "2027-01-02", shift_type_id: "N", service_id: null },
      { person_id: "a", day: "2027-01-03", shift_type_id: "RI", service_id: null },
    ], [M, N, RI]);
    expect(t.a.hours).toBe(16);
    expect(t.a.nights).toBe(1);
    expect(t.a.byType).toEqual({ M: 1, N: 1, RI: 1 });
  });
});

describe("ciclo", () => {
  it("riempie con sfasamento e lascia vuoti i null", () => {
    const out = fillCycle({ sequence: ["M", "P", "N", null], personIds: ["a", "b"], start: "2027-01-01", end: "2027-01-04", shift: 1 });
    const cell = (p: string, d: string) => out.find((x) => x.person_id === p && x.day === d)?.shift_type_id ?? null;
    expect([cell("a", "2027-01-01"), cell("a", "2027-01-02"), cell("a", "2027-01-03"), cell("a", "2027-01-04")]).toEqual(["M", "P", "N", null]);
    expect([cell("b", "2027-01-01"), cell("b", "2027-01-02"), cell("b", "2027-01-03"), cell("b", "2027-01-04")]).toEqual(["P", "N", null, "M"]);
  });
  it("7x24 con 5 persone: ogni giorno M, P e N coperti", () => {
    const seq = ["M", "M", "P", "P", "N", "N", null, null, null, null];
    const people = ["a", "b", "c", "d", "e"];
    const out = fillCycle({ sequence: seq, personIds: people, start: "2027-01-01", end: "2027-01-31", shift: suggestedShift(seq.length, people.length) });
    const cov = coverage(out);
    for (const d of eachDay("2027-01-01", "2027-01-31")) {
      expect(cov[d].M).toBeGreaterThanOrEqual(1);
      expect(cov[d].P).toBeGreaterThanOrEqual(1);
      expect(cov[d].N).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("copertura e differenze", () => {
  it("conta per servizio", () => {
    const c = coverageByService([
      { person_id: "a", day: "2027-01-01", shift_type_id: "PR", service_id: "sala" },
      { person_id: "b", day: "2027-01-01", shift_type_id: "PR", service_id: "sala" },
      { person_id: "c", day: "2027-01-01", shift_type_id: "PR", service_id: "cucina" },
    ]);
    expect(c["2027-01-01"]).toEqual({ "PR|sala": 2, "PR|cucina": 1 });
  });
  it("trova le caselle cambiate", () => {
    const a = [{ person_id: "a", day: "2027-01-01", shift_type_id: "M", service_id: null }, { person_id: "b", day: "2027-01-01", shift_type_id: "N", service_id: null }];
    const b = [{ person_id: "a", day: "2027-01-01", shift_type_id: "P", service_id: null }, { person_id: "c", day: "2027-01-01", shift_type_id: "N", service_id: null }];
    expect([...diffCells(a, b)].sort()).toEqual(["a|2027-01-01", "b|2027-01-01", "c|2027-01-01"]);
  });
});

describe("calendario .ics", () => {
  it("eventi in UTC, notte che finisce il giorno dopo, niente riposi", () => {
    const ics = buildIcs({
      calendarName: "Turni", planId: "p1", teamName: "Service desk, secondo livello",
      assignments: [
        { person_id: "a", day: "2027-01-10", shift_type_id: "N", service_id: null },
        { person_id: "a", day: "2027-01-11", shift_type_id: "RI", service_id: null },
      ],
      shiftTypes: [N, RI], now: Date.UTC(2027, 0, 1),
    });
    expect(ics).toContain("DTSTART:20270110T210000Z");
    expect(ics).toContain("DTEND:20270111T050000Z");
    expect(ics).toContain("SUMMARY:Notte · Service desk\\, secondo livello");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});

import { holidaysIn } from "./holidays";
describe("festività", () => {
  it("Pasquetta e fisse", () => {
    const h = holidaysIn(["2026-04-06", "2026-04-07", "2027-03-29", "2026-12-25", "2026-12-24"]);
    expect([...h].sort()).toEqual(["2026-04-06", "2026-12-25", "2027-03-29"]);
  });
});

describe("date scritte a metà", () => {
  it("un periodo vale solo se intero, in ordine e nei limiti", () => {
    expect(validRange("2027-01-01", "2027-01-01")).toBe(true);
    for (const [a, b] of [["", "2027-01-01"], ["2027-01-01", ""], ["2027-01-02", "2027-01-01"], ["0002-01-01", "2027-01-01"]]) expect(validRange(a, b)).toBe(false);
    expect(validRange("2027-01-01", "2027-01-09", "2027-01-02")).toBe(false);
    expect(validRange("2027-01-01", "2027-01-09", "2027-01-01", "2027-01-08")).toBe(false);
  });
  it("una data vuota si scrive «…» invece di far cadere la pagina", () => {
    expect([dayLong(""), dayShort("")]).toEqual(["…", "…"]);
    expect(dayShort("2027-01-09")).toBe("9 gen");
  });
});

describe("colori", () => {
  const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  it("la sigla si legge su tutti i colori dei turni (contrasto 4,5)", () => {
    for (const c of COLORS) { const [a, b] = [lum(c), lum(textOn(c))].sort((x, y) => y - x); expect((a + 0.05) / (b + 0.05), c).toBeGreaterThanOrEqual(4.5); }
  });
});
