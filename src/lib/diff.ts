import type { Assignment } from "@/types";

export const cellKey = (personId: string, day: string) => `${personId}|${day}`;

function sig(a: Assignment): string {
  return `${a.shift_type_id}|${a.service_id ?? ""}`;
}

/** Caselle cambiate tra due elenchi di assegnazioni (aggiunte, tolte, modificate). */
export function diffCells(before: Assignment[], after: Assignment[]): Set<string> {
  const b = new Map(before.map((a) => [cellKey(a.person_id, a.day), sig(a)]));
  const a = new Map(after.map((x) => [cellKey(x.person_id, x.day), sig(x)]));
  const out = new Set<string>();
  for (const [k, v] of a) if (b.get(k) !== v) out.add(k);
  for (const k of b.keys()) if (!a.has(k)) out.add(k);
  return out;
}
