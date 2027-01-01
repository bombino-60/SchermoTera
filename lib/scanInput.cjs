"use strict";
/**
 * Normalizzazione input dei lettori barcode / terminali.
 * Alcuni lettori o software di cattura antepongono al codice una data e ora
 * (es. "2026/12/24 17:33:08 80725497"): il prefisso va ignorato e il codice
 * trattato esattamente come se fosse stato letto da solo.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCAN_QTY_MAX = void 0;
exports.stripLeadingScanTimestamp = stripLeadingScanTimestamp;
exports.normalizeScannedProductCode = normalizeScannedProductCode;
exports.searchInputVariants = searchInputVariants;
exports.splitScanDescription = splitScanDescription;
exports.splitScanLotMetadata = splitScanLotMetadata;
exports.clampScanQuantity = clampScanQuantity;
exports.interpretScanGs1 = interpretScanGs1;
exports.movementDataFromGs1 = movementDataFromGs1;
exports.decodeScanLine = decodeScanLine;
const gs1_1 = require("./gs1.cjs");
const DATE_PART = '(?:\\d{4}[/\\-.]\\d{1,2}[/\\-.]\\d{1,2}|\\d{1,2}[/\\-.]\\d{1,2}[/\\-.]\\d{4})';
const TIME_PART = '\\d{1,2}:\\d{2}(?::\\d{2})?(?:[.,]\\d{1,3})?';
const TIMESTAMP_PREFIX = new RegExp(`^\\s*\\[?${DATE_PART}[T ]+${TIME_PART}\\]?\\s+(.+)$`, 's');
/** Rimuove da 1 a 3 prefissi data/ora anteposti all'input, restituendo il solo codice. */
function stripLeadingScanTimestamp(input) {
    let value = String(input ?? '');
    for (let i = 0; i < 3; i++) {
        const match = value.match(TIMESTAMP_PREFIX);
        if (!match)
            break;
        value = match[1].replace(/^[ \t]+|[ \t]+$/g, '');
    }
    return value;
}
/**
 * Normalizza il codice letto da un barcode/QR come lo usa il programma:
 * - rimuove data/ora anteposta dai lettori;
 * - se e' un GS1 (AI 01) estrae il codice prodotto GTIN;
 * - ignora gli zeri iniziali del codice prodotto.
 */
function normalizeScannedProductCode(input) {
    let stripped = stripLeadingScanTimestamp(String(input ?? '')).trim();
    if (!stripped)
        return '';
    // Riga inviata dalla pistola: codice{L:...|S:...}**descrizione** (anche con solo descrizione).
    const marker = /\*\*([^*]+)\*\*/.exec(stripped);
    if (marker) {
        stripped = `${stripped.slice(0, marker.index)} ${stripped.slice(marker.index + marker[0].length)}`.trim();
    }
    const lotMeta = splitScanLotMetadata(stripped);
    if (lotMeta.lot || lotMeta.expiryDate || lotMeta.productionDate || lotMeta.ref)
        stripped = lotMeta.code.trim();
    if (!stripped)
        return '';
    let code = stripped;
    try {
        const gs1 = (0, gs1_1.parseGs1)(stripped.replace(/\u001d/g, ''));
        if (gs1.isGs1 && gs1.gtin)
            code = gs1.gtin;
    }
    catch {
        // non GS1: si usa il codice ripulito dal prefisso data/ora
    }
    code = code.replace(/\s+/g, '');
    if (/^[0-9A-Za-z]+$/.test(code))
        code = code.replace(/^0+(?=.)/, '');
    return code;
}
/**
 * Varianti da confrontare nei campi di ricerca quando l'utente digita o invia
 * un codice (anche con data/ora anteposta dal lettore o in formato GS1).
 * Per i testi liberi (es. descrizioni con spazi) restituisce solo il testo originale.
 */
