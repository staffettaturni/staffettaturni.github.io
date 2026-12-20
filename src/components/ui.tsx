import { useEffect, type ReactNode } from "react";
import clsx from "clsx";
import { X } from "lucide-react";

/** Finestra: dal basso sul telefono, centrata su schermi grandi. */
export function Sheet({ open, onClose, title, children, footer, wide }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className={clsx(
        "relative flex max-h-[88dvh] w-full flex-col rounded-t-xl border border-zinc-200 bg-white sm:rounded-xl dark:border-zinc-800 dark:bg-zinc-950",
        wide ? "sm:max-w-2xl" : "sm:max-w-md",
      )}>
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="btn btn-ghost h-8 w-8 p-0" onClick={onClose} aria-label="Chiudi"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-4 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-zinc-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-zinc-800">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="mb-3 block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs muted">{hint}</span>}
    </label>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <p className="my-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{msg}</p>;
}

export function Loading() {
  return <p className="py-10 text-center text-sm muted">Caricamento…</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm muted dark:border-zinc-700">{children}</div>;
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[] }) {
  return (
    <div className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-zinc-200 px-4 dark:border-zinc-800" role="tablist">
      {items.map((i) => (
        <button key={i.value} role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)}
          className={clsx("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm",
            value === i.value ? "border-accent font-medium text-zinc-900 dark:border-blue-500 dark:text-zinc-50" : "border-transparent muted hover:text-zinc-800 dark:hover:text-zinc-200")}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** Etichetta del turno: sigla su fondo del suo colore, testo leggibile. */
export function ShiftChip({ code, color, small, muted }: { code: string; color: string; small?: boolean; muted?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center justify-center rounded font-semibold tnum text-[color:var(--cd)] dark:text-[color:var(--cl)]", small ? "h-5 min-w-[1.5rem] px-1 text-[11px]" : "h-7 min-w-[2rem] px-1.5 text-xs", muted && "opacity-60")}
      style={{ backgroundColor: color + "26", boxShadow: `inset 0 0 0 1px ${color}55`, ["--cd" as string]: mix(color, 0.62, 0), ["--cl" as string]: mix(color, 0.55, 255) }}>
      {code}
    </span>
  );
}

/** Colore del testo: verso il nero sul chiaro, verso il bianco sullo scuro. */
function mix(hex: string, keep: number, toward: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * keep + toward * (1 - keep)).toString(16).padStart(2, "0");
  return `#${f((n >> 16) & 255)}${f((n >> 8) & 255)}${f(n & 255)}`;
}

export function Confirm({ open, title, text, confirmLabel, danger, onConfirm, onClose }: {
  open: boolean; title: string; text: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}
      footer={<><button className="btn" onClick={onClose}>Annulla</button><button className={clsx("btn", danger ? "btn-danger" : "btn-primary")} onClick={onConfirm}>{confirmLabel}</button></>}>
      <div className="text-sm">{text}</div>
    </Sheet>
  );
}

