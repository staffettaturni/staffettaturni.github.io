// Modelli di calendario: per ogni lavoro i turni, le persone minime, le regole e la rotazione già pronti.
// Il catalogo è in catalogo.ts; qui ci sono la forma dei dati e quello che serve per usarli.
import type { Assignment, Category, Ciclo, Person, ShiftType, TeamRules } from "@/types";
import { daysBetween } from "./dates";
import { fillCycle } from "./cycle";
import { propose, rulesFor, type Ctx } from "./rules";

export interface TurnoModello {
  sigla: string; nome: string; colore: string;
  inizio: string | null; fine: string | null; inizio2: string | null; fine2: string | null;
  lavoro: boolean;           // conta come lavoro (ore, copertura)
  minimo: number | null;     // persone che servono
  chiusi: number[];          // giorni di chiusura, 1 = lunedì … 7 = domenica
}

export interface Modello {
  id: string;
  nome: string;
  settore: Settore;
  testo: string;             // una riga: come si lavora
  nota?: string;             // da sapere prima di usarlo
  cerca?: string;            // altre parole con cui lo si può cercare
  categoria: Category;
  turni: TurnoModello[];     // senza Riposo, che c'è in ogni team
  reparti: string[];
  regole: Partial<TeamRules>;
  /** Rotazione: sigle dei turni, null = casella vuota. Ogni persona parte `passo` giorni dopo la precedente. */
  ciclo: { sequenza: (string | null)[]; passo: number } | null;
  persone: number;           // quante ne servono per coprire tutti i turni (0 = dipende)
}

export const SETTORI = [
  "Sicurezza e soccorso", "Sanità e assistenza", "Trasporti", "Industria e servizi", "Commercio",
  "Ristorazione e ospitalità", "Uffici e tecnologia", "Scuola, cultura e sport", "Casa e associazioni", "Da comporre",
] as const;
export type Settore = (typeof SETTORI)[number];

/** Le rotazioni partono tutte da questo lunedì: così proseguono da un piano all'altro senza ricominciare da capo. */
export const INIZIO_CICLI = "2024-01-01";

const pulito = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Tutte le parole cercate devono comparire, senza badare ad accenti e maiuscole. */
export function trovaModelli(list: Modello[], testo: string): Modello[] {
  const parole = pulito(testo).split(/\s+/).filter(Boolean);
  return list.filter((m) => { const dove = pulito(`${m.nome} ${m.settore} ${m.testo} ${m.cerca ?? ""}`); return parole.every((p) => dove.includes(p)); });
}

/** Elenco scritto o incollato: una persona per riga (o separate da virgola o punto e virgola). */
export function leggiPersone(testo: string): { first_name: string; last_name: string | null }[] {
  return testo.split(/[\n,;]+/).map((r) => r.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean)
    .map((r) => { const i = r.indexOf(" "); return i < 0 ? { first_name: r.slice(0, 60), last_name: null } : { first_name: r.slice(0, i).slice(0, 60), last_name: r.slice(i + 1).slice(0, 60) }; });
}

/** Turni che nascono dalla rotazione del team. L'ordine delle persone decide chi parte da dove. */
export function riempiConCiclo(ciclo: Ciclo, persone: { id: string }[], dal: string, al: string): Assignment[] {
  return fillCycle({ sequence: ciclo.sequenza, personIds: persone.map((p) => p.id), start: dal, end: al, shift: ciclo.passo, offset: daysBetween(ciclo.inizio, dal) });
}

/** Il modello come se fosse già un team, con persone di esempio: serve per l'anteprima e per le prove. */
export function comeTeam(m: Modello, quante = m.persone): { types: ShiftType[]; people: Person[]; rules: TeamRules; ciclo: Ciclo | null } {
  const types: ShiftType[] = [
    { id: "RI", name: "Riposo", code: "RI", color: "#c2a878", start_time: null, end_time: null, start_time2: null, end_time2: null, counts_as_work: false, sort_order: 1 },
    ...m.turni.map((t, i) => ({ id: t.sigla, name: t.nome, code: t.sigla, color: t.colore, start_time: t.inizio, end_time: t.fine, start_time2: t.inizio2, end_time2: t.fine2,
      counts_as_work: t.lavoro, min_staff: t.minimo, closed_weekdays: t.chiusi, sort_order: i + 2 })),
  ];
  const people = Array.from({ length: quante }, (_, i) => ({ id: `p${i + 1}`, team_id: "", first_name: `Persona ${i + 1}`, last_name: null }));
  return { types, people, rules: rulesFor(m.categoria, m.regole), ciclo: m.ciclo && { ...m.ciclo, inizio: INIZIO_CICLI } };
}

/** Turni di esempio: la rotazione se c'è, altrimenti una proposta. */
export function esempio(m: Modello, days: string[], tries = 1): { types: ShiftType[]; people: Person[]; assignments: Assignment[] } {
  const { types, people, rules, ciclo } = comeTeam(m);
  if (ciclo) return { types, people, assignments: riempiConCiclo(ciclo, people, days[0], days[days.length - 1]) };
  const ctx: Ctx = { days, people, slots: types, requests: [], rules };
  const list = types.some((t) => t.min_staff) ? propose(ctx, [], tries).assignments : [];
  const busy = new Set(list.map((a) => `${a.person_id}|${a.day}`));
  if (list.length) for (const p of people) for (const day of days) if (!busy.has(`${p.id}|${day}`)) list.push({ person_id: p.id, day, shift_type_id: "RI", service_id: null });
  return { types, people, assignments: list };
}
