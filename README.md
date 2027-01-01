# SchermoTera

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
- comandi Tera: `%%SpecCode11` (Memorizzazione), `%%SpecCode10` (Tempo reale), `%%SpecCode17` (Record totali), `%%SpecCode16` (Invia al PC), `%%SpecCode18` (Cancella memoria)

Toccando una riga in **MEMORIA** si apre il dettaglio: puoi modificare **Quantità**, **Descrizione articolo**, **Lotto**, **Data di produzione**, **Data di scadenza**, scattare/caricare la **Foto prodotto** (fotocamera del cellulare) e rimuoverla con la X.

- **Invia al PC**: agisce come la pistola, cioè un **simulatore di tastiera HID**: digita nella finestra attiva del PC le righe di MEMORIA (codice + metadati lotto/date + descrizione) tramite `dist/SchermoTera-Type.exe` (`SendInput` di Windows, stesso principio di `TeraD5100-Ricevitore.exe`), terminando ogni riga con Invio. Per questo, prima di premere **Invia al PC**, porta in primo piano la finestra di destinazione (es. Magazzino o un campo di testo). La lista viene anche salvata in `data/outbox/tera-list-AAAAMMGG-HHMMSS.txt`. Se l'exe non è presente, ricompilalo con `powershell -ExecutionPolicy Bypass -File scripts\build-typer.ps1`.
- **Foto prodotto**: come l'app TeraD5100e, dopo **Invia al PC** le foto dei codici in MEMORIA vengono inviate a **CRI Magazzino** via `POST /api/tera-photo` (`{ code, name, dataUrl, overwrite }`), cercando il server in locale sulle porte `48900-48909` (`GET /api/ping` con `app: "cri-magazzino"`; host alternativo con `SCHERMOTERA_MAGAZZINO_HOST`). Se un articolo ha già una foto in Magazzino viene chiesta conferma per **sovrascriverle tutte**; se Magazzino non è raggiungibile le foto restano salvate in SchermoTera. Si può anche inviare solo la sincronizzazione foto con `POST /api/photos/sync` (`{ "overwrite": true }`).
- **Cancella memoria**: svuota MEMORIA e cancella le foto collegate.

## Ascolto della pistola fisica / bridge

1. **Pistola in modalità HID (ricevitore USB 2,4 GHz/dongle tastiera)**  
   Apri sul PC **`http://localhost:51800/hid`** e lascialo in primo piano: la pagina cattura i codici digitati dalla pistola (Invio/Tab o pausa) e li invia a SchermoTera; il cellulare si aggiorna in tempo reale.

2. **Protocollo TCP 51700 (come TeraD5100-Ricevitore.exe)**  
   SchermoTera ascolta su TCP 51700 (JSON per riga: `hello` → `welcome`, `scan`/`batch` → `ack`, `ping` → `pong`) e risponde alla discovery UDP 51701 (`TERAD5100_DISCOVER`, app `TeraD5100-Ricevitore`). Può quindi ricevere i codici dall'app TeraD5100e o da un bridge/seriale personalizzato.  
   Se usi SchermoTera sulla porta 51700, chiudi `TeraD5100-Ricevitore.exe`.

3. **Inserimento manuale** dalla pagina (sempre disponibile).

## Dati e persistenza

- `data/state.json`: memoria, descrizioni, cronologia, modalità
- `data/photos/<id>.jpg`: foto prodotto
- `data/outbox/*.txt`: file prodotti da **Invia al PC**

La pagina si aggiorna in tempo reale con Server-Sent Events (`/api/events`).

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
| POST | `/api/upload` | Invia al PC (file in `data/outbox`) |
| POST | `/api/memory/clear` | Cancella memoria e foto |
| POST | `/api/photos/sync` | Invia le foto in MEMORIA a CRI Magazzino (`{ "overwrite": true }` per sostituire) |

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
├─ scripts/build-typer.ps1      compilazione exe con csc (.NET Framework 4.x)
├─ tests/                  test automatici Node
└─ avvia-schermotera.bat   avvio rapido Windows
```