function searchInputVariants(input) {
    const raw = String(input ?? '').trim();
    if (!raw)
        return [];
    const variants = [raw];
    const add = (value) => {
        const v = value.trim();
        if (v && !variants.includes(v))
            variants.push(v);
    };
    const stripped = stripLeadingScanTimestamp(raw).trim();
    if (stripped && stripped !== raw)
        add(stripped);
    const candidate = stripped || raw;
    // Codici senza spazi (barcode, codice articolo, GS1, codice interno):
    // estrae il codice prodotto e ignora gli eventuali zeri iniziali.
    if (!/\s/.test(candidate))
        add(normalizeScannedProductCode(raw));
    return variants;
}
function looksLikeDescription(text) {
    const value = String(text ?? '').trim();
    if (value.length < 2)
        return false;
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(value))
        return false;
    const firstWord = value.split(/\s+/)[0] ?? '';
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’.-]*$/.test(firstWord))
        return false;
    // Una descrizione contiene almeno una minuscola oppure più parole (es. "Cammello a colori").
    return /[a-zà-öø-ÿ]/.test(value) || /\s/.test(value);
}
function splitGs1TrailingDescription(s) {
    if (!/^01\d{14}/.test(s))
        return null;
    for (let i = 1; i < s.length; i++) {
        if (!/[0-9]/.test(s[i - 1]))
            continue;
        const rawRest = s.slice(i);
        if (!/^\s/.test(rawRest) && !/^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(rawRest))
            continue;
        const description = rawRest.trim();
        if (!looksLikeDescription(description))
            continue;
        const code = s.slice(0, i).trimEnd();
        if (!code)
            continue;
        const parsed = (0, gs1_1.parseGs1)(code);
        if (!parsed.isGs1 || !parsed.gtin || parsed.errors.length > 0)
            continue;
        return { code, description };
    }
    return null;
}
function splitPlainTrailingDescription(s) {
    if (!s || /^#/.test(s))
        return null;
    // Prima il caso attaccato (anche se la descrizione contiene spazi: "872183cammello a colori").
    for (let i = 1; i < s.length; i++) {
        if (!/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(s[i]) || !/[0-9]/.test(s[i - 1]))
            continue;
        const code = s.slice(0, i);
        const description = s.slice(i).trim();
        if (!/^[A-Za-z0-9._/-]+$/.test(code))
            continue;
        if (looksLikeDescription(description))
            return { code, description };
    }
    const spaced = /^(\S+)\s+(.+)$/.exec(s);
    if (spaced) {
        const code = spaced[1];
        const description = spaced[2].trim();
        if (/^[A-Za-z0-9._/-]+$/.test(code) && looksLikeDescription(description)) {
            return { code, description };
        }
    }
    return null;
}
/**
 * Separa il codice dall'eventuale descrizione inviata dalla pistola:
 * - testo racchiuso tra doppi asterischi: "codice**descrizione**" oppure "codice **descrizione**";
 * - testo accodato al codice: "codice descrizione" o "codiceDescrizione".
 * Se non c'è una descrizione riconoscibile restituisce il codice originale.
 */
function splitScanDescription(input) {
    const s = String(input ?? '').replace(/[\r\n]+/g, ' ').trim();
    if (!s)
        return { code: '', description: '' };
    const marker = /\*\*([^*]+)\*\*/.exec(s);
    if (marker) {
        const description = marker[1].trim();
        const code = `${s.slice(0, marker.index)} ${s.slice(marker.index + marker[0].length)}`.trim();
        return { code, description };
    }
    const gs1 = splitGs1TrailingDescription(s);
    if (gs1)
        return gs1;
    const plain = splitPlainTrailingDescription(s);
    if (plain)
        return plain;
    return { code: s, description: '' };
}
/**
 * Estrae dal codice il blocco finale di metadati manuali inviati dalla pistola TeraD5100e:
 *   codice{L:<lotto>|S:<AAMMGG>}
 * (L e S facoltativi, anche separati: {L:...} oppure {S:...}).
 * Restituisce il codice pulito, il lotto e la scadenza in formato AAAA-MM-GG.
 */
function splitScanLotMetadata(input) {
    const s = String(input ?? '').trim();
    const m = /\{([^{}]*)\}\s*$/.exec(s);
    if (!m)
        return { code: s, lot: '', expiryDate: '', productionDate: '', ref: '' };
    const inner = m[1];
    if (!/(?:^|\|)\s*(?:L|S|P|R)\s*:/i.test(inner)) {
        return { code: s, lot: '', expiryDate: '', productionDate: '', ref: '' };
    }
    let lot = '';
    let expiryDate = '';
    let productionDate = '';
    let ref = '';
    for (const part of inner.split('|')) {
        const idx = part.indexOf(':');
        if (idx <= 0)
            continue;
        const key = part.slice(0, idx).trim().toUpperCase();
        const value = part.slice(idx + 1).trim();
        if (key === 'L') {
            lot = value.slice(0, 40);
        }
        else if (key === 'S' || key === 'P') {
            const iso = (0, gs1_1.parseGs1Date)(value);
            if (iso) {
                if (key === 'S')
                    expiryDate = iso;
                else
                    productionDate = iso;
            }
        }
        else if (key === 'R') {
            ref = value.slice(0, 80);
        }
    }
    const code = s.slice(0, m.index).trimEnd();
    if (!code)
        return { code: s, lot: '', expiryDate: '', productionDate: '', ref: '' };
    if (!lot && !expiryDate && !productionDate && !ref)
        return { code: s, lot: '', expiryDate: '', productionDate: '', ref: '' };
    return { code, lot, expiryDate, productionDate, ref };
}
exports.SCAN_QTY_MAX = 999999;
/** Quantità da un codice GS1 (AI 37/30): intero tra 1 e 999999; default 1 se assente/non valida. */
function clampScanQuantity(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0)
        return 1;
    return Math.max(1, Math.min(exports.SCAN_QTY_MAX, Math.floor(n)));
}
/**
 * Funzione centrale di interpretazione GS1 usata da tutte le sezioni (carico, scarico,
 * trasferimento, inventario, scarico pistola, entrata/uscita rapida): stesse regole per lotto,
 * scadenza, data di produzione e quantità.
 */
