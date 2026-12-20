import type { Person } from "@/types";

export function personName(p: Pick<Person, "first_name" | "last_name">): string {
  return p.last_name ? `${p.first_name} ${p.last_name}` : p.first_name;
}
