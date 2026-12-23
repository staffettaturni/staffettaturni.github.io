# Prove end-to-end

Girano su uno stack Supabase locale, mai su dati veri.

1. Stack senza Docker: `STACK_BIN=<cartella con auth, migrations, postgrest, deno> PG_BIN=<bin di Postgres> node e2e/stack/locale.mjs`
2. `npx playwright test --project=dati` (database, permessi, Edge Function)

## Stato al 23/12/2026 (ramo `revisione-e2e`, lavoro in corso)

Fatto: stack locale, `e2e/api`, migrazione 0020, correzioni a `admin-users` e `contact`.

Da fare:
- sito: usare le RPC nuove `write_cells` (al posto di `setCells`/`setFarmaciaCells`) e `latest_versions`; errore di rete che fa uscire; cache da svuotare al cambio utente; data svuotata che fa cadere la pagina; ErrorBoundary; Esc e focus nelle finestre; notifiche segnate lette a ogni render; `?tab=` da planner mostrato ai membri; messaggi in inglese; testi superati sui link; service worker; `.env.development` sul database di produzione
- script `build:e2e` e prove del sito in `e2e/sito` (la cartella è vuota)
- CI: prove, test SQL da zero, controllo Deno, gitleaks, Dependabot, pubblicazione solo se tutto passa
- produzione: prima la migrazione 0020, poi le funzioni, poi il sito
