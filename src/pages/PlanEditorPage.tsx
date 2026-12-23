import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import clsx from "clsx";
import type { Assignment, Plan, Team } from "@/types";
import {
  archivePlan, getPlan, listAssignments, listPeople, listPlans, listRequests, listServices, listShiftTypes,
  listMemberRequests, listMemberships, listTeams, lastVersions, publishPlan, saveTeamSettings, setCells, setFarmaciaCells, updatePlan, type CellWrite, type FarmaciaWrite,
} from "@/data/api";
import { buildIndex, check as checkRules, findSingles, fitsPart, rulesFor, splitSpread, weeksOf, type Ctx } from "@/lib/rules";
import { SinglesSheet } from "./plan/SinglesSheet";
import { CellPicker, ControlSheet, ProposeSheet, RequestsSheet } from "./plan/PlanTools";
import { SummaryTable } from "@/components/SummaryTable";
import { addDays, daysBetween, dayLong, dayShort, eachDay, todayRome, validRange } from "@/lib/dates";
import { cellKey, diffCells } from "@/lib/diff";
import { fillCycle, suggestedShift } from "@/lib/cycle";
import { formatHours, timeLabel, totals } from "@/lib/shifts";
import { DayView, PlanGrid } from "@/components/PlanGrid";
import { FarmaciaCellSheet, FarmaciaDay, FarmaciaProposeSheet, FarmaciaSummary, FarmaciaWeek, type FarmaciaCellValue } from "@/components/FarmaciaViews";
import { checkFarmacia, dayInfoMap, farmaciaSettings, infoOf, typeIdsOf, type FCtx } from "@/lib/farmacia";
import { personName } from "@/lib/people";
import { Legend } from "@/components/PublishedView";
import { appUrl, copyText } from "@/components/download";
import { Confirm, Empty, ErrorText, Field, Loading, Sheet, ShiftChip, Tabs } from "@/components/ui";
import { useSession } from "@/session";

type Panel = null | "cella" | "ciclo" | "copia" | "pubblica" | "totali" | "altro" | "esigenze" | "proponi" | "controllo" | "singoli";

