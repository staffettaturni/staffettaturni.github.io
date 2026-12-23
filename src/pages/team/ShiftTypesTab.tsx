import { useState } from "react";
import ServicesTab from "./ServicesTab";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ShiftType, Team } from "@/types";
import { listServices, listShiftTypes, removeShiftType, saveShiftType } from "@/data/api";
import { dayShort } from "@/lib/dates";
import clsx from "clsx";

const WD = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];
import { hhmm } from "@/lib/time";
import { COLORS } from "@/lib/colors";
import { timeLabel } from "@/lib/shifts";
import { Confirm, Empty, ErrorText, Field, Loading, Sheet, ShiftChip } from "@/components/ui";

const blank: Partial<ShiftType> = { name: "", code: "", color: COLORS[5], start_time: "08:00", end_time: "16:00", start_time2: null, end_time2: null, counts_as_work: true };

export default function ShiftTypesTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const types = useQuery({ queryKey: ["shiftTypes", team.id], queryFn: () => listShiftTypes(team.id) });
  const venues = useQuery({ queryKey: ["services", team.id], queryFn: () => listServices(team.id) });
  const hotel = team.category === "hotel_ristoranti";
  const word = hotel ? "servizio" : "turno";
  const [edit, setEdit] = useState<Partial<ShiftType> | null>(null);
  const [del, setDel] = useState<ShiftType | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["shiftTypes", team.id] });
  const save = useMutation({ mutationFn: () => saveShiftType({ ...edit!, team_id: team.id, name: edit!.name!.trim(), code: edit!.code!.trim().toUpperCase() }), onSuccess: () => { refresh(); setEdit(null); } });
  const remove = useMutation({ mutationFn: (id: string) => removeShiftType(id), onSuccess: () => { refresh(); setDel(null); setEdit(null); } });

  if (types.isLoading) return <Loading />;
  const vname = new Map((venues.data ?? []).map((v) => [v.id, v.name]));
  const list = [...(types.data ?? [])].sort((a, b) => (vname.get(a.service_id ?? "") ?? "~").localeCompare(vname.get(b.service_id ?? "") ?? "~") || (a.start_time ?? "").localeCompare(b.start_time ?? ""));
  const hasTime = !!edit?.start_time;
  const split = !!edit?.start_time2;
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button className="btn btn-primary" onClick={() => setEdit({ ...blank, ...(hotel ? { start_time: "12:00", end_time: "15:00", min_staff: 1 } : {}), sort_order: list.length + 1 })}>Nuovo {word}</button>
      </div>
      <ErrorText error={types.error} />
      {hotel && <p className="mb-3 text-sm muted">Ogni servizio di ogni ristorante (es. Pranzo Sicania) con orario, persone che servono e, se apre solo per un periodo, le date.</p>}
      {list.length === 0 ? <Empty>Nessun {word}.</Empty> : (
        <ul className="list">
          {list.map((t) => (
            <li key={t.id}>
              <button className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-ink/[0.04]" onClick={() => setEdit(t)}>
                <ShiftChip code={t.code} color={t.color} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t.name}</span>
                  <span className="block text-xs muted tnum">
                    {t.service_id && vname.get(t.service_id) && <>{vname.get(t.service_id)} · </>}
                    {timeLabel(t) || "Senza orario"}{!t.counts_as_work && " · non conta come lavoro"}
                    {t.min_staff != null && ` · ${t.min_staff} ${t.min_staff === 1 ? "persona" : "persone"}`}
                    {(t.active_from || t.active_to) && ` · aperto ${t.active_from ? `dal ${dayShort(t.active_from)}` : ""}${t.active_to ? ` al ${dayShort(t.active_to)}` : ""}`}
                    {(t.closed_weekdays ?? []).length > 0 && ` · chiuso ${[...t.closed_weekdays!].sort().map((w) => WD[w - 1]).join(", ")}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Modifica ${word}` : `Nuovo ${word}`}
        footer={<>
          {edit?.id && <button className="btn btn-danger mr-auto" onClick={() => setDel(edit as ShiftType)}>Togli</button>}
          <button className="btn" onClick={() => setEdit(null)}>Annulla</button>
          <button className="btn btn-primary" disabled={!edit?.name?.trim() || !edit?.code?.trim() || save.isPending} onClick={() => save.mutate()}>Salva</button>
        </>}>
        {edit && <>
          <div className="grid grid-cols-[1fr_5rem] gap-3">
            <Field label="Nome"><input className="input" maxLength={40} value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder={hotel ? "Pranzo Sicania" : "Mattina"} /></Field>
            <Field label="Sigla"><input className="input uppercase" maxLength={3} value={edit.code ?? ""} onChange={(e) => setEdit({ ...edit, code: e.target.value })} placeholder={hotel ? "PS" : "M"} /></Field>
          </div>
          {(venues.data ?? []).length > 0 && (
            <Field label={hotel ? "Ristorante" : "Reparto"}>
              <select className="input" value={edit.service_id ?? ""} onChange={(e) => setEdit({ ...edit, service_id: e.target.value || null })}>
                <option value="">Nessuno</option>{(venues.data ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </Field>
          )}
          <span className="label">Colore</span>
          <div className="mb-3 flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button key={c} type="button" onClick={() => setEdit({ ...edit, color: c })} aria-label={c}
                className={`h-7 w-7 rounded-md border-2 ${edit.color === c ? "border-ink" : "border-transparent"}`} style={{ backgroundColor: c }} />
            ))}
          </div>
          <label className="mb-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={hasTime} onChange={(e) => setEdit({ ...edit, start_time: e.target.checked ? "08:00" : null, end_time: e.target.checked ? "16:00" : null, start_time2: null, end_time2: null })} />
            Ha un orario (togli la spunta per Riposo, Ferie, Smonto)
          </label>
          {hasTime && <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Inizio"><input type="time" className="input" value={hhmm(edit.start_time ?? null)} onChange={(e) => setEdit({ ...edit, start_time: e.target.value })} /></Field>
              <Field label="Fine" hint="Se è prima dell'inizio, finisce il giorno dopo."><input type="time" className="input" value={hhmm(edit.end_time ?? null)} onChange={(e) => setEdit({ ...edit, end_time: e.target.value })} /></Field>
            </div>
            <label className="mb-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={split} onChange={(e) => setEdit({ ...edit, start_time2: e.target.checked ? "19:00" : null, end_time2: e.target.checked ? "23:00" : null })} />
              Turno spezzato (seconda parte)
            </label>
            {split && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Inizio seconda parte"><input type="time" className="input" value={hhmm(edit.start_time2 ?? null)} onChange={(e) => setEdit({ ...edit, start_time2: e.target.value })} /></Field>
                <Field label="Fine seconda parte"><input type="time" className="input" value={hhmm(edit.end_time2 ?? null)} onChange={(e) => setEdit({ ...edit, end_time2: e.target.value })} /></Field>
              </div>
            )}
            <label className="mb-3 flex cursor-pointer gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={edit.counts_as_work ?? true} onChange={(e) => setEdit({ ...edit, counts_as_work: e.target.checked })} />
              <span><span className="block font-medium">È un turno di lavoro</span>
                <span className="block muted">Lascia la spunta per i turni veri. Toglila per caselle come Riposo, Ferie, Malattia o reperibilità: restano scritte nel piano ma non contano come ore, non coprono il servizio e il giorno vale come libero.</span></span>
            </label>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Persone minime" hint="Vuoto: nessun minimo">
                <input type="number" min={0} max={50} className="input" value={edit.min_staff ?? ""} onChange={(e) => setEdit({ ...edit, min_staff: e.target.value === "" ? null : Number(e.target.value) })} />
              </Field>
              <Field label="Aperto dal" hint="Vuoto: sempre"><input type="date" className="input" value={edit.active_from ?? ""} onChange={(e) => setEdit({ ...edit, active_from: e.target.value || null })} /></Field>
              <Field label="Fino al"><input type="date" className="input" value={edit.active_to ?? ""} min={edit.active_from ?? undefined} onChange={(e) => setEdit({ ...edit, active_to: e.target.value || null })} /></Field>
            </div>
            <span className="label">Giorni di chiusura settimanale</span>
            <div className="mb-1 flex flex-wrap gap-1.5">
              {WD.map((w, i) => {
                const on = (edit.closed_weekdays ?? []).includes(i + 1);
                return (
                  <button key={w} type="button" className={clsx("pick w-12 justify-center", on && "pick-on")}
                    onClick={() => setEdit({ ...edit, closed_weekdays: on ? (edit.closed_weekdays ?? []).filter((x) => x !== i + 1) : [...(edit.closed_weekdays ?? []), i + 1] })}>{w}</button>
                );
              })}
            </div>
            <p className="mb-3 text-xs muted">Nei giorni segnati il servizio è chiuso: non serve nessuno e la proposta non ci mette persone.</p>
          </>}
          <ErrorText error={save.error} />
        </>}
      </Sheet>
      <Confirm open={!!del} onClose={() => setDel(null)} title={`Togliere il ${word}?`} confirmLabel="Togli" danger
        text="Non si potrà più usare nei piani. Le caselle già assegnate e i piani pubblicati restano." onConfirm={() => del && remove.mutate(del.id)} />
      <details className="mt-10 border-t border-line pt-4" open={hotel || (venues.data ?? []).length > 1}>
        <summary className="h2 cursor-pointer select-none">{hotel ? "Ristoranti" : "Reparti"} <span className="text-sm font-normal muted">({(venues.data ?? []).length}{hotel ? "" : ", facoltativi"})</span></summary>
        <div className="mt-3"><ServicesTab team={team} /></div>
      </details>
    </div>
  );
}
