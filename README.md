# Staffetta

Turni del team, semplici da fare e da condividere.

Staffetta è per chi organizza i turni di un team piccolo (5-30 persone) che lavora per fasce orarie, anche 7 giorni su 7 e 24 ore su 24: service desk, ristoranti, negozi, reparti.

- **Planner:** crea il team da un catalogo di modelli (forze dell'ordine, sanità, trasporti, fabbriche, negozi, hotel, uffici, scuole), aggiunge le persone, riempie il mese toccando le caselle o ripetendo un ciclo, vede quante persone ci sono in ogni turno, pubblica.
- **Membri:** vedono i propri turni e il piano del team, e li aggiungono al calendario.
- **Si entra solo su invito:** nessun link pubblico ai turni; chi pianifica usa anche un codice dell'app Authenticator.
- **I dati non si cancellano mai:** «elimina» archivia, le versioni pubblicate non si modificano, ogni modifica resta nel registro.

## Come è fatta

- Sito statico (Vite, React, TypeScript, Tailwind) pubblicato su GitHub Pages.
- Dati su Supabase (Postgres in UE, accesso con password e, per chi pianifica, codice Authenticator; regole di accesso con Row Level Security). Schema e regole sono in `supabase/migrations/`.
- I componenti non parlano con Supabase direttamente: passano da `src/data/api.ts`.

## Sviluppo

```bash
npm ci
npm run dev        # sito in locale
npm run lint && npm run typecheck && npm test && npm run build
```

Le migrazioni si applicano con `scripts/migra.sh` (credenziali del database nell'ambiente, mai nel repo). I test delle regole di accesso sono in `supabase/tests/`: girano in una transazione annullata.

## Prove e pubblicazione

Le prove end-to-end (`e2e/LEGGIMI.md`) girano su uno stack locale con gli stessi programmi di Supabase, mai su dati veri. A ogni PR la CI controlla codice, prove unitarie, regole di accesso, prove end-to-end su computer e telefono, dipendenze, segreti e analisi di sicurezza. Da `main` il sito si pubblica solo se passa tutto e se il database ha già le migrazioni che servono; poi si verifica che in linea ci sia proprio quella versione.

Documenti: `docs/BRIEF.md` (cosa deve fare), `docs/DECISIONI.md` (scelte), `docs/SUPABASE.md` (configurazione), `docs/PRIVACY.md` (bozza dell'informativa).
