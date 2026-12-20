import type { Config } from "tailwindcss";

// Stile sobrio: grigi neutri, un solo colore d'accento, niente sfumature.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "media",
  theme: {
    extend: {
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      colors: {
        accent: { DEFAULT: "#1d4ed8", fg: "#ffffff" },
      },
    },
  },
} satisfies Config;
