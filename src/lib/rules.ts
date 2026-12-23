import type { Assignment, DayPart, Person, PlanRequest, ShiftType, TeamRules } from "@/types";
import { addDays, eachDay, parseDay } from "./dates";
import { hhmm } from "./time";
import { holidaysIn } from "./holidays";

export const HOTEL_RULES: TeamRules = {
  copertura: true, off_settimanale: true, mezza_giornata: true, spezzati: true,
  pausa_spezzato: 2, cambio_mattina: "15:00", servizi_full: 2, servizi_part: 1, riposo_ore: 10,
};
export const GENERIC_RULES: TeamRules = {
  copertura: true, off_settimanale: false, mezza_giornata: false, spezzati: false,
  pausa_spezzato: 2, cambio_mattina: "14:00", servizi_full: 1, servizi_part: 1, riposo_ore: 0,
};
// Ricevimento, ristorazione e farmacia: un solo servizio al giorno (lo spezzato è un turno a sé), un off a settimana, riposo di 11 ore.
const BASE_ONE: TeamRules = { ...GENERIC_RULES, off_settimanale: true, riposo_ore: 11 };
export const RULES_BY_CATEGORY: Record<string, TeamRules> = {
  hotel_ristoranti: HOTEL_RULES,
  ricevimento: BASE_ONE,
  ristorazione: { ...BASE_ONE, spezzati: true, riposo_ore: 10 }, // un turno per persona al giorno: continuato (un blocco) o spezzato (due blocchi nello stesso turno)
  farmacia: BASE_ONE,
  generico: GENERIC_RULES,
};
/** Quali regole ha senso mostrare per ogni categoria (le altre restano spente). */
export const RULE_FIELDS: Record<string, { rules: ("copertura" | "off_settimanale" | "solo_minimo" | "mezza_giornata" | "spezzati" | "completa_full_time")[]; params: ("off_giorni" | "cambio_mattina" | "pausa_spezzato" | "servizi_full" | "servizi_part")[] }> = {
  hotel_ristoranti: { rules: ["copertura", "off_settimanale", "mezza_giornata", "spezzati"], params: ["cambio_mattina", "pausa_spezzato", "servizi_full", "servizi_part"] },
  ricevimento: { rules: ["copertura", "off_settimanale", "solo_minimo"], params: ["off_giorni"] },
  ristorazione: { rules: ["copertura", "off_settimanale", "solo_minimo", "spezzati"], params: ["off_giorni", "pausa_spezzato"] },
  farmacia: { rules: [], params: [] },
  generico: { rules: ["copertura", "off_settimanale", "solo_minimo"], params: ["off_giorni"] },
};
export function rulesFor(category: string | undefined, saved?: Partial<TeamRules>): TeamRules {
  return { ...(RULES_BY_CATEGORY[category ?? "generico"] ?? GENERIC_RULES), ...(saved ?? {}) };
}

// ---------- orari ----------

const min = (t: string) => { const [h, m] = hhmm(t).split(":").map(Number); return h * 60 + m; };

/** Intervalli in minuti dall'inizio del giorno (oltre mezzanotte: > 1440). */
const spanCache = new WeakMap<ShiftType, [number, number][]>();
export function spans(st: ShiftType): [number, number][] {
  const hit = spanCache.get(st);
  if (hit) return hit;
  const out: [number, number][] = [];
  const pairs: [string | null, string | null][] = [[st.start_time, st.end_time], [st.start_time2, st.end_time2]];
  let prev = -1;
  for (const [a, b] of pairs) {
    if (!a || !b) continue;
    let s = min(a), e = min(b);
    if (e <= s) e += 1440; // passa la mezzanotte (o 24 ore)
    if (s < prev) { s += 1440; e += 1440; }
    out.push([s, e]); prev = e;
  }
  spanCache.set(st, out);
  return out;
}

/** Mattina se inizia prima del cambio; pomeriggio altrimenti; uno spezzato in un solo turno vale per entrambe. */
export function partOf(st: ShiftType, r: TeamRules): "mattina" | "pomeriggio" | "entrambe" | null {
  const sp = spans(st);
  if (sp.length === 0) return null;
  const cut = min(r.cambio_mattina);
  const parts = new Set(sp.map(([s]) => (s < cut ? "mattina" : "pomeriggio")));
  if (sp.some(([s, e]) => s < cut && e > cut + 30)) parts.add("pomeriggio");
  return parts.size > 1 ? "entrambe" : ([...parts][0] as "mattina" | "pomeriggio");
}

export function fitsPart(st: ShiftType, allowed: DayPart, r: TeamRules): boolean {
  if (allowed === "tutto") return true;
  if (allowed === "nessuna") return false;
  const p = partOf(st, r);
  return p === allowed || p === null;
}

function overlap(a: [number, number][], b: [number, number][]) {
  return a.some(([s1, e1]) => b.some(([s2, e2]) => s1 < e2 && s2 < e1));
}

/** Spezzato: nello stesso giorno c'è una pausa lunga tra due parti di lavoro. */
export function isSplitDay(sts: ShiftType[], r: TeamRules): boolean {
  const all = sts.filter((s) => s.counts_as_work).flatMap(spans).sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < all.length; i++) if (all[i][0] - all[i - 1][1] >= r.pausa_spezzato * 60) return true;
  return false;
}

export function isActive(st: ShiftType, day: string): boolean {
  return (!st.active_from || day >= st.active_from) && (!st.active_to || day <= st.active_to)
    && !(st.closed_weekdays ?? []).includes(isoWeekday(day));
}

/** Giorno della settimana ISO: 1 = lunedì … 7 = domenica. */
export const isoWeekday = (day: string) => ((parseDay(day).getUTCDay() + 6) % 7) + 1;

