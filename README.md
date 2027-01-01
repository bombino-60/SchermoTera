# SchermoTera

## Download rapido (GitHub Releases)

Ultimo eseguibile standalone: **https://github.com/bombino-60/SchermoTera/releases/latest**

Video guida (installazione e uso): **https://github.com/bombino-60/SchermoTera/releases/download/v1.0.17/SchermoTera-Guida.mp4**

FAQ e soluzione dei problemi più comuni: **`FAQ.md`**

Problemi comuni in breve: se il telefono non apre la pagina controlla stessa Wi‑Fi, IP in **Menu → Info** e firewall; se la luce resta gialla aggiorna/apri/sblocca CRI Magazzino sul PC; se la pistola non arriva controlla la riga **Cattura HID USB attiva** e chiudi vecchie istanze; se le foto non arrivano in Magazzino verifica che l'articolo esista già. Tutte le soluzioni dettagliate sono in `FAQ.md`.

Scarica **SchermoTera.exe** e avvialo con doppio clic: e' un unico file, non richiede installazione ne' Node.js installato (il runtime e' incluso nell'exe). Funziona su Windows 10/11; alla prima apertura consenti 
ode.exe nel firewall sulle reti private. I dati (memoria, foto, outbox) sono salvati in %LOCALAPPDATA%\SchermoTera\data; il runtime viene estratto una sola volta in %LOCALAPPDATA%\SchermoTera\runtime. Per aggiornare basta sostituire SchermoTera.exe. Per i pulsanti Inventario / Scarica pistola serve CRI Magazzino aggiornato, aperto e sbloccato sullo stesso PC.


Schermo web per **pistola Tera D5100**: il PC resta in ascolto dei codici, li elabora come l'app TeraD5100e e mostra una schermata virtuale che si apre dal cellulare (in verticale) sulla rete locale.

La pagina ricalca l'app scanner Tera D5100 **senza mirino e senza pulsante GRILLETTO** (la lettura arriva dalla pistola) e permette di completare i dati dell'articolo come nel dettaglio dell'app: quantità, descrizione, lotto, data di produzione, data di scadenza e foto prodotto.

## Avvio

Requisiti: Node.js 20+ (nessuna dipendenza npm da installare).

```powershell
cd L:\Progetti\SchermoTera
node server.mjs
```

oppure doppio clic su **`avvia-schermotera.bat`**.

All'avvio vengono stampati gli indirizzi, ad esempio:

```
Pagina web (cellulare, stessa Wi-Fi):
  http://192.168.1.39:51800/
Pagina cattura HID sul PC: http://localhost:51800/hid
Pistola TCP: 51700 · Discovery UDP: 51701
```

Apri l'indirizzo dal cellulare (stessa rete Wi-Fi del PC): la pagina si presenta in verticale come l'app Tera D5100.

Opzioni: `node server.mjs --port 51800 --scanner-port 51700` (oppure variabili `SCHERMOTERA_PORT`, `SCHERMOTERA_SCANNER_PORT`, `SCHERMOTERA_DATA_DIR`).

## Test manuale (senza pistola)

Nella card **Invia codice a mano (test)** inserisci un codice e premi **Invia**. Viene elaborato come se arrivasse dalla pistola:

- `8055136822059` → riga in MEMORIA, quantità 1
- `8055136822059**Vspe**` → descrizione articolo `Vspe` (tra `**...**`)
- `8055136822059{L:402004286|P:240128|S:290101}**Vspe**` → lotto, data produzione, scadenza e descrizione
- codici GS1 (Data Matrix/GS1-128): GTIN, lotto, scadenza, produzione e quantità AI 37/30
- comandi Tera: `%%SpecCode11` (Memorizzazione), `%%SpecCode10` (Tempo reale: ogni codice viene digitato subito al PC nella pagina Magazzino aperta), `%%SpecCode17` (Record totali), `%%SpecCode16` (Invia al PC), `%%SpecCode18` (Cancella memoria)

