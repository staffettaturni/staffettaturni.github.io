import type { Assignment, ShiftType } from "@/types";
import { addDays } from "./dates";
import { hhmm, romeToUtc } from "./time";

export interface Segment {
  start: number; // ms UTC
  end: number;
}

/** Parti di un turno in un giorno: gestisce mezzanotte, turni spezzati e 24 ore. */
export function segments(day: string, st: Pick<ShiftType, "start_time" | "end_time" | "start_time2" | "end_time2">): Segment[] {
  const out: Segment[] = [];
  const pairs: [string | null, string | null][] = [
    [st.start_time, st.end_time],
    [st.start_time2, st.end_time2],
  ];
  let prevEnd = -Infinity;
  for (const [a, b] of pairs) {
    if (!a || !b) continue;
    const s = hhmm(a);
    const e = hhmm(b);
    let start = romeToUtc(day, s);
    if (start < prevEnd) start = romeToUtc(addDays(day, 1), s);
    const endDay = e <= s ? addDays(day, 1) : day;
    let end = romeToUtc(endDay, e);
    if (end <= start) end = romeToUtc(addDays(endDay, 1), e);
    out.push({ start, end });
    prevEnd = end;
  }
  return out;
}

export function hasTime(st: Pick<ShiftType, "start_time">): boolean {
  return !!st.start_time;
}

/** Ore reali (cambio d'ora compreso). */
export function hours(day: string, st: ShiftType): number {
  return segments(day, st).reduce((h, s) => h + (s.end - s.start) / 3600000, 0);
}

/** Turno di notte: lavoro che copre almeno in parte la fascia 00:00-05:00. */
export function isNight(st: ShiftType): boolean {
  if (!st.counts_as_work || !st.start_time || !st.end_time) return false;
  const check = (a: string | null, b: string | null) => {
    if (!a || !b) return false;
    const s = hhmm(a), e = hhmm(b);
    if (e <= s) return e > "00:00" || s < "05:00"; // passa la mezzanotte (chi finisce a mezzanotte in punto fa sera, non notte)
    return s < "05:00";
  };
  return check(st.start_time, st.end_time) || check(st.start_time2, st.end_time2);
}

export function timeLabel(st: ShiftType): string {
  if (!st.start_time || !st.end_time) return "";
  if (hhmm(st.start_time) === hhmm(st.end_time)) return "24 ore";
  const a = `${hhmm(st.start_time)}-${hhmm(st.end_time)}`;
  return st.start_time2 && st.end_time2 ? `${a} e ${hhmm(st.start_time2)}-${hhmm(st.end_time2)}` : a;
}

export interface PersonTotals {
  hours: number;
  nights: number;
  byType: Record<string, number>;
}

export function totals(assignments: Assignment[], types: ShiftType[]): Record<string, PersonTotals> {
  const map = new Map(types.map((t) => [t.id, t]));
  const out: Record<string, PersonTotals> = {};
  for (const a of assignments) {
    const st = map.get(a.shift_type_id);
    if (!st) continue;
    const t = (out[a.person_id] ??= { hours: 0, nights: 0, byType: {} });
    t.byType[st.id] = (t.byType[st.id] ?? 0) + 1;
    if (st.counts_as_work) t.hours += hours(a.day, st);
    if (isNight(st)) t.nights += 1;
  }
  return out;
}

export function formatHours(h: number): string {
  const r = Math.round(h * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toLocaleString("it-IT", { maximumFractionDigits: 2 });
}
