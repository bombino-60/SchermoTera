"use strict";
/**
 * Parser locale GS1-128 / GS1 DataMatrix e utilità GTIN/EAN/UPC.
 * Nessuna dipendenza esterna: funziona interamente offline ed è condiviso
 * tra processo main (risoluzione autorevole) e renderer.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseGs1Date = parseGs1Date;
exports.parseGs1 = parseGs1;
exports.productionDateFromLotCode = productionDateFromLotCode;
exports.splitProductionDateFromLot = splitProductionDateFromLot;
exports.gtinCheckDigit = gtinCheckDigit;
exports.isValidGtin = isValidGtin;
exports.gtinCanonical14 = gtinCanonical14;
exports.normalizeBarcodeString = normalizeBarcodeString;
exports.classifyStandardBarcode = classifyStandardBarcode;
exports.onlineLookupCode = onlineLookupCode;
exports.barcodeKindLabel = barcodeKindLabel;
const GS = '\u001d';
const AI_LABELS = {
    '00': 'SSCC',
    '01': 'GTIN',
    '02': 'GTIN contenuto',
    '10': 'Lotto',
    '11': 'Data produzione',
    '12': 'Data scadenza (relativa)',
    '13': 'Data confezionamento',
    '15': 'Data preferibile entro',
    '16': 'Data vendita',
    '17': 'Data di scadenza',
    '20': 'Variante prodotto',
    '21': 'Numero seriale',
    '22': 'Dati prodotto',
    '30': 'Quantità',
    '37': 'Quantità (conto)',
    '240': 'Codice aggiuntivo prodotto',
    '241': 'Codice cliente',
    '243': 'Componente confezione',
    '400': 'Numero ordine',
    '420': 'CAP di spedizione',
    '421': 'Paese di spedizione',
    '90': 'Informazioni interne',
};
/** AI a lunghezza fissa (oltre agli AI 310x-369x gestiti a parte). */
const FIXED_AI = {
    '00': 18,
    '01': 14,
    '02': 14,
    '11': 6,
    '12': 6,
    '13': 6,
    '15': 6,
    '16': 6,
    '17': 6,
    '20': 2,
    '410': 13, '411': 13, '412': 13, '413': 13, '414': 13, '415': 13, '416': 13, '417': 13,
    '422': 3,
};
/** AI a lunghezza variabile: valore massimo in caratteri. */
const VARIABLE_AI = {
    '10': 20,
    '21': 20,
    '22': 29,
    '30': 8,
    '37': 8,
    '240': 30,
    '241': 30,
    '242': 6,
    '250': 30,
    '251': 30,
    '400': 30,
    '401': 30,
    '402': 17,
    '403': 30,
    '420': 20,
    '421': 15,
    '90': 30,
};
function aiLabel(ai) {
    if (AI_LABELS[ai])
        return AI_LABELS[ai];
    if (/^(31|32|33|34|35|36)\d\d$/.test(ai))
        return 'Misura netta';
    if (/^39\d$/.test(ai))
        return 'Importo';
    if (/^41[0-7]$/.test(ai))
        return 'GLN destinazione';
    return `AI (${ai})`;
}
function aiMeta(ai) {
    if (FIXED_AI[ai] !== undefined)
        return { fixed: true, length: FIXED_AI[ai] };
    // AI 3100-3699: misura netta/quantità, 4 cifre AI + 6 cifre valore
    if (/^(31|32|33|34|35|36)\d\d$/.test(ai))
        return { fixed: true, length: 6 };
    if (VARIABLE_AI[ai] !== undefined)
        return { fixed: false, length: VARIABLE_AI[ai] };
    if (/^39[0-5]\d$/.test(ai))
        return { fixed: false, length: 15 }; // importo con decimali (AI 390x-395x) - caso comune senza decimale
    if (/^9[1-9]$/.test(ai))
        return { fixed: false, length: 90 };
    return null;
}
function pad2(n) {
    return String(n).padStart(2, '0');
}
/**
 * Converte una data GS1 YYMMDD in YYYY-MM-DD.
 * Regola GS1: YY 00-49 => 2000-2049, 50-99 => 1950-1999.
 * Il giorno 00 indica l'ultimo giorno del mese (es. 260200 => 2026-02-28, 280200 => 2028-02-29).
 */
