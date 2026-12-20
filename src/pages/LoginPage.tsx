import { useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { auth } from "@/data/api";
import { useSession } from "@/session";
import { ErrorText } from "@/components/ui";

export default function LoginPage() {
  const { session } = useSession();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (session) return <Navigate to={params.get("dopo") || "/"} replace />;

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto mt-8 max-w-sm">
      <h1 className="h1">Accedi</h1>
      <p className="mt-1 text-sm muted">Ti mandiamo un codice via mail. Niente password.</p>
      {step === "email" ? (
        <form className="mt-6" onSubmit={(e) => { e.preventDefault(); run(async () => { await auth.sendCode(email.trim()); setStep("code"); }); }}>
          <label className="label" htmlFor="email">Mail</label>
          <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <ErrorText error={error} />
          <button className="btn btn-primary mt-4 w-full" disabled={busy}>{busy ? "Invio…" : "Mandami il codice"}</button>
        </form>
      ) : (
        <form className="mt-6" onSubmit={(e) => { e.preventDefault(); run(() => auth.verifyCode(email.trim(), code.trim())); }}>
          <p className="mb-3 text-sm">Mail inviata a <strong>{email}</strong>. Apri il link nella mail oppure scrivi qui il codice.</p>
          <label className="label" htmlFor="code">Codice</label>
          <input id="code" className="input tnum text-center text-lg tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6,8}" required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          <ErrorText error={error} />
          <button className="btn btn-primary mt-4 w-full" disabled={busy}>{busy ? "Verifica…" : "Entra"}</button>
          <button type="button" className="btn btn-ghost mt-2 w-full" onClick={() => { setStep("email"); setCode(""); setError(null); }}>Cambia mail</button>
        </form>
      )}
    </div>
  );
}
