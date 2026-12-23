// Colori dei turni: tinte da stampa, distinguibili tra loro, niente neon.
export const COLORS = [
  "#d9a21b", // ocra
  "#c04e37", // terracotta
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
  // si sceglie quello col contrasto più alto (formula WCAG)
  const lum = (...c: number[]) => { const [x, y, z] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
  const l = lum(r, g, b), dark = lum(28, 25, 22);
  return (l + 0.05) / (dark + 0.05) > 1.05 / (l + 0.05) ? "#1c1916" : "#ffffff";
}
