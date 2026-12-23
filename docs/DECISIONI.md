# Decisioni

- **D-1 Sito + Supabase, non dati sul dispositivo.** I dati di turni e persone stanno su Supabase (Postgres, regione UE Francoforte). Il Play Store viene dopo con lo stesso codice.
- **D-2 I dati non si cancellano mai.** Ogni tabella ha `deleted_at`; il trigger `no_delete` blocca ogni `DELETE` fisico, anche dell'amministratore; nessun permesso `DELETE` agli utenti. Le versioni pubblicate (`plan_versions`) non si modificano; il registro `audit_log` accetta solo inserimenti.
- **D-3 Unica eccezione: la cancellazione dell'account** (GDPR e regole degli store). `delete_my_account()` anonimizza la persona («Ex membro» più quattro caratteri dell'id), anche nelle versioni pubblicate, e cancella l'utente di Auth. I turni restano.
- **D-4 Accesso con codice via mail**, senza password. Il codice funziona anche con il sito installato su iPhone, dove il link magico si apre in Safari e non nell'app. Finché la mail è quella standard di Supabase arriva un link: il sito accetta anche quello.
- **D-5 Una casella per persona e giorno in un piano.** La reperibilità si fa con un piano a parte, come in uso nei team che l'hanno chiesta.
- **D-6 Nessun vincolo sulla copertura nella v1.** Il planner vede solo quante persone ci sono per turno (e per servizio); i limiti li valuta a occhio. I vincoli facoltativi si aggiungeranno dopo.
- **D-7 Bozza e versioni.** Il planner modifica la bozza; «Pubblica» crea una versione immutabile. Membri e link vedono solo l'ultima versione pubblicata, con evidenziate le caselle cambiate rispetto alla precedente.
- **D-8 Link di sola lettura** con token casuale di 48 caratteri esadecimali, revocabile; si apre con la funzione `get_shared_plan` (`security definer`), senza accesso diretto alle tabelle per gli anonimi. Il link non contiene i contatti delle persone.
- **D-9 Calendario con file .ics**, non con un abbonamento. UID stabili per persona e giorno: reimportando una versione nuova gli eventi cambiati si aggiornano; quelli tolti vanno cancellati a mano. L'abbonamento che si aggiorna da solo è un'idea per la v2.
- **D-10 Ore reali.** Gli orari si calcolano nel fuso di Roma: una notte 22-06 dura 7 ore a fine marzo e 9 a fine ottobre.
- **D-11 Notte** = turno di lavoro che tocca la fascia 00:00-05:00.
- **D-12 Router con l'hash** (`#/…`): GitHub Pages non gestisce le rotte di un'app a pagina singola.
- **D-13 Stile sobrio:** grigi neutri, un solo colore d'accento, niente sfumature né decorazioni; tema chiaro e scuro dal sistema.
- **D-14 Chiave pubblicabile nel sito.** `VITE_SUPABASE_KEY` è la chiave «publishable», pubblica per costruzione: i dati li protegge la RLS. La chiave segreta non entra mai nel repo, nel sito o nella CI.

## D-15 Accesso senza mail: nome utente, password, Authenticator (20/12/2026)
- Niente SMTP: l'account ha un indirizzo interno `nomeutente@utenti.staffetta.invalid` che non riceve mai posta; si entra con nome utente e password.
- Iscrizione chiusa. Gli account li crea il superamministratore (pannello Utenti) o un planner per le persone del suo team (scheda Account del team), con password provvisoria da cambiare al primo accesso.
- Superamministratore, chi può creare team e i planner: app Authenticator obbligatoria (TOTP di Supabase). Il database lo impone: senza sessione `aal2` un planner legge solo come membro e non scrive nulla.
- Membri: solo password. Utenti sospesi: bloccati sia al login (ban) sia nel database.
- La funzione `admin-users` (Edge Function, chiave di servizio) è l'unico punto che crea account, reimposta password e azzera l'Authenticator.
- Gli inviti con link sono ritirati (funzioni revocate, tabella lasciata: i dati non si cancellano).

## D-16 La mail è il nome utente; l'amministratore gestisce tutto (20/12/2026)
- Si entra con mail e password, solo su invito dell'amministratore (o di un planner, per i membri del suo team). Supabase non manda mail: gli account nascono già confermati e le credenziali provvisorie si consegnano a mano.
- Authenticator obbligatorio per amministratori, per chi può creare team e per i planner; i membri entrano con la sola password.
- Il pannello Utenti dell'amministratore gestisce ogni account: nome, mail, tipo (membro, può creare team, amministratore), team e ruolo in ciascun team (anche quelli di cui non fa parte), collegamento alla persona dei piani, password, Authenticator, sospensione. Non si cancella nessuno: si sospende.

