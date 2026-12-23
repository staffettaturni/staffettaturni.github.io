import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import type { Team } from "@/types";
import { createPlan, fillWithTeamCycle, listPeople, listPlans } from "@/data/api";
import { addDays, daysBetween, dayShort, monthName, monthRange, parseDay, todayRome, validRange, weekRange } from "@/lib/dates";
import { Empty, ErrorText, Field, Loading, Sheet } from "@/components/ui";
import PublishedTab from "./PublishedTab";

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
  const ciclo = team.settings?.ciclo;
  const people = useQuery({ queryKey: ["people", team.id], queryFn: () => listPeople(team.id), enabled: !!ciclo });
  const [fill, setFill] = useState(true);
  const canFill = !!ciclo && (people.data ?? []).length > 0;

  const range = (): [string, string] => kind === "mese" ? monthRange(start) : kind === "settimana" ? weekRange(start) : [start, end];
  const ok = validRange(...range()) && daysBetween(...range()) <= 92;
  const autoName = () => {
    const [s, e] = range();
    if (kind === "mese") { const d = parseDay(s); return `${monthName(d.getUTCMonth())[0].toUpperCase()}${monthName(d.getUTCMonth()).slice(1)} ${d.getUTCFullYear()}`; }
    return `${dayShort(s)} - ${dayShort(e)}`;
  };
  const create = useMutation({
    mutationFn: async () => {
      const [s, e] = range();
      const id = await createPlan({ team_id: team.id, name: name.trim() || autoName(), start_date: s, end_date: e });
      // il piano c'è già: se la rotazione non si scrive si apre vuoto e si riempie da Strumenti
      let filled = true;
      if (canFill && fill) try { await fillWithTeamCycle(team.id, id, ciclo, s, e); } catch { filled = false; }
      return { id, filled };
    },
    onSuccess: ({ id, filled }) => { qc.invalidateQueries({ queryKey: ["plans", team.id] }); setOpen(false); nav(`/team/${team.id}/piano/${id}`, { state: filled ? null : { vuoto: true } }); },
  });

  if (plans.isLoading) return <Loading />;
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button className="btn btn-primary" onClick={() => setOpen(true)}>Nuovo piano</button>
      </div>
      <ErrorText error={plans.error} />
      {(plans.data ?? []).length === 0 ? <Empty>Nessun piano. Un piano è un periodo (un mese, una settimana) da riempire con i turni.</Empty> : (
        <ul className="list">
          {plans.data!.map((p) => (
            <li key={p.id}>
              <Link to={`/team/${team.id}/piano/${p.id}`} className="flex items-center justify-between gap-3 px-3 py-3 hover:bg-ink/[0.04]">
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
      <h2 className="h2 mb-2 mt-8">Piani pubblicati</h2>
      <p className="mb-3 text-sm muted">Quello che vedono i membri del team: l'ultima versione di ogni piano.</p>
      <PublishedTab team={team} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Nuovo piano"
        footer={<><button className="btn" onClick={() => setOpen(false)}>Annulla</button><button className="btn btn-primary" disabled={create.isPending || !ok} onClick={() => create.mutate()}>Crea</button></>}>
        <div className="mb-3 grid grid-cols-3 gap-1 rounded-md border border-line p-1">
          {(["mese", "settimana", "libero"] as const).map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded px-2 py-1.5 text-sm capitalize ${kind === k ? "bg-ink text-paper" : ""}`}>{k}</button>
          ))}
        </div>
        {kind === "libero" ? (<>
          <Field label="Dal"><input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Al" hint="Al massimo tre mesi."><input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        </>) : (<>
          <Field label="Data di inizio" hint={kind === "mese" ? "Scegli una data qualsiasi: il piano parte dal primo del mese." : "Scegli una data qualsiasi: il piano parte dal lunedì di quella settimana."}>
            <input type="date" className="input" value={range()[0]} onChange={(e) => e.target.value && setStart(e.target.value)} />
          </Field>
          <Field label="Data di fine"><input type="date" className="input" value={range()[1]} readOnly tabIndex={-1} /></Field>
        </>)}
        <Field label="Nome (facoltativo)"><input className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={autoName()} /></Field>
        {canFill && (
          <label className="mb-3 flex cursor-pointer gap-3 rounded-md border border-line px-3 py-2.5">
            <input type="checkbox" className="mt-1" checked={fill} onChange={(e) => setFill(e.target.checked)} />
            <span><span className="block text-sm font-medium">Riempi subito con la rotazione del team</span><span className="block text-xs muted">Prosegue da dove arriva il piano prima. Poi puoi cambiare ogni casella.</span></span>
          </label>
        )}
        {ciclo && people.isSuccess && !canFill && <p className="mb-3 text-xs muted">Il team ha una rotazione pronta: aggiungi le persone nella scheda Persone e il piano si riempie da solo.</p>}
        <ErrorText error={create.error} />
      </Sheet>
    </div>
  );
}
