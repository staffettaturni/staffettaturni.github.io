import { useState } from "react";
import { auth } from "@/data/api";
import { useSession } from "@/session";
import { Confirm, ErrorText } from "@/components/ui";

export default function AccountPage() {
  const { session } = useSession();
  const [ask, setAsk] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="mx-auto max-w-md">
      <h1 className="h1">Account</h1>
      <p className="mt-2 text-sm">Accesso con <strong>{session?.user.email}</strong></p>
      <button className="btn mt-4" onClick={() => auth.signOut()}>Esci</button>

      <section className="mt-10 border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 className="h2">Cancella l'account</h2>
        <p className="mt-1 text-sm muted">
          L'account e la tua mail vengono cancellati. I turni già fatti restano nei piani del team, con il tuo nome sostituito da «Ex membro».
        </p>
        <button className="btn btn-danger mt-3" onClick={() => setAsk(true)}>Cancella l'account</button>
        <ErrorText error={error} />
      </section>

      <p className="mt-10 text-xs muted"><a className="underline" href="./privacy.html">Informativa sulla privacy</a></p>

      <Confirm open={ask} onClose={() => setAsk(false)} title="Cancellare l'account?" confirmLabel="Cancella definitivamente" danger
        text={<>
          <p>Non si può annullare. Scrivi <strong>CANCELLA</strong> per confermare.</p>
          <input className="input mt-3" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </>}
        onConfirm={() => { if (typed.trim() === "CANCELLA") auth.deleteAccount().catch(setError).finally(() => setAsk(false)); }} />
    </div>
  );
}
