/* Lemmi - Comunicazioni ai Fratelli (v0.89.0, script 64)
 * E-mail libere, senza passare dal Calendario: oggetto e testo, Fratelli da spuntare (stessa lista delle convocazioni),
 * prova a sé stessi, invio dall'app con la casella della Loggia (funzione «invia-convocazione», sigillo in fondo),
 * ricevuta di lettura facoltativa e storico con i nomi dei Fratelli raggiunti.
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

  async function storico() {
    try {
      return chk(await state.sb.from('invii_convocazione').select('*').eq('tipo', 'comunicazione').order('inviato_il', { ascending: false }).limit(100));
    } catch (e) { return null; }   // script 64 non ancora eseguito
  }

  function disegnaStorico(el, righe) {
    if (righe === null) { el.innerHTML = '<div class="notice">Lo storico non è attivo: esegui lo script SQL 64 in Supabase.</div>'; return; }
    if (!righe.length) { el.innerHTML = '<div class="muted">Nessuna comunicazione inviata finora.</div>'; return; }
    el.innerHTML = `<ul class="cm-storico">${righe.map((r) => {
      const nomi = Array.isArray(r.elenco) ? r.elenco : [];
      const ko = nomi.filter((x) => x.esito === 'non_recapitata');
      const ric = r.ricevuta && r.canale === 'email_app' ? ` data-ric-invio="${esc(r.id)}"` : '';
      return `<li class="card"><details class="cv-reg"${ric}><summary><b>${esc(r.oggetto || '(senza oggetto)')}</b>${ric ? ' <span class="ric-conta" data-ric-conta></span>' : ''}
          <div class="muted t-small">${dataOra(r.inviato_il)} · ${esc(r.inviato_da_nome || '')} · ${r.destinatari || 0} Fratelli${r.non_recapitati ? ` · <span style="color:var(--bad)">${r.non_recapitati} non recapitati</span>` : ''}${r.ricevuta ? ' · ricevuta di lettura richiesta' : ''}</div></summary>
        ${r.testo ? `<div class="cm-testo mt-8">${esc(r.testo)}</div>` : ''}
        ${ko.length ? `<div class="notice mt-8"><b>Non recapitata a:</b> ${ko.map((x) => esc(x.nome + ' (' + x.email + ')')).join(', ')}</div>` : ''}
        ${nomi.length ? `<p class="mt-8 m-b6"><b>Inviata a</b></p><ol class="cv-reg-lista">${nomi.map((x) => `<li class="${x.esito === 'non_recapitata' ? 'ko' : ''}" data-email="${esc(String(x.email || '').toLowerCase())}">${esc(x.nome)} <span class="muted t-small">${esc(x.email)}${x.esito === 'non_recapitata' ? ' · non recapitata' : ''}</span></li>`).join('')}</ol>` : ''}
      </details></li>`;
    }).join('')}</ul>`;
    if (L.ricevute) L.ricevute.decora(el);
  }

  L.viste.comunicazioni = async function (v) {
    if (!L.posta || !L.posta.puo()) { v.innerHTML = '<div class="notice">Sezione riservata ad amministratore, Venerabile e Segretario.</div>'; return; }
    v.innerHTML = `<div class="page-head"><div><h1>Comunicazioni</h1><p>E-mail ai Fratelli dalla casella della Loggia, con il sigillo in fondo · le convocazioni delle tornate si inviano dal Calendario</p></div></div>
      <div class="card" id="cm-form">${L.attesa('Preparo i destinatari')}</div>
      <h2 class="mt-14">Comunicazioni inviate</h2>
      <div id="cm-storico" class="mt-8">${L.attesa()}</div>`;

    let d, righe, firma;
    try { [d, righe, firma] = await Promise.all([L.posta.destinatari(), storico(), L.posta.firmaSegretario()]); }
    catch (e) { $('#cm-form', v).innerHTML = `<div class="notice">${esc(messaggioErrore(e))}</div>`; return; }
    disegnaStorico($('#cm-storico', v), righe);

    const scelti = new Set(d.con.map((x) => x.f.id));
    const f = $('#cm-form', v);
    f.innerHTML = `
      <div class="form-grid">
        <div class="f s12"><label for="cm-ogg">Oggetto</label><input id="cm-ogg" placeholder="Es. Auguri di Buon Natale"></div>
        <div class="f s12"><label for="cm-txt">Testo</label><textarea id="cm-txt" rows="12">${esc('Carissimi Fratelli,\n\n\n\nVi giunga forte il TFA mio e del nostro Maestro Venerabile.\n' + firma)}</textarea></div>
      </div>
      <details class="card mt-8" id="cm-dest">
        <summary><b>Destinatari</b>: <span id="cm-dest-n">${scelti.size}</span> di ${d.con.length} Fratelli con e-mail${d.senza.length ? ` <span class="muted">· ${d.senza.length} senza e-mail valida</span>` : ''}</summary>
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
      <label class="chk-riga mt-8"><input type="checkbox" id="cm-ricevuta" checked> Chiedi la ricevuta di lettura <span class="muted t-small">(le ricevute arrivano nella casella della Loggia)</span></label>
      <div class="actions mt-8" style="flex-wrap:wrap">
        <button class="btn ghost" type="button" id="cm-prova">Invia una prova a me</button>
        <button class="btn gold" type="button" id="cm-invia" ${scelti.size ? '' : 'disabled'}>Invia ai Fratelli scelti (${scelti.size})</button>
      </div>
      <div id="cm-esito" class="mt-8"></div>`;

    const ogg = () => $('#cm-ogg', f).value.trim();
    const txt = () => $('#cm-txt', f).value;
    const esito = (html, cls) => { $('#cm-esito', f).innerHTML = `<div class="${cls || 'muted'}">${html}</div>`; };
    const aggiorna = () => {
      $('#cm-dest-n', f).textContent = scelti.size;
      $('#cm-invia', f).textContent = 'Invia ai Fratelli scelti (' + scelti.size + ')';
      $('#cm-invia', f).disabled = !scelti.size;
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
    const controlla = () => {
      if (!ogg()) { toast('Scrivi l’oggetto della comunicazione', 'bad'); $('#cm-ogg', f).focus(); return false; }
      if (!txt().trim()) { toast('Scrivi il testo della comunicazione', 'bad'); return false; }
      return true;
    };

    $('#cm-prova', f).addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (!controlla()) return;
      b.disabled = true; esito('Invio della prova in corso…');
      try { const r = await L.posta.chiama({ azione: 'prova', oggetto: ogg(), testo: txt(), ricevuta: $('#cm-ricevuta', f).checked }); esito('Prova inviata a ' + esc(r.a) + ': controlla la posta (anche nello spam).', 'notice ok-esito'); }
      catch (err) { esito(esc(err.message), 'notice'); }
      b.disabled = false;
    });
    $('#cm-invia', f).addEventListener('click', async (e) => {
      const b = e.currentTarget;   // va letto prima dell'attesa della conferma
      if (!controlla()) return;
      if (!(await window.LemmiDialogo.chiedi('Inviare «' + ogg() + '» a ' + scelti.size + ' Fratelli dalla casella della Loggia?\nL’invio non si può annullare.', { ok: 'Invia' }))) return;
      b.disabled = true; esito('Invio in corso, attendi qualche secondo…');
      try {
        const r = await L.posta.chiama({ azione: 'invia', comunicazione: true, oggetto: ogg(), testo: txt(), fratelli: Array.from(scelti), ricevuta: $('#cm-ricevuta', f).checked });
        if (r.falliti && r.falliti.length) esito(`Inviata a ${r.inviati} Fratelli. <b>Non recapitata a ${r.falliti.length}</b>: ${esc(r.falliti.join(', '))}. ${esc(r.errore || '')}`, 'notice');
        else { esito('Comunicazione inviata a ' + r.inviati + ' Fratelli.', 'notice ok-esito'); toast('Comunicazione inviata', 'ok'); $('#cm-ogg', f).value = ''; }
        disegnaStorico($('#cm-storico', v), await storico());
      } catch (err) { esito(esc(err.message), 'notice'); }
      b.disabled = !scelti.size;
    });
  };
})();
