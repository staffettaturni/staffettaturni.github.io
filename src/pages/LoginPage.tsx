import { useState } from "react";
import { auth } from "@/data/api";
import { ErrorText } from "@/components/ui";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function go() {
    setBusy(true); setError(null);
    try { await auth.signIn(email, password); } catch (e) { setError(e); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto mt-6 max-w-sm sm:mt-14">
      <h1 className="font-display text-[34px] font-bold leading-[1.05] tracking-[-0.03em]">I turni del team,<br />passati di mano in mano.</h1>
      <form className="mt-8" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <label className="label" htmlFor="u">Mail</label>
        <input id="u" className="input" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
        <label className="label mt-4" htmlFor="p">Password</label>
        <input id="p" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorText error={error} />
        <button className="btn btn-primary mt-5 h-11 w-full" disabled={busy}>{busy ? "Accesso…" : "Entra"}</button>
        <p className="mt-4 text-sm muted">Si entra solo su invito: l'account lo crea l'amministratore. Password dimenticata? Chiedi a chi ti ha invitato di reimpostarla.</p>
      </form>
    </div>
  );
}
