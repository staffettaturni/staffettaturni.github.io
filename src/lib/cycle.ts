import type { Assignment } from "@/types";
import { eachDay } from "./dates";

/**
 * Riempie un periodo ripetendo una sequenza (es. M M P P N - -).
 * Ogni persona parte sfasata di `shift` posizioni rispetto alla precedente.
 * Un elemento null nella sequenza lascia la casella vuota.
 */
export function fillCycle(opts: {
  sequence: (string | null)[];
  personIds: string[];
  start: string;
  end: string;
  shift: number;
  offset?: number;
  serviceId?: string | null;
  /** posizione di ogni persona nella rotazione, se non sono tutte quelle del team */
  positions?: number[];
}): Assignment[] {
  const { sequence, personIds, start, end, shift } = opts;
  const n = sequence.length;
  if (n === 0) return [];
  const out: Assignment[] = [];
  eachDay(start, end).forEach((day, d) => {
    personIds.forEach((pid, i) => {
      const idx = (((d + (opts.offset ?? 0) + (opts.positions?.[i] ?? i) * shift) % n) + n) % n;
      const st = sequence[idx];
      if (st) out.push({ person_id: pid, day, shift_type_id: st, service_id: opts.serviceId ?? null });
    });
  });
  return out;
}

/** Sfasamento che distribuisce le persone in modo uniforme sul ciclo. */
export function suggestedShift(sequenceLength: number, people: number): number {
  if (people <= 0 || sequenceLength <= 0) return 0;
  return Math.max(1, Math.round(sequenceLength / people));
}
