import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";

// Pubblicato su GitHub Pages sotto /staffetta/ (o su un dominio proprio con BASE=/)
export default defineConfig({
  base: process.env.BASE ?? "/staffetta/",
  plugins: [react()],
  build: { chunkSizeWarningLimit: 700 },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