## D-17 Categorie, regole di base, esigenze e proposta automatica (20/12/2026, Martina)
- Ogni team ha una categoria. La prima è «Hotel e ristoranti»; le altre si aggiungeranno con le loro regole. Le regole sono un catalogo unico con parametri, non codice su misura per cliente.
- Regole di base (scheda Regole, una volta sola): tutti i servizi coperti; un giorno off a settimana (6 su 7); mezza giornata prima e dopo l'off (prima solo mattina, dopo solo pomeriggio, cambio alle 15); spezzati solo se servono e divisi in modo uguale nella settimana tra i full time.
- Servizio = turno di un ristorante (es. Pranzo Sicania) con orario, persone minime e periodo di apertura. I ristoranti stanno nella vecchia tabella dei servizi.
- Scheda persona: contratto (full time 2 servizi al giorno, part time 1), servizi che non può fare, disponibilità fissa per giorno della settimana (es. lunedì solo mattina), con data di fine facoltativa.
- Esigenze del piano: del team (off chiesto, ferie, solo mattina, solo pomeriggio, non disponibile) e dell'hotel (persone in più su un servizio, servizio chiuso, evento con orari suoi). Le vede solo chi pianifica.
- Una persona può avere più servizi nello stesso giorno (una casella = più servizi).
- Controllo continuo: errori (scoperto, chiuso, non disponibile, servizio escluso, sovrapposizione, niente off) e avvisi (mezza giornata, spezzati non uguali, troppi servizi).
- «Proponi»: riempie la bozza rispettando sempre i vincoli fissi e cercando le preferenze; prova molte combinazioni giorno per giorno e tiene la migliore; mette OFF e Ferie nei giorni liberi. Supera la v1 «solo conteggi».

