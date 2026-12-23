// Il catalogo dei modelli. Gli orari sono punti di partenza: ogni planner li cambia nel proprio team.
// Ogni modello è verificato in catalogo.test.ts: copertura con le persone indicate, 11 ore tra un turno e l'altro, riposi, ore a settimana.
// Fonti usate: docs/MODELLI.md.
import type { Category, TeamRules } from "@/types";
import type { Modello, Settore, TurnoModello } from "./modelli";

const C = { ocra: "#d9a21b", terracotta: "#c04e37", mattone: "#a63d40", rosa: "#d17a8f", prugna: "#7b4b94", indaco: "#3d5a98", notte: "#2e3250", petrolio: "#1f7a8c", salvia: "#6a994e", oliva: "#8a8635", ardesia: "#5b6770" };

// «24» è la mezzanotte in cui il giorno finisce: il database e gli orari del sito la scrivono 00:00
const ora = (x: string) => { const [h, m = "00"] = x.split(":"); return `${h === "24" ? "00" : h.padStart(2, "0")}:${m}`; };
/** Orario scritto come «7-13», «7:30-14:42» o «9-13+15-19» (spezzato). */
const t = (sigla: string, nome: string, orario: string | null, minimo: number | null, colore: string, v: Partial<TurnoModello> = {}): TurnoModello => {
  const [a, b] = (orario ?? "").split("+").map((x) => x.split("-").map(ora));
  return { sigla, nome, colore, minimo, inizio: orario ? a[0] : null, fine: orario ? a[1] : null, inizio2: b ? b[0] : null, fine2: b ? b[1] : null, lavoro: true, chiusi: [], ...v };
};
const M = (o: string, min = 1, v?: Partial<TurnoModello>) => t("M", "Mattina", o, min, C.ocra, v);
const P = (o: string, min = 1, v?: Partial<TurnoModello>) => t("P", "Pomeriggio", o, min, C.petrolio, v);
const S = (o: string, min = 1, v?: Partial<TurnoModello>) => t("S", "Sera", o, min, C.terracotta, v);
const N = (o: string, min = 1, v?: Partial<TurnoModello>) => t("N", "Notte", o, min, C.notte, v);
const G = (o: string, min = 1, v?: Partial<TurnoModello>) => t("G", "Giorno", o, min, C.ocra, v);
const R = (o = "0-0") => t("R", "Reperibilità", o, null, C.prugna, { lavoro: false });
const SM = t("SM", "Smonto", null, null, C.ardesia, { lavoro: false });
const F = t("F", "Ferie", null, null, C.salvia, { lavoro: false });
const DOM = { chiusi: [7] }, SABDOM = { chiusi: [6, 7] };

type Extra = Partial<Pick<Modello, "nota" | "cerca" | "reparti" | "categoria">> & { regole?: Partial<TeamRules> };
const base = (settore: Settore, id: string, nome: string, testo: string, turni: TurnoModello[], persone: number, x: Extra) =>
  ({ settore, id, nome, testo, turni, persone, nota: x.nota, cerca: x.cerca, categoria: x.categoria ?? "generico" as Category, reparti: x.reparti ?? [] });

/** Lavoro a rotazione fissa: la sequenza si ripete e basta sapere chi parte da dove. «-» = casella vuota. */
const giro = (settore: Settore, id: string, nome: string, testo: string, turni: TurnoModello[], sequenza: string, passo: number, persone: number, x: Extra = {}): Modello => ({
  ...base(settore, id, nome, testo, turni, persone, x),
  ciclo: { sequenza: sequenza.trim().split(/\s+/).map((s) => (s === "-" ? null : s)), passo },
  regole: { copertura: true, off_settimanale: true, solo_minimo: true, riposo_ore: 11, ...x.regole },
});
/** Lavoro senza rotazione fissa: i turni li mette «Proponi» seguendo persone minime, riposi e giorni liberi. */
const proposta = (settore: Settore, id: string, nome: string, testo: string, turni: TurnoModello[], persone: number, x: Extra = {}): Modello => ({
  ...base(settore, id, nome, testo, turni, persone, x), ciclo: null,
  regole: { copertura: true, off_settimanale: true, solo_minimo: true, riposo_ore: 11, ...x.regole },
});

const SIC: Settore = "Sicurezza e soccorso", SAN: Settore = "Sanità e assistenza", TRA: Settore = "Trasporti", IND: Settore = "Industria e servizi", COM: Settore = "Commercio",
  RIS: Settore = "Ristorazione e ospitalità", UFF: Settore = "Uffici e tecnologia", CUL: Settore = "Scuola, cultura e sport", CAS: Settore = "Casa e associazioni", ZERO: Settore = "Da comporre";

