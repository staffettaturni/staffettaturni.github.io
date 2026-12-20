import { useState } from "react";
import { copyText } from "./download";

/** Credenziali provvisorie da consegnare a mano: si vedono una volta sola. */
export function Credentials({ username, password }: { username: string; password: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Staffetta\nIndirizzo: ${location.origin}${location.pathname}\nNome utente: ${username}\nPassword provvisoria: ${password}`;
  return (
    <div className="card px-4 py-3">
      <p className="text-sm muted">Consegnale tu (di persona o in un messaggio). Non verranno più mostrate: al primo accesso si sceglie una password nuova.</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
        <dt className="muted">Nome utente</dt><dd className="mono">{username}</dd>
        <dt className="muted">Password</dt><dd className="mono">{password}</dd>
      </dl>
      <button className="btn mt-3 w-full" onClick={() => copyText(text).then(setCopied)}>{copied ? "Copiato" : "Copia il messaggio"}</button>
    </div>
  );
}