## D-18 Chiusure settimanali e proposta ripetibile (20/12/2026, Martina)
- Ogni servizio può avere uno o più giorni di chiusura settimanale (nella sua scheda). In quei giorni non serve nessuno.
- «Proponi» non è un sorteggio: con gli stessi dati dà sempre la stessa proposta, la migliore che il motore trova (copertura, poi mezza giornata intorno all'off, poi spezzati pochi e divisi, poi carichi uguali). Non è una garanzia matematica di ottimo: è verificata nei test sul caso hotel (zero spezzati e zero avvisi quando le persone bastano).

## D-19 Vetrina, limiti, disabilitazione ed eliminazione (20/12/2026)
- Senza accesso la pagina iniziale è la vetrina: demo interattiva, «Accedi», modulo «mail + messaggio». Le richieste restano nel pannello e partono per mail dalla casella Gmail del servizio (segreti della funzione, mai nel repository).
- Un «calendario» è un team, con tutte le settimane che vuole. Ogni planner ha un numero massimo di calendari e di persone per calendario, deciso dall'amministratore (modificabile anche per singolo calendario). I limiti li impone il database.
- Gli amministratori vedono e gestiscono tutti i calendari.
- «Disabilita»: chiude tutte le sessioni, impedisce di rientrare e mostra il messaggio di contattare l'amministratore; i dati restano.
- «Elimina per sempre» (solo amministratore, con anteprima e conferma scritta): cancella il planner, i suoi calendari e gli accessi che stavano solo lì. Supera, per questo solo caso, la regola «i dati non si cancellano».

## D-20 Indirizzo pubblico (20/12/2026)
- Il sito è https://staffettaturni.github.io/ (repository nell'organizzazione GitHub `staffettaturni`). Un dominio proprio (staffetta.eu) si collegherà allo stesso sito.

## D-21 Turni singoli e rinforzi (20/12/2026, Martina)
- Nessun rinforzo di default. Le full time con un turno solo, quando un secondo è possibile, sono segnate in rosso nella griglia.
- Dopo la proposta si apre «Chi ha un turno solo»: si sceglie il servizio per ciascuna, oppure si lascia. Ogni scelta aggiunge il turno e un'esigenza «persone in più» per quel giorno.

## D-22 Proposta a misura di persona (22/12/2026, Martina)
La proposta mette al primo posto la vita delle persone, ma sempre dopo la copertura minima. Pochi controlli, niente impostazioni complicate.
- **Riposo tra un giorno e l'altro** (non conta / 10 / 11 / 12 ore): preferenza, non divieto. Valore di base nelle Regole del team (hotel: 10), cambiabile per il singolo piano nella schermata «Proponi».
- **Settimane pesanti**: si segnano nella schermata «Proponi»; in quelle settimane riposo e spezzati pesano il doppio. Non si salvano: valgono per quella proposta.
- **Spezzati uguali** tra i full time nella settimana e su tutto il periodo (differenza al massimo 1).
- **Carico di ognuno** in fondo al piano (giorni, spezzati, weekend, festivi, riposi corti) e dentro il risultato della proposta. Weekend = sabato o domenica lavorati (conta una volta); festivi = nazionali italiani con Pasquetta.
- Scartati su indicazione di Martina: tetto ai giorni consecutivi, rotazione dei weekend, settimane pesanti di fila.
- Le richieste approvate sono vincoli; il planner può toglierle (pulsante «Togli» nelle Esigenze).

## D-23 Spezzati: solo un avviso; resoconto visibile a tutti (22/12/2026, Martina)
- Gli spezzati uguali sono un obiettivo della proposta, mai un blocco: il planner può dare più spezzati a una persona, l'app lo **segnala** (avviso nel Controllo e riga rossa sopra il carico, sia per la settimana sia per tutto il periodo).
- Il **resoconto di ognuno** (giorni, spezzati, weekend, festivi, riposi corti) è visibile anche ai membri e a chi apre il link, in fondo al piano pubblicato. Per calcolarlo la versione pubblicata porta categoria e regole del team (migrazione 0010); le versioni già pubblicate usano i valori di base dell'hotel.

## D-24 Notifiche, richieste dei membri, ripubblicazione, terzo turno, storico, categorie (22/12/2026, Martina)
- **Ripubblicare** un piano è sempre possibile: ogni pubblicazione è una versione nuova (le vecchie restano). Alla pubblicazione si può scrivere una **nota**; ogni membro con account riceve una **notifica nell'app** con i propri giorni cambiati (o «a te non è cambiato niente»). Il numero dei destinatari si vede prima di pubblicare.
- **Notifiche solo nell'app** (campanella, pagina Notifiche); la mail e la notifica sul telefono sono in sospeso con Filippo (`docs/IN_SOSPESO.md`).
- **Richieste dei membri** (giorno libero, ferie, solo mattina, solo pomeriggio, non disponibile): il membro le invia dalla scheda «Le mie richieste», il planner le accetta o rifiuta con una nota (scheda «Richieste»); quelle accettate valgono come esigenze in tutti i piani di quei giorni (anche per la proposta) e il planner può toglierle; chi le aveva fatte riceve una notifica. Tutto passa da funzioni controllate del database.
- **Terzo turno** (hostess): si inserisce a mano oltre i servizi normali con un motivo obbligatorio; è segnato con un puntino rosso in griglia, non genera avvisi e si conta a parte nel resoconto («Terzi turni»). La proposta automatica non lo mette mai.
- **Storico**: scheda per tutto il team, mese per mese, per ogni giorno l'ultima versione pubblicata, filtro per persona, elenco delle pubblicazioni con le note.
- **Categorie**: Hostess (`hotel_ristoranti`), Ricevimento, Ristorazione, Farmacia, Generico. L'amministratore sceglie per ogni planner quali può creare (campo `categories` del profilo; vuoto = tutte). La categoria si fissa alla creazione del calendario e decide regole e campi visibili. Le regole della farmacia sono provvisorie: da completare con Martina.

## D-25 Farmacia: orari liberi, ore di contratto, reperibilità (22/12/2026, Martina)
- La farmacia ha un modello suo: niente turni a nome fisso. Ogni persona, ogni giorno, ha **uno o due blocchi orari** a passi di mezz'ora (`assignments.start_time/end_time/start_time2/end_time2`); le ore sono la somma dei blocchi, come sul foglio di carta (dalla prima all'ultima «x»). Le altre categorie non cambiano.
- I tipi di casella sono quattro: **Turno** (a orario libero), **Reperibile** (una persona alla volta, a giro, anche insieme a un turno), **Riposo**, **Ferie**.
- **Ore di contratto a settimana** per persona (`people.weekly_hours`; Ornella 40, Basilio 34, Cinzia 30, Antonio 26, Erika 18 nella farmacia di Martina). Nei piani parziali si riducono in proporzione ai giorni di apertura.
- **Ore in più / in meno** si vedono per settimana (barra rossa in tabella), nel resoconto («Ore in più», «Ore in meno») e nel Controllo; restano scritte nelle versioni pubblicate e nello Storico. Non c'è un registro a parte degli straordinari.
- **Copertura**: mai nessuno in farmacia negli orari di apertura (errore); minimo 2 persone (avviso, «se sono di più ben venga»), 1 nella pausa pranzo (14:00-16:00). Apertura, pausa, minimi e giorni di apertura stanno nella scheda Regole (`teams.settings.farmacia`; di base 8:30-20:30, lun-sab). Domeniche e festivi: la farmacia apre solo nelle sue settimane di turno; si accende «dom» nei piani di quelle settimane. Il giro delle farmacie del paese non è modellato.
- **Viste**: settimana per persona (orario e ore del giorno, totale contro contratto, riga «Reperibile») e giorno come linea del tempo con la striscia delle persone presenti ogni mezz'ora. Modifica della casella: scorciatoie (Mattina, Pomeriggio, Continuo, Spezzato, Riposo, Ferie) o orari a mano.
- **Proposta**: ricerca deterministica (simulated annealing con seme fisso) su orari tipici; pesa copertura, ore di contratto, riposo, giornate lunghe, spezzati uguali; rispetta ferie e disponibilità; assegna la reperibilità a giro. Le date scritte a penna sul foglio e «VI turno / I sett. Erika» non sono modellate.
- Pubblicazione, link, calendario (.ics con gli orari della casella) e Storico funzionano anche per la farmacia; lo snapshot porta orari, ore di contratto e impostazioni (migrazione 0014).

