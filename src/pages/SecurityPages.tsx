import { useEffect, useState } from "react";
import { auth } from "@/data/api";
import { useSession } from "@/session";
import { ErrorText, Loading } from "@/components/ui";

function Frame({ step, title, children }: { step?: string; title: string; children: React.ReactNode }) {
  const { profile } = useSession();
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="mx-auto mt-4 max-w-sm sm:mt-10">
      {step && <p className="text-[13px] font-medium text-signal">{step}</p>}
      <h1 className="h1 mt-1">{title}</h1>
      {children}
      <p className="mt-8 text-sm muted">
        {profile ? <>Sei entrato come <strong className="text-ink">{profile.email}</strong>. </> : null}
        <button className="underline" onClick={() => auth.signOut().catch(setError)}>Esci</button>
      </p>
      <ErrorText error={error} />
    </div>
  );
}

const CodeInput = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <input className="input mono h-14 text-center text-2xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
    value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} aria-label="Codice a 6 cifre" />
);

export function MfaSetupPage() {
  const { refresh } = useSession();
  const [f, setF] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);
  useEffect(() => { auth.enrollTotp().then(setF).catch(setError); }, []);
  async function verify() {
    if (!f) return;
    setBusy(true); setError(null);
    try { await auth.verifyTotp(f.id, code); await refresh(); } catch (e) { setError(e); setCode(""); } finally { setBusy(false); }
  }
  return (
    <Frame step="Una volta sola" title="Collega l'app Authenticator">
      <p className="mt-2 text-[15px] muted">Chi organizza i turni entra con la password e con un codice che cambia ogni 30 secondi. Serve una delle app gratuite: Google Authenticator, Microsoft Authenticator o simili.</p>
      {!f ? <Loading /> : (
        <>
          <ol className="mt-5 space-y-2 text-[15px]">
            <li><span className="mono mr-2 text-signal">1</span>Apri l'app e scegli «Aggiungi», poi «Scansiona un codice QR».</li>
            <li><span className="mono mr-2 text-signal">2</span>Inquadra questo codice.</li>
          </ol>
          <div className="mt-4 flex justify-center rounded-lg border border-line bg-white p-4">
            <img src={f.qr} alt="Codice QR per l'app Authenticator" className="h-48 w-48" />
          </div>
          <button className="mt-2 text-sm underline muted" onClick={() => setShowKey(!showKey)}>Sei sullo stesso telefono? Inserisci la chiave a mano</button>
          {showKey && <p className="mono mt-2 break-all rounded-md border border-line bg-card px-3 py-2 text-sm">{f.secret}</p>}
          <p className="mt-5 text-[15px]"><span className="mono mr-2 text-signal">3</span>Scrivi il codice che compare nell'app.</p>
          <form className="mt-2" onSubmit={(e) => { e.preventDefault(); verify(); }}>
            <CodeInput value={code} onChange={setCode} />
            <button className="btn btn-primary mt-3 h-11 w-full" disabled={code.length !== 6 || busy}>{busy ? "Verifica…" : "Conferma"}</button>
          </form>
        </>
      )}
      <ErrorText error={error} />
    </Frame>
  );
}

export function MfaVerifyPage() {
  const { refresh } = useSession();
  const [code, setCode] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function verify() {
    setBusy(true); setError(null);
    try {
      const list = await auth.factors();
      if (!list[0]) throw new Error("Nessuna app collegata: chiedi all'amministratore di azzerarla.");
      await auth.verifyTotp(list[0].id, code);
      await refresh();
    } catch (e) { setError(e); setCode(""); } finally { setBusy(false); }
  }
  return (
    <Frame title="Codice dell'Authenticator">
      <p className="mt-2 text-[15px] muted">Apri l'app Authenticator e scrivi il codice di Staffetta.</p>
      <form className="mt-5" onSubmit={(e) => { e.preventDefault(); verify(); }}>
        <CodeInput value={code} onChange={(v) => { setCode(v); }} />
        <button className="btn btn-primary mt-3 h-11 w-full" disabled={code.length !== 6 || busy}>{busy ? "Verifica…" : "Entra"}</button>
      </form>
      <ErrorText error={error} />
      <p className="mt-4 text-sm muted">Telefono perso o cambiato? L'amministratore può azzerare l'app collegata.</p>
    </Frame>
  );
}

export function ChangePasswordForm({ onDone }: { onDone: () => void }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (a.length < 12) return setError(new Error("Almeno 12 caratteri."));
    if (a !== b) return setError(new Error("Le due password non coincidono."));
    setBusy(true); setError(null);
    try { await auth.changePassword(a); setA(""); setB(""); onDone(); } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }}>
      <label className="label mt-4" htmlFor="np">Nuova password</label>
      <input id="np" className="input" type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} />
      <label className="label mt-3" htmlFor="np2">Ripetila</label>
      <input id="np2" className="input" type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} />
      <p className="mt-2 text-xs muted">Almeno 12 caratteri. Una frase di quattro parole va benissimo.</p>
      <ErrorText error={error} />
      <button className="btn btn-primary mt-4 h-11 w-full" disabled={busy}>{busy ? "Salvataggio…" : "Salva la password"}</button>
    </form>
  );
}

export function ChangePasswordPage() {
  const { refresh } = useSession();
  return (
    <Frame step="Primo accesso" title="Scegli la tua password">
      <p className="mt-2 text-[15px] muted">Quella che hai ricevuto era provvisoria.</p>
      <ChangePasswordForm onDone={() => { void refresh(); }} />
    </Frame>
  );
}

export function BlockedPage({ disabled }: { disabled: boolean }) {
  return (
    <Frame title={disabled ? "Accesso disabilitato" : "Account non configurato"}>
      <p className="mt-2 text-[15px] muted">{disabled ? "Il tuo accesso è stato disabilitato. Contatta l'amministratore per ulteriori spiegazioni." : "Questo account non ha un profilo in Staffetta. Chiedi all'amministratore."}</p>
    </Frame>
  );
}

export function OfflinePage() {
  const { refresh } = useSession();
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto mt-10 max-w-sm" role="status">
      <h1 className="h1">Non riesco a collegarmi</h1>
      <p className="mt-2 text-[15px] muted">Controlla la connessione: appena torna, l'app riparte da sola.</p>
      <button className="btn btn-primary mt-5" disabled={busy} onClick={() => { setBusy(true); void refresh().finally(() => setBusy(false)); }}>{busy ? "Provo…" : "Riprova"}</button>
    </div>
  );
}