/** Settimane da lunedì a domenica, tagliate sul periodo. */
export function weeksOf(days: string[]): string[][] {
  const out: string[][] = [];
  for (const d of days) {
    if (out.length === 0 || isoWeekday(d) === 1) out.push([]);
    out[out.length - 1].push(d);
  }
  return out;
}

// ---------- vincoli per persona e giorno ----------

export interface Ctx {
  days: string[];
  people: Person[];
  slots: ShiftType[];          // tutti i tipi di turno del team
  requests: PlanRequest[];
  rules: TeamRules;
  /** Primo giorno delle settimane «pesanti»: lì riposo e spezzati contano il doppio. */
  heavyWeeks?: string[];
}

const expand = (r: PlanRequest) => (r.day_to && r.day_to > r.day ? eachDay(r.day, r.day_to) : [r.day]);

export function buildIndex(c: Ctx) {
  const personDay = new Map<string, { part: DayPart; why: string; off: boolean; ferie: boolean }>();
  const extra = new Map<string, number>(); // day|slot
  const closed = new Set<string>();         // day|slot
  for (const p of c.people) for (const d of c.days) {
    let part: DayPart = "tutto", why = "";
    const wd = isoWeekday(d);
    for (const a of p.availability ?? []) {
      if (a.weekday === wd && (!a.until || d <= a.until)) { part = a.part; why = a.note || "disponibilità fissa"; }
    }
    personDay.set(`${p.id}|${d}`, { part, why, off: false, ferie: false });
  }
  for (const r of c.requests) for (const d of expand(r)) {
    if (r.person_id) {
      const k = `${r.person_id}|${d}`;
      const cur = personDay.get(k);
      if (!cur) continue;
      if (r.kind === "off") personDay.set(k, { ...cur, part: "nessuna", why: "giorno off chiesto", off: true });
      else if (r.kind === "ferie") personDay.set(k, { ...cur, part: "nessuna", why: "ferie", ferie: true });
      else if (r.kind === "non_disponibile") personDay.set(k, { ...cur, part: "nessuna", why: r.note || "non disponibile" });
      else if (r.kind === "solo_mattina") personDay.set(k, { ...cur, part: cur.part === "nessuna" ? "nessuna" : "mattina", why: r.note || "solo mattina" });
      else if (r.kind === "solo_pomeriggio") personDay.set(k, { ...cur, part: cur.part === "nessuna" ? "nessuna" : "pomeriggio", why: r.note || "solo pomeriggio" });
    } else if (r.shift_type_id) {
      const k = `${d}|${r.shift_type_id}`;
      if (r.kind === "extra") extra.set(k, (extra.get(k) ?? 0) + (r.extra ?? 0));
      if (r.kind === "chiuso") closed.add(k);
    }
  }
  const workSlots = c.slots.filter((s) => s.counts_as_work && !s.deleted_at && spans(s).length > 0);
  const open = (d: string, s: ShiftType) => isActive(s, d) && !closed.has(`${d}|${s.id}`);
  const need = (d: string, s: ShiftType) => (open(d, s) ? (s.min_staff ?? 0) + (extra.get(`${d}|${s.id}`) ?? 0) : 0);
  return { personDay, extra, closed, workSlots, open, need };
}

// ---------- controllo ----------

export interface Issue { level: "errore" | "avviso"; day?: string; person_id?: string; shift_type_id?: string; text: string }

