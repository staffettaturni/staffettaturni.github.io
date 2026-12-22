import { FarmaciaWeek } from "@/components/FarmaciaViews";
import { farmaciaSettings } from "@/lib/farmacia";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Assignment, Person, Service, ShiftType, Team } from "@/types";
import { listVersions } from "@/data/api";
import { eachDay, monthName, monthRange, parseDay, todayRome } from "@/lib/dates";
import { PlanGrid } from "@/components/PlanGrid";
import { Empty, ErrorText, Loading } from "@/components/ui";
import { personName } from "@/lib/people";

const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** Storico: tutti i turni pubblicati, mese per mese. Per ogni giorno vale l'ultima versione pubblicata. */
export default function HistoryTab({ team }: { team: Team }) {
  const versions = useQuery({ queryKey: ["versions", team.id], queryFn: () => listVersions(team.id) });
  const [ym, setYm] = useState(todayRome().slice(0, 7));
  const [person, setPerson] = useState<string>("");

  const merged = useMemo(() => {
    const all = versions.data ?? [];
    const latest = all.filter((v, i) => all.findIndex((x) => x.plan_id === v.plan_id) === i)
      .sort((a, b) => a.published_at.localeCompare(b.published_at)); // le più recenti per ultime: vincono
    const people = new Map<string, Person>();
    const types = new Map<string, ShiftType>();
    const services = new Map<string, Service>();
    const byDay = new Map<string, Assignment[]>();
    const duty: string[] = [];
    for (const v of latest) {
      duty.push(...(v.snapshot.pharmacy?.duty_days ?? []));
      for (const p of v.snapshot.people) people.set(p.id, { ...p, team_id: team.id });
      for (const t of v.snapshot.shift_types) types.set(t.id, t);
      for (const s of v.snapshot.services) services.set(s.id, s);
      const covered = new Set(eachDay(v.snapshot.plan.start_date, v.snapshot.plan.end_date));
      for (const d of covered) byDay.set(d, []);
      for (const a of v.snapshot.assignments) if (covered.has(a.day)) byDay.get(a.day)!.push(a);
    }
    return { people: [...people.values()], types: [...types.values()], services: [...services.values()], byDay, duty };
  }, [versions.data, team.id]);

  if (versions.isLoading) return <Loading />;
  const [from, to] = monthRange(`${ym}-01`);
  const days = eachDay(from, to);
  const assignments = days.flatMap((d) => merged.byDay.get(d) ?? []).filter((a) => !person || a.person_id === person);
  const people = person ? merged.people.filter((p) => p.id === person) : merged.people.filter((p) => assignments.some((a) => a.person_id === p.id));
  const first = [...merged.byDay.keys()].sort()[0];
  const log = (versions.data ?? []).slice().sort((a, b) => b.published_at.localeCompare(a.published_at));

  return (
    <div>
      <ErrorText error={versions.error} />
      {!first ? <Empty>Lo storico si riempie con i piani pubblicati.</Empty> : (<>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-1">
            <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Mese precedente" onClick={() => setYm(shiftMonth(ym, -1))}><ChevronLeft size={18} /></button>
            <span className="min-w-[9rem] text-center font-display text-lg font-semibold capitalize">{monthName(parseDay(from).getUTCMonth())} {parseDay(from).getUTCFullYear()}</span>
            <button className="btn btn-ghost h-9 w-9 p-0" aria-label="Mese successivo" onClick={() => setYm(shiftMonth(ym, 1))}><ChevronRight size={18} /></button>
          </div>
          <div className="min-w-[12rem]">
            <label className="label" htmlFor="storico-persona">Persona</label>
            <select id="storico-persona" className="input" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Tutto il team</option>
              {merged.people.map((p) => <option key={p.id} value={p.id}>{personName(p)}</option>)}
            </select>
          </div>
        </div>
        {assignments.length === 0 ? <Empty>Nessun turno pubblicato in questo mese.</Empty> : (
          team.category === "farmacia"
            ? <FarmaciaWeek days={days} people={people} assignments={assignments} types={merged.types} settings={{ ...farmaciaSettings(team.settings?.farmacia), duty_days: merged.duty }} />
            : <PlanGrid days={days} people={people} shiftTypes={merged.types} services={merged.services} assignments={assignments} showCoverage={!person} />
        )}
        <p className="mt-2 text-xs muted">Per ogni giorno si vede l'ultima versione pubblicata.</p>

        <h2 className="h2 mb-2 mt-8">Pubblicazioni</h2>
        <ul className="list">
          {log.map((v) => (
            <li key={v.id} className="px-3 py-2 text-sm">
              <span className="font-medium">{v.snapshot.plan.name}</span> · versione {v.version} · <span className="muted tnum">{new Date(v.published_at).toLocaleString("it-IT", { dateStyle: "medium", timeStyle: "short" })}</span>
              {v.snapshot.note && <span className="block muted">Nota: {v.snapshot.note}</span>}
            </li>
          ))}
        </ul>
      </>)}
    </div>
  );
}