function parseGs1Date(yymmdd) {
    if (!/^\d{6}$/.test(yymmdd))
        return null;
    const yy = Number(yymmdd.slice(0, 2));
    const mm = Number(yymmdd.slice(2, 4));
    const dd = Number(yymmdd.slice(4, 6));
    if (mm < 1 || mm > 12)
        return null;
    const year = yy >= 50 ? 1900 + yy : 2000 + yy;
    const daysInMonth = new Date(Date.UTC(year, mm, 0)).getUTCDate();
    const day = dd === 0 ? daysInMonth : dd;
    if (day < 1 || day > daysInMonth)
        return null;
    return `${year}-${pad2(mm)}-${pad2(day)}`;
}
function emptyParsed(raw) {
    return {
        isGs1: false, isUdi: false, raw, symbology: null, gtin: null, expiryDate: null, expiryRaw: null,
        lot: null, serial: null, productionDate: null, quantity: null, elements: [], errors: [], warnings: [],
    };
}
/** Converte la forma leggibile "(01)0950...(17)260228" in element string GS1. */
function fromParenthesized(raw) {
    const matches = Array.from(raw.matchAll(/\((\d{2,4})\)/g));
    if (matches.length === 0 || matches[0].index !== 0)
        return null;
    const parts = [];
    for (let i = 0; i < matches.length; i++) {
        const m = matches[i];
        const start = (m.index ?? 0) + m[0].length;
        const end = i + 1 < matches.length ? (matches[i + 1].index ?? raw.length) : raw.length;
        const value = raw.slice(start, end).trim();
        parts.push(`${m[1]}${value}`);
    }
    return parts.join(GS);
}
/**
 * Riconosce un QR GS1 Digital Link (es. https://id.gs1.org/01/09501101530003/17/280200/10/LOT?21=SER).
 * I dati vengono convertiti in element string GS1 e analizzati con lo stesso parser.
 */
function parseGs1DigitalLink(urlText) {
    let url;
    try {
        url = new URL(urlText.trim());
    }
    catch {
        return null;
    }
    const parts = [];
    const segments = url.pathname.split('/').filter(Boolean);
    for (let i = 0; i + 1 < segments.length;) {
        const ai = segments[i];
        if (/^\d{2,4}$/.test(ai)) {
            let value = segments[i + 1];
            try {
                value = decodeURIComponent(value);
            }
            catch { /* mantieni valore grezzo */ }
            parts.push({ ai, value });
            i += 2;
        }
        else {
            i += 1;
        }
    }
    for (const [key, value] of url.searchParams.entries()) {
        if (/^\d{2,4}$/.test(key))
            parts.push({ ai: key, value });
    }
    if (parts.length === 0)
        return null;
    const elementString = parts.map((p) => `${p.ai}${p.value}`).join(GS);
    const parsed = parseGs1(elementString);
    if (!parsed.isGs1 || !parsed.gtin || parsed.elements.length === 0)
        return null;
    return { ...parsed, raw: urlText, symbology: 'GS1 Digital Link' };
}
/**
 * Separa un AI 37 rimasto attaccato al lotto quando il lettore non trasmette il GS
 * (es. lotto "260408-0952" + quantità 1 -> valore AI 10 "260408-0952371").
 * Applicato solo a lotti con prefisso data AAMMGG- per non alterare lotti generici.
 */
