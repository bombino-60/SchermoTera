#!/usr/bin/env node
/**
 * SchermoTera - schermo web per pistola Tera D5100.
 * Server locale senza dipendenze esterne: pagina web per cellulare, API, foto, SSE,
 * ascolto TCP 51700 (protocollo TeraD5100-Ricevitore) e discovery UDP 51701.
 */
import http from 'node:http';
import net from 'node:net';
import dgram from 'node:dgram';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { TeraCore } from './lib/teraCore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_HTTP_PORT = 51800;
const DEFAULT_SCANNER_PORT = 51700;
const DEFAULT_DISCOVERY_PORT = 51701;
const VERSION = '1.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function localAddresses() {
  const list = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) list.push({ name, address: a.address });
    }
  }
  const wifi = list.filter((a) => /wi-?fi|wlan|wireless/i.test(a.name));
  return [...wifi, ...list.filter((a) => !wifi.includes(a))];
}

function readJson(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > maxBytes) {
        done = true;
        reject(Object.assign(new Error('Richiesta troppo grande.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve({});
      try {
        const obj = JSON.parse(text);
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('bad');
        resolve(obj);
      } catch {
        reject(Object.assign(new Error('JSON non valido.'), { status: 400 }));
      }
    });
    req.on('error', () => {
      if (!done) reject(Object.assign(new Error('Richiesta interrotta.'), { status: 400 }));
    });
  });
}

