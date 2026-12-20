# Brief di sviluppo: app dei turni v1 (sito web + Supabase)

> Nome **Staffetta**: usalo in un unico punto di configurazione, così si cambia in un colpo solo.
> Decisioni del 20/12/2026: app generica (nessun settore), semplicissima e flessibile; sito su **GitHub Pages**, dati su **Supabase** con utenti, e **i dati dei turni non si cancellano mai**; prova per un periodo, poi si decide in base ai volumi. Il Play Store (Android) viene dopo, con lo stesso codice.

## Obiettivo

Un'app per chi **organizza i turni** di un team piccolo (5-30 persone) che lavora per fasce orarie, anche 7x24. È soprattutto per il planner; chi riceve i turni li vede, li filtra e li porta nel calendario.

Casi reali da cui partire (sono le «interviste» di validazione):
1. **Service desk 7x24:** n persone, 3 turni da 8 ore (06-14, 14-22, 22-06), nessuna differenza tra festivi e feriali; il planner tiene d'occhio che ogni fascia abbia almeno 2 persone. Più un piano di **reperibilità** per le ore non lavorative.
2. **Ristorazione:** più **servizi** (Ristorante 1, 2, 3, oppure Sala e Cucina) da coprire con un certo numero di persone; il planner può dividere un servizio in due turni sfalsati (es. Pranzo A 11-15, Pranzo B 12-16).

## Funzioni della v1

