import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { Assignment, Plan } from "@/types";
import { saveRequest, setCells } from "@/data/api";
import type { Single } from "@/lib/rules";
import { dayLong } from "@/lib/dates";
import { personName } from "@/lib/people";
import { ErrorText, Sheet, ShiftChip } from "@/components/ui";

/** Chi ha un turno solo: si sceglie dove aggiungerlo, e la scelta resta scritta nelle Esigenze. */
export function SinglesSheet({ open, onClose, plan, singles, people, assignments, onSaved }: {
  open: boolean; onClose: () => void; plan: Plan; singles: Single[];
  people: { id: string; first_name: string; last_name: string | null }[]; assignments: Assignment[];
  onSaved: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState("");
  const name = new Map(people.map((p) => [p.id, personName(p)]));
  const place = useMutation({
    mutationFn: async ({ s, slot }: { s: Single; slot: string }) => {
      const o = s.options.find((x) => x.slot.id === slot)!;
      // se il servizio è già scoperto basta mettere la persona; altrimenti serve una persona in più
      if (!o.uncovered) {
        await saveRequest(plan, { kind: "extra", person_id: null, shift_type_id: slot, day: s.day, day_to: null, extra: 1, note: `rinforzo: ${name.get(s.person_id)}` });
      }
      const current = assignments.filter((a) => a.person_id === s.person_id && a.day === s.day);
      await setCells(plan, [{ person_id: s.person_id, day: s.day, shift_type_ids: [...current.map((a) => a.shift_type_id), slot] }], assignments);
    },
    onSettled: async () => { await onSaved(); setBusy(""); },
  });
  const days = [...new Set(singles.map((s) => s.day))];
  return (
    <Sheet open={open} onClose={onClose} title="Chi ha un turno solo" wide
      footer={<button className="btn btn-primary" onClick={onClose}>Ho finito</button>}>
      {singles.length === 0 ? <p className="note">Tutte le full time hanno il massimo dei turni nei giorni di lavoro.</p> : (
        <>
          <p className="mb-3 text-sm muted">Fanno un turno solo perché i posti da coprire sono già pieni. Se vuoi rinforzare un servizio scegli quale: aggiungo il turno e lo scrivo tra le Esigenze dell'hotel. Puoi anche lasciare com'è.</p>
          <ErrorText error={place.error} />
          {days.map((d) => (
            <div key={d} className="mb-3">
              <h4 className="mb-1 text-xs font-medium capitalize muted">{dayLong(d)}</h4>
              <ul className="list">
                {singles.filter((s) => s.day === d).map((s) => {
                  const k = `${s.person_id}|${d}`;
                  return (
                    <li key={k} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className="min-w-[6rem] flex-1 text-sm font-medium">{name.get(s.person_id)}</span>
                      {s.has.map((h) => <ShiftChip key={h.id} code={h.code} color={h.color} small />)}
                      {s.options.length === 0 ? <span className="w-full text-xs muted sm:w-56">Nessun altro servizio compatibile quel giorno</span> : (
                        <select aria-label={`Dove mettere ${name.get(s.person_id)}`} className="input h-9 w-full text-sm sm:w-56" value="" disabled={busy !== ""}
                          onChange={(e) => { setBusy(k); place.mutate({ s, slot: e.target.value }); }}>
                          <option value="">{busy === k ? "Salvataggio…" : "Dove la metto?"}</option>
                          {s.options.map((o) => <option key={o.slot.id} value={o.slot.id}>{o.slot.name}{o.uncovered ? " (scoperto)" : ""}{o.split ? " (spezzato)" : ""}</option>)}
                        </select>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </>
      )}
    </Sheet>
  );
}
