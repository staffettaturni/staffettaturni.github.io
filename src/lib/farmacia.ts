// Farmacia: orari liberi per persona e giorno (uno o due blocchi), ore di contratto, copertura per mezz'ora e reperibilità.
// Nel foglio che usavano a mano una «x» segna un orario: il turno va dalla prima all'ultima «x» e le ore sono la differenza.
import type { Assignment, Person, PlanRequest, ShiftType } from "@/types";
import { addDays, dayShort } from "./dates";
import { holidaysIn } from "./holidays";
import { buildIndex, isoWeekday, weeksOf, type Issue } from "./rules";

export type Block = [number, number]; // minuti dalla mezzanotte: [inizio, fine)
export type FPerson = Pick<Person, "id" | "first_name" | "last_name" | "weekly_hours">;

export interface FarmaciaSettings {
  open: string;        // apertura "HH:MM"
  close: string;       // chiusura
  lunch_from: string;  // inizio della pausa pranzo (si resta aperti con meno persone)
  lunch_to: string;
  min_people: number;  // persone minime a farmacia aperta
  min_lunch: number;   // persone minime nella pausa pranzo
  max_lunch: number;   // persone massime nella pausa pranzo (se uguale al minimo, ne va messa esattamente quella)
  open_days: number[]; // 1 = lunedì … 7 = domenica
  reperibilita: boolean; // la farmacia gestisce la reperibilità?
  duty_days?: string[];  // giorni delle settimane «di turno» del piano (non si salva nelle regole)
}

export const FARMACIA_DEFAULT: FarmaciaSettings = {
  open: "08:30", close: "20:30", lunch_from: "14:00", lunch_to: "16:00", min_people: 2, min_lunch: 1, max_lunch: 1, open_days: [1, 2, 3, 4, 5, 6], reperibilita: true,
};

export function farmaciaSettings(saved?: Partial<FarmaciaSettings> | null): FarmaciaSettings {
  const m = { ...FARMACIA_DEFAULT, ...(saved ?? {}) };
  // le regole salvate prima del massimo non lo hanno: si parte dal minimo; il massimo non scende mai sotto il minimo
  const max = saved?.max_lunch ?? Math.max(m.min_lunch, FARMACIA_DEFAULT.max_lunch);
  return { ...m, max_lunch: Math.max(max, m.min_lunch) };
}

/** Aperta in quel giorno? Nelle settimane di turno sempre; altrimenti nei giorni di apertura, esclusi i festivi. */
export function isOpenDay(d: string, s: FarmaciaSettings): boolean {
  if (s.duty_days?.includes(d)) return true;
  return s.open_days.includes(isoWeekday(d)) && !holidaysIn([d]).has(d);
}

// ---------- orari ----------

export const toMin = (t: string | null | undefined): number => {
  if (!t) return 0;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};
