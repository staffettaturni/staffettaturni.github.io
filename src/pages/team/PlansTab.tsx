import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Plus } from "lucide-react";
import type { Team } from "@/types";
import { createPlan, listPlans } from "@/data/api";
import { addDays, dayShort, monthName, monthRange, parseDay, todayRome, weekRange } from "@/lib/dates";
import { Empty, ErrorText, Field, Loading, Sheet } from "@/components/ui";

export default function PlansTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const plans = useQuery({ queryKey: ["plans", team.id], queryFn: () => listPlans(team.id) });
  const [open, setOpen] = useState(false);
  const next = addDays(monthRange(todayRome())[1], 1);
  const [kind, setKind] = useState<"mese" | "settimana" | "libero">("mese");
  const [start, setStart] = useState(next);
  const [end, setEnd] = useState(monthRange(next)[1]);
  const [name, setName] = useState("");

  const range = (): [string, string] => kind === "mese" ? monthRange(start) : kind === "settimana" ? weekRange(start) : [start, end];
  const autoName = () => {
    const [s, e] = range();
    if (kind === "mese") { const d = parseDay(s); return `${monthName(d.getUTCMonth())[0].toUpperCase()}${monthName(d.getUTCMonth()).slice(1)} ${d.getUTCFullYear()}`; }
    return `${dayShort(s)} - ${dayShort(e)}`;
  };
  const create = useMutation({
    mutationFn: () => { const [s, e] = range(); return createPlan({ team_id: team.id, name: name.trim() || autoName(), start_date: s, end_date: e }); },
    onSuccess: (id) => { qc.invalidateQueries({ queryKey: ["plans", team.id] }); setOpen(false); nav(`/team/${team.id}/piano/${id}`); },
  });

  if (plans.isLoading) return <Loading />;
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> Nuovo piano</button>
      </div>
      <ErrorText error={plans.error} />
      {(plans.data ?? []).length === 0 ? <Empty>Nessun piano. Un piano è un periodo (un mese, una settimana) da riempire con i turni.</Empty> : (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {plans.data!.map((p) => (
            <li key={p.id}>
              <Link to={`/team/${team.id}/piano/${p.id}`} className="flex items-center justify-between gap-3 px-3 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900">
                <span>
                  <span className="block font-medium">{p.name}</span>
                  <span className="block text-xs muted tnum">{dayShort(p.start_date)} - {dayShort(p.end_date)} {parseDay(p.end_date).getUTCFullYear()}</span>
                </span>
                <span className="flex items-center gap-2 text-xs muted">{p.current_version ? `Pubblicato, versione ${p.current_version}` : "Bozza"} <ChevronRight size={16} /></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Nuovo piano"
        footer={<><button className="btn" onClick={() => setOpen(false)}>Annulla</button><button className="btn btn-primary" disabled={create.isPending} onClick={() => create.mutate()}>Crea</button></>}>
        <div className="mb-3 grid grid-cols-3 gap-1 rounded-md border border-zinc-200 p-1 dark:border-zinc-800">
          {(["mese", "settimana", "libero"] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={`rounded px-2 py-1.5 text-sm capitalize ${kind === k ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : ""}`}>{k}</button>
          ))}
        </div>
        <Field label={kind === "libero" ? "Dal" : kind === "mese" ? "Un giorno del mese" : "Un giorno della settimana"}>
          <input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        {kind === "libero" && <Field label="Al" hint="Al massimo tre mesi."><input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>}
        <p className="mb-3 text-sm tnum">Periodo: {dayShort(range()[0])} - {dayShort(range()[1])}</p>
        <Field label="Nome (facoltativo)"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={autoName()} /></Field>
        <ErrorText error={create.error} />
      </Sheet>
    </div>
  );
}