export const MODELLI: Modello[] = [
  // ---------- Sicurezza e soccorso ----------
  giro(SIC, "polizia", "Polizia", "Servizio continuo in quinta: sera, pomeriggio, mattina, notte e riposo, a pattuglie di due.",
    [M("7-13", 2), P("13-19", 2), S("19-24", 2), N("0-7", 2), R(), F], "S P M N RI", 1, 10,
    { cerca: "questura volanti commissariato stradale polfer", nota: "Le quattro fasce sono quelle dell'accordo nazionale quadro. La notte 00-07 si scrive nel giorno in cui comincia, cioè dopo mezzanotte." }),
  giro(SIC, "polizia-uffici", "Polizia, uffici", "Servizi interni dal lunedì al sabato: una settimana di mattina e una di pomeriggio.",
    [M("8-14", 2, DOM), P("14-20", 2, DOM), R(), F], "M M M M M M RI P P P P P P RI", 7, 4, { cerca: "questura passaporti denunce commissariato" }),
  giro(SIC, "carabinieri", "Carabinieri", "Quattro quadranti da sei ore in quinta, a pattuglie di due.",
    [M("6-12", 2), P("12-18", 2), S("18-24", 2), N("0-6", 2), R(), F], "S P M N RI", 1, 10,
    { cerca: "stazione caserma radiomobile centrale operativa arma", nota: "Non esiste uno schema unico per tutti i reparti: orari e rotazione sono un punto di partenza da adattare al vostro ordine di servizio." }),
  giro(SIC, "guardia-di-finanza", "Guardia di Finanza", "Quattro turni da sei ore con la notte dall'una alle sette, in quinta.",
    [M("7-13", 2), P("13-19", 2), S("19-1", 2), N("1-7", 2), R(), F], "S P M N RI", 1, 10,
    { cerca: "117 fiamme gialle sala operativa", nota: "Non esiste uno schema unico per tutti i reparti: orari e rotazione sono un punto di partenza." }),
  giro(SIC, "polizia-penitenziaria", "Polizia Penitenziaria", "Tre quadranti da otto ore su cinque linee: due mattine, due pomeriggi, riposo, due notti e tre riposi.",
    [M("8-16", 2), P("16-24", 2), N("0-8", 2), R(), F], "M M P P RI N N RI RI RI", 2, 10,
    { cerca: "carcere istituto agenti", nota: "Il riposo tra il pomeriggio e la notte serve: chi finisce a mezzanotte non può ricominciare subito il quadrante 00-08." }),
  giro(SIC, "polizia-locale", "Polizia locale", "Mattina e pomeriggio tutti i giorni, con una pattuglia serale. Cinque turni e un riposo.",
    [M("7-13", 4), P("13-19", 4), S("19-1", 2), R(), F], "M M P P S RI", 1, 12, { cerca: "vigili urbani municipale comune" }),
  giro(SIC, "vigili-del-fuoco", "Vigili del fuoco", "Quattro squadre: 12 ore di giorno e 24 di riposo, 12 di notte e 48 di riposo.",
    [G("8-20", 5), N("20-8", 5), SM, t("SA", "Salto turno", null, null, C.oliva, { lavoro: false }), F], "G N SM RI", 1, 20,
    { cerca: "pompieri distaccamento comando squadra ABCD", nota: "Le persone vanno alle squadre a giro: la prima, la quinta e la nona dell'elenco sono nella stessa. Il salto turno si mette a mano." }),
  giro(SIC, "ambulanza-118", "Ambulanza e 118", "Equipaggi di due, 12 ore di giorno e 12 di notte, con due riposi dopo lo smonto.",
    [G("7-19", 2), N("19-7", 2), SM, R(), F], "G N SM RI RI", 1, 10, { cerca: "autisti soccorritori emergenza postazione croce" }),
  giro(SIC, "centrale-operativa", "Centrale operativa di emergenza", "Tre operatori a turno, mattina, pomeriggio e notte, in quinta.",
    [M("7-14", 3), P("14-21", 3), N("21-7", 3), SM, R(), F], "M P N SM RI", 1, 15, { cerca: "112 118 115 operatori chiamate sala" }),
  giro(SIC, "volontari-soccorso", "Volontari del soccorso, notti", "Una squadra fissa per ogni notte della settimana, due volontari a squadra.",
    [N("20-7", 2)], "N - - - - - -", 1, 14, { cerca: "croce rossa misericordia pubblica assistenza", nota: "Chi è primo nell'elenco fa il lunedì, il secondo la domenica, e così via a scalare; l'ottavo di nuovo il lunedì.", regole: { off_settimanale: false } }),
  giro(SIC, "protezione-civile", "Protezione civile", "Sala presidiata di giorno e reperibilità di notte, due persone alla volta.",
    [G("8-20", 2), R("20-8"), F], "G R RI RI", 1, 8, { cerca: "emergenza comune sala volontari" }),
  giro(SIC, "guardia-costiera", "Guardia Costiera", "Sala operativa e mezzi 24 ore su 24, con turni da 12 ore.",
    [G("8-20", 2), N("20-8", 2), SM, R(), F], "G N SM RI RI", 1, 10, { cerca: "capitaneria di porto mare 1530", nota: "Orari e rotazione sono un punto di partenza da adattare al vostro comando." }),
  giro(SIC, "caserma-guardia", "Caserma, servizio di guardia", "Guardia di 24 ore da mattina a mattina, poi smonto e due riposi.",
    [t("GU", "Guardia 24 ore", "8-8", 2, C.mattone), t("O", "Servizio ordinario", "8-16:30", null, C.ocra, SABDOM), SM, F], "GU SM RI RI", 1, 8, { cerca: "esercito militari marina aeronautica picchetto" }),
  giro(SIC, "vigilanza-privata", "Vigilanza privata", "Una postazione coperta 24 ore su 24: sei giorni di lavoro e due di riposo.",
    [M("6-14"), P("14-22"), N("22-6"), R(), F], "M M P P N N RI RI", 2, 4, { cerca: "guardie giurate gpg 6+1+1 istituto", nota: "È il sistema 6+1+1 del contratto. Per più postazioni aumenta le persone minime e aggiungi quattro persone per ognuna." }),
  giro(SIC, "portineria", "Portineria e guardiania", "Una persona dalle 6 alle 22, tutti i giorni: due mattine, due pomeriggi, due riposi.",
    [M("6-14"), P("14-22"), F], "M M P P RI RI", 2, 3, { cerca: "custode portiere servizi fiduciari accoglienza" }),

  // ---------- Sanità e assistenza ----------
  giro(SAN, "infermieri", "Infermieri di reparto", "In quinta: mattina, pomeriggio, notte, smonto e riposo. Due infermieri a turno.",
    [M("7-14", 2), P("14-21", 2), N("21-7", 2), SM, R(), F], "M P N SM RI", 1, 10, { cerca: "ospedale corsia degenza" }),
  giro(SAN, "infermieri-12-ore", "Infermieri, turni da 12 ore", "Un giorno, una notte, smonto e due riposi. Due infermieri a turno.",
    [G("7-19", 2), N("19-7", 2), SM, R(), F], "G N SM RI RI", 1, 10, { cerca: "ospedale terapia intensiva rianimazione corsia" }),
  giro(SAN, "pronto-soccorso", "Pronto soccorso", "Quattro persone a turno in quinta, con le postazioni già divise.",
    [M("7-14", 4), P("14-21", 4), N("21-7", 4), SM, R(), F], "M P N SM RI", 1, 20, { reparti: ["Triage", "Sala emergenza", "Codici minori"], cerca: "ospedale emergenza infermieri" }),
  giro(SAN, "medici-reparto", "Medici di reparto", "Tre medici la mattina, due il pomeriggio e uno di guardia la notte.",
    [M("8-14", 3), P("14-20", 2), N("20-8", 1), SM, R(), F], "M M M P P N SM RI RI", 1, 9, { cerca: "ospedale guardia interna dottori" }),
  giro(SAN, "guardia-medica", "Guardia medica", "Ogni notte dalle 20 alle 8, più il giorno di sabato e domenica. Un medico alla volta.",
    [t("D", "Diurno festivo", "8-20", 1, C.ocra, { chiusi: [1, 2, 3, 4, 5] }), N("20-8"), SM, F],
    "N SM RI N SM RI N  SM N SM RI N SM RI  RI RI N SM RI N SM  RI RI RI RI RI D D", 7, 4,
    { cerca: "continuità assistenziale medico notte festivi", nota: "Il diurno dei festivi infrasettimanali si aggiunge a mano: togli il lunedì-venerdì dai giorni di chiusura del turno, o usa le esigenze del piano.", regole: { off_settimanale: false } }),
  giro(SAN, "oss-rsa", "OSS in casa di riposo", "Due operatori la mattina, due il pomeriggio e uno la notte, su otto linee.",
    [M("7-14", 2), P("14-21", 2), N("21-7", 1), SM, F], "M M P P N SM RI RI", 1, 8, { cerca: "rsa anziani operatori socio sanitari comunità" }),
  giro(SAN, "comunita", "Comunità e casa famiglia", "Un educatore sempre presente, con la notte in struttura.",
    [M("8-15"), P("15-22"), N("22-8"), SM, F], "M P N SM RI", 1, 5, { cerca: "educatori minori disabili residenziale" }),
  giro(SAN, "sala-operatoria", "Sala operatoria", "Dal lunedì al venerdì, una settimana di mattina e una di pomeriggio. Due strumentisti per turno.",
    [M("7:30-14:42", 2, SABDOM), P("13:18-20:30", 2, SABDOM), R("20:30-7:30"), F], "M M M M M RI RI P P P P P RI RI", 7, 4,
    { cerca: "blocco chirurgia strumentisti anestesia", nota: "La reperibilità di notte e nel fine settimana si tiene meglio in un team a parte: c'è il modello «Reperibilità a settimane»." }),
  giro(SAN, "radiologia", "Radiologia", "Due tecnici la mattina, due il pomeriggio e uno la notte.",
    [M("8-14", 2), P("14-20", 2), N("20-8", 1), SM, R(), F], "M M P P N SM RI RI", 1, 8, { cerca: "tecnici tsrm diagnostica tac ospedale" }),
  giro(SAN, "laboratorio-analisi", "Laboratorio analisi", "Prelievi all'alba, banco la mattina e il pomeriggio. Dal lunedì al sabato, si cambia ogni settimana.",
    [t("PR", "Prelievi", "6:30-12:30", 1, C.terracotta, DOM), M("8-14", 1, DOM), P("14-20", 1, DOM), F], "PR PR PR PR PR PR RI M M M M M M RI P P P P P P RI", 7, 3, { cerca: "biologi tecnici sangue" }),
  giro(SAN, "poliambulatorio", "Poliambulatorio e studio medico", "Mattina e pomeriggio in settimana, sabato mattina a turno.",
    [M("8-14", 1, SABDOM), P("14-20", 1, SABDOM), t("SB", "Sabato", "8-13", 1, C.oliva, { chiusi: [1, 2, 3, 4, 5, 7] }), F], "M M M M M RI RI P P P P P SB RI", 7, 2, { cerca: "segreteria dentista accettazione cup" }),
  giro(SAN, "riabilitazione", "Fisioterapia e riabilitazione", "Dal lunedì al venerdì, una settimana di mattina e una di pomeriggio.",
    [M("8-15", 2, SABDOM), P("12-19", 2, SABDOM), F], "M M M M M RI RI P P P P P RI RI", 7, 4, { cerca: "fisioterapisti palestra logopedia" }),
  { ...base(SAN, "farmacia", "Farmacia", "Orari liberi per ognuno, a una o due fasce, ore di contratto e reperibilità a giro.", [], 5, { categoria: "farmacia", cerca: "farmacisti di turno", nota: "Dopo la creazione scrivi le ore di contratto nella scheda di ogni persona: la proposta parte da lì." }), ciclo: null, regole: {} },
  giro(SAN, "clinica-veterinaria", "Clinica veterinaria", "Aperta 24 ore su 24 con turni da 12 ore.",
    [G("8-20"), N("20-8"), SM, R(), F], "G N SM RI RI", 1, 5, { cerca: "animali veterinari" }),
  giro(SAN, "assistenza-domiciliare", "Assistenza domiciliare", "Tre operatori la mattina e due nel tardo pomeriggio, tutti i giorni.",
    [M("7-13", 3), P("15-20", 2), F], "M M M P P RI", 1, 6, { cerca: "oss cooperativa casa anziani adi sad" }),

  // ---------- Trasporti ----------
  giro(TRA, "aeroporto-scalo", "Aeroporto, servizi di scalo", "Check-in, imbarchi e rampa 24 ore su 24: sei turni e tre riposi.",
    [M("5-13", 2), P("13-21", 2), N("21-5", 2), F], "M M P P N N RI RI RI", 1, 9, { reparti: ["Check-in", "Imbarchi", "Rampa", "Bagagli"], cerca: "handling voli assistenza a terra" }),
  giro(TRA, "aeroporto-sicurezza", "Aeroporto, controlli di sicurezza", "Varchi aperti dall'alba a sera: quattro giorni di lavoro e due di riposo.",
    [M("4:30-12:30", 4), P("12:30-20:30", 4), F], "M M P P RI RI", 1, 12, { cerca: "security passeggeri varchi" }),
  giro(TRA, "torre-di-controllo", "Torre di controllo", "Due controllori a turno in quinta, notte compresa.",
    [M("7-14", 2), P("14-21", 2), N("21-7", 2), SM, R(), F], "M P N SM RI", 1, 10, { cerca: "enav voli radar controllori" }),
  giro(TRA, "autobus", "Autobus e metropolitana", "Mattina, pomeriggio e serale: cinque turni e un riposo. Lo spezzato delle ore di punta è pronto da usare.",
    [M("5-11:30", 4), P("12:30-19", 4), S("18:30-1", 2), t("SP", "Spezzato", "6:30-9:30+16-19:30", null, C.indaco), F], "M M P P S RI", 1, 12, { cerca: "autisti tpl tram linea urbano" }),
  giro(TRA, "ferrovia", "Stazione ferroviaria", "Servizio di stazione 24 ore su 24 su cinque linee.",
    [M("6-14"), P("14-22"), N("22-6"), R(), F], "M M P P N N RI RI RI RI", 2, 5, { cerca: "treni capostazione circolazione rfi", nota: "Per il personale viaggiante i turni dipendono dai treni: parti da «Da zero» e scrivi i tuoi." }),
  giro(TRA, "autostrada", "Autostrada, caselli e viabilità", "Due persone a turno 24 ore su 24: sei turni e tre riposi, circa 37 ore a settimana.",
    [M("6-14", 2), P("14-22", 2), N("22-6", 2), R(), F], "M M P P N N RI RI RI", 1, 9, { cerca: "esattori ausiliari pedaggio" }),
  giro(TRA, "porto", "Porto e terminal", "Quattro turni da sei ore, notte compresa, su cinque linee.",
    [M("6-12", 2), P("12-18", 2), S("18-24", 2), N("0-6", 2), F], "M M P P S S RI N N RI", 2, 10, { cerca: "banchina container traghetti gru navi" }),
  giro(TRA, "taxi", "Taxi e noleggio con conducente", "Un'auto sempre in servizio con quattro autisti.",
    [M("5-13"), P("13-21"), N("21-5"), F], "M M P P N N RI RI", 2, 4, { cerca: "ncc autisti radiotaxi centralino" }),
  proposta(TRA, "corrieri", "Corrieri e consegne", "Giro del mattino e ritiri del pomeriggio, dal lunedì al sabato.",
    [M("7-14", 3, DOM), P("13-19:30", 1, DOM), F], 5, { cerca: "pacchi spedizioni autisti furgone" }),
  giro(TRA, "parcheggio", "Parcheggi e autorimesse", "Una persona dalle 7 alle 23, tutti i giorni.",
    [M("7-15"), P("15-23"), F], "M M P P RI RI", 2, 3, { cerca: "garage custode sosta" }),
  proposta(TRA, "impianti-risalita", "Impianti di risalita", "Stagione sciistica, tutti i giorni: due aprono e due chiudono.",
    [t("A", "Apertura", "7:30-15:30", 2, C.ocra), t("CH", "Chiusura", "9-17", 2, C.indaco), t("B", "Battipista", "17:30-0:30", null, C.notte), F], 6, { cerca: "sci funivia seggiovia montagna" }),

  // ---------- Industria e servizi ----------
  giro(IND, "fabbrica-due-turni", "Fabbrica, due turni", "Dal lunedì al venerdì: una settimana di mattina e una di pomeriggio.",
    [M("6-14", 2, SABDOM), P("14-22", 2, SABDOM), F], "M M M M M RI RI P P P P P RI RI", 7, 4, { cerca: "officina operai produzione" }),
  giro(IND, "fabbrica-tre-turni", "Fabbrica, tre turni", "Dal lunedì al venerdì: una settimana di mattina, una di pomeriggio, una di notte.",
    [M("6-14", 2, SABDOM), P("14-22", 2, SABDOM), N("22-6", 2, SABDOM), F], "M M M M M RI RI P P P P P RI RI N N N N N RI RI", 7, 6, { cerca: "metalmeccanici operai produzione semicontinuo" }),
  giro(IND, "ciclo-continuo-4", "Ciclo continuo, quattro squadre", "Mai fermi: due mattine, due pomeriggi, due notti, due riposi. Circa 42 ore a settimana.",
    [M("6-14", 2), P("14-22", 2), N("22-6", 2), F], "M M P P N N RI RI", 2, 8, { cerca: "acciaieria vetreria cartiera impianto h24", nota: "Con quattro squadre la media è di 42 ore a settimana: di solito si compensa con riposi aggiuntivi." }),
  giro(IND, "ciclo-continuo-5", "Ciclo continuo, cinque squadre", "Mai fermi: due mattine, due pomeriggi, due notti, quattro riposi. Circa 34 ore a settimana.",
    [M("6-14", 2), P("14-22", 2), N("22-6", 2), F], "M M P P N N RI RI RI RI", 2, 10, { cerca: "chimica raffineria farmaceutica impianto h24" }),
  giro(IND, "centrale-energia", "Centrale elettrica e depuratore", "Sala controllo con turni da 12 ore: due giorni, due notti, quattro liberi.",
    [G("6-18", 2), N("18-6", 2), SM, R(), F], "G G N N SM RI RI RI", 2, 8, { cerca: "impianto acqua gas energia quadristi" }),
  giro(IND, "magazzino", "Magazzino e logistica", "Tre turni dal lunedì al venerdì, si cambia ogni settimana.",
    [M("5-13", 3, SABDOM), P("13-21", 3, SABDOM), N("21-5", 2, SABDOM), F], "M M M M M RI RI P P P P P RI RI N N N N N RI RI", 7, 9, { reparti: ["Ricevimento merci", "Preparazione ordini", "Spedizioni"], cerca: "carrellisti picking deposito" }),
  giro(IND, "raccolta-rifiuti", "Raccolta rifiuti e pulizia strade", "Sei giorni a settimana: due settimane di mattina, una di pomeriggio, una di notte.",
    [M("5-11:20", 2, DOM), P("12-18:20", 1, DOM), N("22-4:20", 1, DOM), F], "M M M M M M RI M M M M M M RI P P P P P P RI N N N N N N RI", 7, 4, { cerca: "nettezza urbana operatori ecologici igiene ambientale" }),
  proposta(IND, "pulizie", "Impresa di pulizie", "Prima dell'apertura e dopo la chiusura degli uffici, con un passaggio di giorno.",
    [t("A", "Alba", "5-9", 2, C.terracotta, SABDOM), G("9-13", 1, SABDOM), S("17-21", 2, SABDOM), F], 6, { cerca: "addetti uffici cantieri part time", regole: { off_giorni: 2 } }),
  proposta(IND, "panificio", "Panificio e pasticceria", "Forno di notte e banco di giorno, chiuso la domenica.",
    [t("FO", "Forno", "2-8", 2, C.notte, DOM), M("7-13", 1, DOM), P("16-20", 1, DOM), F], 5, { reparti: ["Laboratorio", "Banco"], cerca: "fornai pane dolci", nota: "Se chi sta al forno non serve al banco, toglilo dagli altri turni nella scheda della persona: la proposta ne tiene conto." }),
  giro(IND, "stalla", "Stalla e mungitura", "Due mungiture al giorno, tutti i giorni: quattro giorni di lavoro e due liberi.",
    [t("MU", "Mungitura", "5-9+14-18", 2, C.oliva), F], "MU MU MU MU RI RI", 2, 3, { cerca: "agricoltura allevamento azienda agricola" }),
  giro(IND, "cantiere", "Cantiere", "Orario unico dal lunedì al venerdì, con la pausa pranzo.",
    [G("7-12+13-16", 2, SABDOM), t("PI", "Pioggia", null, null, C.indaco, { lavoro: false }), F], "G G G G G RI RI", 7, 4, { cerca: "edilizia muratori operai impresa" }),
  giro(IND, "reperibilita", "Reperibilità a settimane", "Una persona reperibile per una settimana intera, a giro. Per tecnici, manutentori e guasti.",
    [R(), F], "R R R R R R R - - - - - - - - - - - - - - - - - - - - -", 7, 4, { cerca: "pronto intervento manutenzione guasti on call", nota: "Le ore di reperibilità non contano come lavoro. Se le persone sono più di quattro, allunga la rotazione da Strumenti, Riempi con un ciclo.", regole: { off_settimanale: false } }),

  // ---------- Commercio ----------
  proposta(COM, "supermercato", "Supermercato", "Aperto tutti i giorni: tre persone aprono e tre chiudono.",
    [t("A", "Apertura", "7-13:40", 3, C.ocra), t("I", "Intermedio", "10-16:40", null, C.petrolio), t("CH", "Chiusura", "13:20-20", 3, C.indaco), F], 8, { reparti: ["Casse", "Banco", "Scaffali"], cerca: "cassieri gdo spesa" }),
  proposta(COM, "negozio", "Negozio", "Apertura e chiusura dal lunedì al sabato.",
    [t("A", "Apertura", "8:30-14:30", 1, C.ocra, DOM), t("CH", "Chiusura", "14-20", 1, C.indaco, DOM), t("G", "Giornata", "9-13+15-19", null, C.petrolio, DOM), F], 3, { cerca: "commessi bottega abbigliamento ferramenta" }),
  proposta(COM, "centro-commerciale", "Negozio in centro commerciale", "Aperto tutti i giorni dalle 9 alle 21, con due persone nelle ore di punta.",
    [t("A", "Apertura", "9-15", 1, C.ocra), t("CH", "Chiusura", "15-21", 2, C.indaco), F], 4, { cerca: "commessi galleria outlet" }),
  giro(COM, "distributore", "Distributore di carburante", "Una persona dalle 6 alle 20, tutti i giorni.",
    [M("6-13"), P("13-20"), F], "M M P P RI RI", 2, 3, { cerca: "benzinaio stazione di servizio autolavaggio" }),
  proposta(COM, "parrucchiere", "Parrucchiere e centro estetico", "Dal martedì al sabato, orari sfalsati per coprire tutta la giornata.",
    [t("A", "Apertura", "9-17", 2, C.ocra, { chiusi: [1, 7] }), t("CH", "Chiusura", "11-19", 2, C.indaco, { chiusi: [1, 7] }), F], 4, { cerca: "barbiere estetista salone bellezza", regole: { off_giorni: 2 } }),
  proposta(COM, "mercato", "Mercato e banco ambulante", "Dal martedì al sabato mattina, con il carico all'alba.",
    [t("CA", "Carico e montaggio", "5-11", 1, C.terracotta, { chiusi: [1, 7] }), t("V", "Vendita", "7:30-14", 2, C.ocra, { chiusi: [1, 7] }), F], 4, { cerca: "ambulanti frutta pesce fiera", regole: { off_giorni: 2 } }),

  // ---------- Ristorazione e ospitalità ----------
  { ...base(RIS, "hotel_ristoranti", "Hotel con più ristoranti", "Crei tu i ristoranti e i loro servizi; un off a settimana, mezza giornata intorno all'off e spezzati già regolati.", [], 0, { categoria: "hotel_ristoranti", cerca: "hostess sala colazione pranzo cena camerieri" }), ciclo: null, regole: {} },
  giro(RIS, "ricevimento", "Ricevimento", "Una persona al banco 24 ore su 24: due mattine, due pomeriggi, due notti, due riposi.",
    [M("7-15"), P("15-23"), N("23-7"), F], "M M P P N N RI RI", 2, 4, { categoria: "ricevimento", cerca: "reception hotel albergo portiere notturno" }),
  { ...base(RIS, "ristorazione", "Ristorante", "Pranzo, cena e spezzato, un giorno off a settimana. Sala e cucina già pronte.",
    [t("PR", "Pranzo", "11-15:30", 1, C.ocra), t("C", "Cena", "18:30-23:30", 1, C.indaco), t("S", "Spezzato", "11-15+19-23", null, C.terracotta), F], 4, { categoria: "ristorazione", reparti: ["Sala", "Cucina"], cerca: "trattoria camerieri cuochi osteria ristorazione" }), ciclo: null, regole: {} },
  proposta(RIS, "pizzeria", "Pizzeria", "Solo la sera, chiusa il lunedì: uno prepara, tre in servizio.",
    [t("PP", "Preparazione", "16-22", 1, C.ocra, { chiusi: [1] }), t("C", "Cena", "18-24", 3, C.indaco, { chiusi: [1] }), F], 5, { categoria: "ristorazione", reparti: ["Forno", "Sala", "Asporto"], cerca: "pizzaioli asporto" }),
  giro(RIS, "bar", "Bar e caffetteria", "Dalla colazione alla sera, tutti i giorni, con quattro persone.",
    [t("A", "Apertura", "6-13", 1, C.ocra), P("13-20"), S("17-24"), F], "A A P P S S RI RI", 2, 4, { cerca: "baristi pub gelateria" }),
  proposta(RIS, "fast-food", "Fast food", "Due aprono, uno copre il pranzo, tre chiudono. Tutti i giorni.",
    [t("A", "Apertura", "9-16", 2, C.ocra), t("PR", "Pranzo", "11-15", 1, C.petrolio), t("CH", "Chiusura", "17-24", 3, C.notte), F], 8, { reparti: ["Cucina", "Casse"], cerca: "ristorazione veloce crew part time autogrill" }),
  proposta(RIS, "mensa", "Mensa scolastica o aziendale", "Cucina dalla mattina e distribuzione a pranzo, dal lunedì al venerdì.",
    [t("CU", "Cucina", "7-13", 2, C.terracotta, SABDOM), t("DI", "Distribuzione", "10-15", 2, C.ocra, SABDOM), F], 4, { cerca: "cuochi refezione", regole: { off_giorni: 2 } }),
  { ...base(RIS, "catering", "Catering ed eventi", "Allestimento, servizio e smontaggio pronti da mettere sui giorni degli eventi.",
    [t("AL", "Allestimento", "9-15", null, C.ocra), t("SE", "Servizio", "17-24", null, C.indaco), t("SMO", "Smontaggio", "22-3", null, C.notte), F], 0, { cerca: "matrimoni fiere concerti banqueting", nota: "Ogni evento fa storia a sé: qui i turni si mettono a mano, senza un minimo di persone." }), ciclo: null, regole: { copertura: true, riposo_ore: 11 } },
  proposta(RIS, "pulizie-piani", "Pulizia camere in hotel", "Quattro persone la mattina per le camere e una il pomeriggio, tutti i giorni.",
    [M("8-14:40", 4), P("14-20:40", 1), F], 7, { cerca: "cameriere ai piani housekeeping governante albergo" }),
  proposta(RIS, "villaggio", "Villaggio turistico, animazione", "Attività di giorno e spettacolo la sera, con la pausa in mezzo.",
    [G("9:30-12:30+15:30-19", 3), S("16-19+21-24", 2), F], 7, { cerca: "animatori miniclub campeggio" }),
  proposta(RIS, "stabilimento-balneare", "Bagnini e stabilimento balneare", "Dalle 9 alle 19 tutti i giorni, con i turni che si sovrappongono all'ora di pranzo.",
    [M("9-15", 2), P("13-19", 2), F], 5, { reparti: ["Torretta 1", "Torretta 2"], cerca: "spiaggia lido salvataggio mare piscina", nota: "L'orario di salvamento lo fissa l'ordinanza della vostra zona: controllalo prima di pubblicare." }),

  // ---------- Uffici e tecnologia ----------
  giro(UFF, "7x24", "Service desk 24 ore su 24", "Tre turni da otto ore, tutti i giorni, su cinque linee. Una persona a turno.",
    [M("6-14"), P("14-22"), N("22-6"), R(), F], "M M P P N N RI RI RI RI", 2, 5, { cerca: "help desk assistenza it 7x24 h24 operatori" }),
  giro(UFF, "service-desk-esteso", "Service desk in orario esteso", "Dal lunedì al venerdì dalle 8 alle 20, si cambia ogni settimana.",
    [M("8-16", 2, SABDOM), P("12-20", 2, SABDOM), R("20-8"), F], "M M M M M RI RI P P P P P RI RI", 7, 4, { cerca: "help desk assistenza it ticket" }),
  giro(UFF, "noc-soc", "Controllo reti e sicurezza informatica", "NOC o SOC sempre presidiato, turni da 12 ore: due giorni, due notti, quattro liberi.",
    [G("8-20"), N("20-8"), SM, R(), F], "G G N N SM RI RI RI", 2, 4, { cerca: "noc soc data center sistemisti cyber monitoraggio" }),
  proposta(UFF, "call-center", "Call center", "Tutti i giorni dalle 8 alle 20: tre operatori la mattina e tre il pomeriggio.",
    [M("8-14", 3), P("14-20", 3), F], 8, { cerca: "customer care centralino telefono operatori" }),
  giro(UFF, "redazione", "Redazione e studio radio-tv", "Dalla prima edizione alla chiusura, tutti i giorni.",
    [M("6-13"), P("12-19"), S("17-24"), F], "M M P P S S RI RI", 2, 4, { cerca: "giornalisti giornale notizie tecnici regia" }),
  giro(UFF, "ufficio-smart-working", "Ufficio e lavoro da casa", "Tre giorni in ufficio e due da casa, a settimane alterne: almeno due persone sempre in sede.",
    [t("U", "In ufficio", "9-13+14-18", 2, C.petrolio, SABDOM), t("CS", "Da casa", "9-13+14-18", null, C.oliva, SABDOM), F], "U U U CS CS RI RI CS CS U U U RI RI", 7, 4, { cerca: "smart working agile presenza impiegati" }),
  giro(UFF, "sportello", "Sportello al pubblico", "Mattina tutti i giorni e due pomeriggi a turno.",
    [M("8-14", 1, SABDOM), t("L", "Giornata lunga", "8-13+14-17:30", 1, C.petrolio, { chiusi: [1, 3, 5, 6, 7] }), F], "M L M M M RI RI M M M L M RI RI", 7, 2, { cerca: "comune banca poste anagrafe front office" }),

  // ---------- Scuola, cultura e sport ----------
  giro(CUL, "asilo-nido", "Asilo nido", "Quattro orari sfalsati dalle 7:30 alle 17:30, si cambia ogni settimana.",
    [t("A", "Apertura", "7:30-13:30", 1, C.ocra, SABDOM), t("B", "Seconda", "8-14", 1, C.terracotta, SABDOM), t("C", "Terza", "10:30-16:30", 1, C.petrolio, SABDOM), t("D", "Chiusura", "11:30-17:30", 1, C.indaco, SABDOM), F],
    "A A A A A RI RI B B B B B RI RI C C C C C RI RI D D D D D RI RI", 7, 4, { cerca: "educatrici infanzia bambini scuola materna" }),
  giro(CUL, "scuola-ata", "Collaboratori scolastici", "Dal lunedì al venerdì, 36 ore: una settimana di mattina e una di pomeriggio.",
    [M("7:30-14:42", 2, SABDOM), P("10:48-18", 2, SABDOM), F], "M M M M M RI RI P P P P P RI RI", 7, 4, { reparti: ["Piano terra", "Primo piano"], cerca: "ata bidelli scuola plesso" }),
  proposta(CUL, "museo", "Museo e biglietteria", "Dal martedì alla domenica, con due persone per turno.",
    [M("8:30-14:30", 2, { chiusi: [1] }), P("13:30-19:30", 2, { chiusi: [1] }), F], 5, { reparti: ["Biglietteria", "Sale"], cerca: "custodi mostra monumento parco" }),
  giro(CUL, "biblioteca", "Biblioteca", "Mattina e pomeriggio in settimana, sabato mattina a turno.",
    [M("8:30-14:30", 2, SABDOM), P("13:30-19:30", 2, SABDOM), t("SB", "Sabato", "9-13", 2, C.oliva, { chiusi: [1, 2, 3, 4, 5, 7] }), F], "M M M M M SB RI P P P P P RI RI", 7, 4, { cerca: "archivio sala studio universita" }),
  proposta(CUL, "cinema-teatro", "Cinema e teatro", "Pomeriggio e sera tutti i giorni, due persone per gli spettacoli serali.",
    [P("14-20"), S("18-24", 2), F], 4, { reparti: ["Cassa", "Sala"], cerca: "maschere proiezione spettacolo" }),
  proposta(CUL, "palestra", "Palestra e piscina", "Dal lunedì al sabato, dalle 7 alle 22: due persone per turno.",
    [M("7-14:30", 2, DOM), P("14:30-22", 2, DOM), F], 5, { reparti: ["Reception", "Sala", "Vasca"], cerca: "istruttori centro sportivo bagnini fitness" }),

  // ---------- Casa e associazioni ----------
  giro(CAS, "assistenza-familiare", "Assistenza a un familiare", "Qualcuno sempre accanto: quattro persone tra parenti e badanti, turni da 12 ore.",
    [G("8-20"), N("20-8")], "G N RI RI", 1, 4, { cerca: "badante anziani genitori famiglia caregiver ospedale" }),
  giro(CAS, "figli-alternati", "Figli con genitori separati", "Settimane alternate 2-2-3: nessuno dei due sta più di tre giorni senza i figli.",
    [t("CF", "Con i figli", null, null, C.petrolio, { lavoro: false }), t("VA", "Vacanze", null, null, C.salvia, { lavoro: false })], "CF CF - - CF CF CF - - CF CF - - -", 7, 2, { cerca: "affido affidamento condiviso papà mamma", regole: { copertura: false, off_settimanale: false, riposo_ore: 0 } }),
  giro(CAS, "faccende", "Faccende di casa", "Cucina, pulizie e spesa a rotazione, con un giorno libero ciascuno.",
    [t("CU", "Cucina", null, null, C.terracotta, { lavoro: false }), t("PU", "Pulizie", null, null, C.petrolio, { lavoro: false }), t("SP", "Spesa e rifiuti", null, null, C.oliva, { lavoro: false })], "CU PU SP -", 1, 4, { cerca: "coinquilini famiglia studenti appartamento", regole: { copertura: false, off_settimanale: false, riposo_ore: 0 } }),
  proposta(CAS, "associazione", "Associazione di volontariato", "Sede aperta mattina e pomeriggio dal lunedì al sabato, i turni si dividono in parti uguali.",
    [M("9-12:30", 1, DOM), P("15:30-19", 1, DOM)], 6, { cerca: "volontari sede mercatino banco alimentare parrocchia oratorio" }),

  // ---------- Da comporre ----------
  giro(ZERO, "settimana-fissa", "Orario fisso dal lunedì al venerdì", "Tutti con lo stesso orario, sabato e domenica liberi.",
    [G("9-13+14-18", 1, SABDOM), t("PE", "Permesso", null, null, C.rosa, { lavoro: false }), F], "G G G G G RI RI", 7, 1, { cerca: "ufficio studio generico" }),
  { ...base(ZERO, "vuoto", "Da zero", "Solo il riposo: crei tu tutti i turni.", [], 0, { cerca: "generico altro personalizzato" }), ciclo: null, regole: {} },
];