export const fromMin = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** «9», «9:30». */
export const shortTime = (m: number): string => (m % 60 === 0 ? String(Math.floor(m / 60)) : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`);
export const rangeLabel = (b: Block[]): string => b.map(([s, e]) => `${shortTime(s)}–${shortTime(e)}`).join(" · ");
export const hoursOf = (b: Block[]): number => b.reduce((n, [s, e]) => n + (e - s), 0) / 60;
/** «7», «8,5». */
export const fmtHours = (h: number): string => String(Math.round(h * 10) / 10).replace(".", ",");

// ---------- giorno di una persona ----------

export type Kind = "turno" | "reperibile" | "ferie" | "off";
export function kindOf(st: ShiftType): Kind {
  if (st.counts_as_work) return "turno";
  if (/reperib/i.test(st.name) || st.code.toUpperCase() === "R") return "reperibile";
  if (/ferie/i.test(st.name) || st.code.toUpperCase() === "F") return "ferie";
  return "off";
}

export interface DayInfo { blocks: Block[]; hours: number; onCall: boolean; off: boolean; ferie: boolean }
const EMPTY: DayInfo = { blocks: [], hours: 0, onCall: false, off: false, ferie: false };

export function blocksOfAssignment(a: Pick<Assignment, "start_time" | "end_time" | "start_time2" | "end_time2">): Block[] {
  const out: Block[] = [];
  if (a.start_time && a.end_time) out.push([toMin(a.start_time), toMin(a.end_time)]);
  if (a.start_time2 && a.end_time2) out.push([toMin(a.start_time2), toMin(a.end_time2)]);
  return out;
}

export function dayInfoMap(assignments: Assignment[], types: ShiftType[]): Map<string, DayInfo> {
  const kinds = new Map(types.map((t) => [t.id, kindOf(t)]));
  const m = new Map<string, DayInfo>();
  for (const a of assignments) {
    const k = kinds.get(a.shift_type_id);
    if (!k) continue;
    const key = `${a.person_id}|${a.day}`;
    const cur = m.get(key) ?? { ...EMPTY, blocks: [] };
    if (k === "turno") cur.blocks = [...cur.blocks, ...blocksOfAssignment(a)].sort((x, y) => x[0] - y[0]);
    if (k === "reperibile") cur.onCall = true;
    if (k === "ferie") cur.ferie = true;
    if (k === "off") cur.off = true;
    cur.hours = hoursOf(cur.blocks);
    m.set(key, cur);
  }
  return m;
}
export const infoOf = (m: Map<string, DayInfo>, pid: string, d: string): DayInfo => m.get(`${pid}|${d}`) ?? EMPTY;

// ---------- copertura ----------

export interface Slot { t: number; n: number; need: number; max: number }

/** Quante persone ci sono in ogni mezz'ora di apertura, e quante ne servono. */
export function coverageOf(day: string, people: { id: string }[], info: Map<string, DayInfo>, s: FarmaciaSettings): Slot[] {
  const o = toMin(s.open), c = toMin(s.close), ls = toMin(s.lunch_from), le = toMin(s.lunch_to);
  const open = isOpenDay(day, s);
  const out: Slot[] = [];
  for (let t = o; t + 30 <= c; t += 30) {
    let n = 0;
    for (const p of people) for (const [bs, be] of infoOf(info, p.id, day).blocks) if (bs <= t && t + 30 <= be) { n++; break; }
    out.push({ t, n, need: !open ? 0 : t >= ls && t < le ? s.min_lunch : s.min_people, max: open && t >= ls && t < le ? s.max_lunch : 99 });
  }
  return out;
}

// ---------- ore, contratto ----------

export interface WeekHours { week: string[]; hours: number; target: number | null }

/** Ore della persona in ogni settimana del periodo e ore di contratto (in proporzione se la settimana è parziale). */
export function weeklyHours(days: string[], p: { id: string; weekly_hours?: number | null }, info: Map<string, DayInfo>, s: FarmaciaSettings): WeekHours[] {
  return weeksOf(days).map((week) => {
    const open = Math.min(week.filter((d) => isOpenDay(d, s)).length, s.open_days.length);
    // settimana con giorni chiusi (festivi): il contratto scende in proporzione, ma sempre a ore intere
    const target = p.weekly_hours == null ? null : Math.round((p.weekly_hours * open) / Math.max(1, s.open_days.length));
    return { week, hours: week.reduce((n, d) => n + infoOf(info, p.id, d).hours, 0), target };
  });
}

export interface FarmaciaRow { person_id: string; days: number; hours: number; target: number | null; extra: number; missing: number; splits: number; onCall: number; sundays: number }

/** Per persona: ore del periodo, ore di contratto, ore in più (da segnare), ore che mancano, spezzati e reperibilità. */
export function summarizeFarmacia(days: string[], people: FPerson[], assignments: Assignment[], types: ShiftType[], s: FarmaciaSettings): FarmaciaRow[] {
  const info = dayInfoMap(assignments, types);
  return people.map((p) => {
    const wk = weeklyHours(days, p, info, s);
    let extra = 0, missing = 0;
    for (const w of wk) {
      if (w.target == null) continue;
      if (w.hours > w.target) extra += w.hours - w.target; else missing += w.target - w.hours;
    }
    let worked = 0, splits = 0, onCall = 0, sundays = 0;
    for (const d of days) {
      const i = infoOf(info, p.id, d);
      if (i.hours > 0) { worked++; if (i.blocks.length > 1) splits++; if (isoWeekday(d) === 7) sundays++; }
      if (i.onCall) onCall++;
    }
    const target = wk.every((w) => w.target == null) ? null : wk.reduce((n, w) => n + (w.target ?? 0), 0);
    return { person_id: p.id, days: worked, hours: wk.reduce((n, w) => n + w.hours, 0), target, extra, missing, splits, onCall, sundays };
  });
}

// ---------- controllo ----------

export interface FCtx { days: string[]; people: Person[]; requests: PlanRequest[]; settings: FarmaciaSettings; riposo_ore: number }

/** Una persona è libera di lavorare «solo mattina», «solo pomeriggio» o per niente in un giorno: vale per le sue esigenze e per la scheda. */
function allowedPart(c: FCtx) {
  const ix = buildIndex({ days: c.days, people: c.people, slots: [], requests: c.requests, rules: { copertura: false, off_settimanale: false, mezza_giornata: false, spezzati: false, pausa_spezzato: 2, cambio_mattina: c.settings.lunch_from, servizi_full: 1, servizi_part: 1, riposo_ore: 0 } });
  return (pid: string, d: string) => ix.personDay.get(`${pid}|${d}`) ?? { part: "tutto" as const, why: "", off: false, ferie: false };
}

function fitsPart(blocks: Block[], part: string, ls: number): boolean {
  if (part === "tutto") return true;
  if (part === "nessuna") return blocks.length === 0;
  if (part === "mattina") return blocks.every(([, e]) => e <= ls);
  return blocks.every(([s]) => s >= ls);
}

/** Giorni in cui la persona ha detto «non disponibile alla reperibilità». */
function noCallSet(c: FCtx): Set<string> {
  const out = new Set<string>();
  for (const r of c.requests) {
    if (r.kind !== "non_reperibile" || !r.person_id) continue;
    for (const d of c.days) if (d >= r.day && d <= (r.day_to ?? r.day)) out.add(`${r.person_id}|${d}`);
  }
  return out;
}

export function checkFarmacia(c: FCtx, assignments: Assignment[], types: ShiftType[]): Issue[] {
  const noCall = noCallSet(c);
  const s = c.settings, info = dayInfoMap(assignments, types), out: Issue[] = [];
  const ls = toMin(s.lunch_from);
  const name = new Map(c.people.map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ")]));
  const allowed = allowedPart(c);

  for (const d of c.days) {
    if (!isOpenDay(d, s)) continue;
    // copertura per fasce di mezz'ora, riunite quando sono di seguito
    const slots = coverageOf(d, c.people, info, s).filter((x) => x.n < x.need);
    let i = 0;
    while (i < slots.length) {
      let j = i;
      while (j + 1 < slots.length && slots[j + 1].t === slots[j].t + 30 && slots[j + 1].n === slots[i].n && slots[j + 1].need === slots[i].need) j++;
      const from = shortTime(slots[i].t), to = shortTime(slots[j].t + 30), n = slots[i].n;
      out.push({
        level: n === 0 ? "errore" : "avviso", day: d,
        text: n === 0 ? `Nessuno in farmacia dalle ${from} alle ${to}` : `Solo ${n} ${n === 1 ? "persona" : "persone"} (ne servono ${slots[i].need}) dalle ${from} alle ${to}`,
      });
      i = j + 1;
    }
  }

  // troppe persone nella pausa pranzo (oltre il massimo)
  for (const d of c.days) {
    if (!isOpenDay(d, s)) continue;
    const over = coverageOf(d, c.people, info, s).filter((x) => x.n > x.max);
    let i = 0;
    while (i < over.length) {
      let j = i;
      while (j + 1 < over.length && over[j + 1].t === over[j].t + 30 && over[j + 1].n === over[i].n) j++;
      out.push({ level: "avviso", day: d, text: `${over[i].n} persone (al massimo ${over[i].max}) dalle ${shortTime(over[i].t)} alle ${shortTime(over[j].t + 30)}: è la pausa pranzo` });
      i = j + 1;
    }
  }

  for (const p of c.people) {
    const nm = name.get(p.id)!;
    for (const d of c.days) {
      const x = infoOf(info, p.id, d);
      const a = allowed(p.id, d);
      if (s.reperibilita && x.onCall && noCall.has(`${p.id}|${d}`)) out.push({ level: "errore", day: d, person_id: p.id, text: `${nm}: non è disponibile alla reperibilità` });
      if (x.hours > 0 && !fitsPart(x.blocks, a.part, ls)) {
        out.push({ level: "errore", day: d, person_id: p.id, text: `${nm}: ${a.why || "non disponibile"}${a.part === "nessuna" ? "" : ` (${a.part})`}, ma lavora ${rangeLabel(x.blocks)}` });
      }
      for (let k = 1; k < x.blocks.length; k++) if (x.blocks[k][0] < x.blocks[k - 1][1]) out.push({ level: "errore", day: d, person_id: p.id, text: `${nm}: i due blocchi del giorno si sovrappongono` });
      if (x.hours > 10) out.push({ level: "avviso", day: d, person_id: p.id, text: `${nm}: giornata lunga, ${fmtHours(x.hours)} ore` });
      const nx = infoOf(info, p.id, addDays(d, 1));
      if (c.riposo_ore > 0 && x.blocks.length > 0 && nx.blocks.length > 0 && c.days.includes(addDays(d, 1))) {
        const rest = 1440 + nx.blocks[0][0] - x.blocks[x.blocks.length - 1][1];
        if (rest < c.riposo_ore * 60) out.push({ level: "avviso", day: addDays(d, 1), person_id: p.id, text: `${nm}: solo ${fmtHours(rest / 60)} ore di riposo tra ${dayShort(d)} e ${dayShort(addDays(d, 1))}` });
      }
    }
    for (const w of weeklyHours(c.days, p, info, s)) {
      if (w.target == null) continue;
      const diff = Math.round((w.hours - w.target) * 10) / 10;
      if (diff !== 0) out.push({ level: "avviso", day: w.week[0], person_id: p.id, text: `${nm}: ${fmtHours(w.hours)} ore nella settimana del ${dayShort(w.week[0])}, contratto ${fmtHours(w.target)} (${diff > 0 ? "+" : "−"}${fmtHours(Math.abs(diff))})` });
    }
  }
  return out;
}

// ---------- proposta ----------

export interface Pattern { blocks: Block[]; hours: number; split: boolean }

/** Gli orari più comuni, ricavati dall'apertura e dalla pausa pranzo: mattine, pomeriggi, spezzati e giornate continue. */
export function patternsFor(s: FarmaciaSettings): Pattern[] {
  const o = toMin(s.open), c = toMin(s.close), ls = toMin(s.lunch_from), le = toMin(s.lunch_to);
  const out = new Map<string, Pattern>();
  const add = (blocks: Block[]) => {
    if (blocks.some(([a, b]) => b - a < 150)) return;
    out.set(JSON.stringify(blocks), { blocks, hours: hoursOf(blocks), split: blocks.length > 1 });
  };
  const morn: Block[] = [], aft: Block[] = [];
  for (const st of [o, o + 30, o + 60]) for (const en of [ls - 60, ls - 30]) if (en > st) morn.push([st, en]);
  for (const st of [le, le + 30, le + 60]) for (const en of [c - 30, c]) if (en > st) aft.push([st, en]);
  for (const m of morn) add([m]);
  for (const a of aft) add([a]);
  for (const m of morn) if (m[1] - m[0] >= 240) for (const a of aft) if (a[1] - a[0] >= 210) add([m, a]);
  for (const st of [o, o + 30, o + 60]) for (const en of [le, le + 30]) add([[st, en]]);
  for (const st of [ls - 60, ls - 30, ls]) for (const en of [c - 30, c]) add([[st, en]]);
  return [...out.values()];
}

/** Le scorciatoie della scheda: le stesse, in poche voci. */
export function quickPatterns(s: FarmaciaSettings): { label: string; blocks: Block[] }[] {
  const o = toMin(s.open), c = toMin(s.close), ls = toMin(s.lunch_from), le = toMin(s.lunch_to);
  return [
    { label: "Mattina", blocks: [[o, ls - 30]] },
    { label: "Pomeriggio", blocks: [[le, c]] },
    { label: "Continuo fino a dopo pranzo", blocks: [[o + 30, le]] },
    { label: "Continuo dal pranzo", blocks: [[ls - 30, c]] },
    { label: "Spezzato", blocks: [[o, ls - 60], [le, c - 30]] },
  ];
}

export interface FarmaciaCell { person_id: string; day: string; blocks: Block[]; onCall: boolean; kind: "turno" | "off" | "ferie" | "" }

function rng(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

/**
 * Propone gli orari del periodo: prova molte combinazioni di orari comuni e tiene la migliore.
 * Pesa, in ordine: nessuno in farmacia, copertura minima, ore di contratto (né più né meno), riposo tra i giorni,
 * giornate troppo lunghe, spezzati uguali per tutti. Le caselle già compilate (fixed) restano come sono.
 */
export function proposeFarmacia(c: FCtx, fixed: Assignment[], types: ShiftType[], seed = 20261222): FarmaciaCell[] {
  const s = c.settings, o = toMin(s.open), cl = toMin(s.close), ls = toMin(s.lunch_from);
  const finfo = dayInfoMap(fixed, types);
  const allowed = allowedPart(c);
  const noCall = noCallSet(c);
  const pats = patternsFor(s);
  const nSlots = Math.max(0, Math.floor((cl - o) / 30));
  const need: number[][] = []; // per giorno, per mezz'ora
  const cap: number[][] = [];  // massimo per mezz'ora (solo nella pausa pranzo)
  const openDay = c.days.map((d) => isOpenDay(d, s));
  c.days.forEach((_, di) => {
    need[di] = Array.from({ length: nSlots }, (__, i) => (!openDay[di] ? 0 : o + i * 30 >= ls && o + i * 30 < toMin(s.lunch_to) ? s.min_lunch : s.min_people));
  });
  c.days.forEach((_, di) => {
    cap[di] = Array.from({ length: nSlots }, (__, i) => (openDay[di] && o + i * 30 >= ls && o + i * 30 < toMin(s.lunch_to) ? s.max_lunch : 99));
  });
  const P = c.people.length, D = c.days.length;
  // bloccata solo se c'è già un orario, un riposo o le ferie: chi è soltanto reperibile il turno lo riceve
  const locked = (pi: number, di: number) => { const x = finfo.get(`${c.people[pi].id}|${c.days[di]}`); return !!x && (x.blocks.length > 0 || x.off || x.ferie); };
  const allow: number[][][] = []; // [pi][di] -> indici dei pattern ammessi (-1 = niente)
  for (let pi = 0; pi < P; pi++) {
    allow[pi] = [];
    for (let di = 0; di < D; di++) {
      const a = allowed(c.people[pi].id, c.days[di]);
      if (locked(pi, di) || !openDay[di] || a.part === "nessuna" || (c.people[pi].weekly_hours ?? 1) === 0) { allow[pi][di] = [-1]; continue; }
      allow[pi][di] = [-1, ...pats.map((p, i) => (fitsPart(p.blocks, a.part, ls) ? i : -2)).filter((i) => i >= 0)];
    }
  }
  const weeks = weeksOf(c.days).map((w) => w.map((d) => c.days.indexOf(d)));
  const target = c.people.map((p) => weeks.map((w) => {
    if (p.weekly_hours == null) return null;
    const open = Math.min(w.filter((di) => openDay[di]).length, s.open_days.length);
    return Math.round((p.weekly_hours * open) / Math.max(1, s.open_days.length));
  }));
  const state: number[][] = Array.from({ length: P }, () => Array(D).fill(-1));
  const blocksAt = (pi: number, di: number): Block[] => (locked(pi, di) ? infoOf(finfo, c.people[pi].id, c.days[di]).blocks : state[pi][di] >= 0 ? pats[state[pi][di]].blocks : []);

  const score = (): number => {
    let v = 0;
    const counts = new Int16Array(nSlots);
    for (let di = 0; di < D; di++) {
      if (!openDay[di]) continue;
      counts.fill(0);
      for (let pi = 0; pi < P; pi++) for (const [bs, be] of blocksAt(pi, di)) {
        for (let t = Math.max(bs, o); t + 30 <= Math.min(be, cl); t += 30) counts[(t - o) / 30]++;
      }
      for (let i = 0; i < nSlots; i++) {
        const miss = need[di][i] - counts[i];
        if (miss > 0) v += counts[i] === 0 ? 400 : 70 * miss;
        else if (counts[i] > cap[di][i]) v += 60 * (counts[i] - cap[di][i]); // in pausa pranzo non più del massimo
      }
    }
    const splits: number[] = [];
    for (let pi = 0; pi < P; pi++) {
      const p = c.people[pi];
      weeks.forEach((w, wi) => {
        const tg = target[pi][wi];
        if (tg == null) return;
        let h = 0;
        for (const di of w) h += hoursOf(blocksAt(pi, di));
        const diff = h - tg;
        v += diff > 0 ? diff * 45 : -diff * 28;
      });
      let sp = 0;
      for (let di = 0; di < D; di++) {
        const b = blocksAt(pi, di);
        if (b.length === 0) continue;
        const hrs = hoursOf(b);
        if (hrs > 9) v += (hrs - 9) * 18;
        if (b.length > 1) { sp++; v += 5; }
        if (c.riposo_ore > 0 && di + 1 < D) {
          const nb = blocksAt(pi, di + 1);
          if (nb.length > 0 && 1440 + nb[0][0] - b[b.length - 1][1] < c.riposo_ore * 60) v += 35;
        }
      }
      if ((p.weekly_hours ?? 0) >= 24) splits.push(sp);
    }
    for (const sp of splits) v += sp * sp * 2;
    return v;
  };

  const cells = [];
  for (let pi = 0; pi < P; pi++) for (let di = 0; di < D; di++) if (allow[pi][di].length > 1) cells.push([pi, di] as const);
  if (cells.length > 0) {
    const rand = rng(seed);
    const evalCost = Math.max(1, D * (nSlots + P * 3));
    const iters = Math.max(4000, Math.min(60000, Math.floor(3e8 / evalCost)));
    let cur = score();
    let best = cur, bestState = state.map((r) => [...r]);
    for (let it = 0; it < iters; it++) {
      const temp = 40 * Math.pow(0.4 / 40, it / iters);
      const swap = rand() < 0.3;
      let undo: () => void;
      if (swap) {
        const di = Math.floor(rand() * D), a = Math.floor(rand() * P), b = Math.floor(rand() * P);
        if (a === b || !allow[a][di].includes(state[b][di]) || !allow[b][di].includes(state[a][di]) || allow[a][di].length === 1 || allow[b][di].length === 1) continue;
        const [x, y] = [state[a][di], state[b][di]];
        state[a][di] = y; state[b][di] = x;
        undo = () => { state[a][di] = x; state[b][di] = y; };
      } else {
        const [pi, di] = cells[Math.floor(rand() * cells.length)];
        const opts = allow[pi][di];
        const nv = opts[Math.floor(rand() * opts.length)];
        const old = state[pi][di];
        if (nv === old) continue;
        state[pi][di] = nv;
        undo = () => { state[pi][di] = old; };
      }
      const ns = score();
      if (ns <= cur || rand() < Math.exp((cur - ns) / temp)) {
        cur = ns;
        if (cur < best) { best = cur; bestState = state.map((r) => [...r]); }
      } else undo();
    }
    for (let pi = 0; pi < P; pi++) state[pi] = bestState[pi];
  }

  // reperibilità: a giro, chi ne ha fatte meno e da più tempo; quelle già messe a mano restano
  const onCall = new Map<string, boolean>();
  const count = new Map(c.people.map((p) => [p.id, 0]));
  const last = new Map(c.people.map((p) => [p.id, -99]));
  for (const [k, v] of finfo) if (v.onCall) { onCall.set(k, true); const pid = k.split("|")[0]; count.set(pid, (count.get(pid) ?? 0) + 1); }
  if (s.reperibilita) c.days.forEach((d, di) => {
    if ([...finfo].some(([k, v]) => v.onCall && k.endsWith(`|${d}`))) return;
    const cands = c.people.filter((p) => allowed(p.id, d).part !== "nessuna" && (p.weekly_hours ?? 1) > 0 && !noCall.has(`${p.id}|${d}`));
    if (cands.length === 0) return;
    const pick = [...cands].sort((a, b) => (count.get(a.id)! - count.get(b.id)!) || (last.get(a.id)! - last.get(b.id)!))[0];
    onCall.set(`${pick.id}|${d}`, true);
    count.set(pick.id, count.get(pick.id)! + 1);
    last.set(pick.id, di);
  });

  const out: FarmaciaCell[] = [];
  for (let pi = 0; pi < P; pi++) for (let di = 0; di < D; di++) {
    const pid = c.people[pi].id, d = c.days[di];
    if (locked(pi, di)) continue;
    const a = allowed(pid, d);
    const blocks = blocksAt(pi, di);
    out.push({
      person_id: pid, day: d, blocks, onCall: !!onCall.get(`${pid}|${d}`),
      kind: blocks.length > 0 ? "turno" : a.ferie ? "ferie" : openDay[di] ? "off" : "",
    });
  }
  // reperibilità anche sulle caselle bloccate
  for (const [k] of onCall) {
    const [pid, d] = k.split("|");
    const cell = out.find((x) => x.person_id === pid && x.day === d);
    if (!cell && !finfo.get(k)?.onCall) {
      const f = finfo.get(k)!;
      out.push({ person_id: pid, day: d, blocks: f?.blocks ?? [], onCall: true, kind: f?.blocks.length ? "turno" : f?.ferie ? "ferie" : f?.off ? "off" : "" });
    }
  }
  return out;
}

/** I quattro tipi di casella della farmacia, per genere. */
export function typeIdsOf(types: Pick<ShiftType, "id" | "name" | "code" | "counts_as_work" | "deleted_at">[]): { turno?: string; reperibile?: string; off?: string; ferie?: string } {
  const out: { turno?: string; reperibile?: string; off?: string; ferie?: string } = {};
  for (const t of types) {
    if (t.deleted_at) continue;
    const k = kindOf(t as ShiftType);
    const key = k === "turno" ? "turno" : k;
    if (!out[key]) out[key] = t.id;
  }
  return out;
}

/** Le caselle proposte, come assegnazioni (per ricontrollarle con checkFarmacia). */
export function cellsToAssignments(cells: FarmaciaCell[], ids: { turno?: string; reperibile?: string; off?: string; ferie?: string }): Assignment[] {
  const out: Assignment[] = [];
  for (const c of cells) {
    if (c.blocks.length > 0 && ids.turno) {
      out.push({ person_id: c.person_id, day: c.day, shift_type_id: ids.turno, service_id: null,
        start_time: fromMin(c.blocks[0][0]), end_time: fromMin(c.blocks[0][1]),
        start_time2: c.blocks[1] ? fromMin(c.blocks[1][0]) : null, end_time2: c.blocks[1] ? fromMin(c.blocks[1][1]) : null });
    } else if (c.kind === "ferie" && ids.ferie) out.push({ person_id: c.person_id, day: c.day, shift_type_id: ids.ferie, service_id: null });
    else if (c.kind === "off" && ids.off) out.push({ person_id: c.person_id, day: c.day, shift_type_id: ids.off, service_id: null });
    if (c.onCall && ids.reperibile) out.push({ person_id: c.person_id, day: c.day, shift_type_id: ids.reperibile, service_id: null });
  }
  return out;
}
