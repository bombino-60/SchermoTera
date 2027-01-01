import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createSchermoTeraApp } from '../server.mjs';

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

async function scan(base, code) {
  const res = await fetch(`${base}/api/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  return { res, json: await res.json() };
}

function tinyJpegDataUrl() {
  const bytes = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    Buffer.alloc(64, 0x20),
    Buffer.from([0xff, 0xd9]),
  ]);
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
}

function tcpClient(port) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: '127.0.0.1', port });
    let buf = '';
    const queue = [];
    const waiters = [];
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let obj;
        try { obj = JSON.parse(line); } catch { continue; }
        if (waiters.length) waiters.shift()(obj); else queue.push(obj);
      }
    });
    sock.once('error', reject);
    sock.on('connect', () => resolve({
      send(obj) { sock.write(JSON.stringify(obj) + '\n'); },
      next(timeoutMs = 3000) {
        return new Promise((res, rej) => {
          if (queue.length) return res(queue.shift());
          const t = setTimeout(() => rej(new Error('timeout TCP')), timeoutMs);
          waiters.push((o) => { clearTimeout(t); res(o); });
        });
      },
      close() { try { sock.end(); sock.destroy(); } catch { /* ignore */ } },
    }));
  });
}

describe('SchermoTera server: pagina web, API manuale, foto, invio al PC, TCP pistola', () => {
  let dataDir;
  let scannerPort;
  let app;
  let base;

  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schermotera-test-'));
    scannerPort = await freePort();
    app = createSchermoTeraApp({
      dataDir, httpPort: 0, scannerPort, discoveryPort: 0, log: () => {},
      typeText: async (text) => ({ ok: true, typed: String(text).length, failed: 0, skipped: '', target: 'MOCK' }),
      magazzinoPort: 0,
    });
    const ports = await app.listen();
    base = `http://127.0.0.1:${ports.httpPort}`;
  });

  after(async () => {
    if (app) await app.close();
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('serve la pagina web verticale con MEMORIA e modulo codice manuale, senza mirino/GRILLETTO', async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Tera<\/span>.*D5100<\/span>.*brand-display">Display<\/span>/);
    assert.doesNotMatch(html, /id="batteryPill"/);
    assert.doesNotMatch(html, /brand-sub|brand-caret/);
    assert.match(html, /MEMORIA/);
    assert.match(html, /manualInput/);
    assert.match(html, /autofocus/);
    assert.match(html, /id="brandToggle"/);
    assert.match(html, /id="controlsBlock"/);
    assert.match(html, /id="saveReadingBtn"/);
    assert.match(html, /id="loadReadingBtn"/);
    assert.match(html, /id="historyClearBtn"/);
    assert.match(html, /id="clearOverlay"/);
    assert.match(html, /id="clearKeepPhotosBtn"/);
    assert.match(html, /id="clearDeletePhotosBtn"/);
    assert.match(html, /id="readingsOverlay"/);
    assert.match(html, /id="readingsList"/);
    assert.match(html, /id="saveOverlay"/);
    assert.match(html, /id="saveFileName"/);
    assert.match(html, /id="saveConfirmBtn"/);
    assert.match(html, /id="menuBackdrop"/);
    assert.match(html, /id="menuDrawer"|class="menu-drawer/);
    assert.match(html, /id="infoBtn"/);
    assert.match(html, /id="menuInfoView"/);
    assert.match(html, /id="infoBackBtn"/);
    assert.match(html, /class="action-btn blue" id="inventoryBtn"/);
    assert.match(html, /class="action-btn red" id="clearBtn"/);
    assert.match(html, /class="action-btn green wide" id="pistolBtn"/);
    assert.doesNotMatch(html, /GRILLETTO/);
    assert.doesNotMatch(html, /previewSurface/);
    const hid = await fetch(`${base}/hid`);
    assert.equal(hid.status, 200);
    assert.match(await hid.text(), /Cattura HID/);
  });

  it('invio manuale codice, modifica campi, foto, invio al PC e cancella memoria', async () => {
    const r1 = await scan(base, '8055136822059**Vspe**');
    assert.equal(r1.res.status, 200);
    assert.equal(r1.json.data.kind, 'data');
    const id = r1.json.data.record.id;
    assert.equal(r1.json.state.records.length, 1);
    assert.equal(r1.json.state.records[0].description, 'Vspe');

    const upd = await fetch(`${base}/api/records/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quantity: 10, description: 'Vspe', lotCode: '402004286', productionDate: '2024-01-28', expiryDate: '2029-01-01' }),
    });
    assert.equal(upd.status, 200);
    const updJson = await upd.json();
    assert.equal(updJson.data.quantity, 10);
    assert.equal(updJson.data.lotCode, '402004286');
    assert.equal(updJson.data.productionDate, '2024-01-28');
    assert.equal(updJson.data.expiryDate, '2029-01-01');

    const photo = await fetch(`${base}/api/records/${id}/photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: tinyJpegDataUrl() }),
    });
    assert.equal(photo.status, 200);
    const st1 = await (await fetch(`${base}/api/state`)).json();
    assert.equal(st1.data.records[0].hasPhoto, true);
    const img = await fetch(`${base}/api/photo/${id}`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.ok((await img.arrayBuffer()).byteLength > 32);

    const up = await fetch(`${base}/api/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const upJson = await up.json();
    assert.equal(upJson.data.kind, 'upload');
    assert.equal(upJson.data.typing.ok, true);
    assert.equal(upJson.data.typing.target, 'MOCK');
    assert.match(upJson.data.message, /digitate come tastiera HID/);
    assert.match(upJson.data.fileName, /^tera-list-\d{8}-\d{6}\.txt$/);
    assert.equal(fs.existsSync(path.join(dataDir, 'outbox', upJson.data.fileName)), true);
    const outText = fs.readFileSync(path.join(dataDir, 'outbox', upJson.data.fileName), 'utf8');
    assert.match(outText, /8055136822059\{L:402004286\|P:240128\|S:290101\}\*\*Vspe\*\*/);

    const clear = await fetch(`${base}/api/memory/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const clearJson = await clear.json();
    assert.equal(clearJson.data.cleared, 1);
    assert.equal(clearJson.state.records.length, 0);
    assert.equal(fs.existsSync(path.join(dataDir, 'photos', `${id}.jpg`)), false);
  });

  it('ascolto TCP pistola: hello/welcome, scan/ack e codice in MEMORIA', async () => {
    const cli = await tcpClient(scannerPort);
    try {
      cli.send({ v: 1, type: 'hello', role: 'scanner', model: 'Tera D5100' });
      const welcome = await cli.next();
      assert.equal(welcome.type, 'welcome');
      assert.equal(welcome.port, scannerPort);
      cli.send({ v: 1, type: 'scan', id: 't1', wire: '80725497**Test HID**\r\n', format: 'CODE_128' });
      const ack = await cli.next();
      assert.equal(ack.type, 'ack');
      assert.equal(ack.id, 't1');
      assert.equal(ack.ok, true);
      cli.send({ v: 1, type: 'ping' });
      const pong = await cli.next();
      assert.equal(pong.type, 'pong');
    } finally {
      cli.close();
    }
    const st = await (await fetch(`${base}/api/state`)).json();
    const rec = st.data.records.find((r) => r.raw === '80725497');
    assert.ok(rec);
    assert.equal(rec.description, 'Test HID');
  });

  it('persistenza stato su disco e ricarica', async () => {
    await scan(base, '8055136822059{L:LOT9|S:301231}**Persist**');
    await app.close();
    app = createSchermoTeraApp({
      dataDir, httpPort: 0, scannerPort: 0, discoveryPort: 0, log: () => {},
      typeText: async (text) => ({ ok: true, typed: String(text).length, failed: 0, skipped: '', target: 'MOCK' }),
      magazzinoPort: 0,
    });
    const ports = await app.listen();
    base = `http://127.0.0.1:${ports.httpPort}`;
    const st = await (await fetch(`${base}/api/state`)).json();
    assert.equal(st.data.records.length >= 2, true);
    const rec = st.data.records.find((r) => r.raw === '8055136822059' && r.lotCode === 'LOT9');
    assert.ok(rec);
    assert.equal(rec.description, 'Persist');
    assert.equal(rec.lotCode, 'LOT9');
    assert.equal(rec.expiryDate, '2030-12-31');
  });

  it('esporta/importa rilevazione in file di testo e cancella cronologia', async () => {
    await fetch(`${base}/api/memory/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await scan(base, '8055136822059{L:LOT9|P:250102|S:281231|R:REF9}**Camice**');
    const exp = await (await fetch(`${base}/api/export`)).json();
    assert.match(exp.data.fileName, /^SchermoTera-rilevazione-\d{8}-\d{6}\.txt$/);
    assert.match(exp.data.text, /# SchermoTera rilevazione v1/);
    assert.match(exp.data.text, /\tREF9\tLOT9\t2025-01-02\t2028-12-31\t/);
    assert.equal(exp.data.count, 1);

    const clear = await (await fetch(`${base}/api/memory/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
    assert.equal(clear.state.records.length, 0);
    const imp = await fetch(`${base}/api/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: exp.data.text }) });
    assert.equal(imp.status, 200);
    const impJson = await imp.json();
    assert.equal(impJson.data.added, 1);
    assert.equal(impJson.state.records.length, 1);
    assert.equal(impJson.state.records[0].refCode, 'REF9');
    assert.equal(impJson.state.records[0].lotCode, 'LOT9');
    assert.equal(impJson.state.records[0].description, 'Camice');

    const hc = await (await fetch(`${base}/api/history/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
    assert.equal(hc.data.cleared >= 1, true);
    assert.equal(hc.state.history.length, 0);
    assert.equal(hc.state.records.length, 1);
  });

  it('salva e carica la rilevazione dalla cartella sul PC', async () => {
    await fetch(`${base}/api/memory/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"keepPhotos":false}' });
    await scan(base, '8055136822059{L:LOT9|R:REF9}**Camice**');
    const save = await fetch(`${base}/api/readings/save`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(save.status, 200);
    const saveJson = await save.json();
    assert.match(saveJson.data.fileName, /^SchermoTera-rilevazione-\d{8}-\d{6}\.txt$/);
    assert.equal(saveJson.data.count, 1);
    assert.equal(fs.existsSync(path.join(dataDir, 'rilevazioni', saveJson.data.fileName)), true);
    const savedText = fs.readFileSync(path.join(dataDir, 'rilevazioni', saveJson.data.fileName), 'utf8');
    assert.match(savedText, /# SchermoTera rilevazione v1/);
    assert.match(savedText, /\tREF9\tLOT9\t/);

    const saveNamed = await fetch(`${base}/api/readings/save`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: 'Rilevazione mia' }),
    });
    const saveNamedJson = await saveNamed.json();
    assert.equal(saveNamedJson.data.fileName, 'Rilevazione mia.txt');
    assert.equal(fs.existsSync(path.join(dataDir, 'rilevazioni', 'Rilevazione mia.txt')), true);
    const saveNamed2 = await fetch(`${base}/api/readings/save`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: 'Rilevazione mia.txt' }),
    });
    assert.equal((await saveNamed2.json()).data.fileName, 'Rilevazione mia-2.txt');
    const saveInvalid = await fetch(`${base}/api/readings/save`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: '...' }),
    });
    assert.equal(saveInvalid.status, 400);

    await fetch(`${base}/api/memory/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"keepPhotos":false}' });
    const list = await (await fetch(`${base}/api/readings`)).json();
    assert.equal(list.data.files.some((f) => f.name === saveJson.data.fileName), true);

    const load = await fetch(`${base}/api/readings/load`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: saveJson.data.fileName }),
    });
    assert.equal(load.status, 200);
    const loadJson = await load.json();
    assert.equal(loadJson.data.added, 1);
    assert.equal(loadJson.data.fileName, saveJson.data.fileName);
    assert.equal(loadJson.state.records.length, 1);
    assert.equal(loadJson.state.records[0].refCode, 'REF9');
    assert.equal(loadJson.state.records[0].description, 'Camice');

    const bad = await fetch(`${base}/api/readings/load`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: '../state.json' }),
    });
    assert.equal(bad.status, 400);
  });

  it('cancella memoria mantenendo le foto e le riassocia ricaricando la rilevazione', async () => {
    await fetch(`${base}/api/memory/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"keepPhotos":false}' });
    const r1 = await scan(base, '80998532**Camel**');
    const oldId = r1.json.data.record.id;
    const photo = await fetch(`${base}/api/records/${oldId}/photo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: tinyJpegDataUrl() }),
    });
    assert.equal(photo.status, 200);
    const exp = await (await fetch(`${base}/api/export`)).json();

    const keep = await fetch(`${base}/api/memory/clear`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"keepPhotos":true}',
    });
    const keepJson = await keep.json();
    assert.equal(keepJson.data.cleared, 1);
    assert.equal(keepJson.data.keepPhotos, true);
    assert.equal(keepJson.state.records.length, 0);

    const imp = await fetch(`${base}/api/import`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: exp.data.text }),
    });
    const impJson = await imp.json();
    assert.equal(impJson.data.added, 1);
    const newId = impJson.state.records[0].id;
    assert.notEqual(newId, oldId);
    assert.equal(impJson.state.records[0].hasPhoto, true);
    const img = await fetch(`${base}/api/photo/${newId}`);
    assert.equal(img.status, 200);

    const del = await fetch(`${base}/api/memory/clear`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"keepPhotos":false}',
    });
    assert.equal((await del.json()).data.cleared, 1);
    const imp2 = await fetch(`${base}/api/import`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: exp.data.text }),
    });
    const imp2Json = await imp2.json();
    assert.equal(imp2Json.state.records[0].hasPhoto, false);
    const img2 = await fetch(`${base}/api/photo/${imp2Json.state.records[0].id}`);
    assert.equal(img2.status, 404);
  });

  it('senza Magazzino aperto Inventario/Scarica pistola restituiscono MAGAZZINO_NOT_FOUND', async () => {
    await scan(base, '80725497');
    const r = await fetch(`${base}/api/send/pistol`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 502);
    const j = await r.json();
    assert.equal(j.code, 'MAGAZZINO_NOT_FOUND');
    assert.match(j.message, /non e' aperto o non e' raggiungibile/);
  });
});

