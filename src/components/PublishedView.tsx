import { useMemo, useState } from "react";
import type { Snapshot } from "@/types";
import { dayLong, dayShort, eachDay, todayRome } from "@/lib/dates";
import { buildIcs } from "@/lib/ics";
import { formatHours, timeLabel, totals } from "@/lib/shifts";
import { diffCells } from "@/lib/diff";
import { DayView, PlanGrid } from "./PlanGrid";
import { personName } from "@/lib/people";
import { ShiftChip, Tabs } from "./ui";
import { download, slug } from "./download";
import { SummaryTable } from "./SummaryTable";
import { rulesFor, type Ctx } from "@/lib/rules";
import { FarmaciaDay, FarmaciaSummary, FarmaciaWeek } from "./FarmaciaViews";
import { dayInfoMap, farmaciaSettings, fmtHours, rangeLabel } from "@/lib/farmacia";

type Mode = "persona" | "giorno" | "griglia";

/** Piano pubblicato in sola lettura: per i membri e per chi apre un link. */
export function PublishedView({ snap, previous, me }: { snap: Snapshot; previous?: Snapshot | null; me?: string | null }) {
  const days = useMemo(() => eachDay(snap.plan.start_date, snap.plan.end_date), [snap]);
  const today = todayRome();
  const [person, setPerson] = useState<string | null>(me ?? null);
  const [mode, setMode] = useState<Mode>(me ? "persona" : window.innerWidth >= 768 ? "griglia" : "giorno");
  const [day, setDay] = useState(days.includes(today) ? today : days[0]);
  const changed = useMemo(() => (previous ? diffCells(previous.assignments, snap.assignments) : undefined), [previous, snap]);
  const types = useMemo(() => new Map(snap.shift_types.map((t) => [t.id, t])), [snap]);
  const svc = useMemo(() => new Map(snap.services.map((s) => [s.id, s.name])), [snap]);
  const tot = useMemo(() => totals(snap.assignments, snap.shift_types), [snap]);

  const summaryCtx: Ctx = useMemo(() => ({
    days, slots: snap.shift_types, requests: [], rules: rulesFor(snap.category ?? "hotel_ristoranti", snap.rules),
    people: snap.people.map((p) => ({ ...p, team_id: snap.team.id })),
  }), [snap, days]);
  const farm = snap.category === "farmacia";
  const fset = useMemo(() => farmaciaSettings(snap.pharmacy), [snap]);
  const finfo = useMemo(() => dayInfoMap(snap.assignments, snap.shift_types), [snap]);
  const mine = person ? snap.assignments.filter((a) => a.person_id === person) : [];
  const personObj = snap.people.find((p) => p.id === person);

  function ics() {
    if (!personObj) return;
    const text = buildIcs({
      calendarName: `${snap.team.name} · ${personName(personObj)}`, planId: snap.plan.id, teamName: snap.team.name,
      assignments: mine, shiftTypes: snap.shift_types, serviceNames: Object.fromEntries(svc),
    });
    download(`turni-${slug(personName(personObj))}-${snap.plan.start_date}.ics`, text, "text/calendar;charset=utf-8");
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="min-w-[12rem] flex-1">
          <label className="label" htmlFor="persona">Persona</label>
          <select id="persona" className="input" value={person ?? ""} onChange={(e) => { setPerson(e.target.value || null); if (e.target.value) setMode("persona"); }}>
            <option value="">Tutto il team</option>
            {snap.people.map((p) => <option key={p.id} value={p.id}>{personName(p)}{p.id === me ? " (tu)" : ""}</option>)}
          </select>
        </div>
        {personObj && (
          <button className="btn" onClick={ics}>Aggiungi al calendario</button>
        )}
      </div>

      {snap.note && <p className="mb-3 rounded-md border border-line px-3 py-2 text-sm"><span className="font-medium">Nota del planner:</span> {snap.note}</p>}
      <Tabs<Mode> value={mode} onChange={setMode} items={[
        ...(person ? [{ value: "persona" as Mode, label: "Turni della persona" }] : []),
        { value: "giorno", label: "Giorno" },
        { value: "griglia", label: "Griglia" },
      ]} />

      {mode === "persona" && personObj && (
        <div>
          {farm && (
            <p className="mb-3 text-sm muted tnum">
              {fmtHours(days.reduce((n, d) => n + (finfo.get(`${personObj.id}|${d}`)?.hours ?? 0), 0))} ore nel periodo
              {personObj.weekly_hours != null && ` · contratto ${fmtHours(personObj.weekly_hours)} ore a settimana`}
            </p>
          )}
          {!farm && tot[personObj.id] && (
            <p className="mb-3 text-sm muted tnum">
              {formatHours(tot[personObj.id].hours)} ore · {tot[personObj.id].nights} notti nel periodo
            </p>
          )}
          <ul className="list">
            {days.map((d) => {
              const list = mine.filter((x) => x.day === d).map((a) => ({ a, st: types.get(a.shift_type_id) }))
                .filter((x) => x.st).sort((x, y) => (x.st!.start_time ?? "").localeCompare(y.st!.start_time ?? ""));
              return (
                <li key={d} className={`flex items-start gap-3 px-3 py-2 ${d === today ? "row-hl" : ""} ${changed?.has(`${personObj.id}|${d}`) ? "border-l-[3px] border-l-signal" : ""}`}>
                  <span className="w-24 shrink-0 pt-1 text-sm capitalize">{dayLong(d).split(" ").slice(0, 2).join(" ")}</span>
                  {farm ? (() => {
                    const x = finfo.get(`${personObj.id}|${d}`);
                    return x && (x.blocks.length > 0 || x.onCall || x.off || x.ferie) ? (
                      <span className="min-w-0 flex-1 text-sm">
                        {x.blocks.length > 0 ? <><span className="mono tnum">{rangeLabel(x.blocks)}</span> <span className="muted tnum">· {fmtHours(x.hours)} h</span></> : <span className="muted">{x.ferie ? "ferie" : x.off ? "riposo" : ""}</span>}
                        {x.onCall && <span className="ml-2 rounded-sm bg-[#7b4b94] px-1 text-[10px] font-medium text-white">reperibile</span>}
                      </span>
                    ) : <span className="pt-1 text-sm muted">—</span>;
                  })() : list.length > 0 ? (
                    <span className="min-w-0 flex-1 space-y-1">
                      {list.map(({ a, st }) => (
                        <span key={st!.id} className="flex items-center gap-3">
                          <ShiftChip code={st!.code} color={st!.color} />
                          <span className="min-w-0 flex-1 truncate text-sm">{st!.name}{a.service_id && <span className="muted"> · {svc.get(a.service_id)}</span>}</span>
                          <span className="text-xs muted tnum">{timeLabel(st!)}</span>
                        </span>
                      ))}
                    </span>
                  ) : <span className="pt-1 text-sm muted">—</span>}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs muted">
            «Aggiungi al calendario» scarica un file da aprire con Google Calendar o con il calendario del telefono. Se il piano cambia,
            riscaricalo: i turni già importati si aggiornano; quelli tolti vanno cancellati a mano.
          </p>
        </div>
      )}

      {mode === "giorno" && (
        <div>
          <div className="mb-3 flex gap-1 overflow-x-auto pb-1">
            {days.map((d) => (
              <button key={d} onClick={() => setDay(d)}
                className={`pick shrink-0 px-2.5 py-1 text-xs mono ${d === day ? "pick-on" : ""}`}>
                {dayShort(d)}
              </button>
            ))}
          </div>
          <h3 className="mb-2 text-sm font-medium capitalize">{dayLong(day)}</h3>
          {farm ? <FarmaciaDay day={day} people={snap.people} assignments={snap.assignments} types={snap.shift_types} settings={fset} onPersonClick={(id) => { setPerson(id); setMode("persona"); }} /> :
          <DayView day={day} people={snap.people} shiftTypes={snap.shift_types} services={snap.services} assignments={snap.assignments}
            onPersonClick={(id) => { setPerson(id); setMode("persona"); }} />}
        </div>
      )}

      {mode === "griglia" && farm && (
        <FarmaciaWeek days={days} people={snap.people} assignments={snap.assignments} types={snap.shift_types} settings={fset} changed={changed} highlightPerson={person} />
      )}
      {mode === "griglia" && !farm && (
        <PlanGrid days={days} people={snap.people} shiftTypes={snap.shift_types} services={snap.services} assignments={snap.assignments}
          changed={changed} highlightPerson={person} onPersonClick={(id) => { setPerson(id); setMode("persona"); }} />
      )}

      {changed && changed.size > 0 && (
        <p className="mt-3 text-xs muted"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-signal align-middle" /> cambiato rispetto alla versione {snap.plan.version - 1}</p>
      )}
      {!farm && <Legend snap={snap} />}
      <section className="mt-6">
        <h3 className="mb-2 text-sm font-medium">Resoconto di ognuno nel periodo</h3>
        {farm ? (
          <><FarmaciaSummary days={days} people={snap.people} assignments={snap.assignments} types={snap.shift_types} settings={fset} />
          <p className="mt-2 text-xs muted">Le ore in più e in meno sono rispetto alle ore di contratto della settimana.</p></>
        ) : (<>
        <SummaryTable ctx={summaryCtx} assignments={snap.assignments} />
        <p className="mt-2 text-xs muted">Il weekend conta una volta se si lavora sabato o domenica. I festivi sono quelli nazionali. In grassetto chi ne ha di più.</p></>)}
      </section>
    </div>
  );
}

export function Legend({ snap }: { snap: Pick<Snapshot, "shift_types"> }) {
  return (
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5">
      {snap.shift_types.map((t) => (
        <span key={t.id} className="flex items-center gap-1.5 text-xs muted">
          <ShiftChip code={t.code} color={t.color} small /> {t.name} {timeLabel(t) && <span className="tnum">{timeLabel(t)}</span>}
        </span>
      ))}
    </div>
  );
}
