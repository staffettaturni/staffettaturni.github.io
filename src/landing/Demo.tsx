import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { textOn } from "@/lib/colors";

// Demo della vetrina: dati inventati, nessun collegamento al database.
const DAYS = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];
const TYPES: Record<string, { name: string; color: string }> = {
  C: { name: "Colazione", color: "#e9c46a" },
  P: { name: "Pranzo", color: "#2a9d8f" },
  S: { name: "Cena", color: "#3d5a98" },
  R: { name: "Riposo", color: "#c04e37" },
};
const PEOPLE = ["Ada", "Bruno", "Carla", "Dario", "Elsa"];
const PLAN = [
  ["CP", "S", "CP", "R", "S", "CP", "S"],
  ["S", "CP", "R", "S", "CP", "S", "R"],
  ["R", "S", "S", "CP", "S", "R", "CP"],
  ["CP", "R", "CP", "S", "R", "CP", "S"],
  ["S", "CP", "S", "R", "CP", "S", "CP"],
];
const STEPS = [
  { title: "Dici cosa serve", text: "Quante persone per ogni servizio, chi chiede riposo, quando c'è un evento." },
  { title: "Premi Proponi", text: "La settimana si compila da sola rispettando riposi e disponibilità." },
  { title: "Controlli e ritocchi", text: "Se qualcosa non torna lo vedi subito. Tocchi una casella e la cambi." },
  { title: "Ognuno ha i suoi turni", text: "Pubblichi e ciascuno li vede sul telefono, anche nel suo calendario." },
];

function Chip({ code, delay }: { code: string; delay: number }) {
  const t = TYPES[code];
  return (
    <span className="demo-pop flex h-5 w-full items-center justify-center rounded-[4px] font-mono text-[11px] font-semibold"
      style={{ background: t.color, color: textOn(t.color), animationDelay: `${delay}ms` }}>{code}</span>
  );
}

export default function Demo() {
  const [step, setStep] = useState(1);
  const [auto, setAuto] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [plan, setPlan] = useState(PLAN);

  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), step === 1 ? 4200 : 3400);
    return () => clearTimeout(t);
  }, [step, auto]);

  const go = (i: number) => { setAuto(false); setStep(i); };
  const toggle = (r: number, d: number) => {
    setAuto(false);
    const order = ["CP", "S", "R", ""];
    setPlan((p) => p.map((row, i) => (i !== r ? row : row.map((c, j) => (j !== d ? c : order[(order.indexOf(c) + 1) % order.length])))));
  };
  // controllo vero sulla demo: ogni giorno servono almeno due persone a cena
  const short = useMemo(() => DAYS.map((_, d) => plan.filter((row) => row[d].includes("S")).length < 2), [plan]);

  return (
    <div>
      <div className="card overflow-hidden shadow-[0_30px_60px_-30px_rgb(28_25_22/0.35)]">
        <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
          <span className="font-display text-sm font-bold">Sala · questa settimana</span>
          <span className={clsx("rounded-md px-2.5 py-1 text-xs font-semibold transition-colors", step === 1 ? "demo-press bg-signal text-onsignal" : step === 3 ? "bg-ink text-paper" : "border border-line")}>
            {step === 3 ? "Pubblicato" : "Proponi"}
          </span>
        </div>

        {step === 3 ? (
          <div className="flex justify-center px-4 py-5">
            <div className="demo-up w-full max-w-[250px] rounded-[26px] border border-line bg-paper p-3">
              <div className="mx-auto mb-3 h-1.5 w-14 rounded-full bg-line" />
              <p className="font-display text-base font-bold">I miei turni</p>
              <ul className="mt-2 space-y-1.5">
                {plan[0].slice(0, 4).map((c, d) => (
                  <li key={d} className="demo-up flex items-center gap-2 rounded-md border border-line bg-card px-2 py-1.5 text-xs" style={{ animationDelay: `${d * 140}ms` }}>
                    <span className="w-8 capitalize text-sub">{DAYS[d]}</span>
                    <span className="font-medium">{(c || "R").split("").map((x) => TYPES[x].name).join(" e ")}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-[54px_repeat(7,minmax(0,1fr))] text-center text-[11px]">
            <div />
            {DAYS.map((d) => <div key={d} className="border-l border-line py-1.5 capitalize text-sub">{d}</div>)}
            {PEOPLE.map((p, r) => (
              <div key={p} className="contents">
                <div className="flex items-center border-t border-line px-2 text-left text-xs font-medium">{p}</div>
                {DAYS.map((_, d) => (
                  <button key={d} type="button" aria-label={`${p}, ${DAYS[d]}: cambia turno`} onClick={() => toggle(r, d)}
                    className="flex h-12 flex-col items-center justify-center gap-0.5 border-l border-t border-line px-1 hover:bg-ink/5">
                    <span aria-hidden="true" className="contents">{step === 0
                      ? (r === 2 && d === 0) || (r === 3 && d === 4) ? <Chip code="R" delay={200 + r * 200} /> : null
                      : plan[r][d].split("").map((c) => <Chip key={c} code={c} delay={step === 1 ? d * 180 + r * 90 : 0} />)}</span>
                  </button>
                ))}
              </div>
            ))}
            <div className="border-t border-line bg-ink/[0.04] px-2 py-1.5 text-left text-[10px] text-sub">Cene</div>
            {DAYS.map((_, d) => {
              const n = plan.filter((row) => row[d].includes("S")).length;
              return <div key={d} className={clsx("border-l border-t border-line py-1.5 font-mono", step >= 1 && short[d] ? "cov-short" : "bg-ink/[0.04] text-sub")}>{step === 0 ? "–" : `${n}/2`}</div>;
            })}
          </div>
        )}
      </div>

      <ol className="mt-4 grid grid-cols-4 gap-1.5">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <button type="button" onClick={() => go(i)} className="w-full text-left" aria-current={i === step}>
              <span className={clsx("block h-[3px] rounded-full transition-colors", i === step ? "bg-signal" : "bg-line")} />
              <span className={clsx("mt-1.5 hidden text-xs font-medium sm:block", i === step ? "text-ink" : "text-sub")}>{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-2 min-h-[2.75rem] text-sm muted" aria-live="polite"><strong className="text-ink sm:hidden">{STEPS[step].title}. </strong>{STEPS[step].text}</p>
    </div>
  );
}