function sendJson(res, status, body) {
  if (res.writableEnded) return;
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(payload.length),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

function timestampForFile(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function createSchermoTeraApp(options = {}) {
  const dataDir = path.resolve(options.dataDir || process.env.SCHERMOTERA_DATA_DIR || path.join(__dirname, 'data'));
  const photosDir = path.join(dataDir, 'photos');
  const outboxDir = path.join(dataDir, 'outbox');
  const readingsDir = path.join(dataDir, 'rilevazioni');
  const stateFile = path.join(dataDir, 'state.json');
  fs.mkdirSync(photosDir, { recursive: true });
  fs.mkdirSync(outboxDir, { recursive: true });
  fs.mkdirSync(readingsDir, { recursive: true });

  let saved = null;
  try {
    saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    saved = null;
  }
  const core = new TeraCore(saved);
  const sseClients = new Set();
  let httpServer = null;
  let tcpServer = null;
  let udpSocket = null;
  let actualHttpPort = null;
  let actualScannerPort = null;
  let helperStatus = { active: false };
  let hidChild = null;
  let magazzinoStatus = { detected: false, ready: false, name: '', host: '', port: 0, checkedAt: 0 };
  let magazzinoTimer = null;
  const pendingPhotos = new Map(); // recordId -> { attempts, firstAt }
  let pendingPhotoTimer = null;
  let log = options.log || ((...a) => console.log(...a));
  const typerExe = options.typeExe || process.env.SCHERMOTERA_TYPE_EXE || path.join(__dirname, 'dist', 'SchermoTera-Type.exe');

  /**
   * Le foto sono salvate per codice prodotto (hash stabile del codice), non per id riga:
   * cosi' cancellando la MEMORIA (mantenendo le foto) e ricaricando la stessa lista
   * le foto vengono riassociate automaticamente ai codici.
   */
  function photoKeyForRecord(rec) {
    const base = String((rec && (rec.raw || rec.code)) || (rec && rec.id) || '').trim();
    return createHash('sha1').update(base, 'utf8').digest('hex').slice(0, 24);
  }

  function photoPathForRecord(rec) {
    return path.join(photosDir, `${photoKeyForRecord(rec)}.jpg`);
  }

  function legacyPhotoPath(id) {
    return path.join(photosDir, `${Number(id)}.jpg`);
  }

  function existingPhotoPath(rec) {
    if (!rec) return '';
    const keyPath = photoPathForRecord(rec);
    if (fs.existsSync(keyPath)) return keyPath;
    const legacy = legacyPhotoPath(rec.id);
    if (fs.existsSync(legacy)) return legacy;
    return '';
  }

  function photoPath(id) {
    const rec = core.state.records.find((r) => r.id === Number(id));
    return rec ? photoPathForRecord(rec) : legacyPhotoPath(id);
  }

  /** Sposta/copia eventuali foto legacy id.jpg nella nuova posizione stabile per codice. */
  function migratePhotoForRecord(rec) {
    if (!rec) return false;
    const keyPath = photoPathForRecord(rec);
    const legacy = legacyPhotoPath(rec.id);
    if (fs.existsSync(keyPath)) {
      if (legacy !== keyPath && fs.existsSync(legacy)) {
        try { fs.rmSync(legacy, { force: true }); } catch { /* ignore */ }
      }
      return true;
    }
    if (fs.existsSync(legacy)) {
      try {
        fs.renameSync(legacy, keyPath);
      } catch {
        try {
          fs.copyFileSync(legacy, keyPath);
          fs.rmSync(legacy, { force: true });
        } catch { /* ignore */ }
      }
      return fs.existsSync(keyPath);
    }
    return false;
  }

  function saveState() {
    try {
      const tmp = `${stateFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(core.serialize(), null, 2), 'utf8');
      fs.renameSync(tmp, stateFile);
    } catch (err) {
      log('[schermotera] salvataggio stato non riuscito:', err.message);
    }
  }

  function statePayload() {
    const snap = core.snapshot({
      version: VERSION,
      httpPort: actualHttpPort || options.httpPort || DEFAULT_HTTP_PORT,
      scannerPort: actualScannerPort || options.scannerPort || DEFAULT_SCANNER_PORT,
      addresses: localAddresses(),
      serverTime: new Date().toISOString(),
      readingsDir,
    });
    snap.records = snap.records.map((r) => ({ ...r, hasPhoto: Boolean(existingPhotoPath(r)) }));
    const lastSeen = Number(helperStatus.lastSeen) || 0;
    snap.hidCapture = {
      ...helperStatus,
      active: Boolean(lastSeen && Date.now() - lastSeen < 10000),
    };
    snap.magazzino = { ...magazzinoStatus };
    return snap;
  }

  function broadcast() {
    if (sseClients.size === 0) return;
    const payload = `event: state\ndata: ${JSON.stringify(statePayload())}\n\n`;
    for (const res of Array.from(sseClients)) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function deletePhoto(id) {
    const rec = core.state.records.find((r) => r.id === Number(id));
    if (!rec) {
      try { fs.rmSync(legacyPhotoPath(id), { force: true }); } catch { /* ignore */ }
      return;
    }
    deletePhotoOfRecord(rec);
  }

  /** Elimina le foto di una riga (mantiene il file condiviso se un altro codice/riga lo usa). */
  function deletePhotoOfRecord(rec) {
    if (!rec) return;
    const key = photoKeyForRecord(rec);
    const keyPath = path.join(photosDir, `${key}.jpg`);
    const shared = core.state.records.some((r) => r.id !== rec.id && photoKeyForRecord(r) === key);
    if (!shared) {
      try { fs.rmSync(keyPath, { force: true }); } catch { /* ignore */ }
    }
    const legacy = legacyPhotoPath(rec.id);
    if (legacy !== keyPath) {
      try { fs.rmSync(legacy, { force: true }); } catch { /* ignore */ }
    }
  }

  function deleteAllPhotos() {
    try {
      for (const f of fs.readdirSync(photosDir)) {
        try { fs.rmSync(path.join(photosDir, f), { force: true }); } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
  }

  function writeOutbox(lines) {
    const fileName = `tera-list-${timestampForFile()}.txt`;
    const filePath = path.join(outboxDir, fileName);
    fs.writeFileSync(filePath, lines.join(''), 'utf8');
    return { fileName, filePath };
  }

  /** Salva una rilevazione in file di testo sul PC (cartella dati\rilevazioni). */
  function saveReadingOnPc(customNameInput = '') {
    if (!core.state.records.length) {
      return { ok: false, status: 400, message: 'Memoria vuota: nessuna lettura da salvare.' };
    }
    let base = String(customNameInput ?? '').trim();
    if (base) {
      base = base
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
        .replace(/^\.+/, '')
        .replace(/[. ]+$/g, '')
        .trim()
        .slice(0, 100);
      if (/\.txt$/i.test(base)) base = base.slice(0, -4).replace(/[. ]+$/g, '').trim();
      if (!base) {
        return { ok: false, status: 400, message: 'Nome file non valido.' };
      }
    } else {
      base = `SchermoTera-rilevazione-${timestampForFile()}`;
    }
    let fileName = `${base}.txt`;
    let filePath = path.join(readingsDir, fileName);
    let n = 2;
    while (fs.existsSync(filePath)) {
      fileName = `${base}-${n}.txt`;
      filePath = path.join(readingsDir, fileName);
      n++;
    }
    const text = core.exportText();
    fs.writeFileSync(filePath, text, 'utf8');
    return {
      ok: true,
      data: {
        fileName,
        filePath,
        dir: readingsDir,
        count: core.state.records.length,
        savedAt: Date.now(),
      },
    };
  }

  /** Elenco file di rilevazione salvati sul PC. */
  function listReadingsOnPc() {
    let files = [];
    try {
      files = fs.readdirSync(readingsDir)
        .filter((f) => f.toLowerCase().endsWith('.txt'))
        .map((name) => {
          try {
            const st = fs.statSync(path.join(readingsDir, name));
            if (!st.isFile()) return null;
            return { name, size: st.size, modifiedAt: st.mtimeMs };
          } catch { return null; }
        })
        .filter(Boolean)
        .sort((a, b) => b.modifiedAt - a.modifiedAt);
    } catch { files = []; }
    return { dir: readingsDir, files };
  }

  /** Carica una rilevazione dal file sul PC (solo file .txt dentro readingsDir). */
  function loadReadingFromPc(fileNameInput) {
    const fileName = path.basename(String(fileNameInput || '').trim());
    if (!fileName || !fileName.toLowerCase().endsWith('.txt')) {
      return { ok: false, status: 400, message: 'Nome file di rilevazione non valido.' };
    }
    const filePath = path.join(readingsDir, fileName);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return { ok: false, status: 404, message: `File di rilevazione non trovato sul PC: ${fileName}` };
    }
    const text = fs.readFileSync(filePath, 'utf8');
    const result = core.importText(text);
    return { ok: true, data: { fileName, filePath, ...result } };
  }

  /**
   * Simulatore tastiera HID: digita il testo nella finestra attiva del PC tramite
   * dist/SchermoTera-Type.exe (SendInput, come la pistola/TeraD5100-Ricevitore).
   */
  let typingChain = Promise.resolve();

  function typeTextToPc(text) {
    // Serializza le digitazioni: due invii ravvicinati non devono mai sovrapporsi nella stessa finestra.
    if (typeof options.typeText === 'function') {
      const run = typingChain.then(() => options.typeText(text));
      typingChain = run.catch(() => {});
      return run;
    }
    const run = typingChain.then(() => typeTextToPcNow(text));
    typingChain = run.catch(() => {});
    return run;
  }

  function typeTextToPcNow(text) {
    return new Promise((resolve) => {
      if (process.platform !== 'win32') {
        resolve({ ok: false, typed: 0, failed: 0, skipped: '', target: '', error: 'Simulatore tastiera HID disponibile solo su Windows.' });
        return;
      }
      if (!fs.existsSync(typerExe)) {
        resolve({ ok: false, typed: 0, failed: 0, skipped: '', target: '', error: `Simulatore tastiera non trovato (${path.basename(typerExe)}). Esegui scripts/build-typer.ps1.` });
        return;
      }
      let settled = false;
      let stdout = '';
      let stderr = '';
      const finish = (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(res);
      };
      const targetProcess = options.targetProcess !== undefined
        ? options.targetProcess
        : (process.env.SCHERMOTERA_TARGET_PROCESS !== undefined ? process.env.SCHERMOTERA_TARGET_PROCESS : 'CRI Magazzino');
      const typerArgs = targetProcess ? ['--target-process', String(targetProcess)] : [];
      const child = spawn(typerExe, typerArgs, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      const timer = setTimeout(() => {
        try { child.kill(); } catch { /* ignore */ }
        finish({ ok: false, typed: 0, failed: 0, skipped: '', target: '', error: 'Timeout simulatore tastiera.' });
      }, 120000);
      child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
      child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
      child.once('error', (err) => {
        finish({ ok: false, typed: 0, failed: 0, skipped: '', target: '', error: err.message || 'Avvio simulatore tastiera non riuscito.' });
      });
      child.once('close', (code) => {
        let parsed = null;
        try {
          const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop() || '';
          parsed = JSON.parse(line);
        } catch { parsed = null; }
        if (!parsed) {
          finish({ ok: false, typed: 0, failed: 0, skipped: '', target: '', error: (stderr || stdout || `uscita ${code}`).trim().slice(0, 300) });
          return;
        }
        const failed = Number(parsed.failed) || 0;
        const ok = code === 0 && failed === 0;
        finish({
          ok,
          typed: Number(parsed.typed) || 0,
          failed,
          skipped: String(parsed.skipped || ''),
          target: String(parsed.target || ''),
          ...(ok ? {} : { error: parsed.error || `HID bloccato su ${failed} tasti (finestra con privilegi superiori?)` }),
        });
      });
      try {
        child.stdin.write(String(text ?? ''), 'utf8');
        child.stdin.end();
      } catch (err) {
        try { child.kill(); } catch { /* ignore */ }
        finish({ ok: false, typed: 0, failed: 0, skipped: '', target: '', error: err.message || 'Scrittura verso simulatore tastiera non riuscita.' });
      }
    });
  }

  /**
   * Come l'app TeraD5100e dopo "Invia al PC": invia a CRI Magazzino le foto prodotto
   * dei codici in MEMORIA via HTTP POST /api/tera-photo ({ code, name, dataUrl, overwrite }).
   * Cerca il server CRI Magazzino in locale (porta 48900-48909, /api/ping app=cri-magazzino).
   */
  async function pingMagazzino(host, port) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 700);
      let res;
      try {
        res = await fetch(`http://${host}:${port}/api/ping`, { signal: controller.signal });
      } finally {
        clearTimeout(t);
      }
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || data.app !== 'cri-magazzino') return null;
      return { host, port, name: String(data.name || host) };
    } catch {
      return null;
    }
  }

  async function findMagazzinoServer() {
    if (options.magazzinoPort === 0) return null;
    if (options.magazzino && options.magazzino.port) {
      return await pingMagazzino(options.magazzino.host || '127.0.0.1', Number(options.magazzino.port));
    }
    if (options.magazzinoPort) {
      const p = Number(options.magazzinoPort);
      for (const h of ['127.0.0.1', 'localhost']) {
        const srv = await pingMagazzino(h, p);
        if (srv) return srv;
      }
      return null;
    }
    const envHost = String(process.env.SCHERMOTERA_MAGAZZINO_HOST || '').trim();
    const hosts = envHost ? [envHost, '127.0.0.1', 'localhost'] : ['127.0.0.1', 'localhost'];
    const ports = [];
    for (let p = 48900; p <= 48909; p++) ports.push(p);
    for (const h of hosts) {
      for (const p of ports) {
        const srv = await pingMagazzino(h, p);
        if (srv) return srv;
      }
    }
    return null;
  }

  /** Magazzino risponde ma e' sbloccato/in login? Lo verifica una richiesta non invasiva
   *  a /api/tera-photo con corpo vuoto: 423 SESSION_LOCKED = bloccato; altri 4xx = sbloccato. */
  async function probeMagazzinoReady(srv) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 1500);
      let res;
      try {
        res = await fetch(`http://${srv.host}:${srv.port}/api/tera-photo`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
          body: JSON.stringify({ code: '', name: '', dataUrl: '', overwrite: false }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(t);
      }
      let json = null;
      try { json = await res.json(); } catch { json = null; }
      if (res.status === 423 || (json && json.code === 'SESSION_LOCKED')) return false;
      if (res.status === 0 || res.status >= 500) return false;
      return true;
    } catch {
      return false;
    }
  }

  async function refreshMagazzinoStatus() {
    let srv = null;
    try { srv = await findMagazzinoServer(); } catch { srv = null; }
    let next;
    if (srv) {
      const ready = await probeMagazzinoReady(srv);
      next = { detected: true, ready, name: srv.name || srv.host, host: srv.host, port: srv.port, checkedAt: Date.now() };
    } else {
      next = { detected: false, ready: false, name: '', host: '', port: 0, checkedAt: Date.now() };
    }
    const changed = next.detected !== magazzinoStatus.detected
      || next.ready !== magazzinoStatus.ready
      || next.name !== magazzinoStatus.name
      || next.port !== magazzinoStatus.port;
    magazzinoStatus = next;
    if (changed) broadcast();
    if (next.ready && pendingPhotos.size > 0) schedulePendingPhotoRetry(300);
    return next;
  }

  async function postMagazzinoJson(srv, apiPath, payload, timeoutMs = 45000) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`http://${srv.host}:${srv.port}${apiPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      let json = null;
      try { json = await res.json(); } catch { json = null; }
      return { status: res.status, json };
    } catch (err) {
      return { status: 0, json: null, error: err && err.message ? err.message : 'connessione non riuscita' };
    } finally {
      clearTimeout(t);
    }
  }

  async function sendCodesToMagazzino(target) {
    const lines = core.buildSendLines();
    if (!lines.length) {
      return { ok: false, status: 400, code: 'EMPTY_MEMORY', message: 'Memoria vuota: nessun codice da inviare.' };
    }
    const text = lines.map((l) => l.replace(/\r?\n$/, '')).join('\n');
    const srv = await findMagazzinoServer();
    if (!srv) {
      return {
        ok: false, status: 502, code: 'MAGAZZINO_NOT_FOUND',
        message: 'Non e\' possibile inviare i codici: CRI Magazzino non e\' aperto o non e\' raggiungibile sul PC. Apri CRI Magazzino e riprova.',
      };
    }
    const apiPath = target === 'inventory' ? '/api/schermotera/inventory' : '/api/schermotera/pistol-text';
    const r = await postMagazzinoJson(srv, apiPath, { text });
    const json = r.json || {};
    if (r.status === 404) {
      return {
        ok: false, status: 502, code: 'MAGAZZINO_OLD',
        message: 'Non e\' possibile inviare i codici: CRI Magazzino non e\' aggiornato. Aggiorna CRI Magazzino e riprova.',
      };
    }
    if (r.status === 423 || json.code === 'SESSION_LOCKED') {
      return {
        ok: false, status: 423, code: 'SESSION_LOCKED',
        message: 'Non e\' possibile inviare i codici: CRI Magazzino e\' bloccato o in login sul PC. Sbloccalo e riprova.',
      };
    }
    if (r.status < 200 || r.status >= 300 || json.ok === false) {
      return { ok: false, status: 422, code: 'MAGAZZINO_ERROR', message: String(json.message || r.error || `Errore Magazzino (HTTP ${r.status}).`) };
    }
    const file = writeOutbox(lines);
    let message;
    let magazzino = null;
    if (target === 'inventory') {
      const d = json.data || {};
      const res = d.result || {};
      const ignored = Number(res.ignoredCodes) || 0;
      const prefix = d.created ? 'Nuovo inventario aperto' : "Inviato all'inventario aperto";
      message = `${prefix}${d.sessionCode ? ` ${d.sessionCode}` : ''}: ${Number(res.updatedItems) || 0} articoli conteggiati, ${Number(res.totalUnits) || 0} pezzi${ignored > 0 ? `, ${ignored} codici ignorati` : ''}.`;
      magazzino = { sessionId: d.sessionId, sessionCode: d.sessionCode, created: Boolean(d.created), result: res };
    } else {
      message = `Lista inviata alla finestra di Scarico pistola (${lines.length} ${lines.length === 1 ? 'riga' : 'righe'}).`;
      magazzino = { sent: true };
    }
    const photoSync = await syncPhotosToMagazzino(false);
    if (photoSync && Array.isArray(photoSync.notFoundIds) && photoSync.notFoundIds.length > 0) {
      addPendingPhotos(photoSync.notFoundIds);
    }
    const suffix = photoSyncSuffix(photoSync);
    if (suffix) message += suffix;
    return {
      ok: true,
      data: { target, sent: lines.length, text, fileName: file.fileName, magazzino, photoSync, message },
    };
  }

  async function postPhotoToMagazzino(srv, payload) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(`http://${srv.host}:${srv.port}/api/tera-photo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      let json = null;
      try { json = await res.json(); } catch { json = null; }
      return { status: res.status, json };
    } catch (err) {
      return { status: 0, json: null, error: err && err.message ? err.message : 'connessione non riuscita' };
    } finally {
      clearTimeout(t);
    }
  }

  async function syncPhotosToMagazzino(overwrite = false, filterIds = null) {
    const unique = new Map();
    for (const rec of core.state.records) {
      if (!rec || !existingPhotoPath(rec)) continue;
      if (filterIds && !filterIds.has(rec.id)) continue;
      const key = String(rec.raw || rec.code || rec.id);
      if (unique.has(key)) continue;
      unique.set(key, rec);
    }
    const summary = {
      available: true,
      server: null,
      total: unique.size,
      sent: 0,
      overwritten: 0,
      drafts: 0,
      alreadyPresent: 0,
      notSent: 0,
      conflicts: [],
      details: [],
      notFoundIds: [],
      note: '',
    };
    if (unique.size === 0) return summary;

    const srv = await findMagazzinoServer();
    if (!srv) {
      summary.available = false;
      summary.notSent = unique.size;
      summary.note = 'CRI Magazzino non raggiungibile: le foto restano salvate in SchermoTera.';
      return summary;
    }
    summary.server = srv;

    let stop = false;
    for (const rec of unique.values()) {
      if (stop) {
        summary.notSent++;
        continue;
      }
      let dataUrl;
      try {
        const buf = fs.readFileSync(existingPhotoPath(rec) || photoPathForRecord(rec));
        dataUrl = `data:image/jpeg;base64,${buf.toString('base64')}`;
      } catch (err) {
        summary.notSent++;
        summary.details.push(`${rec.raw || rec.id}: foto non leggibile (${err.message})`);
        continue;
      }
      // name vuoto: Magazzino aggiorna la foto solo se l'articolo esiste gia' e non apre
      // mai la maschera "Nuovo articolo" (nessuna creazione forzata durante inventario/scarico).
      const r = await postPhotoToMagazzino(srv, {
        code: String(rec.raw || rec.code || ''),
        name: '',
        dataUrl,
        overwrite: Boolean(overwrite),
      });
      const json = r.json || {};
      if (r.status >= 200 && r.status < 300 && json.ok !== false) {
        summary.sent++;
        if (overwrite) summary.overwritten++;
        if (json.data && json.data.draft) summary.drafts++;
        continue;
      }
      if (r.status === 409 || json.code === 'PHOTO_EXISTS') {
        summary.alreadyPresent++;
        summary.conflicts.push({
          id: rec.id,
          code: String(rec.raw || rec.code || ''),
          description: core.descriptionFor(rec.productKey) || String(rec.description || ''),
          itemCode: String((json.data && json.data.code) || ''),
          itemDescription: String((json.data && json.data.description) || ''),
          message: String(json.message || 'Foto già presente in Magazzino.'),
        });
        continue;
      }
      if (r.status === 0 || r.status === 423 || json.code === 'SESSION_LOCKED') {
        summary.notSent++;
        summary.note = String(json.message || r.error || 'CRI Magazzino non disponibile.');
        summary.available = false;
        stop = true;
        continue;
      }
      if (r.status === 404 || json.code === 'ITEM_NOT_FOUND') {
        summary.notSent++;
        summary.notFoundIds.push(rec.id);
        summary.details.push(`${rec.raw || rec.id}: articolo non trovato in Magazzino`);
        continue;
      }
      summary.notSent++;
      summary.details.push(`${rec.raw || rec.id}: ${String(json.message || r.error || `HTTP ${r.status}`)}`);
    }
    return summary;
  }

  function photoSyncSuffix(ps) {
    if (!ps || !ps.total) return '';
    if (!ps.available && ps.sent === 0) {
      return ` · Foto non inviate (${ps.total}): ${ps.note || 'CRI Magazzino non raggiungibile'}`;
    }
    const parts = [`Foto inviate: ${ps.sent}`];
    if (ps.overwritten > 0) parts.push(`sostituite: ${ps.overwritten}`);
    if (ps.conflicts.length > 0) parts.push(`già presenti: ${ps.conflicts.length}`);
    if (ps.notSent > 0) parts.push(`non inviate: ${ps.notSent}`);
    return ` · ${parts.join(', ')}`;
  }

  function prunePendingPhotos() {
    for (const id of Array.from(pendingPhotos.keys())) {
      const rec = core.state.records.find((r) => r.id === id);
      if (!rec || !existingPhotoPath(rec)) pendingPhotos.delete(id);
    }
  }

  function addPendingPhotos(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return;
    for (const id of ids) {
      if (!pendingPhotos.has(id)) pendingPhotos.set(id, { attempts: 0, firstAt: Date.now() });
    }
    schedulePendingPhotoRetry(3500);
  }

  function schedulePendingPhotoRetry(delayMs = 4000) {
    prunePendingPhotos();
    if (pendingPhotos.size === 0) return;
    if (pendingPhotoTimer) return; // gia' programmato
    pendingPhotoTimer = setTimeout(() => {
      pendingPhotoTimer = null;
      void retryPendingPhotos();
    }, Math.max(500, delayMs));
    if (typeof pendingPhotoTimer.unref === 'function') pendingPhotoTimer.unref();
  }

  async function retryPendingPhotos() {
    prunePendingPhotos();
    if (pendingPhotos.size === 0) return;
    if (!magazzinoStatus.detected || !magazzinoStatus.ready) {
      schedulePendingPhotoRetry(4000);
      return;
    }
    const MAX_ATTEMPTS = 150; // ~10 minuti a 4 s
    for (const [id, info] of Array.from(pendingPhotos.entries())) {
      info.attempts += 1;
      if (info.attempts > MAX_ATTEMPTS) pendingPhotos.delete(id);
    }
    const ids = new Set(Array.from(pendingPhotos.keys()));
    if (ids.size === 0) return;
    try {
      const ps = await syncPhotosToMagazzino(false, ids);
      if (!ps.available) {
        schedulePendingPhotoRetry(4000);
        return;
      }
      const failedNotFound = new Set(ps.notFoundIds || []);
      // Considera risolti i record la cui foto e' stata inviata o gestita (non piu' 404).
      for (const id of Array.from(ids)) {
        if (!failedNotFound.has(id)) pendingPhotos.delete(id);
      }
      // Deduplica per codice: se una stessa foto e' fallita per codice diverso non insistere a vuoto.
      if (ps.conflicts.length > 0) pendingPhotos.clear();
      if (pendingPhotos.size > 0) schedulePendingPhotoRetry(4000);
      else broadcast();
    } catch {
      schedulePendingPhotoRetry(5000);
    }
  }

  async function applyOutcome(outcome) {
    if (!outcome) return outcome;
    if (outcome.cleared) {
      for (const r of outcome.cleared) deletePhotoOfRecord(r);
      pendingPhotos.clear();
    }
    if (outcome.uploadLines) {
      if (outcome.uploadLines.length === 0) {
        outcome.typing = { ok: true, typed: 0, failed: 0, skipped: '', target: '' };
        outcome.message = 'Memoria vuota: nessun codice da digitare al PC.';
      } else {
        const file = writeOutbox(outcome.uploadLines);
        outcome.fileName = file.fileName;
        outcome.typing = await typeTextToPc(outcome.uploadLines.join(''));
        if (outcome.typing.ok) {
          const target = outcome.typing.target ? ` in [${outcome.typing.target}]` : '';
          outcome.message = `Invio al PC: ${outcome.uploadLines.length} righe digitate come tastiera HID${target} (${outcome.typing.typed} tasti). File: ${file.fileName}`;
        } else {
          outcome.message = `Invio al PC non riuscito: ${outcome.typing.error || 'errore HID'}. Lista salvata in ${file.fileName}`;
        }
      }
      // Come l'app TeraD5100e: dopo l'invio dei codici sincronizza anche le foto prodotto in CRI Magazzino.
      outcome.photoSync = await syncPhotosToMagazzino(false);
      outcome.message += photoSyncSuffix(outcome.photoSync);
      const last = core.state.history[core.state.history.length - 1];
      if (last && String(last.raw || '').toUpperCase().startsWith('%%SPECCODE16')) {
        last.message = outcome.message;
      }
    }
    // Modalita' Tempo reale (come l'app TeraD5100e): il codice viene digitato subito al PC,
    // nella pagina/finestra di Magazzino attualmente aperta, senza passare dalla MEMORIA.
    if (outcome.kind === 'data' && (outcome.realtime || (outcome.record && outcome.record.source === 'realtime'))) {
      const wire = String(outcome.wire || '');
      outcome.typing = await typeTextToPc(wire);
      const codeLabel = (outcome.record && (outcome.record.code || outcome.record.raw)) || '';
      if (outcome.typing.ok) {
        const target = outcome.typing.target ? ` in [${outcome.typing.target}]` : '';
        outcome.message = `Tempo reale: codice ${codeLabel} inviato al PC come tastiera HID${target} (${outcome.typing.typed} tasti).`;
      } else {
        outcome.message = `Tempo reale: invio al PC non riuscito (${outcome.typing.error || 'errore HID'}) per il codice ${codeLabel}.`;
      }
      const last = core.state.history[core.state.history.length - 1];
      if (last && String(last.label || '').includes('TRASMESSO AL PC')) {
        last.message = outcome.message;
      }
    }
    saveState();
    broadcast();
    return outcome;
  }

  async function processCode(text, opts = {}) {
    const outcome = core.processInput(text, opts);
    return await applyOutcome(outcome);
  }

  function tcpLineHandler(msg) {
    if (!msg || typeof msg !== 'object') return null;
    const type = String(msg.type || '');
    if (type === 'hello') {
      return {
        v: 1, type: 'welcome', receiver: 'TeraD5100-Ricevitore', host: os.hostname(),
        hid: false, version: `SchermoTera ${VERSION}`, port: actualScannerPort || DEFAULT_SCANNER_PORT,
      };
    }
    if (type === 'scan') {
      const text = String(msg.wire ?? msg.raw ?? msg.command ?? '');
      processCode(text, { format: String(msg.format || 'MANUAL') });
      return { v: 1, type: 'ack', id: msg.id, ok: true, count: 1, typed: false, outcome: 'SchermoTera' };
    }
    if (type === 'batch') {
      const items = Array.isArray(msg.items) ? msg.items : [];
      for (const it of items) {
        if (!it) continue;
        processCode(String(it.wire ?? it.raw ?? ''), { format: String(it.format || 'MANUAL') });
      }
      return { v: 1, type: 'ack', id: msg.id, ok: true, count: items.length, typed: false, outcome: 'SchermoTera' };
    }
    if (type === 'ping') return { v: 1, type: 'pong' };
    if (type === 'status') return { v: 1, type: 'pong' };
    return null;
  }

  async function handleHttp(req, res) {
    const method = (req.method || 'GET').toUpperCase();
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendJson(res, 400, { ok: false, message: 'URL non valido.' });
      return;
    }
    const pathname = url.pathname;

    if (method === 'GET' && pathname === '/api/state') {
      sendJson(res, 200, { ok: true, data: statePayload() });
      return;
    }

    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`event: state\ndata: ${JSON.stringify(statePayload())}\n\n`);
      sseClients.add(res);
      const keep = setInterval(() => {
        try { res.write(': ping\n\n'); } catch { /* ignore */ }
      }, 25000);
      req.on('close', () => {
        clearInterval(keep);
        sseClients.delete(res);
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/scan') {
      try {
        const body = await readJson(req, 64 * 1024);
        const code = String(body.code ?? '').trim();
        if (!code) {
          sendJson(res, 400, { ok: false, message: 'Inserisci un codice.' });
          return;
        }
        const outcome = await processCode(code, { format: String(body.format || 'MANUAL') });
        sendJson(res, 200, { ok: true, data: outcome, state: statePayload() });
      } catch (err) {
        sendJson(res, err.status || 500, { ok: false, message: err.message || 'Errore.' });
      }
      return;
    }

    if (method === 'POST' && (pathname === '/api/send/inventory' || pathname === '/api/send/pistol')) {
      try {
        const target = pathname === '/api/send/inventory' ? 'inventory' : 'pistol';
        const result = await sendCodesToMagazzino(target);
        if (!result.ok) {
          sendJson(res, result.status || 400, { ok: false, code: result.code || 'ERROR', message: result.message });
          return;
        }
        sendJson(res, 200, { ok: true, data: result.data, state: statePayload() });
      } catch (err) {
        sendJson(res, 500, { ok: false, message: err.message || 'Errore.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/readings/save') {
      try {
        const body = await readJson(req, 16 * 1024);
        const resSave = saveReadingOnPc(body.fileName);
        if (!resSave.ok) {
          sendJson(res, resSave.status || 400, { ok: false, message: resSave.message });
          return;
        }
        saveState();
        sendJson(res, 200, { ok: true, data: resSave.data });
      } catch (err) {
        sendJson(res, 500, { ok: false, message: err.message || 'Salvataggio rilevazione non riuscito.' });
      }
      return;
    }

    if (method === 'GET' && pathname === '/api/readings') {
      sendJson(res, 200, { ok: true, data: listReadingsOnPc() });
      return;
    }

    if (method === 'POST' && pathname === '/api/readings/load') {
      try {
        const body = await readJson(req, 16 * 1024);
        const resLoad = loadReadingFromPc(body.fileName);
        if (!resLoad.ok) {
          sendJson(res, resLoad.status || 400, { ok: false, message: resLoad.message });
          return;
        }
        saveState();
        broadcast();
        sendJson(res, 200, { ok: true, data: resLoad.data, state: statePayload() });
      } catch (err) {
        sendJson(res, err.status || 500, { ok: false, message: err.message || 'Caricamento rilevazione non riuscito.' });
      }
      return;
    }

    if (method === 'GET' && pathname === '/api/export') {
      try {
        const text = core.exportText();
        const fileName = `SchermoTera-rilevazione-${timestampForFile()}.txt`;
        sendJson(res, 200, { ok: true, data: { fileName, text, count: core.state.records.length } });
      } catch (err) {
        sendJson(res, 500, { ok: false, message: err.message || 'Esportazione non riuscita.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/import') {
      try {
        const body = await readJson(req, 4 * 1024 * 1024);
        const text = typeof body.text === 'string' ? body.text : '';
        if (!text.trim()) {
          sendJson(res, 400, { ok: false, message: 'File di rilevazione vuoto o non valido.' });
          return;
        }
        const result = core.importText(text);
        saveState();
        broadcast();
        sendJson(res, 200, { ok: true, data: result, state: statePayload() });
      } catch (err) {
        sendJson(res, err.status || 500, { ok: false, message: err.message || 'Caricamento non riuscito.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/history/clear') {
      try {
        const cleared = core.clearHistory();
        saveState();
        broadcast();
        sendJson(res, 200, { ok: true, data: { cleared }, state: statePayload() });
      } catch (err) {
        sendJson(res, 500, { ok: false, message: err.message || 'Errore.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/upload') {
      try {
        const outcome = await processCode('%%SpecCode16', { format: 'MANUAL' });
        sendJson(res, 200, { ok: true, data: outcome, state: statePayload() });
      } catch (err) {
        sendJson(res, 500, { ok: false, message: err.message || 'Errore.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/hid/status') {
      try {
        const body = await readJson(req, 16 * 1024);
        const prev = helperStatus;
        const next = {
          active: true,
          pid: Number(body.pid) || 0,
          captured: Number(body.captured) || 0,
          replayed: Number(body.replayed) || 0,
          lastCode: String(body.lastCode || '').slice(0, 300),
          lastAt: String(body.lastAt || '').slice(0, 40),
          lastError: String(body.lastError || '').slice(0, 300),
          lastSeen: Date.now(),
        };
        helperStatus = next;
        // Aggiorna il cellulare solo quando cambia qualcosa di visibile (non a ogni heartbeat).
        if (prev.pid !== next.pid || prev.captured !== next.captured || prev.lastCode !== next.lastCode
          || Boolean(prev.active) !== true) {
          broadcast();
        }
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, err.status || 400, { ok: false, message: err.message || 'Errore.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/photos/sync') {
      try {
        const body = await readJson(req, 64 * 1024);
        const summary = await syncPhotosToMagazzino(Boolean(body.overwrite));
        sendJson(res, 200, { ok: true, data: summary, message: photoSyncSuffix(summary).replace(/^ · /, '') || 'Nessuna foto da inviare.', state: statePayload() });
      } catch (err) {
        sendJson(res, err.status || 500, { ok: false, message: err.message || 'Errore.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/memory/clear') {
      try {
        const body = await readJson(req, 16 * 1024);
        const keepPhotos = body.keepPhotos === true;
        if (keepPhotos) {
          // Migra eventuali foto legacy id.jpg -> file stabile per codice prima di svuotare.
          for (const r of core.state.records) migratePhotoForRecord(r);
        }
        const removed = core.clearMemory();
        pendingPhotos.clear();
        if (!keepPhotos) {
          for (const r of removed) deletePhotoOfRecord(r);
          deleteAllPhotos();
        }
        const history = core.pushHistory({
          status: 'config',
          group: 'Modalità e memoria',
          label: 'COMANDO: Cancella tutti i codici',
          raw: '%%SpecCode18',
          message: keepPhotos
            ? `Memoria svuotata (${removed.length} codici eliminati); foto prodotto mantenute.`
            : `Memoria svuotata (${removed.length} codici eliminati) e foto cancellate.`,
        });
        saveState();
        broadcast();
        sendJson(res, 200, { ok: true, data: { cleared: removed.length, keepPhotos, history }, state: statePayload() });
      } catch (err) {
        sendJson(res, 500, { ok: false, message: err.message || 'Errore.' });
      }
      return;
    }

    const photoGetMatch = /^\/api\/photo\/(\d+)$/.exec(pathname);
    if (photoGetMatch && (method === 'GET' || method === 'HEAD')) {
      const id = Number(photoGetMatch[1]);
      const rec = core.state.records.find((r) => r.id === id);
      const file = rec ? existingPhotoPath(rec) : '';
      if (!file) {
        sendJson(res, 404, { ok: false, message: 'Foto non presente.' });
        return;
      }
      let stat = null;
      try { stat = fs.statSync(file); } catch { stat = null; }
      if (!stat || !stat.isFile()) {
        sendJson(res, 404, { ok: false, message: 'Foto non presente.' });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': String(stat.size),
        'Cache-Control': 'no-store',
      });
      if (method === 'HEAD') res.end();
      else fs.createReadStream(file).pipe(res);
      return;
    }

    const recMatch = /^\/api\/records\/(\d+)$/.exec(pathname);
    if (recMatch) {
      const id = Number(recMatch[1]);
      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        try {
          const body = await readJson(req, 4 * 1024 * 1024);
          const patch = {};
          for (const k of ['raw', 'refCode', 'description', 'quantity', 'lotCode', 'productionDate', 'expiryDate']) {
            if (Object.prototype.hasOwnProperty.call(body, k)) patch[k] = body[k];
          }
          const beforeRec = core.state.records.find((r) => r.id === id);
          const oldPhoto = beforeRec ? existingPhotoPath(beforeRec) : '';
          const oldKey = beforeRec ? photoKeyForRecord(beforeRec) : '';
          const result = core.updateRecord(id, patch);
          if (!result.ok) {
            sendJson(res, 400, { ok: false, message: result.error || 'Modifica non valida.' });
            return;
          }
          if (oldPhoto) {
            const newKeyPath = photoPathForRecord(result.record);
            if (newKeyPath !== oldPhoto) {
              try {
                if (!fs.existsSync(newKeyPath)) fs.copyFileSync(oldPhoto, newKeyPath);
              } catch { /* ignore */ }
              const stillUsed = core.state.records.some((r) => r.id !== id && photoKeyForRecord(r) === oldKey);
              if (!stillUsed) {
                try { fs.rmSync(oldPhoto, { force: true }); } catch { /* ignore */ }
              }
              const oldLegacy = legacyPhotoPath(id);
              if (oldLegacy !== oldPhoto && fs.existsSync(oldLegacy)) {
                try { fs.rmSync(oldLegacy, { force: true }); } catch { /* ignore */ }
              }
            }
          }
          saveState();
          broadcast();
          sendJson(res, 200, { ok: true, data: result.record, state: statePayload() });
        } catch (err) {
          sendJson(res, err.status || 500, { ok: false, message: err.message || 'Errore.' });
        }
        return;
      }
      if (method === 'DELETE') {
        const result = core.removeRecord(id);
        if (!result.ok) {
          sendJson(res, 404, { ok: false, message: result.error || 'Articolo non trovato.' });
          return;
        }
        deletePhotoOfRecord(result.removed);
        saveState();
        broadcast();
        sendJson(res, 200, { ok: true, data: result, state: statePayload() });
        return;
      }
    }

    const photoMatch = /^\/api\/records\/(\d+)\/photo$/.exec(pathname);
    if (photoMatch) {
      const id = Number(photoMatch[1]);
      const rec = core.state.records.find((r) => r.id === id);
      if (!rec) {
        sendJson(res, 404, { ok: false, message: 'Articolo non trovato.' });
        return;
      }
      if (method === 'POST') {
        try {
          const body = await readJson(req, 8 * 1024 * 1024);
          const dataUrl = String(body.dataUrl || '');
          const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
          if (!m) {
            sendJson(res, 400, { ok: false, message: 'Immagine non valida (serve JPEG).' });
            return;
          }
          // Il client invia JPEG ridimensionato; se arriva altro formato si salva comunque come JPEG solo se jpeg.
          if (!/^jpe?g$/i.test(m[1])) {
            sendJson(res, 400, { ok: false, message: 'Formato non supportato: invia una foto JPEG.' });
            return;
          }
          const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
          if (buf.length < 32) {
            sendJson(res, 400, { ok: false, message: 'Foto vuota.' });
            return;
          }
          fs.writeFileSync(photoPathForRecord(rec), buf);
          const legacy = legacyPhotoPath(id);
          if (legacy !== photoPathForRecord(rec) && fs.existsSync(legacy)) {
            try { fs.rmSync(legacy, { force: true }); } catch { /* ignore */ }
          }
          saveState();
          broadcast();
          sendJson(res, 200, { ok: true, data: { id, hasPhoto: true }, state: statePayload() });
        } catch (err) {
          sendJson(res, err.status || 500, { ok: false, message: err.message || 'Errore.' });
        }
        return;
      }
      if (method === 'DELETE') {
        deletePhoto(id);
        saveState();
        broadcast();
        sendJson(res, 200, { ok: true, data: { id, hasPhoto: false }, state: statePayload() });
        return;
      }
      if (method === 'GET' || method === 'HEAD') {
        const file = existingPhotoPath(rec) || photoPathForRecord(rec);
        let stat = null;
        try { stat = fs.statSync(file); } catch { stat = null; }
        if (!stat || !stat.isFile()) {
          sendJson(res, 404, { ok: false, message: 'Foto non presente.' });
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(stat.size),
          'Cache-Control': 'no-store',
        });
        if (method === 'HEAD') res.end();
        else fs.createReadStream(file).pipe(res);
        return;
      }
    }

    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      serveStatic(res, path.join(PUBLIC_DIR, 'index.html'));
      return;
    }
    if (method === 'GET' && (pathname === '/hid' || pathname === '/hid/')) {
      serveStatic(res, path.join(PUBLIC_DIR, 'hid.html'));
      return;
    }
    if (method === 'GET' && pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (method === 'GET' && /^\/[A-Za-z0-9._-]+$/.test(pathname)) {
      const file = path.join(PUBLIC_DIR, pathname.slice(1));
      if (file.startsWith(PUBLIC_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        serveStatic(res, file);
        return;
      }
    }
    sendJson(res, 404, { ok: false, message: 'Non trovato.' });
  }

  function serveStatic(res, file) {
    try {
      const stat = fs.statSync(file);
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Length': String(stat.size),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      fs.createReadStream(file).pipe(res);
    } catch {
      sendJson(res, 404, { ok: false, message: 'File non trovato.' });
    }
  }

  async function listen() {
    httpServer = http.createServer((req, res) => {
      void handleHttp(req, res).catch((err) => {
        log('[schermotera] errore richiesta:', err);
        if (!res.headersSent) sendJson(res, 500, { ok: false, message: 'Errore interno.' });
        else if (!res.writableEnded) res.end();
      });
    });
    await new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(options.httpPort ?? DEFAULT_HTTP_PORT, '0.0.0.0', resolve);
    });
    actualHttpPort = httpServer.address().port;

    // Rilevamento CRI Magazzino acceso (pallino blu/giallo nella pagina).
    try { await refreshMagazzinoStatus(); } catch { /* ignore */ }
    const magPoll = Number(process.env.SCHERMOTERA_MAGAZZINO_POLL_MS);
    const magPollMs = Number.isFinite(magPoll) && magPoll >= 1000 ? Math.round(magPoll) : 2000;
    if (options.magazzinoPort !== 0) {
      magazzinoTimer = setInterval(() => { void refreshMagazzinoStatus(); }, magPollMs);
      if (typeof magazzinoTimer.unref === 'function') magazzinoTimer.unref();
    }

    // Ascolto pistola: stesso protocollo JSON di TeraD5100-Ricevitore.exe (TCP 51700).
    const scannerPort = options.scannerPort === undefined ? DEFAULT_SCANNER_PORT : options.scannerPort;
    if (scannerPort > 0) {
      try {
        tcpServer = net.createServer((sock) => {
          let buf = '';
          sock.on('data', (chunk) => {
            buf += chunk.toString('utf8');
            let idx;
            while ((idx = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, idx).trim();
              buf = buf.slice(idx + 1);
              if (!line) continue;
              let msg;
              try { msg = JSON.parse(line); } catch { continue; }
              const reply = tcpLineHandler(msg);
              if (reply) {
                try { sock.write(JSON.stringify(reply) + '\n'); } catch { /* ignore */ }
              }
            }
          });
          sock.on('error', () => {});
        });
        await new Promise((resolve, reject) => {
          tcpServer.once('error', reject);
          tcpServer.listen(scannerPort, '0.0.0.0', resolve);
        });
        actualScannerPort = tcpServer.address().port;
        log(`[schermotera] In ascolto pistola TCP ${actualScannerPort}`);
      } catch (err) {
        tcpServer = null;
        actualScannerPort = null;
        log('[schermotera] TCP pistola non avviato:', err.message);
      }
    }

    // Discovery UDP 51701 (stesso magic del ricevitore Tera) per l'app TeraD5100e o bridge.
    const discoveryPort = options.discoveryPort === undefined
      ? (process.env.SCHERMOTERA_DISCOVERY_PORT === '0' ? 0 : DEFAULT_DISCOVERY_PORT)
      : options.discoveryPort;
    if (discoveryPort > 0 && actualScannerPort) {
      try {
        udpSocket = dgram.createSocket('udp4');
        udpSocket.on('message', (msg, rinfo) => {
          if (msg.toString('utf8').trim() !== 'TERAD5100_DISCOVER') return;
          const reply = Buffer.from(JSON.stringify({
            app: 'TeraD5100-Ricevitore',
            port: actualScannerPort,
            host: os.hostname(),
            version: `SchermoTera ${VERSION}`,
          }), 'utf8');
          try { udpSocket.send(reply, rinfo.port, rinfo.address); } catch { /* ignore */ }
        });
        udpSocket.on('error', () => {});
        await new Promise((resolve) => {
          udpSocket.bind(discoveryPort, () => resolve());
          udpSocket.once('error', () => resolve());
        });
      } catch {
        udpSocket = null;
      }
    }
    return { httpPort: actualHttpPort, scannerPort: actualScannerPort };
  }

  /**
   * Avvia l'intercettatore globale HID (SchermoTera-HidCapture.exe): cattura i codici della
   * pistola in modalita' tastiera USB senza farli arrivare alle altre applicazioni del PC.
   */
  function startHidCapture() {
    if (process.platform !== 'win32') {
      return { ok: false, message: 'Cattura HID globale disponibile solo su Windows.' };
    }
    const exe = options.hidCaptureExe || process.env.SCHERMOTERA_HID_EXE
      || path.join(__dirname, 'dist', 'SchermoTera-HidCapture.exe');
    if (!fs.existsSync(exe)) {
      return { ok: false, message: `Helper non trovato: ${exe}. Esegui scripts/build-hidcapture.ps1.` };
    }
    const httpPort = actualHttpPort || DEFAULT_HTTP_PORT;
    const args = ['--server', `http://127.0.0.1:${httpPort}`];
    const gap = Number(process.env.SCHERMOTERA_HID_GAP);
    args.push('--gap', String(Number.isFinite(gap) && gap >= 12 ? Math.round(gap) : 35));
    const minLen = Number(process.env.SCHERMOTERA_HID_MIN_LENGTH);
    args.push('--min-length', String(Number.isFinite(minLen) && minLen >= 1 ? Math.round(minLen) : 4));
    const prefix = process.env.SCHERMOTERA_HID_PREFIX;
    if (prefix) args.push('--prefix', String(prefix));
    if (process.env.SCHERMOTERA_HID_NO_TERMINATOR === '0') args.push('--no-terminator', '0');
    try {
      hidChild = spawn(exe, args, { stdio: 'ignore', windowsHide: true });
      hidChild.once('exit', () => { hidChild = null; });
      hidChild.once('error', (err) => {
        log('[schermotera] cattura HID non avviata:', err.message);
        hidChild = null;
      });
      return { ok: true, exe, pid: hidChild.pid };
    } catch (err) {
      return { ok: false, message: err.message || 'Avvio cattura HID non riuscito.' };
    }
  }

  async function close() {
    if (magazzinoTimer) {
      try { clearInterval(magazzinoTimer); } catch { /* ignore */ }
      magazzinoTimer = null;
    }
    if (pendingPhotoTimer) {
      try { clearTimeout(pendingPhotoTimer); } catch { /* ignore */ }
      pendingPhotoTimer = null;
    }
    if (hidChild) {
      try { hidChild.kill(); } catch { /* ignore */ }
      hidChild = null;
    }
    for (const res of Array.from(sseClients)) {
      try { res.end(); } catch { /* ignore */ }
    }
    sseClients.clear();
    if (udpSocket) {
      try { udpSocket.close(); } catch { /* ignore */ }
      udpSocket = null;
    }
    if (tcpServer) {
      await new Promise((resolve) => tcpServer.close(() => resolve()));
      tcpServer = null;
    }
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(() => resolve()));
      httpServer = null;
    }
    actualHttpPort = null;
    actualScannerPort = null;
  }

  return {
    core,
    dataDir,
    listen,
    close,
    getHttpPort: () => actualHttpPort,
    getScannerPort: () => actualScannerPort,
    getState: statePayload,
    processCode,
    startHidCapture,
  };
}

async function main() {
  const argPort = (name, fallback) => {
    const i = process.argv.indexOf(name);
    if (i >= 0 && i + 1 < process.argv.length) {
      const n = Number(process.argv[i + 1]);
      if (Number.isInteger(n) && n >= 0 && n < 65536) return n;
    }
    return fallback;
  };
  const httpPort = argPort('--port', Number(process.env.SCHERMOTERA_PORT) || DEFAULT_HTTP_PORT);
  const scannerPort = argPort('--scanner-port', process.env.SCHERMOTERA_SCANNER_PORT === '0' ? 0 : (Number(process.env.SCHERMOTERA_SCANNER_PORT) || DEFAULT_SCANNER_PORT));
  const app = createSchermoTeraApp({ httpPort, scannerPort });
  let ports;
  try {
    ports = await app.listen();
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`[ERRORE] La porta ${httpPort} e' gia' in uso. Chiudi l'altra istanza di SchermoTera oppure usa --port <numero> (es. --port 51801).`);
      process.exit(2);
    }
    throw err;
  }
  const { httpPort: hp, scannerPort: sp } = ports;
  const addrs = localAddresses();
  console.log('');
  console.log('SchermoTera avviato.');
  console.log(`Pagina web (cellulare, stessa Wi-Fi):`);
  for (const a of addrs) console.log(`  http://${a.address}:${hp}/   (${a.name})`);
  console.log(`  http://localhost:${hp}/`);
  console.log(`Pistola TCP: ${sp || 'non attivo'} · Discovery UDP: ${sp ? (DEFAULT_DISCOVERY_PORT) : 'off'}`);
  const noHidCapture = process.argv.includes('--no-hid-capture') || process.env.SCHERMOTERA_HID_CAPTURE === '0';
  if (!noHidCapture) {
    const hid = app.startHidCapture();
    if (hid.ok) console.log('Cattura HID globale (pistola USB tastiera): attiva — i codici non arrivano alle altre app');
    else console.log(`Cattura HID globale non attiva: ${hid.message || 'errore'}`);
  } else {
    console.log('Cattura HID globale: disattivata');
  }
  console.log('Premi CTRL+C per chiudere.');
  const shutdown = async () => {
    try { await app.close(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error('Errore avvio SchermoTera:', err);
    process.exit(1);
  });
}
