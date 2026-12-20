import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminCall, type AdminUser } from "@/data/api";
import { useSession } from "@/session";
import { Credentials } from "@/components/Credentials";
import { Confirm, ErrorText, Field, Loading, Sheet } from "@/components/ui";

function when(d: string | null) {
  return d ? new Date(d).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : "mai";
}

export default function AdminPage() {
  const { profile } = useSession();
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ["admin-users"], queryFn: () => adminCall<AdminUser[]>("list"), enabled: !!profile?.is_superadmin });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ username: "", display_name: "", can_create_teams: true });
  const [creds, setCreds] = useState<{ username: string; password: string } | null>(null);
  const [sel, setSel] = useState<AdminUser | null>(null);
  const [ask, setAsk] = useState<null | "password" | "mfa" | "suspend">(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-users"] });

  const create = useMutation({
    mutationFn: () => adminCall<{ username: string; password: string }>("create", form),
    onSuccess: (r) => { setCreds(r); refresh(); setForm({ username: "", display_name: "", can_create_teams: true }); },
  });
  const act = useMutation({
    mutationFn: async (a: { action: string; body: Record<string, unknown> }) => adminCall<{ password?: string }>(a.action, a.body),
    onSuccess: (r, a) => {
      refresh(); setAsk(null);
      if (r?.password && sel) setCreds({ username: sel.username, password: r.password });
      if (a.action !== "reset_password") setSel(null);
    },
  });

  if (!profile?.is_superadmin) return <Navigate to="/" replace />;
  if (users.isLoading) return <Loading />;
  const list = users.data ?? [];

  return (
    <div>
      <div className="mb-5 flex items-end justify-between gap-3">
        <div>
          <h1 className="h1">Utenti</h1>
          <p className="text-sm muted">{list.length} account · iscrizione chiusa: gli account si creano solo qui o dai planner per il loro team.</p>
        </div>
        <button className="btn btn-primary shrink-0" onClick={() => { setCreds(null); setCreating(true); }}>Nuovo utente</button>
      </div>
      <ErrorText error={users.error} />
      <ul className="list">
        {list.map((u) => (
          <li key={u.user_id}>
            <button className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-ink/[0.04]" onClick={() => { setCreds(null); setSel(u); }}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{u.display_name} <span className="mono text-sm font-normal muted">{u.username}</span></span>
                <span className="block truncate text-xs muted">
                  {u.is_superadmin ? "Superamministratore" : u.can_create_teams ? "Può creare team" : "Membro"}
                  {" · "}{u.has_mfa ? "Authenticator collegato" : "senza Authenticator"}
                  {" · ultimo accesso "}{when(u.last_sign_in_at)}
                </span>
              </span>
              {u.disabled_at && <span className="rounded border border-signal/50 px-1.5 py-0.5 text-xs text-signal">sospeso</span>}
              {!u.disabled_at && u.must_change_password && <span className="rounded border border-line px-1.5 py-0.5 text-xs muted">da attivare</span>}
            </button>
          </li>
        ))}
      </ul>

      <Sheet open={creating} onClose={() => { setCreating(false); setCreds(null); }} title="Nuovo utente"
        footer={creds ? <button className="btn btn-primary" onClick={() => { setCreating(false); setCreds(null); }}>Fatto</button> : <>
          <button className="btn" onClick={() => setCreating(false)}>Annulla</button>
          <button className="btn btn-primary" disabled={!form.username.trim() || !form.display_name.trim() || create.isPending} onClick={() => create.mutate()}>Crea</button>
        </>}>
        {creds ? <Credentials {...creds} /> : <>
          <Field label="Nome e cognome"><input className="input" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} autoFocus /></Field>
          <Field label="Nome utente" hint="3-30 caratteri: lettere minuscole, numeri, punto, trattino. Es. mario.rossi">
            <input className="input mono" autoCapitalize="none" spellCheck={false} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/\s/g, "") })} />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={form.can_create_teams} onChange={(e) => setForm({ ...form, can_create_teams: e.target.checked })} />
            <span>Può creare team (diventa planner dei suoi team e dovrà collegare l'app Authenticator)</span>
          </label>
          <p className="mt-3 text-xs muted">La password provvisoria la genera Staffetta.</p>
          <ErrorText error={create.error} />
        </>}
      </Sheet>

      <Sheet open={!!sel} onClose={() => { setSel(null); setCreds(null); }} title={sel ? sel.display_name : ""}>
        {sel && (creds ? <Credentials {...creds} /> : (
          <div className="space-y-2">
            <p className="mono text-sm muted">{sel.username}</p>
            {sel.user_id !== profile.user_id && !sel.is_superadmin && (
              <label className="flex items-start gap-2 py-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={sel.can_create_teams}
                  onChange={(e) => act.mutate({ action: "set", body: { user_id: sel.user_id, can_create_teams: e.target.checked } })} />
                <span>Può creare team</span>
              </label>
            )}
            <button className="btn w-full" onClick={() => setAsk("password")}>Reimposta la password</button>
            <button className="btn w-full" disabled={!sel.has_mfa} onClick={() => setAsk("mfa")}>Azzera l'app Authenticator</button>
            {sel.user_id !== profile.user_id && (
              <button className="btn btn-danger w-full" onClick={() => setAsk("suspend")}>{sel.disabled_at ? "Riattiva l'account" : "Sospendi l'account"}</button>
            )}
            <ErrorText error={act.error} />
          </div>
        ))}
      </Sheet>

      <Confirm open={ask === "password"} onClose={() => setAsk(null)} title="Reimpostare la password?" confirmLabel="Reimposta"
        text="Viene generata una password provvisoria e l'utente esce da tutti i dispositivi." onConfirm={() => sel && act.mutate({ action: "reset_password", body: { user_id: sel.user_id } })} />
      <Confirm open={ask === "mfa"} onClose={() => setAsk(null)} title="Azzerare l'Authenticator?" confirmLabel="Azzera" danger
        text="Al prossimo accesso dovrà collegare di nuovo l'app. Fallo solo se ha perso o cambiato telefono." onConfirm={() => sel && act.mutate({ action: "reset_mfa", body: { user_id: sel.user_id } })} />
      <Confirm open={ask === "suspend"} onClose={() => setAsk(null)} title={sel?.disabled_at ? "Riattivare l'account?" : "Sospendere l'account?"} confirmLabel={sel?.disabled_at ? "Riattiva" : "Sospendi"} danger={!sel?.disabled_at}
        text={sel?.disabled_at ? "Potrà di nuovo entrare." : "Esce subito da tutti i dispositivi e non può più entrare. I dati restano."}
        onConfirm={() => sel && act.mutate({ action: "set", body: { user_id: sel.user_id, disabled: !sel.disabled_at } })} />
    </div>
  );
}
