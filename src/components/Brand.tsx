/** Marchio: due testimoni che si passano il turno, e il nome in minuscolo. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="rgb(var(--signal))" />
      <g transform="rotate(-32 32 32)">
        <rect x="9" y="26.5" width="27" height="11" rx="5.5" fill="#f5f1ea" />
        <rect x="29" y="26.5" width="26" height="11" rx="5.5" fill="#1c1916" />
      </g>
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <Mark />
      <span className="font-display text-[21px] font-extrabold lowercase leading-none tracking-[-0.035em]">staffetta</span>
    </span>
  );
}
