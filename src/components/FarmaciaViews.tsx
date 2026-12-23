import { useMemo, useState } from "react";
import clsx from "clsx";
import type { Assignment, ShiftType } from "@/types";
import type { Issue } from "@/lib/rules";
import { dayShort, weekdayShort } from "@/lib/dates";
import { weeksOf } from "@/lib/rules";
import { personName } from "@/lib/people";
import { Sheet } from "./ui";
import {
  cellsToAssignments, checkFarmacia, coverageOf, dayInfoMap, isOpenDay, proposeFarmacia, typeIdsOf, fmtHours, fromMin, hoursOf, infoOf, quickPatterns, rangeLabel, shortTime, summarizeFarmacia, toMin, weeklyHours,
  type Block, type DayInfo, type FCtx, type FPerson, type FarmaciaCell, type FarmaciaSettings,
} from "@/lib/farmacia";

interface Common {
  days: string[];
  people: FPerson[];
  assignments: Assignment[];
  types: Pick<ShiftType, "id" | "name" | "code" | "counts_as_work">[];
  settings: FarmaciaSettings;
}

const who = (p: FPerson) => personName(p);

/** Settimane del piano, una tabella ciascuna: per ogni persona l'orario del giorno e, a destra, le ore della settimana contro il contratto. */
export function FarmaciaWeek({ days, people, assignments, types, settings, onCellClick, changed, flagged, highlightPerson }: Common & {
  onCellClick?: (personId: string, day: string) => void; changed?: Set<string>; flagged?: Set<string>; highlightPerson?: string | null;
}) {
  const info = useMemo(() => dayInfoMap(assignments, types as ShiftType[]), [assignments, types]);
  const weeks = useMemo(() => weeksOf(days), [days]);
  return (
    <div className="space-y-6">
      {weeks.map((week) => {
        const calls = week.map((d) => people.filter((p) => infoOf(info, p.id, d).onCall));
        return (
          <div key={week[0]} className="overflow-x-auto rounded-md border border-line" role="region" aria-label="Tabella" tabIndex={0}>
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-line text-xs muted">
                  <th className="sticky left-0 z-10 bg-paper px-2 py-2 text-left font-normal">Settimana del {dayShort(week[0])}</th>
                  {week.map((d) => (
                    <th key={d} className={clsx("px-1 py-2 text-center font-normal", !isOpenDay(d, settings) && "text-signal")}>
                      <span className="block capitalize">{weekdayShort(d)}</span><span className="mono tnum">{d.slice(8)}</span>
                    </th>
                  ))}
                  <th className="px-2 py-2 text-right font-normal">Ore</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => {
                  const w = weeklyHours(week, p, info, settings)[0];
                  const diff = w.target == null ? 0 : Math.round((w.hours - w.target) * 10) / 10;
                  return (
                    <tr key={p.id} className={clsx("border-b border-line/60", highlightPerson === p.id && "bg-ink/[0.04]")}>
                      <th className="sticky left-0 z-10 bg-paper px-2 py-1.5 text-left font-medium whitespace-nowrap">{who(p)}</th>
                      {week.map((d) => {
                        const x = infoOf(info, p.id, d);
                        const k = `${p.id}|${d}`;
                        return (
                          <td key={d} className="p-0.5 align-top">
                            <button type="button" disabled={!onCellClick} onClick={() => onCellClick?.(p.id, d)}
                              className={clsx("block h-full min-h-[2.75rem] w-full rounded px-1 py-1 text-center text-xs leading-tight",
                                onCellClick && "hover:bg-ink/[0.05]",
                                changed?.has(k) && "border-l-[3px] border-l-signal",
                                flagged?.has(k) && "outline outline-1 outline-signal")}>
                              {x.blocks.length > 0 ? (
                                <>
                                  <span className="block mono tnum">{x.blocks.map(([s, e]) => `${shortTime(s)}–${shortTime(e)}`).map((t, i) => <span key={i} className="block">{t}</span>)}</span>
                                  <span className="block muted tnum">{fmtHours(x.hours)} h</span>
                                </>
                              ) : x.ferie ? <span className="block muted">ferie</span> : x.off ? <span className="block muted">riposo</span> : <span className="block muted">·</span>}
                              {x.onCall && <span className="mx-auto mt-0.5 block w-fit rounded-sm bg-[#7b4b94] px-1 text-[10px] font-medium text-white">reperibile</span>}
                            </button>
                          </td>
                        );
                      })}
                      <td className="whitespace-nowrap px-2 py-1.5 text-right align-middle">
                        <span className={clsx("mono tnum", diff !== 0 && "text-signal")}>{fmtHours(w.hours)}</span>
                        {w.target != null && <span className="muted tnum"> / {fmtHours(w.target)}</span>}
                        {w.target != null && (
                          <span className="mt-1 block h-1 w-full overflow-hidden rounded bg-ink/10">
                            <span className={clsx("block h-full", diff === 0 ? "bg-ink" : "bg-signal")} style={{ width: `${Math.min(100, w.target === 0 ? 0 : (w.hours / w.target) * 100)}%` }} />
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {settings.reperibilita && <tr>
                  <th className="sticky left-0 z-10 bg-paper px-2 py-1.5 text-left text-xs font-medium muted">Reperibile</th>
                  {week.map((d, i) => (
                    <td key={d} className="px-0.5 py-1.5 text-center text-[11px] font-medium">{calls[i].length ? calls[i].map((p) => p.first_name).join(", ") : <span className="muted">—</span>}</td>
                  ))}
                  <td />
                </tr>}
              </tbody>
            </table>
            <Coverage week={week} people={people} info={info} settings={settings} />
          </div>
        );
      })}
    </div>
  );
}

/** Sotto la tabella: per ogni giorno e mezz'ora quante persone ci sono; rosso dove sono meno del minimo. */
function Coverage({ week, people, info, settings }: { week: string[]; people: FPerson[]; info: Map<string, DayInfo>; settings: FarmaciaSettings }) {
  const o = toMin(settings.open), c = toMin(settings.close);
  const hours: number[] = [];
  for (let t = Math.ceil(o / 60) * 60; t < c; t += 60) hours.push(t);
  const rows = week.map((d) => ({ d, open: isOpenDay(d, settings), cov: coverageOf(d, people, info, settings) }));
  const missing = rows.reduce((n, r) => n + r.cov.filter((s) => s.n < s.need).length, 0);
  return (
    <div className="border-t border-line px-2 py-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs font-medium">Persone in farmacia</span>
        <span className={clsx("text-xs", missing > 0 ? "text-signal" : "muted")}>{missing === 0 ? "Tutti gli orari di apertura sono coperti" : `${missing} ${missing === 1 ? "mezz'ora scoperta" : "mezz'ore scoperte"} rispetto al minimo`}</span>
      </div>
      <div className="overflow-x-auto" role="region" aria-label="Tabella" tabIndex={0}>
        <div className="min-w-[560px]">
          <div className="grid grid-cols-[3.5rem_1fr] gap-x-2 text-[11px]">
            <div />
            <div className="relative h-4">
              {hours.map((t) => <span key={t} className="absolute -translate-x-1/2 mono tnum muted" style={{ left: `${((t - o) / (c - o)) * 100}%` }}>{t / 60}</span>)}
            </div>
            {rows.map((r) => (
              <div key={r.d} className="contents">
                <span className="py-0.5 capitalize muted">{weekdayShort(r.d)} <span className="mono tnum">{r.d.slice(8)}</span></span>
                {r.open ? (
                  <div className="my-0.5 flex h-5">
                    {r.cov.map((s) => (
                      <span key={s.t} title={`${shortTime(s.t)}–${shortTime(s.t + 30)}: ${s.n} ${s.n === 1 ? "persona" : "persone"}`}
                        className={clsx("flex flex-1 items-center justify-center border-r border-paper mono tnum",
                          s.n === 0 ? "bg-signal text-onsignal" : s.n < s.need ? "bg-signal/25 text-signal" : s.n > s.max ? "bg-ink text-paper" : "bg-ink/[0.07]")}>{s.n}</span>
                    ))}
                  </div>
                ) : <span className="my-0.5 flex h-5 items-center rounded bg-ink/[0.04] px-2 muted">chiuso</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs muted">Rosso: meno persone del minimo ({settings.min_people}; nella pausa pranzo {settings.min_lunch === settings.max_lunch ? settings.min_lunch : `da ${settings.min_lunch} a ${settings.max_lunch}`}). Scuro: più persone del massimo in pausa pranzo.</p>
    </div>
  );
}

/** Il giorno come una linea del tempo: una riga per persona, le barre dei turni e sotto quante persone ci sono in ogni mezz'ora. */
export function FarmaciaDay({ day, people, assignments, types, settings, onPersonClick }: Omit<Common, "days"> & { day: string; onPersonClick?: (id: string) => void }) {
  const info = useMemo(() => dayInfoMap(assignments, types as ShiftType[]), [assignments, types]);
  const o = toMin(settings.open), c = toMin(settings.close), span = Math.max(30, c - o);
  const ls = toMin(settings.lunch_from), le = toMin(settings.lunch_to);
  const cov = coverageOf(day, people, info, settings);
  const pct = (m: number) => `${((Math.min(Math.max(m, o), c) - o) / span) * 100}%`;
  const hours: number[] = [];
  for (let t = Math.ceil(o / 60) * 60; t <= c; t += 60) hours.push(t);
  const band = { left: pct(ls), width: `${((Math.min(le, c) - Math.max(ls, o)) / span) * 100}%` };
  return (
    <div className="overflow-x-auto" role="region" aria-label="Tabella" tabIndex={0}>
      <div className="min-w-[620px]">
        <div className="grid grid-cols-[7rem_1fr] gap-x-2 text-xs">
          <div />
          <div className="relative h-5">
            {hours.map((t) => <span key={t} className="absolute -translate-x-1/2 mono tnum muted" style={{ left: pct(t) }}>{t / 60}</span>)}
          </div>
          {people.map((p) => {
            const x: DayInfo = infoOf(info, p.id, day);
            return (
              <div key={p.id} className="contents">
                <button type="button" onClick={() => onPersonClick?.(p.id)} className="truncate py-1 text-left text-sm font-medium hover:underline">{who(p)}</button>
                <div className="relative my-1 h-8 rounded bg-ink/[0.04]">
                  <span className="absolute inset-y-0 bg-signal/10" style={band} />
                  {hours.map((t) => <span key={t} className="absolute inset-y-0 w-px bg-line/60" style={{ left: pct(t) }} />)}
                  {x.blocks.map(([s, e], i) => (
                    <span key={i} className="absolute inset-y-1 flex items-center justify-center overflow-hidden rounded bg-ink text-[11px] text-paper mono tnum"
                      style={{ left: pct(s), width: `${((e - s) / span) * 100}%` }}>{shortTime(s)}–{shortTime(e)}</span>
                  ))}
                  {x.blocks.length === 0 && <span className="absolute inset-0 flex items-center pl-2 muted">{x.ferie ? "ferie" : x.off ? "riposo" : ""}</span>}
                  {x.onCall && <span className="absolute right-1 top-1 rounded-sm bg-[#7b4b94] px-1 text-[10px] font-medium leading-4 text-white">reperibile</span>}
                </div>
              </div>
            );
          })}
          <div className="py-1 text-xs muted">Persone</div>
          <div className="relative my-1 flex h-7">
            {cov.map((s) => (
              <span key={s.t} className={clsx("flex flex-1 items-center justify-center border-r border-paper text-[11px] mono tnum",
                s.n === 0 && s.need > 0 ? "bg-signal text-onsignal" : s.n < s.need ? "bg-signal/25 text-signal" : s.n > s.max ? "bg-ink text-paper" : "bg-ink/[0.07]")}>{s.n}</span>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs muted">Fascia rosata: pausa pranzo ({settings.lunch_from}–{settings.lunch_to}). In basso le persone presenti ogni mezz'ora: rosso se mancano rispetto al minimo ({settings.min_people}; nella pausa {settings.min_lunch === settings.max_lunch ? settings.min_lunch : `da ${settings.min_lunch} a ${settings.max_lunch}`}), scuro se sono più del massimo.</p>
      </div>
    </div>
  );
}

/** Per persona: ore del periodo contro il contratto, ore in più, spezzati, reperibilità. Le ore in più si leggono qui, e restano nelle versioni pubblicate. */
export function FarmaciaSummary({ days, people, assignments, types, settings }: Common) {
  const rows = useMemo(() => summarizeFarmacia(days, people, assignments, types as ShiftType[], settings), [days, people, assignments, types, settings]);
  const name = new Map(people.map((p) => [p.id, who(p)]));
  const maxSp = Math.max(0, ...rows.map((r) => r.splits));
  return (
    <div className="overflow-x-auto" role="region" aria-label="Tabella" tabIndex={0}>
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs muted">
            <th className="py-1.5 pr-2 font-normal">Persona</th><th className="px-2 text-right font-normal">Ore</th><th className="px-2 text-right font-normal">Contratto</th>
            <th className="px-2 text-right font-normal">Ore in più</th><th className="px-2 text-right font-normal">Ore in meno</th>
            <th className="px-2 text-right font-normal">Giorni</th><th className="px-2 text-right font-normal">Spezzati</th>{settings.reperibilita && <th className="px-2 text-right font-normal">Reperibile</th>}<th className="pl-2 text-right font-normal">Domeniche</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.person_id} className="border-b border-line/60 tnum">
              <td className="py-1.5 pr-2 font-medium">{name.get(r.person_id)}</td>
              <td className="px-2 text-right">{fmtHours(r.hours)}</td>
              <td className="px-2 text-right muted">{r.target == null ? "—" : fmtHours(r.target)}</td>
              <td className={clsx("px-2 text-right", r.extra > 0 && "font-semibold text-signal")}>{r.extra > 0 ? `+${fmtHours(r.extra)}` : "—"}</td>
              <td className={clsx("px-2 text-right", r.missing > 0 && "text-signal")}>{r.missing > 0 ? `−${fmtHours(r.missing)}` : "—"}</td>
              <td className="px-2 text-right">{r.days}</td>
              <td className={clsx("px-2 text-right", r.splits === maxSp && maxSp > 0 && "font-semibold")}>{r.splits}</td>
              {settings.reperibilita && <td className="px-2 text-right">{r.onCall}</td>}
              <td className="pl-2 text-right">{r.sundays}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- modifica di una casella ----------

export interface FarmaciaCellValue { blocks: Block[]; onCall: boolean; kind: "turno" | "off" | "ferie" | "" }

const STEPS: number[] = Array.from({ length: 38 }, (_, i) => 5 * 60 + i * 30); // 05:00 … 23:30

function TimeSelect({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const opts = STEPS.includes(value) ? STEPS : [...STEPS, value].sort((a, b) => a - b);
  return (
    <select aria-label={label} className="input h-10 w-24 mono tnum" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {opts.map((m) => <option key={m} value={m}>{fromMin(m)}</option>)}
    </select>
  );
}

export function FarmaciaCellSheet({ open, onClose, title, settings, initial, others, onSave }: {
  open: boolean; onClose: () => void; title: string; settings: FarmaciaSettings; initial: FarmaciaCellValue;
  /** Chi altro è già reperibile quel giorno, per avvisare. */
  others?: string[];
  onSave: (v: FarmaciaCellValue) => void;
}) {
  const [blocks, setBlocks] = useState<Block[]>(initial.blocks);
  const [onCall, setOnCall] = useState(initial.onCall);
  const [kind, setKind] = useState<FarmaciaCellValue["kind"]>(initial.kind);
  const quick = quickPatterns(settings);
  const valid = blocks.every(([s, e]) => e > s) && (blocks.length < 2 || blocks[1][0] >= blocks[0][1]);
  const set = (i: number, k: 0 | 1, v: number) => setBlocks(blocks.map((b, j) => (j === i ? (k === 0 ? [v, Math.max(b[1], v + 30)] : [b[0], v]) as Block : b)));
  const work = blocks.length > 0;
  return (
    <Sheet open={open} onClose={onClose} title={title}
      footer={<>
        <button className="btn mr-auto" onClick={() => { setBlocks([]); setKind(""); setOnCall(false); onSave({ blocks: [], onCall: false, kind: "" }); }}>Svuota</button>
        <button className="btn" onClick={onClose}>Annulla</button>
        <button className="btn btn-primary" disabled={!valid} onClick={() => onSave({ blocks, onCall, kind: work ? "turno" : kind })}>Salva</button>
      </>}>
      <span className="label">Scorciatoie</span>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {quick.map((q) => <button key={q.label} type="button" className="pick" onClick={() => { setBlocks(q.blocks); setKind("turno"); }}>{q.label} <span className="mono text-xs muted">{rangeLabel(q.blocks)}</span></button>)}
        <button type="button" className={clsx("pick", !work && kind === "off" && "pick-on")} onClick={() => { setBlocks([]); setKind("off"); }}>Riposo</button>
        <button type="button" className={clsx("pick", !work && kind === "ferie" && "pick-on")} onClick={() => { setBlocks([]); setKind("ferie"); }}>Ferie</button>
      </div>

      {work && (<>
        <span className="label">Orario</span>
        <div className="mb-3 space-y-2">
          {blocks.map((b, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <TimeSelect label="Dalle" value={b[0]} onChange={(v) => set(i, 0, v)} />
              <span className="muted">alle</span>
              <TimeSelect label="Alle" value={b[1]} onChange={(v) => set(i, 1, v)} />
              <span className="mono text-xs muted tnum">{fmtHours(hoursOf([b]))} h</span>
              {blocks.length > 1 && <button type="button" className="btn btn-ghost h-8 text-xs" onClick={() => setBlocks(blocks.filter((_, j) => j !== i))}>Togli</button>}
            </div>
          ))}
          {blocks.length < 2 && (
            <button type="button" className="btn h-8 text-xs" onClick={() => {
              const last = blocks[blocks.length - 1];
              const s = Math.min(last[1] + 150, 22 * 60);
              setBlocks([...blocks, [s, Math.min(s + 240, 23 * 60 + 30)]]);
            }}>+ Secondo blocco (spezzato)</button>
          )}
        </div>
        <p className={clsx("mb-3 text-sm tnum", !valid && "text-signal")}>
          {valid ? <>Totale del giorno: <span className="font-medium">{fmtHours(hoursOf(blocks))} ore</span></> : "Controlla gli orari: la fine deve venire dopo l'inizio e i due blocchi non si sovrappongono."}
        </p>
      </>)}

      {settings.reperibilita && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={onCall} onChange={(e) => setOnCall(e.target.checked)} /> Reperibile questo giorno
      </label>}
      {settings.reperibilita && onCall && others && others.length > 0 && <p className="mt-1 text-xs text-signal">È già reperibile anche: {others.join(", ")}.</p>}
      <p className="mt-3 text-xs muted">Le ore in più o in meno rispetto al contratto si vedono in fondo al piano, nel resoconto.</p>
    </Sheet>
  );
}

// ---------- proposta ----------

export function FarmaciaProposeSheet({ open, onClose, ctx, current, types, onApply }: {
  open: boolean; onClose: () => void; ctx: FCtx; current: Assignment[]; types: ShiftType[];
  onApply: (cells: FarmaciaCell[]) => void;
}) {
  const [mode, setMode] = useState<"vuote" | "tutto">("vuote");
  const [riposo, setRiposo] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<null | { cells: FarmaciaCell[]; list: Assignment[]; issues: Issue[]; c2: FCtx }>(null);
  const ids = typeIdsOf(types);
  const run = () => {
    setBusy(true); setRes(null);
    setTimeout(() => {
      const c2 = { ...ctx, riposo_ore: riposo ?? ctx.riposo_ore };
      const who = new Set(ctx.people.map((p) => p.id));
      const fixed = mode === "vuote" ? current.filter((a) => who.has(a.person_id)) : [];
      const cells = proposeFarmacia(c2, fixed, types);
      const list = [...fixed, ...cellsToAssignments(cells, ids)];
      setRes({ cells, list, issues: checkFarmacia(c2, list, types), c2 });
      setBusy(false);
    }, 30);
  };
  const errors = res?.issues.filter((i) => i.level === "errore") ?? [];
  const warns = res?.issues.filter((i) => i.level === "avviso") ?? [];
  return (
    <Sheet open={open} onClose={() => { setRes(null); onClose(); }} title="Proponi gli orari" wide
      footer={res ? <><button className="btn" onClick={() => setRes(null)}>Non usarla</button><button className="btn btn-primary" onClick={() => { onApply(res.cells); setRes(null); }}>Usa questa proposta</button></>
        : <><button className="btn" onClick={onClose}>Annulla</button><button className="btn btn-primary" disabled={busy || ctx.people.length === 0} onClick={run}>{busy ? "Sto preparando…" : "Prepara la proposta"}</button></>}>
      {!res ? (
        <>
          <p className="mb-3 text-sm muted">Preparo gli orari di ognuno: prima che la farmacia non resti mai vuota e che ci siano almeno {ctx.settings.min_people} persone (una sola nella pausa pranzo), poi le ore di contratto di ciascuno, né più né meno, poi il riposo tra un giorno e l'altro e gli spezzati divisi in modo uguale. Rispetto ferie, riposi e disponibilità. Assegno anche la reperibilità a giro. Con gli stessi dati la proposta è sempre la stessa; niente è pubblicato finché non premi Pubblica.</p>
          <div className="mb-4 space-y-2">
            {([["vuote", "Tieni gli orari già messi e riempi il resto"], ["tutto", "Rifai tutto il piano da capo"]] as const).map(([v, l]) => (
              <label key={v} className={clsx("flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm", mode === v ? "border-ink" : "border-line")}>
                <input type="radio" checked={mode === v} onChange={() => setMode(v)} /> {l}
              </label>
            ))}
          </div>
          <span className="label">Riposo tra un giorno e l'altro</span>
          <div className="flex flex-wrap gap-1.5">
            {[0, 10, 11, 12].map((h) => (
              <button key={h} type="button" onClick={() => setRiposo(h)} className={clsx("pick", (riposo ?? ctx.riposo_ore) === h && "pick-on")}>{h === 0 ? "Non contare" : `${h} ore`}</button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm">{errors.length === 0 ? "La proposta rispetta tutte le regole." : `${errors.length} ${errors.length === 1 ? "punto da sistemare" : "punti da sistemare"}.`} {warns.length > 0 && `${warns.length} ${warns.length === 1 ? "avviso" : "avvisi"}.`}</p>
          <FarmaciaSummary days={ctx.days} people={ctx.people} assignments={res.list} types={types} settings={ctx.settings} />
          {res.issues.length > 0 && (
            <ul className="list mt-4">
              {res.issues.slice(0, 12).map((i, k) => <li key={k} className={clsx("px-3 py-1.5 text-sm", i.level === "errore" && "text-signal")}>{i.day && <span className="mono mr-2 text-xs muted">{dayShort(i.day)}</span>}{i.text}</li>)}
              {res.issues.length > 12 && <li className="px-3 py-1.5 text-xs muted">…e altri {res.issues.length - 12}.</li>}
            </ul>
          )}
        </>
      )}
    </Sheet>
  );
}