export function check(c: Ctx, assignments: Assignment[]): Issue[] {
  const r = c.rules;
  const ix = buildIndex(c);
  const types = new Map(c.slots.map((s) => [s.id, s]));
  const names = new Map(c.people.map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ")]));
  const out: Issue[] = [];
  const byPD = new Map<string, ShiftType[]>();
  const count = new Map<string, number>();
  const thirds = new Map<string, number>(); // persona|giorno -> servizi messi come terzo turno
  for (const a of assignments) {
    const st = types.get(a.shift_type_id);
    if (!st) continue;
    const k = `${a.person_id}|${a.day}`;
    if (a.extra_turn && st.counts_as_work) thirds.set(k, (thirds.get(k) ?? 0) + 1);
    byPD.set(k, [...(byPD.get(k) ?? []), st]);
    count.set(`${a.day}|${st.id}`, (count.get(`${a.day}|${st.id}`) ?? 0) + 1);
  }

  // servizi: aperti, coperti
  for (const d of c.days) for (const s of ix.workSlots) {
    const n = count.get(`${d}|${s.id}`) ?? 0;
    if (!ix.open(d, s) && n > 0) out.push({ level: "errore", day: d, shift_type_id: s.id, text: `${s.name} è chiuso in questo giorno ma ha ${n} ${n === 1 ? "persona" : "persone"}` });
    const need = ix.need(d, s);
    if (r.copertura && need > n) out.push({ level: "errore", day: d, shift_type_id: s.id, text: `${s.name} scoperto: ${n} su ${need}` });
  }

  for (const p of c.people) {
    const name = names.get(p.id)!;
    const cap = p.contract === "part" ? r.servizi_part : r.servizi_full;
    for (const d of c.days) {
      const sts = byPD.get(`${p.id}|${d}`) ?? [];
      const work = sts.filter((s) => s.counts_as_work);
      if (work.length === 0) continue;
      const pd = ix.personDay.get(`${p.id}|${d}`)!;
      for (const s of work) {
        if (p.excluded_shift_types?.includes(s.id)) out.push({ level: "errore", day: d, person_id: p.id, shift_type_id: s.id, text: `${name} non fa ${s.name}` });
        if (!fitsPart(s, pd.part, r)) out.push({ level: "errore", day: d, person_id: p.id, shift_type_id: s.id, text: `${name}: ${pd.why}${pd.part === "nessuna" ? "" : ` (${pd.part})`}, ma ha ${s.name}` });
      }
      for (let i = 0; i < work.length; i++) for (let j = i + 1; j < work.length; j++) {
        if (overlap(spans(work[i]), spans(work[j]))) out.push({ level: "errore", day: d, person_id: p.id, text: `${name}: ${work[i].name} e ${work[j].name} si sovrappongono` });
      }
      if (work.length - (thirds.get(`${p.id}|${d}`) ?? 0) > cap) out.push({ level: "avviso", day: d, person_id: p.id, text: `${name} (${p.contract === "part" ? "part time" : "full time"}) ha ${work.length} servizi` });
    }

    for (const w of weeksOf(c.days)) {
      const worked = w.filter((d) => (byPD.get(`${p.id}|${d}`) ?? []).some((s) => s.counts_as_work));
      const ferie = w.filter((d) => ix.personDay.get(`${p.id}|${d}`)?.ferie).length;
      if (r.off_settimanale && w.length === 7) {
        const off = r.off_giorni ?? 1, free = 7 - worked.length;
        if (free === 0) out.push({ level: "errore", day: w[0], person_id: p.id, text: `${name} non ha il giorno off nella settimana del ${short(w[0])}` });
        else if (free < off) out.push({ level: "errore", day: w[0], person_id: p.id, text: `${name} ha ${free === 1 ? "un solo giorno libero" : `solo ${free} giorni liberi`} nella settimana del ${short(w[0])}: ne servono ${off}` });
        else if (!r.solo_minimo && free - ferie > off) out.push({ level: "avviso", day: w[0], person_id: p.id, text: `${name} ha ${free - ferie} giorni liberi nella settimana del ${short(w[0])}` });
      }
      if (r.mezza_giornata) for (const d of w) {
        const pd = ix.personDay.get(`${p.id}|${d}`);
        const free = !(byPD.get(`${p.id}|${d}`) ?? []).some((s) => s.counts_as_work);
        if (!free || pd?.ferie) continue;
        const before = (byPD.get(`${p.id}|${addDays(d, -1)}`) ?? []).filter((s) => s.counts_as_work);
        const after = (byPD.get(`${p.id}|${addDays(d, 1)}`) ?? []).filter((s) => s.counts_as_work);
        if (before.some((s) => partOf(s, r) !== "mattina")) out.push({ level: "avviso", day: addDays(d, -1), person_id: p.id, text: `${name}: il giorno prima dell'off dovrebbe finire entro le ${r.cambio_mattina}` });
        if (after.some((s) => partOf(s, r) !== "pomeriggio")) out.push({ level: "avviso", day: addDays(d, 1), person_id: p.id, text: `${name}: il giorno dopo l'off dovrebbe iniziare dalle ${r.cambio_mattina}` });
      }
    }
  }

  if (r.spezzati) for (const w of weeksOf(c.days)) {
    const per = c.people.map((p) => ({ p, n: w.filter((d) => isSplitDay(byPD.get(`${p.id}|${d}`) ?? [], r)).length }))
      .filter((x) => x.p.contract !== "part");
    if (per.length > 1) {
      const max = Math.max(...per.map((x) => x.n)), lo = Math.min(...per.map((x) => x.n));
      if (max - lo > 1) out.push({ level: "avviso", day: w[0], text: `Spezzati non distribuiti in modo uguale nella settimana del ${short(w[0])}: ${per.filter((x) => x.n > 0).map((x) => `${names.get(x.p.id)} ${x.n}`).join(", ")}` });
    }
  }
  const sp = splitSpread(c, assignments);
  if (r.spezzati && sp && sp.max - sp.min > 1 && weeksOf(c.days).length > 1) {
    out.push({ level: "avviso", text: `Spezzati non uguali nel periodo: ${sp.hi.join(", ")} ${sp.max}, ${sp.lo.join(", ")} ${sp.min}` });
  }
  return out;
}

/** Spezzati dei full time nel periodo: chi ne ha di più e chi di meno (null se non c'è confronto). */
export function splitSpread(c: Ctx, assignments: Assignment[]): { max: number; min: number; hi: string[]; lo: string[] } | null {
  const rows = summarize(c, assignments);
  const full = rows.filter((x) => c.people.find((p) => p.id === x.person_id)?.contract !== "part");
  if (full.length < 2) return null;
  const max = Math.max(...full.map((x) => x.splits)), min = Math.min(...full.map((x) => x.splits));
  const nm = (id: string) => { const p = c.people.find((x) => x.id === id)!; return p.first_name; };
  return { max, min, hi: full.filter((x) => x.splits === max).map((x) => nm(x.person_id)), lo: full.filter((x) => x.splits === min).map((x) => nm(x.person_id)) };
}

const short = (d: string) => `${parseDay(d).getUTCDate()}/${parseDay(d).getUTCMonth() + 1}`;

// ---------- turni singoli ----------

export interface Single {
  day: string; person_id: string; has: ShiftType[];
  /** servizi che potrebbe aggiungere quel giorno; vuoto = una regola lo impedisce */
  options: { slot: ShiftType; split: boolean; uncovered: boolean }[];
}

/** Full time che in un giorno di lavoro hanno meno turni di quanti potrebbero farne. */
export function findSingles(c: Ctx, assignments: Assignment[]): Single[] {
  const r = c.rules;
  if (r.servizi_full < 2) return [];
  const ix = buildIndex(c);
  const types = new Map(c.slots.map((s) => [s.id, s]));
  const byPD = new Map<string, ShiftType[]>();
  const count = new Map<string, number>();
  for (const a of assignments) {
    const st = types.get(a.shift_type_id);
    if (!st?.counts_as_work) continue;
    const k = `${a.person_id}|${a.day}`;
    byPD.set(k, [...(byPD.get(k) ?? []), st]);
    count.set(`${a.day}|${st.id}`, (count.get(`${a.day}|${st.id}`) ?? 0) + 1);
  }
  const resting = (pid: string, d: string) => c.days.includes(d) && !byPD.has(`${pid}|${d}`) && !ix.personDay.get(`${pid}|${d}`)?.ferie;
  const out: Single[] = [];
  for (const d of c.days) for (const p of c.people) {
    const has = byPD.get(`${p.id}|${d}`);
    if (p.contract === "part" || !has || has.length >= r.servizi_full) continue;
    const part = ix.personDay.get(`${p.id}|${d}`)!.part;
    const options: Single["options"] = [];
    for (const s of ix.workSlots) {
      if (!ix.open(d, s) || has.some((h) => h.id === s.id) || p.excluded_shift_types?.includes(s.id)) continue;
      if (!fitsPart(s, part, r) || has.some((h) => overlap(spans(h), spans(s)))) continue;
      if (p.is_responsible && isSplitDay([...has, s], r)) continue;
      if (r.mezza_giornata && resting(p.id, addDays(d, 1)) && partOf(s, r) !== "mattina") continue;
      if (r.mezza_giornata && resting(p.id, addDays(d, -1)) && partOf(s, r) !== "pomeriggio") continue;
      options.push({ slot: s, split: isSplitDay([...has, s], r), uncovered: (count.get(`${d}|${s.id}`) ?? 0) < ix.need(d, s) });
    }
    // prima ciò che è scoperto, poi senza spezzato
    options.sort((a, b) => Number(b.uncovered) - Number(a.uncovered) || Number(a.split) - Number(b.split));
    out.push({ day: d, person_id: p.id, has, options });
  }
  return out;
}

// ---------- proposta automatica ----------

export interface ProposeResult { assignments: Assignment[]; uncovered: { day: string; shift_type_id: string; missing: number }[]; splits: number }


/** Minuti di riposo tra l'ultimo servizio di un giorno e il primo del giorno dopo (null se uno dei due è libero). */
export function restBetween(prev: ShiftType[], next: ShiftType[]): number | null {
  const a = prev.flatMap((x) => spans(x)), b = next.flatMap((x) => spans(x));
  if (a.length === 0 || b.length === 0) return null;
  return 1440 + Math.min(...b.map((x) => x[0])) - Math.max(...a.map((x) => x[1]));
}

function rng(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

/**
 * Propone i turni del periodo. `fixed` sono i turni già messi a mano che restano.
 * Prova molte volte con scelte un po' diverse e tiene la proposta migliore:
 * prima la copertura, poi il riposo a mezza giornata intorno all'off, poi meno spezzati e divisi in modo uguale.
 */
export function propose(c: Ctx, fixed: Assignment[], tries = 12, seed = 20261220): ProposeResult {
  let best: { res: ProposeResult & { half: number; imbalance: number; under: number; spread: number; rest: number; planImb: number }; score: number } | null = null;
  const rand = rng(seed);
  for (let t = 0; t < tries; t++) {
    const res = once(c, fixed, rand, t === 0 ? 0 : 1);
    const score = scoreOf(res);
    if (!best || score < best.score) best = { res, score };
  }
  const { assignments, uncovered, splits } = best!.res;
  return { assignments, uncovered, splits };
}

function scoreOf(res: ProposeResult & { half: number; imbalance: number; under: number; spread: number; rest: number; planImb: number }): number {
  const miss = res.uncovered.reduce((n, u) => n + u.missing, 0);
  return miss * 1000 + res.half * 60 + res.imbalance * 80 + res.planImb * 90 + res.rest * 45 + res.splits * 25 + res.under * 3 + res.spread;
}

function once(c: Ctx, fixed: Assignment[], rand: () => number, noise: number): ProposeResult & { half: number; imbalance: number; under: number; spread: number; rest: number; planImb: number } {
  const r = c.rules;
  const ix = buildIndex(c);
  const slots = ix.workSlots;
  const cap = (p: Person) => (p.contract === "part" ? r.servizi_part : r.servizi_full);
  const day: Map<string, ShiftType[]> = new Map(); // person|day
  const types = new Map(c.slots.map((s) => [s.id, s]));
  const out: Assignment[] = [];
  const cnt = new Map<string, number>(); // day|slot
  const fixedSet = new Set(fixed.map((a) => `${a.person_id}|${a.day}`));
  const add = (pid: string, d: string, s: ShiftType) => {
    const k = `${pid}|${d}`;
    day.set(k, [...(day.get(k) ?? []), s]);
    cnt.set(`${d}|${s.id}`, (cnt.get(`${d}|${s.id}`) ?? 0) + 1);
  };
  for (const a of fixed) {
    const s = types.get(a.shift_type_id);
    if (s) add(a.person_id, a.day, s);
  }
  const has = (pid: string, d: string) => (day.get(`${pid}|${d}`) ?? []).some((s) => s.counts_as_work);
  // una casella con OFF o Ferie messa a mano è un giorno libero deciso
  const fixedOff = new Set(fixed.filter((a) => types.get(a.shift_type_id) && !types.get(a.shift_type_id)!.counts_as_work).map((a) => `${a.person_id}|${a.day}`));
  const fixedPeople = new Set(fixed.map((a) => `${a.person_id}|${a.day}`));

  // 1. giorni off: uno per settimana (se la settimana è intera), dove pesa meno sulla copertura
  const offDays = new Set<string>();
  if (r.off_settimanale) {
    for (const w of weeksOf(c.days)) {
      if (w.length < 7) continue;
      const offCount = new Map<string, number>(w.map((d) => [d, 0]));
      const demand = new Map(w.map((d) => [d, slots.reduce((n, s) => n + ix.need(d, s), 0)]));
      const order = [...c.people].sort(() => (noise ? rand() - 0.5 : 0));
      for (const p of order) for (let k = 0; k < (r.off_giorni ?? 1); k++) {
        const asked = w.find((d) => !offDays.has(`${p.id}|${d}`) && (ix.personDay.get(`${p.id}|${d}`)?.off || (fixedOff.has(`${p.id}|${d}`) && !has(p.id, d))));
        if (asked) { offDays.add(`${p.id}|${asked}`); offCount.set(asked, offCount.get(asked)! + 1); continue; }
        const cands = w.filter((d) => !offDays.has(`${p.id}|${d}`) && !has(p.id, d) && !fixedPeople.has(`${p.id}|${d}`) && !ix.personDay.get(`${p.id}|${d}`)?.ferie);
        if (cands.length === 0) continue;
        const cost = (d: string) => {
          const pd = ix.personDay.get(`${p.id}|${d}`)!;
          let v = offCount.get(d)! * 10 + demand.get(d)! * 0.5;
          if (!slots.some((s) => ix.open(d, s))) v -= 1000; // tutto chiuso: quel giorno è libero comunque
          if (pd.part === "nessuna") v -= 30; // non disponibile: meglio che sia l'off
          // la mezza giornata prima e dopo deve essere possibile
          const prev = ix.personDay.get(`${p.id}|${addDays(d, -1)}`)?.part;
          const next = ix.personDay.get(`${p.id}|${addDays(d, 1)}`)?.part;
          if (prev === "pomeriggio") v += 8;
          if (next === "mattina") v += 8;
          return v + rand() * 6 * noise;
        };
        const d = cands.sort((a, b) => cost(a) - cost(b))[0];
        offDays.add(`${p.id}|${d}`);
        offCount.set(d, offCount.get(d)! + 1);
      }
    }
  }
  const allowed = (p: Person, d: string): DayPart => (offDays.has(`${p.id}|${d}`) || fixedOff.has(`${p.id}|${d}`) ? "nessuna" : ix.personDay.get(`${p.id}|${d}`)!.part);
  const halfRule = (p: Person, d: string, s: ShiftType) => {
    if (!r.mezza_giornata) return 0;
    let v = 0;
    const part = partOf(s, r);
    if (offDays.has(`${p.id}|${addDays(d, 1)}`) && part !== "mattina") v += 1;
    if (offDays.has(`${p.id}|${addDays(d, -1)}`) && part !== "pomeriggio") v += 1;
    return v;
  };
  const weekOf = new Map<string, string[]>();
  for (const w of weeksOf(c.days)) for (const d of w) weekOf.set(d, w);
  const splitsIn = (pid: string, d: string) => weekOf.get(d)!.filter((x) => isSplitDay(day.get(`${pid}|${x}`) ?? [], r)).length;
  const load = (pid: string, d: string) => weekOf.get(d)!.reduce((n, x) => n + (day.get(`${pid}|${x}`) ?? []).length, 0);

  const can = (p: Person, d: string, s: ShiftType, extraCap = 0) => {
    if (p.excluded_shift_types?.includes(s.id)) return false;
    if (!fitsPart(s, allowed(p, d), r)) return false;
    const cur = day.get(`${p.id}|${d}`) ?? [];
    if (cur.some((x) => x.id === s.id)) return false;
    if (cur.filter((x) => x.counts_as_work).length >= cap(p) + extraCap) return false;
    if (cur.some((x) => overlap(spans(x), spans(s)))) return false;
    // il responsabile fa solo turni continuati: l'eventuale spezzato lo mette a mano il planner
    if (p.is_responsible && isSplitDay([...cur, s], r)) return false;
    return true;
  };
  const cost = (p: Person, d: string, s: ShiftType) => {
    const cur = day.get(`${p.id}|${d}`) ?? [];
    let v = 0;
    v += halfRule(p, d, s) * 60;
    if (r.spezzati && isSplitDay([...cur, s], r) && !isSplitDay(cur, r)) {
      const others = c.people.filter((x) => x.id !== p.id && x.contract !== "part" && !x.is_responsible).map((x) => splitsIn(x.id, d));
      const lo = others.length ? Math.min(...others) : 0;
      v += 45 + 35 * Math.max(0, splitsIn(p.id, d) - lo);
    }
    if (cur.some((x) => x.service_id && x.service_id === s.service_id)) v -= 3;
    // un full time che ha già un servizio compatibile (es. colazione e poi pranzo) completa la sua giornata:
    // così restano libere più persone per gli altri servizi e servono meno spezzati
    if (cur.length > 0 && !isSplitDay([...cur, s], r)) v -= 14;
    v += load(p.id, d) * 1.5;
    if (r.solo_minimo) {
      // chi ha margine tra le persone: si evita già qui la chiusura seguita dall'apertura
      const rest = restBetween(day.get(`${p.id}|${addDays(d, -1)}`) ?? [], [s]);
      if (rest !== null && rest < (r.riposo_ore ?? 0) * 60) v += 50;
    }
    return v + rand() * 8 * noise;
  };

  // 2-3. giorno per giorno: molte prove, si tiene la migliore per quel giorno
  const uncovered: ProposeResult["uncovered"] = [];
  const count = (d: string, s: ShiftType) => cnt.get(`${d}|${s.id}`) ?? 0;
  const surplus = (d: string, s: ShiftType) => count(d, s) - ix.need(d, s);
  const dayGreedy = (d: string, rnd: number) => {
    const miss: ProposeResult["uncovered"] = [];
    // copertura: prima i servizi con meno persone possibili
    const units = slots.map((s) => ({ s, need: ix.need(d, s) - count(d, s) })).filter((u) => u.need > 0);
    const elig = new Map(units.map((u) => [u.s.id, c.people.filter((p) => can(p, d, u.s)).length + rand() * rnd * 1.5]));
    units.sort((a, b) => elig.get(a.s.id)! - elig.get(b.s.id)!);
    for (const u of units) {
      for (let k = 0; k < u.need; k++) {
        const cands = c.people.filter((p) => can(p, d, u.s));
        if (cands.length === 0) { miss.push({ day: d, shift_type_id: u.s.id, missing: u.need - k }); break; }
        let bestP = cands[0], bestV = Infinity;
        for (const p of cands) { const v = cost(p, d, u.s) + rand() * 10 * rnd; if (v < bestV) { bestV = v; bestP = p; } }
        add(bestP.id, d, u.s);
      }
    }
    // chi deve lavorare e non ha servizi ne riceve uno; i full time arrivano al loro numero senza spezzati
    if (!r.solo_minimo) for (const p of [...c.people].sort(() => (rnd ? rand() - 0.5 : 0))) {
      if (allowed(p, d) === "nessuna") continue;
      for (let round = 0; round < cap(p); round++) {
        const cur = day.get(`${p.id}|${d}`) ?? [];
        if (cur.filter((x) => x.counts_as_work).length >= cap(p)) break;
        const all = slots.filter((s) => ix.open(d, s) && can(p, d, s) && halfRule(p, d, s) === 0);
        let opts = all.filter((s) => !(cur.length > 0 && isSplitDay([...cur, s], r)));
        // un full time deve fare i suoi servizi: se non c'è altro che uno spezzato e le regole lo ammettono, meglio quello che un servizio solo
        if (opts.length === 0 && cur.length > 0 && r.spezzati && r.completa_full_time) opts = all;
        if (opts.length === 0) break;
        opts.sort((a, b) => surplus(d, a) - surplus(d, b) || (cur.some((x) => x.service_id === b.service_id) ? 1 : 0) - (cur.some((x) => x.service_id === a.service_id) ? 1 : 0) || rand() * rnd - 0.5 * rnd);
        add(p.id, d, opts[0]);
      }
    }
    return miss;
  };
  const dayScore = (d: string, miss: ProposeResult["uncovered"]) => {
    let v = miss.reduce((n, u) => n + u.missing, 0) * 1000;
    for (const p of c.people) {
      const sts = day.get(`${p.id}|${d}`) ?? [];
      v += sts.reduce((n, x) => n + halfRule(p, d, x), 0) * 60;
      if (isSplitDay(sts, r)) v += 25 + 20 * (splitsIn(p.id, d) - 1);
      if (allowed(p, d) !== "nessuna" && sts.length < cap(p)) v += r.completa_full_time ? 40 * (cap(p) - sts.length) : 2; // un full time col servizio in meno pesa più di uno spezzato
    }
    return v;
  };
  for (const d of c.days) {
    const saved = c.people.map((p) => [p.id, day.get(`${p.id}|${d}`)] as const);
    const savedCnt = slots.map((s) => [s.id, cnt.get(`${d}|${s.id}`)] as const);
    const restore = () => {
      for (const [pid, v] of saved) { if (v) day.set(`${pid}|${d}`, v); else day.delete(`${pid}|${d}`); }
      for (const [sid, v] of savedCnt) { if (v) cnt.set(`${d}|${sid}`, v); else cnt.delete(`${d}|${sid}`); }
    };
    let best: { score: number; miss: ProposeResult["uncovered"]; state: [string, ShiftType[] | undefined][]; cnt: [string, number | undefined][] } | null = null;
    const attempts = noise ? 14 : 1;
    for (let a = 0; a < attempts; a++) {
      restore();
      const miss = dayGreedy(d, a === 0 ? 0 : 1);
      const score = dayScore(d, miss);
      if (!best || score < best.score) {
        best = { score, miss, state: c.people.map((p) => [p.id, day.get(`${p.id}|${d}`)]), cnt: slots.map((s) => [s.id, cnt.get(`${d}|${s.id}`)]) };
      }
    }
    restore();
    for (const [pid, v] of best!.state) { if (v) day.set(`${pid}|${d}`, v); else day.delete(`${pid}|${d}`); }
    for (const [sid, v] of best!.cnt) { if (v) cnt.set(`${d}|${sid}`, v); else cnt.delete(`${d}|${sid}`); }
    uncovered.push(...best!.miss);
  }

  // 3b. miglioramento: si scambiano giornate intere (e giorni off) tra due persone finché la settimana migliora.
  // Gli scambi non cambiano mai la copertura: migliorano mezza giornata, spezzati divisi, carichi uguali.
  const locked = (pid: string, d: string) => fixedSet.has(`${pid}|${d}`) || fixedOff.has(`${pid}|${d}`)
    || !!ix.personDay.get(`${pid}|${d}`)?.off || !!ix.personDay.get(`${pid}|${d}`)?.ferie;
  const okFor = (p: Person, d: string, sts: ShiftType[]) => {
    const part = ix.personDay.get(`${p.id}|${d}`)!.part;
    return sts.every((x) => !p.excluded_shift_types?.includes(x.id) && fitsPart(x, part, r))
      && sts.filter((x) => x.counts_as_work).length <= cap(p)
      && !(p.is_responsible && isSplitDay(sts, r));
  };
  const dayset = new Set(c.days);
  const restMin = (r.riposo_ore ?? 0) * 60;
  const shortRest = (pid: string, d: string) => {
    const n = addDays(d, 1);
    if (!restMin || !dayset.has(n)) return 0;
    const g = restBetween(day.get(`${pid}|${d}`) ?? [], day.get(`${pid}|${n}`) ?? []);
    return g !== null && g < restMin ? 1 : 0;
  };
  const heavy = new Set(c.heavyWeeks ?? []);
  const weekScore = (w: string[]) => {
    const hw = heavy.has(w[0]) ? 2 : 1;
    let v = 0;
    const perSplit: number[] = [];
    for (const p of c.people) {
      let sp = 0, load = 0;
      for (const d of w) {
        const sts = day.get(`${p.id}|${d}`) ?? [];
        load += sts.length;
        if (isSplitDay(sts, r)) sp++;
        v += sts.reduce((n, x) => n + halfRule(p, d, x), 0) * 60;
        v += shortRest(p.id, d) * 40 * hw;
        if (allowed(p, d) !== "nessuna" && sts.length < cap(p)) v += 3;
      }
      if (p.contract !== "part") perSplit.push(sp);
      v += sp * sp * 6 * hw; // meglio pochi spezzati a testa che tanti a una sola persona
      v += load * load * 0.3;
    }
    if (r.spezzati && perSplit.length > 1) v += Math.max(0, Math.max(...perSplit) - Math.min(...perSplit) - 1) * 80;
    return v;
  };
  for (const w of weeksOf(c.days)) {
    let cur = weekScore(w);
    for (let pass = 0; pass < 6; pass++) {
      let improved = false;
      for (const d of w) for (let i = 0; i < c.people.length; i++) for (let j = i + 1; j < c.people.length; j++) {
        const p = c.people[i], q = c.people[j];
        if (locked(p.id, d) || locked(q.id, d) || offDays.has(`${p.id}|${d}`) || offDays.has(`${q.id}|${d}`)) continue;
        const A = day.get(`${p.id}|${d}`) ?? [], B = day.get(`${q.id}|${d}`) ?? [];
        if (A.length === 0 && B.length === 0) continue;
        if (!okFor(p, d, B) || !okFor(q, d, A)) continue;
        day.set(`${p.id}|${d}`, B); day.set(`${q.id}|${d}`, A);
        const next = weekScore(w);
        if (next < cur - 1e-9) { cur = next; improved = true; } else { day.set(`${p.id}|${d}`, A); day.set(`${q.id}|${d}`, B); }
      }
      // scambio dei giorni off: p era off in a e lavora in b, q il contrario
      if (r.off_settimanale) for (const a of w) for (const b of w) {
        if (a === b) continue;
        for (const p of c.people) for (const q of c.people) {
          if (p.id === q.id || !offDays.has(`${p.id}|${a}`) || !offDays.has(`${q.id}|${b}`)) continue;
          if (offDays.has(`${p.id}|${b}`) || offDays.has(`${q.id}|${a}`)) continue;
          if (locked(p.id, a) || locked(p.id, b) || locked(q.id, a) || locked(q.id, b)) continue;
          if (ix.personDay.get(`${p.id}|${a}`)!.part === "nessuna" || ix.personDay.get(`${q.id}|${b}`)!.part === "nessuna") continue;
          const Qa = day.get(`${q.id}|${a}`) ?? [], Pb = day.get(`${p.id}|${b}`) ?? [];
          if (!okFor(p, a, Qa) || !okFor(q, b, Pb)) continue;
          offDays.delete(`${p.id}|${a}`); offDays.delete(`${q.id}|${b}`); offDays.add(`${p.id}|${b}`); offDays.add(`${q.id}|${a}`);
          day.set(`${p.id}|${a}`, Qa); day.set(`${q.id}|${a}`, []); day.set(`${q.id}|${b}`, Pb); day.set(`${p.id}|${b}`, []);
          const next = weekScore(w);
          if (next < cur - 1e-9) { cur = next; improved = true; }
          else {
            offDays.add(`${p.id}|${a}`); offDays.add(`${q.id}|${b}`); offDays.delete(`${p.id}|${b}`); offDays.delete(`${q.id}|${a}`);
            day.set(`${p.id}|${a}`, []); day.set(`${q.id}|${a}`, Qa); day.set(`${q.id}|${b}`, []); day.set(`${p.id}|${b}`, Pb);
          }
        }
      }
      if (!improved) break;
    }
  }

  // 4. spezzati divisi in modo uguale: si scambiano giornate intere tra chi ne ha di più e chi meno
  const fits = (p: Person, d: string, sts: ShiftType[]) =>
    allowed(p, d) !== "nessuna" && sts.every((x) => !p.excluded_shift_types?.includes(x.id) && fitsPart(x, allowed(p, d), r)) &&
    sts.filter((x) => x.counts_as_work).length <= cap(p) && sts.every((x) => halfRule(p, d, x) === 0) && !(p.is_responsible && isSplitDay(sts, r));
  const full = c.people.filter((p) => p.contract !== "part" && !p.is_responsible); // i responsabili non fanno spezzati: non entrano nella divisione
  let imbalance = 0;
  if (r.spezzati) for (const w of weeksOf(c.days)) {
    for (let guard = 0; guard < 30; guard++) {
      const per = full.map((p) => ({ p, n: w.filter((d) => isSplitDay(day.get(`${p.id}|${d}`) ?? [], r)).length }));
      per.sort((a, b) => b.n - a.n);
      if (per.length < 2 || per[0].n - per[per.length - 1].n <= 1) break;
      let done = false;
      for (const hi of per.filter((x) => x.n === per[0].n)) {
        for (const lo of [...per].reverse().filter((x) => x.n <= per[0].n - 2)) {
          for (const d of w) {
            const A = day.get(`${hi.p.id}|${d}`) ?? [], B = day.get(`${lo.p.id}|${d}`) ?? [];
            if (!isSplitDay(A, r) || isSplitDay(B, r) || B.length === 0) continue;
            if (fixedSet.has(`${hi.p.id}|${d}`) || fixedSet.has(`${lo.p.id}|${d}`)) continue;
            if (!fits(lo.p, d, A) || !fits(hi.p, d, B)) continue;
            day.set(`${hi.p.id}|${d}`, B); day.set(`${lo.p.id}|${d}`, A);
            done = true; break;
          }
          if (done) break;
        }
        if (done) break;
      }
      if (!done) break;
    }
    const per = full.map((p) => w.filter((d) => isSplitDay(day.get(`${p.id}|${d}`) ?? [], r)).length);
    if (per.length > 1) imbalance += Math.max(0, Math.max(...per) - Math.min(...per) - 1);
  }

  // 4b. spezzati uguali su tutto il periodo: scambi di giornata tra chi ne ha di più e chi meno,
  // senza rompere l'equilibrio già raggiunto nella settimana
  let planImb = 0;
  if (r.spezzati && full.length > 1) {
    const total = (p: Person) => c.days.filter((d) => isSplitDay(day.get(`${p.id}|${d}`) ?? [], r)).length;
    const weekWide = (w: string[]) => {
      const per = full.map((p) => w.filter((d) => isSplitDay(day.get(`${p.id}|${d}`) ?? [], r)).length);
      return Math.max(...per) - Math.min(...per);
    };
    for (let guard = 0; guard < 60; guard++) {
      const per = full.map((p) => ({ p, n: total(p) })).sort((a, b) => b.n - a.n);
      if (per[0].n - per[per.length - 1].n <= 1) break;
      let done = false;
      for (const hi of per.filter((x) => x.n === per[0].n)) {
        for (const lo of [...per].reverse().filter((x) => x.n <= per[0].n - 2)) {
          for (const d of c.days) {
            const A = day.get(`${hi.p.id}|${d}`) ?? [], B = day.get(`${lo.p.id}|${d}`) ?? [];
            if (!isSplitDay(A, r) || isSplitDay(B, r) || B.length === 0) continue;
            if (fixedSet.has(`${hi.p.id}|${d}`) || fixedSet.has(`${lo.p.id}|${d}`)) continue;
            if (!fits(lo.p, d, A) || !fits(hi.p, d, B)) continue;
            const w = weeksOf(c.days).find((x) => x.includes(d))!;
            const before = weekWide(w);
            day.set(`${hi.p.id}|${d}`, B); day.set(`${lo.p.id}|${d}`, A);
            if (weekWide(w) > Math.max(1, before)) { day.set(`${hi.p.id}|${d}`, A); day.set(`${lo.p.id}|${d}`, B); continue; }
            done = true; break;
          }
          if (done) break;
        }
        if (done) break;
      }
      if (!done) break;
    }
    const tot = full.map(total);
    planImb = Math.max(0, Math.max(...tot) - Math.min(...tot) - 1);
  }

  for (const [k, sts] of day) {
    if (sts.length === 0) continue;
    const [pid, d] = k.split("|");
    for (const st of sts) out.push({ person_id: pid, day: d, shift_type_id: st.id, service_id: fixed.find((a) => a.person_id === pid && a.day === d && a.shift_type_id === st.id)?.service_id ?? null });
  }
  let splits = 0, half = 0, under = 0, spread = 0, rest = 0;
  for (const p of c.people) {
    let sp = 0;
    for (const d of c.days) {
      const sts = day.get(`${p.id}|${d}`) ?? [];
      if (isSplitDay(sts, r)) { splits++; sp++; }
      half += sts.reduce((n, x) => n + halfRule(p, d, x), 0);
      rest += shortRest(p.id, d);
      if (allowed(p, d) !== "nessuna" && sts.length < cap(p)) under++;
    }
    spread += sp * sp;
  }
  return { assignments: out, uncovered, splits, half, imbalance, under, spread, rest, planImb };
}

// ---------- riepilogo per persona ----------

export interface PersonSummary { person_id: string; days: number; splits: number; weekends: number; holidays: number; shortRests: number; thirds: number }

/** Giorni di lavoro, spezzati, weekend e festivi lavorati e riposi corti di ogni persona nel periodo. */
export function summarize(c: Ctx, assignments: Assignment[]): PersonSummary[] {
  const types = new Map(c.slots.map((s) => [s.id, s]));
  const hol = holidaysIn(c.days);
  const dayset = new Set(c.days);
  const restMin = (c.rules.riposo_ore ?? 0) * 60;
  return c.people.map((p) => {
    const by = new Map<string, ShiftType[]>();
    for (const a of assignments) {
      const t = types.get(a.shift_type_id);
      if (a.person_id === p.id && t && t.counts_as_work) by.set(a.day, [...(by.get(a.day) ?? []), t]);
    }
    let splits = 0, holidays = 0, shortRests = 0;
    const thirds = assignments.filter((a) => a.person_id === p.id && a.extra_turn).length;
    const weekends = new Set<string>();
    for (const [d, sts] of by) {
      if (isSplitDay(sts, c.rules)) splits++;
      if (hol.has(d)) holidays++;
      const wd = isoWeekday(d);
      if (wd >= 6) weekends.add(addDays(d, wd === 6 ? 0 : -1));
      const n = addDays(d, 1);
      if (restMin && dayset.has(n) && by.has(n)) {
        const g = restBetween(sts, by.get(n)!);
        if (g !== null && g < restMin) shortRests++;
      }
    }
    return { person_id: p.id, days: by.size, splits, weekends: weekends.size, holidays, shortRests, thirds };
  });
}
