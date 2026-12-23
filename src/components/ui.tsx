import { useEffect, useRef, type ReactNode } from "react";
import clsx from "clsx";
import { X } from "lucide-react";
import { textOn } from "@/lib/colors";

// finestre aperte, l'ultima è quella in primo piano: solo lei risponde a Esc e al tasto Tab
const stack: object[] = [];
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), summary';

/** Finestra: dal basso sul telefono, centrata su schermi grandi. */
export function Sheet({ open, onClose, title, children, footer, wide }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const me = {};
    stack.push(me);
    const before = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(before)) box.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === "Escape") { e.stopImmediatePropagation(); close.current(); }
      if (e.key !== "Tab" || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      const first = all[0], last = all[all.length - 1], at = document.activeElement;
      if (!first) return;
      if (e.shiftKey && (at === first || at === box.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !box.current.contains(at))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("keydown", k);
      stack.splice(stack.indexOf(me), 1);
      if (before?.isConnected) before.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[#1c1916]/45" onClick={onClose} />
      <div ref={box} tabIndex={-1} className={clsx(
        "relative flex max-h-[88dvh] w-full flex-col rounded-t-xl border border-line bg-paper outline-none sm:rounded-xl",
        wide ? "sm:max-w-2xl" : "sm:max-w-md",
      )}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em]">{title}</h2>
          <button className="btn btn-ghost h-8 w-8 p-0" onClick={onClose} aria-label="Chiudi"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-4 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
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
  return <p role="alert" className="my-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{msg}</p>;
}

export function Loading() {
  return <p className="py-10 text-center text-sm muted">Caricamento…</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm muted">{children}</div>;
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[] }) {
  return (
    <div className="-mx-4 mb-5 flex overflow-x-auto border-b border-line px-4" role="tablist">
      {items.map((i) => (
        <button key={i.value} role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)}
          className={clsx("-mb-px whitespace-nowrap border-b-2 px-1 py-2.5 text-[15px] mr-4",
            value === i.value ? "border-ink font-semibold text-ink" : "border-transparent muted hover:text-ink")}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** Sigla del turno: blocco pieno del suo colore, come su un tabellone stampato. */
export function ShiftChip({ code, color, small, wide }: { code: string; color: string; small?: boolean; wide?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center justify-center rounded-[5px] font-mono font-semibold leading-none dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)]",
      small ? "h-5 min-w-[1.6rem] px-1 text-[11px]" : wide ? "h-8 w-[2.3rem] text-[13px]" : "h-7 min-w-[2.1rem] px-1.5 text-xs")}
      style={{ backgroundColor: color, color: textOn(color) }}>
      {code}
    </span>
  );
}

export function Confirm({ open, title, text, confirmLabel, danger, disabled, onConfirm, onClose }: {
  open: boolean; title: string; text: ReactNode; confirmLabel: string; danger?: boolean; disabled?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}
      footer={<><button className="btn" onClick={onClose}>Annulla</button><button className={clsx("btn", danger ? "btn-danger" : "btn-primary")} disabled={disabled} onClick={onConfirm}>{confirmLabel}</button></>}>
      <div className="text-sm">{text}</div>
    </Sheet>
  );
}

