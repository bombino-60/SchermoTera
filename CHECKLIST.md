# Checklist di verifica SchermoTera

Usa questa lista per controllare che l'applicazione faccia tutto quello che deve.
Spunta `[x]` man mano.

## 1. Intestazione e layout
- [ ] L'intestazione è semplificata: menu ☰ a sinistra, logo **TeraD5100 Display** (Tera e Display arancioni, D5100 bianco) e luce di stato a destra; niente sottotitolo, freccetta o batteria.
- [ ] Sopra ci sono **due pulsanti piccoli affiancati**: **Inventario** e **Cancella**.
- [ ] Sotto c'è **un pulsante largo quanto i due**: **Scarica pistola**.
- [ ] **Inventario** è **blu**.
- [ ] **Cancella** è **rosso**.
- [ ] **Scarica pistola** è **verde**.
- [ ] I pulsanti hanno aspetto realistico (gradiente, ombra, effetto premuto).

## 1a. Logo che nasconde/mostra i comandi
- [ ] Toccando il logo **TeraD5100 Display** in alto si nasconde il blocco con i 3 pulsanti e i due testi di stato (MEMORIA/HID).
- [ ] I riquadri sottostanti (inserimento manuale, MEMORIA, CRONOLOGIA) scorrono in su liberando spazio alle righe codice.
- [ ] Toccando di nuovo il logo il blocco ricompare.
- [ ] Lo stato nascosto/visibile viene ricordato anche ricaricando la pagina.
- [ ] La scelta funziona anche con tastiera (il logo è un pulsante focalizzabile, Invio/Spazio).

