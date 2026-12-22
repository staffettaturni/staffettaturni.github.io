import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminCall, deleteContactRequest, listContactRequests, setRequestHandled, type AdminUser } from "@/data/api";
import { Confirm, Empty, ErrorText, Field, Loading, Sheet } from "@/components/ui";
import { CATEGORY_LABEL, type Category } from "@/types";

interface Team { id: string; name: string; owner_id: string | null; max_people: number | null; people: number }

const ALL_CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];

/** Quali tipi di calendario può creare un utente: tutte spuntate = nessun limite. */
export function CategoryPicker({ value, onChange }: { value: string[] | null; onChange: (v: string[] | null) => void }) {
  const on = value ?? ALL_CATEGORIES;
  const toggle = (c: Category) => {
    const next = on.includes(c) ? on.filter((x) => x !== c) : [...on, c];
    onChange(next.length === ALL_CATEGORIES.length ? null : next);
  };
  return (
    <div>
      <span className="label">Tipi di calendario</span>
      <div className="flex flex-wrap gap-1.5">
        {ALL_CATEGORIES.map((c) => <button key={c} type="button" onClick={() => toggle(c)} className={`pick ${on.includes(c) ? "pick-on" : ""}`}>{CATEGORY_LABEL[c]}</button>)}
      </div>
      <p className="mt-1 text-xs muted">Può creare solo calendari di questi tipi e vede solo i campi del suo tipo.</p>
    </div>
  );
}

export function LimitsFields({ u, onSave }: { u: AdminUser; onSave: (b: Record<string, unknown>) => void }) {
  const [teams, setTeams] = useState(u.max_teams);
  const [people, setPeople] = useState(u.max_people);
  const [cats, setCats] = useState<string[] | null>(u.categories ?? null);
  const changed = teams !== u.max_teams || people !== u.max_people || JSON.stringify(cats) !== JSON.stringify(u.categories ?? null);
  return (
    <section>
      <h2 className="h2 mb-2">Limiti del piano</h2>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Calendari che può creare"><input type="number" min={0} max={500} className="input" value={teams} onChange={(e) => setTeams(Number(e.target.value))} /></Field>
        <Field label="Persone per calendario"><input type="number" min={1} max={1000} className="input" value={people} onChange={(e) => setPeople(Number(e.target.value))} /></Field>
      </div>
      <CategoryPicker value={cats} onChange={setCats} />
      {changed && <button className="btn mt-3 w-full" onClick={() => onSave({ max_teams: teams, max_people: people, categories: cats })}>Salva i limiti</button>}
    </section>
  );
}

interface Preview { teams: string[]; accounts: string[]; plans: number }