**Aggiunte del 22/12 sera (D-25):** esigenze «Disponibilità solo di mattina / di pomeriggio» e «Non disponibile alla reperibilità» (solo farmacia, al posto di «Non disponibile»); nelle Regole la spunta «Gestisci la reperibilità» (se spenta sparisce da tabella, resoconto, scheda e proposta) e «Persone durante la pausa pranzo»; nelle esigenze di ogni piano la spunta **«Settimana di turno»** (kind `di_turno`, migrazione 0016): quella settimana la farmacia è aperta anche domenica e festivi. Fuori dalle settimane di turno domenica e festivi nazionali sono chiusi. Lo snapshot porta `pharmacy.duty_days`.

## D-26 · Snellimento (23/12/2026)
- Il team ha sei schede per il planner: Piani (con i piani pubblicati sotto), Persone (con gli accessi sotto), Turni (con reparti o ristoranti in una sezione richiudibile), Regole, Richieste, Storico. I vecchi indirizzi `?tab=pubblicati|accessi|servizi` portano alla scheda nuova.
- Nel piano restano in vista Esigenze e richieste, Proponi, stato delle regole, Pubblica; il resto (seleziona più caselle, ciclo, copia da un altro piano, totali, nome, archivia, copia indirizzo) è in «Strumenti».
- Link condivisi tolti dal sito (pagina `/s/:token`, creazione e disattivazione): dopo il VAPT funzionavano solo per chi ha già l'accesso, quindi erano un indirizzo come un altro. Restano nel database le funzioni e la tabella, protette: si possono eliminare in una pulizia futura.
- Ristorazione: un turno al giorno per persona, continuato (un blocco) o spezzato (due blocchi nello stesso turno); il minimo di persone è per turno (alternativa «per fascia oraria» rimandata).

## D-27 · Revisione, prove end-to-end e pubblicazione controllata (23/12/2026)
- Le caselle si scrivono con `write_cells`, tutte o nessuna: prima una connessione persa a metà poteva lasciare la casella vuota o doppia (migrazione 0020).
- Un team resta sempre con almeno un planner; il titolare e l'ultimo amministratore non possono cancellarsi l'account. Il tipo di calendario di un team non si cambia dopo la creazione.
- Un planner reimposta la password solo degli account che ha creato lui o un planner dello stesso team.
- `.env.development` tolto: puntava al database vero. In sviluppo il sito usa lo stack locale.
- Rosso e grigio appena più scuri, e testo scuro sul rosso nel tema scuro, per arrivare al contrasto WCAG AA.
- La CI usa gli stessi programmi di Supabase a versione fissa, senza Docker. Le action sono fissate al commit. Si pubblica solo se passa tutto.
- «Aggiungi un account esistente» è diventato un invito da accettare (deciso da Filippo il 23/12, migrazione 0021). L'invito vale 14 giorni, si vede nella pagina iniziale e nelle notifiche. Il planner legge la stessa risposta che l'account esista o no. L'amministratore può ancora assegnare i team direttamente da Utenti.

## D-28 · Modelli di calendario (24/12/2026)
- «Nuovo team» apre un catalogo di 89 modelli per settore, con ricerca, anteprima dei turni ed elenco di persone da incollare (richiesta di Filippo del 23/12). Dettagli in `docs/MODELLI.md`.
- Il catalogo sta nel codice, non nel database: è uguale per tutti, si prova a ogni pubblicazione e si estende senza migrazioni. Il database controlla permessi, limiti e forma (migrazione 0022); team, turni e persone nascono insieme o non nascono.
- La rotazione è del team e parte da una data fissa: ogni piano nuovo si riempie da solo e prosegue da quello prima. Si può togliere la spunta, e cambiarla da Strumenti.
- Regole nuove per i calendari liberi: giorni off a settimana e «solo le persone che servono». I team esistenti non cambiano.
- `create_team_checked` resta per chi ha il sito già aperto durante la pubblicazione.
