import { defineConfig, devices } from "@playwright/test";

// Le prove girano sul sito costruito per la prova (npm run build:e2e) e su uno stack Supabase locale: mai su dati veri.
const sito = { baseURL: "http://localhost:5173", locale: "it-IT", timezoneId: "Europe/Rome", serviceWorkers: "block" as const };
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 3 : 2,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"]],
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: { command: "npx vite preview --outDir dist-e2e --port 5173 --strictPort", url: "http://localhost:5173", reuseExistingServer: !process.env.CI },
  projects: [
    { name: "dati", testMatch: "api/**/*.spec.ts" },
    { name: "computer", testMatch: "sito/**/*.spec.ts", use: { ...devices["Desktop Chrome"], ...sito } },
    // sul telefono le prove che contano davvero lì: navigazione, vista del membro, richieste, piano
    { name: "telefono", testMatch: "sito/**/*.spec.ts", grep: /@telefono/, use: { ...devices["Pixel 7"], ...sito } },
  ],
});
