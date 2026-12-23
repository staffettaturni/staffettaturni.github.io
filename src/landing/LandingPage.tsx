import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { sendContact } from "@/data/api";
import { Wordmark } from "@/components/Brand";
import Demo from "./Demo";

const POINTS = [
  ["Turni proposti, non copiati", "Scrivi chi serve e quando. Staffetta propone la settimana: copertura, riposi e spezzati divisi in modo equo."],
  ["Le esigenze di ognuno", "Disponibilità fisse, ferie, riposi chiesti, chi fa quale servizio. Restano scritti una volta."],
  ["Gli errori saltano all'occhio", "Un servizio scoperto o un riposo saltato si colora subito, prima che se ne accorga la sala."],
  ["Un link, ed è arrivato", "Pubblichi e ciascuno vede i suoi turni sul telefono. Niente foto di fogli nelle chat."],
  ["Accessi sotto controllo", "Si entra solo su invito. Chi pianifica conferma l'accesso anche con un codice sul telefono."],
  ["Il tuo lavoro è già pronto", "Decine di modelli: ospedali, forze dell'ordine, fabbriche, negozi, hotel, assistenza. Metti le persone e parti."],
];

function ContactForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try { await sendContact(email, message, website); setDone(true); }
    catch (x) { setError((x as Error).message); }
    finally { setBusy(false); }
  };
  if (done) return <p className="note" role="status">Richiesta inviata. Ti rispondiamo per mail.</p>;
  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block"><span className="label">La tua mail</span>
        <input type="email" required maxLength={254} autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="block"><span className="label">Cosa ti serve</span>
        <textarea required minLength={5} maxLength={2000} rows={4} className="input h-auto py-2.5" placeholder="Quante persone siete, che turni fate, quando vuoi sentirci…" value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} />
      {error && <p className="text-sm text-signal" role="alert">{error}</p>}
      <button className="btn btn-signal h-12 w-full text-base" disabled={busy}>{busy ? "Invio…" : "Invia la richiesta"}</button>
      <p className="text-xs muted">Usiamo la mail e il messaggio solo per risponderti. Puoi chiederci di cancellarli quando vuoi.</p>
    </form>
  );
}

const toContact = () => document.getElementById("contatto")?.scrollIntoView({ behavior: "smooth" });

export default function LandingPage() {
  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
        <Wordmark />
        <nav className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost hidden sm:inline-flex" onClick={toContact}>Informazioni</button>
          <Link to="/accedi" className="btn btn-primary">Accedi</Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-20 pt-8 lg:grid-cols-[0.9fr_1.1fr] lg:pt-16">
          <div className="demo-up">
            <h1 className="font-display text-[44px] font-extrabold leading-[1.02] tracking-[-0.035em] sm:text-[62px]">
              I turni della settimana, <span className="relative whitespace-nowrap text-signal">fatti.</span>
            </h1>
            <p className="mt-5 max-w-md text-lg muted">Staffetta organizza le squadre che lavorano a turni: sale, hotel, ristoranti, reparti. Tu dici cosa serve, lei propone, tutti sanno quando tocca a loro.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <button type="button" className="btn btn-signal h-12 px-5 text-base" onClick={toContact}>Richiedi l'accesso</button>
              <button type="button" className="btn h-12 px-5 text-base" onClick={toContact}>Fissa un incontro</button>
            </div>
          </div>
          <Demo />
        </section>

        <section className="border-y border-line bg-card">
          <ul className="mx-auto grid max-w-6xl gap-x-10 gap-y-9 px-4 py-16 sm:grid-cols-2 lg:grid-cols-3">
            {POINTS.map(([t, d], i) => (
              <li key={t}>
                <span className="font-mono text-sm text-signal">{String(i + 1).padStart(2, "0")}</span>
                <h2 className="h2 mt-1">{t}</h2>
                <p className="mt-1.5 text-[15px] muted">{d}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="contatto" className="mx-auto grid max-w-4xl gap-8 px-4 py-20 md:grid-cols-2">
          <div>
            <h2 className="font-display text-[34px] font-bold leading-tight tracking-[-0.025em]">Parliamone.</h2>
            <p className="mt-3 muted">Chiedi informazioni, fissa un incontro o dicci quanti calendari ti servono. Prepariamo noi il tuo accesso.</p>
          </div>
          <ContactForm />
        </section>
      </main>

      <footer className="border-t border-line px-4 py-6 text-center text-xs muted">Staffetta · i turni che passano di mano in mano · <a className="underline" href="./privacy.html">Informativa sulla privacy</a></footer>
    </div>
  );
}
