import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const { parseGs1 } = require('./gs1.cjs');
const { splitScanLotMetadata } = require('./scanInput.cjs');

const HISTORY_MAX = 80;
const MAX_DESCRIPTION = 200;

function loadCatalog() {
  try {
    const raw = fs.readFileSync(path.join(rootDir, 'commands', 'tera-d5100-commands.json'), 'utf8');
    const parsed = JSON.parse(raw);
    const map = new Map();
    for (const c of parsed.commands || []) {
      if (c && typeof c.code === 'string') map.set(c.code.toUpperCase(), c);
    }
    return map;
  } catch {
    return new Map();
  }
}

const CATALOG = loadCatalog();

function cleanText(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function clampQuantity(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.max(1, Math.min(999999, Math.floor(n)));
}

function clampInt(value, min, max, fallback) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** Estrae i marcatori **descrizione** (ultima descrizione non vuota) e pulisce il codice. */
function extractDescriptionMarkers(input) {
  let text = String(input ?? '');
  let description = '';
  while (true) {
    const start = text.indexOf('**');
    if (start < 0) break;
    const end = text.indexOf('**', start + 2);
    if (end < 0) break;
    const inner = text.slice(start + 2, end).trim();
    if (inner) description = inner.slice(0, MAX_DESCRIPTION);
    text = text.slice(0, start) + text.slice(end + 2);
  }
  return { code: text, description };
}

function formatYymmdd(iso) {
  if (!isIsoDate(iso)) return '';
  return iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10);
}

function buildMetadataMarker(record) {
  const lot = String(record.lotCode ?? '').trim().slice(0, 40).replace(/\|/g, '/').replace(/[{}]/g, '');
  const ref = String(record.refCode ?? '').trim().slice(0, 80).replace(/\|/g, '/').replace(/[{}]/g, '');
  const prod = formatYymmdd(record.productionDate);
  const exp = formatYymmdd(record.expiryDate);
  const parts = [];
  if (lot) parts.push(`L:${lot}`);
  if (prod) parts.push(`P:${prod}`);
  if (exp) parts.push(`S:${exp}`);
  if (ref) parts.push(`R:${ref}`);
  return parts.length ? `{${parts.join('|')}}` : '';
}

function emptyState() {
  return {
    mode: 'storage',
    records: [],
    descriptions: {},
    history: [],
    nextRecordId: 1,
    battery: 100,
  };
}

function normalizeState(raw) {
  const st = emptyState();
  if (!raw || typeof raw !== 'object') return st;
  st.mode = raw.mode === 'realtime' ? 'realtime' : 'storage';
  st.battery = clampInt(raw.battery, 0, 100, 100);
  st.nextRecordId = clampInt(raw.nextRecordId, 1, 1e9, 1);
  if (raw.descriptions && typeof raw.descriptions === 'object') {
    for (const [k, v] of Object.entries(raw.descriptions)) {
      if (typeof k === 'string' && typeof v === 'string') st.descriptions[k] = v.slice(0, MAX_DESCRIPTION);
    }
  }
  if (Array.isArray(raw.records)) {
    for (const r of raw.records) {
      if (!r || typeof r !== 'object') continue;
      const id = clampInt(r.id, 1, 1e9, 0);
      if (!id) continue;
      st.records.push({
        id,
        raw: String(r.raw ?? ''),
        code: String(r.code ?? r.raw ?? ''),
        format: String(r.format ?? 'MANUAL'),
        time: Number(r.time) || Date.now(),
        productKey: String(r.productKey ?? r.code ?? r.raw ?? ''),
        isGs1: Boolean(r.isGs1),
        gtin: r.gtin ? String(r.gtin) : '',
        serial: r.serial ? String(r.serial) : '',
        quantity: clampQuantity(r.quantity),
        refCode: String(r.refCode ?? r.ref ?? '').slice(0, 80),
        lotCode: String(r.lotCode ?? '').slice(0, 40),
        productionDate: isIsoDate(String(r.productionDate ?? '')) ? String(r.productionDate) : '',
        expiryDate: isIsoDate(String(r.expiryDate ?? '')) ? String(r.expiryDate) : '',
        source: r.source === 'realtime' ? 'realtime' : 'storage',
      });
      if (id >= st.nextRecordId) st.nextRecordId = id + 1;
    }
  }
  if (Array.isArray(raw.history)) {
    for (const h of raw.history.slice(-HISTORY_MAX)) {
      if (!h || typeof h !== 'object') continue;
      st.history.push({
        id: Number(h.id) || 0,
        time: Number(h.time) || Date.now(),
        status: ['ok', 'config', 'error'].includes(h.status) ? h.status : 'ok',
        group: String(h.group ?? ''),
        label: String(h.label ?? ''),
        raw: String(h.raw ?? ''),
        wire: String(h.wire ?? ''),
        message: String(h.message ?? ''),
      });
    }
  }
  const maxHist = st.history.reduce((m, h) => Math.max(m, h.id), 0);
  st.nextHistoryId = Math.max(Number(raw.nextHistoryId) || 1, maxHist + 1);
  return st;
}

