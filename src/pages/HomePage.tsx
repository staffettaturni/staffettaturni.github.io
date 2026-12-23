import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { createTeam, latestVersions, listTeams } from "@/data/api";
import { Invites } from "@/components/Invites";
import { useSession } from "@/session";
import { addDays, dayLong, todayRome } from "@/lib/dates";
import { timeLabel } from "@/lib/shifts";
import { Empty, ErrorText, Field, Loading, Sheet, ShiftChip } from "@/components/ui";

const PRESETS = [
  { value: "hotel_ristoranti", cat: "hotel_ristoranti", label: "Hostess", hint: "Crei tu i ristoranti e i loro servizi; regole su off, mezza giornata e spezzati già impostate" },
  { value: "ricevimento", cat: "ricevimento", label: "Ricevimento", hint: "Mattina, pomeriggio e notte; un off a settimana e riposo tra i turni" },
  { value: "ristorazione", cat: "ristorazione", label: "Ristorazione", hint: "Pranzo, cena e spezzato; sala e cucina; un off a settimana" },
  { value: "farmacia", cat: "farmacia", label: "Farmacia", hint: "Mattina, pomeriggio, orario spezzato, ore di contratto e reperibilità; orari liberi per ognuno" },
  { value: "7x24", cat: "generico", label: "7 giorni su 7, 24 ore", hint: "Mattina 06-14, Pomeriggio 14-22, Notte 22-06, Reperibilità, Riposo, Ferie" },
  { value: "negozio", cat: "generico", label: "Negozio", hint: "Apertura, Chiusura, Giornata" },
  { value: "vuoto", cat: "generico", label: "Da zero", hint: "Crei tu i turni" },
];

export default function HomePage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { profile } = useSession();
  const canCreate = !!(profile?.can_create_teams || profile?.is_superadmin);
  const teams = useQuery({ queryKey: ["teams"], queryFn: listTeams });
  const linked = (teams.data ?? []).filter((t) => t.person_id);
  const versions = useQuery({
    queryKey: ["latest", linked.map((t) => t.id)],
    queryFn: () => latestVersions(linked.map((t) => t.id)),
    enabled: linked.length > 0,
  });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const allowed = PRESETS.filter((p) => !profile?.categories || profile.is_superadmin || profile.categories.includes(p.cat));
  const [preset, setPreset] = useState<string | null>(null);
  const chosen = preset && allowed.some((p) => p.value === preset) ? preset : allowed[0]?.value ?? "vuoto";
  const create = useMutation({
    mutationFn: () => createTeam(name.trim(), chosen),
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
        // farmacia: l'orario è quello scritto nella casella
        const own = st && a.start_time ? { ...st, start_time: a.start_time, end_time: a.end_time ?? null, start_time2: a.start_time2 ?? null, end_time2: a.end_time2 ?? null } : st;
        if (st) out.push({ day: a.day, team: v.snapshot.team.name, code: st.code, color: st.color, name: st.name, time: timeLabel(own!) });
      }
    }
    return out.sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
  }, [versions.data, linked, today]);

  if (teams.isLoading) return <Loading />;

  return (
    <>
    <Invites />
    <div className="grid gap-8 md:grid-cols-[1fr_1fr]">
      <section>
        <h1 className="h1 mb-3">I miei turni</h1>
        <ErrorText error={versions.error} />
        {linked.length === 0 ? (
          <Empty>Qui vedrai i tuoi turni dei prossimi 14 giorni, quando sarai collegato a una persona dei piani.</Empty>
        ) : versions.isLoading ? <Loading /> : upcoming.length === 0 ? (
          <Empty>Nessun turno pubblicato nei prossimi 14 giorni.</Empty>
        ) : (
          <ul className="list">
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
          {canCreate && <button className="btn btn-primary" onClick={() => setOpen(true)}>Nuovo team</button>}
        </div>
        <ErrorText error={teams.error} />
        {(teams.data ?? []).length === 0 ? (
          <Empty>{canCreate ? "Nessun team. Creane uno per organizzare i turni." : "Non fai ancora parte di un team: chiedi al tuo planner di invitarti."}</Empty>
        ) : (
          <ul className="list">
            {teams.data!.map((t) => (
              <li key={t.id}>
                <Link to={`/team/${t.id}`} className="flex items-center justify-between px-3 py-3 hover:bg-ink/[0.04]">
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
        <Field label="Nome del team"><input className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Es. Service desk, Ristorante Da Mario" autoFocus /></Field>
        <span className="label">Che tipo di lavoro</span>
        <div className="space-y-2">
          {allowed.map((p) => (
            <label key={p.value} className={`flex cursor-pointer gap-3 rounded-md border px-3 py-2.5 ${chosen === p.value ? "border-ink bg-card" : "border-line"}`}>
              <input type="radio" name="preset" className="mt-1 accent-[rgb(var(--signal))]" checked={chosen === p.value} onChange={() => setPreset(p.value)} />
              <span><span className="block text-sm font-medium">{p.label}</span><span className="block text-xs muted">{p.hint}</span></span>
            </label>
          ))}
        </div>
        <p className="mt-3 text-xs muted">Turni e servizi si cambiano quando vuoi.</p>
        <ErrorText error={create.error} />
      </Sheet>
    </div>
    </>
  );
}