### Planner
1. **Team:** crea un team e ne è planner (admin). Un utente può stare in più team, con ruoli diversi.
2. **Persone:** nome, cognome facoltativo, contatto facoltativo (mail o telefono). Una persona esiste nel team anche **senza account**; se poi si registra, il planner (o un invito) la collega al suo utente.
3. **Tipi di turno:** nome, sigla (1-3 caratteri), colore, orario di inizio e fine. Possono **attraversare la mezzanotte** (22-06) e avere una **seconda parte** (turno spezzato, es. 11-15 e 19-23). Un flag «conta come lavoro» (falso per reperibilità, riposo, ferie). Turni speciali senza orario: Riposo, Ferie, Smonto.
4. **Servizi (facoltativi):** elenco libero (Ristorante 1, Sala…). Se il team non ne ha, l'interfaccia non li mostra.
5. **Modelli pronti alla creazione del team:** «7x24 a 3 turni (06-14, 14-22, 22-06)», «Pranzo e cena», «Negozio: apertura e chiusura», «Vuoto». Creano solo tipi di turno modificabili.
6. **Piano:** periodo (settimana o mese). Griglia giorni × persone: tocco su una casella → scelta rapida del turno (e del servizio se ci sono). Tocco prolungato o selezione multipla per riempire più caselle.
7. **Riempi con un ciclo:** il planner scrive una sequenza (es. M-M-P-P-N-Smonto-Riposo), sceglie le persone e lo sfasamento tra loro; l'app riempie il periodo. Si può poi ritoccare a mano.
8. **Copia la settimana/il mese precedente.**
9. **Copertura senza blocchi:** sotto ogni giorno, per ogni fascia (e per servizio se ci sono) il numero di persone presenti. Solo informazione, **nessun vincolo bloccante e nessun avviso rosso nella v1** (i limiti li valuta il planner a occhio). Struttura il codice in modo che limiti facoltativi si possano aggiungere dopo.
10. **Bozza e pubblicazione:** il piano si modifica in bozza; «Pubblica» crea una **versione** immutabile (1, 2, 3…). I membri vedono solo l'ultima versione pubblicata, con evidenziate le differenze rispetto alla precedente.
11. **Totali** per persona nel periodo: ore lavorate, notti, turni per tipo. (Le ore devono essere giuste anche nelle notti del cambio d'ora legale/solare.)

### Membro (turnista)
1. **I miei turni:** elenco e calendario dei propri turni pubblicati, in tutti i team.
2. **Piano del team** in sola lettura, con filtro «solo i miei».
3. **Aggiungi al calendario:** file `.ics` della versione pubblicata (tutti i propri turni del periodo), apribile da Google Calendar, Android, iPhone e PC. (Un feed `.ics` in abbonamento che si aggiorna da solo è un'ottima v2: progetta i dati perché sia possibile.)

### Condivisione con un link
- Il planner può generare per un piano pubblicato un **link di sola lettura** (token casuale lungo, revocabile) che si apre **senza account**: mostra il piano, il filtro per persona e «Aggiungi al calendario» (.ics per la persona scelta).
- Il link si risolve con una funzione Postgres `security definer` che restituisce solo lo snapshot pubblicato; nessun accesso diretto alle tabelle per gli anonimi.

### Fuori dalla v1
Vincoli e avvisi di copertura, controlli di legge (riposi, notti di fila), proposta automatica dei turni, scambi di turno tra colleghi, notifiche push, app Android (Capacitor, fase 2), pagamenti, inglese.

## Architettura

- **Frontend:** Vite + React + TypeScript + Tailwind + React Query. **Sito statico** su GitHub Pages: router con hash (`HashRouter`) o fallback 404 per le rotte. Installabile come PWA (manifest + service worker per la shell; i dati restano online).
- **Mobile prima di tutto:** sul telefono la vista principale è il giorno (fasce → persone) e la settimana per persona; la griglia completa giorni × persone deve restare usabile in orizzontale e comoda su tablet e PC.
- **Supabase:** Postgres in regione **UE (Francoforte)**, Supabase Auth, Row Level Security su **ogni** tabella. Schema, policy e funzioni come **migrazioni SQL nel repo** (`supabase/migrations/`), applicabili con la Supabase CLI; nessuna modifica fatta a mano dalla dashboard.
- **Login:** mail con **codice OTP a 6 cifre** (niente password da gestire; il magic link funziona male con la PWA installata su iPhone). Documenta la scelta in `DECISIONI.md`.
- **Chiavi:** nel sito solo l'URL del progetto e la chiave pubblica `anon` (pubblica per costruzione: protegge la RLS). La chiave `service_role` **mai** nel repo, nel sito o nella CI.
- **Un solo strato dati** (`DataStore`/servizi tipizzati) tra componenti e Supabase, come in CheckPoint: i componenti non chiamano `supabase.from(...)` direttamente. Questo serve anche a impacchettare l'app Android dopo senza riscritture.
- **Fuso orario:** Europe/Rome. Ogni assegnazione è (data del giorno di inizio, tipo di turno); gli istanti reali si calcolano dal tipo di turno, gestendo mezzanotte e cambio d'ora.

## Dati: mai cancellati

I dati dei turni non si cancellano mai.
- Ogni tabella ha `id uuid`, `created_at`, `updated_at`, `created_by`, `deleted_at` (**cancellazione logica**). L'interfaccia «elimina» imposta `deleted_at`; un cestino permette di ripristinare.
- **Nessun permesso `DELETE`** per i ruoli `anon` e `authenticated` (né in policy né in grant). Test automatico che lo verifica.
- Le **versioni pubblicate** dei piani sono snapshot immutabili (tabella `plan_versions` con lo snapshot in `jsonb` e il numero di versione): niente `UPDATE` né `DELETE` per nessun ruolo applicativo.
- **Registro delle modifiche** (`audit_log`) riempito da trigger: chi, quando, tabella, id, prima e dopo.
- Tabelle minime: `teams`, `team_memberships` (utente, team, ruolo planner/membro), `people` (persona del team, `user_id` facoltativo), `shift_types`, `services`, `plans`, `assignments` (piano, persona, data, tipo di turno, servizio facoltativo, nota breve), `plan_versions`, `share_links`, `audit_log`.
- **Eccezione legale da progettare subito:** la cancellazione dell'account su richiesta dell'utente è obbligatoria (GDPR e regole del Play Store per le app con account). Non si cancellano i turni: si **anonimizza** la persona (nome sostituito da «Ex membro N», contatto e collegamento all'utente tolti) e si elimina l'utente di Auth. Scrivilo in `DECISIONI.md` e nella privacy.
- Il backup notturno del database lo fa un server esterno con pg_dump: non serve codice nell'app, ma **niente** che lo impedisca (niente estensioni esotiche, tutto in migrazioni).

## Sicurezza e privacy

- RLS: un utente vede solo i team di cui fa parte; solo i planner scrivono persone, turni, servizi, piani e pubblicazioni; i membri leggono solo le versioni pubblicate. Test delle policy con utenti diversi (planner, membro, estraneo, anonimo) su Supabase locale nella CI.
- Dati minimi sulle persone: nome e contatto facoltativo. **Mai il motivo di un'assenza** (ferie, malattia e simili restano solo «Assente» se il team lo vuole, senza dettagli sanitari).
- Nessuna analytics, nessun SDK di terzi oltre a Supabase. CSP che permette solo il dominio del progetto Supabase.
- Non loggare dati personali in console.
- Fixture e dati di prova **sintetici**; nessun dato personale reale.

## Qualità

- `lint`, `typecheck`, `test`, `build` verdi in GitHub Actions; deploy automatico su GitHub Pages da `main`.
- Test unitari: riempimento con ciclo, turni a cavallo della mezzanotte, turni spezzati, ore nel cambio d'ora (ultima domenica di marzo e di ottobre), conteggi di copertura, differenze tra versioni, generazione `.ics` (valida, fuso orario corretto).
- Test delle policy RLS e del divieto di `DELETE`.
- Test e2e (Playwright) dei due casi reali: creare il 7x24 a 3 turni con un ciclo per un mese, pubblicare, aprire il link, scaricare l'`.ics`; creare un ristorante con due servizi e un servizio diviso.
- Viewport di riferimento: telefono stretto (360 px), tablet, PC. Accessibilità di base, tema chiaro e scuro.

## Documentazione in `docs/`

- `PIANO.md` per primo, prima del codice: ordine delle PR e rischi.
- `DECISIONI.md`: ogni scelta non ovvia, numerata (D-1, D-2…).
- `SUPABASE.md`: come si crea il progetto, come si applicano le migrazioni, quali impostazioni di Auth (OTP, durata della sessione, URL del sito), limiti del piano gratuito (pausa dopo una settimana senza attività, nessun backup automatico, 500 MB) da **verificare** al momento.
- `PRIVACY.md`: bozza d'informativa (titolare, dati trattati, dove stanno, per quanto, come si cancella l'account); segnalare che è da far rivedere.
- `RILASCIO.md`: deploy su Pages, versionamento, checklist; sezione per la fase Android (Capacitor) e per il Play Store (sicurezza dei dati, cancellazione dell'account), da verificare al momento.
- `README.md`.

## Modalità di lavoro

- Rami e PR piccole, nell'ordine di `PIANO.md`; ogni PR lascia il progetto compilabile e testato.
- Nessuna credenziale nel repo né richiesta in chat; l'URL e la chiave `anon` del progetto Supabase arrivano come variabili di build (secret di GitHub Actions).
- Dipendenze con licenza compatibile, elencate in `docs/LICENZE.md`.
- Alla fine: riepilogo di cosa è fatto, cosa no, rischi aperti, cosa deve fare una persona a mano.

## Definizione di completato

Dal sito su GitHub Pages un planner si registra con il codice via mail, crea un team con il modello «7x24 a 3 turni», aggiunge 6 persone, riempie un mese con un ciclo, vede i conteggi per fascia, pubblica, manda il link; chi apre il link vede il piano e scarica il proprio `.ics`; un membro registrato vede «I miei turni». Nessun ruolo applicativo può cancellare righe, le policy RLS sono testate, la CI è verde e i documenti in `docs/` ci sono.
