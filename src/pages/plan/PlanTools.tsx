import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import type { Assignment, MemberRequest, Person, Plan, PlanRequest, RequestKind, Service, ShiftType } from "@/types";
import { removeRequest, revokeMemberRequest, saveRequest, saveShiftType, type CellWrite } from "@/data/api";
import { check, propose, weeksOf, type Ctx, type Issue } from "@/lib/rules";
import { dayLong, dayShort, validRange } from "@/lib/dates";
import { timeLabel } from "@/lib/shifts";
import { personName } from "@/lib/people";
import { Empty, ErrorText, Field, Sheet, ShiftChip, Tabs } from "@/components/ui";
import { SummaryTable } from "@/components/SummaryTable";

const PERSON_KINDS: { v: RequestKind; label: string }[] = [
  { v: "off", label: "Giorno off" },
  { v: "ferie", label: "Ferie" },
  { v: "solo_mattina", label: "Disponibilità solo di mattina" },
  { v: "solo_pomeriggio", label: "Disponibilità solo di pomeriggio" },
  { v: "non_disponibile", label: "Non disponibile" },
  { v: "non_reperibile", label: "Non disponibile alla reperibilità" },
];
const kindLabel = (k: RequestKind) => PERSON_KINDS.find((x) => x.v === k)?.label ?? (k === "extra" ? "Persone in più" : "Servizio chiuso");
const range = (r: { day: string; day_to: string | null }) => (r.day_to && r.day_to !== r.day ? `${dayShort(r.day)} - ${dayShort(r.day_to)}` : dayShort(r.day));

