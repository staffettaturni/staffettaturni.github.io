import type { Assignment } from "@/types";

/** Persone per giorno e tipo di turno: coverage[day][shiftTypeId] */
export function coverage(assignments: Assignment[]): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const a of assignments) {
    const d = (out[a.day] ??= {});
    d[a.shift_type_id] = (d[a.shift_type_id] ?? 0) + 1;
  }
  return out;
}

/** Persone per giorno, tipo di turno e servizio: chiave `${shiftTypeId}|${serviceId}` */
export function coverageByService(assignments: Assignment[]): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const a of assignments) {
    if (!a.service_id) continue;
    const d = (out[a.day] ??= {});
    const k = `${a.shift_type_id}|${a.service_id}`;
    d[k] = (d[k] ?? 0) + 1;
  }
  return out;
}
