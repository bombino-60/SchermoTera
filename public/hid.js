(() => {
  const $ = (id) => document.getElementById(id);
  let busy = false;
  let debounceTimer = null;

  function toast(msg, ms = 2200) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), ms);
  }

  async function sendCode(raw) {
    const code = String(raw || '').trim();
    if (!code || busy) return;
    busy = true;
    $('hidStatus').textContent = 'Invio…';
    try {
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, format: 'HID' }),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) throw new Error(json.message || `Errore HTTP ${res.status}`);
      const out = json.data || {};
      if (out.kind === 'data') {
        $('hidStatus').textContent = `Acquisito: ${out.record.raw}`;
        $('hidLast').textContent = out.record.description ? `${out.record.raw} — ${out.record.description}` : out.record.raw;
      } else {
        $('hidStatus').textContent = out.message || 'Comando eseguito.';
      }
      $('hidInput').value = '';
    } catch (err) {
      $('hidStatus').textContent = `Errore: ${err.message || err}`;
      toast(err.message || 'Invio non riuscito.');
    } finally {
      busy = false;
      $('hidInput').focus();
    }
  }

  function init() {
    const input = $('hidInput');
    input.focus();
    setInterval(() => {
      if (document.activeElement !== input && !busy) input.focus();
    }, 1000);
    $('hidForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (debounceTimer) clearTimeout(debounceTimer);
      sendCode(input.value);
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Tab') {
        ev.preventDefault();
        if (debounceTimer) clearTimeout(debounceTimer);
        sendCode(input.value);
      }
    });
    // Se il lettore non invia Invio/Tab ma solo testo, invia dopo una breve pausa.
    input.addEventListener('input', () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      const val = input.value.trim();
      if (val.length >= 4) {
        debounceTimer = setTimeout(() => {
          if (input.value.trim()) sendCode(input.value);
        }, 350);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