function splitTrailingQuantityFromLot(lot) {
    const m = /^(\d{6}[-/.][A-Za-z0-9._-]+?)37(\d{1,8})$/.exec(lot);
    if (!m)
        return null;
    const base = m[1];
    const qty = Number(m[2]);
    if (!base || !Number.isSafeInteger(qty) || qty <= 0)
        return null;
    return { lot: base, quantity: qty };
}
/** Valore plausibile per un AI, usato per ricostruire i campi quando manca il separatore GS. */
function isPlausibleGs1Value(ai, value) {
    if (!value)
        return false;
    if (ai === '01' || ai === '02')
        return /^\d{14}$/.test(value) && isValidGtin(value);
    if (ai === '11' || ai === '12' || ai === '13' || ai === '15' || ai === '16' || ai === '17') {
        return parseGs1Date(value) !== null;
    }
    if (ai === '30' || ai === '37') {
        return /^\d{1,8}$/.test(value) && Number(value) > 0;
    }
    if (ai === '20')
        return /^\d{2}$/.test(value);
    return true;
}
/**
 * Ripara un tratto di codice GS1 nel quale il lettore/copia ha perso i separatori GS
 * (es. ...10<lotto>11<data>17<scadenza>37<quantità>240<id>): prova a suddividere i campi
 * a lunghezza variabile ritagliando il valore in modo che il resto sia una sequenza GS1 valida.
 */
function parseRecoveredGs1Remainder(s, start, memo) {
    const cached = memo.get(start);
    if (cached !== undefined)
        return cached;
    const out = [];
    let pos = start;
    let guard = 0;
    while (pos < s.length && guard < 64) {
        guard += 1;
        if (s[pos] === GS) {
            pos += 1;
            continue;
        }
        let ai = null;
        let meta = null;
        for (const len of [4, 3, 2]) {
            const candidate = s.slice(pos, pos + len);
            if (candidate.length !== len)
                continue;
            const m = aiMeta(candidate);
            if (m) {
                ai = candidate;
                meta = m;
                break;
            }
        }
        if (!ai || !meta) {
            memo.set(start, null);
            return null;
        }
        pos += ai.length;
        if (meta.fixed) {
            const chunk = s.slice(pos, pos + meta.length);
            if (chunk.length < meta.length || chunk.includes(GS) || !isPlausibleGs1Value(ai, chunk)) {
                memo.set(start, null);
                return null;
            }
            out.push({ ai, value: chunk });
            pos += meta.length;
        }
        else {
            const gsIdx = s.indexOf(GS, pos);
            if (gsIdx !== -1) {
                const value = s.slice(pos, gsIdx);
                if (!value || value.length > meta.length || !isPlausibleGs1Value(ai, value)) {
                    memo.set(start, null);
                    return null;
                }
                out.push({ ai, value });
                pos = gsIdx + 1;
            }
            else {
                const rest = s.slice(pos);
                if (!rest) {
                    memo.set(start, null);
                    return null;
                }
                if (rest.length <= meta.length) {
                    if (!isPlausibleGs1Value(ai, rest)) {
                        memo.set(start, null);
                        return null;
                    }
                    out.push({ ai, value: rest });
                    pos = s.length;
                }
                else {
                    let bestTail = null;
                    let bestCut = -1;
                    for (let cut = 1; cut <= meta.length; cut++) {
                        const value = rest.slice(0, cut);
                        if (!isPlausibleGs1Value(ai, value))
                            continue;
                        const tail = parseRecoveredGs1Remainder(s, pos + cut, memo);
                        if (!tail || tail.length === 0)
                            continue;
                        if (!bestTail || tail.length > bestTail.length) {
                            bestTail = tail;
                            bestCut = cut;
                        }
                    }
                    if (!bestTail) {
                        memo.set(start, null);
                        return null;
                    }
                    out.push({ ai, value: rest.slice(0, bestCut) });
                    out.push(...bestTail);
                    pos = s.length;
                }
            }
        }
    }
    const result = pos >= s.length && out.length > 0 ? out : null;
    memo.set(start, result);
    return result;
}
/**
 * Sceglie dove interrompere il valore di un AI a lunghezza variabile quando manca il GS
 * e il valore supera la lunghezza massima. Restituisce la lunghezza del valore oppure 0.
 */
