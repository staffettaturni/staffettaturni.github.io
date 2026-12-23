import type { Config } from "tailwindcss";

// Carta e inchiostro: neutri caldi, un solo colore di segnale (il testimone).
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "media",
  theme: {
    extend: {
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        display: ['"Bricolage Grotesque Variable"', "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        paper: v("paper"),
        card: v("card"),
        ink: v("ink"),
        sub: v("sub"),
        line: v("line"),
        signal: v("signal"),
        onsignal: v("onsignal"),
        // neutri caldi al posto del grigio freddo
        zinc: {
          50: "#f7f4ee", 100: "#efeae1", 200: "#e2dbcf", 300: "#cfc6b7", 400: "#a89f90",
          500: "#7d7568", 600: "#5c554a", 700: "#433d35", 800: "#2e2a25", 900: "#1f1c19", 950: "#151311",
        },
      },
    },
  },
} satisfies Config;
