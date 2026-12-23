import { useState } from "react";
import { auth } from "@/data/api";
import { useSession } from "@/session";
import { ChangePasswordForm } from "./SecurityPages";
import { Confirm, ErrorText } from "@/components/ui";

export default function AccountPage() {
  const { profile } = useSession();
  const [ask, setAsk] = useState(false);
  const [typed, setTyped] = useState("");
  const [pwOk, setPwOk] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [exit, setExit] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-md">
      <h1 className="h1">{profile?.display_name}</h1>
      <p className="mono mt-1 text-sm muted">{profile?.email}</p>
      <p className="mt-2 text-sm muted">
        {profile?.is_superadmin ? "Superamministratore" : profile?.can_create_teams ? "Puoi creare team" : "Membro"}
        {profile?.needs_mfa && " · accesso con app Authenticator"}
      </p>
      <button className="btn mt-4" onClick={() => auth.signOut().catch(setExit)}>Esci</button>
      <p className="mt-1 text-xs muted">Esci solo da questo dispositivo.</p>
      <ErrorText error={exit} />

      <section className="mt-10 border-t border-line pt-6">
        <h2 className="h2">Cambia password</h2>
        {pwOk ? <p className="note mt-3">Password cambiata.</p> : <ChangePasswordForm onDone={() => setPwOk(true)} />}
      </section>

      <section className="mt-10 border-t border-line pt-6">
        <h2 className="h2">Cancella l'account</h2>
        <p className="mt-1 text-sm muted">L'account viene cancellato. I turni già fatti restano nei piani del team, con il tuo nome sostituito da «Ex membro».</p>
        <button className="btn btn-danger mt-3" onClick={() => { setTyped(""); setError(null); setAsk(true); }}>Cancella l'account</button>
        <ErrorText error={error} />
      </section>

      <p className="mt-10 text-xs muted"><a className="underline" href="./privacy.html">Informativa sulla privacy</a></p>

      <Confirm open={ask} onClose={() => setAsk(false)} title="Cancellare l'account?" confirmLabel="Cancella definitivamente" danger disabled={typed.trim() !== "CANCELLA" || busy}
        text={<>
          <p>Non si può annullare. Scrivi <strong>CANCELLA</strong> per confermare.</p>
          <input className="input mt-3" aria-label="Scrivi CANCELLA" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </>}
        onConfirm={() => { setBusy(true); auth.deleteAccount().catch(setError).finally(() => { setBusy(false); setAsk(false); }); }} />
    </div>
  );
}