function chooseVariableSplit(s, valueStart, ai, maxLength) {
    const rest = s.slice(valueStart);
    const memo = new Map();
    let bestCut = 0;
    let bestScore = -1;
    for (let cut = 1; cut <= maxLength && cut < rest.length; cut++) {
        const value = rest.slice(0, cut);
        if (!isPlausibleGs1Value(ai, value))
            continue;
        const tail = parseRecoveredGs1Remainder(s, valueStart + cut, memo);
        if (!tail || tail.length === 0)
            continue;
        if (tail.length > bestScore || (tail.length === bestScore && (bestCut === 0 || cut < bestCut))) {
            bestScore = tail.length;
            bestCut = cut;
        }
    }
    return bestCut;
}
/**
 * Riconosce un campo successivo (data AI 11/17 oppure almeno due campi) attaccato al valore
 * di un AI a lunghezza variabile quando manca il separatore GS, anche se il valore rientra
 * nella lunghezza massima (es. lotto "251125" + AI 17 "300930" + AI 37 "1").
 */
function chooseEmbeddedSplit(s, valueStart, ai, maxLength) {
    const rest = s.slice(valueStart);
    const memo = new Map();
    const dateAis = new Set(['11', '12', '13', '15', '16', '17']);
    let bestCut = 0;
    let bestScore = -1;
    for (let cut = 1; cut <= maxLength && cut < rest.length; cut++) {
        const value = rest.slice(0, cut);
        if (!isPlausibleGs1Value(ai, value))
            continue;
        const tail = parseRecoveredGs1Remainder(s, valueStart + cut, memo);
        if (!tail || tail.length === 0)
            continue;
        const hasDate = tail.some((f) => dateAis.has(f.ai));
        if (tail.length < 2 && !hasDate)
            continue;
        const score = tail.length * 10 + (hasDate ? 5 : 0);
        if (score > bestScore || (score === bestScore && (bestCut === 0 || cut < bestCut))) {
            bestScore = score;
            bestCut = cut;
        }
    }
    return bestCut;
}
const CORE_GS1_AIS = new Set([
    '01', '02', '10', '11', '12', '13', '15', '16', '17', '20', '21', '30', '37',
    '240', '241', '242', '400', '401', '402', '403',
    '410', '411', '412', '413', '414', '415', '416', '417', '420', '421', '422',
]);
/**
 * Cerca il prossimo AI principale valido dopo un AI non riconosciuto/malformato,
 * così i campi successivi (es. AI 10 lotto) non vanno persi se il codice contiene
 * un errore di stampa come "07" al posto di "17".
 */
function findResyncPosition(s, from) {
    const memo = new Map();
    for (let p = from + 2; p < s.length - 1; p++) {
        if (s[p] === GS)
            continue;
        let ai = null;
        let meta = null;
        for (const len of [4, 3, 2]) {
            const candidate = s.slice(p, p + len);
            if (candidate.length !== len)
                continue;
            const m = aiMeta(candidate);
            if (m) {
                ai = candidate;
                meta = m;
                break;
            }
        }
        if (!ai || !meta || !CORE_GS1_AIS.has(ai))
            continue;
        const tail = parseRecoveredGs1Remainder(s, p, memo);
        if (tail && tail.some((f) => CORE_GS1_AIS.has(f.ai)))
            return p;
    }
    return -1;
}
/**
 * Analizza un codice GS1-128 / GS1 DataMatrix (element string), un QR GS1 Digital Link
 * o un codice leggibile con parentesi. Restituisce sempre un oggetto (mai null).
 */
