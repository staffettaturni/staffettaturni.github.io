// Date come stringhe "YYYY-MM-DD" (giorni di calendario, senza fuso).

export function parseDay(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function formatDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const x = parseDay(d);
  x.setUTCDate(x.getUTCDate() + n);
  return formatDay(x);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
}

export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Periodo scritto per intero, con la fine dopo l'inizio e, se dati, dentro i limiti. */
export function validRange(start: string, end: string, min = "2000-01-01", max = "2100-12-31"): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && start >= min && start <= end && end <= max;
}

/** 0 = lunedì … 6 = domenica */
export function weekdayIndex(d: string): number {
  return (parseDay(d).getUTCDay() + 6) % 7;
}

const GIORNI = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];
const GIORNI_LUNGHI = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"];
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

export function weekdayShort(d: string): string {
  return GIORNI[weekdayIndex(d)];
}

const valid = (x: Date) => !Number.isNaN(x.getTime());

// una data svuotata mentre si compila non deve far cadere la pagina
export function dayLong(d: string): string {
  const x = parseDay(d);
  if (!valid(x)) return "…";
  return `${GIORNI_LUNGHI[weekdayIndex(d)]} ${x.getUTCDate()} ${MESI[x.getUTCMonth()]}`;
}

export function dayShort(d: string): string {
  const x = parseDay(d);
  if (!valid(x)) return "…";
  return `${x.getUTCDate()} ${MESI[x.getUTCMonth()].slice(0, 3)}`;
}

export function monthName(m: number): string {
  return MESI[m];
}

export function isWeekend(d: string): boolean {
  return weekdayIndex(d) >= 5;
}

export function todayRome(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Primo e ultimo giorno del mese che contiene d. */
export function monthRange(d: string): [string, string] {
  const x = parseDay(d);
  const first = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1));
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0));
  return [formatDay(first), formatDay(last)];
}

/** Lunedì e domenica della settimana che contiene d. */
export function weekRange(d: string): [string, string] {
  const start = addDays(d, -weekdayIndex(d));
  return [start, addDays(start, 6)];
}