export class TeraCore {
  constructor(saved = null) {
    this.state = normalizeState(saved);
    if (!this.state.nextHistoryId) this.state.nextHistoryId = 1;
  }

  serialize() {
    const { nextHistoryId, ...rest } = this.state;
    return { ...rest, nextHistoryId };
  }

  descriptionFor(productKey) {
    return this.state.descriptions[productKey] ?? '';
  }

  recordView(r) {
    const description = this.descriptionFor(r.productKey);
    return { ...r, description };
  }

  snapshot(extra = {}) {
    const records = this.state.records.map((r) => this.recordView(r));
    return {
      mode: this.state.mode,
      battery: this.state.battery,
      records,
      history: this.state.history.slice().reverse(),
      totalItems: records.length,
      totalUnits: records.reduce((s, r) => s + r.quantity, 0),
      ...extra,
    };
  }

  pushHistory(entry) {
    const id = this.state.nextHistoryId || 1;
    this.state.nextHistoryId = id + 1;
    this.state.history.push({
      id,
      time: Date.now(),
      status: entry.status || 'ok',
      group: entry.group || '',
      label: entry.label || '',
      raw: entry.raw || '',
      wire: entry.wire || '',
      message: entry.message || '',
    });
    while (this.state.history.length > HISTORY_MAX) this.state.history.shift();
    return this.state.history[this.state.history.length - 1];
  }

  buildWireForRecord(r) {
    const desc = this.descriptionFor(r.productKey);
    const meta = buildMetadataMarker(r);
    const marker = `${meta}${desc ? `**${desc}**` : ''}`;
    const base = `${r.raw}${marker}\r\n`;
    if (!r.isGs1 && r.quantity > 1) {
      return Array.from({ length: Math.min(999, r.quantity) }, () => base).join('');
    }
    return base;
  }

  buildSendLines() {
    return this.state.records.map((r) => this.buildWireForRecord(r));
  }

