import { useState } from "react";
import { auth } from "@/data/api";
import { ErrorText } from "@/components/ui";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function go() {
    setBusy(true); setError(null);
    try { await auth.signIn(username, password); } catch (e) { setError(e); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto mt-6 max-w-sm sm:mt-14">
      <h1 className="font-display text-[34px] font-bold leading-[1.05] tracking-[-0.03em]">I turni del team,<br />passati di mano in mano.</h1>
      <form className="mt-8" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <label className="label" htmlFor="u">Nome utente</label>
        <input id="u" className="input" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={username} onChange={(e) => setUsername(e.target.value)} />
        <label className="label mt-4" htmlFor="p">Password</label>
        <input id="p" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorText error={error} />
        <button className="btn btn-primary mt-5 h-11 w-full" disabled={busy}>{busy ? "Accesso…" : "Entra"}</button>
        <p className="mt-4 text-sm muted">Gli account li crea l'amministratore o il planner del tuo team. Password dimenticata? Chiedi a loro di reimpostarla.</p>
      </form>
    </div>
  );
}
