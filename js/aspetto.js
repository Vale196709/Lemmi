/* Lemmi - aspetto comune (v0.92.0)
 * - L.attesa(testo): sagome grigie animate al posto di «Caricamento…» dentro le sezioni.
 * - L.azioneVuoto(selettore, etichetta): pulsante nei messaggi «ancora vuoto» che preme il pulsante della pagina
 *   (es. «Nuova tavola»), così si comincia da dove si guarda.
 * - Stampe uniformi: intestazione con sigillo, nome della Loggia, titolo e data in cima a ogni stampa della pagina,
 *   numeri di pagina in fondo (css, sezione 15); L.stampaTesta(titolo) e L.stampaCss() per le stampe in finestra
 *   a parte (situazione economica, liberatoria, relazione annuale). */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { esc } = L;

  L.attesa = function (testo) {
    const t = testo || 'Caricamento';
    return `<div class="sk-wrap sk-mini" aria-busy="true" role="status" aria-label="${esc(t)}…">
      <div class="sk sk-l"></div><div class="sk sk-l"></div><div class="sk sk-l short"></div><span class="sr-only">${esc(t)}…</span></div>`;
  };

  L.azioneVuoto = function (selettore, etichetta) {
    return `<div class="vuoto-az"><button class="btn gold small" type="button" data-clic="${esc(selettore)}">${esc(etichetta)}</button></div>`;
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-clic]');
    if (!b) return;
    const t = document.querySelector(b.dataset.clic);
    if (t && t !== b) { e.preventDefault(); t.click(); }
  });

  /* ---------- stampe ---------- */
  const SIGILLO = new URL('icons/sigillo-loggia.png', document.baseURI).href;
  const nomeLoggia = () => {
    const lg = (L.state && L.state.loggia) || {};
    return 'R∴L∴ ' + (lg.nome ? lg.nome + (lg.numero ? ' n. ' + lg.numero : '') : 'Adriano Lemmi n. 812') + ' · Oriente di ' + (lg.oriente || 'Roma');
  };
  const oggiIt = () => new Date().toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });

  // intestazione per le stampe in una finestra a parte
  L.stampaTesta = function (titolo) {
    return `<header class="st-testa"><img src="${esc(SIGILLO)}" alt="" width="46" height="46"><div><b>${esc(nomeLoggia())}</b>
      <span>${esc(titolo || '')}${titolo ? ' · ' : ''}stampato il ${oggiIt()}</span></div></header>`;
  };
  L.stampaCss = function () {
    return `.st-testa{display:flex;align-items:center;gap:12px;border-bottom:2px solid #c9a24b;padding:0 0 8px;margin:0 0 16px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
      .st-testa img{width:46px;height:46px;object-fit:contain}.st-testa b{display:block;color:#0f1b3d;font-size:11pt;letter-spacing:.02em}
      .st-testa span{display:block;color:#5f6b87;font-size:9pt}
      @page{margin:16mm 14mm 18mm;@bottom-left{content:"${nomeLoggia().replace(/"/g, '')} · documento riservato";font:8pt system-ui,sans-serif;color:#5f6b87}
        @bottom-right{content:"Pagina " counter(page) " di " counter(pages);font:8pt system-ui,sans-serif;color:#5f6b87}}`;
  };

  // stampa della pagina dell'app: intestazione vera (con sigillo e titolo della pagina) al posto della riga di testo
  window.addEventListener('beforeprint', () => {
    const main = document.getElementById('view');
    if (!main || main.querySelector(':scope > .st-testa')) return;
    const h1 = main.querySelector('.page-head h1, h1');
    main.insertAdjacentHTML('afterbegin', L.stampaTesta(h1 ? h1.textContent.trim() : ''));
    main.classList.add('con-testa');
  });
  window.addEventListener('afterprint', () => {
    const main = document.getElementById('view');
    if (!main) return;
    main.querySelectorAll(':scope > .st-testa').forEach((x) => x.remove());
    main.classList.remove('con-testa');
  });
})();
