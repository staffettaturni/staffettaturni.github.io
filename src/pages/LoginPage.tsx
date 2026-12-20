import { useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { auth } from "@/data/api";
import { useSession } from "@/session";
import { ErrorText } from "@/components/ui";

export default function LoginPage() {
  const { session } = useSession();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (session) return <Navigate to={params.get("dopo") || "/"} replace />;

  async function send() {
    setBusy(true); setError(null);
    try { await auth.sendCode(email.trim()); setSent(true); } catch (e) { setError(e); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto mt-6 max-w-sm sm:mt-14">
      <h1 className="font-display text-[34px] font-bold leading-[1.05] tracking-[-0.03em]">I turni del team,<br />passati di mano in mano.</h1>
      {!sent ? (
        <form className="mt-8" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <label className="label" htmlFor="email">La tua mail</label>
          <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <ErrorText error={error} />
          <button className="btn btn-primary mt-4 h-11 w-full" disabled={busy}>{busy ? "Invio…" : "Entra"}</button>
          <p className="mt-4 text-sm muted">L'accesso è su invito: entra solo chi ha già un account.</p>
        </form>
      ) : (
        <div className="mt-8">
          <div className="card px-4 py-4">
            <p className="text-sm muted">In attesa della conferma</p>
            <p className="mt-1 text-[15px]">Ti abbiamo scritto a <strong>{email}</strong>. Apri la mail e premi il link di conferma: entrerai da qui.</p>
          </div>
          <button className="btn mt-3 w-full" disabled={busy} onClick={send}>Rimanda la mail</button>
          <button className="btn btn-ghost mt-1 w-full" onClick={() => { setSent(false); setError(null); }}>Usa un'altra mail</button>
          <ErrorText error={error} />
        </div>
      )}
    </div>
  );
}