export default function PlanEditorPage() {
  const { teamId = "", planId = "" } = useParams();
  const qc = useQueryClient();
  const nav = useNavigate();
  const loc = useLocation();
  const plan = useQuery({ queryKey: ["plan", planId], queryFn: () => getPlan(planId) });
  const people = useQuery({ queryKey: ["people", teamId], queryFn: () => listPeople(teamId) });
  const types = useQuery({ queryKey: ["shiftTypes", teamId], queryFn: () => listShiftTypes(teamId) });
  const services = useQuery({ queryKey: ["services", teamId], queryFn: () => listServices(teamId) });
  const assignments = useQuery({ queryKey: ["assignments", planId], queryFn: () => listAssignments(planId) });
  const versions = useQuery({ queryKey: ["versions", teamId, planId], queryFn: () => lastVersions(planId) });
  const teams = useQuery({ queryKey: ["teams"], queryFn: listTeams });
  const requests = useQuery({ queryKey: ["requests", planId], queryFn: () => listRequests(planId) });

  const [panel, setPanel] = useState<Panel>(null);
  const [target, setTarget] = useState<{ person_id: string; day: string }[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [service, setService] = useState<string | null>(null);
  const [view, setView] = useState<"griglia" | "giorno">("griglia");
  const [day, setDay] = useState<string | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["assignments", planId] });
  };
  const writeFarm = useMutation({
    mutationFn: (cells: FarmaciaWrite[]) => setFarmaciaCells(plan.data!, cells, typeIdsOf(types.data ?? [])),
    onSettled: refresh,
  });
  const write = useMutation({
    mutationFn: (cells: CellWrite[]) => setCells(plan.data!, cells),
    onSettled: refresh,
  });
  const team = teams.data?.find((t) => t.id === teamId);
  const rules = useMemo(() => rulesFor(team?.category, team?.settings?.rules), [team]);
  const hotel = team?.category === "hotel_ristoranti";
  const farm = team?.category === "farmacia";
  const fset = useMemo(() => {
    const duty = new Set<string>();
    for (const r of requests.data ?? []) if (r.kind === "di_turno") for (let d = r.day; d <= (r.day_to ?? r.day); d = addDays(d, 1)) duty.add(d);
    return { ...farmaciaSettings(team?.settings?.farmacia), duty_days: [...duty] };
  }, [team, requests.data]);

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

  // richieste dei membri già accettate dal planner: valgono come esigenze nei giorni di questo piano
  const memberReqs = useQuery({ queryKey: ["member-requests", teamId], queryFn: () => listMemberRequests(teamId), enabled: !!plan.data });
  const accepted = useMemo(() => (memberReqs.data ?? []).filter((r) => r.status === "accettata" && plan.data
    && r.day <= plan.data.end_date && (r.day_to ?? r.day) >= plan.data.start_date), [memberReqs.data, plan.data]);
  const allRequests = useMemo(() => [...(requests.data ?? []), ...accepted.map((r) => ({
    kind: r.kind, person_id: r.person_id, shift_type_id: null, day: r.day, day_to: r.day_to, extra: null,
    note: r.note ? `chiesta dal membro: ${r.note}` : "chiesta dal membro",
  }))], [requests.data, accepted]);
  const ctx: Ctx | null = useMemo(() => (plan.data && people.data && types.data
    ? { days: eachDay(plan.data.start_date, plan.data.end_date), people: people.data, slots: types.data, requests: allRequests, rules }
    : null), [plan.data, people.data, types.data, allRequests, rules]);
  const fctx: FCtx | null = useMemo(() => (farm && ctx ? { days: ctx.days, people: ctx.people, requests: ctx.requests, settings: fset, riposo_ore: rules.riposo_ore ?? 0 } : null), [farm, ctx, fset, rules]);
  const issues = useMemo(() => (fctx && assignments.data ? checkFarmacia(fctx, assignments.data, types.data ?? []) : ctx && assignments.data ? checkRules(ctx, assignments.data) : []), [fctx, ctx, assignments.data, types.data]);
  const spread = useMemo(() => (!farm && ctx && assignments.data ? splitSpread(ctx, assignments.data) : null), [ctx, assignments.data, farm]);
  const singles = useMemo(() => (!farm && ctx && assignments.data ? findSingles(ctx, assignments.data) : []), [ctx, assignments.data, farm]);
  const fillable = useMemo(() => singles.filter((s) => s.options.length > 0), [singles]);
  const solo = useMemo(() => new Set(fillable.map((s) => cellKey(s.person_id, s.day))), [fillable]);
  const index = useMemo(() => (ctx ? buildIndex(ctx) : null), [ctx]);
  const flagged = useMemo(() => new Set(issues.filter((i) => i.person_id && i.day && !(farm && i.text.includes("contratto"))).map((i) => cellKey(i.person_id!, i.day!))), [issues, farm]);
  const need = useMemo(() => {
    if (farm || !ctx || !index || !ctx.slots.some((s) => s.min_staff != null)) return undefined;
    const m = new Map<string, number>();
    for (const d of ctx.days) for (const s of index.workSlots) if (s.min_staff != null || !index.open(d, s)) m.set(`${d}|${s.id}`, index.need(d, s));
    return m;
  }, [ctx, index, farm]);

  if ([plan, people, types, services, assignments].some((q) => q.isLoading)) return <Loading />;
  const err = [plan, people, types, services, assignments].find((q) => q.error)?.error;
  if (err || !plan.data) return <ErrorText error={err ?? "Piano non trovato"} />;
  const p = plan.data;
  const st = types.data ?? [];
  const sv = services.data ?? [];
  const list = assignments.data ?? [];

  function onCell(personId: string, d: string) {
    const k = cellKey(personId, d);
    if (selecting && !farm) {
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
    write.mutate(target.map((t) => ({ ...t, shift_type_ids: shiftTypeId ? [shiftTypeId] : [], service_id: shiftTypeId ? service : null })));
    setPanel(null);
    if (selecting) { setSelected(new Set()); setSelecting(false); }
  }
  function applyMany(ids: string[], third: { shift_type_id: string; note: string } | null = null) {
    write.mutate(target.map((t) => ({ ...t, shift_type_ids: ids, third })));
    setPanel(null);
    if (selecting) { setSelected(new Set()); setSelecting(false); }
  }
  const multi = rules.servizi_full > 1;
  // perché un servizio non va bene per quella persona in quel giorno
  const hintsFor = (personId: string, d: string) => {
    const m = new Map<string, string>();
    const pd = index?.personDay.get(`${personId}|${d}`);
    const person = people.data?.find((x) => x.id === personId);
    for (const t of st) {
      if (index && t.counts_as_work && t.start_time && !index.open(d, t)) m.set(t.id, "chiuso in questo giorno");
      else if (person?.excluded_shift_types?.includes(t.id)) m.set(t.id, "non lo fa");
      else if (pd && pd.part !== "tutto" && t.start_time) {
        if (!fitsPart(t, pd.part, rules)) m.set(t.id, pd.part === "nessuna" ? pd.why : `${pd.why}: ${pd.part}`);
      }
    }
    return m;
  };
  const errorsN = issues.filter((i) => i.level === "errore").length;

  const unpublished = changed?.size ?? (list.length > 0 ? list.length : 0);

  return (
    <div>
      <Link to={`/team/${teamId}`} className="mb-2 inline-flex items-center gap-1 text-sm muted hover:text-ink"><ChevronLeft size={16} /> Piani</Link>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">{p.name}</h1>
          <p className="text-xs muted tnum">
            {dayShort(p.start_date)} - {dayShort(p.end_date)} ·{" "}
            {p.current_version ? `pubblicata la versione ${p.current_version}` : "mai pubblicato"}
            {p.current_version > 0 && unpublished > 0 && <span className="text-signal"> · {unpublished} {unpublished === 1 ? "casella cambiata" : "caselle cambiate"} da pubblicare</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => setPanel("esigenze")}>Esigenze e richieste{(requests.data?.length ?? 0) > 0 && <span className="mono text-xs muted"> {requests.data!.length}</span>}</button>
          <button className="btn" onClick={() => setPanel("proponi")}>Proponi</button>
          <button className={clsx("btn", errorsN > 0 && "border-signal text-signal")} onClick={() => setPanel("controllo")}>
            {errorsN > 0 ? `${errorsN} da sistemare` : issues.length > 0 ? `${issues.length} ${issues.length === 1 ? "avviso" : "avvisi"}` : "Regole ok"}
          </button>
          {fillable.length > 0 && <button className="btn border-signal text-signal" onClick={() => setPanel("singoli")}>Turni singoli <span className="mono text-xs">{fillable.length}</span></button>}
          <button className="btn btn-signal" onClick={() => setPanel("pubblica")}>Pubblica</button>
          <button className="btn" onClick={() => setPanel("altro")}>Strumenti</button>
        </div>
      </div>

      {selecting && (
        <div className="sticky top-12 z-20 mb-3 flex items-center justify-between gap-3 rounded-md border border-ink bg-ink px-3 py-2 text-sm text-paper">
          <span>{selected.size === 0 ? "Tocca le caselle da riempire insieme" : `${selected.size} caselle selezionate`}</span>
          <span className="flex gap-2"><button className="btn h-8 text-ink" onClick={() => { setSelecting(false); setSelected(new Set()); }}>Fine</button>
          <button className="btn btn-primary h-8" disabled={selected.size === 0} onClick={() => {
            setTarget([...selected].map((k) => { const [person_id, d] = k.split("|"); return { person_id, day: d }; }));
            setPanel("cella");
          }}>{multi ? "Scegli servizi" : "Scegli turno"}</button></span>
        </div>
      )}
      <ErrorText error={write.error ?? writeFarm.error} />
      {(loc.state as { vuoto?: boolean } | null)?.vuoto && list.length === 0 && <ErrorText error="Il piano è stato creato, ma la rotazione non è stata scritta: riprova da Strumenti, «Riempi con un ciclo»." />}

      {visiblePeople.length === 0 ? (
        <Empty>Prima aggiungi le persone nella scheda <Link className="underline" to={`/team/${teamId}?tab=persone`}>Persone</Link> del team.</Empty>
      ) : (
        <>
          <Tabs value={view} onChange={setView} items={[{ value: "griglia", label: "Griglia" }, { value: "giorno", label: "Giorno" }]} />
          {farm ? (view === "griglia" ? (
            <FarmaciaWeek days={days} people={visiblePeople} assignments={list} types={st} settings={fset} onCellClick={onCell}
              changed={p.current_version ? changed : undefined} flagged={flagged} />
          ) : (
            <DayPanel days={days} day={day ?? (days.includes(todayRome()) ? todayRome() : days[0])} setDay={setDay}>
              {(d) => <FarmaciaDay day={d} people={visiblePeople} assignments={list} types={st} settings={fset} onPersonClick={(id) => onCell(id, d)} />}
            </DayPanel>
          )) : view === "griglia" ? (
            <PlanGrid days={days} people={visiblePeople} shiftTypes={st} services={sv} assignments={list}
              onCellClick={onCell} selected={selected} changed={p.current_version ? changed : undefined} flagged={flagged} need={need} solo={solo} />
          ) : (
            <DayPanel days={days} day={day ?? (days.includes(todayRome()) ? todayRome() : days[0])} setDay={setDay}>
              {(d) => <DayView day={d} people={visiblePeople} shiftTypes={st} services={sv} assignments={list}
                onPersonClick={(id) => onCell(id, d)} />}
            </DayPanel>
          )}
          {!farm && <Legend snap={{ shift_types: st }} />}
          {solo.size > 0 && <p className="mt-2 text-xs text-signal">Riquadro rosso tratteggiato: full time con un turno solo.</p>}
          {write.isPending && <p className="mt-2 text-xs muted">Salvataggio…</p>}
          {farm && fctx && list.length > 0 && (
            <details className="mt-6" open>
              <summary className="cursor-pointer text-sm font-medium">Ore di ognuno nel periodo</summary>
              <div className="mt-2"><FarmaciaSummary days={days} people={visiblePeople} assignments={list} types={st} settings={fset} /></div>
              <p className="mt-2 text-xs muted">Le ore in più e in meno rispetto al contratto sono nelle colonne rosse: restano scritte anche nelle versioni pubblicate.</p>
            </details>
          )}
          {!farm && ctx && list.length > 0 && (
            <details className="mt-6" open={!!spread && spread.max - spread.min > 1}>
              <summary className="cursor-pointer text-sm font-medium">Carico di ognuno nel periodo</summary>
              {spread && spread.max - spread.min > 1 && rules.spezzati && (
                <p className="mt-2 text-sm text-signal">Spezzati non uguali: {spread.hi.join(", ")} {spread.max}, {spread.lo.join(", ")} {spread.min}. Puoi lasciarli così, è solo un avviso.</p>
              )}
              <div className="mt-2"><SummaryTable ctx={{ ...ctx, people: ctx.people.filter((x) => visiblePeople.some((v) => v.id === x.id)) }} assignments={list} /></div>
              <p className="mt-2 text-xs muted">Il weekend conta una volta se si lavora sabato o domenica. I festivi sono quelli nazionali. In grassetto chi ne ha di più.</p>
            </details>
          )}
        </>
      )}

      {/* Scelta del turno per una o più caselle */}
      <Sheet open={panel === "cella" && !farm} onClose={() => setPanel(null)}
        title={target.length === 1 ? `${personName(visiblePeople.find((x) => x.id === target[0].person_id) ?? { first_name: "?", last_name: null })}, ${dayLong(target[0].day)}` : `${target.length} caselle`}>
        {multi ? (
          <CellPicker key={target.map((t) => cellKey(t.person_id, t.day)).join(",")} slots={st} venues={sv}
            initial={target.length === 1 ? list.filter((a) => a.person_id === target[0].person_id && a.day === target[0].day).map((a) => a.shift_type_id) : []}
            hints={target.length === 1 ? hintsFor(target[0].person_id, target[0].day) : new Map()}
            cap={(people.data?.find((x) => x.id === target[0]?.person_id)?.contract === "part" ? rules.servizi_part : rules.servizi_full)}
            initialThird={(() => { const a = target.length === 1 ? list.find((x) => x.person_id === target[0].person_id && x.day === target[0].day && x.extra_turn) : undefined; return a ? { shift_type_id: a.shift_type_id, note: a.note ?? "" } : null; })()}
            onSave={applyMany} onClear={() => applyMany([])} />
        ) : (<>
        {sv.length > 0 && (
          <div className="mb-3">
            <span className="label">Servizio</span>
            <div className="flex flex-wrap gap-1.5">
              {[{ id: null, name: "Nessuno" }, ...sv].map((s) => (
                <button key={s.id ?? "none"} onClick={() => setService(s.id)}
                  className={clsx("pick", service === s.id && "pick-on")}>{s.name}</button>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {st.map((t) => (
            <button key={t.id} onClick={() => applyPick(t.id)} className="flex items-center gap-3 rounded-md border border-line px-3 py-2.5 text-left hover:bg-ink/[0.04]">
              <ShiftChip code={t.code} color={t.color} />
              <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{t.name}</span><span className="block text-xs muted tnum">{timeLabel(t) || "senza orario"}</span></span>
            </button>
          ))}
          <button onClick={() => applyPick(null)} className="rounded-md border border-dashed border-line px-3 py-2.5 text-left text-sm muted hover:bg-ink/[0.04]">Svuota</button>
        </div>
        </>)}
      </Sheet>

      {farm && panel === "cella" && target.length === 1 && (() => {
        const t0 = target[0];
        const x = infoOf(dayInfoMap(list, st), t0.person_id, t0.day);
        const others = visiblePeople.filter((o) => o.id !== t0.person_id && infoOf(dayInfoMap(list, st), o.id, t0.day).onCall).map((o) => o.first_name);
        return (
          <FarmaciaCellSheet key={`${t0.person_id}|${t0.day}|${list.length}`} open onClose={() => setPanel(null)} settings={fset} others={others}
            title={`${personName(visiblePeople.find((q) => q.id === t0.person_id) ?? { first_name: "?", last_name: null })}, ${dayLong(t0.day)}`}
            initial={{ blocks: x.blocks, onCall: x.onCall, kind: x.blocks.length ? "turno" : x.ferie ? "ferie" : x.off ? "off" : "" }}
            onSave={(v: FarmaciaCellValue) => { writeFarm.mutate([{ person_id: t0.person_id, day: t0.day, blocks: v.blocks, onCall: v.onCall, kind: v.kind }]); setPanel(null); }} />
        );
      })()}
      {farm && fctx && <FarmaciaProposeSheet open={panel === "proponi"} onClose={() => setPanel(null)} ctx={fctx} current={list} types={st}
        onApply={(cells) => { writeFarm.mutate(cells.map((c) => ({ person_id: c.person_id, day: c.day, blocks: c.blocks, onCall: c.onCall, kind: c.kind }))); setPanel(null); }} />}
      <RequestsSheet open={panel === "esigenze"} onClose={() => setPanel(null)} plan={p} people={people.data ?? []} slots={st} venues={sv} requests={requests.data ?? []} hotel={hotel} farmacia={farm} reperibilita={fset.reperibilita} weeks={weeksOf(days)} memberRequests={accepted} />
      {!farm && ctx && <ProposeSheet open={panel === "proponi"} onClose={() => setPanel(null)} onCycle={team?.settings?.ciclo ? () => setPanel("ciclo") : undefined} ctx={ctx} current={list} onApply={async (cells) => {
        setPanel(null);
        await write.mutateAsync(cells);
        const fresh = await assignments.refetch();
        if (findSingles(ctx, fresh.data ?? []).some((s) => s.options.length > 0)) setPanel("singoli");
      }} />}
      <SinglesSheet open={panel === "singoli"} onClose={() => setPanel(null)} plan={p} singles={singles} people={people.data ?? []} assignments={list}
        onSaved={() => Promise.all([assignments.refetch(), requests.refetch()])} />
      <ControlSheet open={panel === "controllo"} onClose={() => setPanel(null)} issues={issues} />

      <CycleSheet team={team} open={panel === "ciclo"} onClose={() => setPanel(null)} plan={p} people={people.data ?? []} types={st} services={sv}
        onApply={(cells) => { write.mutate(cells); setPanel(null); }} />
      <CopySheet open={panel === "copia"} onClose={() => setPanel(null)} plan={p} current={list} people={people.data ?? []} types={st} services={sv}
        onApply={(cells) => { write.mutate(cells); setPanel(null); }} />
      <TotalsSheet open={panel === "totali"} onClose={() => setPanel(null)} people={visiblePeople} types={st} assignments={list} />
      <PublishSheet open={panel === "pubblica"} onClose={() => setPanel(null)} plan={p} changes={p.current_version ? (changed?.size ?? 0) : list.length}
        onDone={() => { qc.invalidateQueries({ queryKey: ["plan", planId] }); qc.invalidateQueries({ queryKey: ["versions", teamId] }); qc.invalidateQueries({ queryKey: ["latest"] }); qc.invalidateQueries({ queryKey: ["plans", teamId] }); }} />
      <OtherSheet farmacia={farm} teamId={teamId} open={panel === "altro"} onClose={() => setPanel(null)} plan={p} onCopy={() => setPanel("copia")} onOpen={(x) => setPanel(x)}
        onSelect={() => { setPanel(null); setSelecting(true); setSelected(new Set()); }}
        onSaved={() => { qc.invalidateQueries({ queryKey: ["plan", planId] }); qc.invalidateQueries({ queryKey: ["plans", teamId] }); }}
        onArchived={() => { for (const k of [["plans", teamId], ["versions", teamId], ["latest"]]) qc.invalidateQueries({ queryKey: k }); nav(`/team/${teamId}`); }} />
    </div>
  );
}

function DayPanel({ days, day, setDay, children }: { days: string[]; day: string; setDay: (d: string) => void; children: (d: string) => React.ReactNode }) {
  return (
    <div>
      <div className="mb-3 flex gap-1 overflow-x-auto pb-1">
        {days.map((d) => (
          <button key={d} onClick={() => setDay(d)} className={clsx("pick shrink-0 px-2.5 py-1 text-xs mono", d === day && "pick-on")}>{dayShort(d)}</button>
        ))}
      </div>
      <h3 className="mb-2 text-sm font-medium capitalize">{dayLong(day)}</h3>
      <p className="mb-2 text-xs muted">Tocca un nome per cambiargli il turno.</p>
      {children(day)}
    </div>
  );
}

type Cell = CellWrite;

function CycleSheet({ team, open, onClose, plan, people, types, services, onApply }: {
  team?: Team;  open: boolean; onClose: () => void; plan: Plan; people: { id: string; first_name: string; last_name: string | null }[];
  types: { id: string; code: string; color: string; name: string }[]; services: { id: string; name: string }[]; onApply: (c: Cell[]) => void;
}) {
  const qc = useQueryClient();
  // si parte dalla rotazione del team, se c'è; appena la si tocca diventa una rotazione nuova
  const [own, setSeq] = useState<(string | null)[] | null>(null);
  const [keep, setKeep] = useState(false);
  const known = new Set(types.map((t) => t.id));
  const ciclo = team?.settings?.ciclo;
  const mine = !own && !!ciclo;
  const seq = own ?? (ciclo?.sequenza ?? []).map((id) => (id && known.has(id) ? id : null));
  const remember = useMutation({
    mutationFn: () => saveTeamSettings(team!.id, { settings: { ...(team!.settings ?? {}), ciclo: { sequenza: seq, passo: sh, inizio: from } } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["teams"] }); setSeq(null); setShift(null); setKeep(false); },
  });
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [shift, setShift] = useState<number | null>(null);
  const [from, setFrom] = useState(plan.start_date);
  const [to, setTo] = useState(plan.end_date);
  const [service, setService] = useState<string | null>(null);
  const sel = chosen ?? new Set(people.map((p) => p.id));
  const ids = people.filter((p) => sel.has(p.id)).map((p) => p.id);
  const sh = shift ?? (ciclo && mine ? ciclo.passo : suggestedShift(seq.length, ids.length));
  const map = new Map(types.map((t) => [t.id, t]));

  function apply() {
    const filled = fillCycle({ sequence: seq, personIds: ids, start: from, end: to, shift: sh, serviceId: service,
      // la rotazione del team prosegue da un piano all'altro e ognuno tiene il suo posto anche se si riempie solo per qualcuno
      ...(ciclo && mine ? { offset: daysBetween(ciclo.inizio, from) } : {}),
      ...(mine || keep ? { positions: ids.map((id) => people.findIndex((p) => p.id === id)) } : {}) });
    const byCell = new Map(filled.map((a) => [cellKey(a.person_id, a.day), a]));
    const cells: Cell[] = [];
    for (const d of eachDay(from, to)) for (const pid of ids) {
      const a = byCell.get(cellKey(pid, d));
      cells.push({ person_id: pid, day: d, shift_type_ids: a ? [a.shift_type_id] : [], service_id: a?.service_id ?? null });
    }
    if (keep && !mine) remember.mutate(undefined, { onSuccess: () => onApply(cells) });
    else onApply(cells);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Riempi con un ciclo" wide
      footer={<><button className="btn" onClick={onClose}>Annulla</button><button className="btn btn-primary" disabled={seq.length === 0 || ids.length === 0 || remember.isPending || !validRange(from, to, plan.start_date, plan.end_date)} onClick={apply}>Riempi</button></>}>
      {mine && <p className="note mb-3">Questa è la rotazione del team: prosegue da un piano all'altro. Se la cambi puoi tenerla anche per i prossimi piani.</p>}
      <p className="mb-3 text-sm muted">Componi la sequenza che si ripete, per esempio M M P P N N e quattro riposi. Ogni persona parte sfasata rispetto alla precedente.</p>
      <span className="label">Sequenza ({seq.length} giorni)</span>
      <div className="mb-2 flex min-h-[2.75rem] flex-wrap items-center gap-1 rounded-md border border-line p-2">
        {seq.length === 0 && <span className="text-sm muted">Tocca i turni qui sotto</span>}
        {seq.map((id, i) => {
          const t = id ? map.get(id) : null;
          return t ? <ShiftChip key={i} code={t.code} color={t.color} /> : <span key={i} className="inline-flex h-7 min-w-[2rem] items-center justify-center rounded border border-dashed border-line text-xs muted">–</span>;
        })}
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {types.map((t) => (
          <button key={t.id} className="btn h-8 px-2" onClick={() => setSeq([...seq, t.id])}><ShiftChip code={t.code} color={t.color} small /> {t.name}</button>
        ))}
        <button className="btn h-8 px-2" onClick={() => setSeq([...seq, null])}>Vuoto</button>
        <button className="btn btn-ghost h-8 px-2" disabled={seq.length === 0} onClick={() => setSeq(seq.slice(0, -1))}>Togli l'ultimo</button>
        <button className="btn btn-ghost h-8 px-2" disabled={seq.length === 0} onClick={() => { setSeq([]); setShift(null); }}>Svuota la sequenza</button>
        {own && ciclo && <button className="btn btn-ghost h-8 px-2" onClick={() => { setSeq(null); setShift(null); setKeep(false); }}>Torna a quella del team</button>}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Dal"><input type="date" className="input" min={plan.start_date} max={plan.end_date} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Al"><input type="date" className="input" min={plan.start_date} max={plan.end_date} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Sfasamento (giorni)" hint={`Consigliato ${suggestedShift(seq.length, ids.length)}`}>
          <input type="number" min={0} className="input" value={sh} onChange={(e) => setShift(e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value))))} />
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
      {team && !mine && seq.length > 0 && (
        <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Tieni questa rotazione anche per i prossimi piani
        </label>
      )}
      <ErrorText error={remember.error} />
      <p className="text-xs muted">Le caselle delle persone scelte, nel periodo indicato, vengono sostituite. Si può sempre ritoccare a mano.</p>
    </Sheet>
  );
}

function CopySheet({ open, onClose, plan, current, people, types, services, onApply }: { open: boolean; onClose: () => void; plan: Plan; current: Assignment[]; people: { id: string }[]; types: { id: string }[]; services: { id: string }[]; onApply: (c: Cell[]) => void }) {
  const plans = useQuery({ queryKey: ["plans", plan.team_id], queryFn: () => listPlans(plan.team_id), enabled: open });
  const [src, setSrc] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const others = (plans.data ?? []).filter((x) => x.id !== plan.id);

  async function apply() {
    setBusy(true); setError(null);
    try {
      const source = others.find((x) => x.id === src)!;
      // persone, turni e reparti tolti nel frattempo non si ricopiano
      const has = (l: { id: string }[]) => new Set(l.map((x) => x.id));
      const [pp, tt, ss] = [has(people), has(types), has(services)];
      const rows = (await listAssignments(src)).filter((a) => pp.has(a.person_id) && tt.has(a.shift_type_id));
      const len = daysBetween(plan.start_date, plan.end_date);
      const byCell = new Map<string, Cell>();
      for (const a of rows) {
        const i = daysBetween(source.start_date, a.day);
        if (i < 0 || i > len) continue;
        const day = addDays(plan.start_date, i);
        const k = cellKey(a.person_id, day);
        const c = byCell.get(k) ?? { person_id: a.person_id, day, shift_type_ids: [], shifts: [] };
        c.shifts!.push({ shift_type_id: a.shift_type_id, service_id: a.service_id && ss.has(a.service_id) ? a.service_id : null, extra_turn: !!a.extra_turn, note: a.note ?? null });
        byCell.set(k, c);
      }
      const touched = new Set([...byCell.values()].map((c) => c.person_id));
      for (const a of current) if (touched.has(a.person_id) && !byCell.has(cellKey(a.person_id, a.day))) {
        byCell.set(cellKey(a.person_id, a.day), { person_id: a.person_id, day: a.day, shift_type_ids: [], service_id: null });
      }
      onApply([...byCell.values()]);
    } catch (e) { setError(e); } finally { setBusy(false); }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Copia da un altro piano"
      footer={<><button className="btn" onClick={onClose}>Annulla</button><button className="btn btn-primary" disabled={!src || busy} onClick={apply}>Copia</button></>}>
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
      <div className="overflow-x-auto" role="region" aria-label="Tabella" tabIndex={0}>
        <table className="w-full text-sm tnum">
          <thead>
            <tr className="border-b border-line text-left text-xs muted">
              <th className="py-1.5 pr-3 font-medium">Persona</th><th className="px-2 text-right font-medium">Ore</th><th className="px-2 text-right font-medium">Notti</th>
              {types.map((x) => <th key={x.id} className="px-1 text-center font-medium"><ShiftChip code={x.code} color={x.color} small /></th>)}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id} className="border-b border-line/60">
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

function PublishSheet({ open, onClose, plan, changes, onDone }: { open: boolean; onClose: () => void; plan: Plan; changes: number; onDone: () => void }) {
  const [note, setNote] = useState("");
  const { profile } = useSession();
  const members = useQuery({ queryKey: ["memberships", plan.team_id], queryFn: () => listMemberships(plan.team_id), enabled: open });
  const recipients = (members.data ?? []).filter((m) => m.user_id && m.user_id !== profile?.user_id).length;
  const pub = useMutation({ mutationFn: () => publishPlan(plan.id, note), onSuccess: () => { setNote(""); onDone(); onClose(); } });
  return (
    <Sheet open={open} onClose={onClose} title={`Pubblicare la versione ${plan.current_version + 1}?`}
      footer={<><button className="btn" onClick={onClose}>Annulla</button><button className="btn btn-primary" disabled={pub.isPending} onClick={() => pub.mutate()}>Pubblica</button></>}>
      <p className="text-sm">
        {plan.current_version === 0 ? "Tutto il team vedrà questo piano." : changes === 0 ? "Nessuna casella è cambiata rispetto alla versione pubblicata." : `${changes} ${changes === 1 ? "casella cambiata" : "caselle cambiate"} rispetto alla versione ${plan.current_version}: chi la apre le vede evidenziate.`}
      </p>
      <p className="mt-2 text-sm">
        {recipients === 0 ? "Nessun membro con un account da avvisare." : `Riceveranno una notifica ${recipients === 1 ? "1 persona" : `${recipients} persone`}${plan.current_version > 0 ? ", ognuna con i propri giorni cambiati" : ""}.`}
      </p>
      <div className="mt-3">
        <Field label="Nota per il team (facoltativa)" hint="per esempio «Scambio tra Viola e Chantal per malattia»">
          <textarea className="input min-h-[4.5rem]" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <span className="mt-2 block text-xs muted">Le versioni pubblicate restano tutte nello storico e non si modificano. Puoi ripubblicare il piano ogni volta che serve.</span>
      <ErrorText error={pub.error} />
    </Sheet>
  );
}

function OtherSheet({ farmacia, teamId, open, onClose, plan, onCopy, onOpen, onSelect, onSaved, onArchived }: { farmacia?: boolean; teamId: string; open: boolean; onClose: () => void; plan: Plan; onCopy: () => void; onOpen: (p: "totali" | "ciclo") => void; onSelect: () => void; onSaved: () => void; onArchived: () => void }) {
  const [name, setName] = useState(plan.name);
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState("");
  const save = useMutation({ mutationFn: () => updatePlan(plan.id, { name: name.trim() }), onSuccess: () => { onSaved(); onClose(); } });
  const arch = useMutation({ mutationFn: () => archivePlan(plan.id), onSuccess: onArchived });
  return (
    <Sheet open={open} onClose={onClose} title="Strumenti">
      <div className="mb-5 grid gap-2">
        {!farmacia && <button className="btn" onClick={onSelect}>Seleziona più caselle insieme</button>}
        {!farmacia && <button className="btn" onClick={() => onOpen("ciclo")}>Riempi con un ciclo</button>}
        {!farmacia && <button className="btn" onClick={onCopy}>Copia i turni da un altro piano</button>}
        {!farmacia && <button className="btn" onClick={() => onOpen("totali")}>Totali del periodo</button>}
        <button className="btn" onClick={() => copyText(appUrl(`/team/${teamId}`)).then((ok) => setMsg(ok ? "Indirizzo copiato: chi ha l'accesso lo apre, gli altri vedono solo la pagina iniziale." : appUrl(`/team/${teamId}`)))}>Copia l'indirizzo del team</button>
      </div>
      {msg && <p className="mb-4 text-sm">{msg}</p>}
      <Field label="Nome del piano"><input className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <button className="btn w-full" disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>Salva il nome</button>
      <button className="btn btn-danger mt-6 w-full" onClick={() => setAsk(true)}>Archivia il piano</button>
      <ErrorText error={save.error ?? arch.error} />
      <Confirm open={ask} onClose={() => setAsk(false)} title="Archiviare il piano?" confirmLabel="Archivia" danger
        text="Sparisce dall'elenco e il team non lo vede più tra i suoi turni. Nello Storico resta tutto." onConfirm={() => arch.mutate()} />
    </Sheet>
  );
}
