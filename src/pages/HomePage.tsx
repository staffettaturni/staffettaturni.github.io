import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Plus } from "lucide-react";
import { createTeam, latestVersions, listTeams } from "@/data/api";
import { addDays, dayLong, todayRome } from "@/lib/dates";
import { timeLabel } from "@/lib/shifts";
import { Empty, ErrorText, Field, Loading, Sheet, ShiftChip } from "@/components/ui";

const PRESETS = [
  { value: "7x24", label: "7 giorni su 7, 24 ore", hint: "Mattina 06-14, Pomeriggio 14-22, Notte 22-06, Reperibilità, Riposo, Ferie" },
  { value: "pranzo_cena", label: "Pranzo e cena", hint: "Pranzo, Cena, Spezzato; servizi Sala e Cucina" },
  { value: "negozio", label: "Negozio", hint: "Apertura, Chiusura, Giornata" },
  { value: "vuoto", label: "Da zero", hint: "Crei tu i turni" },
];

export default function HomePage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const teams = useQuery({ queryKey: ["teams"], queryFn: listTeams });
  const linked = (teams.data ?? []).filter((t) => t.person_id);
  const versions = useQuery({
    queryKey: ["latest", linked.map((t) => t.id)],
    queryFn: () => latestVersions(linked.map((t) => t.id)),
    enabled: linked.length > 0,
  });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [preset, setPreset] = useState("7x24");
  const create = useMutation({
    mutationFn: () => createTeam(name.trim(), preset),
    onSuccess: (id) => { qc.invalidateQueries({ queryKey: ["teams"] }); setOpen(false); setName(""); nav(`/team/${id}`); },
  });

  const today = todayRome();
  const upcoming = useMemo(() => {
    const until = addDays(today, 13);
    const out: { day: string; team: string; code: string; color: string; name: string; time: string }[] = [];
    for (const v of versions.data ?? []) {
      const me = linked.find((t) => t.id === v.team_id)?.person_id;
      const types = new Map(v.snapshot.shift_types.map((t) => [t.id, t]));
      for (const a of v.snapshot.assignments) {
        if (a.person_id !== me || a.day < today || a.day > until) continue;
        const st = types.get(a.shift_type_id);
        if (st) out.push({ day: a.day, team: v.snapshot.team.name, code: st.code, color: st.color, name: st.name, time: timeLabel(st) });
      }
    }
    return out.sort((a, b) => a.day.localeCompare(b.day));
  }, [versions.data, linked, today]);

  if (teams.isLoading) return <Loading />;

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_1fr]">
      <section>
        <h1 className="h1 mb-3">I miei turni</h1>
        {linked.length === 0 ? (
          <Empty>Qui vedrai i tuoi turni dei prossimi 14 giorni, quando un planner ti collega a una persona del team.</Empty>
        ) : versions.isLoading ? <Loading /> : upcoming.length === 0 ? (
          <Empty>Nessun turno pubblicato nei prossimi 14 giorni.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {upcoming.map((u, i) => (
              <li key={i} className="flex items-center gap-3 px-3 py-2.5">
                <ShiftChip code={u.code} color={u.color} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm capitalize">{u.day === today ? "Oggi" : u.day === addDays(today, 1) ? "Domani" : dayLong(u.day)}</div>
                  <div className="truncate text-xs muted">{u.name} · {u.team}</div>
                </div>
                <span className="text-xs muted tnum">{u.time}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="h1">Team</h2>
          <button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> Nuovo team</button>
        </div>
        <ErrorText error={teams.error} />
        {(teams.data ?? []).length === 0 ? (
          <Empty>Nessun team. Creane uno per organizzare i turni, oppure apri l'invito che ti ha mandato il tuo planner.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {teams.data!.map((t) => (
              <li key={t.id}>
                <Link to={`/team/${t.id}`} className="flex items-center justify-between px-3 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900">
                  <span className="font-medium">{t.name}</span>
                  <span className="flex items-center gap-2 text-xs muted">{t.role === "planner" ? "Planner" : "Membro"} <ChevronRight size={16} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet open={open} onClose={() => setOpen(false)} title="Nuovo team"
        footer={<><button className="btn" onClick={() => setOpen(false)}>Annulla</button>
          <button className="btn btn-primary" disabled={!name.trim() || create.isPending} onClick={() => create.mutate()}>Crea</button></>}>
        <Field label="Nome del team"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Es. Service desk, Ristorante Da Mario" autoFocus /></Field>
        <span className="label">Come lavora</span>
        <div className="space-y-2">
          {PRESETS.map((p) => (
            <label key={p.value} className={`flex cursor-pointer gap-3 rounded-md border px-3 py-2.5 ${preset === p.value ? "border-accent dark:border-blue-500" : "border-zinc-200 dark:border-zinc-800"}`}>
              <input type="radio" name="preset" className="mt-1 accent-[#1d4ed8]" checked={preset === p.value} onChange={() => setPreset(p.value)} />
              <span><span className="block text-sm font-medium">{p.label}</span><span className="block text-xs muted">{p.hint}</span></span>
            </label>
          ))}
        </div>
        <p className="mt-3 text-xs muted">Turni e servizi si cambiano quando vuoi.</p>
        <ErrorText error={create.error} />
      </Sheet>
    </div>
  );
}
