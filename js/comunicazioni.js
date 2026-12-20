/* Lemmi - Comunicazioni ai Fratelli e ad altri destinatari (v0.89.0, script 64; altri destinatari dalla v0.94.0)
 * E-mail libere, senza passare dal Calendario: oggetto e testo, Fratelli da spuntare (stessa lista delle convocazioni),
 * prova a sé stessi, invio dall'app con la casella della Loggia (funzione «invia-convocazione», sigillo in fondo),
 * ricevuta di lettura facoltativa e storico con i nomi dei Fratelli raggiunti.
 * Altri destinatari (non Fratelli): indirizzi scritti a mano, un'e-mail separata per ciascuno; nello storico «esterno».
 * Pagina per amministratore, Venerabile e Segretario. Usa le funzioni comuni di js/convocazioni.js (L.posta). */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, $, esc, chk, toast, messaggioErrore } = L;
  const GR = { apprendista: 'Apprendista', compagno: 'Compagno', maestro: 'Maestro' };
  const AMMESSI = { maestro: ['maestro'], compagno: ['compagno', 'maestro'] };
  const ammesso = (f, g) => !AMMESSI[g] || !f.grado || AMMESSI[g].includes(f.grado);
  const dataOra = (ts) => { const d = new Date(ts); return d.toLocaleDateString('it-IT') + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); };

  const MAX_ESTERNI = 20;   // come nella funzione «invia-convocazione»
  const quanti = (n, uno, piu) => n + ' ' + (n === 1 ? uno : piu);
  // «3 Fratelli e 1 altro destinatario»
  const chi = (fr, est) => [fr ? quanti(fr, 'Fratello', 'Fratelli') : '', est ? quanti(est, 'altro destinatario', 'altri destinatari') : ''].filter(Boolean).join(' e ') || 'nessun destinatario';

  const leggiEsterni = (t) => L.scriviPosta.leggiIndirizzi(t);
  const MAX_MB = 5;         // allegati di una comunicazione, come nella funzione «invia-convocazione»
  const TIPO = { risposta: 'Risposta', inoltro: 'Inoltro' };

  async function storico() {
    try {
      return chk(await state.sb.from('invii_convocazione').select('*').in('tipo', ['comunicazione', 'risposta', 'inoltro']).order('inviato_il', { ascending: false }).limit(100));
    } catch (e) { return null; }   // script 64 non ancora eseguito
  }

  function disegnaStorico(el, righe) {
    if (righe === null) { el.innerHTML = '<div class="notice">Lo storico non è attivo: esegui lo script SQL 64 in Supabase.</div>'; return; }
    if (!righe.length) { el.innerHTML = '<div class="muted">Nessuna comunicazione inviata finora.</div>'; return; }
    el.innerHTML = `<ul class="cm-storico">${righe.map((r) => {
      const nomi = Array.isArray(r.elenco) ? r.elenco : [];
      const ko = nomi.filter((x) => x.esito === 'non_recapitata');
      const file = Array.isArray(r.allegati) ? r.allegati : [];
      const est = nomi.filter((x) => x.esterno && x.esito !== 'non_recapitata').length;
      const ric = r.ricevuta && r.canale === 'email_app' ? ` data-ric-invio="${esc(r.id)}"` : '';
      return `<li class="card"><details class="cv-reg"${ric}><summary>${TIPO[r.tipo] ? `<span class="badge info">${TIPO[r.tipo]}</span> ` : ''}<b>${esc(r.oggetto || '(senza oggetto)')}</b>${ric ? ' <span class="ric-conta" data-ric-conta></span>' : ''}
          <div class="muted t-small">${dataOra(r.inviato_il)} · ${esc(r.inviato_da_nome || '')} · ${esc(chi((r.destinatari || 0) - est, est))}${r.non_recapitati ? ` · <span style="color:var(--bad)">${r.non_recapitati} non recapitati</span>` : ''}${r.ricevuta ? ' · ricevuta di lettura richiesta' : ''}${file.length ? ' · 📎 ' + file.length : ''}</div></summary>
        ${r.testo ? `<div class="cm-testo mt-8">${esc(r.testo)}</div>` : ''}
        ${file.length ? `<div class="mt-8"><b>Allegati:</b> ${file.map((x) => esc(x.nome)).join(', ')}</div>` : ''}
        ${ko.length ? `<div class="notice mt-8"><b>Non recapitata a:</b> ${ko.map((x) => esc(x.nome + ' (' + x.email + ')')).join(', ')}</div>` : ''}
        ${nomi.length ? `<p class="mt-8 m-b6"><b>Inviata a</b></p><ol class="cv-reg-lista">${nomi.map((x) => `<li class="${x.esito === 'non_recapitata' ? 'ko' : ''}" data-email="${esc(String(x.email || '').toLowerCase())}">${esc(x.nome)} ${x.esterno ? '<span class="badge">esterno</span> ' : ''}<span class="muted t-small">${x.esterno && x.nome === x.email ? '' : esc(x.email)}${x.esito === 'non_recapitata' ? ' · non recapitata' : ''}</span></li>`).join('')}</ol>` : ''}
      </details></li>`;
    }).join('')}</ul>`;
    if (L.ricevute) L.ricevute.decora(el);
  }

  L.viste.comunicazioni = async function (v) {
    if (!L.posta || !L.posta.puo()) { v.innerHTML = '<div class="notice">Sezione riservata ad amministratore, Venerabile e Segretario.</div>'; return; }
    v.innerHTML = `<div class="page-head"><div><h1>Comunicazioni</h1><p>E-mail ai Fratelli e ad altri destinatari dalla casella della Loggia, con il sigillo in fondo · le convocazioni delle tornate si inviano dal Calendario</p></div></div>
      <div class="card" id="cm-form">${L.attesa('Preparo i destinatari')}</div>
      <h2 class="mt-14">Comunicazioni inviate</h2>
      <div id="cm-storico" class="mt-8">${L.attesa()}</div>`;

    let d, righe, firma;
    try { [d, righe, firma] = await Promise.all([L.posta.destinatari(), storico(), L.posta.firmaSegretario()]); }
    catch (e) { $('#cm-form', v).innerHTML = `<div class="notice">${esc(messaggioErrore(e))}</div>`; return; }
    disegnaStorico($('#cm-storico', v), righe);

    const scelti = new Set(d.con.map((x) => x.f.id));
    const f = $('#cm-form', v);
    const FRATELLI = 'Carissimi Fratelli,\n\n\n\nVi giunga forte il TFA mio e del nostro Maestro Venerabile.\n' + firma;
    const NEUTRO = 'Gentilissimi,\n\n\n\nCordiali saluti.\n' + firma.replace(/^Fr∴ /, '');
    f.innerHTML = `
      <div class="form-grid">
        <div class="f s12"><label for="cm-ogg">Oggetto</label><input id="cm-ogg" placeholder="Es. Auguri di Buon Natale"></div>
        <div class="f s12"><label for="cm-txt">Testo</label><textarea id="cm-txt" rows="12">${esc(FRATELLI)}</textarea></div>
      </div>
      <details class="card mt-8" id="cm-dest">
        <summary><b>Fratelli</b>: <span id="cm-dest-n">${scelti.size}</span> di ${d.con.length} Fratelli con e-mail${d.senza.length ? ` <span class="muted">· ${d.senza.length} senza e-mail valida</span>` : ''}</summary>
        <div class="actions mt-8" style="flex-wrap:wrap">
          <button class="btn ghost small" type="button" data-cm-scegli="tutti">Tutti</button>
          <button class="btn ghost small" type="button" data-cm-scegli="nessuno">Nessuno</button>
          <button class="btn ghost small" type="button" data-cm-scegli="compagno">Compagni e Maestri</button>
          <button class="btn ghost small" type="button" data-cm-scegli="maestro">Solo Maestri</button>
          <input type="search" id="cm-cerca" placeholder="Cerca un Fratello…" style="max-width:220px">
        </div>
        <div class="cv-lista mt-8">${d.con.map((x) => `<label class="chk-riga cm-fr" data-nome="${esc((x.f.cognome + ' ' + x.f.nome).toLowerCase())}">
          <input type="checkbox" data-cm-id="${esc(x.f.id)}" checked>
          <span>${esc(x.f.cognome + ' ' + x.f.nome)} <span class="muted t-small">${esc(GR[x.f.grado] || 'grado non indicato')} · ${esc(x.e)}</span></span></label>`).join('')}</div>
        ${d.senza.length ? `<div class="hint mt-8">Senza e-mail valida: ${d.senza.map((x) => `<a href="#/fratelli/${esc(x.f.id)}">${esc(x.f.cognome + ' ' + x.f.nome)}</a>`).join(', ')}</div>` : ''}
      </details>
      <div class="f mt-8"><label for="cm-est">Altri destinatari <span class="muted t-small">(non Fratelli, facoltativo)</span></label>
        <textarea id="cm-est" rows="2" placeholder="Es. nome@esempio.it, Mario Bianchi &lt;mario@esempio.it&gt;" autocapitalize="off" spellcheck="false"></textarea>
        <div class="hint" id="cm-est-info"></div>
        <button class="btn ghost small mt-8" type="button" id="cm-solo-est" hidden>Invia solo a loro (togli i Fratelli)</button></div>
      <div id="cm-all" class="mt-8"></div>
      <label class="chk-riga mt-8"><input type="checkbox" id="cm-ricevuta" checked> Chiedi la ricevuta di lettura <span class="muted t-small">(le ricevute arrivano nella casella della Loggia)</span></label>
      <div class="actions mt-8" style="flex-wrap:wrap">
        <button class="btn ghost" type="button" id="cm-prova">Invia una prova a me</button>
        <button class="btn gold" type="button" id="cm-invia" ></button>
      </div>
      <div id="cm-esito" class="mt-8"></div>`;

    const all = L.scriviPosta.allegati($('#cm-all', f), { id: 'cm-file', maxMB: MAX_MB });
    const ogg = () => $('#cm-ogg', f).value.trim();
    const txt = () => $('#cm-txt', f).value;
    const esito = (html, cls) => { $('#cm-esito', f).innerHTML = `<div class="${cls || 'muted'}">${html}</div>`; };
    const aggiorna = () => {
      $('#cm-dest-n', f).textContent = scelti.size;
      const e = leggiEsterni($('#cm-est', f).value);
      $('#cm-invia', f).textContent = scelti.size || e.ok.length ? 'Invia a ' + chi(scelti.size, e.ok.length) : 'Scegli almeno un destinatario';
      $('#cm-invia', f).disabled = !scelti.size && !e.ok.length;
      $('#cm-solo-est', f).hidden = !e.ok.length || !scelti.size;
      $('#cm-est-info', f).innerHTML = (e.ko.length ? `<span style="color:var(--bad)">Da correggere: ${esc(e.ko.join(', '))}</span>` : 'Separa gli indirizzi con una virgola.') + ' Ognuno riceve un’e-mail separata e non vede gli altri indirizzi.';
      // il testo iniziale, se non è stato toccato, segue i destinatari: niente formule fraterne a chi non è Fratello
      const ta = $('#cm-txt', f);
      if (ta.value === FRATELLI || ta.value === NEUTRO) { const n = e.ok.length ? NEUTRO : FRATELLI; if (ta.value !== n) ta.value = n; }
      f.querySelectorAll('[data-cm-id]').forEach((c) => { c.checked = scelti.has(c.dataset.cmId); });
    };
    f.querySelectorAll('[data-cm-id]').forEach((c) => c.addEventListener('change', () => {
      if (c.checked) scelti.add(c.dataset.cmId); else scelti.delete(c.dataset.cmId);
      aggiorna();
    }));
    f.querySelectorAll('[data-cm-scegli]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.cmScegli;
      scelti.clear();
      d.con.forEach((x) => { if (k === 'tutti' || (k !== 'nessuno' && ammesso(x.f, k))) scelti.add(x.f.id); });
      aggiorna();
    }));
    $('#cm-cerca', f).addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      f.querySelectorAll('.cm-fr').forEach((r) => { r.hidden = !!q && !r.dataset.nome.includes(q); });
    });
    $('#cm-est', f).addEventListener('input', aggiorna);
    $('#cm-solo-est', f).addEventListener('click', () => { scelti.clear(); aggiorna(); });
    aggiorna();
    const controlla = () => {
      if (!ogg()) { toast('Scrivi l’oggetto della comunicazione', 'bad'); $('#cm-ogg', f).focus(); return false; }
      if (!txt().trim()) { toast('Scrivi il testo della comunicazione', 'bad'); return false; }
      if (all.troppo()) { toast('Allegati troppo pesanti: il massimo è ' + MAX_MB + ' MB in totale', 'bad'); return false; }
      return true;
    };

    $('#cm-prova', f).addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (!controlla()) return;
      b.disabled = true; esito('Invio della prova in corso…');
      try { const r = await L.posta.chiama({ azione: 'prova', comunicazione: true, oggetto: ogg(), testo: txt(), allegati: await all.leggi(), ricevuta: $('#cm-ricevuta', f).checked }); esito('Prova inviata a ' + esc(r.a) + ': controlla la posta (anche nello spam).', 'notice ok-esito'); }
      catch (err) { esito(esc(err.message), 'notice'); }
      b.disabled = false;
    });
    $('#cm-invia', f).addEventListener('click', async (e) => {
      const b = e.currentTarget;   // va letto prima dell'attesa della conferma
      if (!controlla()) return;
      const est = leggiEsterni($('#cm-est', f).value);
      if (est.ko.length) { toast('Correggi gli altri destinatari: ' + est.ko.join(', '), 'bad'); $('#cm-est', f).focus(); return; }
      if (est.ok.length > MAX_ESTERNI) { toast('Al massimo ' + MAX_ESTERNI + ' altri destinatari per ogni invio', 'bad'); return; }
      if (!(await window.LemmiDialogo.chiedi('Inviare «' + ogg() + '» a ' + chi(scelti.size, est.ok.length) + (est.ok.length ? ' (' + est.ok.map((x) => x.email).join(', ') + ')' : '') + ' dalla casella della Loggia?\n' + (all.nomi().length ? 'Allegati: ' + all.nomi().join(', ') + '. ' : '') + 'L’invio non si può annullare.', { ok: 'Invia' }))) return;
      b.disabled = true; esito('Invio in corso, attendi qualche secondo…');
      try {
        const r = await L.posta.chiama({ azione: 'invia', comunicazione: true, oggetto: ogg(), testo: txt(), fratelli: Array.from(scelti), esterni: est.ok, allegati: await all.leggi(), ricevuta: $('#cm-ricevuta', f).checked });
        if (r.falliti && r.falliti.length) esito(`Inviata a ${quanti(r.inviati, 'destinatario', 'destinatari')}. <b>Non recapitata a ${r.falliti.length}</b>: ${esc(r.falliti.join(', '))}. ${esc(r.errore || '')}`, 'notice');
        else { esito('Comunicazione inviata a ' + quanti(r.inviati, 'destinatario', 'destinatari') + '.', 'notice ok-esito'); toast('Comunicazione inviata', 'ok'); $('#cm-ogg', f).value = ''; $('#cm-est', f).value = ''; all.svuota(); }
        disegnaStorico($('#cm-storico', v), await storico());
      } catch (err) { esito(esc(err.message), 'notice'); }
      aggiorna();
    });
  };
})();