/** Esigenze del piano: del team (persone) e dell'hotel (servizi, eventi). */
export function RequestsSheet({ open, onClose, plan, people, slots, venues, requests, hotel, farmacia = false, reperibilita = true, weeks = [], memberRequests = [] }: {
  farmacia?: boolean; reperibilita?: boolean; weeks?: string[][]; open: boolean; onClose: () => void; plan: Plan; people: Person[]; slots: ShiftType[]; venues: Service[]; requests: PlanRequest[]; hotel: boolean; memberRequests?: MemberRequest[];
}) {
  const qc = useQueryClient();
  const [tabAsked, setTab] = useState<"team" | "hotel">("team");
  const tab = farmacia ? "team" : tabAsked;
  // in farmacia «non disponibile» è solo per la reperibilità; negli altri team la voce non c'è
  const kinds = PERSON_KINDS.filter((k) => (farmacia ? k.v !== "non_disponibile" && (reperibilita || k.v !== "non_reperibile") : k.v !== "non_reperibile"));
  const blank = { kind: "off" as RequestKind, person_id: "", shift_type_id: "", day: plan.start_date, day_to: "", extra: 1, note: "" };
  const [f, setF] = useState(blank);
  const [ev, setEv] = useState({ name: "", day: plan.start_date, start: "18:00", end: "23:00", staff: 1, venue: "" });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["requests", plan.id] }); qc.invalidateQueries({ queryKey: ["shiftTypes", plan.team_id] }); };
  const save = useMutation({
    mutationFn: (r: PlanRequest) => saveRequest(plan, r),
    onSuccess: () => { refresh(); setF({ ...blank, kind: f.kind, person_id: f.person_id }); },
  });
  const del = useMutation({ mutationFn: (id: string) => removeRequest(id), onSuccess: refresh });
  const duty = (w: string[]) => requests.find((r) => r.kind === "di_turno" && r.day === w[0]);
  const toggleDuty = useMutation({
    mutationFn: async (w: string[]) => { const x = duty(w); if (x?.id) await removeRequest(x.id); else await saveRequest(plan, { kind: "di_turno", person_id: null, shift_type_id: null, day: w[0], day_to: w[w.length - 1], extra: null, note: null }); },
    onSuccess: refresh,
  });
  const [revoking, setRevoking] = useState<MemberRequest | null>(null);
  const [why, setWhy] = useState("");
  const revoke = useMutation({
    mutationFn: () => revokeMemberRequest(revoking!.id, why),
    onSuccess: () => { setRevoking(null); setWhy(""); qc.invalidateQueries({ queryKey: ["member-requests", plan.team_id] }); qc.invalidateQueries({ queryKey: ["notifications"] }); },
  });
  const addEvent = useMutation({
    mutationFn: () => saveShiftType({
      team_id: plan.team_id, name: ev.name.trim(), code: "EV", color: "#7b4b94", counts_as_work: true,
      start_time: ev.start, end_time: ev.end, start_time2: null, end_time2: null,
      service_id: ev.venue || null, min_staff: ev.staff, active_from: ev.day, active_to: ev.day, sort_order: 90,
    }),
    onSuccess: () => { refresh(); setEv({ ...ev, name: "" }); },
  });
  const names = new Map(people.map((p) => [p.id, personName(p)]));
  const slotName = new Map(slots.map((s) => [s.id, s.name]));
  const mine = requests.filter((r) => r.kind !== "di_turno" && (tab === "team" ? !!r.person_id : !r.person_id));
  const events = slots.filter((s) => s.active_from && s.active_from === s.active_to && s.active_from >= plan.start_date && s.active_from <= plan.end_date);
  const work = slots.filter((s) => s.counts_as_work && s.start_time);
  const okDates = validRange(f.day, f.day_to || f.day, plan.start_date, plan.end_date);
  const okEvent = !!ev.name.trim() && validRange(ev.day, ev.day, plan.start_date, plan.end_date) && !!ev.start && !!ev.end;
  const dateRow = (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Dal"><input type="date" className="input" min={plan.start_date} max={plan.end_date} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></Field>
      <Field label="Al (facoltativo)"><input type="date" className="input" min={f.day} max={plan.end_date} value={f.day_to} onChange={(e) => setF({ ...f, day_to: e.target.value })} /></Field>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} title="Esigenze e richieste di questo piano" wide>
      {!farmacia && <Tabs value={tab} onChange={setTab} items={[{ value: "team", label: "Del team" }, { value: "hotel", label: hotel ? "Dell'hotel" : "Del servizio" }]} />}
      {farmacia && weeks.length > 0 && (
        <div className="mb-5">
          <span className="label">Settimane di turno</span>
          <p className="mb-2 text-sm muted">Se la farmacia è di turno, quella settimana è aperta anche domenica e festivi.</p>
          <ul className="list">
            {weeks.map((w) => (
              <li key={w[0]}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm">
                  <input type="checkbox" checked={!!duty(w)} disabled={toggleDuty.isPending} onChange={() => toggleDuty.mutate(w)} />
                  <span>Settimana del <span className="tnum">{dayShort(w[0])}{w.length > 1 && ` - ${dayShort(w[w.length - 1])}`}</span>: di turno</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
      {tab === "team" ? (
        <>
          <p className="mb-3 text-sm muted">Off chiesti, ferie e impegni di questa settimana. Gli impegni fissi (es. «il lunedì solo mattina») vanno nella scheda della persona: valgono per tutti i piani.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Persona">
              <select className="input" value={f.person_id} onChange={(e) => setF({ ...f, person_id: e.target.value })}>
                <option value="">Scegli…</option>{people.map((p) => <option key={p.id} value={p.id}>{personName(p)}</option>)}
              </select>
            </Field>
            <Field label="Esigenza">
              <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as RequestKind })}>
                {kinds.map((k) => <option key={k.v} value={k.v}>{k.label}</option>)}
              </select>
            </Field>
          </div>
          {dateRow}
          <Field label="Nota (facoltativa)"><input className="input" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="es. visita medica" /></Field>
          <button className="btn btn-primary w-full" disabled={!f.person_id || !okDates || save.isPending}
            onClick={() => save.mutate({ kind: f.kind, person_id: f.person_id, shift_type_id: null, day: f.day, day_to: f.day_to || null, extra: null, note: f.note || null })}>Aggiungi</button>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm muted">Persone in più su un servizio, un servizio chiuso, oppure un evento con orari suoi.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Esigenza">
              <select className="input" value={f.kind === "chiuso" ? "chiuso" : "extra"} onChange={(e) => setF({ ...f, kind: e.target.value as RequestKind })}>
                <option value="extra">Servono persone in più</option><option value="chiuso">Servizio chiuso</option>
              </select>
            </Field>
            <Field label="Servizio">
              <select className="input" value={f.shift_type_id} onChange={(e) => setF({ ...f, shift_type_id: e.target.value })}>
                <option value="">Scegli…</option>{work.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          </div>
          {dateRow}
          <div className="grid grid-cols-[1fr_2fr] gap-3">
            {f.kind !== "chiuso" && <Field label="Quante in più"><input type="number" min={1} max={50} className="input" value={f.extra} onChange={(e) => setF({ ...f, extra: Number(e.target.value) })} /></Field>}
            <Field label="Nota (facoltativa)"><input className="input" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="es. matrimonio in terrazza" /></Field>
          </div>
          <button className="btn btn-primary w-full" disabled={!f.shift_type_id || !okDates || save.isPending}
            onClick={() => save.mutate({ kind: f.kind === "chiuso" ? "chiuso" : "extra", person_id: null, shift_type_id: f.shift_type_id, day: f.day, day_to: f.day_to || null, extra: f.kind === "chiuso" ? null : f.extra, note: f.note || null })}>Aggiungi</button>

          <h3 className="h2 mb-2 mt-6">Evento con orari suoi</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Nome"><input className="input" maxLength={40} value={ev.name} onChange={(e) => setEv({ ...ev, name: e.target.value })} placeholder="es. Cena di gala" /></Field>
            <Field label="Giorno"><input type="date" className="input" min={plan.start_date} max={plan.end_date} value={ev.day} onChange={(e) => setEv({ ...ev, day: e.target.value })} /></Field>
            <Field label="Persone"><input type="number" min={1} max={50} className="input" value={ev.staff} onChange={(e) => setEv({ ...ev, staff: Number(e.target.value) })} /></Field>
            <Field label="Dalle"><input type="time" className="input" value={ev.start} onChange={(e) => setEv({ ...ev, start: e.target.value })} /></Field>
            <Field label="Alle"><input type="time" className="input" value={ev.end} onChange={(e) => setEv({ ...ev, end: e.target.value })} /></Field>
            {venues.length > 0 && (
              <Field label={hotel ? "Ristorante" : "Reparto"}>
                <select className="input" value={ev.venue} onChange={(e) => setEv({ ...ev, venue: e.target.value })}>
                  <option value="">Nessuno</option>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </Field>
            )}
          </div>
          <button className="btn w-full" disabled={!okEvent || addEvent.isPending} onClick={() => addEvent.mutate()}>Aggiungi l'evento</button>
          {events.length > 0 && (
            <ul className="list mt-3">
              {events.map((s) => <li key={s.id} className="px-3 py-2 text-sm">{s.name} · {dayShort(s.active_from!)} · {timeLabel(s)} · {s.min_staff ?? 0} persone</li>)}
            </ul>
          )}
        </>
      )}
      <ErrorText error={save.error ?? del.error ?? addEvent.error ?? revoke.error ?? toggleDuty.error} />
      {tab === "team" && memberRequests.length > 0 && (<>
        <h3 className="h2 mb-2 mt-6">Chieste dai membri e accettate</h3>
        <ul className="list">
          {memberRequests.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-medium">{names.get(r.person_id)}</span>{" · "}{kindLabel(r.kind)}{" · "}<span className="tnum">{range({ day: r.day, day_to: r.day_to })}</span>
                {r.note && <span className="muted"> · {r.note}</span>}
              </span>
              <button className="btn btn-ghost h-8 text-xs" onClick={() => { setWhy(""); setRevoking(r); }}>Togli</button>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs muted">Chi l'ha chiesta riceve una notifica quando la togli.</p>
      </>)}
      <Sheet open={!!revoking} onClose={() => setRevoking(null)} title="Togliere la richiesta accettata?"
        footer={<><button className="btn" onClick={() => setRevoking(null)}>Annulla</button><button className="btn btn-danger" disabled={revoke.isPending} onClick={() => revoke.mutate()}>Togli</button></>}>
        <Field label="Nota per chi l'aveva chiesta (facoltativa)"><textarea className="input min-h-[4.5rem]" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
      </Sheet>
      <h3 className="h2 mb-2 mt-6">Inserite</h3>
      {mine.length === 0 ? <p className="text-sm muted">Nessuna.</p> : (
        <ul className="list">
          {mine.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-medium">{r.person_id ? names.get(r.person_id) : slotName.get(r.shift_type_id ?? "")}</span>
                {" · "}{kindLabel(r.kind)}{r.kind === "extra" && ` +${r.extra}`}{" · "}<span className="tnum">{range(r)}</span>
                {r.note && <span className="muted"> · {r.note}</span>}
              </span>
              <button className="btn btn-ghost h-8 text-xs" onClick={() => r.id && del.mutate(r.id)}>Togli</button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

/** Proposta automatica dei turni. */
export function ProposeSheet({ open, onClose, ctx, current, onApply, onCycle }: {
  onCycle?: () => void;
  open: boolean; onClose: () => void; ctx: Ctx; current: Assignment[]; onApply: (cells: CellWrite[]) => void;
}) {
  const [mode, setMode] = useState<"vuote" | "tutto">("vuote");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<null | { list: Assignment[]; issues: Issue[]; uncovered: number; splits: number; ctx: Ctx }>(null);
  const [riposo, setRiposo] = useState<number | null>(null);
  const [heavy, setHeavy] = useState<string[]>([]);
  const weeks = weeksOf(ctx.days);
  const riposoOre = riposo ?? ctx.rules.riposo_ore ?? 0;
  const ids = new Set(ctx.people.map((p) => p.id));
  const noRules = ctx.slots.every((s) => s.min_staff == null);

  function run() {
    setBusy(true); setRes(null);
    setTimeout(() => {
      const fixed = mode === "vuote" ? current.filter((a) => ids.has(a.person_id)) : [];
      const tries = Math.max(4, Math.round(12 * 7 / Math.max(7, ctx.days.length)));
      const c2: Ctx = { ...ctx, rules: { ...ctx.rules, riposo_ore: riposoOre }, heavyWeeks: heavy };
      const r = propose(c2, fixed, tries);
      setRes({ list: r.assignments, issues: check(c2, r.assignments), uncovered: r.uncovered.reduce((n, u) => n + u.missing, 0), splits: r.splits, ctx: c2 });
      setBusy(false);
    }, 30);
  }
  // nei giorni senza lavoro si scrive OFF (o Ferie), se il team ha questi tipi
  const free = ctx.slots.filter((s) => !s.counts_as_work && !s.deleted_at);
  const offType = free.find((s) => /^(off|riposo|r)$/i.test(s.code) || /^(off|riposo)$/i.test(s.name));
  const ferieType = free.find((s) => /ferie/i.test(s.name));
  const onFerie = (pid: string, d: string) => ctx.requests.some((r) => r.person_id === pid && r.kind === "ferie" && d >= r.day && d <= (r.day_to ?? r.day));
  function apply() {
    if (!res) return;
    const cells: CellWrite[] = [];
    for (const p of ctx.people) for (const d of ctx.days) {
      let ids = res.list.filter((a) => a.person_id === p.id && a.day === d).map((a) => a.shift_type_id);
      const work = ids.some((id) => ctx.slots.find((s) => s.id === id)?.counts_as_work);
      if (!work && ids.length === 0) {
        const t = onFerie(p.id, d) ? ferieType ?? offType : offType;
        if (t) ids = [t.id];
      }
      cells.push({ person_id: p.id, day: d, shift_type_ids: ids });
    }
    onApply(cells);
    setRes(null);
  }
  const errors = res?.issues.filter((i) => i.level === "errore") ?? [];
  const warns = res?.issues.filter((i) => i.level === "avviso") ?? [];

  return (
    <Sheet open={open} onClose={() => { setRes(null); onClose(); }} title="Proponi i turni" wide
      footer={res ? <><button className="btn" onClick={() => setRes(null)}>Non usarla</button><button className="btn btn-primary" onClick={apply}>Usa questa proposta</button></>
        : <><button className="btn" onClick={onClose}>Annulla</button><button className="btn btn-primary" disabled={busy || noRules || ctx.people.length === 0} onClick={run}>{busy ? "Sto preparando…" : "Prepara la proposta"}</button></>}>
      {noRules ? (
        <Empty>Per proporre i turni serve sapere quante persone vuole ogni servizio: impostalo in ogni turno, nella scheda Turni o Servizi del team.</Empty>
      ) : !res ? (
        <>
          {onCycle && <div className="note mb-3">Questo team ha una rotazione fissa: per seguirla usa quella, la proposta serve a coprire i buchi. <button className="underline" onClick={onCycle}>Riempi con la rotazione</button></div>}
          <p className="mb-3 text-sm muted">Riempio il piano seguendo le regole del team, le schede delle persone e le esigenze inserite. Provo migliaia di combinazioni e ti mostro la migliore che trovo: prima la copertura, poi il riposo prima e dopo l'off, poi meno spezzati e divisi in modo uguale. Con gli stessi dati la proposta è sempre la stessa: per averne una diversa cambia le esigenze o le regole. Poi puoi ritoccare tutto a mano; niente è pubblicato finché non premi Pubblica.</p>
          <div className="space-y-2">
            {([["vuote", "Tieni i turni già messi e riempi il resto"], ["tutto", "Rifai tutto il piano da capo"]] as const).map(([v, l]) => (
              <label key={v} className={clsx("flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm", mode === v ? "border-ink" : "border-line")}>
                <input type="radio" checked={mode === v} onChange={() => setMode(v)} /> {l}
              </label>
            ))}
          </div>
          <h3 className="label mt-4">Riposo tra un giorno e l'altro</h3>
          <div className="flex flex-wrap gap-1.5">
            {([[0, "Non conta"], [10, "10 ore"], [11, "11 ore"], [12, "12 ore"]] as const).map(([h, l]) => (
              <button key={h} onClick={() => setRiposo(h)} className={clsx("pick", riposoOre === h && "pick-on")}>{l}</button>
            ))}
          </div>
          <p className="mt-1 text-xs muted">Parte dal valore del team; qui lo cambi solo per questo piano.</p>
          {weeks.length > 1 && (<>
            <h3 className="label mt-4">Settimane pesanti</h3>
            <div className="flex flex-wrap gap-1.5">
              {weeks.map((w) => (
                <button key={w[0]} onClick={() => setHeavy(heavy.includes(w[0]) ? heavy.filter((x) => x !== w[0]) : [...heavy, w[0]])}
                  className={clsx("pick", heavy.includes(w[0]) && "pick-on")}>{dayShort(w[0])} - {dayShort(w[w.length - 1])}</button>
              ))}
            </div>
            <p className="mt-1 text-xs muted">In una settimana pesante riposo e spezzati contano di più: la proposta tutela chi lavora, purché la copertura resti garantita.</p>
          </>)}
        </>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat n={res.uncovered} label="posti scoperti" bad={res.uncovered > 0} />
            <Stat n={res.splits} label="spezzati" />
            <Stat n={warns.length} label={warns.length === 1 ? "avviso" : "avvisi"} />
          </div>
          <SummaryTable ctx={res.ctx} assignments={res.list} />
          <IssueList issues={[...errors, ...warns]} people={ctx.people} />
        </div>
      )}
    </Sheet>
  );
}

function Stat({ n, label, bad }: { n: number; label: string; bad?: boolean }) {
  return <div className={clsx("rounded-md border px-2 py-2", bad ? "border-signal text-signal" : "border-line")}><div className="mono text-xl">{n}</div><div className="text-xs muted">{label}</div></div>;
}

export function IssueList({ issues }: { issues: Issue[]; people?: Person[] }) {
  if (issues.length === 0) return <p className="note">Tutte le regole sono rispettate.</p>;
  const byDay = new Map<string, Issue[]>();
  for (const i of issues) byDay.set(i.day ?? "", [...(byDay.get(i.day ?? "") ?? []), i]);
  return (
    <div className="space-y-3">
      {[...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([d, list]) => (
        <div key={d}>
          {d && <h4 className="mb-1 text-xs font-medium capitalize muted">{dayLong(d)}</h4>}
          <ul className="space-y-1">
            {list.map((i, k) => (
              <li key={k} className="flex gap-2 text-sm">
                <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", i.level === "errore" ? "bg-signal" : "bg-ink/30")} />
                <span>{i.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function ControlSheet({ open, onClose, issues }: { open: boolean; onClose: () => void; issues: Issue[] }) {
  const errors = issues.filter((i) => i.level === "errore");
  return (
    <Sheet open={open} onClose={onClose} title="Controllo delle regole" wide>
      <p className="mb-3 text-sm muted">{errors.length} {errors.length === 1 ? "problema" : "problemi"} da sistemare (pallino rosso) e {issues.length - errors.length} {issues.length - errors.length === 1 ? "avviso" : "avvisi"}. Le caselle coinvolte hanno l'angolo rosso nella griglia.</p>
      <IssueList issues={[...errors, ...issues.filter((i) => i.level === "avviso")]} />
    </Sheet>
  );
}

/** Scelta dei servizi di una casella: si possono mettere più servizi nello stesso giorno. */
export function CellPicker({ slots, venues, initial, hints, cap, initialThird, onSave, onClear }: {
  slots: ShiftType[]; venues: Service[]; initial: string[]; hints: Map<string, string>; cap: number;
  initialThird: { shift_type_id: string; note: string } | null;
  onSave: (ids: string[], third: { shift_type_id: string; note: string } | null) => void; onClear: () => void;
}) {
  const [picked, setPicked] = useState<string[]>(initial);
  const [thirdId, setThirdId] = useState<string | null>(initialThird?.shift_type_id ?? null);
  const [why, setWhy] = useState(initialThird?.note ?? "");
  const work = picked.filter((id) => slots.find((s) => s.id === id)?.counts_as_work);
  const over = work.length > cap;
  const third = over ? (thirdId && work.includes(thirdId) ? thirdId : work[work.length - 1]) : null;
  const venue = new Map(venues.map((v) => [v.id, v.name]));
  const groups = new Map<string, ShiftType[]>();
  for (const s of slots) { const g = s.service_id ? venue.get(s.service_id) ?? "" : ""; groups.set(g, [...(groups.get(g) ?? []), s]); }
  return (
    <>
      {[...groups].map(([g, list]) => (
        <div key={g} className="mb-3">
          {g && <span className="label">{g}</span>}
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {list.map((t) => {
              const on = picked.includes(t.id);
              const hint = hints.get(t.id);
              return (
                <button key={t.id} onClick={() => setPicked(on ? picked.filter((x) => x !== t.id) : [...picked, t.id])}
                  className={clsx("flex items-center gap-3 rounded-md border px-3 py-2 text-left", on ? "border-ink bg-ink/[0.06]" : "border-line hover:bg-ink/[0.04]")}>
                  <ShiftChip code={t.code} color={t.color} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t.name}</span>
                    <span className={clsx("block text-xs tnum", hint ? "text-signal" : "muted")}>{hint ?? (timeLabel(t) || "senza orario")}</span>
                  </span>
                  <span className={clsx("h-4 w-4 shrink-0 rounded-sm border", on ? "border-ink bg-ink" : "border-line")} />
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {over && (
        <div className="mb-3 rounded-md border border-signal px-3 py-3">
          <span className="label">Terzo turno</span>
          <p className="mb-2 text-sm muted">Sono più dei servizi normali di una giornata: va bene per un'emergenza di servizio. Dimmi quale è il terzo turno e perché; resta segnato e conteggiato a parte.</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {work.map((id) => <button key={id} onClick={() => setThirdId(id)} className={clsx("pick", third === id && "pick-on")}>{slots.find((s) => s.id === id)?.name}</button>)}
          </div>
          <input className="input" maxLength={160} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Perché, per esempio: collega malata" />
        </div>
      )}
      <div className="sticky bottom-0 -mx-4 flex gap-2 border-t border-line bg-paper px-4 pt-3">
        <button className="btn flex-1" onClick={onClear}>Svuota</button>
        <button className="btn btn-primary flex-[2]" disabled={over && !why.trim()} onClick={() => onSave(picked, third ? { shift_type_id: third, note: why.trim() } : null)}>Salva{picked.length > 1 ? ` (${picked.length} servizi)` : ""}</button>
      </div>
    </>
  );
}