function parseGs1(input) {
    const raw = String(input ?? '');
    const base = emptyParsed(raw);
    let s = raw.replace(/^[\r\n\t ]+|[\r\n\t ]+$/g, '');
    if (!s)
        return base;
    // QR GS1 Digital Link (eventualmente preceduto da symbology identifier o FNC1)
    const maybeUrl = s.replace(/^\](C1|d\d|Q\d|J\d|e0)/i, '').replace(/^\u001d/, '');
    if (/^https?:\/\//i.test(maybeUrl)) {
        const dl = parseGs1DigitalLink(maybeUrl);
        return dl ?? base;
    }
    // Symbology Identifier GS1 trasmesso da molti scanner (]C1 = GS1-128, ]d2/]Q3 = GS1 DataMatrix/QR)
    let symbology = null;
    const symMatch = /^\](C1|d[0-9]|Q[0-9]|J[0-9]|e0)/i.exec(s);
    let hasPrefix = false;
    if (symMatch) {
        hasPrefix = true;
        const code = symMatch[1].toUpperCase();
        if (code === 'C1')
            symbology = 'GS1-128';
        else if (code.startsWith('D') || code.startsWith('Q'))
            symbology = 'GS1 DataMatrix';
        else
            symbology = 'GS1';
        s = s.slice(symMatch[0].length);
        if (s.startsWith(GS))
            s = s.slice(1);
    }
    else if (s.startsWith(GS)) {
        s = s.slice(1);
    }
    // Forma con parentesi
    const parenthesized = fromParenthesized(s);
    let hasParen = false;
    if (parenthesized !== null) {
        s = parenthesized;
        hasParen = true;
    }
    const hasGs = s.includes(GS);
    const looksLikeGs1 = hasPrefix || hasGs || hasParen || /^01\d{14}/.test(s) || /^02\d{14}/.test(s);
    if (!looksLikeGs1)
        return base;
    const result = {
        ...base,
        isGs1: true,
        symbology: symbology ?? 'GS1',
    };
    let pos = 0;
    let guard = 0;
    let quantity37 = null;
    let quantity30 = null;
    let lotFromAi10 = null;
    while (pos < s.length && guard < 64) {
        guard += 1;
        if (s[pos] === GS) {
            pos += 1;
            continue;
        }
        // Individua l'AI: prova prima le lunghezze maggiori (4, 3, 2)
        let ai = null;
        let meta = null;
        for (const len of [4, 3, 2]) {
            const candidate = s.slice(pos, pos + len);
            if (candidate.length !== len)
                continue;
            const m = aiMeta(candidate);
            if (m) {
                ai = candidate;
                meta = m;
                break;
            }
        }
        if (!ai || !meta) {
            const resyncPos = findResyncPosition(s, pos);
            if (resyncPos > pos) {
                result.warnings.push(`AI non riconosciuto alla posizione ${pos + 1}: campo ignorato.`);
                pos = resyncPos;
                continue;
            }
            result.errors.push(`AI non riconosciuto alla posizione ${pos + 1}.`);
            break;
        }
        pos += ai.length;
        let value = '';
        if (meta.fixed) {
            const chunk = s.slice(pos, pos + meta.length);
            if (chunk.length < meta.length || chunk.includes(GS)) {
                result.errors.push(`Valore incompleto per AI (${ai}): attesi ${meta.length} caratteri.`);
                break;
            }
            value = chunk;
            pos += meta.length;
        }
        else {
            const valueStart = pos;
            const gsIdx = s.indexOf(GS, pos);
            const end = gsIdx === -1 ? s.length : gsIdx;
            value = s.slice(pos, end);
            pos = end;
            if (value.length === 0) {
                result.errors.push(`Valore mancante per AI (${ai}).`);
                continue;
            }
            if (value.length > meta.length) {
                let recovered = false;
                if (gsIdx === -1) {
                    const cut = chooseVariableSplit(s, valueStart, ai, meta.length);
                    if (cut > 0) {
                        value = value.slice(0, cut);
                        pos = valueStart + cut;
                        recovered = true;
                    }
                }
                if (!recovered) {
                    result.errors.push(`Valore troppo lungo per AI (${ai}): massimo ${meta.length} caratteri.`);
                    // consuma comunque fino al separatore per non bloccare l'analisi
                }
            }
            else if (gsIdx === -1 && ai === '10') {
                const cut = chooseEmbeddedSplit(s, valueStart, ai, meta.length);
                if (cut > 0) {
                    value = value.slice(0, cut);
                    pos = valueStart + cut;
                }
            }
        }
        value = value.replace(/[\r\n]+$/g, '');
        if (!value)
            continue;
        const element = { ai, label: aiLabel(ai), value };
        result.elements.push(element);
        if (ai === '01') {
            if (/^\d{14}$/.test(value))
                result.gtin = value;
            else
                result.errors.push('AI (01): il GTIN deve essere di 14 cifre numeriche.');
        }
        else if (ai === '17') {
            result.expiryRaw = value;
            const date = parseGs1Date(value);
            if (!date)
                result.errors.push(`AI (17): data di scadenza non valida (${value}). Formato atteso AAMMGG.`);
            else {
                result.expiryDate = date;
                if (value.slice(4, 6) === '00') {
                    result.warnings.push(`AI (17): giorno 00 interpretato come ultimo giorno del mese (${date}).`);
                }
            }
        }
        else if (ai === '10') {
            result.lot = value;
            lotFromAi10 = element;
        }
        else if (ai === '21') {
            result.serial = value;
        }
        else if (ai === '11') {
            const date = parseGs1Date(value);
            if (date)
                result.productionDate = date;
            else
                result.errors.push(`AI (11): data di produzione non valida (${value}).`);
        }
        else if (ai === '15' || ai === '13' || ai === '16') {
            if (!parseGs1Date(value))
                result.errors.push(`AI (${ai}): data non valida (${value}).`);
        }
        else if (ai === '30' || ai === '37') {
            if (!/^\d+$/.test(value)) {
                result.errors.push(`AI (${ai}): la quantità deve essere numerica.`);
            }
            else {
                const qty = Number(value);
                if (Number.isSafeInteger(qty) && qty > 0) {
                    if (ai === '37')
                        quantity37 = qty;
                    else if (quantity30 === null)
                        quantity30 = qty;
                }
            }
        }
    }
    result.quantity = quantity37 ?? quantity30;
    // Con il carattere GS disattivato (impostazione di alcuni lettori) l'AI 37 in coda
    // al lotto resta attaccato al valore dell'AI 10 (es. ...10260408-0952 + 37 + 1).
    // Riconosce il suffisso solo per lotti con prefisso data di produzione AAMMGG-...
    if (result.quantity === null && result.lot) {
        const split = splitTrailingQuantityFromLot(result.lot);
        if (split) {
            result.lot = split.lot;
            result.quantity = split.quantity;
            if (lotFromAi10)
                lotFromAi10.value = split.lot;
        }
    }
    // Se c'era solo un prefisso GS1 ma nessun elemento riconosciuto, non è un GS1 utile
    if (result.elements.length === 0) {
        result.isGs1 = false;
        return result;
    }
    // UDI GS1 (dispositivi medici): il Device Identifier e' il GTIN AI(01), il Production
    // Identifier e' almeno uno tra AI(10) lotto, AI(11) produzione, AI(17) scadenza, AI(21) seriale.
    result.isUdi = Boolean(result.gtin) && result.elements.some((e) => ['10', '11', '17', '21'].includes(e.ai));
    // Data di produzione ricavata dal prefisso del lotto (formato AAMMGG-...), se non presente AI(11).
    // Il prefisso data viene tolto dal lotto (es. 260408-0952 -> lotto 0952, produzione 2026-04-08).
    if (!result.productionDate && result.lot) {
        const split = splitProductionDateFromLot(result.lot, result.expiryDate);
        if (split) {
            result.productionDate = split.productionDate;
            result.lot = split.lot;
            if (lotFromAi10)
                lotFromAi10.value = split.lot;
        }
    }
    return result;
}
/**
 * Alcuni produttori codificano la data di produzione come prefisso AAMMGG del lotto
 * (es. lotto "260408-0952" -> produzione 2026-04-08). Restituisce null se il formato non e' riconoscibile.
 */