Toccando una riga in **MEMORIA** si apre il dettaglio: il **Codice decodificato** è modificabile per correzione, sotto c'è il campo **Ref.** (trasmesso a CRI Magazzino nel marcatore `{R:...}` e ricevuto nell'anteprima/articolo di Scarico pistola e nell'import inventario); puoi modificare **Lotto**, **Data di produzione**, **Data di scadenza**, **Quantità**, **Descrizione articolo**, scattare/caricare la **Foto prodotto** (fotocamera del cellulare) e rimuoverla con la X.

I pulsanti in alto sono tre: sopra **Inventario** (piccolo, **blu**) e **Cancella** (piccolo, **rosso**), sotto **Scarica pistola** (largo, **verde**).

- **Inventario**: invia la lista codici (MEMORIA, una riga per codice con descrizione/lotto/date) all'**ultimo inventario ancora aperto** in CRI Magazzino; se non c'è nessuna sessione aperta ne apre una nuova ("Inventario pistola ...") e importa subito i codici conteggiandoli. CRI Magazzino porta la finestra sulla sessione aggiornata. È un ponte locale (`POST /api/schermotera/inventory` su Magazzino, solo localhost): la logica di conteggio resta tutta in Magazzino.
- **Scarica pistola**: invia la lista codici alla **finestra centrale della pagina "Scarico pistola"** di CRI Magazzino (campo "Coda codici dalla pistola"); Magazzino apre/naviga alla pagina e incolla il testo, senza digitazione tastiera. Ponte locale: `POST /api/schermotera/pistol-text`.
- **Cancella**: svuota MEMORIA e cancella le foto collegate.
- **Tempo reale (`%%SpecCode10`)**: come l'app TeraD5100e, ogni codice letto viene inviato **subito** al PC come tastiera HID e non viene aggiunto alla MEMORIA; `%%SpecCode11` torna alla modalità Memorizzazione. Il comando `%%SpecCode16` / `POST /api/upload` mantiene il vecchio invio come tastiera HID (`dist/SchermoTera-Type.exe`, con focus su CRI Magazzino).
- **Cancella memoria**: chiede se cancellare anche le foto prodotto (Cancella anche le foto / Mantieni le foto / Annulla). Le foto sono salvate per codice (hash stabile): mantenendole, ricaricando la stessa rilevazione da **Carica rilevazione** vengono riassociate automaticamente.
- **Menu ☰**: si apre come drawer laterale sopra la pagina (sfondo oscurato). Voci: Salva rilevazione, Carica rilevazione, Info (ultima, con versione, URL telefono, stato pistola/HID/Magazzino e cartella rilevazioni sul PC).
- **Menu Salva/Carica rilevazione**: **Salva rilevazione** chiede il nome del file (estensione .txt automatica) e lo scrive sul PC in data/rilevazioni (standalone: %LOCALAPPDATA%\SchermoTera\data\rilevazioni); **Carica rilevazione** elenca i file salvati sul PC e li ricarica in MEMORIA. Nessun file viene scaricato o letto dal telefono.
- **Foto prodotto**: dopo **Inventario** / **Scarica pistola** le foto dei codici in MEMORIA vengono inviate a **CRI Magazzino** via `POST /api/tera-photo` con `name` vuoto: Magazzino aggiorna la foto **solo se l'articolo esiste già** e non apre mai la maschera "Nuovo articolo". Cerca Magazzino in locale sulle porte `48900-48909` (`GET /api/ping` con `app: "cri-magazzino"`; host alternativo con `SCHERMOTERA_MAGAZZINO_HOST`). Se un articolo ha già una foto viene chiesta conferma per **sovrascriverle tutte**; se Magazzino non è raggiungibile le foto restano salvate in SchermoTera. Se al momento dell'invio l'articolo non esiste ancora (es. viene creato dopo con "Elabora lista" in Scarico pistola), SchermoTera **ritenta automaticamente** l'invio della foto ogni pochi secondi per alcuni minuti: appena l'articolo compare in Magazzino la foto viene agganciata. Sincronizzazione manuale: `POST /api/photos/sync` (`{ "overwrite": true }`).
- **Luce di stato in alto**: **verde** quando CRI Magazzino è acceso, raggiungibile e **sbloccato** (sessione pronta a ricevere); **gialla** se Magazzino non è rilevato oppure è bloccato/in login. Controllo automatico ogni 2 secondi (non invasivo, solo localhost).