/** Eliminazione definitiva: prima mostra cosa sparisce, poi chiede di riscrivere la mail. */
export function DeleteAccount({ u, onDone }: { u: AdminUser; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const preview = useQuery({ queryKey: ["delete-preview", u.user_id], queryFn: () => adminCall<Preview>("delete_preview", { user_id: u.user_id }), enabled: open, gcTime: 0 });
  const del = useMutation({ mutationFn: () => adminCall("delete", { user_id: u.user_id, confirm: typed }), onSuccess: onDone });
  const p = preview.data;
  return (
    <section className="border-t border-line pt-4">
      <button className="btn btn-danger w-full" onClick={() => { setTyped(""); setOpen(true); }}>Elimina per sempre…</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Eliminare per sempre?"
        footer={<><button className="btn" onClick={() => setOpen(false)}>Annulla</button>
          <button className="btn btn-signal" disabled={!p || typed.trim().toLowerCase() !== u.email || del.isPending} onClick={() => del.mutate()}>Elimina tutto</button></>}>
        {!p ? (preview.error ? <ErrorText error={preview.error} /> : <Loading />) : <div className="space-y-3 text-sm">
          <p><strong>Non si può annullare.</strong> Per fermare l'accesso tenendo i dati usa «Disabilita».</p>
          <p>Calendari eliminati ({p.teams.length}, con {p.plans} piani): {p.teams.length ? p.teams.join(", ") : "nessuno"}.</p>
          <p>Account eliminati ({p.accounts.length}): <span className="mono break-all">{p.accounts.join(", ")}</span></p>
          <Field label={`Per confermare scrivi ${u.email}`}><input className="input mono" autoCapitalize="none" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
          <ErrorText error={del.error} />
        </div>}
      </Sheet>
    </section>
  );
}

export function CalendarsSection({ teams, users, onChange }: { teams: Team[]; users: AdminUser[]; onChange: () => void }) {
  const set = useMutation({ mutationFn: (b: Record<string, unknown>) => adminCall("set_team", b), onSuccess: onChange });
  const planners = users.filter((u) => u.can_create_teams || u.is_superadmin);
  if (teams.length === 0) return <Empty>Nessun calendario.</Empty>;
  return (
    <div>
      <p className="mb-3 text-sm muted">Tutti i calendari. Aprine uno per vederlo e modificarlo. Il titolare è il planner a cui conta nel limite (e con cui viene eliminato).</p>
      <ErrorText error={set.error} />
      <ul className="list">
        {teams.map((t) => {
          const owner = users.find((u) => u.user_id === t.owner_id);
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3">
              <Link to={`/team/${t.id}`} className="min-w-0 flex-1">
                <span className="block truncate font-medium underline-offset-2 hover:underline">{t.name}</span>
                <span className="block text-xs muted">{t.people} persone{t.max_people ? ` su ${t.max_people}` : owner && !owner.is_superadmin ? ` su ${owner.max_people}` : ""}</span>
              </Link>
              <label className="text-xs muted">Titolare
                <select className="input mt-0.5 h-9 w-44 text-sm" value={t.owner_id ?? ""} onChange={(e) => set.mutate({ team_id: t.id, owner_id: e.target.value })}>
                  {!owner && <option value="">Nessuno</option>}
                  {planners.map((u) => <option key={u.user_id} value={u.user_id}>{u.display_name}</option>)}
                </select>
              </label>
              <label className="text-xs muted">Max persone
                <input type="number" min={1} max={1000} className="input mt-0.5 h-9 w-28 text-sm" placeholder="di base" defaultValue={t.max_people ?? ""}
                  onBlur={(e) => { const v = e.target.value === "" ? null : Number(e.target.value); if (v !== t.max_people) set.mutate({ team_id: t.id, max_people: v }); }} />
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function RequestsSection() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["contact"], queryFn: listContactRequests });
  const refresh = () => qc.invalidateQueries({ queryKey: ["contact"] });
  const handled = useMutation({ mutationFn: (a: { id: string; v: boolean }) => setRequestHandled(a.id, a.v), onSuccess: refresh });
  const del = useMutation({ mutationFn: deleteContactRequest, onSuccess: refresh });
  const [ask, setAsk] = useState<string | null>(null);
  if (list.isLoading) return <Loading />;
  return (
    <div>
      <ErrorText error={list.error ?? handled.error ?? del.error} />
      {(list.data ?? []).length === 0 ? <Empty>Nessuna richiesta dalla pagina pubblica.</Empty> : (
        <ul className="list">
          {list.data!.map((r) => (
            <li key={r.id} className={`px-3 py-3 ${r.handled_at ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a className="mono break-all text-sm underline" href={`mailto:${r.email}?subject=Staffetta`}>{r.email}</a>
                <span className="text-xs muted">{new Date(r.created_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}{!r.mailed_at && " · non inoltrata per mail"}</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm">{r.message}</p>
              <div className="mt-2 flex gap-2">
                <button className="btn h-8 text-xs" onClick={() => handled.mutate({ id: r.id, v: !r.handled_at })}>{r.handled_at ? "Da gestire" : "Segna gestita"}</button>
                <button className="btn btn-ghost h-8 text-xs" onClick={() => setAsk(r.id)}>Elimina</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Confirm open={!!ask} onClose={() => setAsk(null)} title="Eliminare la richiesta?" confirmLabel="Elimina" danger text="Non si può annullare."
        onConfirm={() => { if (ask) del.mutate(ask); setAsk(null); }} />
    </div>
  );
}
