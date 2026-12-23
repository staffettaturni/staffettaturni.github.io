import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Service, Team } from "@/types";
import { listServices, removeService, saveService } from "@/data/api";
import { Confirm, Empty, ErrorText, Field, Loading, Sheet } from "@/components/ui";

export default function ServicesTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const services = useQuery({ queryKey: ["services", team.id], queryFn: () => listServices(team.id) });
  const [edit, setEdit] = useState<Partial<Service> | null>(null);
  const [del, setDel] = useState<Service | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["services", team.id] });
  const save = useMutation({ mutationFn: () => saveService({ ...edit!, team_id: team.id, name: edit!.name!.trim() }), onSuccess: () => { refresh(); setEdit(null); } });
  const remove = useMutation({ mutationFn: (id: string) => removeService(id), onSuccess: () => { refresh(); setDel(null); setEdit(null); } });

  const hotel = team.category === "hotel_ristoranti";
  const word = hotel ? "ristorante" : "reparto";
  if (services.isLoading) return <Loading />;
  const list = services.data ?? [];
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm muted">{hotel ? "I ristoranti dell'hotel. I loro servizi (colazione, pranzo, cena) si creano nella scheda «Servizi»." : "Facoltativi: locali, reparti o postazioni da coprire (es. Ristorante 1, Sala, Cucina)."}</p>
        <button className="btn btn-primary shrink-0" onClick={() => setEdit({ name: "", sort_order: list.length + 1 })}>Aggiungi</button>
      </div>
      <ErrorText error={services.error ?? remove.error} />
      {list.length === 0 ? <Empty>{hotel ? "Nessun ristorante." : "Nessun reparto: i turni valgono per tutto il team."}</Empty> : (
        <ul className="list">
          {list.map((s) => (
            <li key={s.id}><button className="w-full px-3 py-3 text-left font-medium hover:bg-ink/[0.04]" onClick={() => setEdit(s)}>{s.name}</button></li>
          ))}
        </ul>
      )}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Modifica ${word}` : `Nuovo ${word}`}
        footer={<>
          {edit?.id && <button className="btn btn-danger mr-auto" onClick={() => setDel(edit as Service)}>Togli</button>}
          <button className="btn" onClick={() => setEdit(null)}>Annulla</button>
          <button className="btn btn-primary" disabled={!edit?.name?.trim() || save.isPending} onClick={() => save.mutate()}>Salva</button>
        </>}>
        {edit && <>
          <Field label="Nome"><input className="input" maxLength={40} value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus /></Field>
          <ErrorText error={save.error} />
        </>}
      </Sheet>
      <Confirm open={!!del} onClose={() => setDel(null)} title={`Togliere il ${word}?`} confirmLabel="Togli" danger
        text="Non si potrà più scegliere nei piani. Quello che è già pubblicato resta." onConfirm={() => del && remove.mutate(del.id)} />
    </div>
  );
}
