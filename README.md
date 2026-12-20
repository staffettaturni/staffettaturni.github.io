# Staffetta

Turni del team, semplici da fare e da condividere.

Staffetta è per chi organizza i turni di un team piccolo (5-30 persone) che lavora per fasce orarie, anche 7 giorni su 7 e 24 ore su 24: service desk, ristoranti, negozi, reparti.

- **Planner:** crea il team da un modello (7x24 a tre turni, pranzo e cena, negozio), aggiunge le persone, riempie il mese toccando le caselle o ripetendo un ciclo, vede quante persone ci sono in ogni turno, pubblica.
- **Membri:** vedono i propri turni e il piano del team, e li aggiungono al calendario.
- **Link di sola lettura:** chi non ha un account apre il piano da un link, sceglie il proprio nome e scarica i turni nel calendario.
- **I dati non si cancellano mai:** «elimina» archivia, le versioni pubblicate non si modificano, ogni modifica resta nel registro.

## Come è fatta

- Sito statico (Vite, React, TypeScript, Tailwind) pubblicato su GitHub Pages.
- Dati su Supabase (Postgres in UE, accesso con un codice via mail, regole di accesso con Row Level Security). Schema e regole sono in `supabase/migrations/`.
- I componenti non parlano con Supabase direttamente: passano da `src/data/api.ts`.

## Sviluppo

```bash
npm ci
npm run dev        # sito in locale
npm run lint && npm run typecheck && npm test && npm run build
```

Le migrazioni si applicano con `scripts/migra.sh` (credenziali del database nell'ambiente, mai nel repo). I test delle regole di accesso sono in `supabase/tests/rls_test.sql`: girano in una transazione annullata.

Documenti: `docs/BRIEF.md` (cosa deve fare), `docs/DECISIONI.md` (scelte), `docs/SUPABASE.md` (configurazione), `docs/PRIVACY.md` (bozza dell'informativa).
