import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Pubblicato su GitHub Pages in radice (https://staffettaturni.github.io/); BASE per un percorso diverso.
export default defineConfig(({ mode }) => {
  // Sviluppo e prove usano lo stack locale (e2e/stack/locale.mjs), mai il database vero: quello è solo in .env.production.
  if (mode === "development" || mode === "e2e") {
    const file = path.resolve(import.meta.dirname, "e2e/.stack.json");
    if (existsSync(file)) {
      const s = JSON.parse(readFileSync(file, "utf8"));
      process.env.VITE_SUPABASE_URL = s.url;
      process.env.VITE_SUPABASE_KEY = s.anon;
    } else if (!process.env.VITE_SUPABASE_URL) throw new Error("Prima avvia lo stack locale: npm run stack (vedi e2e/LEGGIMI.md)");
  }
  return {
    base: process.env.BASE ?? "/",
    plugins: [react()],
    build: { chunkSizeWarningLimit: 700 },
    resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  };
});
