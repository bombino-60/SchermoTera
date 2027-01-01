(() => {
  const $ = (id) => document.getElementById(id);
  let state = null;
  let historyOpen = false;
  let activeRecordId = null;
  let toastTimer = null;
  let es = null;
  let controlsCollapsed = false;
  let summaryRecordId = null;
  let lastKnownMaxId = null;
  const CONTROLS_COLLAPSED_KEY = 'schermotera.controlsCollapsed';

  const FORMAT_LABELS = {
    MANUAL: 'Inserimento manuale',
    CODE_128: 'Code128',
    CODE_39: 'Code39',
    EAN_13: 'EAN-13',
    EAN_8: 'EAN-8',
    UPC_A: 'UPC-A',
    QR_CODE: 'QR Code',
    DATA_MATRIX: 'Data Matrix',
    PDF_417: 'PDF417',
    AZTEC: 'Aztec',
  };

  function formatLabel(f) {
    return FORMAT_LABELS[String(f || '').toUpperCase()] || String(f || 'Manuale');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return '';
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  function fmtTime(ts, withDate = true) {
    const d = new Date(Number(ts) || Date.now());
    if (Number.isNaN(d.getTime())) return '';
    const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    return withDate ? `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${time}` : time;
  }

  function showToast(msg, ms = 2600) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  function showPopup(title, message) {
    $('infoTitle').textContent = title || 'Attenzione';
    $('infoMessage').textContent = message || '';
    $('infoOverlay').classList.remove('hidden');
  }

  function closePopup() {
    $('infoOverlay').classList.add('hidden');
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      ...options,
    });
    let json = null;
    try { json = await res.json(); } catch { /* ignore */ }
    if (!res.ok || (json && json.ok === false)) {
      const msg = (json && json.message) || `Errore HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      err.code = (json && json.code) || '';
      throw err;
    }
    return json;
  }

  function setState(next) {
    if (!next) return;
    const records = Array.isArray(next.records) ? next.records : [];
    const maxId = records.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
    if (lastKnownMaxId === null) {
      // Primo caricamento: non aprire riepiloghi per righe gia' presenti.
      lastKnownMaxId = maxId;
    } else if (maxId > lastKnownMaxId) {
      // Nuovo codice acquisito: mostra subito il riepilogo sintetico della riga appena arrivata.
      summaryRecordId = maxId;
      lastKnownMaxId = maxId;
    }
    if (summaryRecordId !== null && !records.some((r) => r.id === summaryRecordId)) {
      summaryRecordId = null;
    }
    state = next;
    renderHeader();
    renderMemory();
    renderHistory();
    renderMenu();
  }

  function renderMenu() {
    if (!state) return;
    $('verLabel').textContent = `v${state.version || ''}`;
    const addrs = Array.isArray(state.addresses) ? state.addresses : [];
    const urls = addrs.map((a) => `http://${a.address}:${state.httpPort}/`);
    $('serverUrls').innerHTML = '';
    if (urls.length === 0) {
      $('serverUrls').textContent = `http://localhost:${state.httpPort}/`;
    } else {
      const label = document.createElement('div');
      label.textContent = 'Pagina sul cellulare:';
      $('serverUrls').appendChild(label);
      for (const u of urls) {
        const a = document.createElement('a');
        a.href = u; a.textContent = u; a.target = '_blank'; a.rel = 'noreferrer';
        a.style.color = '#60a5fa'; a.style.display = 'block';
        $('serverUrls').appendChild(a);
      }
    }
    const hc = state.hidCapture || {};
    const listen = document.createElement('div');
    const hidText = hc.active
      ? `Cattura HID globale attiva (${hc.captured || 0} codici catturati)`
      : 'Cattura HID globale non attiva';
    const modeText = state.mode === 'realtime' ? 'Tempo reale (invio immediato al PC)' : 'Memorizzazione';
    const mz = state.magazzino || {};
    const mzText = mz.detected && mz.ready
      ? `CRI Magazzino pronto${mz.name ? ` (${mz.name})` : ''}`
      : (mz.detected ? 'CRI Magazzino bloccato/in login' : 'CRI Magazzino non rilevato');
    listen.textContent = `Modalità: ${modeText} · Pistola TCP: ${state.scannerPort || 'non attivo'} · ${hidText} · ${mzText}`;
    $('serverListen').innerHTML = '';
    $('serverListen').appendChild(listen);
    const dirLine = $('readingsDirLine');
    if (dirLine) dirLine.textContent = state.readingsDir ? `Rilevazioni sul PC: ${state.readingsDir}` : '';
  }

  function renderHeader() {
    if (!state) return;
    const mz = state.magazzino || {};
    const led = $('ledDot');
    if (mz.detected && mz.ready) {
      led.classList.remove('warn');
      led.title = `CRI Magazzino pronto${mz.name ? `: ${mz.name}` : ''}`;
    } else {
      led.classList.add('warn');
      led.title = mz.detected
        ? 'CRI Magazzino bloccato o in login: sbloccalo per inviare'
        : 'CRI Magazzino non rilevato';
    }
    $('batteryPill').textContent = `${state.battery ?? 100}%`;
    const n = state.records.length;
    if (state.mode === 'realtime') {
      $('hintLine').textContent = 'Tempo reale · ogni codice viene inviato subito al PC (pagina Magazzino aperta)';
    } else {
      $('hintLine').textContent = n > 0
        ? `${n} ${n === 1 ? 'codice' : 'codici'} in memoria · in ascolto dalla pistola`
        : 'In attesa di codici dalla pistola…';
    }
    const hc = state.hidCapture || {};
    const hidLine = $('hidLine');
    if (hidLine) {
      if (hc.active) {
        hidLine.classList.add('on');
        hidLine.classList.remove('off');
        const last = hc.lastCode ? ` · ultimo: ${hc.lastCode}` : '';
        hidLine.textContent = `Cattura HID USB attiva · ${hc.captured || 0} codici${last}`;
      } else {
        hidLine.classList.remove('on');
        hidLine.classList.add('off');
        hidLine.textContent = hc.lastError
          ? `Cattura HID USB non attiva: ${hc.lastError}`
          : 'Cattura HID USB non attiva';
      }
    }
  }

  function renderMemory() {
    if (!state) return;
    const records = state.records || [];
    $('memCount').textContent = `${records.length} / 4096`;
    const list = $('memList');
    list.innerHTML = '';
    $('memEmpty').classList.toggle('hidden', records.length > 0);
    for (let i = records.length - 1; i >= 0; i--) {
      const r = records[i];
      const row = document.createElement('div');
      row.className = 'mem-row';
      row.dataset.id = String(r.id);

      const qty = document.createElement('div');
      qty.className = 'mem-qty mono';
      qty.textContent = String(r.quantity ?? 1);
      row.appendChild(qty);

      const main = document.createElement('div');
      main.className = 'mem-main';
      const code = document.createElement('div');
      code.className = 'mem-code mono';
      code.textContent = r.raw || r.code || '';
      main.appendChild(code);
      if (r.description) {
        const desc = document.createElement('div');
        desc.className = 'mem-desc';
        desc.textContent = r.description;
        main.appendChild(desc);
      }
      row.appendChild(main);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'mem-del';
      del.setAttribute('aria-label', `Rimuovi codice ${r.raw}`);
      del.textContent = '✕';
      del.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        try {
          const res = await api(`/api/records/${r.id}`, { method: 'DELETE' });
          setState(res.state);
          showToast('Codice rimosso.');
        } catch (err) {
          showToast(err.message || 'Rimozione non riuscita.');
        }
      });
      row.appendChild(del);

      row.addEventListener('click', () => {
        summaryRecordId = summaryRecordId === r.id ? null : r.id;
        renderMemory();
      });
      list.appendChild(row);
      if (summaryRecordId === r.id) list.appendChild(buildSummaryPanel(r));
    }
  }

  function buildSummaryPanel(record) {
    const panel = document.createElement('div');
    panel.className = 'mem-summary';
    panel.dataset.id = String(record.id);
    const when = document.createElement('div');
    when.className = 'summary-datetime';
    const whenLabel = document.createElement('span');
    whenLabel.className = 'summary-label';
    whenLabel.textContent = 'Rilevato Data ora:';
    const whenValue = document.createElement('span');
    whenValue.className = 'summary-value';
    whenValue.textContent = fmtTime(record.time);
    when.appendChild(whenLabel);
    when.appendChild(whenValue);
    panel.appendChild(when);
    const lines = document.createElement('div');
    lines.className = 'mem-summary-lines';
    const rows = [
      ['Ref.', record.refCode || ''],
      ['Quantità', String(record.quantity ?? 1)],
      ['Lotto', record.lotCode || ''],
      ['Data produzione', record.productionDate ? fmtDate(record.productionDate) : ''],
      ['Data di scadenza', record.expiryDate ? fmtDate(record.expiryDate) : ''],
      ['Foto Presente', record.hasPhoto ? 'SI' : 'NO'],
    ];
    for (const [label, value] of rows) {
      const line = document.createElement('div');
      line.className = 'summary-line';
      const l = document.createElement('span');
      l.className = 'summary-label';
      l.textContent = `${label}:`;
      const v = document.createElement('span');
      v.className = 'summary-value';
      v.textContent = value;
      line.appendChild(l);
      line.appendChild(v);
      lines.appendChild(line);
    }
    panel.appendChild(lines);
    const actions = document.createElement('div');
    actions.className = 'mem-summary-actions';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'summary-edit-btn';
    editBtn.textContent = 'Modifica';
    editBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const fresh = (state?.records || []).find((x) => x.id === record.id) || record;
      openDetail(fresh);
    });
    actions.appendChild(editBtn);
    panel.appendChild(actions);
    return panel;
  }

  function renderHistory() {
    if (!state) return;
    const hist = state.history || [];
    $('historyCount').textContent = `(${hist.length})`;
    $('historyChevron').textContent = historyOpen ? '▾' : '▸';
    const body = $('historyBody');
    const clearBtn = $('historyClearBtn');
    if (clearBtn) {
      clearBtn.classList.toggle('hidden', !historyOpen);
      clearBtn.disabled = hist.length === 0;
    }
    body.classList.toggle('hidden', !historyOpen);
    if (!historyOpen) return;
    body.innerHTML = '';
    if (hist.length === 0) {
      const e = document.createElement('div');
      e.className = 'empty-text';
      e.textContent = 'Nessuna lettura registrata.';
      body.appendChild(e);
      return;
    }
    for (const h of hist) {
      const row = document.createElement('div');
      row.className = 'hist-row';
      const top = document.createElement('div');
      top.className = 'hist-top';
      const dot = document.createElement('span');
      dot.className = `hist-status ${h.status || 'ok'}`;
      top.appendChild(dot);
      const time = document.createElement('span');
      time.className = 'hist-time';
      time.textContent = fmtTime(h.time, false);
      top.appendChild(time);
      const label = document.createElement('span');
      label.className = 'hist-label';
      label.textContent = h.label || '';
      top.appendChild(label);
      row.appendChild(top);
      if (h.raw) {
        const raw = document.createElement('div');
        raw.className = 'hist-raw mono';
        raw.textContent = h.raw;
        row.appendChild(raw);
      }
      if (h.wire) {
        const wire = document.createElement('div');
        wire.className = 'hist-wire mono';
        const text = String(h.wire);
        wire.textContent = text.length > 300 ? `${text.slice(0, 297)}…` : text;
        row.appendChild(wire);
      }
      if (h.message) {
        const msg = document.createElement('div');
        msg.className = 'hist-msg';
        msg.textContent = h.message;
        row.appendChild(msg);
      }
      body.appendChild(row);
    }
  }

  function updatePhotoUi(hasPhoto, id) {
    const area = $('photoArea');
    const box = $('photoPreviewBox');
    const btn = $('photoTakeBtn');
    const img = $('photoImg');
    if (hasPhoto) {
      img.src = `/api/photo/${id}?v=${Date.now()}`;
      box.classList.remove('hidden');
      btn.classList.add('hidden');
    } else {
      img.removeAttribute('src');
      box.classList.add('hidden');
      btn.classList.remove('hidden');
    }
  }

  function openDetail(record) {
    activeRecordId = record.id;
    const records = state?.records || [];
    const idx = records.findIndex((r) => r.id === record.id);
    const pos = idx >= 0 ? records.length - idx : 1;
    $('detailTitle').textContent = `Dettaglio codice · MEMORIA ${pad2(pos)}`;
    $('detailRaw').value = record.raw || record.code || '';
    $('detailRef').value = record.refCode || '';
    $('detailLot').value = record.lotCode || '';
    $('detailProduction').value = record.productionDate || '';
    $('detailExpiry').value = record.expiryDate || '';
    $('detailQty').value = String(record.quantity ?? 1);
    $('detailQtyHint').textContent = record.isGs1 ? 'AI 37 · default 1' : '1-999 · inviato al PC ripetuto';
    $('detailDescription').value = record.description || '';
    updatePhotoUi(Boolean(record.hasPhoto), record.id);
    $('detailOverlay').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeDetail() {
    activeRecordId = null;
    $('detailOverlay').classList.add('hidden');
    document.body.style.overflow = '';
  }

  function currentDetailRecord() {
    return (state?.records || []).find((r) => r.id === activeRecordId) || null;
  }

  async function saveDetail() {
    if (!activeRecordId) return;
    const qty = Number($('detailQty').value);
    if (!Number.isFinite(qty) || qty < 1) {
      showToast('Quantità non valida.');
      $('detailQty').focus();
      return;
    }
    const rawCode = String($('detailRaw').value || '').trim();
    if (!rawCode) {
      showToast('Codice decodificato non valido.');
      $('detailRaw').focus();
      return;
    }
    const patch = {
      raw: rawCode,
      refCode: $('detailRef').value,
      quantity: qty,
      description: $('detailDescription').value,
      lotCode: $('detailLot').value,
      productionDate: $('detailProduction').value,
      expiryDate: $('detailExpiry').value,
    };
    const btn = $('detailSaveBtn');
    btn.disabled = true;
    try {
      const res = await api(`/api/records/${activeRecordId}`, {
        method: 'POST',
        body: JSON.stringify(patch),
      });
      setState(res.state);
      closeDetail();
      showToast('Articolo salvato.');
    } catch (err) {
      showToast(err.message || 'Salvataggio non riuscito.');
    } finally {
      btn.disabled = false;
    }
  }

  function resizeImageToJpeg(file, maxSide = 1280, quality = 0.85) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          URL.revokeObjectURL(url);
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          const max = Math.max(w, h);
          if (max > maxSide) {
            const s = maxSide / max;
            w = Math.max(1, Math.round(w * s));
            h = Math.max(1, Math.round(h * s));
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Impossibile leggere la foto.'));
      };
      img.src = url;
    });
  }

  async function uploadPhotoFile(file) {
    if (!activeRecordId || !file) return;
    const id = activeRecordId;
    const status = $('photoStatus');
    status.textContent = 'Invio foto…';
    try {
      const dataUrl = await resizeImageToJpeg(file);
      const res = await api(`/api/records/${id}/photo`, {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      setState(res.state);
      if (activeRecordId === id) updatePhotoUi(true, id);
      status.textContent = 'Foto salvata.';
      showToast('Foto salvata.');
    } catch (err) {
      status.textContent = err.message || 'Invio foto non riuscito.';
      showToast(err.message || 'Invio foto non riuscito.');
    }
  }

  async function removePhoto() {
    if (!activeRecordId) return;
    const id = activeRecordId;
    try {
      const res = await api(`/api/records/${id}/photo`, { method: 'DELETE' });
      setState(res.state);
      if (activeRecordId === id) updatePhotoUi(false, id);
      $('photoStatus').textContent = 'Foto rimossa.';
      showToast('Foto rimossa.');
    } catch (err) {
      showToast(err.message || 'Rimozione foto non riuscita.');
    }
  }

  async function submitManual(ev) {
    ev.preventDefault();
    const input = $('manualInput');
    const code = input.value.trim();
    if (!code) return;
    const btn = $('manualSend');
    btn.disabled = true;
    try {
      const res = await api('/api/scan', { method: 'POST', body: JSON.stringify({ code }) });
      setState(res.state);
      input.value = '';
      const out = res.data || {};
      if (out.uploadLines) {
        const msg = out.message || (out.fileName ? `Lista inviata al PC: ${out.fileName}` : 'Lista inviata al PC.');
        showToast(msg, 5000);
        const after = await confirmOverwritePhotos(out);
        if (after && after !== msg) showToast(after, 5000);
      } else if (out.kind === 'data' && out.record) {
        showToast(out.realtime ? (out.message || 'Inviato al PC in tempo reale.') : `Codice acquisito: ${out.record.code}`);
      } else {
        showToast(out.message || 'Comando eseguito.');
      }
      input.focus();
    } catch (err) {
      showToast(err.message || 'Invio non riuscito.');
    } finally {
      btn.disabled = false;
    }
  }

  function photoSyncMessage(ps) {
    if (!ps || !ps.total) return '';
    if (!ps.available && ps.sent === 0) {
      return ps.note || 'Foto non inviate: CRI Magazzino non raggiungibile.';
    }
    const parts = [`Foto inviate: ${ps.sent}`];
    if (ps.overwritten > 0) parts.push(`sostituite: ${ps.overwritten}`);
    if (ps.conflicts.length > 0) parts.push(`già presenti: ${ps.conflicts.length}`);
    if (ps.notSent > 0) parts.push(`non inviate: ${ps.notSent}`);
    return parts.join(', ');
  }

  async function confirmOverwritePhotos(out) {
    const ps = out.photoSync;
    if (!ps || !ps.conflicts || ps.conflicts.length === 0) return out.message || '';
    const lines = ps.conflicts.map((c) => {
      const label = c.itemCode || c.code || '';
      const desc = c.itemDescription || c.description || '';
      return `• ${desc ? `${label} - ${desc}` : label}`;
    });
    const n = ps.conflicts.length;
    const msg = `${n === 1 ? '1 articolo ha già una foto in CRI Magazzino:' : `${n} articoli hanno già una foto in CRI Magazzino:`}\n${lines.slice(0, 8).join('\n')}${lines.length > 8 ? `\n• e altri ${lines.length - 8}` : ''}\n\nVuoi sovrascriverle tutte con le nuove foto?`;
    if (!window.confirm(msg)) return out.message || '';
    try {
      const res = await api('/api/photos/sync', { method: 'POST', body: JSON.stringify({ overwrite: true }) });
      setState(res.state);
      const extra = photoSyncMessage(res.data);
      return extra ? `Sovrascrittura foto: ${extra}` : (out.message || '');
    } catch (err) {
      return `Sovrascrittura foto non riuscita: ${err.message || err}`;
    }
  }

  async function sendToMagazzino(target, btn) {
    if (!state || !state.records || state.records.length === 0) {
      showToast('Memoria vuota: nessun codice da inviare.');
      return;
    }
    btn.disabled = true;
    try {
      const res = await api(`/api/send/${target}`, { method: 'POST', body: '{}' });
      setState(res.state);
      const out = res.data || {};
      const msg = out.message || 'Invio completato.';
      showToast(msg, 5500);
      const after = await confirmOverwritePhotos(out);
      if (after && after !== msg) showToast(after, 5000);
    } catch (err) {
      const msg = err.message || 'Invio non riuscito.';
      let title = 'Invio non riuscito';
      if (err.code === 'MAGAZZINO_NOT_FOUND') title = 'CRI Magazzino non aperto';
      else if (err.code === 'SESSION_LOCKED') title = 'CRI Magazzino bloccato / in login';
      else if (err.code === 'MAGAZZINO_OLD') title = 'CRI Magazzino da aggiornare';
      else if (err.code === 'EMPTY_MEMORY') title = 'Memoria vuota';
      showToast(msg, 5000);
      showPopup(title, msg);
    } finally {
      btn.disabled = false;
    }
  }

  function openClearModal() {
    const n = (state && state.records) ? state.records.length : 0;
    $('clearMessage').textContent = n > 0
      ? `Ci sono ${n} ${n === 1 ? 'codice' : 'codici'} in memoria. Vuoi cancellare anche le foto prodotto? Se le mantieni, tornano quando ricarichi la stessa lista.`
      : 'Vuoi cancellare anche le foto prodotto?';
    $('clearOverlay').classList.remove('hidden');
  }

  function closeClearModal() {
    $('clearOverlay').classList.add('hidden');
  }

  async function doClearMemory(keepPhotos) {
    closeClearModal();
    const btn = $('clearBtn');
    btn.disabled = true;
    try {
      const res = await api('/api/memory/clear', { method: 'POST', body: JSON.stringify({ keepPhotos: Boolean(keepPhotos) }) });
      setState(res.state);
      showToast(keepPhotos ? 'Memoria cancellata. Foto prodotto mantenute.' : 'Memoria e foto prodotto cancellate.', 4500);
    } catch (err) {
      showToast(err.message || 'Cancellazione non riuscita.');
    } finally {
      btn.disabled = false;
    }
  }

  function clearMemory() {
    if (state && state.records && state.records.length > 0) {
      openClearModal();
      return;
    }
    void doClearMemory(true);
  }

  async function clearHistory() {
    if (!state || !state.history || state.history.length === 0) return;
    if (!window.confirm('Cancellare tutta la cronologia letture?')) return;
    const btn = $('historyClearBtn');
    btn.disabled = true;
    try {
      const res = await api('/api/history/clear', { method: 'POST', body: '{}' });
      setState(res.state);
      showToast('Cronologia cancellata.');
    } catch (err) {
      showToast(err.message || 'Cancellazione cronologia non riuscita.');
    } finally {
      btn.disabled = false;
    }
  }

  function showMenuMain() {
    $('menuMainView').classList.remove('hidden');
    $('menuInfoView').classList.add('hidden');
  }

  function showMenuInfo() {
    $('menuMainView').classList.add('hidden');
    $('menuInfoView').classList.remove('hidden');
  }

  function openMenu() {
    showMenuMain();
    $('menuBackdrop').classList.remove('hidden');
    $('menuPanel').classList.remove('hidden');
    document.body.classList.add('menu-open');
  }

  function closeMenu() {
    $('menuBackdrop').classList.add('hidden');
    $('menuPanel').classList.add('hidden');
    document.body.classList.remove('menu-open');
  }

  function openSaveModal() {
    closeMenu();
    const input = $('saveFileName');
    input.value = '';
    $('saveError').textContent = '';
    $('saveDirHint').textContent = state && state.readingsDir ? `Cartella sul PC: ${state.readingsDir}` : '';
    $('saveOverlay').classList.remove('hidden');
    try { input.focus(); } catch { /* ignore */ }
    requestAnimationFrame(() => { try { input.focus(); } catch { /* ignore */ } });
    setTimeout(() => { try { input.focus(); } catch { /* ignore */ } }, 80);
  }

  function closeSaveModal() {
    $('saveOverlay').classList.add('hidden');
  }

  async function confirmSaveReading() {
    const btn = $('saveConfirmBtn');
    btn.disabled = true;
    $('saveError').textContent = '';
    try {
      const res = await api('/api/readings/save', {
        method: 'POST',
        body: JSON.stringify({ fileName: $('saveFileName').value.trim() }),
      });
      const out = res.data || {};
      closeSaveModal();
      showToast(`Rilevazione salvata sul PC: ${out.fileName} (${out.count ?? 0} letture).`, 6000);
    } catch (err) {
      const msg = err.message || 'Salvataggio rilevazione non riuscito.';
      $('saveError').textContent = msg;
      showToast(msg, 5000);
    } finally {
      btn.disabled = false;
    }
  }

  function closeReadingsModal() {
    $('readingsOverlay').classList.add('hidden');
  }

  function formatBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return `${v} B`;
    if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
    return `${(v / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function openReadingsModal() {
    closeMenu();
    const list = $('readingsList');
    list.innerHTML = '';
    $('readingsDir').textContent = 'Caricamento elenco dal PC…';
    $('readingsOverlay').classList.remove('hidden');
    try {
      const res = await api('/api/readings');
      const data = res.data || {};
      $('readingsDir').textContent = `Cartella sul PC: ${data.dir || ''}`;
      const files = Array.isArray(data.files) ? data.files : [];
      if (files.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'readings-empty';
        empty.textContent = 'Nessuna rilevazione salvata sul PC.';
        list.appendChild(empty);
        return;
      }
      for (const f of files) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'reading-item';
        const name = document.createElement('div');
        name.className = 'reading-name mono';
        name.textContent = f.name;
        const meta = document.createElement('div');
        meta.className = 'reading-meta';
        meta.textContent = `${fmtTime(f.modifiedAt)} · ${formatBytes(f.size)}`;
        item.appendChild(name);
        item.appendChild(meta);
        item.addEventListener('click', () => { void loadReadingFromPc(f.name); });
        list.appendChild(item);
      }
    } catch (err) {
      $('readingsDir').textContent = err.message || 'Elenco rilevazioni non disponibile.';
    }
  }

  async function loadReadingFromPc(fileName) {
    try {
      const res = await api('/api/readings/load', { method: 'POST', body: JSON.stringify({ fileName }) });
      setState(res.state);
      const d = res.data || {};
      const ignored = Array.isArray(d.errors) && d.errors.length > 0 ? ` · ${d.errors.length} righe ignorate` : '';
      closeReadingsModal();
      showToast(`Rilevazione caricata dal PC: ${d.fileName || fileName} · ${d.added ?? 0} letture aggiunte${ignored}.`, 5500);
    } catch (err) {
      showToast(err.message || 'Caricamento rilevazione non riuscito.', 5500);
    }
  }

  function applyControlsVisibility(collapsed, persist) {
    controlsCollapsed = Boolean(collapsed);
    const block = $('controlsBlock');
    const btn = $('brandToggle');
    if (block) block.classList.toggle('hidden', controlsCollapsed);
    if (btn) {
      btn.setAttribute('aria-expanded', controlsCollapsed ? 'false' : 'true');
      btn.title = controlsCollapsed ? 'Mostra pulsanti e stato' : 'Nascondi pulsanti e stato';
    }
    if (persist) {
      try { localStorage.setItem(CONTROLS_COLLAPSED_KEY, controlsCollapsed ? '1' : '0'); } catch { /* ignore */ }
    }
  }

  function toggleControls() {
    applyControlsVisibility(!controlsCollapsed, true);
  }

  function bindEvents() {
    $('manualForm').addEventListener('submit', submitManual);
    $('brandToggle').addEventListener('click', toggleControls);
    $('inventoryBtn').addEventListener('click', () => { void sendToMagazzino('inventory', $('inventoryBtn')); });
    $('pistolBtn').addEventListener('click', () => { void sendToMagazzino('pistol', $('pistolBtn')); });
    $('clearBtn').addEventListener('click', clearMemory);
    $('clearDeletePhotosBtn').addEventListener('click', () => { void doClearMemory(false); });
    $('clearKeepPhotosBtn').addEventListener('click', () => { void doClearMemory(true); });
    $('clearCancelBtn').addEventListener('click', closeClearModal);
    $('clearOverlay').addEventListener('click', (ev) => {
      if (ev.target === $('clearOverlay')) closeClearModal();
    });
    $('historyHead').addEventListener('click', () => {
      historyOpen = !historyOpen;
      renderHistory();
    });
    $('menuBtn').addEventListener('click', openMenu);
    $('menuClose').addEventListener('click', closeMenu);
    $('menuBackdrop').addEventListener('click', closeMenu);
    $('infoBtn').addEventListener('click', showMenuInfo);
    $('infoBackBtn').addEventListener('click', showMenuMain);
    $('saveReadingBtn').addEventListener('click', openSaveModal);
    $('loadReadingBtn').addEventListener('click', () => { void openReadingsModal(); });
    $('saveCancelBtn').addEventListener('click', closeSaveModal);
    $('saveConfirmBtn').addEventListener('click', () => { void confirmSaveReading(); });
    $('saveOverlay').addEventListener('click', (ev) => {
      if (ev.target === $('saveOverlay')) closeSaveModal();
    });
    $('saveFileName').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        void confirmSaveReading();
      }
    });
    $('readingsCancelBtn').addEventListener('click', closeReadingsModal);
    $('readingsOverlay').addEventListener('click', (ev) => {
      if (ev.target === $('readingsOverlay')) closeReadingsModal();
    });
    $('historyClearBtn').addEventListener('click', clearHistory);
    $('infoOkBtn').addEventListener('click', closePopup);
    $('infoOverlay').addEventListener('click', (ev) => {
      if (ev.target === $('infoOverlay')) closePopup();
    });
    $('detailCloseBtn').addEventListener('click', closeDetail);
    $('detailSaveBtn').addEventListener('click', saveDetail);
    $('detailOverlay').addEventListener('click', (ev) => {
      if (ev.target === $('detailOverlay')) closeDetail();
    });
    $('photoTakeBtn').addEventListener('click', () => $('photoInput').click());
    $('photoInput').addEventListener('change', async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (file) await uploadPhotoFile(file);
    });
    $('photoRemoveBtn').addEventListener('click', removePhoto);
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (!$('saveOverlay').classList.contains('hidden')) closeSaveModal();
        else if (!$('readingsOverlay').classList.contains('hidden')) closeReadingsModal();
        else if (!$('clearOverlay').classList.contains('hidden')) closeClearModal();
        else if (!$('infoOverlay').classList.contains('hidden')) closePopup();
        else if (!$('detailOverlay').classList.contains('hidden')) closeDetail();
        else closeMenu();
      }
    });
  }

  function connectEvents() {
    if (es) { try { es.close(); } catch { /* ignore */ } }
    if (typeof EventSource === 'undefined') {
      setInterval(async () => {
        try { const res = await api('/api/state'); setState(res.data); } catch { /* ignore */ }
      }, 2000);
      return;
    }
    es = new EventSource('/api/events');
    es.addEventListener('state', (ev) => {
      try { setState(JSON.parse(ev.data)); } catch { /* ignore */ }
    });
    es.onerror = () => { $('ledDot').classList.add('warn'); };
  }

  function focusManualInput() {
    const input = $('manualInput');
    if (!input) return;
    try { input.focus({ preventScroll: true }); } catch { try { input.focus(); } catch { /* ignore */ } }
  }

  async function init() {
    bindEvents();
    let startCollapsed = false;
    try { startCollapsed = localStorage.getItem(CONTROLS_COLLAPSED_KEY) === '1'; } catch { /* ignore */ }
    applyControlsVisibility(startCollapsed, false);
    // Cursore subito nel campo di inserimento codice all'apertura della pagina.
    focusManualInput();
    requestAnimationFrame(focusManualInput);
    setTimeout(focusManualInput, 150);
    try {
      const res = await api('/api/state');
      setState(res.data);
    } catch {
      showToast('Server SchermoTera non raggiungibile.');
    }
    focusManualInput();
    connectEvents();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