## Ascolto della pistola fisica

1. **Pistola in modalità HID via USB (emulazione tastiera) — cattura globale**  
   All'avvio SchermoTera lancia automaticamente **`dist/SchermoTera-HidCapture.exe`** (hook globale `WH_KEYBOARD_LL` + `SendInput`), senza bisogno di tenere aperta nessuna pagina sul PC:
   - riconosce le raffiche rapide della pistola (terminate da Invio/Tab, oppure raffica molto veloce senza terminatore, oppure con prefisso configurato);
   - **le sottrae alle altre applicazioni**: il codice non viene digitato nel programma in primo piano (Magazzino, Blocco note, browser, ecc.);
   - lo invia a SchermoTera (`POST /api/scan`, formato `HID`), quindi compare subito in **MEMORIA** sulla pagina del cellulare;
   - la **tastiera umana normale continua a funzionare**: i tasti vengono trattenuti ~35 ms, riconosciuti come umani e re-iniettati con `SendInput` (nessun carattere va perso);
   - i tasti trattenuti/auto-repeat non vengono scambiati per scansioni.
   
   La riga verde/ambra sotto i pulsanti mostra **Cattura HID USB attiva/non attiva** e il numero di codici catturati.  
   Opzioni (variabili d'ambiente): `SCHERMOTERA_HID_CAPTURE=0` disattiva la cattura globale; `SCHERMOTERA_HID_GAP` (default 35 ms, soglia raffica), `SCHERMOTERA_HID_MIN_LENGTH` (default 4), `SCHERMOTERA_HID_PREFIX` (es. un carattere di prefisso configurato sulla pistola: in quel caso solo i codici con quel prefisso vengono catturati e il prefisso viene rimosso), `SCHERMOTERA_HID_NO_TERMINATOR=0` per richiedere sempre Invio/Tab come terminatore.  
   Per una sicurezza totale contro falsi positivi, si può configurare sulla pistola un prefisso dedicato (es. `~`) e avviare con `SCHERMOTERA_HID_PREFIX=~`.  
   In alternativa, la vecchia pagina **`http://localhost:51800/hid`** resta come test manuale (cattura solo quando è in primo piano).
   
   Nota: se la finestra di destinazione è eseguita come amministratore, Windows blocca l'invio `SendInput` di SchermoTera/HID: avvia SchermoTera come amministratore in quel caso.

2. **Protocollo TCP 51700 (come TeraD5100-Ricevitore.exe)**  
   SchermoTera ascolta su TCP 51700 (JSON per riga: `hello` → `welcome`, `scan`/`batch` → `ack`, `ping` → `pong`) e risponde alla discovery UDP 51701 (`TERAD5100_DISCOVER`, app `TeraD5100-Ricevitore`). Può quindi ricevere i codici dall'app TeraD5100e o da un bridge/seriale personalizzato.  
   Se usi SchermoTera sulla porta 51700, chiudi `TeraD5100-Ricevitore.exe`.

3. **Inserimento manuale** dalla pagina (sempre disponibile).

## Dati e persistenza

- `data/state.json`: memoria, descrizioni, cronologia, modalità
- `data/photos/<id>.jpg`: foto prodotto
- `data/outbox/*.txt`: file prodotti da **Invia al PC**

La pagina si aggiorna in tempo reale con Server-Sent Events (`/api/events`). Il layout e' **mobile-first responsive**: tutti i riquadri restano sempre **in un'unica colonna centrata** (anche su tablet e schermi larghi), con larghezza e spaziature adattate allo schermo e la stessa gerarchia dei comandi (Inventario/Cancella, Scarica pistola, stato, inserimento manuale, MEMORIA, CRONOLOGIA).

## API principali

| Metodo | Percorso | Uso |
|---|---|---|
| GET | `/` | Pagina web cellulare |
| GET | `/hid` | Pagina cattura HID sul PC |
| GET | `/api/state` | Stato corrente |
| GET | `/api/events` | Stream SSE aggiornamenti |
| POST | `/api/scan` | `{ "code": "..." }` codice manuale / pistola |
| POST | `/api/records/:id` | Modifica quantità, descrizione, lotto, date |
| DELETE | `/api/records/:id` | Rimuove riga |
| POST/DELETE/GET | `/api/records/:id/photo` | Foto prodotto (JPEG data URL) |
| GET | `/api/photo/:id` | Immagine JPEG |
| POST | `/api/upload` | Vecchio invio come tastiera HID (file in `data/outbox`) |
| POST | `/api/send/inventory` | Invia la lista all'ultimo inventario aperto o ne apre uno in CRI Magazzino |
| POST | `/api/send/pistol` | Invia la lista alla finestra centrale di "Scarico pistola" in CRI Magazzino |
| POST | `/api/memory/clear` | Cancella memoria e foto |
| POST | `/api/photos/sync` | Invia le foto in MEMORIA a CRI Magazzino (`{ "overwrite": true }` per sostituire) |
| POST | `/api/hid/status` | Heartbeat e statistiche dell'helper di cattura HID globale |

## Checklist di verifica

Vedi **`CHECKLIST.md`** per l'elenco completo dei punti da verificare (colori, luce stato, cattura HID, MEMORIA, pulsanti Inventario / Scarica pistola / Cancella, foto, integrazione Magazzino, standalone).

## Test

```powershell
npm test
```

- `tests/core.test.mjs`: elaborazione codici, marcatori descrizione/lotto/date, GS1, comandi, modifica campi, persistenza
- `tests/server.test.mjs`: pagina web, API manuale, foto, invio al PC, cancellazione, TCP 51700, persistenza

## Struttura

```
SchermoTera/
├─ server.mjs              server HTTP + SSE + TCP 51700 + UDP 51701
├─ lib/teraCore.mjs        elaborazione codici/comandi come TeraD5100e
├─ lib/gs1.cjs             parser GS1/GTIN (condiviso da Magazzino)
├─ lib/scanInput.cjs       decodifica righe, descrizione, lotto/scadenza
├─ commands/tera-d5100-commands.json  catalogo comandi Tera
├─ public/index.html       schermata cellulare verticale
├─ public/style.css        stile scuro TeraD5100e
├─ public/app.js           interfaccia, dettaglio, foto, SSE
├─ public/hid.html / hid.js  cattura HID sul PC
├─ windows/SchermoTeraTyper.cs  sorgente simulatore tastiera HID (SendInput)
├─ dist/SchermoTera-Type.exe    eseguibile compilato per "Invia al PC"
├─ windows/SchermoTeraHidCapture.cs  intercettatore globale HID (WH_KEYBOARD_LL)
├─ windows/SchermoTeraLauncher.cs    launcher dell'exe standalone (estrae runtime+app e avvia node)
├─ scripts/build-standalone.ps1       compila release/SchermoTera.exe con Node.js incluso
├─ dist/SchermoTera-HidCapture.exe   eseguibile cattura globale pistola USB HID
├─ scripts/build-hidcapture.ps1 compilazione helper HID con csc
├─ scripts/build-typer.ps1      compilazione exe con csc (.NET Framework 4.x)
├─ tests/                  test automatici Node
└─ avvia-schermotera.bat   avvio rapido Windows
```
