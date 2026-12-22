import type { Assignment } from "@/types";

export const cellKey = (personId: string, day: string) => `${personId}|${day}`;

function sig(a: Assignment): string {
  return `${a.shift_type_id}|${a.service_id ?? ""}|${a.start_time ?? ""}-${a.end_time ?? ""}/${a.start_time2 ?? ""}-${a.end_time2 ?? ""}`;
}

/** Caselle cambiate tra due elenchi di assegnazioni (aggiunte, tolte, modificate). */
function sigs(list: Assignment[]): Map<string, string> {
  const m = new Map<string, string[]>();
  for (const a of list) { const k = cellKey(a.person_id, a.day); m.set(k, [...(m.get(k) ?? []), sig(a)]); }
  return new Map([...m].map(([k, v]) => [k, v.sort().join(",")]));
}

export function diffCells(before: Assignment[], after: Assignment[]): Set<string> {
  const b = sigs(before);
  const a = sigs(after);
  const out = new Set<string>();
  for (const [k, v] of a) if (b.get(k) !== v) out.add(k);
  for (const k of b.keys()) if (!a.has(k)) out.add(k);
  return out;
}
