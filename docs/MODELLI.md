# Modelli di calendario

Il catalogo (89 modelli) è in `src/lib/catalogo.ts`. Un modello descrive un gruppo che copre gli stessi turni: orari, persone minime, giorni di chiusura, reparti, regole ed eventuale rotazione. Se in un posto lavorano gruppi diversi (medici e infermieri), si fa un team per ognuno.

## Aggiungerne uno
1. Una voce in `catalogo.ts`: `giro(...)` se c'è una rotazione fissa, `proposta(...)` se i turni li mette «Proponi».
2. `npm test`: `catalogo.test.ts` controlla ogni voce senza altro codice. Con le persone indicate ogni turno dev'essere coperto ogni giorno; servono 11 ore tra un turno e l'altro, almeno due giorni liberi ogni quattordici e al massimo 42 ore di media a settimana (rotazioni).
3. Non serve toccare il database: la funzione `create_team_from_template` accetta qualunque modello ben fatto. Le modifiche valgono per i team nuovi; quelli già creati non cambiano.

## Da dove vengono gli orari
Sono punti di partenza, non interpretazioni di un contratto. Il planner li cambia nella scheda Turni.

- **Presi da un documento:** Polizia di Stato (accordo nazionale quadro 2009: 00-07, 07-13, 13-19, 19-24); vigili del fuoco (quattro squadre, 12/24 e 12/48; l'ora di cambio 8-20 è un'ipotesi); polizia penitenziaria (tre quadranti da 8 ore o quattro da 6); vigilanza privata (6+1+1); guardia medica (notti 20-8, giorno 8-20 nei festivi); asili nido (orari sfalsati di un comune); riposo di 11 ore e di 24 ore a settimana (D.Lgs. 66/2003).
- **Uso comune, senza un documento unico:** infermieri e assistenza (7-14, 14-21, 21-7), 118, ciclo continuo a quattro e cinque squadre (6-14, 14-22, 22-6), aeroporti, autostrade, call center.
- **Schemi di partenza senza fonte ufficiale:** Carabinieri, Guardia di Finanza, Guardia Costiera e tutti gli altri. Per i primi tre lo dice anche la scheda del modello.

## Rotazione
`teams.settings.ciclo` = `{sequenza, passo, inizio}` con gli identificativi dei turni. La posizione di una persona in un giorno è `(giorni da inizio + posto nell'elenco × passo) mod lunghezza`: per questo la rotazione prosegue da un piano all'altro. Se cambia l'ordine o il numero delle persone attive, dal piano successivo cambia anche chi parte da dove.
