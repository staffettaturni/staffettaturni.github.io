export type Role = "planner" | "member";

export type Category = "generico" | "hotel_ristoranti" | "ricevimento" | "ristorazione" | "farmacia";

/** Nome mostrato all'utente; «hotel_ristoranti» è la categoria delle hostess. */
export const CATEGORY_LABEL: Record<Category, string> = {
  hotel_ristoranti: "Hostess", ricevimento: "Ricevimento", ristorazione: "Ristorazione", farmacia: "Farmacia", generico: "Generico",
};

export interface TeamRules {
  copertura: boolean;          // tutti i servizi coperti
  off_settimanale: boolean;    // un giorno off a settimana (6 su 7)
  mezza_giornata: boolean;     // prima dell'off solo mattina, dopo solo pomeriggio
  spezzati: boolean;           // spezzati solo se servono, uguali nella settimana
  pausa_spezzato: number;      // ore di pausa oltre le quali due servizi fanno uno spezzato
  cambio_mattina: string;      // "HH:MM": prima è mattina, dopo è pomeriggio
  servizi_full: number;        // servizi al giorno di un full time
  servizi_part: number;        // servizi al giorno di un part time
  completa_full_time?: boolean; // un full time fa tutti i suoi servizi, anche con uno spezzato e anche dove il minimo è già coperto
  riposo_ore: number;          // ore di riposo tra un giorno e il successivo (0 = non conta)
  off_giorni?: number;         // giorni liberi a settimana chiesti da off_settimanale (di base 1)
  solo_minimo?: boolean;       // la proposta mette solo le persone che servono; più giorni liberi non sono un problema
}

/** Rotazione del team: identificativi dei turni (null = casella vuota). Ogni persona parte `passo` giorni dopo la precedente. */
export interface Ciclo { sequenza: (string | null)[]; passo: number; inizio: string }

export interface TeamSettings { modello?: { id: string; nome: string }; ciclo?: Ciclo | null; rules?: Partial<TeamRules>; farmacia?: Partial<import("@/lib/farmacia").FarmaciaSettings> }

export interface Team {
  id: string;
  name: string;
  role: Role;
  person_id: string | null;
  category?: Category;
  settings?: TeamSettings;
}

export type DayPart = "tutto" | "mattina" | "pomeriggio" | "nessuna";

/** Disponibilità fissa: in quel giorno della settimana (1 = lunedì … 7 = domenica) lavora solo in quella parte. */
export interface Availability { weekday: number; part: Exclude<DayPart, "tutto">; until?: string | null; note?: string | null }

export type RequestKind = "off" | "ferie" | "solo_mattina" | "solo_pomeriggio" | "non_disponibile" | "non_reperibile" | "di_turno" | "extra" | "chiuso";

export interface PlanRequest {
  id?: string;
  plan_id?: string;
  team_id?: string;
  kind: RequestKind;
  person_id: string | null;
  shift_type_id: string | null;
  day: string;
  day_to: string | null;
  extra: number | null;
  note: string | null;
}

export interface Person {
  id: string;
  team_id: string;
  first_name: string;
  last_name: string | null;
  contact?: string | null;
  user_id?: string | null;
  sort_order?: number;
  deleted_at?: string | null;
  contract?: "full" | "part" | null;
  weekly_hours?: number | null;  // ore di contratto a settimana (farmacia)
  excluded_shift_types?: string[];
  availability?: Availability[];
  is_responsible?: boolean;      // responsabile: nella proposta solo turni continuati
}

export interface ShiftType {
  id: string;
  team_id?: string;
  name: string;
  code: string;
  color: string;
  start_time: string | null; // "HH:MM" o "HH:MM:SS"
  end_time: string | null;
  start_time2: string | null;
  end_time2: string | null;
  counts_as_work: boolean;
  sort_order?: number;
  deleted_at?: string | null;
  service_id?: string | null;   // ristorante
  min_staff?: number | null;    // persone minime
  active_from?: string | null;  // aperto dal
  active_to?: string | null;    // aperto fino al
  closed_weekdays?: number[];   // giorni di chiusura settimanale (1 = lunedì … 7 = domenica)
}

export interface Service {
  id: string;
  team_id?: string;
  name: string;
  sort_order?: number;
  deleted_at?: string | null;
}

export interface Plan {
  id: string;
  team_id: string;
  name: string;
  start_date: string; // YYYY-MM-DD
  end_date: string;
  current_version: number;
  deleted_at?: string | null;
}

export interface Assignment {
  id?: string;
  person_id: string;
  day: string; // YYYY-MM-DD
  shift_type_id: string;
  service_id: string | null;
  note?: string | null;
  start_time?: string | null;   // farmacia: orario libero del turno
  end_time?: string | null;
  start_time2?: string | null;
  end_time2?: string | null;
  extra_turn?: boolean;        // terzo turno, messo a mano per un'esigenza di servizio
}

/** Contenuto immutabile di una versione pubblicata (formato 1). */
export interface Snapshot {
  format: 1;
  team: { id: string; name: string };
  category?: Category;          // dalla versione del 22/12/2026
  rules?: Partial<TeamRules>;
  note?: string | null;         // nota del planner a questa pubblicazione
  plan: { id: string; name: string; start_date: string; end_date: string; version: number };
  people: Pick<Person, "id" | "first_name" | "last_name" | "weekly_hours">[];
  pharmacy?: Partial<import("@/lib/farmacia").FarmaciaSettings> | null;
  shift_types: ShiftType[];
  services: Service[];
  assignments: Assignment[];
}

export interface PlanVersion {
  id: string;
  plan_id: string;
  team_id: string;
  version: number;
  snapshot: Snapshot;
  published_at: string;
}

export type MemberRequestKind = "off" | "ferie" | "solo_mattina" | "solo_pomeriggio" | "non_disponibile";
export type MemberRequestStatus = "in_attesa" | "accettata" | "rifiutata" | "annullata" | "revocata";

export interface MemberRequest {
  id: string;
  team_id: string;
  person_id: string;
  kind: MemberRequestKind;
  day: string;
  day_to: string | null;
  note: string | null;
  status: MemberRequestStatus;
  answer: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface AppNotification {
  id: string;
  team_id: string | null;
  kind: "piano" | "richiesta" | "esito" | "invito";
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

/** Invito visto dal planner: non si sa se la mail ha un account. */
export interface TeamInvite { id: string; email: string; role: Role; person_id: string | null; created_at: string; expires_at: string; declined_at: string | null }
/** Invito visto da chi lo riceve. */
export interface MyInvite { id: string; team_name: string; role: Role; person: string | null; invited_by: string | null; expires_at: string }
