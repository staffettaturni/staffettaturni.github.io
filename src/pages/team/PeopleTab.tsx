import { useState } from "react";
import MembersTab from "./MembersTab";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import type { Availability, Person, Team } from "@/types";
import { linkMeToPerson, listPeople, listServices, listShiftTypes, removePerson, savePerson } from "@/data/api";
import { timeLabel } from "@/lib/shifts";

const WEEKDAYS = ["", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
const PARTS: { v: Availability["part"]; label: string }[] = [
  { v: "mattina", label: "solo mattina" }, { v: "pomeriggio", label: "solo pomeriggio" }, { v: "nessuna", label: "non lavora" },
];
import { useSession } from "@/session";
import { personName } from "@/lib/people";
import { Confirm, Empty, ErrorText, Field, Loading, Sheet } from "@/components/ui";

export default function PeopleTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const { session } = useSession();
  const people = useQuery({ queryKey: ["people", team.id], queryFn: () => listPeople(team.id) });
  const slots = useQuery({ queryKey: ["shiftTypes", team.id], queryFn: () => listShiftTypes(team.id) });
  const venues = useQuery({ queryKey: ["services", team.id], queryFn: () => listServices(team.id) });
  const hotel = team.category === "hotel_ristoranti";
  const farm = team.category === "farmacia";
  const [newAv, setNewAv] = useState<Availability>({ weekday: 1, part: "mattina", until: null, note: "" });
  const [edit, setEdit] = useState<Partial<Person> | null>(null);
  const [del, setDel] = useState<Person | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["people", team.id] }); qc.invalidateQueries({ queryKey: ["teams"] }); };
  const save = useMutation({ mutationFn: () => savePerson({ ...edit!, team_id: team.id, first_name: edit!.first_name!.trim() }), onSuccess: () => { refresh(); setEdit(null); } });
  const remove = useMutation({ mutationFn: (id: string) => removePerson(id), onSuccess: () => { refresh(); setDel(null); } });
  const me = useMutation({ mutationFn: (id: string) => linkMeToPerson(id), onSuccess: refresh });

  if (people.isLoading) return <Loading />;
  const list = people.data ?? [];
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm muted">{list.length} {list.length === 1 ? "persona" : "persone"}</p>
        <button className="btn btn-primary" onClick={() => setEdit({ first_name: "", sort_order: list.length, contract: hotel ? "full" : null, excluded_shift_types: [], availability: [] })}>Aggiungi</button>
      </div>
      <ErrorText error={people.error ?? me.error} />
      {list.length === 0 ? <Empty>Aggiungi le persone del team. Basta il nome: account e contatti sono facoltativi.</Empty> : (
        <ul className="list">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
              <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(p)}>
                <span className="block truncate font-medium">{personName(p)}</span>
                <span className="block truncate text-xs muted">
                  {p.is_responsible && "Responsabile · "}
                  {p.contract === "full" ? "Full time · " : p.contract === "part" ? "Part time · " : ""}
                  {farm && p.weekly_hours != null && `${String(p.weekly_hours).replace(".", ",")} ore a settimana · `}
                  {(p.excluded_shift_types?.length ?? 0) > 0 && `non fa ${p.excluded_shift_types!.length} ${p.excluded_shift_types!.length === 1 ? "servizio" : "servizi"} · `}
                  {(p.availability?.length ?? 0) > 0 && `${p.availability!.map((a) => `${WEEKDAYS[a.weekday].slice(0, 3).toLowerCase()} ${a.part === "nessuna" ? "no" : a.part}`).join(", ")} · `}
                  {p.user_id === session?.user.id ? "Sei tu" : p.user_id ? "Ha l'app" : "Senza account"}
                </span>
              </button>
              {!p.user_id && !list.some((x) => x.user_id === session?.user.id) && (
                <button className="btn btn-ghost text-xs" onClick={() => me.mutate(p.id)} title="Collega questa persona al tuo account">Sono io</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Modifica persona" : "Nuova persona"}
        footer={<>
          {edit?.id && <button className="btn btn-danger mr-auto" onClick={() => setDel(edit as Person)}>Togli</button>}
          <button className="btn" onClick={() => setEdit(null)}>Annulla</button>
          <button className="btn btn-primary" disabled={!edit?.first_name?.trim() || save.isPending} onClick={() => save.mutate()}>Salva</button>
        </>}>
        {edit && <>
          <Field label="Nome"><input className="input" maxLength={60} value={edit.first_name ?? ""} onChange={(e) => setEdit({ ...edit, first_name: e.target.value })} autoFocus /></Field>
          <Field label="Cognome (facoltativo)"><input className="input" maxLength={60} value={edit.last_name ?? ""} onChange={(e) => setEdit({ ...edit, last_name: e.target.value })} /></Field>
          {farm && (
            <Field label="Ore di contratto a settimana" hint="Il piano le confronta con le ore messe: in rosso se mancano o avanzano. 0 = non entra nella proposta.">
              <input type="number" min={0} max={80} step={0.5} className="input w-32" value={edit.weekly_hours ?? ""} onChange={(e) => setEdit({ ...edit, weekly_hours: e.target.value === "" ? null : Number(e.target.value) })} />
            </Field>
          )}
          {!farm && <><span className="label">Contratto</span>
          <div className="mb-3 flex gap-1.5">
            {([["full", "Full time"], ["part", "Part time"], [null, "Non indicato"]] as const).map(([v, l]) => (
              <button key={l} type="button" onClick={() => setEdit({ ...edit, contract: v })} className={clsx("pick", (edit.contract ?? null) === v && "pick-on")}>{l}</button>
            ))}
          </div>
          <label className="mb-4 flex cursor-pointer gap-3 rounded-lg border border-line px-3 py-3">
            <input type="checkbox" className="mt-1" checked={!!edit.is_responsible} onChange={(e) => setEdit({ ...edit, is_responsible: e.target.checked })} />
            <span><span className="block font-medium">Responsabile</span><span className="block text-sm muted">La proposta gli dà solo turni continuati, mai spezzati. Se serve uno spezzato lo metti tu a mano.</span></span>
          </label></>}

          {(slots.data ?? []).filter((t) => t.counts_as_work && t.start_time).length > 0 && (<>
            <span className="label">{hotel ? "Servizi che può fare" : "Turni che può fare"}</span>
            <div className="mb-3 grid grid-cols-1 gap-1 rounded-md border border-line p-2 sm:grid-cols-2">
              {(slots.data ?? []).filter((t) => t.counts_as_work && t.start_time).map((t) => {
                const off = (edit.excluded_shift_types ?? []).includes(t.id);
                const v = (venues.data ?? []).find((x) => x.id === t.service_id)?.name;
                return (
                  <label key={t.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={!off} onChange={(e) => {
                      const cur = edit.excluded_shift_types ?? [];
                      setEdit({ ...edit, excluded_shift_types: e.target.checked ? cur.filter((x) => x !== t.id) : [...cur, t.id] });
                    }} />
                    <span className={clsx(off && "line-through muted")}>{t.name}{v && !t.name.includes(v) ? ` · ${v}` : ""} <span className="text-xs muted tnum">{timeLabel(t)}</span></span>
                  </label>
                );
              })}
            </div>
          </>)}

          <span className="label">Disponibilità fissa</span>
          <p className="mb-2 text-xs muted">Impegni che si ripetono ogni settimana (es. il lunedì solo di mattina). Valgono in tutti i piani: la proposta li rispetta e il controllo li segnala.</p>
          {(edit.availability ?? []).length > 0 && (
            <ul className="list mb-2">
              {(edit.availability ?? []).map((a, i) => (
                <li key={i} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="flex-1">{WEEKDAYS[a.weekday]}: {PARTS.find((x) => x.v === a.part)?.label}{a.until && <span className="muted"> · fino al {a.until.split("-").reverse().join("/")}</span>}{a.note && <span className="muted"> · {a.note}</span>}</span>
                  <button type="button" className="btn btn-ghost h-8 text-xs" onClick={() => setEdit({ ...edit, availability: (edit.availability ?? []).filter((_, k) => k !== i) })}>Togli</button>
                </li>
              ))}
            </ul>
          )}
          <div className="mb-3 grid grid-cols-2 gap-2 rounded-md border border-dashed border-line p-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <select aria-label="Giorno della settimana" className="input" value={newAv.weekday} onChange={(e) => setNewAv({ ...newAv, weekday: Number(e.target.value) })}>
              {WEEKDAYS.slice(1).map((w, i) => <option key={w} value={i + 1}>{w}</option>)}
            </select>
            <select aria-label="Quando lavora" className="input" value={newAv.part} onChange={(e) => setNewAv({ ...newAv, part: e.target.value as Availability["part"] })}>
              {PARTS.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}
            </select>
            <input aria-label="Motivo" maxLength={80} className="input" placeholder="Motivo (facoltativo)" value={newAv.note ?? ""} onChange={(e) => setNewAv({ ...newAv, note: e.target.value })} />
            <button type="button" className="btn" onClick={() => setEdit({ ...edit, availability: [...(edit.availability ?? []), { ...newAv, note: newAv.note || null }] })}>Aggiungi</button>
            <label className="col-span-2 flex items-center gap-2 text-xs muted sm:col-span-4">
              Fino al (facoltativo) <input type="date" className="input h-8 w-auto" value={newAv.until ?? ""} onChange={(e) => setNewAv({ ...newAv, until: e.target.value || null })} />
            </label>
          </div>

          <Field label="Contatto (facoltativo)" hint="Mail o telefono: lo vedono solo i planner."><input className="input" maxLength={200} value={edit.contact ?? ""} onChange={(e) => setEdit({ ...edit, contact: e.target.value })} /></Field>
          <Field label="Posizione nell'elenco"><input type="number" className="input" value={edit.sort_order ?? 0} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) })} /></Field>
          <ErrorText error={save.error} />
        </>}
      </Sheet>
      <Confirm open={!!del} onClose={() => setDel(null)} title="Togliere la persona?" confirmLabel="Togli" danger
        text={<>Non comparirà più nei nuovi piani. I piani già pubblicati restano come sono.</>}
        onConfirm={() => del && remove.mutate(del.id)} />
      <div className="mt-10 border-t border-line pt-6"><MembersTab team={team} /></div>
    </div>
  );
}
