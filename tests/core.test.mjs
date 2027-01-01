import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TeraCore } from '../lib/teraCore.mjs';

describe('SchermoTera core: elaborazione codici come TeraD5100e', () => {
  it('codice EAN non GS1: crea una riga, descrizione, lotto e date dai marcatori', () => {
    const core = new TeraCore();
    const out = core.processInput('8055136822059**Vspe**');
    assert.equal(out.ok, true);
    assert.equal(out.kind, 'data');
    assert.equal(out.record.raw, '8055136822059');
    assert.equal(out.record.description, 'Vspe');
    assert.equal(out.record.quantity, 1);

    const out2 = core.processInput('8055136822059{L:402004286|P:250315|S:290101}**Vspe**');
    assert.equal(out2.ok, true);
    assert.equal(out2.record.raw, '8055136822059');
    assert.equal(out2.record.lotCode, '402004286');
    assert.equal(out2.record.productionDate, '2025-03-15');
    assert.equal(out2.record.expiryDate, '2029-01-01');
    assert.equal(out2.record.description, 'Vspe');
    // La descrizione e' per prodotto: aggiorna anche la riga precedente
    assert.equal(core.snapshot().records[0].description, 'Vspe');
    assert.equal(core.snapshot().records.length, 2);
  });

  it('codice GS1: legge GTIN, lotto, produzione, scadenza e quantita AI 37', () => {
    const core = new TeraCore();
    const out = core.processInput('01008848380237031728100810260408-0952\u001d374', { format: 'DATA_MATRIX' });
    assert.equal(out.ok, true);
    assert.equal(out.record.raw, '01008848380237031728100810260408-0952\u001d374');
    assert.equal(out.record.code, '00884838023703');
    assert.equal(out.record.lotCode, '0952');
    assert.equal(out.record.expiryDate, '2028-10-08');
    assert.equal(out.record.productionDate, '2026-04-08');
    assert.equal(out.record.quantity, 4);
    assert.equal(out.record.isGs1, true);
  });

  it('modifica manuale dei campi, rimozione e cancellazione memoria', () => {
    const core = new TeraCore();
    const out = core.processInput('8055136822059');
    const updated = core.updateRecord(out.record.id, {
      quantity: 10, description: 'Contenitore blu', lotCode: 'LOT-1', productionDate: '2024-01-28', expiryDate: '2029-01-01',
    });
    assert.equal(updated.ok, true);
    assert.equal(updated.record.quantity, 10);
    assert.equal(updated.record.description, 'Contenitore blu');
    assert.equal(updated.record.lotCode, 'LOT-1');
    assert.equal(updated.record.productionDate, '2024-01-28');
    assert.equal(updated.record.expiryDate, '2029-01-01');
    assert.equal(core.updateRecord(out.record.id, { expiryDate: '01/01/2029' }).ok, false);

    const removed = core.removeRecord(out.record.id);
    assert.equal(removed.ok, true);
    assert.equal(core.snapshot().records.length, 0);

    core.processInput('8055136822059');
    const cleared = core.clearMemory();
    assert.equal(cleared.length, 1);
    assert.equal(core.snapshot().records.length, 0);
  });

  it('comandi Tera: modalita, record totali, invio al PC, cancella memoria', () => {
    const core = new TeraCore();
    assert.equal(core.snapshot().mode, 'storage');
    const m = core.processInput('%%SpecCode10');
    assert.equal(m.ok, true);
    assert.equal(core.snapshot().mode, 'realtime');
    core.processInput('%%SpecCode11');
    assert.equal(core.snapshot().mode, 'storage');
    core.processInput('8055136822059');
    const q = core.processInput('%%SpecCode17');
    assert.match(q.message, /Record totali: 1/);
    const up = core.processInput('%%SpecCode16');
    assert.equal(up.kind, 'upload');
    assert.equal(up.uploadLines.length, 1);
    assert.match(up.uploadLines[0], /^8055136822059\r\n$/);
    const clr = core.processInput('%%SpecCode18');
    assert.equal(clr.ok, true);
    assert.equal(clr.cleared.length, 1);
    assert.equal(core.snapshot().records.length, 0);
    assert.equal(core.snapshot().history.length >= 5, true);
    const unknown = core.processInput('%%SpecCodeZZ');
    assert.equal(unknown.ok, false);
  });

  it('dettaglio: Ref. e codice rilevato modificabili per correzione', () => {
    const core = new TeraCore();
    const out = core.processInput('43243**Articolo test**');
    const upd = core.updateRecord(out.record.id, {
      raw: '43245', refCode: 'REF-001', description: 'Articolo test', quantity: 3,
      lotCode: 'L1', productionDate: '2025-01-02', expiryDate: '2028-12-31',
    });
    assert.equal(upd.ok, true);
    assert.equal(upd.record.raw, '43245');
    assert.equal(upd.record.code, '43245');
    assert.equal(upd.record.productKey, '43245');
    assert.equal(upd.record.refCode, 'REF-001');
    assert.equal(upd.record.description, 'Articolo test');
    assert.equal(upd.record.quantity, 3);
    assert.match(core.buildSendLines()[0], /^43245\{L:L1\|P:250102\|S:281231\|R:REF-001\}\*\*Articolo test\*\*\r\n/);
    assert.equal(core.updateRecord(out.record.id, { raw: '   ' }).ok, false);
    const saved = JSON.parse(JSON.stringify(core.serialize()));
    const core2 = new TeraCore(saved);
    const rec = core2.snapshot().records[0];
    assert.equal(rec.raw, '43245');
    assert.equal(rec.refCode, 'REF-001');
    assert.equal(rec.description, 'Articolo test');
  });

  it('salva/ricarica rilevazione in file di testo e cancella cronologia', () => {
    const core = new TeraCore();
    const out = core.processInput('8055136822059{L:LOT9|P:250102|S:281231|R:REF9}**Camice**');
    assert.equal(out.record.refCode, 'REF9');
    core.updateRecord(out.record.id, { quantity: 4, description: 'Camice blu' });
    const txt = core.exportText();
    assert.match(txt, /^# SchermoTera rilevazione v1/);
    assert.match(txt, /codice\tcodice_visualizzato\tgs1/);
    assert.match(txt, /8055136822059\t8055136822059\t0\t\t\t4\tCamice blu\tREF9\tLOT9\t2025-01-02\t2028-12-31\t/);

    const core2 = new TeraCore();
    const res = core2.importText(txt);
    assert.equal(res.added, 1);
    const rec = core2.snapshot().records[0];
    assert.equal(rec.raw, '8055136822059');
    assert.equal(rec.quantity, 4);
    assert.equal(rec.description, 'Camice blu');
    assert.equal(rec.refCode, 'REF9');
    assert.equal(rec.lotCode, 'LOT9');
    assert.equal(rec.productionDate, '2025-01-02');
    assert.equal(rec.expiryDate, '2028-12-31');
    assert.equal(rec.time, out.record.time);

    // Lista semplice di codici (una riga per codice)
    const core3 = new TeraCore();
    assert.equal(core3.importText('80725497\n8055136822059**Test**\n').added, 2);

    core2.pushHistory({ label: 'a' });
    core2.pushHistory({ label: 'b' });
    assert.equal(core2.clearHistory(), 2);
    assert.equal(core2.snapshot().history.length, 0);
    assert.equal(core2.snapshot().records.length, 1);
  });

  it('tempo reale: il codice non entra in MEMORIA e produce il wire da digitare subito al PC', () => {
    const core = new TeraCore();
    core.processInput('%%SpecCode10');
    assert.equal(core.snapshot().mode, 'realtime');
    const out = core.processInput('8055136822059{L:LOT123|S:290101}**Vspe**');
    assert.equal(out.ok, true);
    assert.equal(out.kind, 'data');
    assert.equal(out.realtime, true);
    assert.equal(out.record.source, 'realtime');
    assert.match(out.wire, /^8055136822059\{L:LOT123\|S:290101\}\*\*Vspe\*\*\r\n$/);
    assert.equal(core.snapshot().records.length, 0);
    assert.equal(core.snapshot().history.length >= 2, true);

    const back = core.processInput('%%SpecCode11');
    assert.equal(back.ok, true);
    core.processInput('80725497');
    assert.equal(core.snapshot().records.length, 1);
  });

  it('persistenza stato tra riavvii', () => {
    const core = new TeraCore();
    const o = core.processInput('8055136822059{L:L1|P:240128|S:290101}**Vspe**');
    core.updateRecord(o.record.id, { quantity: 7 });
    const saved = JSON.parse(JSON.stringify(core.serialize()));
    const core2 = new TeraCore(saved);
    const rec = core2.snapshot().records[0];
    assert.equal(rec.raw, '8055136822059');
    assert.equal(rec.quantity, 7);
    assert.equal(rec.description, 'Vspe');
    assert.equal(rec.lotCode, 'L1');
    assert.equal(rec.productionDate, '2024-01-28');
    assert.equal(rec.expiryDate, '2029-01-01');
  });
});