  updateRecord(idInput, patch = {}) {
    const id = Number(idInput);
    const r = this.state.records.find((x) => x.id === id);
    if (!r) return { ok: false, error: 'Articolo non trovato.' };
    if (Object.prototype.hasOwnProperty.call(patch, 'raw')) {
      const newRaw = cleanText(patch.raw).slice(0, 2048);
      if (!newRaw) return { ok: false, error: 'Codice non valido.' };
      if (newRaw !== r.raw) {
        const oldKey = r.productKey;
        const oldDesc = this.state.descriptions[oldKey];
        r.raw = newRaw;
        r.code = newRaw;
        r.productKey = newRaw;
        r.isGs1 = false;
        r.gtin = '';
        r.serial = '';
        if (!Object.prototype.hasOwnProperty.call(patch, 'description') && oldDesc) {
          this.state.descriptions[newRaw] = oldDesc;
        }
        if (oldKey !== newRaw) {
          const stillUsed = this.state.records.some((x) => x !== r && x.productKey === oldKey);
          if (!stillUsed) delete this.state.descriptions[oldKey];
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'refCode')) {
      r.refCode = cleanText(patch.refCode).slice(0, 80);
    }
    const descPatch = Object.prototype.hasOwnProperty.call(patch, 'description');
    if (descPatch) {
      const desc = cleanText(patch.description).slice(0, MAX_DESCRIPTION);
      this.state.descriptions[r.productKey] = desc;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'quantity')) {
      r.quantity = clampQuantity(patch.quantity);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'lotCode')) {
      r.lotCode = cleanText(patch.lotCode).slice(0, 40);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'productionDate')) {
      const d = cleanText(patch.productionDate);
      if (d && !isIsoDate(d)) return { ok: false, error: 'Data di produzione non valida.' };
      r.productionDate = d;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'expiryDate')) {
      const d = cleanText(patch.expiryDate);
      if (d && !isIsoDate(d)) return { ok: false, error: 'Data di scadenza non valida.' };
      r.expiryDate = d;
    }
    return { ok: true, record: this.recordView(r) };
  }

  removeRecord(idInput) {
    const id = Number(idInput);
    const idx = this.state.records.findIndex((x) => x.id === id);
    if (idx < 0) return { ok: false, error: 'Articolo non trovato.' };
    const [removed] = this.state.records.splice(idx, 1);
    const stillUsed = this.state.records.some((r) => r.productKey === removed.productKey);
    if (!stillUsed) delete this.state.descriptions[removed.productKey];
    return { ok: true, removed };
  }

  clearMemory() {
    const removed = this.state.records.slice();
    this.state.records = [];
    this.state.descriptions = {};
    return removed;
  }

  clearHistory() {
    const cleared = this.state.history.length;
    this.state.history = [];
    return cleared;
  }

  /** Esporta le letture in un file di testo TSV rileggibile (senza foto). */
  exportText() {
    const clean = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    const lines = [
      '# SchermoTera rilevazione v1',
      'codice\tcodice_visualizzato\tgs1\tgtin\tseriale\tquantita\tdescrizione\tref\tlotto\tproduzione\tscadenza\trilevato',
    ];
    for (const r of this.state.records) {
      const desc = this.descriptionFor(r.productKey) || '';
      lines.push([
        r.raw, r.code, r.isGs1 ? 1 : 0, r.gtin || '', r.serial || '', r.quantity,
        desc, r.refCode || '', r.lotCode || '', r.productionDate || '', r.expiryDate || '', r.time || Date.now(),
      ].map(clean).join('\t'));
    }
    return lines.join('\r\n') + '\r\n';
  }

  /**
   * Importa letture da file di testo:
   * - formato TSV prodotto da exportText() (ripristina codici, quantita, descrizione, ref, lotto, date, data/ora)
   * - in alternativa lista semplice di codici (una riga per codice, anche con marcatori **...** e {L|P|S|R}).
   */
  importText(input) {
    let text = String(input ?? '').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/);
    const added = [];
    const errors = [];
    let skipped = 0;
    const nonEmpty = lines.filter((l) => l.trim() && !l.trim().startsWith('#'));
    if (nonEmpty.length === 0) {
      return { added: 0, skipped: 0, errors: [], records: [] };
    }
    // Rileva il formato TSV (header "codice	..." oppure righe con almeno 6 colonne tabulate).
    const firstLower = nonEmpty[0].toLowerCase();
    const isTsv = firstLower.startsWith('codice\t') || nonEmpty.some((l) => l.split('\t').length >= 6);
    if (isTsv) {
      for (const rawLine of nonEmpty) {
        if (rawLine.toLowerCase().startsWith('codice\t')) continue; // header
        const f = rawLine.split('\t');
        if (f.length < 6) { skipped++; continue; }
        const raw = String(f[0] ?? '').replace(/[\r\n]+/g, ' ').trim();
        if (!raw) { skipped++; continue; }
        const code = String(f[1] ?? '').trim() || raw;
        const isGs1Flag = String(f[2] ?? '').trim() === '1' || String(f[2] ?? '').trim().toLowerCase() === 'true';
        const gtin = String(f[3] ?? '').trim() || (isGs1Flag ? code : '');
        const serial = String(f[4] ?? '').trim();
        const quantity = clampQuantity(f[5]);
        const desc = cleanText(f[6] ?? '').slice(0, MAX_DESCRIPTION);
        const refCode = cleanText(f[7] ?? '').slice(0, 80);
        const lotCode = cleanText(f[8] ?? '').slice(0, 40);
        const prodRaw = cleanText(f[9] ?? '');
        const expRaw = cleanText(f[10] ?? '');
        const prodDate = prodRaw && isIsoDate(prodRaw) ? prodRaw : '';
        const expDate = expRaw && isIsoDate(expRaw) ? expRaw : '';
        if ((prodRaw && !prodDate) || (expRaw && !expDate)) {
          errors.push(`Riga ${raw}: data non valida`);
          skipped++;
          continue;
        }
        const rawTime = Number(f[11]);
        const time = Number.isFinite(rawTime) && rawTime > 0 ? rawTime : Date.now();
        const productKey = isGs1Flag && gtin ? `GTIN:${gtin}` : raw;
        const id = this.state.nextRecordId++;
        const record = {
          id, raw, code, format: 'MANUAL', time, productKey,
          isGs1: isGs1Flag, gtin, serial, quantity, refCode, lotCode,
          productionDate: prodDate, expiryDate: expDate, source: 'storage',
        };
        if (desc) this.state.descriptions[productKey] = desc;
        this.state.records.push(record);
        added.push(this.recordView(record));
      }
    } else {
      // Lista semplice di codici: elabora ogni riga come una scansione in modalita' memorizzazione,
      // senza sporcare la cronologia e senza eseguire comandi di configurazione.
      const prevMode = this.state.mode;
      this.state.mode = 'storage';
      try {
        for (const rawLine of nonEmpty) {
          const line = rawLine.trim();
          if (!line) continue;
          if (line.startsWith('%%')) { errors.push(`Comando non importato: ${line}`); skipped++; continue; }
          const histLen = this.state.history.length;
          const out = this.processInput(line, { format: 'MANUAL' });
          if (this.state.history.length > histLen) this.state.history.length = histLen;
          if (out && out.ok && out.kind === 'data' && out.record && out.record.id > 0) {
            added.push(out.record);
          } else {
            skipped++;
            if (out && out.message) errors.push(out.message);
          }
        }
      } finally {
        this.state.mode = prevMode;
      }
    }
    return { added: added.length, skipped, errors, records: added };
  }

  processInput(input, options = {}) {
    let raw = String(input ?? '');
    // Rimuove terminatori inviati dal lettore/ricevitore
    raw = raw.replace(/[\r\n]+$/g, '').replace(/[\r\n]+/g, ' ');
    while (raw.startsWith('\u001d')) raw = raw.slice(1);
    raw = raw.trim();
    if (!raw) {
      return { ok: false, kind: 'ignored', message: 'Codice vuoto.' };
    }

    const withDesc = extractDescriptionMarkers(raw);
    let code = withDesc.code.trim();
    const markerDescription = withDesc.description;

    const lotMeta = splitScanLotMetadata(code);
    const hasMeta = Boolean(lotMeta.lot || lotMeta.productionDate || lotMeta.expiryDate || lotMeta.ref);
    if (hasMeta) code = lotMeta.code.trim();
    if (!code) {
      return { ok: false, kind: 'ignored', message: 'Codice vuoto dopo i marcatori.' };
    }

    const format = String(options.format || 'MANUAL');
    const keyUpper = code.toUpperCase();

    if (keyUpper.startsWith('%%')) {
      return this.processCommand(keyUpper, code, raw, format);
    }

    // Codice dato: GS1 (AI) oppure barcode/codice semplice.
    let gs1;
    try {
      gs1 = parseGs1(code);
    } catch {
      gs1 = { isGs1: false, gtin: null, lot: null, productionDate: null, expiryDate: null, serial: null, quantity: null };
    }
    const productKey = gs1.isGs1 && gs1.gtin ? `GTIN:${gs1.gtin}` : code;
    const displayCode = (gs1.isGs1 && gs1.gtin ? gs1.gtin : code) || code;
    if (markerDescription) {
      this.state.descriptions[productKey] = markerDescription;
    }
    const lotCode = (lotMeta.lot || (gs1.isGs1 ? gs1.lot : '') || '').trim().slice(0, 40);
    const expiryDate = lotMeta.expiryDate || (gs1.isGs1 && gs1.expiryDate ? gs1.expiryDate : '');
    const productionDate = lotMeta.productionDate || (gs1.isGs1 && gs1.productionDate ? gs1.productionDate : '');
    const quantity = clampQuantity(gs1.isGs1 ? gs1.quantity : null);
    const isRealtime = this.state.mode === 'realtime';
    const id = isRealtime ? 0 : this.state.nextRecordId++;
    const record = {
      id,
      raw: code,
      code: displayCode,
      format,
      time: Date.now(),
      productKey,
      isGs1: Boolean(gs1.isGs1),
      gtin: gs1.gtin || '',
      serial: gs1.serial || '',
      quantity,
      refCode: String(lotMeta.ref || '').slice(0, 80),
      lotCode,
      productionDate,
      expiryDate,
      source: this.state.mode === 'realtime' ? 'realtime' : 'storage',
    };
    if (!isRealtime) this.state.records.push(record);
    const view = this.recordView(record);
    const wire = this.buildWireForRecord(record);
    const history = this.pushHistory({
      status: 'ok',
      group: isRealtime ? 'Tempo reale' : 'Memorizzazione',
      label: isRealtime ? 'TRASMESSO AL PC' : 'Codice memorizzato',
      raw: code,
      wire,
      message: `Codice ${displayCode} acquisito (quantità ${quantity}).`,
    });
    return { ok: true, kind: 'data', realtime: isRealtime, record: view, wire, history };
  }

  processCommand(keyUpper, code, originalRaw, format) {
    const entry = CATALOG.get(keyUpper);
    if (!entry) {
      const history = this.pushHistory({
        status: 'error',
        group: 'Comandi',
        label: 'COMANDO NON RICONOSCIUTO',
        raw: code,
        message: `Codice di configurazione non riconosciuto: ${code}`,
      });
      return { ok: false, kind: 'command', message: history.message, history };
    }
    const label = entry.label || code;
    const action = entry.action || '';
    let message = `Comando: ${label}`;
    let status = 'config';
    let kind = 'command';
    let uploadLines = null;
    let cleared = null;

    if (keyUpper === '%%SPECCODE10') {
      this.state.mode = 'realtime';
      message = 'Modalità Tempo reale attiva.';
    } else if (keyUpper === '%%SPECCODE11') {
      this.state.mode = 'storage';
      message = 'Modalità Memorizzazione attiva.';
    } else if (action === 'upload_all' || keyUpper === '%%SPECCODE16') {
      const lines = this.buildSendLines();
      uploadLines = lines;
      kind = 'upload';
      message = this.state.records.length === 0
        ? 'Memoria vuota: nessun codice da inviare.'
        : `Invio al PC: ${this.state.records.length} codici (${lines.length} righe).`;
    } else if (action === 'clear_memory' || keyUpper === '%%SPECCODE18') {
      const removed = this.clearMemory();
      cleared = removed;
      message = `Memoria svuotata (${removed.length} codici eliminati).`;
    } else if (action === 'query_records' || keyUpper === '%%SPECCODE17') {
      message = `Record totali: ${this.state.records.length}`;
    } else if (action === 'query_battery' || keyUpper === '%%SPECCODE15') {
      message = `Livello batteria: ${this.state.battery}%`;
    } else if (action === 'firmware') {
      message = 'Tera D5100 Ver.02.1.04';
    } else if (action === 'factory_default') {
      message = 'Impostazioni predefinite di fabbrica ripristinate (memoria non modificata).';
    }
    const wire = uploadLines ? uploadLines.join('') : '';
    const history = this.pushHistory({
      status,
      group: entry.group || 'Comandi',
      label: action === 'upload_all' || keyUpper === '%%SPECCODE16' ? 'INVIA AL PC' : `COMANDO: ${label}`,
      raw: code,
      wire,
      message,
    });
    return { ok: true, kind, message, history, uploadLines, cleared, label, action, entry };
  }
}

export function validateIsoDate(v) { return isIsoDate(v); }
