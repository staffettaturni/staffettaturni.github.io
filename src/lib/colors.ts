// Colori dei turni: tinte da stampa, distinguibili tra loro, niente neon.
export const COLORS = [
  "#d9a21b", // ocra
  "#c8553d", // terracotta
  "#a63d40", // rosso mattone
  "#d17a8f", // rosa antico
  "#7b4b94", // prugna
  "#3d5a98", // indaco
  "#2e3250", // notte
  "#1f7a8c", // petrolio
  "#6a994e", // salvia
  "#8a8635", // oliva
  "#c2a878", // sabbia
  "#5b6770", // ardesia
];

/** Testo leggibile sopra un colore pieno. */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return l > 0.62 ? "#1c1916" : "#ffffff";
}
