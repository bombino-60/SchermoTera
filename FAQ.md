# SchermoTera — FAQ e soluzione dei problemi più comuni

Questa pagina raccoglie le domande frequenti e cosa fare se qualcosa non funziona con **SchermoTera**.

Link rapidi:
- **Download ultima versione:** https://github.com/bombino-60/SchermoTera/releases/latest
- **Video guida (installazione e uso):** https://github.com/bombino-60/SchermoTera/releases/download/v1.0.17/SchermoTera-Guida.mp4
- **Checklist di verifica:** `CHECKLIST.md`

---

## Indice rapido — “Cosa fare se...”

| Problema | Soluzione rapida |
|---|---|
| Windows mostra un avviso rosso/“PC protetto” all'apertura di `SchermoTera.exe` | Clicca **Ulteriori informazioni** → **Esegui comunque**. L'eseguibile non è firmato digitalmente; scaricalo solo dalla pagina GitHub ufficiale. |
| Il firewall di Windows chiede il permesso | Consenti l'accesso su **reti private**. Se compare per **node.exe**, è il motore interno di SchermoTera: consenti anche per quello. |
| Il telefono non apre la pagina | Verifica che telefono e PC siano sulla **stessa rete Wi‑Fi**, senza VPN, e usa l'indirizzo mostrato nella finestra o in **Menu → Info** (es. `http://192.168.1.39:51800/`). |
| Il telefono prima funzionava e ora no | Il PC potrebbe aver cambiato IP, essere spento/in sospensione o il firewall potrebbe aver bloccato la porta. Riapri SchermoTera e controlla l'indirizzo in **Menu → Info**. |
| SchermoTera dice “è già in esecuzione” | C'è già un'istanza aperta. Usa quella (la sua finestra mostra l'indirizzo giusto) oppure chiudi la finestra esistente e riavvia. |
| La pagina non si aggiorna | Ricarica la pagina del telefono; verifica che il PC non sia in sospensione e che SchermoTera sia ancora aperto. |
| La luce in alto è gialla anche se CRI Magazzino è aperto | CRI Magazzino deve essere **aggiornato**, **aperto** e **sbloccato** (non in login), sullo **stesso PC**. Attendi qualche secondo: il controllo avviene ogni 2 secondi. |
| La luce resta gialla / non rileva Magazzino | Aggiorna CRI Magazzino (servono gli endpoint `/api/schermotera/...`), sbloccalo e riapri SchermoTera. Controlla che non ci siano VPN o blocchi localhost. |
| Premendo **Inventario** o **Scarica pistola** compare “CRI Magazzino non aperto” | Apri CRI Magazzino sullo stesso PC, sbloccalo e riprova quando la luce diventa verde. |
| Compare “CRI Magazzino bloccato / in login” | Sblocca la sessione di CRI Magazzino (chiudi la maschera di login/blocco) e riprova. |
| Compare “CRI Magazzino da aggiornare” | Installa la versione aggiornata di CRI Magazzino con il ponte SchermoTera, poi riprova. |
| La pistola legge ma i codici non arrivano | Controlla sotto i pulsanti la riga **“Cattura HID USB attiva”**. Se dice “non attiva”, chiudi eventuali vecchie istanze, riavvia SchermoTera e controlla l'antivirus. Se l'app di destinazione è amministratore, avvia SchermoTera come amministratore. |
| I codici vengono digitati in un'altra applicazione invece di andare in MEMORIA | La cattura HID non è attiva oppure l'altra applicazione è in esecuzione come amministratore. Chiudi vecchie istanze/`TeraD5100-Ricevitore.exe`, riavvia SchermoTera come amministratore se necessario. |
| La pistola è in modalità “tempo reale” e i codici non entrano in MEMORIA | È la modalità `%%SpecCode10`: i codici vengono inviati subito al PC. Per tornare alla memorizzazione invia il comando `%%SpecCode11` (anche dal campo di test) o riprogramma la pistola. |
| “Cattura HID USB non attiva” | Riavvia SchermoTera; se persiste, l'antivirus potrebbe bloccare l'helper estratto in `%LOCALAPPDATA%\SchermoTera\runtime`. Aggiungi la cartella tra le esclusioni o reinstalla l'ultima versione. |
| La foto non compare nella MEMORIA / non viene salvata | Apri il dettaglio della riga, tocca **Scatta foto** (o carica una foto) e attendi **“Foto salvata”**. Controlla i permessi fotocamera del browser. |
| La foto non arriva in CRI Magazzino | La foto viene inviata solo per **articoli già esistenti** in Magazzino. Se l'articolo non esiste ancora, SchermoTera ritenta per alcuni minuti: tieni SchermoTera aperto. Se l'articolo viene creato dopo, aspetta o rilancia l'invio. |
| Magazzino chiede di sovrascrivere le foto | Alcuni articoli hanno già una foto in Magazzino: conferma solo se vuoi sostituirle tutte con quelle nuove. |
| Ho cancellato la memoria e non vedo più le foto | Se hai scelto **Cancella anche le foto**, le foto sono state eliminate. Se hai scelto **Mantieni le foto**, ricaricando la stessa rilevazione da **Carica rilevazione** le foto tornano associate ai codici. |
| **Salva rilevazione** non salva sul telefono | È normale: il file viene salvato **sul PC**, nella cartella `rilevazioni`. Non viene scaricato nulla sul telefono. |
| **Carica rilevazione** mostra elenco vuoto | Devi prima salvare almeno una rilevazione dal PC. Controlla che i file `.txt` siano nella cartella mostrata in **Menu → Info** / nel pop-up (`%LOCALAPPDATA%\SchermoTera\data\rilevazioni` per la versione standalone). |
| **Carica rilevazione** aggiunge righe doppie | Il caricamento **aggiunge** le letture alla MEMORIA. Se vuoi ripartire da zero, prima premi **Cancella** (scegliendo se tenere le foto) e poi **Carica rilevazione**. |
| Non trovo il campo **Ref.** | Tocca una riga in MEMORIA: nel riepilogo grigio compare **Modifica**. Nel dettaglio trovi **Ref.** sotto il codice decodificato. |
| Il **Ref.** non compare in Magazzino | Assicurati che CRI Magazzino sia aggiornato e che l'invio avvenga da SchermoTera: il Ref viaggia nel marcatore `{R:...}` e viene ricevuto nell'import inventario/Scarico pistola. |
| Il logo nasconde i pulsanti e non li ritrovo | È la funzione “comprimi”: tocca di nuovo il logo **TeraD5100 Display** in alto per far ricomparire pulsanti e testi di stato. |
| SchermoTera si chiude subito o dà errore | Scarica l'ultima versione, non avviarlo da dentro uno ZIP e controlla di avere Windows 10/11 a 64 bit. Se serve, elimina `%LOCALAPPDATA%\SchermoTera\runtime` e riavvia. |
| Devo aggiornare | Chiudi SchermoTera, scarica il nuovo `SchermoTera.exe` e sostituisci il vecchio. I dati in `%LOCALAPPDATA%\SchermoTera\data` restano. |
| Dove sono i miei dati? Come faccio il backup? | Cartella `%LOCALAPPDATA%\SchermoTera\data` (memoria, foto, rilevazioni). Copia l'intera cartella per il backup; per ripristinare, ricopiala quando SchermoTera è chiuso. |
| Posso usarlo da più telefoni? | Sì, più telefoni sulla stessa Wi‑Fi possono aprire lo stesso indirizzo: vedono e modificano la stessa MEMORIA del PC. |
| È sicuro aprirlo sulla Wi‑Fi pubblica? | No: la pagina non ha password e chi è sulla stessa rete può accedere. Usa reti fidate e non aprire la porta 51800 su Internet. |

---

## Installazione e primo avvio

### Serve installare Node.js o altri programmi?
No. `SchermoTera.exe` è un file unico: contiene Node.js e tutta l'app. Serve solo Windows 10/11.

### Posso salvarlo dove voglio?
Sì. Metti `SchermoTera.exe` in una cartella sul disco (es. Desktop o `C:\SchermoTera`) e fai doppio clic. Evita di eseguirlo direttamente dall'interno di uno ZIP.

### Cosa fa al primo avvio?
Estrae il runtime in `%LOCALAPPDATA%\SchermoTera\runtime\<hash>` (una sola volta) e avvia il server locale. I dati restano in `%LOCALAPPDATA%\SchermoTera\data`. L'avvio successivo è più rapido.

### Perché Windows SmartScreen/antivirus dà un avviso?
L'eseguibile non ha una firma digitale acquistata, quindi può comparire “Windows ha protetto il PC” o un avviso dell'antivirus. Scaricalo solo dalla pagina GitHub ufficiale (`bombino-60/SchermoTera`) e scegli **Ulteriori informazioni → Esegui comunque**. Se usi la versione sorgente con `node.exe`, l'avviso del firewall può riferirsi a `node.exe`.

### Come faccio a far partire SchermoTera all'avvio di Windows?
Crea un collegamento a `SchermoTera.exe` nella cartella `shell:startup` (Premi `Win+R`, scrivi `shell:startup`, Invio, copia il collegamento).

### Come aggiorno?
Chiudi la finestra di SchermoTera (o termina il processo), scarica il nuovo `SchermoTera.exe` e sostituisci il vecchio file. I dati non vengono toccati. Se la nuova versione usa un runtime diverso, viene estratto automaticamente al primo avvio.

### Come lo disinstallo?
Chiudi SchermoTera, elimina `SchermoTera.exe` e, se vuoi rimuovere anche dati e runtime, elimina `%LOCALAPPDATA%\SchermoTera`. Se hai aggiunto regole al firewall, puoi rimuoverle dalle impostazioni di Windows.

---

## Collegamento dal telefono

### Qual è l'indirizzo da aprire sul telefono?
All'avvio la finestra di SchermoTera mostra qualcosa come:
```
Pagina web (cellulare, stessa Wi-Fi):
  http://192.168.1.39:51800/
```
Apri quell'indirizzo nel browser del telefono. Lo trovi sempre anche nella pagina del telefono in **Menu (☰) → Info**.

### Il telefono non si collega: controlli in ordine
1. PC e telefono sono sulla **stessa rete Wi‑Fi**? (Non usare hotspot diverso o rete ospiti con isolamento client.)
2. Il PC è acceso e SchermoTera è in esecuzione (la finestra non è stata chiusa)?
3. Hai disattivato VPN sul telefono/PC?
4. Il firewall di Windows ha consentito l'accesso su **reti private**?
5. L'indirizzo IP del PC è cambiato? Controlla in **Menu → Info** o con `ipconfig` sul PC e usa l'indirizzo aggiornato.
6. Usa `http://` (non `https://`) e la porta giusta (di solito `51800`). Se la porta era occupata, SchermoTera ne sceglie un'altra: guarda la finestra/Info.

### Posso provare prima dal PC?
Sì: apri `http://localhost:51800/` sul PC. Se funziona lì ma non dal telefono, il problema è quasi sempre rete Wi‑Fi/firewall/IP.

### Perché il telefono a volte mostra la pagina vecchia?
La pagina si aggiorna in tempo reale via SSE, ma se il telefono va in sospensione o perde il Wi‑Fi ricaricala. Verifica anche che il server non sia stato chiuso.

### Posso usarlo su due telefoni contemporaneamente?
Sì. Entrambi aprono lo stesso indirizzo e vedono la stessa MEMORIA del PC. Evita solo di fare modifiche contemporanee sugli stessi articoli.

---

## Pistola e lettura codici

### Come arriva il codice dalla pistola?
La pistola Tera D5100 in modalità **USB HID tastiera** invia il codice come una raffica di tasti. SchermoTera la intercetta e la mette in MEMORIA senza scrivere nelle altre applicazioni. La riga sotto i pulsanti mostra **Cattura HID USB attiva** e il numero di codici catturati.

### La riga dice “Cattura HID USB non attiva”
- Chiudi tutte le finestre/processi `SchermoTera` e riapri l'exe.
- Controlla che l'antivirus non abbia bloccato `SchermoTera-HidCapture.exe` nella cartella runtime.
- Non avviare SchermoTera con `SCHERMOTERA_HID_CAPTURE=0` (disattiverebbe la cattura).
- Se l'altra app in primo piano è eseguita come amministratore, Windows blocca l'invio: avvia SchermoTera come amministratore.

### I codici vengono scritti in Magazzino/Blocco note invece che in MEMORIA
La cattura globale non è attiva, oppure l'app in primo piano è amministratore, oppure c'è una vecchia istanza di SchermoTera/TeraD5100-Ricevitore che intercetta i codici. Chiudi le vecchie istanze e riavvia l'ultima versione.

### La pistola non viene proprio riconosciuta
- Verifica che la pistola sia in modalità **USB HID tastiera** (non seriale/COM).
- Prova il campo **Invia codice a mano (test)**: se il codice manuale entra in MEMORIA, il server funziona e il problema è nella pistola/cattura HID.
- Se usi il protocollo TCP della pistola (porta **51700**), chiudi `TeraD5100-Ricevitore.exe` perché occupa la stessa porta.
- Se sulla pistola hai configurato un prefisso speciale, può essere necessario avviare SchermoTera con `SCHERMOTERA_HID_PREFIX` o togliere il prefisso.

### La pistola manda i codici ma non entrano in MEMORIA
Potrebbe essere attiva la modalità **tempo reale** (`%%SpecCode10`): i codici vengono digitati subito al PC e non vengono salvati. Invia `%%SpecCode11` dal campo di test (o riprogramma la pistola) per tornare alla modalità Memorizzazione.

### Come provo senza pistola?
Nel campo **Invia codice a mano (test)** scrivi un codice e premi **Invia**. Sono supportati anche i marcatori:
- `8055136822059**Camicia**` → descrizione “Camicia”
- `8055136822059{L:LOT24|P:240128|S:270128|R:REF-01}**Camicia**` → lotto, date, Ref e descrizione
- Comandi: `%%SpecCode10` tempo reale, `%%SpecCode11` memorizzazione, `%%SpecCode16` invia al PC, `%%SpecCode17` record totali, `%%SpecCode18` cancella memoria.

### Perché non vedo la descrizione del prodotto?
La descrizione può arrivare dal marcatore `**...**` o dai dati GS1, oppure essere inserita a mano: tocca la riga → **Modifica** → **Descrizione articolo** → **SALVA**. La descrizione viene ricordata per quel codice.

---

## CRI Magazzino: luce, invio, foto

### Quando la luce è verde?
Quando CRI Magazzino è **acceso, raggiungibile e sbloccato** (sessione pronta) sullo stesso PC. Se è chiuso, in login/bloccato o non aggiornato, la luce è **gialla**. Il controllo è automatico ogni 2 secondi e non disturba Magazzino.

### Cosa fa **Inventario** (pulsante blu)?
Invia i codici in MEMORIA all'ultimo inventario aperto in CRI Magazzino; se non ce n'è uno aperto, ne crea uno nuovo (“Inventario pistola ...”) e importa i codici. La finestra di Magazzino viene portata in primo piano.

### Cosa fa **Scarica pistola** (pulsante verde)?
Invia la lista dei codici alla finestra centrale della pagina **Scarico pistola** di CRI Magazzino (campo “Coda codici dalla pistola”), che poi elabora la lista come al solito.

### Cosa succede se CRI Magazzino non è aperto o è bloccato?
SchermoTera mostra un pop-up esplicito con il motivo (non aperto / da aggiornare / bloccato o in login) e non perde la MEMORIA. Apri/sblocca/aggiorna Magazzino e riprova.

### Le foto prodotto quando vengono inviate?
Dopo **Inventario** o **Scarica pistola**, SchermoTera invia anche le foto degli articoli in MEMORIA a CRI Magazzino. La foto viene aggiornata solo se l'articolo **esiste già**; se non esiste, SchermoTera ritenta automaticamente per alcuni minuti (tieni aperto SchermoTera). Se l'articolo viene creato dopo in Scarico pistola, la foto viene agganciata appena possibile.

### Perché una foto non arriva in Magazzino?
- L'articolo non esiste ancora in Magazzino (crealo/elabora la lista e attendi il ritentativo).
- CRI Magazzino non è raggiungibile o è bloccato.
- Il codice/GTIN dell'articolo non corrisponde.
- Esiste già una foto per quell'articolo: Magazzino chiede conferma per sovrascrivere tutte le foto.

### Il Ref. arriva a Magazzino?
Sì, se Magazzino è aggiornato: SchermoTera lo trasmette nel marcatore `{R:...}` e Magazzino lo salva nell'articolo e lo mostra nell'anteprima di Scarico pistola/inventario. Il campo si compila nel dettaglio della riga (sotto il codice decodificato).

### La luce resta gialla nonostante Magazzino aperto
1. Magazzino è sulla **stessa macchina**? Il ponte funziona solo in locale (`localhost`, porte 48900–48909).
2. Magazzino è **aggiornato** con gli endpoint `/api/schermotera/...`?
3. È **sbloccato** (non nella schermata di login)?
4. Attendi 2–3 secondi o riavvia SchermoTera.
5. Controlla che non ci siano vecchie istanze di SchermoTera in esecuzione.

---

## Cancella memoria, foto, salva/carica

### Cosa fa il pulsante **Cancella** (rosso)?
Svuota la MEMORIA e chiede cosa fare delle foto prodotto:
- **Cancella anche le foto** → elimina memoria, foto e cronologia;
- **Cancella memoria e mantieni le foto** → svuota solo la memoria; le foto restano salvate per codice;
- **Annulla** → non cancella nulla.

### Se mantengo le foto e poi ricarico la stessa rilevazione, le foto tornano?
Sì. Le foto sono salvate in base al codice prodotto (hash stabile), non al numero di riga: cancellando la memoria con “Mantieni le foto” e ricaricando la stessa lista da **Carica rilevazione**, le foto vengono riassociate automaticamente ai codici corrispondenti.

### Ho scelto “Cancella anche le foto”: posso recuperarle?
No, vengono eliminate dal disco. Se vuoi tenerle per la volta successiva scegli **Mantieni le foto** oppure fai un backup della cartella `%LOCALAPPDATA%\SchermoTera\data`.

### **Salva rilevazione** salva sul telefono?
No: chiede un nome file e lo salva **sul PC** nella cartella `rilevazioni` (standalone: `%LOCALAPPDATA%\SchermoTera\data\rilevazioni`; versione sorgente: `data\rilevazioni`). L'estensione `.txt` viene aggiunta da sola; se il nome esiste già viene aggiunto `-2`, `-3`, ecc. Se lasci il campo vuoto usa `SchermoTera-rilevazione-AAAAMMGG-HHMMSS.txt`.

### **Carica rilevazione** dove prende i file?
Mostra l'elenco dei file `.txt` presenti nella cartella `rilevazioni` del PC e li carica in MEMORIA mantenendo quantità, descrizione, Ref., lotto, date e data/ora. Non legge file dal telefono.

### Il file di rilevazione è modificabile?
Sì: è un normale file di testo (TSV con intestazione `# SchermoTera rilevazione v1` e colonne `codice, codice_visualizzato, gs1, gtin, seriale, quantita, descrizione, ref, lotto, produzione, scadenza, rilevato`). Puoi aprirlo/ modificarlo sul PC; anche una semplice lista di codici (una riga per codice) viene accettata.

### Caricando una rilevazione compaiono righe doppie
Il caricamento **aggiunge** le letture; non svuota la memoria. Se vuoi sostituire la memoria: premi **Cancella** (scegli se mantenere le foto), poi **Carica rilevazione**.

### Dov'è la cronologia? Come la cancello?
Espandi **CRONOLOGIA LETTURE** in fondo alla pagina e premi **Cancella cronologia**. Viene svuotata solo la cronologia; la MEMORIA resta intatta.

### Il logo TeraD5100 Display ha nascosto i pulsanti
Toccalo di nuovo: mostra/nasconde il blocco con i 3 pulsanti e i testi di stato. La scelta viene ricordata anche dopo aver ricaricato la pagina.

---

## Dati, backup e sicurezza

### Dove sono salvati dati e foto?
Nella versione standalone: `%LOCALAPPDATA%\SchermoTera\data`. Contiene `state.json` (memoria, descrizioni, cronologia, modalità), `photos` (foto prodotto), `rilevazioni` (file di testo salvati) e `outbox` (eventuali file di invio al PC). Il runtime estratto è in `%LOCALAPPDATA%\SchermoTera\runtime`.

### Come faccio il backup?
Chiudi SchermoTera e copia l'intera cartella `%LOCALAPPDATA%\SchermoTera\data` su una chiavetta/OneDrive. Per ripristinare, ricopiala con SchermoTera chiuso.

### La versione standalone e quella sorgente usano gli stessi dati?
No: la versione standalone usa `%LOCALAPPDATA%\SchermoTera\data`; avviando `node server.mjs` dalla cartella del progetto si usa `data\` del progetto. Non sono condivisi automaticamente.

### La pagina è protetta da password? È sicura?
La pagina è pensata per la rete locale e **non ha login**. Chiunque sia sulla stessa rete Wi‑Fi può aprirla e modificare la MEMORIA. Usa solo reti fidate, non fare port forwarding della porta 51800 sul router e limita il firewall alle reti private. Non ci sono servizi cloud: i dati restano sul PC.

### Posso esporlo su Internet per usarlo da fuori?
Non è consigliato e non è supportato di default: servirebbe VPN o configurazione di rete sicura. La pagina non è progettata per essere esposta pubblicamente.

---

## Comandi utili per diagnóstico

- **Pagina PC locale:** `http://localhost:51800/` (sostituisci la porta se diversa).
- **Pagina cellulare:** `http://<IP-del-PC>:<porta>/` (la porta predefinita è 51800).
- **Info nella pagina telefono:** menu ☰ → **Info** mostra versione, URL, stato pistola/HID/Magazzino e cartella rilevazioni.
- **Porte usate:** HTTP pagina `51800`; pistola TCP `51700`; discovery UDP `51701`; CRI Magazzino `48900–48909` (solo localhost).
- **Riavvio pulito versione sorgente:** chiudi la finestra/processo e riavvia `node server.mjs` (o `avvia-schermotera.bat`).
- **Riavvio pulito standalone:** chiudi la finestra di SchermoTera (o termina il processo `SchermoTera.exe`/`node.exe` associato) e riapri `SchermoTera.exe`.

Se il problema non è in elenco, riparti da questi controlli nell'ordine:
1. La finestra di SchermoTera è aperta e non mostra errori?
2. Da `http://localhost:51800/` sul PC la pagina si apre?
3. La luce in alto è verde o gialla? (Magazzino)
4. La riga “Cattura HID USB” è attiva?
5. Dal telefono, sulla stessa Wi‑Fi, aprendo l'indirizzo di **Info** la pagina si carica?
6. Con un codice inserito a mano in MEMORIA, **Inventario** funziona?