## 1b. Responsive mobile-first (telefono e tablet)
- [ ] Su cellulare in verticale (es. 390×844) tutto sta nello schermo, nessuno scroll orizzontale.
- [ ] Su cellulare piccolo (es. 320×568) non ci sono sovrapposizioni o tagli; il dettaglio scorre e SALVA/CHIUDI restano visibili.
- [ ] Su tablet verticale (es. 768×1024) la pagina usa una colonna piu' larga e comoda al tocco, senza scroll orizzontale.
- [ ] Su tablet orizzontale / schermi larghi (es. 1024×768) i riquadri restano **in un'unica colonna centrata**, nello stesso ordine: Inventario/Cancella, Scarica pistola, stato, inserimento manuale, MEMORIA, CRONOLOGIA.
- [ ] Il dettaglio codice su tablet si adatta (piu' largo) e resta scorrevole con SALVA/CHIUDI visibili.
- [ ] I campi hanno dimensione testo >= 16px su mobile (niente zoom automatico iOS) e i pulsanti restano facili da toccare.

## 2. Luce di stato in alto
- [ ] Con **CRI Magazzino spento/non rilevato** la luce è **gialla**.
- [ ] Con **CRI Magazzino acceso ma bloccato/in login** la luce è **gialla**.
- [ ] Con **CRI Magazzino acceso e sbloccato/pronto** la luce è **verde**.
- [ ] La luce cambia da sola entro pochi secondi (circa 2 s), senza ricaricare la pagina.
- [ ] Nel menu ☰ compare lo stato esteso di Magazzino (pronto / bloccato / non rilevato).
- [ ] Premendo **Inventario** o **Scarica pistola** con Magazzino chiuso compare un **pop-up esplicito** “CRI Magazzino non aperto”.
- [ ] Premendo **Inventario** o **Scarica pistola** con Magazzino bloccato/in login compare un **pop-up esplicito** “CRI Magazzino bloccato / in login”.
- [ ] Il pop-up si chiude con **OK**, toccando fuori o con Esc.

## 3. Cattura pistola USB in modalità HID (tastiera)
- [ ] Con SchermoTera avviato, una scansione della pistola viene intercettata **senza aprire pagine sul PC**.
- [ ] Il codice **non viene digitato** nell'altra applicazione aperta (es. Blocco note, browser, Magazzino).
- [ ] Il codice compare in **MEMORIA** nella pagina del telefono e nella **CRONOLOGIA**.
- [ ] La **tastiera umana** del PC continua a funzionare normalmente (lettere, Invio, scorciatoie).
- [ ] Tasti tenuti premuti/auto-repeat non vengono scambiati per scansioni.
- [ ] La riga **Cattura HID USB attiva** è verde e mostra il numero di codici catturati.
- [ ] Se SchermoTera viene chiuso, l'helper HID si chiude da solo (nessun hook orfano).

## 4. Inserimento manuale (test senza pistola)
- [ ] All'apertura della pagina il cursore va **subito nel campo Invia codice a mano** (input già attivo, tastiera pronta).
- [ ] Nel campo **Invia codice a mano (test)** un codice EAN (es. `8055136822059`) viene acquisito e crea una riga in MEMORIA.
- [ ] `8055136822059**Vspe**` imposta la descrizione `Vspe`.
- [ ] `8055136822059{L:LOT1|P:240128|S:290101}**Vspe**` imposta lotto, produzione e scadenza.
- [ ] Un codice GS1/Data Matrix viene letto con GTIN, lotto, date e quantità (AI 37/30).
- [ ] I comandi Tera funzionano: `%%SpecCode11` Memorizzazione, `%%SpecCode10` Tempo reale, `%%SpecCode17` Record totali, `%%SpecCode18` Cancella memoria.

## 5. MEMORIA e dettaglio articolo
- [ ] Ogni riga mostra solo quantità, codice ed eventuale descrizione (niente riga data/ora/lotto/foto, per righe più basse).
- [ ] Quando si acquisisce un nuovo codice, sotto la riga compare subito la **finestra grigia di riepilogo** (dati non editabili): Rilevato Data ora, Ref., Quantità, Lotto, Data produzione, Data scadenza, Foto Presente SI/NO.
- [ ] Nella finestra grigia il pulsante **Modifica** apre la pagina di modifica (dettaglio codice) con tutti i campi editabili.
- [ ] Dopo il salvataggio la finestra grigia mostra i dati aggiornati.
- [ ] Toccando una riga già in MEMORIA si apre/chiude la finestra grigia di riepilogo (non apre direttamente la modifica).
- [ ] Toccando di nuovo la stessa riga o un'altra riga la finestra grigia si chiude/aperta correttamente.
- [ ] Il **Codice decodificato** è modificabile per correggere il codice rilevato; sotto c'è il campo **Ref.**.
- [ ] Il **Ref.** viene trasmesso a CRI Magazzino (marcatore `{R:...}`): in **Scarico pistola** compare nella colonna **Ref** dell'anteprima ed è modificabile/salvato nell'articolo alla registrazione; in **Inventario** aggiorna il Ref dell'articolo importato.
- [ ] La riga ridondante "Codice" sotto Lotto e date è stata rimossa.
- [ ] Nel dettaglio si possono modificare **Quantità** (1–999999), **Descrizione** (max 200), **Lotto**, **Data di produzione**, **Data di scadenza**.
- [ ] **SALVA** salva le modifiche e le ritrovi riaprendo il dettaglio.
- [ ] **Scatta foto** apre la fotocamera del telefono e mostra l'anteprima.
- [ ] La **X** rimuove la foto prodotto.
- [ ] La **X** sulla riga in MEMORIA rimuove solo quella riga (e la sua foto).
- [ ] La MEMORIA e le foto restano dopo la chiusura/riavvio di SchermoTera.

## 5b. Menu ☰: salva/carica rilevazione sul PC e cancella cronologia
- [ ] Il menu ☰ si apre come **drawer/layer sopra la pagina** (sfondo oscurato, scorrimento pagina bloccato), classico menu da cellulare; si chiude con X, toccando fuori o con Esc.
- [ ] Le voci del menu sono, nell'ordine: **Salva rilevazione**, **Carica rilevazione**, **Info** (ultima).
- [ ] **Info** mostra versione SchermoTera, pagine sul cellulare (URL), modalità, pistola TCP, cattura HID, stato Magazzino e cartella rilevazioni sul PC; si torna al menu con Indietro.
- [ ] **Salva rilevazione** apre un pop-up per **dare un nome al file** (estensione `.txt` aggiunta automaticamente; se il nome esiste già viene aggiunto `-2`, `-3`, …); salvando senza nome usa `SchermoTera-rilevazione-AAAAMMGG-HHMMSS.txt`.
- [ ] Il file viene salvato **sul PC** nella cartella dati `rilevazioni` (es. `%LOCALAPPDATA%\SchermoTera\data\rilevazioni` o `data\rilevazioni`), senza scaricare nulla sul telefono.
- [ ] Il file contiene codice, quantità, descrizione, Ref., lotto, date e data/ora ed è leggibile/modificabile sul PC.
- [ ] **Carica rilevazione** mostra l'elenco dei file salvati sul PC; scegliendone uno rimette le letture in MEMORIA mantenendo quantità, descrizione, Ref., lotto, date e data/ora.
- [ ] Funziona anche dopo aver cancellato la memoria; il telefono non usa file propri.
- [ ] Nel menu è visibile il percorso della cartella delle rilevazioni sul PC.
- [ ] In **CRONOLOGIA LETTURE** espansa compare il pulsante **Cancella cronologia** (con conferma); svuota solo la cronologia e lascia intatta la MEMORIA.

## 6. Pulsante **Inventario** (blu)
- [ ] Con MEMORIA vuota mostra “Memoria vuota: nessun codice da inviare”.
- [ ] Con CRI Magazzino spento/bloccato mostra un errore chiaro e non perde i codici.
- [ ] Con Magazzino pronto e **nessun inventario aperto**: apre una nuova sessione (“Inventario pistola …”) e importa i codici conteggiandoli.
- [ ] Con Magazzino pronto e **un inventario già aperto**: invia i codici a **quell'ultimo inventario aperto** (senza crearne un altro).
- [ ] CRI Magazzino si porta sulla pagina della sessione e mostra gli articoli conteggiati.
- [ ] Il messaggio di esito indica sessione, articoli conteggiati, pezzi ed eventuali codici ignorati.
- [ ] I codici restano in MEMORIA (non vengono cancellati dall'invio).

## 7. Pulsante **Scarica pistola** (verde)
- [ ] Apre/porta CRI Magazzino sulla pagina **Scarico pistola**.
- [ ] La lista codici viene incollata nella **finestra centrale “Coda codici dalla pistola”**.
- [ ] Le descrizioni (`**...**`), il lotto e le date vengono riportati nella lista.
- [ ] Premendo **Elabora lista** in Magazzino, i codici vengono elaborati da Magazzino (entrata/uscita automatica).
- [ ] Non viene forzata la creazione di nuovi articoli da SchermoTera.

## 8. Pulsante **Cancella** (rosso)
- [ ] Con MEMORIA non vuota apre un pop-up con 3 scelte: **Cancella anche le foto**, **Cancella memoria e mantieni le foto**, **Annulla**.
- [ ] Con **Cancella memoria e mantieni le foto**: le righe spariscono ma le foto restano salvate per codice; ricaricando la stessa rilevazione da **Carica rilevazione** le foto tornano associate ai codici.
- [ ] Con **Cancella anche le foto**: MEMORIA e foto vengono eliminate; ricaricando la rilevazione le foto risultano assenti.
- [ ] La foto resta associata anche se il codice viene modificato nel dettaglio (correzione codice).
- [ ] Il contatore MEMORIA torna a `0 / 4096`.

## 9. Foto prodotto verso Magazzino
- [ ] Per un articolo **già esistente** in Magazzino, la foto viene salvata nell'articolo dopo Inventario/Scarica pistola.
- [ ] Se l'articolo ha già una foto, SchermoTera chiede conferma per **sovrascriverle tutte**.
- [ ] Se l'articolo **non esiste ancora** al momento dell'invio e viene creato dopo (es. con Elabora lista), la foto viene agganciata automaticamente entro pochi secondi (retry automatico).
- [ ] Magazzino non apre la maschera “Nuovo articolo” a causa della sola sincronizzazione foto.
- [ ] Se Magazzino non è raggiungibile, le foto restano salvate in SchermoTera e non vanno perse.

## 10. Modalità Tempo reale (`%%SpecCode10`)
- [ ] In tempo reale il codice letto viene digitato subito al PC come tastiera HID e **non** entra in MEMORIA.
- [ ] La luce/cronologia indicano la modalità Tempo reale.
- [ ] `%%SpecCode11` riporta alla modalità Memorizzazione.

## 11. Standalone `SchermoTera.exe`
- [ ] Su un PC **senza Node.js installato** l'exe parte con doppio clic (runtime incluso).
- [ ] Al primo avvio prepara il runtime in `%LOCALAPPDATA%\SchermoTera\runtime` (pochi secondi).
- [ ] I dati sono in `%LOCALAPPDATA%\SchermoTera\data` e restano dopo la chiusura/riavvio.
- [ ] Spostando `SchermoTera.exe` in un'altra cartella funziona ancora.
- [ ] Se SchermoTera è **già in esecuzione**, mostra un messaggio chiaro e non va in crash.
- [ ] Se la porta **51800** è occupata da un altro programma, sceglie automaticamente una porta libera (51801, …) e stampa l'indirizzo corretto.
- [ ] Al primo avvio Windows Firewall: consentire `node.exe` sulle reti private per aprire la pagina dal telefono.

## 12. Integrazione con CRI Magazzino
- [ ] Il PC ha CRI Magazzino **aggiornato** (con il ponte locale SchermoTera) aperto e sbloccato.
- [ ] Il telefono e il PC sono sulla **stessa rete Wi-Fi**.
- [ ] La pagina del telefono si aggiorna in tempo reale (nessun refresh manuale necessario).
- [ ] Il pulsante **Invia codice a mano** aggiorna subito MEMORIA e CRONOLOGIA.

## Test automatici
- [ ] `npm test` → tutti i test superati (17/17).
- [ ] `dist\SchermoTera-HidCapture.exe --selftest` → tutti i controlli HID `ok: true`.
