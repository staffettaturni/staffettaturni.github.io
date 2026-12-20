import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, UserCheck } from "lucide-react";
import type { Person, Team } from "@/types";
import { linkMeToPerson, listPeople, removePerson, savePerson } from "@/data/api";
import { useSession } from "@/session";
import { personName } from "@/lib/people";
import { Confirm, Empty, ErrorText, Field, Loading, Sheet } from "@/components/ui";

export default function PeopleTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const { session } = useSession();
  const people = useQuery({ queryKey: ["people", team.id], queryFn: () => listPeople(team.id) });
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
        <p className="text-sm muted">{list.length} persone</p>
        <button className="btn btn-primary" onClick={() => setEdit({ first_name: "", sort_order: list.length })}><Plus size={16} /> Aggiungi</button>
      </div>
      <ErrorText error={people.error ?? me.error} />
      {list.length === 0 ? <Empty>Aggiungi le persone del team. Basta il nome: account e contatti sono facoltativi.</Empty> : (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
              <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(p)}>
                <span className="block truncate font-medium">{personName(p)}</span>
                <span className="block truncate text-xs muted">
                  {p.user_id === session?.user.id ? "Sei tu" : p.user_id ? "Ha l'app" : "Senza account"}{p.contact ? ` · ${p.contact}` : ""}
                </span>
              </button>
              {!p.user_id && !list.some((x) => x.user_id === session?.user.id) && (
                <button className="btn btn-ghost text-xs" onClick={() => me.mutate(p.id)} title="Collega questa persona al tuo account"><UserCheck size={16} /> Sono io</button>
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
          <Field label="Nome"><input className="input" value={edit.first_name ?? ""} onChange={(e) => setEdit({ ...edit, first_name: e.target.value })} autoFocus /></Field>
          <Field label="Cognome (facoltativo)"><input className="input" value={edit.last_name ?? ""} onChange={(e) => setEdit({ ...edit, last_name: e.target.value })} /></Field>
          <Field label="Contatto (facoltativo)" hint="Mail o telefono, solo per te: non compare nei link."><input className="input" value={edit.contact ?? ""} onChange={(e) => setEdit({ ...edit, contact: e.target.value })} /></Field>
          <Field label="Posizione nell'elenco"><input type="number" className="input" value={edit.sort_order ?? 0} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) })} /></Field>
          <ErrorText error={save.error} />
        </>}
      </Sheet>
      <Confirm open={!!del} onClose={() => setDel(null)} title="Togliere la persona?" confirmLabel="Togli" danger
        text={<>Non comparirà più nei nuovi piani. I piani già pubblicati restano come sono.</>}
        onConfirm={() => del && remove.mutate(del.id)} />
    </div>
  );
}
