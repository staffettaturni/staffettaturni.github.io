import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createTeam } from "@/data/api";
import { useSession } from "@/session";
import { MODELLI } from "@/lib/catalogo";
import { esempio, leggiPersone, SETTORI, trovaModelli, type Modello, type Settore } from "@/lib/modelli";
import { addDays, eachDay, todayRome, weekRange } from "@/lib/dates";
import { timeLabel } from "@/lib/shifts";
import { PlanGrid } from "@/components/PlanGrid";
import { Empty, ErrorText, Field, ShiftChip } from "@/components/ui";

const WD = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];
const persone = (n: number) => `${n} ${n === 1 ? "persona" : "persone"}`;

/** Nuovo team: prima si sceglie il modello, poi nome e persone. */
export default function NewTeamPage() {
  const { modello } = useParams();
  const { profile } = useSession();
  if (!(profile?.can_create_teams || profile?.is_superadmin)) return <Navigate to="/" replace />;
  const allowed = MODELLI.filter((m) => !profile.categories || profile.is_superadmin || profile.categories.includes(m.categoria));
  if (!modello) return <Catalogo list={allowed} />;
  const m = allowed.find((x) => x.id === modello);
  return m ? <Scheda key={m.id} m={m} /> : <Navigate to="/nuovo" replace />;
}

// la ricerca resta quando si torna indietro da un modello
let ultima: { testo: string; settore: Settore | null } = { testo: "", settore: null };

