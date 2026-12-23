# Prove end-to-end

Girano su uno stack locale (Postgres 17, Supabase Auth, PostgREST, Deno per le Edge Function), mai su dati veri. Le stesse prove girano nella CI a ogni PR e prima di ogni pubblicazione.

```bash
e2e/stack/scarica.sh ~/staffetta-bin                       # una volta: programmi a versione fissa, impronta controllata
STACK_BIN=~/staffetta-bin PG_BIN=/usr/lib/postgresql/17/bin npm run stack   # resta acceso, migrazioni da zero
npm run test:sql                                           # regole di accesso
npm run build:e2e && npx playwright test                   # tutto; oppure --project=dati|computer|telefono, -g "farmacia"
```

- `api/`: database, permessi e Edge Function, chiamati direttamente come farebbe chi vuole aggirare il sito.
- `sito/`: ogni funzione usata dal browser. Quelle con `@telefono` nel titolo girano anche su uno schermo da telefono.
- `sito/qualita.spec.ts`: accessibilità WCAG AA nei due temi, nessun errore in console, funzionamento senza rete.
- `aiuto.ts`: crea utenti, team, piani e turni. Ogni prova si crea i suoi: possono girare insieme e in qualunque ordine.

Regole:
- una funzione nuova o un difetto corretto arrivano insieme alla loro prova;
- dopo una modifica al sito serve di nuovo `npm run build:e2e`;
- nessun nome o indirizzo vero: il repo è pubblico;
- ordine di rilascio: migrazione, poi Edge Function, poi unione su `main`. Se la migrazione manca la CI non pubblica.