describe('SchermoTera invio foto a CRI Magazzino dopo "Invia al PC"', () => {
  let dataDir;
  let app;
  let base;
  let magPort;
  let magServer;
  const received = [];
  const schermoReceived = [];
  let existing = true;
  let sessionLocked = false;

  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schermotera-mag-'));
    magServer = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (req.method === 'GET' && req.url === '/api/ping') {
          const body = JSON.stringify({ ok: true, app: 'cri-magazzino', name: 'Magazzino Test' });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(body);
          return;
        }
        if (req.method === 'POST' && req.url === '/api/schermotera/pistol-text') {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (sessionLocked) {
            res.writeHead(423, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, code: 'SESSION_LOCKED', message: 'Magazzino bloccato.' }));
            return;
          }
          schermoReceived.push({ target: 'pistol', text: body.text });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, data: { sent: true } }));
          return;
        }
        if (req.method === 'POST' && req.url === '/api/schermotera/inventory') {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          schermoReceived.push({ target: 'inventory', text: body.text });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            ok: true,
            data: {
              sessionId: 7, sessionCode: 'INV-2027-0007', sessionTitle: 'Inventario test', created: true,
              result: { updatedItems: 1, totalUnits: 2, ignoredCodes: 0 },
            },
          }));
          return;
        }
        if (req.method === 'POST' && req.url === '/api/tera-photo') {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          // Sonda di stato SchermoTera (corpo vuoto): nessun salvataggio, solo controllo sessione sbloccata.
          if (!body.code) {
            if (sessionLocked) {
              res.writeHead(423, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, code: 'SESSION_LOCKED', message: 'Magazzino bloccato.' }));
              return;
            }
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, code: 'VALIDATION', message: 'Codice prodotto mancante.' }));
            return;
          }
          received.push(body);
          if (existing && !body.overwrite) {
            res.writeHead(409, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              ok: false, code: 'PHOTO_EXISTS', message: 'Foto già presente.',
              data: { itemCode: body.code, description: 'Articolo Test' },
            }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            ok: true,
            data: { itemCode: body.code, description: body.name || 'Articolo Test', overwritten: Boolean(body.overwrite), fileName: `${body.code}.jpg` },
          }));
          return;
        }
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
      });
    });
    await new Promise((resolve) => magServer.listen(0, '127.0.0.1', resolve));
    magPort = magServer.address().port;
    app = createSchermoTeraApp({
      dataDir, httpPort: 0, scannerPort: 0, discoveryPort: 0, log: () => {},
      magazzinoPort: magPort,
      typeText: async (text) => ({ ok: true, typed: String(text).length, failed: 0, skipped: '', target: 'MOCK' }),
    });
    const ports = await app.listen();
    base = `http://127.0.0.1:${ports.httpPort}`;
  });

  after(async () => {
    if (app) await app.close();
    if (magServer) await new Promise((resolve) => magServer.close(() => resolve()));
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('invia la foto del codice in MEMORIA a /api/tera-photo e gestisce PHOTO_EXISTS con overwrite', async () => {
    const r1 = await scan(base, '8055136822059**Vspe**');
    const id = r1.json.data.record.id;
    const photo = await fetch(`${base}/api/records/${id}/photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: tinyJpegDataUrl() }),
    });
    assert.equal(photo.status, 200);

    const up = await fetch(`${base}/api/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const upJson = await up.json();
    assert.equal(upJson.data.kind, 'upload');
    assert.equal(upJson.data.photoSync.available, true);
    assert.equal(upJson.data.photoSync.total, 1);
    assert.equal(upJson.data.photoSync.conflicts.length, 1);
    assert.equal(received.length, 1);
    assert.equal(received[0].code, '8055136822059');
    assert.equal(received[0].name, ''); // niente nome nelle richieste foto: Magazzino non crea nuovi articoli
    assert.equal(received[0].overwrite, false);
    assert.match(received[0].dataUrl, /^data:image\/jpeg;base64,/);
    assert.match(upJson.data.message, /già presenti: 1/);

    const overwrite = await fetch(`${base}/api/photos/sync`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ overwrite: true }),
    });
    const owJson = await overwrite.json();
    assert.equal(owJson.data.sent, 1);
    assert.equal(owJson.data.overwritten, 1);
    assert.equal(received.length, 2);
    assert.equal(received[1].overwrite, true);
    assert.match(owJson.message, /Foto inviate: 1/);
  });

  it('pulsanti Inventario e Scarica pistola inviano la lista a Magazzino', async () => {
    await fetch(`${base}/api/memory/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await scan(base, '8055136822059**Vspe**');
    await scan(base, '899989657');
    schermoReceived.length = 0;
    const inv = await fetch(`${base}/api/send/inventory`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(inv.status, 200);
    const invJson = await inv.json();
    assert.match(invJson.data.message, /Nuovo inventario aperto INV-2027-0007/);
    assert.match(invJson.data.message, /1 articoli conteggiati, 2 pezzi/);
    assert.equal(schermoReceived[0].target, 'inventory');
    assert.equal(schermoReceived[0].text, '8055136822059**Vspe**\n899989657');

    const pis = await fetch(`${base}/api/send/pistol`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(pis.status, 200);
    const pisJson = await pis.json();
    assert.match(pisJson.data.message, /Scarico pistola/);
    assert.equal(schermoReceived[1].target, 'pistol');
    assert.equal(schermoReceived[1].text, '8055136822059**Vspe**\n899989657');
  });

  it('segnala esplicitamente Magazzino bloccato/in login con codice SESSION_LOCKED', async () => {
    sessionLocked = true;
    try {
      const r = await fetch(`${base}/api/send/pistol`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      assert.equal(r.status, 423);
      const j = await r.json();
      assert.equal(j.code, 'SESSION_LOCKED');
      assert.match(j.message, /bloccato o in login/);
    } finally {
      sessionLocked = false;
    }
  });

  it('rileva CRI Magazzino acceso e pronto (sbloccato) per la luce della pagina', async () => {
    const st = await (await fetch(`${base}/api/state`)).json();
    assert.equal(st.data.magazzino.detected, true);
    assert.equal(st.data.magazzino.ready, true);
    assert.equal(st.data.magazzino.name, 'Magazzino Test');
  });

  it('senza foto la sincronizzazione non chiama Magazzino', async () => {
    await fetch(`${base}/api/memory/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    received.length = 0;
    await scan(base, '80725497');
    const up = await fetch(`${base}/api/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const upJson = await up.json();
    assert.equal(upJson.data.photoSync.total, 0);
    assert.equal(received.length, 0);
  });
});

describe('SchermoTera tempo reale: invio immediato al PC come tastiera', () => {
  let dataDir;
  let app;
  let base;
  const typed = [];

  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schermotera-rt-'));
    app = createSchermoTeraApp({
      dataDir, httpPort: 0, scannerPort: 0, discoveryPort: 0, log: () => {}, magazzinoPort: 0,
      typeText: async (text) => {
        typed.push(String(text));
        return { ok: true, typed: String(text).length, failed: 0, skipped: '', target: 'CRI Magazzino' };
      },
    });
    const ports = await app.listen();
    base = `http://127.0.0.1:${ports.httpPort}`;
  });

  after(async () => {
    if (app) await app.close();
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('con %%SpecCode10 il codice viene digitato subito al PC e non finisce in MEMORIA', async () => {
    const mode = await scan(base, '%%SpecCode10');
    assert.equal(mode.json.data.ok, true);
    const r = await scan(base, '8055136822059**Vspe**');
    assert.equal(r.json.data.realtime, true);
    assert.equal(r.json.state.records.length, 0);
    assert.equal(typed.length, 1);
    assert.match(typed[0], /^8055136822059\*\*Vspe\*\*\r\n$/);
    assert.match(r.json.data.message, /Tempo reale: codice 8055136822059 inviato al PC/);
    const st = await (await fetch(`${base}/api/state`)).json();
    assert.equal(st.data.mode, 'realtime');
    assert.equal(st.data.records.length, 0);

    await scan(base, '%%SpecCode11');
    const r2 = await scan(base, '80725497');
    assert.equal(r2.json.data.realtime, false);
    assert.equal(r2.json.state.records.length, 1);
    assert.equal(typed.length, 1);
  });
});

describe('SchermoTera cattura HID globale (helper Windows)', () => {
  let dataDir;
  let app;
  let base;

  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schermotera-hid-'));
    app = createSchermoTeraApp({
      dataDir, httpPort: 0, scannerPort: 0, discoveryPort: 0, log: () => {}, magazzinoPort: 0,
    });
    const ports = await app.listen();
    base = `http://127.0.0.1:${ports.httpPort}`;
  });

  after(async () => {
    if (app) await app.close();
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('lo stato HID globale parte non attivo e si attiva con il battito dell\'helper', async () => {
    const st0 = await (await fetch(`${base}/api/state`)).json();
    assert.equal(st0.data.hidCapture.active, false);

    const beat = await fetch(`${base}/api/hid/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pid: 1234, active: true, captured: 2, replayed: 10, lastCode: '8055136822059', lastAt: '2027-01-01T10:00:00' }),
    });
    assert.equal(beat.status, 200);
    const st1 = await (await fetch(`${base}/api/state`)).json();
    assert.equal(st1.data.hidCapture.active, true);
    assert.equal(st1.data.hidCapture.pid, 1234);
    assert.equal(st1.data.hidCapture.captured, 2);
    assert.equal(st1.data.hidCapture.lastCode, '8055136822059');
  });

  it('selftest del classificatore HID: raffiche pistola catturate, tastiera umana lasciata passare', () => {
    if (process.platform !== 'win32') return;
    const exe = path.join(process.cwd(), 'dist', 'SchermoTera-HidCapture.exe');
    if (!fs.existsSync(exe)) return;
    const r = spawnSync(exe, ['--selftest'], { encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const lines = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    assert.ok(lines.length >= 7);
    for (const t of lines) assert.equal(t.ok, true, `${t.test}: ${t.detail}`);
  });
});
