import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import type { Category, Team, TeamRules } from "@/types";
import { saveTeamSettings } from "@/data/api";
import { rulesFor } from "@/lib/rules";
import { ErrorText, Field } from "@/components/ui";

const CATEGORIES: { v: Category; label: string; text: string }[] = [
  { v: "hotel_ristoranti", label: "Hotel e ristoranti", text: "Servizi per ristorante (colazione, pranzo, cena), un giorno off a settimana, mezza giornata prima e dopo l'off, spezzati solo se servono." },
  { v: "generico", label: "Generico", text: "Turni liberi, un turno per persona al giorno, solo i conteggi." },
];

/** Regole di base del team: si impostano una volta e valgono per tutti i piani. */
export default function RulesTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const [cat, setCat] = useState<Category>(team.category ?? "generico");
  const [r, setR] = useState<TeamRules>(rulesFor(team.category, team.settings?.rules));
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => saveTeamSettings(team.id, { category: cat, settings: { ...(team.settings ?? {}), rules: r } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["teams"] }); setSaved(true); },
  });
  const set = (v: Partial<TeamRules>) => { setR({ ...r, ...v }); setSaved(false); };
  const changeCat = (c: Category) => { setCat(c); setR(rulesFor(c)); setSaved(false); };
  const Rule = ({ k, title, text }: { k: "copertura" | "off_settimanale" | "mezza_giornata" | "spezzati"; title: string; text: string }) => (
    <label className="flex cursor-pointer gap-3 px-3 py-3">
      <input type="checkbox" className="mt-1" checked={r[k]} onChange={(e) => set({ [k]: e.target.checked })} />
      <span><span className="block font-medium">{title}</span><span className="block text-sm muted">{text}</span></span>
    </label>
  );

  return (
    <div className="max-w-2xl">
      <p className="mb-4 text-sm muted">Le regole di base del team: si scrivono una volta e valgono per tutti i piani. Il controllo le verifica mentre compili e la proposta automatica le segue.</p>

      <h2 className="h2 mb-2">Tipo di lavoro</h2>
      <div className="mb-6 grid gap-2 sm:grid-cols-2">
        {CATEGORIES.map((c) => (
          <button key={c.v} onClick={() => changeCat(c.v)} className={clsx("rounded-lg border px-3 py-3 text-left", cat === c.v ? "border-ink bg-ink/[0.04]" : "border-line hover:bg-ink/[0.03]")}>
            <span className="block font-medium">{c.label}</span><span className="block text-xs muted">{c.text}</span>
          </button>
        ))}
      </div>

      <h2 className="h2 mb-2">Regole</h2>
      <div className="list">
        <Rule k="copertura" title="Tutti i servizi coperti" text="Ogni servizio aperto deve avere almeno le persone indicate nella scheda Servizi, più quelle in più chieste nelle esigenze." />
        <Rule k="off_settimanale" title="Un giorno off a settimana" text="Si lavora 6 giorni su 7. Le ferie non contano come off." />
        <Rule k="mezza_giornata" title="Mezza giornata prima e dopo l'off" text={`Il giorno prima dell'off si lavora solo di mattina (entro le ${r.cambio_mattina}), il giorno dopo solo dal pomeriggio: così l'off diventa quasi due giorni.`} />
        <Rule k="spezzati" title="Spezzati solo se servono, uguali per tutti" text="La proposta evita gli spezzati; se non se ne può fare a meno li divide in modo uguale tra i full time, nella settimana e su tutto il periodo." />
      </div>

      <h2 className="h2 mb-2 mt-6">Riposo tra un giorno e l'altro</h2>
      <p className="mb-2 text-sm muted">La proposta cerca di non far chiudere la sera e riaprire la mattina dopo. È una preferenza, non un divieto: se il servizio non lo permette resta com'è e te lo segnala.</p>
      <div className="mb-6 flex flex-wrap gap-1.5">
        {([[0, "Non conta"], [10, "Almeno 10 ore"], [11, "Almeno 11 ore"], [12, "Almeno 12 ore"]] as const).map(([h, l]) => (
          <button key={h} onClick={() => set({ riposo_ore: h })} className={clsx("pick", (r.riposo_ore ?? 0) === h && "pick-on")}>{l}</button>
        ))}
      </div>

      <h2 className="h2 mb-2 mt-6">Parametri</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Cambio mattina/pomeriggio"><input type="time" className="input" value={r.cambio_mattina} onChange={(e) => set({ cambio_mattina: e.target.value })} /></Field>
        <Field label="Pausa che fa spezzato" hint="ore"><input type="number" min={1} max={8} step={0.5} className="input" value={r.pausa_spezzato} onChange={(e) => set({ pausa_spezzato: Number(e.target.value) })} /></Field>
        <Field label="Servizi al giorno full time"><input type="number" min={1} max={4} className="input" value={r.servizi_full} onChange={(e) => set({ servizi_full: Number(e.target.value) })} /></Field>
        <Field label="Servizi al giorno part time"><input type="number" min={1} max={4} className="input" value={r.servizi_part} onChange={(e) => set({ servizi_part: Number(e.target.value) })} /></Field>
      </div>

      <ErrorText error={save.error} />
      <div className="mt-4 flex items-center gap-3">
        <button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Salva le regole</button>
        {saved && <span className="text-sm muted">Salvate.</span>}
      </div>
    </div>
  );
}
