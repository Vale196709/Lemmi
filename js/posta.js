/* Lemmi - Posta in arrivo (v0.90.0; risposte e inoltri dalla v0.95.0, js/scrivi_posta.js)
 * Lettura della casella della Loggia (posta Aruba) dentro l'app, in sola consultazione, tramite la funzione Edge «leggi-posta»:
 * cartelle con i non letti, elenco dei messaggi dal più recente a pagine, ricerca per mittente o oggetto, solo non letti,
 * apertura del messaggio (testo o HTML protetto, immagini esterne bloccate finché non si chiede di mostrarle),
 * download degli allegati, ricevute di lettura riconosciute. L'app non cancella, non sposta e non segna come letto nulla.
 * «Rispondi», «Rispondi a tutti» e «Inoltra» scrivono nella casella solo la copia in «Inviata» e il segno «risposto». Nessun messaggio viene salvato nel database.
 * Pagina per amministratore, Venerabile e Segretario (Segreteria › Posta in arrivo). */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, $, esc, toast } = L;
  const RUOLI = ['amministratore', 'venerabile', 'segretario'];
  const puo = () => RUOLI.includes(state.profilo && state.profilo.ruolo);
  const NOMI_CARTELLE = { '\\Inbox': 'Posta in arrivo', '\\Sent': 'Inviata', '\\Drafts': 'Bozze', '\\Junk': 'Spam', '\\Trash': 'Cestino', '\\Archive': 'Archivio' };
  const ORDINE = ['\\Inbox', '\\Sent', '\\Drafts', '\\Archive', '\\Junk', '\\Trash'];
  const sessione = { cartella: 'INBOX', pagina: 1, cerca: '', nonLetti: false };   // si ricorda finché l'app resta aperta

  const dataOra = (x) => {
    if (!x) return '—';
    const d = new Date(x);
    if (isNaN(d)) return '—';
    return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Rome' })
      + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
  };
  const chi = (a) => (a ? (a.nome || a.email || '—') : '—');
  const chiCompleto = (a) => (a ? (a.nome ? a.nome + ' <' + a.email + '>' : a.email) : '');
  const elencoIndirizzi = (l) => (l || []).map(chiCompleto).filter(Boolean).join(', ');
  const peso = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const nomeCartella = (c) => NOMI_CARTELLE[c.speciale] || c.nome || c.percorso;

  // chiamata alla funzione Edge «leggi-posta»
  async function chiama(corpo) {
    const { data: ses } = await state.sb.auth.getSession();
    const headers = ses && ses.session ? { Authorization: 'Bearer ' + ses.session.access_token } : {};
    const { data, error } = await state.sb.functions.invoke('leggi-posta', { body: corpo, headers });
    if (error) {
      let msg = error.message || 'Errore';
      const st = error.context && error.context.status;
      try { const j = await error.context.json(); if (j && j.errore) msg = j.errore; } catch (_) { /* nessun dettaglio */ }
      if (st === 404 && !/non trovat/i.test(msg)) msg = 'La funzione «leggi-posta» non risulta pubblicata su Supabase.';
      else if (/failed to send|fetch/i.test(msg)) msg = 'La funzione «leggi-posta» non risponde: controlla di averla pubblicata su Supabase e la connessione.';
      throw new Error(msg);
    }
    if (data && data.errore && !data.ok) throw new Error(data.errore);
    return data || {};
  }

  // HTML del messaggio dentro una cornice chiusa: niente script, niente accesso all'app, immagini esterne bloccate
  function cornice(html, esterne) {
    const csp = "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:" + (esterne ? ' https: http:' : '');
    const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">`
      + '<base target="_blank"><style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>'
      + html + '</body></html>';
    const f = document.createElement('iframe');
    f.className = 'pa-cornice';
    f.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.title = 'Testo del messaggio';
    f.srcdoc = doc;
    return f;
  }
  const haImmaginiEsterne = (html) => /<img[^>]+src\s*=\s*["']?https?:/i.test(html) || /url\(\s*["']?https?:/i.test(html);

  async function scaricaAllegato(m, a, btn) {
    btn.disabled = true;
    const testo = btn.textContent; btn.textContent = 'Scarico…';
    try {
      const r = await chiama({ azione: 'allegato', cartella: m.cartella, uid: m.uid, indice: a.indice });
      const bin = atob(r.base64 || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: r.tipo || 'application/octet-stream' }));
      const el = document.createElement('a');
      el.href = url; el.download = r.nome || a.nome; document.body.appendChild(el); el.click(); el.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch (e) { toast(e.message, 'bad'); }
    btn.disabled = false; btn.textContent = testo;
  }

  async function apriMessaggio(riga, cartella, casella, risposto) {
    const ov = document.createElement('div');
    ov.className = 'modal-ov';
    ov.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="pa-t">
      <div class="modal-h"><h2 id="pa-t">${esc(riga.oggetto || '(senza oggetto)')}</h2><button class="btn ghost small" type="button" data-chiudi>Chiudi</button></div>
      <div class="modal-b" id="pa-b"><div class="muted">Apro il messaggio…</div></div></div>`;
    document.body.appendChild(ov);
    const chiudi = () => { ov.remove(); document.removeEventListener('keydown', esc_); };
    const esc_ = (e) => { if (e.key === 'Escape') chiudi(); };   // con la finestra di risposta aperta l'Esc si ferma lì
    document.addEventListener('keydown', esc_);
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-chiudi]')) chiudi(); });

    let m;
    try { m = await chiama({ azione: 'apri', cartella, uid: riga.uid }); }
    catch (e) { $('#pa-b', ov).innerHTML = `<div class="notice">${esc(e.message)}</div>`; return; }
    const b = $('#pa-b', ov);
    const altri = [...new Set([m.da].concat(m.a || [], m.cc || []).filter((x) => x && x.email).map((x) => x.email.toLowerCase()))].filter((x) => x !== String(casella || '').toLowerCase());
    const esterne = m.html && haImmaginiEsterne(m.html);
    b.innerHTML = `
      <dl class="pa-intest">
        <dt>Da</dt><dd>${esc(chiCompleto(m.da) || '—')}</dd>
        <dt>A</dt><dd>${esc(elencoIndirizzi(m.a) || '—')}</dd>
        ${m.cc && m.cc.length ? `<dt>Cc</dt><dd>${esc(elencoIndirizzi(m.cc))}</dd>` : ''}
        ${m.rispondi_a && m.rispondi_a.length ? `<dt>Rispondi a</dt><dd>${esc(elencoIndirizzi(m.rispondi_a))}</dd>` : ''}
        <dt>Data</dt><dd>${esc(dataOra(m.data))}</dd>
      </dl>
      ${m.ricevuta ? '<div class="notice ok-esito mt-8">Ricevuta di lettura: il destinatario ha aperto un messaggio inviato dalla casella della Loggia.</div>' : ''}
      ${m.allegati && m.allegati.length ? `<div class="pa-allegati mt-8"><b>Allegati</b> ${m.allegati.map((a) => `<button type="button" class="btn ghost small" data-pa-all="${a.indice}" title="Scarica ${esc(a.nome)}">📎 ${esc(a.nome)} <span class="muted t-small">${esc(peso(a.dimensione))}</span></button>`).join(' ')}</div>` : ''}
      ${esterne ? '<div class="hint mt-8" id="pa-imm">Le immagini esterne sono bloccate per riservatezza. <button type="button" class="btn ghost small" id="pa-mostra">Mostra immagini</button></div>' : ''}
      <div id="pa-corpo" class="mt-8"></div>
      <div class="actions mt-8" style="flex-wrap:wrap">
        <button class="btn gold" type="button" data-pa-scrivi="rispondi">Rispondi</button>
        ${altri.length > 1 ? '<button class="btn ghost" type="button" data-pa-scrivi="tutti">Rispondi a tutti</button>' : ''}
        <button class="btn ghost" type="button" data-pa-scrivi="inoltra">Inoltra</button>
      </div>`;
    b.querySelectorAll('[data-pa-scrivi]').forEach((x) => x.addEventListener('click', () => L.scriviPosta.apri(m, x.dataset.paScrivi, casella, () => { if (x.dataset.paScrivi !== 'inoltra') risposto(); chiudi(); })));
    const corpo = $('#pa-corpo', b);
    if (m.html) corpo.appendChild(cornice(m.html, false));
    else corpo.innerHTML = `<div class="pa-testo">${esc(m.testo || '(messaggio senza testo)')}</div>`;
    (m.allegati || []).forEach((a) => {
      const btn = b.querySelector(`[data-pa-all="${a.indice}"]`);
      if (btn) btn.addEventListener('click', () => scaricaAllegato(m, a, btn));
    });
    const mostra = $('#pa-mostra', b);
    if (mostra) mostra.addEventListener('click', () => { corpo.innerHTML = ''; corpo.appendChild(cornice(m.html, true)); $('#pa-imm', b).remove(); });
  }

  function disegnaElenco(el, r) {
    if (!r.messaggi.length) {
      el.innerHTML = `<div class="muted">${sessione.cerca || sessione.nonLetti ? 'Nessun messaggio corrisponde alla ricerca.' : 'La cartella è vuota.'}</div>`;
      return;
    }
    el.innerHTML = `<div class="table-wrap"><table class="pa-tab" data-nocard>
      <thead><tr><th>Da</th><th>Oggetto</th><th>Data</th></tr></thead>
      <tbody>${r.messaggi.map((m) => `<tr class="pa-riga${m.letto ? '' : ' pa-nuovo'}" data-pa-uid="${m.uid}" tabindex="0" title="Apri il messaggio">
        <td class="pa-da">${esc(chi(m.da))}</td>
        <td class="pa-ogg">${m.letto ? '' : '<span class="pa-pallino" aria-label="non letto"></span>'}${esc(m.oggetto || '(senza oggetto)')}${m.risposto ? ' <span class="badge" title="Hai già risposto">↩ risposto</span>' : ''}${m.allegati ? ' <span title="Con allegati">📎</span>' : ''}${m.ricevuta ? ' <span class="badge info">ricevuta di lettura</span>' : ''}</td>
        <td class="pa-data" data-sort="${esc(m.data || '')}">${esc(dataOra(m.data))}</td></tr>`).join('')}</tbody></table></div>
      <div class="actions mt-8 pa-pagine">
        <button class="btn ghost small" type="button" data-pa-pag="-1" ${r.pagina <= 1 ? 'disabled' : ''}>‹ Più recenti</button>
        <span class="muted">Pagina ${r.pagina} di ${r.pagine} · ${r.totale} messaggi</span>
        <button class="btn ghost small" type="button" data-pa-pag="1" ${r.pagina >= r.pagine ? 'disabled' : ''}>Meno recenti ›</button>
      </div>`;
  }

  L.viste.posta = async function (v) {
    if (!puo()) { v.innerHTML = '<div class="notice">Sezione riservata ad amministratore, Venerabile e Segretario.</div>'; return; }
    v.innerHTML = `<div class="page-head"><div><h1>Posta in arrivo</h1><p id="pa-sotto">Casella della Loggia · l’app non cancella, non sposta e non segna come letto nessun messaggio</p></div>
        <div class="actions"><a class="btn ghost" href="#/comunicazioni">Nuova e-mail</a></div></div>
      <div class="card">
        <form class="actions pa-barra" id="pa-barra" style="flex-wrap:wrap">
          <select id="pa-cartella" aria-label="Cartella" style="max-width:240px"><option value="INBOX">Posta in arrivo</option></select>
          <input type="search" id="pa-cerca" placeholder="Cerca mittente o oggetto…" style="max-width:260px" value="${esc(sessione.cerca)}">
          <button class="btn ghost small" type="submit">Cerca</button>
          <label class="chk-riga"><input type="checkbox" id="pa-nonletti" ${sessione.nonLetti ? 'checked' : ''}> Solo non letti</label>
          <button class="btn ghost small" type="button" id="pa-aggiorna" title="Rileggi la casella">Aggiorna</button>
        </form>
        <div id="pa-elenco" class="mt-8"><div class="muted">Mi collego alla casella…</div></div>
      </div>`;
    const el = $('#pa-elenco', v), sel = $('#pa-cartella', v);
    let ultimo = null;

    async function carica() {
      el.innerHTML = L.attesa('Leggo la casella');
      try {
        ultimo = await chiama({ azione: 'elenco', cartella: sessione.cartella, pagina: sessione.pagina, cerca: sessione.cerca, non_letti: sessione.nonLetti });
        if (ultimo.pagina > ultimo.pagine && sessione.pagina > 1) { sessione.pagina = ultimo.pagine; return carica(); }
        disegnaElenco(el, ultimo);
        if (ultimo.casella) $('#pa-sotto', v).textContent = ultimo.casella + ' · l’app non cancella, non sposta e non segna come letto nessun messaggio';
      } catch (e) { el.innerHTML = `<div class="notice">${esc(e.message)}</div>`; }
    }
    async function cartelle() {
      try {
        const r = await chiama({ azione: 'cartelle' });
        const l = (r.cartelle || []).slice().sort((a, b) => {
          const ia = ORDINE.indexOf(a.speciale), ib = ORDINE.indexOf(b.speciale);
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || String(a.nome).localeCompare(String(b.nome), 'it');
        });
        if (!l.some((c) => c.percorso === sessione.cartella)) sessione.cartella = 'INBOX';
        sel.innerHTML = l.map((c) => `<option value="${esc(c.percorso)}" ${c.percorso === sessione.cartella ? 'selected' : ''}>${esc(nomeCartella(c))}${c.non_letti ? ' (' + c.non_letti + ')' : ''}</option>`).join('');
      } catch (_) { /* resta solo «Posta in arrivo»; l'errore si vede già nell'elenco */ }
    }

    sel.addEventListener('change', () => { sessione.cartella = sel.value; sessione.pagina = 1; carica(); });
    $('#pa-barra', v).addEventListener('submit', (e) => { e.preventDefault(); sessione.cerca = $('#pa-cerca', v).value.trim(); sessione.pagina = 1; carica(); });
    $('#pa-nonletti', v).addEventListener('change', (e) => { sessione.nonLetti = e.target.checked; sessione.pagina = 1; carica(); });
    $('#pa-aggiorna', v).addEventListener('click', () => { cartelle(); carica(); });
    el.addEventListener('click', (e) => {
      const p = e.target.closest('[data-pa-pag]');
      if (p) { sessione.pagina = Math.max(1, sessione.pagina + Number(p.dataset.paPag)); carica(); return; }
      const r = e.target.closest('[data-pa-uid]');
      if (r && ultimo) { const m = ultimo.messaggi.find((x) => String(x.uid) === r.dataset.paUid); if (m) apriMessaggio(m, ultimo.cartella, ultimo.casella, () => { m.risposto = true; disegnaElenco(el, ultimo); }); }
    });
    el.addEventListener('keydown', (e) => {
      const r = e.target.closest && e.target.closest('[data-pa-uid]');
      if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); }
    });

    await Promise.all([cartelle(), carica()]);
  };
})();