function interpretScanGs1(input) {
    const manualLot = (input?.manualLot ?? '').trim();
    const manualExpiry = input?.manualExpiryDate ?? '';
    const manualProduction = input?.manualProductionDate ?? '';
    const gs1 = input && input.isGs1 ? input : null;
    const lot = (manualLot || gs1?.lot || '').trim();
    const expiryDate = manualExpiry || (gs1?.expiryDate ?? '');
    const productionDate = manualProduction || (gs1?.productionDate ?? '');
    const serial = (gs1?.serial ?? '').trim();
    const rawQty = gs1?.quantity ?? null;
    const hasQuantity = rawQty !== null && Number.isFinite(rawQty) && rawQty > 0;
    return {
        isGs1: Boolean(gs1 || manualLot || manualExpiry || manualProduction),
        gtin: gs1?.gtin ?? null,
        lot,
        expiryDate,
        productionDate,
        serial,
        quantity: hasQuantity ? clampScanQuantity(rawQty) : 1,
        hasQuantity,
        hasLotsMeta: Boolean(lot || expiryDate || productionDate),
    };
}
/**
 * Dati di movimento da un codice GS1 applicando le regole comuni di gestione lotti/scadenze
 * dell'articolo: senza gestione lotti non si salvano lotto/scadenza/produzione; senza scadenza
 * il lotto resta senza scadenza; senza lotto la data di produzione letta non viene associata.
 */
function movementDataFromGs1(gs1, item) {
    const base = interpretScanGs1(gs1);
    const trackLots = Boolean(item?.track_lots);
    const trackExpiry = trackLots && Boolean(item?.track_expiry);
    return {
        ...base,
        effectiveLotCode: trackLots ? base.lot : '',
        effectiveExpiryDate: trackLots && trackExpiry && base.lot ? base.expiryDate : '',
        effectiveProductionDate: trackLots && base.lot ? base.productionDate : '',
    };
}
/**
 * Funzione unica di decodifica di una riga letta dal lettore/pistola:
 * - rimuove data/ora anteposta e prefisso configurato;
 * - interpreta GS1 (GTIN, lotto, scadenza, produzione, seriale) o barcode semplice;
 * - restituisce il codice prodotto normalizzato e i dati del lotto.
 */
function decodeScanLine(rawInput, opts) {
    const raw = String(rawInput ?? '').replace(/[\r\n]+/g, ' ').trim();
    let stripped = stripLeadingScanTimestamp(raw).trim();
    const prefix = String(opts?.stripPrefix ?? '');
    if (prefix && stripped.startsWith(prefix))
        stripped = stripped.slice(prefix.length).trim();
    // La pistola accoda la descrizione tra doppi asterischi dopo il blocco metadati:
    // codice{L:...|S:...}**descrizione**. La estraiamo prima di interpretare il codice.
    let description = '';
    const marker = /\*\*([^*]+)\*\*/.exec(stripped);
    if (marker) {
        description = marker[1].trim().slice(0, 200);
        stripped = `${stripped.slice(0, marker.index)} ${stripped.slice(marker.index + marker[0].length)}`.trim();
    }
    const lotMeta = splitScanLotMetadata(stripped);
    const hasManualLotMeta = Boolean(lotMeta.lot || lotMeta.expiryDate || lotMeta.productionDate || lotMeta.ref);
    if (hasManualLotMeta)
        stripped = lotMeta.code.trim();
    const gs1 = (0, gs1_1.parseGs1)(stripped);
    if (hasManualLotMeta) {
        if (lotMeta.lot)
            gs1.manualLot = lotMeta.lot;
        if (lotMeta.expiryDate)
            gs1.manualExpiryDate = lotMeta.expiryDate;
        if (lotMeta.productionDate)
            gs1.manualProductionDate = lotMeta.productionDate;
    }
    const productCode = normalizeScannedProductCode(stripped);
    return {
        raw,
        stripped,
        description,
        gs1,
        isGs1: gs1.isGs1,
        productCode,
        lot: lotMeta.lot || (gs1.isGs1 ? (gs1.lot ?? null) : null),
        expiryDate: lotMeta.expiryDate || (gs1.isGs1 ? gs1.expiryDate : null),
        productionDate: lotMeta.productionDate || (gs1.isGs1 ? gs1.productionDate : null),
        serial: gs1.isGs1 ? gs1.serial : null,
        quantity: gs1.isGs1 ? gs1.quantity : null,
        ref: lotMeta.ref || '',
    };
}