function Catalogo({ list }: { list: Modello[] }) {
  const [{ testo, settore }, setF] = useState(ultima);
  const set = (v: Partial<typeof ultima>) => { ultima = { testo, settore, ...v }; setF(ultima); };
  const settori = SETTORI.filter((s) => list.some((m) => m.settore === s));
  const found = trovaModelli(list, testo).filter((m) => !settore || m.settore === settore);
  return (
    <div>
      <Link to="/" className="mb-2 inline-flex items-center gap-1 text-sm muted hover:text-ink"><ChevronLeft size={16} /> Team</Link>
      <h1 className="h1">Nuovo team</h1>
      <p className="mb-4 mt-1 max-w-2xl text-sm muted">Scegli il lavoro che più si avvicina al tuo: turni, persone che servono, riposi e rotazione sono già pronti. Poi aggiungi le persone; tutto si può cambiare quando vuoi.</p>
      <div className="max-w-md"><Field label="Cerca"><input type="search" className="input" value={testo} onChange={(e) => set({ testo: e.target.value })} placeholder="Es. infermieri, bar, polizia, h24" /></Field></div>
      {settori.length > 1 && (
        <div className="-mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Settore">
          {[null, ...settori].map((s) => (
            <button key={s ?? "tutti"} aria-pressed={settore === s} onClick={() => set({ settore: s })} className={clsx("pick shrink-0", settore === s && "pick-on")}>{s ?? "Tutti"}</button>
          ))}
        </div>
      )}
      <p className="sr-only" role="status">{found.length} {found.length === 1 ? "modello" : "modelli"}</p>
      {found.length === 0 && <Empty>Nessun modello con queste parole. Prova con un altro termine, oppure <Link className="underline" to="/nuovo/vuoto">parti da zero</Link>.</Empty>}
      {settori.filter((s) => found.some((m) => m.settore === s)).map((s) => (
        <section key={s} className="mb-7">
          <h2 className="h2 mb-2">{s}</h2>
          <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-2">
            {found.filter((m) => m.settore === s).map((m) => (
              <li key={m.id} className="bg-card md:last:odd:col-span-2">
                <Link to={`/nuovo/${m.id}`} className="flex h-full items-center gap-3 px-3 py-3 hover:bg-ink/[0.04]">
                  <span className="min-w-0 flex-1"><span className="block font-medium">{m.nome}</span><span className="block text-xs muted">{m.testo}</span></span>
                  <ChevronRight size={16} className="shrink-0 text-sub" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const RIGHE = 10;

function Scheda({ m }: { m: Modello }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [testo, setTesto] = useState("");
  const people = leggiPersone(testo);
  const create = useMutation({
    mutationFn: () => createTeam(name.trim(), m, people),
    onSuccess: (id) => { qc.invalidateQueries({ queryKey: ["teams"] }); nav(`/team/${id}`); },
  });
  const days = useMemo(() => { const lun = weekRange(todayRome())[0]; return eachDay(lun, addDays(lun, m.ciclo ? 13 : 6)); }, [m]);
  const ex = useMemo(() => esempio(m, days), [m, days]);
  const tipo = new Map(ex.types.map((t) => [t.id, t]));
  const work = ex.types.filter((t) => t.id !== "RI");
  return (
    <div>
      <Link to="/nuovo" className="mb-2 inline-flex items-center gap-1 text-sm muted hover:text-ink"><ChevronLeft size={16} /> Tutti i modelli</Link>
      <h1 className="h1">{m.nome}</h1>
      <p className="mt-1 max-w-2xl muted">{m.testo}</p>
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-7">
          {m.nota && <p className="note">{m.nota}</p>}
          {work.length > 0 && (
            <section>
              <h2 className="h2 mb-2">Turni</h2>
              <ul className="list">
                {work.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-3 py-2">
                    <ShiftChip code={t.code} color={t.color} />
                    <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{t.name}</span>
                      <span className="block text-xs muted tnum">
                        {timeLabel(t) || "Senza orario"}
                        {t.min_staff ? ` · ${persone(t.min_staff)}` : ""}
                        {(t.closed_weekdays ?? []).length > 0 && ` · non c'è ${t.closed_weekdays!.map((w) => WD[w - 1]).join(", ")}`}
                      </span></span>
                  </li>
                ))}
              </ul>
              {m.reparti.length > 0 && <p className="mt-2 text-sm muted">Reparti pronti: {m.reparti.join(", ")}.</p>}
            </section>
          )}
          {m.ciclo && (
            <section>
              <h2 className="h2 mb-2">Rotazione</h2>
              <div className="flex flex-wrap gap-1">
                {m.ciclo.sequenza.map((c, i) => c ? <ShiftChip key={i} code={c} color={tipo.get(c)!.color} small /> : <span key={i} className="inline-flex h-5 min-w-[1.6rem] items-center justify-center rounded border border-dashed border-line text-[11px] muted">–</span>)}
              </div>
              <p className="mt-2 text-sm muted">{m.ciclo.passo % m.ciclo.sequenza.length === 0 ? "Si ripete ogni settimana, uguale per tutti." : `Si ripete ogni ${m.ciclo.sequenza.length} giorni; ogni persona parte ${m.ciclo.passo === 1 ? "un giorno" : `${m.ciclo.passo} giorni`} dopo quella prima. Riempie da sola ogni piano nuovo e prosegue da un mese all'altro.`}</p>
            </section>
          )}
          {ex.assignments.length > 0 && (
            <section>
              <h2 className="h2 mb-2">Come viene</h2>
              <PlanGrid days={days} people={ex.people.slice(0, RIGHE)} shiftTypes={ex.types} services={[]} assignments={ex.assignments} showCoverage={false} />
              <p className="mt-2 text-sm muted">Esempio con {persone(m.persone)}{m.persone > RIGHE ? `, qui le prime ${RIGHE}` : ""}.{!m.ciclo && " I turni li prepara «Proponi», tenendo conto di ferie e richieste."}</p>
            </section>
          )}
        </div>
        <form className="h-fit rounded-lg border border-line bg-card p-4 lg:sticky lg:top-16" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !create.isPending) create.mutate(); }}>
          <Field label="Nome del team"><input className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={`Es. ${m.id === "vuoto" ? "Il mio team" : m.nome}`} /></Field>
          <Field label="Persone (facoltativo)" hint={people.length > 0
            ? `${persone(people.length)}.${m.persone > people.length ? ` Per coprire tutti i turni ne servono almeno ${m.persone}.` : ""}`
            : `Una per riga: basta il nome, puoi incollare un elenco.${m.persone > 1 ? ` Per coprire tutti i turni ne servono almeno ${m.persone}.` : ""}`}>
            <textarea className="input h-auto min-h-[9rem] py-2.5" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder={"Anna Rossi\nBruno Verdi"} />
          </Field>
          <button className="btn btn-primary w-full" disabled={!name.trim() || create.isPending}>{create.isPending ? "Creazione…" : "Crea il team"}</button>
          <ErrorText error={create.error} />
        </form>
      </div>
    </div>
  );
}
