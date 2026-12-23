import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { CATEGORY_LABEL, type Category, type Team, type TeamRules } from "@/types";
import { saveTeamSettings } from "@/data/api";
import { farmaciaSettings, type FarmaciaSettings } from "@/lib/farmacia";
import { RULE_FIELDS, rulesFor } from "@/lib/rules";
import { ErrorText, Field } from "@/components/ui";

const CAT_TEXT: Record<Category, string> = {
  hotel_ristoranti: "Servizi per ristorante (colazione, pranzo, cena), un giorno off a settimana, mezza giornata prima e dopo l'off, spezzati solo se servono.",
  ricevimento: "Turni di mattina, pomeriggio e notte, un giorno off a settimana, riposo tra un giorno e l'altro.",
  ristorazione: "Pranzo e cena, spezzati solo se servono e uguali per tutti, un giorno off a settimana.",
  farmacia: "Orari liberi per ognuno, a una o due fasce. Ore di contratto a settimana per persona, copertura minima, reperibilità a giro.",
  generico: "Turni liberi, un turno per persona al giorno.",
};

/** Regole di base del team: si impostano una volta e valgono per tutti i piani. */
export default function RulesTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const cat: Category = team.category ?? "generico";
  const fields = RULE_FIELDS[cat] ?? RULE_FIELDS.generico;
  const [r, setR] = useState<TeamRules>(rulesFor(team.category, team.settings?.rules));
  const [saved, setSaved] = useState(false);
  const [f, setF] = useState<FarmaciaSettings>(farmaciaSettings(team.settings?.farmacia));
  const farm = cat === "farmacia";
  const save = useMutation({
    mutationFn: () => saveTeamSettings(team.id, { settings: { ...(team.settings ?? {}), rules: r, ...(farm ? { farmacia: f } : {}) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["teams"] }); setSaved(true); },
  });
  const set = (v: Partial<TeamRules>) => { setR({ ...r, ...v }); setSaved(false); };
  return (
    <div className="max-w-2xl">
      <p className="mb-4 text-sm muted">Le regole di base del team: si scrivono una volta e valgono per tutti i piani. Il controllo le verifica mentre compili e la proposta automatica le segue.</p>

      <h2 className="h2 mb-2">Tipo di lavoro</h2>
      <div className="mb-6 rounded-lg border border-line bg-ink/[0.03] px-3 py-3">
        <span className="block font-medium">{team.settings?.modello?.nome ?? CATEGORY_LABEL[cat]}</span><span className="block text-xs muted">{CAT_TEXT[cat]}</span>
        {team.settings?.ciclo && <span className="mt-1 block text-xs muted">Ha una rotazione di {team.settings.ciclo.sequenza.length} giorni che riempie i piani nuovi: si vede e si cambia da un piano, in Strumenti, «Riempi con un ciclo».</span>}
      </div>

      {farm && (<>
        <h2 className="h2 mb-2">Apertura e copertura</h2>
        <p className="mb-2 text-sm muted">Il piano segnala le mezz'ore in cui ci sono meno persone del minimo; nessuno in farmacia è sempre un errore.</p>
        <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Apre"><input type="time" step={1800} className="input" value={f.open} onChange={(e) => { setF({ ...f, open: e.target.value }); setSaved(false); }} /></Field>
          <Field label="Chiude"><input type="time" step={1800} className="input" value={f.close} onChange={(e) => { setF({ ...f, close: e.target.value }); setSaved(false); }} /></Field>
          <Field label="Pausa pranzo dalle"><input type="time" step={1800} className="input" value={f.lunch_from} onChange={(e) => { setF({ ...f, lunch_from: e.target.value }); setSaved(false); }} /></Field>
          <Field label="alle"><input type="time" step={1800} className="input" value={f.lunch_to} onChange={(e) => { setF({ ...f, lunch_to: e.target.value }); setSaved(false); }} /></Field>
          <Field label="Persone in farmacia" hint="negli orari normali, di solito 2"><input type="number" min={1} max={10} className="input" value={f.min_people} onChange={(e) => { setF({ ...f, min_people: Number(e.target.value) }); setSaved(false); }} /></Field>
          <Field label="Pausa pranzo: persone minime" hint="almeno quante tra le due ore sopra"><input type="number" min={1} max={10} className="input" value={f.min_lunch} onChange={(e) => { const v = Number(e.target.value); setF({ ...f, min_lunch: v, max_lunch: Math.max(f.max_lunch, v) }); setSaved(false); }} /></Field>
          <Field label="Pausa pranzo: persone massime" hint="minimo 1 e massimo 1 = una sola persona"><input type="number" min={f.min_lunch} max={10} className="input" value={f.max_lunch} onChange={(e) => { const v = Number(e.target.value); setF({ ...f, max_lunch: Math.max(v, f.min_lunch) }); setSaved(false); }} /></Field>
        </div>
        <label className="mb-4 flex cursor-pointer gap-3 rounded-lg border border-line px-3 py-3">
          <input type="checkbox" className="mt-1" checked={f.reperibilita} onChange={(e) => { setF({ ...f, reperibilita: e.target.checked }); setSaved(false); }} />
          <span><span className="block font-medium">Gestisci la reperibilità</span><span className="block text-sm muted">Una persona alla volta è reperibile, a giro. Si vede nella tabella e nel resoconto; la proposta la assegna da sola.</span></span>
        </label>
        <span className="label">Giorni di apertura</span>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {["lun", "mar", "mer", "gio", "ven", "sab", "dom"].map((n, i) => (
            <button key={n} type="button" className={clsx("pick", f.open_days.includes(i + 1) && "pick-on")}
              onClick={() => { setF({ ...f, open_days: f.open_days.includes(i + 1) ? f.open_days.filter((x) => x !== i + 1) : [...f.open_days, i + 1].sort() }); setSaved(false); }}>{n}</button>
          ))}
        </div>
        <p className="mb-6 text-xs muted">Domeniche e festivi: la farmacia apre solo nelle settimane di turno, che si segnano nelle esigenze di ogni piano.</p>
      </>)}

      {fields.rules.length > 0 && <h2 className="h2 mb-2">Regole</h2>}
      <div className="list">
        {fields.rules.includes("copertura") && <Rule on={!!r.copertura} onChange={(v) => set({ copertura: v })} title="Tutti i servizi coperti" text="Ogni servizio aperto deve avere almeno le persone indicate nella scheda Servizi, più quelle in più chieste nelle esigenze." />}
        {fields.rules.includes("off_settimanale") && <Rule on={!!r.off_settimanale} onChange={(v) => set({ off_settimanale: v })} title={(r.off_giorni ?? 1) === 1 ? "Un giorno off a settimana" : `${r.off_giorni} giorni off a settimana`} text={`Si lavora ${7 - (r.off_giorni ?? 1)} giorni su 7. Le ferie non contano come off.`} />}
        {fields.rules.includes("solo_minimo") && <Rule on={!!r.solo_minimo} onChange={(v) => set({ solo_minimo: v })} title="Solo le persone che servono" text="La proposta si ferma al minimo di ogni turno e lascia liberi gli altri. Spegni per far lavorare tutti ogni giorno che non è off." />}
        {fields.rules.includes("mezza_giornata") && <Rule on={!!r.mezza_giornata} onChange={(v) => set({ mezza_giornata: v })} title="Mezza giornata prima e dopo l'off" text={`Il giorno prima dell'off si lavora solo di mattina (entro le ${r.cambio_mattina}), il giorno dopo solo dal pomeriggio: così l'off diventa quasi due giorni.`} />}
        {fields.rules.includes("completa_full_time") && <Rule on={!!r.completa_full_time} onChange={(v) => set({ completa_full_time: v })} title="I full time fanno tutti i loro servizi" text={`Ogni full time fa ${r.servizi_full} servizi al giorno anche dove il minimo è già coperto; se serve uno spezzato per arrivarci, lo fa. Spegni per lasciare un servizio solo dove basta così.`} />}
        {fields.rules.includes("spezzati") && <Rule on={!!r.spezzati} onChange={(v) => set({ spezzati: v })} title="Spezzati solo se servono, uguali per tutti" text="La proposta evita gli spezzati; se non se ne può fare a meno li divide in modo uguale tra i full time, nella settimana e su tutto il periodo." />}
      </div>

      <h2 className="h2 mb-2 mt-6">Riposo tra un giorno e l'altro</h2>
      <p className="mb-2 text-sm muted">La proposta cerca di non far chiudere la sera e riaprire la mattina dopo. È una preferenza, non un divieto: se il servizio non lo permette resta com'è e te lo segnala.</p>
      <div className="mb-6 flex flex-wrap gap-1.5">
        {([[0, "Non conta"], [10, "Almeno 10 ore"], [11, "Almeno 11 ore"], [12, "Almeno 12 ore"]] as const).map(([h, l]) => (
          <button key={h} onClick={() => set({ riposo_ore: h })} className={clsx("pick", (r.riposo_ore ?? 0) === h && "pick-on")}>{l}</button>
        ))}
      </div>

      {fields.params.length > 0 && <h2 className="h2 mb-2 mt-6">Parametri</h2>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {fields.params.includes("off_giorni") && r.off_settimanale && <Field label="Giorni off a settimana"><input type="number" min={1} max={6} className="input" value={r.off_giorni ?? 1} onChange={(e) => set({ off_giorni: Math.min(6, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} /></Field>}
        {fields.params.includes("cambio_mattina") && <Field label="Cambio mattina/pomeriggio"><input type="time" className="input" value={r.cambio_mattina} onChange={(e) => set({ cambio_mattina: e.target.value })} /></Field>}
        {fields.params.includes("pausa_spezzato") && <Field label="Pausa che fa spezzato" hint="ore"><input type="number" min={1} max={8} step={0.5} className="input" value={r.pausa_spezzato} onChange={(e) => set({ pausa_spezzato: Number(e.target.value) })} /></Field>}
        {fields.params.includes("servizi_full") && <Field label="Servizi al giorno full time"><input type="number" min={1} max={4} className="input" value={r.servizi_full} onChange={(e) => set({ servizi_full: Number(e.target.value) })} /></Field>}
        {fields.params.includes("servizi_part") && <Field label="Servizi al giorno part time"><input type="number" min={1} max={4} className="input" value={r.servizi_part} onChange={(e) => set({ servizi_part: Number(e.target.value) })} /></Field>}
      </div>

      <ErrorText error={save.error} />
      <div className="mt-4 flex items-center gap-3">
        <button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Salva le regole</button>
        {saved && <span className="text-sm muted">Salvate.</span>}
      </div>
    </div>
  );
}

function Rule({ on, onChange, title, text }: { on: boolean; onChange: (v: boolean) => void; title: string; text: string }) {
  return (
    <label className="flex cursor-pointer gap-3 px-3 py-3">
      <input type="checkbox" className="mt-1" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span><span className="block font-medium">{title}</span><span className="block text-sm muted">{text}</span></span>
    </label>
  );
}
