export type Role = "planner" | "member";

export interface Team {
  id: string;
  name: string;
  role: Role;
  person_id: string | null;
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
}

/** Contenuto immutabile di una versione pubblicata (formato 1). */
export interface Snapshot {
  format: 1;
  team: { id: string; name: string };
  plan: { id: string; name: string; start_date: string; end_date: string; version: number };
  people: Pick<Person, "id" | "first_name" | "last_name">[];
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
