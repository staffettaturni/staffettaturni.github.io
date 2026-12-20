import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Copy, Link2, ListChecks, MoreHorizontal, Repeat, Send, Sigma } from "lucide-react";
import clsx from "clsx";
import type { Assignment, Plan } from "@/types";
import {
  archivePlan, createShareLink, getPlan, listAssignments, listPeople, listPlans, listServices, listShareLinks, listShiftTypes,
  listVersions, publishPlan, revokeShareLink, setCells, updatePlan,
} from "@/data/api";
import { addDays, daysBetween, dayLong, dayShort, eachDay, todayRome } from "@/lib/dates";
import { cellKey, diffCells } from "@/lib/diff";
import { fillCycle, suggestedShift } from "@/lib/cycle";
import { formatHours, timeLabel, totals } from "@/lib/shifts";
import { DayView, PlanGrid } from "@/components/PlanGrid";
import { personName } from "@/lib/people";
import { Legend } from "@/components/PublishedView";
import { appUrl, copyText, shareOrCopy } from "@/components/download";
import { Confirm, Empty, ErrorText, Field, Loading, Sheet, ShiftChip, Tabs } from "@/components/ui";

type Panel = null | "cella" | "ciclo" | "copia" | "pubblica" | "link" | "totali" | "altro";

export default function PlanEditorPage() {
  const { teamId = "", planId = "" } = useParams();
  const qc = useQueryClient();
  const nav = useNavigate();
  const plan = useQuery({ queryKey: ["plan", planId], queryFn: () => getPlan(planId) });
  const people = useQuery({ queryKey: ["people", teamId], queryFn: () => listPeople(teamId) });
  const types = useQuery({ queryKey: ["shiftTypes", teamId], queryFn: () => listShiftTypes(teamId) });
  const services = useQuery({ queryKey: ["services", teamId], queryFn: () => listServices(teamId) });
  const assignments = useQuery({ queryKey: ["assignments", planId], queryFn: () => listAssignments(planId) });
  const versions = useQuery({ queryKey: ["versions", teamId, planId], queryFn: () => listVersions(teamId, planId) });

  const [panel, setPanel] = useState<Panel>(null);
  const [target, setTarget] = useState<{ person_id: string; day: string }[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [service, setService] = useState<string | null>(null);
  const [view, setView] = useState<"griglia" | "giorno">(window.innerWidth >= 768 ? "griglia" : "griglia");
  const [day, setDay] = useState<string | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["assignments", planId] });
  };
  const write = useMutation({
    mutationFn: (cells: { person_id: string; day: string; shift_type_id: string | null; service_id: string | null }[]) =>
      setCells(plan.data!, cells, assignments.data ?? []),
    onSettled: refresh,
  });

  const days = useMemo(() => (plan.data ? eachDay(plan.data.start_date, plan.data.end_date) : []), [plan.data]);
  const published = versions.data?.[0]?.snapshot;
  const changed = useMemo(
    () => (published && assignments.data ? diffCells(published.assignments, assignments.data) : undefined),
    [published, assignments.data],
  );
  const visiblePeople = useMemo(() => {
    const active = people.data ?? [];
    // le persone tolte ma con turni nel piano restano visibili
    const extra = (published?.people ?? []).filter((p) => !active.some((a) => a.id === p.id) && assignments.data?.some((x) => x.person_id === p.id));
    return [...active, ...extra];
  }, [people.data, published, assignments.data]);

  if ([plan, people, types, services, assignments].some((q) => q.isLoading)) return <Loading />;
  const err = [plan, people, types, services, assignments].find((q) => q.error)?.error;
  if (err || !plan.data) return <ErrorText error={err ?? "Piano non trovato"} />;
  const p = plan.data;
  const st = types.data ?? [];
  const sv = services.data ?? [];
  const list = assignments.data ?? [];

  function onCell(personId: string, d: string) {
    const k = cellKey(personId, d);
    if (selecting) {
      const s = new Set(selected);
      if (s.has(k)) s.delete(k); else s.add(k);
      setSelected(s);
      return;
    }
    setTarget([{ person_id: personId, day: d }]);
    const cur = list.find((a) => a.person_id === personId && a.day === d);
    if (cur?.service_id) setService(cur.service_id);
    setPanel("cella");
  }

  function applyPick(shiftTypeId: string | null) {
    write.mutate(target.map((t) => ({ ...t, shift_type_id: shiftTypeId, service_id: shiftTypeId ? service : null })));
    setPanel(null);
    if (selecting) { setSelected(new Set()); setSelecting(false); }
  }

  const unpublished = changed?.size ?? (list.length > 0 ? list.length : 0);

  return (
    <div>
      <Link to={`/team/${teamId}`} className="mb-2 inline-flex items-center gap-1 text-sm muted hover:text-zinc-900 dark:hover:text-zinc-100"><ChevronLeft size={16} /> Piani</Link>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">{p.name}</h1>
          <p className="text-xs muted tnum">
            {dayShort(p.start_date)} - {dayShort(p.end_date)} ·{" "}
            {p.current_version ? `pubblicata la versione ${p.current_version}` : "mai pubblicato"}
            {p.current_version > 0 && unpublished > 0 && <span className="text-amber-700 dark:text-amber-400"> · {unpublished} {unpublished === 1 ? "casella cambiata" : "caselle cambiate"} da pubblicare</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={clsx("btn", selecting && "btn-primary")} onClick={() => { setSelecting(!selecting); setSelected(new Set()); }}><ListChecks size={16} /> {selecting ? "Fine selezione" : "Seleziona"}</button>
          <button className="btn" onClick={() => setPanel("ciclo")}><Repeat size={16} /> Ciclo</button>
          <button className="btn" onClick={() => setPanel("totali")}><Sigma size={16} /> Totali</button>
          <button className="btn" onClick={() => setPanel("link")}><Link2 size={16} /> Link</button>
          <button className="btn btn-primary" onClick={() => setPanel("pubblica")}><Send size={16} /> Pubblica</button>
          <button className="btn btn-ghost w-9 p-0" onClick={() => setPanel("altro")} aria-label="Altro"><MoreHorizontal size={18} /></button>
        </div>
      </div>

      {selecting && (
        <div className="sticky top-12 z-20 mb-3 flex items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm dark:border-blue-900 dark:bg-blue-950">
          <span>{selected.size === 0 ? "Tocca le caselle da riempire insieme" : `${selected.size} caselle selezionate`}</span>
          <button className="btn btn-primary h-8" disabled={selected.size === 0} onClick={() => {
            setTarget([...selected].map((k) => { const [person_id, d] = k.split("|"); return { person_id, day: d }; }));
            setPanel("cella");
          }}>Scegli turno</button>
        </div>
      )}
      <ErrorText error={write.error} />

      {visiblePeople.length === 0 ? (
        <Empty>Prima aggiungi le persone nella scheda <Link className="underline" to={`/team/${teamId}`}>Persone</Link> del team.</Empty>
      ) : (
        <>
          <Tabs value={view} onChange={setView} items={[{ value: "griglia", label: "Griglia" }, { value: "giorno", label: "Giorno" }]} />
          {view === "griglia" ? (
            <PlanGrid days={days} people={visiblePeople} shiftTypes={st} services={sv} assignments={list}
              onCellClick={onCell} selected={selected} changed={p.current_version ? changed : undefined} />
          ) : (
            <DayPanel days={days} day={day ?? (days.includes(todayRome()) ? todayRome() : days[0])} setDay={setDay}>
              {(d) => <DayView day={d} people={visiblePeople} shiftTypes={st} services={sv} assignments={list}
                onPersonClick={(id) => onCell(id, d)} />}
            </DayPanel>
          )}
          <Legend snap={{ shift_types: st }} />
          {write.isPending && <p className="mt-2 text-xs muted">Salvataggio…</p>}
        </>
      )}

      {/* Scelta del turno per una o più caselle */}
      <Sheet open={panel === "cella"} onClose={() => setPanel(null)}
        title={target.length === 1 ? `${personName(visiblePeople.find((x) => x.id === target[0].person_id) ?? { first_name: "?", last_name: null })}, ${dayLong(target[0].day)}` : `${target.length} caselle`}>
        {sv.length > 0 && (
          <div className="mb-3">
            <span className="label">Servizio</span>
            <div className="flex flex-wrap gap-1.5">
              {[{ id: null, name: "Nessuno" }, ...sv].map((s) => (
                <button key={s.id ?? "none"} onClick={() => setService(s.id)}
                  className={clsx("rounded-md border px-2.5 py-1 text-sm", service === s.id ? "border-accent bg-accent text-white dark:border-blue-600 dark:bg-blue-600" : "border-zinc-200 dark:border-zinc-800")}>{s.name}</button>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {st.map((t) => (
            <button key={t.id} onClick={() => applyPick(t.id)} className="flex items-center gap-3 rounded-md border border-zinc-200 px-3 py-2.5 text-left hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900">
              <ShiftChip code={t.code} color={t.color} />
              <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{t.name}</span><span className="block text-xs muted tnum">{timeLabel(t) || "senza orario"}</span></span>
            </button>
          ))}
          <button onClick={() => applyPick(null)} className="rounded-md border border-dashed border-zinc-300 px-3 py-2.5 text-left text-sm muted hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">Svuota</button>
        </div>
      </Sheet>

      <CycleSheet open={panel === "ciclo"} onClose={() => setPanel(null)} plan={p} people={people.data ?? []} types={st} services={sv}
        onApply={(cells) => { write.mutate(cells); setPanel(null); }} />
      <CopySheet open={panel === "copia"} onClose={() => setPanel(null)} plan={p} current={list}
        onApply={(cells) => { write.mutate(cells); setPanel(null); }} />
      <TotalsSheet open={panel === "totali"} onClose={() => setPanel(null)} people={visiblePeople} types={st} assignments={list} />
      <LinksSheet open={panel === "link"} onClose={() => setPanel(null)} plan={p} />
      <PublishSheet open={panel === "pubblica"} onClose={() => setPanel(null)} plan={p} changes={p.current_version ? (changed?.size ?? 0) : list.length}
        onDone={() => { qc.invalidateQueries({ queryKey: ["plan", planId] }); qc.invalidateQueries({ queryKey: ["versions", teamId] }); qc.invalidateQueries({ queryKey: ["versions", teamId, planId] }); qc.invalidateQueries({ queryKey: ["plans", teamId] }); }} />
      <OtherSheet open={panel === "altro"} onClose={() => setPanel(null)} plan={p} onCopy={() => setPanel("copia")}
        onSaved={() => { qc.invalidateQueries({ queryKey: ["plan", planId] }); qc.invalidateQueries({ queryKey: ["plans", teamId] }); }}
        onArchived={() => { qc.invalidateQueries({ queryKey: ["plans", teamId] }); nav(`/team/${teamId}`); }} />
    </div>
  );
}

function DayPanel({ days, day, setDay, children }: { days: string[]; day: string; setDay: (d: string) => void; children: (d: string) => React.ReactNode }) {
  return (
    <div>
      <div className="mb-3 flex gap-1 overflow-x-auto pb-1">
        {days.map((d) => (
          <button key={d} onClick={() => setDay(d)} className={clsx("shrink-0 rounded-md border px-2.5 py-1 text-xs tnum",
            d === day ? "border-accent bg-accent text-white dark:border-blue-600 dark:bg-blue-600" : "border-zinc-200 dark:border-zinc-800")}>{dayShort(d)}</button>
        ))}
      </div>
      <h3 className="mb-2 text-sm font-medium capitalize">{dayLong(day)}</h3>
      <p className="mb-2 text-xs muted">Tocca un nome per cambiargli il turno.</p>
      {children(day)}
    </div>
  );
}

type Cell = { person_id: string; day: string; shift_type_id: string | null; service_id: string | null };

function CycleSheet({ open, onClose, plan, people, types, services, onApply }: {
  open: boolean; onClose: () => void; plan: Plan; people: { id: string; first_name: string; last_name: string | null }[];
  types: { id: string; code: string; color: string; name: string }[]; services: { id: string; name: string }[]; onApply: (c: Cell[]) => void;
}) {
  const [seq, setSeq] = useState<(string | null)[]>([]);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [shift, setShift] = useState<number | null>(null);
  const [from, setFrom] = useState(plan.start_date);
  const [to, setTo] = useState(plan.end_date);
  const [service, setService] = useState<string | null>(null);
  const sel = chosen ?? new Set(people.map((p) => p.id));
  const ids = people.filter((p) => sel.has(p.id)).map((p) => p.id);
  const sh = shift ?? suggestedShift(seq.length, ids.length);
  const map = new Map(types.map((t) => [t.id, t]));

  function apply() {
    const filled = fillCycle({ sequence: seq, personIds: ids, start: from, end: to, shift: sh, serviceId: service });
    const byCell = new Map(filled.map((a) => [cellKey(a.person_id, a.day), a]));
    const cells: Cell[] = [];
    for (const d of eachDay(from, to)) for (const pid of ids) {
      const a = byCell.get(cellKey(pid, d));
      cells.push({ person_id: pid, day: d, shift_type_id: a?.shift_type_id ?? null, service_id: a?.service_id ?? null });
    }
    onApply(cells);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Riempi con un ciclo" wide
      footer={<><button className="btn" onClick={onClose}>Annulla</button><button className="btn btn-primary" disabled={seq.length === 0 || ids.length === 0} onClick={apply}>Riempi</button></>}>
      <p className="mb-3 text-sm muted">Componi la sequenza che si ripete, per esempio M M P P N N e quattro riposi. Ogni persona parte sfasata rispetto alla precedente.</p>
      <span className="label">Sequenza ({seq.length} giorni)</span>
      <div className="mb-2 flex min-h-[2.75rem] flex-wrap items-center gap-1 rounded-md border border-zinc-200 p-2 dark:border-zinc-800">
        {seq.length === 0 && <span className="text-sm muted">Tocca i turni qui sotto</span>}
        {seq.map((id, i) => {
          const t = id ? map.get(id) : null;
          return t ? <ShiftChip key={i} code={t.code} color={t.color} /> : <span key={i} className="inline-flex h-7 min-w-[2rem] items-center justify-center rounded border border-dashed border-zinc-300 text-xs muted dark:border-zinc-700">–</span>;
        })}
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {types.map((t) => (
          <button key={t.id} className="btn h-8 px-2" onClick={() => setSeq([...seq, t.id])}><ShiftChip code={t.code} color={t.color} small /> {t.name}</button>
        ))}
        <button className="btn h-8 px-2" onClick={() => setSeq([...seq, null])}>Vuoto</button>
        <button className="btn btn-ghost h-8 px-2" disabled={seq.length === 0} onClick={() => setSeq(seq.slice(0, -1))}>Togli l'ultimo</button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Dal"><input type="date" className="input" min={plan.start_date} max={plan.end_date} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Al"><input type="date" className="input" min={plan.start_date} max={plan.end_date} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Sfasamento (giorni)" hint={`Consigliato ${suggestedShift(seq.length, ids.length)}`}>
          <input type="number" min={0} className="input" value={sh} onChange={(e) => setShift(Number(e.target.value))} />
        </Field>
      </div>
      {services.length > 0 && (
        <Field label="Servizio">
          <select className="input" value={service ?? ""} onChange={(e) => setService(e.target.value || null)}>
            <option value="">Nessuno</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      )}
      <span className="label">Persone, nell'ordine</span>
      <div className="mb-2 grid grid-cols-2 gap-1 sm:grid-cols-3">
        {people.map((p) => (
          <label key={p.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={sel.has(p.id)} onChange={(e) => { const s = new Set(sel); if (e.target.checked) s.add(p.id); else s.delete(p.id); setChosen(s); }} />
            {personName(p)}
          </label>
        ))}
      </div>
      <p className="text-xs muted">Le caselle delle persone scelte, nel periodo indicato, vengono sostituite. Si può sempre ritoccare a mano.</p>
    </Sheet>
  );
}

function CopySheet({ open, onClose, plan, current, onApply }: { open: boolean; onClose: () => void; plan: Plan; current: Assignment[]; onApply: (c: Cell[]) => void }) {
  const plans = useQuery({ queryKey: ["plans", plan.team_id], queryFn: () => listPlans(plan.team_id), enabled: open });
  const [src, setSrc] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const others = (plans.data ?? []).filter((x) => x.id !== plan.id);

  async function apply() {
    setBusy(true); setError(null);
    try {
      const source = others.find((x) => x.id === src)!;
      const rows = await listAssignments(src);
      const len = daysBetween(plan.start_date, plan.end_date);
      const cells: Cell[] = [];
      for (const a of rows) {
        const i = daysBetween(source.start_date, a.day);
        if (i < 0 || i > len) continue;
        cells.push({ person_id: a.person_id, day: addDays(plan.start_date, i), shift_type_id: a.shift_type_id, service_id: a.service_id });
      }
      const touched = new Set(cells.map((c) => c.person_id));
      for (const a of current) if (touched.has(a.person_id) && !cells.some((c) => c.person_id === a.person_id && c.day === a.day)) {
        cells.push({ person_id: a.person_id, day: a.day, shift_type_id: null, service_id: null });
      }
      onApply(cells);
    } catch (e) { setError(e); } finally { setBusy(false); }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Copia da un altro piano"
      footer={<><button className="btn" onClick={onClose}>Annulla</button><button className="btn btn-primary" disabled={!src || busy} onClick={apply}><Copy size={16} /> Copia</button></>}>
      <Field label="Piano da copiare" hint="Il primo giorno di quel piano va sul primo giorno di questo, e così via.">
        <select className="input" value={src} onChange={(e) => setSrc(e.target.value)}>
          <option value="">Scegli…</option>
          {others.map((o) => <option key={o.id} value={o.id}>{o.name} ({dayShort(o.start_date)} - {dayShort(o.end_date)})</option>)}
        </select>
      </Field>
      <ErrorText error={error} />
    </Sheet>
  );
}

function TotalsSheet({ open, onClose, people, types, assignments }: {
  open: boolean; onClose: () => void; people: { id: string; first_name: string; last_name: string | null }[];
  types: { id: string; code: string; color: string; name: string; counts_as_work: boolean; start_time: string | null; end_time: string | null; start_time2: string | null; end_time2: string | null }[];
  assignments: Assignment[];
}) {
  const t = totals(assignments, types);
  return (
    <Sheet open={open} onClose={onClose} title="Totali del periodo" wide>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tnum">
          <thead>
            <tr className="border-b border-zinc-200 text-left text-xs muted dark:border-zinc-800">
              <th className="py-1.5 pr-3 font-medium">Persona</th><th className="px-2 text-right font-medium">Ore</th><th className="px-2 text-right font-medium">Notti</th>
              {types.map((x) => <th key={x.id} className="px-1 text-center font-medium"><ShiftChip code={x.code} color={x.color} small /></th>)}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id} className="border-b border-zinc-100 dark:border-zinc-900">
                <td className="py-1.5 pr-3">{personName(p)}</td>
                <td className="px-2 text-right">{formatHours(t[p.id]?.hours ?? 0)}</td>
                <td className="px-2 text-right">{t[p.id]?.nights ?? 0}</td>
                {types.map((x) => <td key={x.id} className="px-1 text-center">{t[p.id]?.byType[x.id] ?? ""}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs muted">Ore reali, compreso il cambio dell'ora. Le notti sono i turni di lavoro che toccano la fascia 00-05.</p>
    </Sheet>
  );
}

function LinksSheet({ open, onClose, plan }: { open: boolean; onClose: () => void; plan: Plan }) {
  const qc = useQueryClient();
  const links = useQuery({ queryKey: ["links", plan.id], queryFn: () => listShareLinks(plan.id), enabled: open });
  const [msg, setMsg] = useState("");
  const create = useMutation({
    mutationFn: () => createShareLink(plan.id),
    onSuccess: async (tok) => {
      qc.invalidateQueries({ queryKey: ["links", plan.id] });
      const r = await shareOrCopy(plan.name, appUrl(`/s/${tok}`));
      setMsg(r === "copied" ? "Link copiato." : "");
    },
  });
  const revoke = useMutation({ mutationFn: (id: string) => revokeShareLink(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["links", plan.id] }) });
  const active = (links.data ?? []).filter((l) => !l.revoked_at);
  return (
    <Sheet open={open} onClose={onClose} title="Link di sola lettura">
      <p className="mb-3 text-sm muted">Chi apre il link vede l'ultima versione pubblicata, sceglie il suo nome e aggiunge i turni al calendario. Non serve l'account. Quando ripubblichi, lo stesso link mostra la versione nuova.</p>
      {!plan.current_version && <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">Il piano non è ancora pubblicato: il link si apre solo dopo la prima pubblicazione.</p>}
      <button className="btn btn-primary w-full" disabled={create.isPending} onClick={() => create.mutate()}><Link2 size={16} /> Crea e condividi un link</button>
      {msg && <p className="mt-2 text-sm">{msg}</p>}
      <ErrorText error={create.error ?? revoke.error} />
      {active.length > 0 && (
        <ul className="mt-4 divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {active.map((l) => (
            <li key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate muted">Creato il {new Date(l.created_at).toLocaleDateString("it-IT")}</span>
              <button className="btn btn-ghost h-8 text-xs" onClick={() => copyText(appUrl(`/s/${l.token}`)).then((ok) => setMsg(ok ? "Link copiato." : appUrl(`/s/${l.token}`)))}>Copia</button>
              <button className="btn btn-ghost h-8 text-xs" onClick={() => revoke.mutate(l.id)}>Disattiva</button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function PublishSheet({ open, onClose, plan, changes, onDone }: { open: boolean; onClose: () => void; plan: Plan; changes: number; onDone: () => void }) {
  const pub = useMutation({ mutationFn: () => publishPlan(plan.id), onSuccess: () => { onDone(); onClose(); } });
  return (
    <Confirm open={open} onClose={onClose} title={`Pubblicare la versione ${plan.current_version + 1}?`} confirmLabel="Pubblica"
      text={<>
        {plan.current_version === 0 ? "Il team e chi ha il link vedranno questo piano." : changes === 0 ? "Nessuna casella è cambiata rispetto alla versione pubblicata." : `${changes} ${changes === 1 ? "casella cambiata" : "caselle cambiate"} rispetto alla versione ${plan.current_version}: chi la apre le vede evidenziate.`}
        <span className="mt-2 block text-xs muted">Le versioni pubblicate restano tutte nello storico e non si modificano.</span>
        <ErrorText error={pub.error} />
      </>}
      onConfirm={() => pub.mutate()} />
  );
}

function OtherSheet({ open, onClose, plan, onCopy, onSaved, onArchived }: { open: boolean; onClose: () => void; plan: Plan; onCopy: () => void; onSaved: () => void; onArchived: () => void }) {
  const [name, setName] = useState(plan.name);
  const [ask, setAsk] = useState(false);
  const save = useMutation({ mutationFn: () => updatePlan(plan.id, { name: name.trim() }), onSuccess: () => { onSaved(); onClose(); } });
  const arch = useMutation({ mutationFn: () => archivePlan(plan.id), onSuccess: onArchived });
  return (
    <Sheet open={open} onClose={onClose} title="Altro">
      <Field label="Nome del piano"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <button className="btn w-full" disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>Salva il nome</button>
      <button className="btn mt-2 w-full" onClick={onCopy}><Copy size={16} /> Copia i turni da un altro piano</button>
      <button className="btn btn-danger mt-6 w-full" onClick={() => setAsk(true)}>Archivia il piano</button>
      <ErrorText error={save.error ?? arch.error} />
      <Confirm open={ask} onClose={() => setAsk(false)} title="Archiviare il piano?" confirmLabel="Archivia" danger
        text="Sparisce dall'elenco e i suoi link smettono di funzionare. I dati restano conservati." onConfirm={() => arch.mutate()} />
    </Sheet>
  );
}
