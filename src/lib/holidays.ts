import { addDays } from "./dates";

/** Pasqua (calcolo di Gauss/Meeus per il calendario gregoriano). */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const FIXED = ["01-01", "01-06", "04-25", "05-01", "06-02", "08-15", "11-01", "12-08", "12-25", "12-26"];

/** Festività nazionali italiane (con Pasquetta) che cadono nei giorni dati. */
export function holidaysIn(days: string[]): Set<string> {
  const out = new Set<string>();
  const years = new Set(days.map((d) => Number(d.slice(0, 4))));
  for (const y of years) {
    for (const f of FIXED) out.add(`${y}-${f}`);
    out.add(addDays(easter(y), 1));
  }
  return new Set(days.filter((d) => out.has(d)));
}
