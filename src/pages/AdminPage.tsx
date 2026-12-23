import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminCall, type AdminUser } from "@/data/api";
import { CalendarsSection, CategoryPicker, DeleteAccount, LimitsFields, RequestsSection } from "./admin/AdminSections";
import { useSession } from "@/session";
import { Credentials } from "@/components/Credentials";
import { Confirm, ErrorText, Field, Loading, Sheet, Tabs } from "@/components/ui";

interface Team { id: string; name: string; owner_id: string | null; max_people: number | null; people: number }
interface Person { id: string; first_name: string; last_name: string | null; user_id: string | null }
type Creds = { email: string; password: string };

const when = (d: string | null) => (d ? new Date(d).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : "mai");
const roleOf = (u: AdminUser) => (u.is_superadmin ? "Amministratore" : u.can_create_teams ? "Planner" : u.memberships.some((m) => m.role === "planner") ? "Planner" : "Membro");

export default function AdminPage() {
  const { profile } = useSession();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ["admin-users"], queryFn: () => adminCall<{ users: AdminUser[]; teams: Team[] }>("list"), enabled: !!profile?.is_superadmin });
  const [creating, setCreating] = useState(false);
  const [creds, setCreds] = useState<Creds | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"utenti" | "calendari" | "richieste">("utenti");
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-users"] });

  if (!profile?.is_superadmin) return <Navigate to="/" replace />;
  if (data.isLoading) return <Loading />;
  const users = data.data?.users ?? [];
  const teams = data.data?.teams ?? [];
  const sel = users.find((u) => u.user_id === selId) ?? null;
  const shown = users.filter((u) => !q || `${u.display_name} ${u.email}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <Tabs value={tab} onChange={setTab} items={[{ value: "utenti", label: "Utenti" }, { value: "calendari", label: "Calendari" }, { value: "richieste", label: "Richieste" }]} />
      {tab === "calendari" && <CalendarsSection teams={teams} users={users} onChange={refresh} />}
      {tab === "richieste" && <RequestsSection />}
      {tab === "utenti" && <>
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h1 className="h1">Utenti</h1>
          <p className="text-sm muted">{users.length} account · si entra solo su invito, con la mail.</p>
        </div>
        <button className="btn btn-primary shrink-0" onClick={() => { setCreds(null); setCreating(true); }}>Invita</button>
      </div>
      {users.length > 8 && <input aria-label="Cerca un utente" className="input mb-3" placeholder="Cerca per nome o mail" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ErrorText error={data.error} />
      <ul className="list">
        {shown.map((u) => (
          <li key={u.user_id}>
            <button className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-ink/[0.04]" onClick={() => { setCreds(null); setSelId(u.user_id); }}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{u.display_name}</span>
                <span className="mono block truncate text-xs muted">{u.email}</span>
                <span className="block truncate text-xs muted">
                  {roleOf(u)}{u.memberships.length > 0 && ` · ${u.memberships.map((m) => m.team_name).join(", ")}`}
                </span>
              </span>
              {u.disabled_at ? <span className="rounded border border-signal/50 px-1.5 py-0.5 text-xs text-signal">disabilitato</span>
                : u.must_change_password ? <span className="rounded border border-line px-1.5 py-0.5 text-xs muted">invitato</span> : null}
            </button>
          </li>
        ))}
      </ul>

      </>}

      <NewUser open={creating} teams={teams} onClose={() => setCreating(false)} onDone={refresh} />
      {sel && <UserSheet key={sel.user_id} u={sel} me={profile.user_id} teams={teams} creds={creds} setCreds={setCreds} onClose={() => { setSelId(null); setCreds(null); }} onChange={refresh} />}
    </div>
  );
}

function NewUser({ open, teams, onClose, onDone }: { open: boolean; teams: Team[]; onClose: () => void; onDone: () => void }) {
  const empty = { email: "", display_name: "", kind: "member", team_id: "", role: "member", max_teams: 1, max_people: 20, categories: null as string[] | null };
  const [f, setF] = useState(empty);
  const [creds, setCreds] = useState<Creds | null>(null);
  useEffect(() => { if (open) { setF(empty); setCreds(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const create = useMutation({
    mutationFn: () => adminCall<Creds>("create", {
      email: f.email, display_name: f.display_name,
      is_superadmin: f.kind === "admin", can_create_teams: f.kind !== "member",
      memberships: f.team_id ? [{ team_id: f.team_id, role: f.role }] : [],
      ...(f.kind === "creator" ? { max_teams: f.max_teams, max_people: f.max_people, categories: f.categories } : {}),
    }),
    onSuccess: (r) => { setCreds(r); onDone(); },
  });
  return (
    <Sheet open={open} onClose={onClose} title="Invita un utente"
      footer={creds ? <button className="btn btn-primary" onClick={onClose}>Fatto</button> : <>
        <button className="btn" onClick={onClose}>Annulla</button>
        <button className="btn btn-primary" disabled={!f.email.includes("@") || !f.display_name.trim() || create.isPending} onClick={() => create.mutate()}>Crea l'account</button>
      </>}>
      {creds ? <Credentials {...creds} /> : <>
        <Field label="Nome e cognome"><input className="input" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} autoFocus /></Field>
        <Field label="Mail" hint="È il nome utente. Staffetta non manda mail: le credenziali le consegni tu.">
          <input className="input mono" type="email" autoCapitalize="none" spellCheck={false} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value.trim() })} />
        </Field>
        <Field label="Tipo di account">
          <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="member">Membro: vede i turni dei suoi team</option>
            <option value="creator">Planner: crea calendari (con Authenticator)</option>
            <option value="admin">Amministratore (con Authenticator)</option>
          </select>
        </Field>
        {f.kind === "creator" && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Calendari che può creare"><input type="number" min={0} max={500} className="input" value={f.max_teams} onChange={(e) => setF({ ...f, max_teams: Number(e.target.value) })} /></Field>
            <Field label="Persone per calendario"><input type="number" min={1} max={1000} className="input" value={f.max_people} onChange={(e) => setF({ ...f, max_people: Number(e.target.value) })} /></Field>
            <div className="col-span-2"><CategoryPicker value={f.categories} onChange={(v) => setF({ ...f, categories: v })} /></div>
          </div>
        )}
        {teams.length > 0 && (
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Field label="Subito in un team (facoltativo)">
              <select className="input" value={f.team_id} onChange={(e) => setF({ ...f, team_id: e.target.value })}>
                <option value="">Nessuno</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Ruolo">
              <select className="input" value={f.role} disabled={!f.team_id} onChange={(e) => setF({ ...f, role: e.target.value })}>
                <option value="member">Membro</option><option value="planner">Planner</option>
              </select>
            </Field>
          </div>
        )}
        <ErrorText error={create.error} />
      </>}
    </Sheet>
  );
}

function UserSheet({ u, me, teams, creds, setCreds, onClose, onChange }: {
  u: AdminUser; me: string; teams: Team[]; creds: Creds | null; setCreds: (c: Creds | null) => void; onClose: () => void; onChange: () => void;
}) {
  const self = u.user_id === me;
  const [name, setName] = useState(u.display_name);
  const [email, setEmail] = useState(u.email);
  const [ask, setAsk] = useState<null | "password" | "mfa" | "suspend">(null);
  const [addTeam, setAddTeam] = useState({ team_id: "", role: "member", person_id: "" });
  const people = useQuery({ queryKey: ["admin-people", addTeam.team_id], queryFn: () => adminCall<Person[]>("team_people", { team_id: addTeam.team_id }), enabled: !!addTeam.team_id });
  const act = useMutation({
    mutationFn: (a: { action: string; body: Record<string, unknown> }) => adminCall<{ password?: string }>(a.action, { user_id: u.user_id, ...a.body }),
    onSuccess: (r) => { onChange(); setAsk(null); if (r?.password) setCreds({ email: u.email, password: r.password }); },
  });
  const set = (body: Record<string, unknown>) => act.mutate({ action: "set", body });
  const kind = u.is_superadmin ? "admin" : u.can_create_teams ? "creator" : "member";
  const free = teams.filter((t) => !u.memberships.some((m) => m.team_id === t.id));

  return (
    <>
      <Sheet open onClose={onClose} title={u.display_name}>
        {creds ? <Credentials {...creds} /> : (
          <div className="space-y-6">
            <section>
              <Field label="Nome e cognome">
                <div className="flex gap-2">
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                  {name.trim() !== u.display_name && <button className="btn shrink-0" onClick={() => set({ display_name: name })}>Salva</button>}
                </div>
              </Field>
              <Field label="Mail (nome utente)">
                <div className="flex gap-2">
                  <input className="input mono" type="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} />
                  {email.toLowerCase() !== u.email && <button className="btn shrink-0" onClick={() => set({ email })}>Salva</button>}
                </div>
              </Field>
              <Field label="Tipo di account">
                <select className="input" value={kind} disabled={self}
                  onChange={(e) => set({ is_superadmin: e.target.value === "admin", can_create_teams: e.target.value !== "member" })}>
                  <option value="member">Membro</option>
                  <option value="creator">Planner (crea calendari)</option>
                  <option value="admin">Amministratore</option>
                </select>
              </Field>
              <p className="text-xs muted">
                Ultimo accesso {when(u.last_sign_in_at)} · {u.has_mfa ? "Authenticator collegato" : "Authenticator non collegato"}
                {u.must_change_password && " · deve ancora scegliere la password"}
              </p>
            </section>

            <section>
              <h2 className="h2 mb-2">Team</h2>
              {u.memberships.length === 0 ? <p className="text-sm muted">In nessun team.</p> : (
                <ul className="list">
                  {u.memberships.map((m) => (
                    <li key={m.team_id} className="flex items-center gap-2 px-3 py-2">
                      <span className="min-w-0 flex-1 truncate text-[15px]">{m.team_name}</span>
                      <select aria-label={`Ruolo in ${m.team_name}`} className="input h-9 w-auto text-sm" value={m.role} onChange={(e) => act.mutate({ action: "set_membership", body: { team_id: m.team_id, role: e.target.value, person_id: m.person_id } })}>
                        <option value="member">Membro</option><option value="planner">Planner</option>
                      </select>
                      <button className="btn btn-ghost h-9 text-sm" onClick={() => act.mutate({ action: "set_membership", body: { team_id: m.team_id, role: null } })}>Togli</button>
                    </li>
                  ))}
                </ul>
              )}
              {free.length > 0 && (
                <div className="mt-3 grid grid-cols-[1fr_auto] items-end gap-2">
                  <select aria-label="Aggiungi a un team" className="input" value={addTeam.team_id} onChange={(e) => setAddTeam({ ...addTeam, team_id: e.target.value, person_id: "" })}>
                    <option value="">Aggiungi a un team…</option>{free.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <select aria-label="Ruolo nel nuovo team" className="input w-auto" value={addTeam.role} onChange={(e) => setAddTeam({ ...addTeam, role: e.target.value })}>
                    <option value="member">Membro</option><option value="planner">Planner</option>
                  </select>
                  {addTeam.team_id && (
                    <>
                      <select aria-label="Persona dei piani" className="input col-span-2" value={addTeam.person_id} onChange={(e) => setAddTeam({ ...addTeam, person_id: e.target.value })}>
                        <option value="">Non è una persona dei piani</option>
                        {(people.data ?? []).filter((p) => !p.user_id).map((p) => <option key={p.id} value={p.id}>È {[p.first_name, p.last_name].filter(Boolean).join(" ")} nei piani</option>)}
                      </select>
                      <button className="btn btn-primary col-span-2" disabled={act.isPending}
                        onClick={() => { act.mutate({ action: "set_membership", body: { team_id: addTeam.team_id, role: addTeam.role, person_id: addTeam.person_id || null } }); setAddTeam({ team_id: "", role: "member", person_id: "" }); }}>Aggiungi</button>
                    </>
                  )}
                </div>
              )}
            </section>

            {kind === "creator" && <LimitsFields key={`${u.max_teams}-${u.max_people}`} u={u} onSave={set} />}

            <section className="space-y-2">
              <h2 className="h2 mb-2">Accesso</h2>
              <button className="btn w-full" onClick={() => setAsk("password")}>Reimposta la password</button>
              <button className="btn w-full" disabled={!u.has_mfa} onClick={() => setAsk("mfa")}>Azzera l'Authenticator</button>
              {!self && <button className="btn btn-danger w-full" onClick={() => setAsk("suspend")}>{u.disabled_at ? "Riattiva l'accesso" : "Disabilita l'accesso"}</button>}
            </section>
            <ErrorText error={act.error} />
            {!self && !u.is_superadmin && <DeleteAccount u={u} onDone={() => { onChange(); onClose(); }} />}
          </div>
        )}
      </Sheet>
      <Confirm open={ask === "password"} onClose={() => setAsk(null)} title="Reimpostare la password?" confirmLabel="Reimposta"
        text="Viene generata una password provvisoria da consegnare; l'utente esce da tutti i dispositivi." onConfirm={() => act.mutate({ action: "reset_password", body: {} })} />
      <Confirm open={ask === "mfa"} onClose={() => setAsk(null)} title="Azzerare l'Authenticator?" confirmLabel="Azzera" danger
        text="Al prossimo accesso dovrà collegare di nuovo l'app. Fallo solo se ha perso o cambiato telefono." onConfirm={() => act.mutate({ action: "reset_mfa", body: {} })} />
      <Confirm open={ask === "suspend"} onClose={() => setAsk(null)} title={u.disabled_at ? "Riattivare l'accesso?" : "Disabilitare l'accesso?"} confirmLabel={u.disabled_at ? "Riattiva" : "Disabilita"} danger={!u.disabled_at}
        text={u.disabled_at ? "Potrà di nuovo entrare." : "Esce subito da tutte le sessioni e non può più entrare: vedrà il messaggio di contattare l'amministratore. I dati restano."}
        onConfirm={() => set({ disabled: !u.disabled_at })} />
    </>
  );
}