function productionDateFromLotCode(lot, expiryDate) {
    return splitProductionDateFromLot(lot, expiryDate)?.productionDate ?? null;
}
/**
 * Separa dal lotto il prefisso AAMMGG quando contiene una data di produzione valida
 * (es. "260408-0952" -> lotto "0952", produzione 2026-04-08).
 */
function splitProductionDateFromLot(lot, expiryDate) {
    const value = String(lot ?? '').trim();
    const m = /^(\d{6})[-/._ ]+(.+)$/.exec(value);
    if (!m)
        return null;
    const date = parseGs1Date(m[1]);
    if (!date)
        return null;
    if (expiryDate && date > expiryDate)
        return null;
    const rest = m[2].trim();
    if (!rest)
        return null;
    return { lot: rest, productionDate: date };
}
/* ===================================================================== */
/* GTIN / EAN / UPC                                                      */
/* ===================================================================== */
function gtinCheckDigit(digitsWithoutCheck) {
    if (!/^\d+$/.test(digitsWithoutCheck))
        return null;
    let sum = 0;
    let weight = 3;
    for (let i = digitsWithoutCheck.length - 1; i >= 0; i--) {
        sum += Number(digitsWithoutCheck[i]) * weight;
        weight = weight === 3 ? 1 : 3;
    }
    return (10 - (sum % 10)) % 10;
}
/** Verifica cifra di controllo per GTIN-8, UPC-A (12), EAN-13, GTIN-14. */
function isValidGtin(value) {
    if (!/^\d+$/.test(value))
        return false;
    if (![8, 12, 13, 14].includes(value.length))
        return false;
    const check = gtinCheckDigit(value.slice(0, -1));
    return check !== null && check === Number(value[value.length - 1]);
}
/** Canonicalizza un GTIN/EAN/UPC a 14 cifre (zero-padding a sinistra), senza alterare la cifra di controllo. */
function gtinCanonical14(value) {
    const digits = String(value ?? '').replace(/\s+/g, '');
    if (!/^\d{8,14}$/.test(digits))
        return null;
    return digits.padStart(14, '0');
}
function normalizeBarcodeString(value) {
    return String(value ?? '').replace(/\s+/g, '');
}
/**
 * Classifica un codice a barre standard (non GS1) e indica se è idoneo
 * al lookup online (solo EAN-13, EAN-8, UPC-A, GTIN-14 con check digit valido).
 */
