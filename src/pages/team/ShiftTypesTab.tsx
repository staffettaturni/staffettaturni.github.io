import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import type { ShiftType, Team } from "@/types";
import { listShiftTypes, removeShiftType, saveShiftType } from "@/data/api";
import { hhmm } from "@/lib/time";
import { COLORS } from "@/lib/colors";
import { timeLabel } from "@/lib/shifts";
import { Confirm, Empty, ErrorText, Field, Loading, Sheet, ShiftChip } from "@/components/ui";

const blank: Partial<ShiftType> = { name: "", code: "", color: COLORS[5], start_time: "08:00", end_time: "16:00", start_time2: null, end_time2: null, counts_as_work: true };

export default function ShiftTypesTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const types = useQuery({ queryKey: ["shiftTypes", team.id], queryFn: () => listShiftTypes(team.id) });
  const [edit, setEdit] = useState<Partial<ShiftType> | null>(null);
  const [del, setDel] = useState<ShiftType | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["shiftTypes", team.id] });
  const save = useMutation({ mutationFn: () => saveShiftType({ ...edit!, team_id: team.id, name: edit!.name!.trim(), code: edit!.code!.trim().toUpperCase() }), onSuccess: () => { refresh(); setEdit(null); } });
  const remove = useMutation({ mutationFn: (id: string) => removeShiftType(id), onSuccess: () => { refresh(); setDel(null); setEdit(null); } });

  if (types.isLoading) return <Loading />;
  const list = types.data ?? [];
  const hasTime = !!edit?.start_time;
  const split = !!edit?.start_time2;
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button className="btn btn-primary" onClick={() => setEdit({ ...blank, sort_order: list.length + 1 })}><Plus size={16} /> Nuovo turno</button>
      </div>
      <ErrorText error={types.error} />
      {list.length === 0 ? <Empty>Nessun turno.</Empty> : (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {list.map((t) => (
            <li key={t.id}>
              <button className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900" onClick={() => setEdit(t)}>
                <ShiftChip code={t.code} color={t.color} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t.name}</span>
                  <span className="block text-xs muted tnum">{timeLabel(t) || "Senza orario"}{!t.counts_as_work && " · non conta come lavoro"}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Modifica turno" : "Nuovo turno"}
        footer={<>
          {edit?.id && <button className="btn btn-danger mr-auto" onClick={() => setDel(edit as ShiftType)}>Togli</button>}
          <button className="btn" onClick={() => setEdit(null)}>Annulla</button>
          <button className="btn btn-primary" disabled={!edit?.name?.trim() || !edit?.code?.trim() || save.isPending} onClick={() => save.mutate()}>Salva</button>
        </>}>
        {edit && <>
          <div className="grid grid-cols-[1fr_5rem] gap-3">
            <Field label="Nome"><input className="input" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Mattina" /></Field>
            <Field label="Sigla"><input className="input uppercase" maxLength={3} value={edit.code ?? ""} onChange={(e) => setEdit({ ...edit, code: e.target.value })} placeholder="M" /></Field>
          </div>
          <span className="label">Colore</span>
          <div className="mb-3 flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button key={c} type="button" onClick={() => setEdit({ ...edit, color: c })} aria-label={c}
                className={`h-7 w-7 rounded-md border-2 ${edit.color === c ? "border-zinc-900 dark:border-zinc-100" : "border-transparent"}`} style={{ backgroundColor: c }} />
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
            <label className="mb-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={edit.counts_as_work ?? true} onChange={(e) => setEdit({ ...edit, counts_as_work: e.target.checked })} />
              Conta nelle ore lavorate (togli per la reperibilità)
            </label>
          </>}
          <ErrorText error={save.error} />
        </>}
      </Sheet>
      <Confirm open={!!del} onClose={() => setDel(null)} title="Togliere il turno?" confirmLabel="Togli" danger
        text="Non si potrà più usare nei piani. Le caselle già assegnate e i piani pubblicati restano." onConfirm={() => del && remove.mutate(del.id)} />
    </div>
  );
}
