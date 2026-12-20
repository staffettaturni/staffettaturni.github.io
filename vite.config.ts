import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";

// Pubblicato su GitHub Pages in radice (https://staffettaturni.github.io/); BASE per un percorso diverso.
export default defineConfig({
  base: process.env.BASE ?? "/",
  plugins: [react()],
  build: { chunkSizeWarningLimit: 700 },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