function classifyStandardBarcode(raw, gs1) {
    const text = String(raw ?? '').trim();
    if (gs1?.isGs1) {
        const gtinValid = gs1.gtin ? isValidGtin(gs1.gtin) : false;
        return {
            kind: 'GS1',
            onlineEligible: gtinValid,
            lookupCode: gs1.gtin ? onlineLookupCode(gs1.gtin) : null,
            gtin14: gs1.gtin,
        };
    }
    if (/^\d+$/.test(text)) {
        const len = text.length;
        const kind = len === 14 ? 'GTIN14' : len === 13 ? 'EAN13' : len === 12 ? 'UPC' : len === 8 ? 'EAN8' : 'UNKNOWN';
        if (kind !== 'UNKNOWN') {
            const valid = isValidGtin(text);
            return {
                kind,
                onlineEligible: valid,
                lookupCode: valid ? onlineLookupCode(text) : null,
                gtin14: gtinCanonical14(text),
            };
        }
        return { kind: 'UNKNOWN', onlineEligible: false, lookupCode: null, gtin14: text.length >= 8 && text.length <= 14 ? gtinCanonical14(text) : null };
    }
    if (/^[\x20-\x7E]{1,80}$/.test(text)) {
        return { kind: 'CODE128', onlineEligible: false, lookupCode: null, gtin14: null };
    }
    return { kind: 'UNKNOWN', onlineEligible: false, lookupCode: null, gtin14: null };
}
/**
 * Codice da usare per il lookup online: per i GTIN-14 con zeri iniziali
 * vengono rimossi gli zeri fino a 13 cifre (EAN-13) o 12 cifre (UPC-A);
 * EAN-8 e UPC-A restano invariati. La cifra di controllo resta valida.
 */
function onlineLookupCode(raw) {
    let digits = String(raw ?? '').replace(/\s+/g, '');
    if (!/^\d+$/.test(digits) || digits.length < 8 || digits.length > 14)
        return null;
    if (!isValidGtin(digits))
        return null;
    while (digits.length > 12 && digits.startsWith('0'))
        digits = digits.slice(1);
    return digits;
}
function barcodeKindLabel(kind) {
    switch (kind) {
        case 'GS1': return 'GS1-128 / DataMatrix';
        case 'EAN13': return 'EAN-13';
        case 'EAN8': return 'EAN-8';
        case 'UPC': return 'UPC-A';
        case 'GTIN14': return 'GTIN-14';
        case 'CODE128': return 'Code128';
        default: return 'Sconosciuto';
    }
}
