// Conversione tra ora locale di Roma e istanti UTC, cambio d'ora compreso.

const TZ = "Europe/Rome";
const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Scarto (in minuti) di Roma rispetto a UTC in un certo istante. */
export function offsetMinutes(utcMs: number): number {
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(utcMs))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - utcMs) / 60000);
}

/**
 * Istante UTC (ms) di un'ora locale di Roma. Nell'ora che non esiste (cambio
 * all'ora legale) va avanti; nell'ora doppia (ora solare) prende la prima.
 */
export function romeToUtc(day: string, time: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const naive = Date.UTC(y, m - 1, d, hh, mm);
  const o1 = offsetMinutes(naive - 60 * 60000 * 2);
  const o2 = offsetMinutes(naive + 60 * 60000 * 2);
  // prova prima l'offset più grande (ora legale) poi l'altro
  for (const o of [Math.max(o1, o2), Math.min(o1, o2)]) {
    const t = naive - o * 60000;
    if (offsetMinutes(t) === o) return t;
  }
  return naive - Math.min(o1, o2) * 60000;
}

export function hhmm(t: string | null): string {
  return t ? t.slice(0, 5) : "";
}
