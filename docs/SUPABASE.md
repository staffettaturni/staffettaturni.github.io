# Supabase

- Progetto `staffetta`, regione `eu-central-1` (Francoforte), piano gratuito.
- **Migrazioni:** file in `supabase/migrations/`, applicati in ordine con `scripts/migra.sh` e registrati in `supabase_migrations.schema_migrations` (lo stesso registro della Supabase CLI). Niente modifiche a mano dalla dashboard.
- **Test delle regole:** `psql … -f supabase/tests/rls_test.sql` (transazione annullata, non lascia dati).
- **Auth:** accesso via mail con codice di 6 cifre (scadenza 15 minuti); `site_url` = indirizzo del sito su GitHub Pages; iscrizione aperta.
- **Mail:** il fornitore standard di Supabase manda solo agli indirizzi dei membri dell'organizzazione Supabase e al massimo 2 mail all'ora, e non permette di cambiare i modelli. Per aprire il sito ad altri serve un **SMTP proprio** (impostazioni Auth → SMTP); poi si mettono i modelli in italiano con il codice `{{ .Token }}`.
- **Limiti del piano gratuito** (da ricontrollare): progetto in pausa dopo una settimana senza attività, nessun backup automatico, 500 MB di database. Il backup notturno esterno con `pg_dump` fa anche da attività.
