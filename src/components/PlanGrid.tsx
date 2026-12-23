import { useMemo } from "react";
import clsx from "clsx";
import type { Assignment, Person, Service, ShiftType } from "@/types";
import { dayLong, isWeekend, parseDay, todayRome, weekdayShort } from "@/lib/dates";
import { coverage, coverageByService } from "@/lib/coverage";
import { cellKey } from "@/lib/diff";
import { timeLabel } from "@/lib/shifts";
import { ShiftChip } from "./ui";
import { personName } from "@/lib/people";

interface GridProps {
  days: string[];
  people: Pick<Person, "id" | "first_name" | "last_name">[];
  shiftTypes: ShiftType[];
  services: Service[];
  assignments: Assignment[];
  onCellClick?: (personId: string, day: string) => void;
  onPersonClick?: (personId: string) => void;
  selected?: Set<string>;
  changed?: Set<string>;
  highlightPerson?: string | null;
  showCoverage?: boolean;
  /** caselle con un problema (persona|giorno) e servizi scoperti (giorno|servizio → persone richieste) */
  flagged?: Set<string>;
  need?: Map<string, number>;
  solo?: Set<string>;
}

export function PlanGrid({ days, people, shiftTypes, services, assignments, onCellClick, onPersonClick, selected, changed, highlightPerson, showCoverage = true, flagged, need, solo }: GridProps) {
  const types = useMemo(() => new Map(shiftTypes.map((t) => [t.id, t])), [shiftTypes]);
  const svc = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);
  const cells = useMemo(() => {
    const m = new Map<string, Assignment[]>();
    for (const a of assignments) { const k = cellKey(a.person_id, a.day); m.set(k, [...(m.get(k) ?? []), a]); }
    for (const v of m.values()) v.sort((x, y) => (types.get(x.shift_type_id)?.start_time ?? "").localeCompare(types.get(y.shift_type_id)?.start_time ?? ""));
    return m;
  }, [assignments, types]);
  const cov = useMemo(() => coverage(assignments), [assignments]);
  const covSvc = useMemo(() => coverageByService(assignments), [assignments]);
  const timed = shiftTypes.filter((t) => t.start_time);
  const today = todayRome();
  const usedSvcPairs = useMemo(() => {
    const set = new Set<string>();
    for (const a of assignments) if (a.service_id) set.add(`${a.shift_type_id}|${a.service_id}`);
    return timed.flatMap((t) => services.filter((s) => set.has(`${t.id}|${s.id}`)).map((s) => ({ t, s })));
  }, [assignments, timed, services]);

  const dayHead = (d: string) => (
    <th key={d} scope="col" className={clsx("min-w-[2.6rem] border-b border-l border-line px-0.5 py-1 text-center font-normal",
      isWeekend(d) && "bg-ink/[0.035]", d === today && "text-signal shadow-[inset_0_3px_0_rgb(var(--signal))]")}>
      <div className="text-[10px] uppercase tracking-wide muted">{weekdayShort(d).slice(0, 2)}</div>
      <div className={clsx("mono text-[13px]", d === today && "font-semibold")}>{parseDay(d).getUTCDate()}</div>
    </th>
  );

  return (
    <div className="overflow-x-auto rounded-lg border border-line" role="region" aria-label="Turni" tabIndex={0}>
      <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 min-w-[7.5rem] border-b border-line bg-paper px-2 py-1 text-left text-xs font-medium muted">Persona</th>
            {days.map(dayHead)}
          </tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.id} className={clsx(highlightPerson === p.id && "row-hl")}>
              <th scope="row" className={clsx("sticky left-0 z-10 max-w-[9rem] truncate border-b border-line bg-paper px-2 py-1 text-left text-sm font-normal",
                highlightPerson === p.id && "font-semibold")}>
                {onPersonClick ? <button className="truncate text-left hover:underline" onClick={() => onPersonClick(p.id)}>{personName(p)}</button> : personName(p)}
              </th>
              {days.map((d) => {
                const k = cellKey(p.id, d);
                const list = cells.get(k) ?? [];
                const sts = list.map((a) => types.get(a.shift_type_id)).filter((x): x is ShiftType => !!x);
                const s = list[0]?.service_id ? svc.get(list[0].service_id) : undefined;
                const content = sts.length > 0 ? (
                  <span className="flex flex-col items-center gap-0.5 leading-none">
                    {list.map((a) => { const st = types.get(a.shift_type_id); return st ? (
                      <span key={a.id ?? st.id} className="relative" title={a.extra_turn ? `Terzo turno${a.note ? `: ${a.note}` : ""}` : undefined}>
                        <ShiftChip code={st.code} color={st.color} wide small={sts.length > 1} />
                        {a.extra_turn && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-paper bg-signal" aria-label="Terzo turno" />}
                      </span>
                    ) : null; })}
                    {s && sts.length === 1 && <span className="mt-0.5 max-w-[2.4rem] truncate text-[9px] muted">{s.name}</span>}
                  </span>
                ) : null;
                const st = sts[0];
                return (
                  <td key={d} className={clsx("h-12 border-b border-l border-line p-0 text-center",
                    isWeekend(d) && "bg-ink/[0.035]",
                    flagged?.has(k) && "cell-flag",
                    solo?.has(k) && "cell-solo",
                    selected?.has(k) && "cell-sel",
                    changed?.has(k) && "cell-changed")}>
                    {onCellClick ? (
                      <button className="flex h-full w-full items-center justify-center hover:bg-ink/[0.05]"
                        onClick={() => onCellClick(p.id, d)} aria-label={`${personName(p)}, ${dayLong(d)}: ${st ? sts.map((x) => x.name).join(" e ") : "vuoto"}${list.some((a) => a.extra_turn) ? ", con terzo turno" : ""}`}>
                        <span aria-hidden="true" className="contents">{content}</span>
                      </button>
                    ) : content}
                  </td>
                );
              })}
            </tr>
          ))}
          {showCoverage && timed.length > 0 && (
            <>
              <tr>
                <td colSpan={days.length + 1} className="sticky left-0 bg-ink/[0.035] px-2 pb-1 pt-3 text-xs font-medium muted">{need ? "Persone per servizio (presenti/richieste)" : "Persone per turno"}</td>
              </tr>
              {timed.map((t) => (
                <tr key={t.id}>
                  <th scope="row" className="sticky left-0 z-10 border-b border-line bg-paper px-2 py-1 text-left font-normal">
                    <span className="flex items-center gap-1.5"><ShiftChip code={t.code} color={t.color} small /> <span className="truncate text-xs muted">{t.name}</span></span>
                  </th>
                  {days.map((d) => {
                    const n = cov[d]?.[t.id] ?? 0;
                    const want = need?.get(`${d}|${t.id}`);
                    const short = want !== undefined && n < want;
                    return (
                      <td key={d} className={clsx("border-b border-l border-line text-center text-xs tnum", short ? "cov-short" : n === 0 ? "text-ink/20" : "")}
                        title={want !== undefined ? `${n} su ${want}` : undefined}>
                        {want === 0 && n === 0 ? "·" : want !== undefined ? `${n}/${want}` : n}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {usedSvcPairs.map(({ t, s }) => (
                <tr key={`${t.id}|${s.id}`}>
                  <th scope="row" className="sticky left-0 z-10 border-b border-line bg-paper px-2 py-1 text-left font-normal">
                    <span className="flex items-center gap-1.5"><ShiftChip code={t.code} color={t.color} small /> <span className="truncate text-xs muted">{s.name}</span></span>
                  </th>
                  {days.map((d) => {
                    const n = covSvc[d]?.[`${t.id}|${s.id}`] ?? 0;
                    return <td key={d} className={clsx("border-b border-l border-line text-center text-xs tnum", n === 0 ? "text-ink/20" : "")}>{n}</td>;
                  })}
                </tr>
              ))}
            </>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Vista di un giorno: per ogni turno chi c'è. Comoda sul telefono. */
export function DayView({ day, people, shiftTypes, services, assignments, onPersonClick }: {
  day: string; people: Pick<Person, "id" | "first_name" | "last_name">[]; shiftTypes: ShiftType[]; services: Service[]; assignments: Assignment[];
  onPersonClick?: (personId: string) => void;
}) {
  const names = new Map(people.map((p) => [p.id, personName(p)]));
  const svc = new Map(services.map((s) => [s.id, s.name]));
  const today = assignments.filter((a) => a.day === day);
  const free = people.filter((p) => !today.some((a) => a.person_id === p.id));
  return (
    <div className="space-y-2">
      {shiftTypes.map((t) => {
        const list = today.filter((a) => a.shift_type_id === t.id);
        if (list.length === 0) return null;
        return (
          <div key={t.id} className="card flex gap-3 px-3 py-2.5">
            <ShiftChip code={t.code} color={t.color} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{t.name}</span>
                <span className="text-xs muted tnum">{timeLabel(t)} · {list.length}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                {list.map((a) => (
                  <button key={a.person_id} className="text-left hover:underline" disabled={!onPersonClick} onClick={() => onPersonClick?.(a.person_id)}>
                    {names.get(a.person_id) ?? "?"}{a.service_id && <span className="muted"> · {svc.get(a.service_id)}</span>}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      {free.length > 0 && (
        <p className="px-1 text-xs muted">Senza turno: {free.map((p) => personName(p)).join(", ")}</p>
      )}
    </div>
  );
}
