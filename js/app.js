/* Lemmi - gestione di Loggia. Front-end statico + Supabase. */
(function () {
  'use strict';

  const cfg = window.LEMMI_CONFIG || {};
  const BUCKET = 'documenti-loggia';
  const MAX_FILE = 10 * 1024 * 1024;
  const RUOLI_ACCESSO = ['amministratore', 'venerabile', 'segretario', 'tesoriere', 'fratello'];
  const TUTTI = ['amministratore', 'venerabile', 'segretario', 'tesoriere'];
  const SOCI = ['amministratore', 'venerabile', 'segretario'];
  const CONFRATELLI = TUTTI.concat('fratello');   // il profilo Fratello vede solo la propria scheda, il calendario e il proprio accesso
  const ACCESSO_SEZ = { home: CONFRATELLI, libromatricola: SOCI, bussanti: SOCI, fratelli: SOCI, storia: SOCI, calendario: CONFRATELLI, biblioteca: CONFRATELLI, lavori: SOCI, elezioni: SOCI, piedilista: SOCI, pagamenti: ['amministratore', 'venerabile', 'tesoriere'], contogestione: ['amministratore', 'venerabile', 'tesoriere'], template: SOCI, procedure: SOCI, verbali: SOCI, loggia: CONFRATELLI, utenti: ['amministratore'], sistema: ['amministratore'], registro: ['amministratore'], cerca: SOCI, completa: SOCI, relazione: SOCI, archivio: SOCI, tornata: SOCI, rinnovi: SOCI, diario: SOCI, comunicazioni: SOCI, posta: SOCI, privacy: CONFRATELLI };
  const ETICHETTA_RUOLO = { amministratore: 'Amministratore', venerabile: 'Maestro Venerabile', segretario: 'Segretario', tesoriere: 'Tesoriere', fratello: 'Fratello' };

  const TIPI_DOMANDA = {
    iniziazione: 'Iniziazione',
    riammissione: 'Riammissione',
    cancellazione_pena: 'Riammissione (cancellazione pena)',
    regolarizzazione: 'Regolarizzazione',
    affiliazione_estero: 'Affiliazione dall’estero',
  };

  const DOCUMENTI = [
    { tipo: 'certificato_penale', nome: 'Certificato penale generale (casellario giudiziale)', obbl: true },
    { tipo: 'carichi_pendenti', nome: 'Certificato carichi pendenti – Procura di residenza', obbl: true },
    { tipo: 'carichi_pendenti_oriente', nome: 'Carichi pendenti – Procura dell’Oriente (se diverso dalla residenza)', obbl: false },
    { tipo: 'curriculum', nome: 'Curriculum vitae', obbl: true },
    { tipo: 'foto', nome: 'Fotografie formato tessera', obbl: true },
    { tipo: 'modulo_a1', nome: 'Modello A/1 firmato (scansione)', obbl: false },
    { tipo: 'modulo_c1', nome: 'Modello C/1 firmato (scansione)', obbl: false },
    { tipo: 'altro', nome: 'Altri documenti', obbl: false },
  ];

  const state = { sb: null, user: null, profilo: null, loggia: null, fratelli: null, templates: {} };

  /* ---------- utilità ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtData = (iso) => {
    if (!iso) return '—';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : esc(iso);
  };
  const isoToIt = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  };
  // gg/mm/aaaa -> aaaa-mm-gg ; vuoto -> null ; non valida -> 'ERR'
  const itToIso = (txt) => {
    const t = String(txt || '').trim();
    if (!t) return null;
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
    if (!m) return 'ERR';
    const g = +m[1], me = +m[2], a = +m[3];
    const d = new Date(Date.UTC(a, me - 1, g));
    if (d.getUTCFullYear() !== a || d.getUTCMonth() !== me - 1 || d.getUTCDate() !== g || a < 1900 || a > 2200) return 'ERR';
    return m[3] + '-' + m[2] + '-' + m[1];
  };
  // data di oggi secondo l'ora italiana (non UTC: tra mezzanotte e l'1-2 di notte l'UTC dà ancora "ieri")
  const isoLocale = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const oggi = () => isoLocale(new Date());

  // Librerie pesanti caricate solo quando servono (Excel ~860 KB, PDF ~500 KB): l'app si apre prima, soprattutto sul telefono.
  const LIBRERIE = { xlsx: ['vendor/xlsx.full.min.js', 'XLSX'], pdflib: ['vendor/pdf-lib.min.js', 'PDFLib'], zip: ['vendor/zip-no-worker.min.js', 'zip'] };
  const libInCarico = {};
  function libreria(nome) {
    const [src, glob] = LIBRERIE[nome];
    if (window[glob]) return Promise.resolve(window[glob]);
    if (!libInCarico[nome]) {
      libInCarico[nome] = new Promise((ok, ko) => {
        const sc = document.createElement('script');
        sc.src = src;
        sc.onload = () => (window[glob] ? ok(window[glob]) : ko(new Error('Libreria ' + nome + ' non disponibile.')));
        sc.onerror = () => { delete libInCarico[nome]; sc.remove(); ko(new Error('Impossibile caricare la libreria ' + (nome === 'xlsx' ? 'Excel' : nome === 'zip' ? 'ZIP' : 'PDF') + ': controlla la connessione e riprova.')); };
        document.head.appendChild(sc);
      });
    }
    return libInCarico[nome];
  }
  const canEdit = () => ['amministratore', 'segretario'].includes(state.profilo && state.profilo.ruolo);
  const isAdmin = () => state.profilo && state.profilo.ruolo === 'amministratore';
  const chk = (res) => { if (res.error) throw res.error; return res.data; };
  const nomeFile = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80);

  const IC = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7"/><path d="M18 14.7c2.3.6 4 2.2 4 5.3"/></svg>',
    lavori: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    elezioni: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="12" width="16" height="8" rx="1.5"/><path d="M8 12V6l8-3v9M10 8h4"/></svg>',
    lista: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3h0a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5h0a1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9v0a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg>',
    building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V5l8-3 8 3v16"/><path d="M9 21v-5h6v5M9 9h.01M15 9h.01M9 13h.01M15 13h.01"/></svg>',
    libro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    posta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 14h6M9 17h4"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>',
    storia: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 21V5M9 7h6M9 11h6"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
    euro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 6.5a6.5 6.5 0 100 11"/><path d="M4 10.5h9M4 13.5h9"/></svg>',
    procedure: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="4.5" rx="1"/><rect x="3" y="16.5" width="6" height="4.5" rx="1"/><rect x="15" y="16.5" width="6" height="4.5" rx="1"/><path d="M12 7.5V12M6 16.5V12h12v4.5"/></svg>',
    template: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M3.5 9h17M9 9v11.5"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
    diario: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6"/></svg>',
    chiave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2 20 3M16 7l3 3M14 9l2 2"/></svg>',
    inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 01-2 2H4a2 2 0 01-2-2v-6z"/></svg>',
  };

  function toast(msg, tipo) {
    const el = document.createElement('div');
    el.className = 'toast ' + (tipo || '');
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), tipo === 'bad' ? 7000 : 3800);
  }

  /* ---------- eliminazione con «Annulla» ----------
   * Al posto della conferma: l'elemento sparisce subito, l'avviso resta qualche secondo con «Annulla»;
   * solo allo scadere l'eliminazione viene davvero eseguita sul database. Se si chiude l'app prima, non si elimina nulla. */
  const SECONDI_ANNULLA = 7;
  async function eliminaConAnnulla(opz) {
    // opz: { domanda, messaggio, esegui: async () => {}, el: elemento da nascondere (facoltativo), dopo: () => {} (facoltativo) }
    // prima di ogni eliminazione si chiede sempre conferma; dopo resta qualche secondo per «Annulla»
    if (!(await window.LemmiDialogo.chiedi((opz.domanda || 'Confermi l’eliminazione?') + '\nDopo la conferma hai ancora qualche secondo per annullare.', { elimina: true }))) return false;
    const el = opz.el || null;
    if (el) el.classList.add('in-eliminazione');
    const t = document.createElement('div');
    t.className = 'toast undo';
    t.setAttribute('role', 'status');
    t.innerHTML = `<span>${esc(opz.messaggio || 'Elemento eliminato')}</span><button type="button" class="undo-b">Annulla</button><i class="undo-bar" style="animation-duration:${SECONDI_ANNULLA}s"></i>`;
    $('#toasts').appendChild(t);
    let annullato = false;
    const timer = setTimeout(async () => {
      t.remove();
      if (annullato) return;
      try {
        await opz.esegui();
        if (el) el.remove();
        if (opz.dopo) opz.dopo(); else route();
      } catch (e) {
        if (el) el.classList.remove('in-eliminazione');
        toast('Eliminazione non riuscita: ' + messaggioErrore(e), 'bad');
      }
    }, SECONDI_ANNULLA * 1000);
    $('.undo-b', t).addEventListener('click', () => {
      annullato = true; clearTimeout(timer); t.remove();
      if (el) el.classList.remove('in-eliminazione');
      toast('Eliminazione annullata', 'ok');
    });
  }

  /* ---------- colori di stato: gli stessi in tutta l'app (verde in regola, ambra in scadenza, rosso scaduto) ---------- */
  const COLORE_STATO = {
    ok: ['pagato', 'in regola', 'attivo', 'svolta', 'presentato', 'riconciliato', 'conclusa', 'partecipa', 'incassato'],
    warn: ['parziale', 'in scadenza', 'in attesa', 'in sonno', 'in_sonno', 'in preparazione', 'in_preparazione', 'da riconciliare', 'da_riconciliare', 'in ritardo', 'da incassare'],
    bad: ['scaduto', 'con scaduti', 'annullata', 'annullato', 'non partecipa'],
    info: ['da pagare', 'convocata', 'consegnato', 'trasferito', 'in corso', 'in_corso'],
    gray: ['esente', 'oriente eterno', 'oriente_eterno', 'programmata', 'assegnato', 'archiviato', 'ignorato', 'senza risposta'],
  };
  const ETICHETTA_STATO = { attivo: 'Attivo', in_sonno: 'In sonno', oriente_eterno: 'Oriente Eterno', trasferito: 'Trasferito' };
  function coloreStato(s) {
    const k = String(s || '').toLowerCase().trim();
    return Object.keys(COLORE_STATO).find((c) => COLORE_STATO[c].includes(k)) || 'gray';
  }
  const etichettaStato = (s) => ETICHETTA_STATO[s] || (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1).replace(/_/g, ' ') : '—');
  // Etichetta del grado con un colore fisso per ciascun grado (azzurro Apprendista, viola Compagno, oro Maestro)
  const badgeGrado = (g) => {
    const t = String(g || '').trim();
    if (!t) return '—';
    const k = /^app/i.test(t) ? 'apprendista' : /^comp/i.test(t) ? 'compagno' : /^mae/i.test(t) ? 'maestro' : 'altro';
    return `<span class="badge g-${k}">${esc(t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())}</span>`;
  };
  const badgeStato = (s, etichetta) => (s ? `<span class="badge st ${coloreStato(s)}">${esc(etichetta || etichettaStato(s))}</span>` : '—');
  // stato di una quota con l'avviso «In scadenza» (da pagare entro 30 giorni)
  function statoQuota(r) {
    if (!r || r.stato !== 'Da pagare' || !r.data_scadenza) return r ? r.stato : '';
    const giorni = (new Date(r.data_scadenza + 'T00:00:00') - new Date(oggi() + 'T00:00:00')) / 86400000;
    return giorni <= 30 ? 'In scadenza' : 'Da pagare';
  }

  /* ---------- tabelle a schede sul telefono ----------
   * Ogni cella riceve il titolo della sua colonna (data-label): sotto i 640 px le righe diventano schede
   * senza scorrimento orizzontale. Vale per le tabelle con intestazione e almeno 3 colonne. */
  function schedeTabelle(root) {
    $$('table:not([data-nocard])', root || document).forEach((t) => {
      const th = $$('thead th', t);
      if (th.length < 3) return;
      const titoli = th.map((h) => (h.textContent || '').replace(/[▲▼]/g, '').trim());
      // colonna che fa da titolo della scheda: quella segnata con data-card-title, altrimenti la prima
      const iTit = Math.max(0, th.findIndex((h) => h.hasAttribute('data-card-title')));
      t.classList.add('tcard');
      $$('tbody tr, tfoot tr', t).forEach((tr) => {
        let i = 0;
        Array.from(tr.children).forEach((td) => {
          const span = Number(td.getAttribute('colspan') || 1);
          if (!td.hasAttribute('data-label')) td.setAttribute('data-label', span > 1 ? '' : (titoli[i] || ''));
          td.classList.toggle('cc-t', span === 1 && i === iTit && tr.parentElement.tagName === 'TBODY');
          td.classList.toggle('cc-vuota', span === 1 && i !== iTit && !td.querySelector('input,select,button,a') && /^[—–-]?$/.test((td.textContent || '').trim()));
          i += span;
        });
      });
    });
  }
  let schedeProgrammate = false;
  const osservaTabelle = new MutationObserver(() => {
    if (schedeProgrammate) return;
    schedeProgrammate = true;
    requestAnimationFrame(() => { schedeProgrammate = false; schedeTabelle(document.body); });
  });

  /* icone della linea del tempo del Fratello: 0 iniziazione, 1 grado, 2 carica, 3 bussante, 4 tavola, 5 uscita */
  const S = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC_TL = [
    S('<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3.2"/>'),
    S('<path d="M4 20h4v-4h4v-4h4V8h4"/>'),
    S('<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>'),
    S('<path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M15 12H3"/>'),
    S('<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
    S('<path d="M12 21s-7-4.4-7-10a7 7 0 0114 0c0 5.6-7 10-7 10z"/><circle cx="12" cy="11" r="2.5"/>'),
  ];
  const ETIC_TL = ['Iniziazione', 'Grado', 'Carica', 'Bussante', 'Tavola', 'Uscita'];
  // una voce della linea del tempo: { tipo, etichetta, titolo, dettaglio }, azione = HTML del pulsante a destra
  const vocetl = (x, azione) => `<div class="tl-item t${x.tipo}"><div class="tl-dot" title="${ETIC_TL[x.tipo] || ''}">${IC_TL[x.tipo] || IC_TL[1]}</div><div class="tl-anno">${esc(x.etichetta)}</div>
    <div class="tl-body"><span class="tl-tag">${ETIC_TL[x.tipo] || ''}</span><b>${esc(x.titolo)}</b>${x.dettaglio ? `<div class="hint">${esc(x.dettaglio)}</div>` : ''}</div>
    <div class="act">${azione || ''}</div></div>`;

  // sagome grigie mentre la pagina carica (al posto della sola rotellina)
  const SAGOMA = `<div class="sk-wrap" aria-busy="true" aria-label="Caricamento in corso">
    <div class="sk sk-t"></div><div class="sk sk-s"></div>
    <div class="sk-row"><div class="sk sk-c"></div><div class="sk sk-c"></div><div class="sk sk-c"></div></div>
    <div class="sk sk-b"></div><div class="sk sk-l"></div><div class="sk sk-l"></div><div class="sk sk-l short"></div></div>`;

  function messaggioErrore(e) {
    const m = (e && (e.message || e.error_description)) || String(e);
    if (/row-level security|permission denied/i.test(m)) return 'Non hai i permessi per questa operazione.';
    if (/Invalid login/i.test(m)) return 'E-mail o password non corrette.';
    if (/violates foreign key/i.test(m)) return 'Operazione non consentita: ci sono dati collegati (per esempio versamenti).';
    if (/duplicate key/i.test(m)) return 'Esiste già un elemento uguale (stessa voce, Fratello, anno e rata).';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Connessione non riuscita. Controlla la rete e l’indirizzo di Supabase in js/config.js.';
    return m;
  }

  /* ---------- avvio ---------- */
  async function init() {
    window.addEventListener('hashchange', () => { if (state.user && state.profilo) route(); });
    const url = cfg.SUPABASE_URL || '';
    if (!url || url.includes('XXXX') || !cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY.startsWith('INCOLLA')) return renderSetup();
    const recupero = /type=recovery/.test(location.hash);
    const erroreLink = /error_description=/.test(location.hash);
    state.sb = window.supabase.createClient(url, cfg.SUPABASE_ANON_KEY);
    state.sb.auth.onAuthStateChange((ev) => {
      if (ev === 'PASSWORD_RECOVERY') { state.recupero = true; renderNuovaPassword(); }
      if (ev === 'SIGNED_OUT') { state.user = null; state.profilo = null; state.fratelli = null; renderLogin(); }
    });
    const { data } = await state.sb.auth.getSession();
    if (recupero) {
      state.recupero = true;
      if (data && data.session) renderNuovaPassword(); else renderLogin('Il link di recupero non è valido o è scaduto: richiedine uno nuovo.');
      return;
    }
    if (erroreLink) {
      history.replaceState(null, '', location.pathname + location.search);
      renderLogin('Il link non è valido o è scaduto: richiedi un nuovo link di recupero.');
      return;
    }
    if (data && data.session) await avvia(data.session.user); else renderLogin();
  }

  // errore dovuto alla mancanza di rete (non a un problema dei dati)
  const senzaRete = (e) => !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network/i.test(String((e && (e.message || e)) || ''));
  const CACHE_AVVIO = 'lemmi.avvio';

  async function avvia(user) {
    state.user = user;
    // apertura veloce: se questo telefono/computer ha già il profilo dell'ultima volta, la pagina compare subito
    // e intanto profilo e dati della Loggia si rileggono (in parallelo); se sono cambiati, la pagina si ridisegna.
    let c = null; try { c = JSON.parse(localStorage.getItem(CACHE_AVVIO) || 'null'); } catch (x) { c = null; }
    // la liberatoria (js/liberatoria.js) va accettata prima di entrare: l'apertura veloce vale solo se è già accettata qui
    const giaAperta = !!(c && c.u === user.id && c.p && RUOLI_ACCESSO.includes(c.p.ruolo)) && (!API.liberatoria || API.liberatoria.inCache(user.id));
    if (giaAperta) { state.profilo = c.p; state.loggia = c.l || {}; renderShell(); route(); }
    else $('#app').innerHTML = '<div class="loading"><span class="spin"></span></div>';
    try {
      const [rp, rl] = await Promise.all([
        state.sb.from('profili').select('ruolo,nome_visualizzato').eq('user_id', user.id).maybeSingle(),
        state.sb.from('loggia').select('*').limit(1).maybeSingle(),
      ]);
      if (rp.error) throw rp.error;
      const p = rp.data;
      if (!p || !RUOLI_ACCESSO.includes(p.ruolo)) { try { localStorage.removeItem(CACHE_AVVIO); } catch (x) { /* facoltativo */ } return renderNegato(p); }
      const loggia = rl.data || {};
      const cambiato = !giaAperta || JSON.stringify(p) !== JSON.stringify(c.p) || JSON.stringify(loggia) !== JSON.stringify(c.l || {});
      state.profilo = p; state.loggia = loggia;
      try { localStorage.setItem(CACHE_AVVIO, JSON.stringify({ u: user.id, p, l: loggia })); } catch (e) { /* facoltativo */ }
      if (API.liberatoria && !(await API.liberatoria.controlla(user.id))) {   // primo accesso o nuova versione del testo
        API.liberatoria.mostra(() => { renderShell(); route(); });
        return;
      }
      if (cambiato) { renderShell(); route(); }
      if (API.codaVerbali) API.codaVerbali.invia();   // verbali salvati in tornata senza rete
    } catch (e) {
      // senza rete: si resta (o si entra) con il profilo dell'ultima volta (i dati si leggono di nuovo appena torna la connessione)
      if (senzaRete(e) && giaAperta) {
        toast('Sei senza rete: alcune pagine non si caricano. Il foglio presenze dei verbali funziona comunque.', 'bad');
        return;
      }
      renderLogin(messaggioErrore(e));
    }
  }

  /* ---------- schermate di servizio ---------- */
  function logoSvg() {
    return '<svg viewBox="0 0 64 64" width="26" height="26"><path d="M22 14v32h22" fill="none" stroke="#c9a24b" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  function renderSetup() {
    $('#app').innerHTML = `<div class="login"><div class="login-card">
      <div class="logo-mark">${logoSvg()}</div><h1>Configurazione mancante</h1>
      <p>Apri il file <b>js/config.js</b> e inserisci l’indirizzo del progetto Supabase e la chiave <i>anon public</i>.</p>
      <div class="notice">Supabase → <b>Project Settings → API</b>: copia <code>Project URL</code> e <code>anon public</code>.</div>
    </div></div>`;
  }

  function renderLogin(errore) {
    $('#app').innerHTML = `<div class="login"><div class="login-card">
      <div class="logo-mark">${logoSvg()}</div>
      <h1>Lemmi</h1><p>Gestione di Loggia · accesso riservato</p>
      <form id="f-login" autocomplete="on">
        <div class="f"><label for="em">E-mail</label><input id="em" name="email" type="email" required autocomplete="username" autofocus></div>
        <div class="f"><label for="pw">Password</label><input id="pw" name="password" type="password" required autocomplete="current-password"></div>
        <div class="err" id="login-err">${esc(errore || '')}</div>
        <button class="btn gold" type="submit">Accedi</button>
        <a href="javascript:void(0)" id="l-forgot" style="text-align:center;font-size:.88rem">Password dimenticata?</a>
      </form></div></div>`;
    $('#l-forgot').addEventListener('click', () => renderRecupero());
    $('#f-login').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = $('button', ev.target); btn.disabled = true;
      const f = ev.target.elements;
      const { data, error } = await state.sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
      btn.disabled = false;
      if (error) { $('#login-err').textContent = messaggioErrore(error); return; }
      await avvia(data.user);
    });
  }

  function renderRecupero(messaggio, ok) {
    $('#app').innerHTML = `<div class="login"><div class="login-card">
      <div class="logo-mark">${logoSvg()}</div><h1>Recupero password</h1><p>Ti invieremo un’e-mail con il link per sceglierne una nuova</p>
      <form id="f-rec"><div class="f"><label for="rc-em">E-mail</label><input id="rc-em" name="email" type="email" required autocomplete="username" autofocus></div>
        <div class="${ok ? 'notice' : 'err'}" id="rc-msg">${esc(messaggio || '')}</div>
        <button class="btn gold" type="submit">Invia il link</button>
        <a href="javascript:void(0)" id="rc-back" style="text-align:center;font-size:.88rem">Torna all’accesso</a></form></div></div>`;
    $('#rc-back').addEventListener('click', () => renderLogin());
    $('#f-rec').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = $('button', ev.target); btn.disabled = true;
      const email = ev.target.elements.email.value.trim();
      const { error } = await state.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      btn.disabled = false;
      if (error) { const m = $('#rc-msg'); m.className = 'err'; m.textContent = messaggioErrore(error); return; }
      renderRecupero('Se l’indirizzo è registrato, riceverai a breve un’e-mail con il link. Controlla anche la cartella dello spam.', true);
    });
  }

  function renderNuovaPassword(errore) {
    $('#app').innerHTML = `<div class="login"><div class="login-card">
      <div class="logo-mark">${logoSvg()}</div><h1>Nuova password</h1><p>Scegli la nuova password di accesso</p>
      <form id="f-np"><div class="f"><label for="np1">Nuova password (almeno 8 caratteri)</label><input id="np1" name="p1" type="password" required autocomplete="new-password" autofocus></div>
        <div class="f"><label for="np2">Ripeti la password</label><input id="np2" name="p2" type="password" required autocomplete="new-password"></div>
        <div class="err" id="np-err">${esc(errore || '')}</div>
        <button class="btn gold" type="submit">Salva la password</button></form></div></div>`;
    $('#f-np').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target.elements; const err = $('#np-err');
      if (f.p1.value.length < 8) { err.textContent = 'La password deve avere almeno 8 caratteri.'; return; }
      if (f.p1.value !== f.p2.value) { err.textContent = 'Le due password non coincidono.'; return; }
      const btn = $('button', ev.target); btn.disabled = true;
      const { data, error } = await state.sb.auth.updateUser({ password: f.p1.value });
      btn.disabled = false;
      if (error) { err.textContent = messaggioErrore(error); return; }
      state.recupero = false;
      history.replaceState(null, '', location.pathname + location.search);
      toast('Password aggiornata', 'ok');
      await avvia(data.user);
    });
  }

  function renderNegato(p) {
    $('#app').innerHTML = `<div class="login"><div class="login-card">
      <div class="logo-mark">${logoSvg()}</div><h1>Accesso non abilitato</h1>
      <p>${p ? 'Il ruolo “' + esc(ETICHETTA_RUOLO[p.ruolo] || p.ruolo) + '” non ha accesso a questa sezione.' : 'Il tuo utente non ha ancora un ruolo assegnato. Chiedi all’amministratore di abilitarti.'}</p>
      <button class="btn ghost" id="b-out">Esci</button></div></div>`;
    $('#b-out').onclick = () => state.sb.auth.signOut();
  }

  // Struttura del menu laterale. Le voci con "sub" sono gruppi: se hanno "sez" la voce principale
  // è una pagina (Fratelli), altrimenti è solo un contenitore che si apre e si chiude (Configurazione).
  const MENU = [
    { sez: 'home', href: '#/', t: 'Cruscotto', ic: IC.home },
    { sez: 'cerca', href: '#/cerca', t: 'Cerca', ic: IC.search },
    { gruppo: 'segreteria', t: 'Segreteria', ic: IC.diario, sub: [
      { sez: 'calendario', href: '#/calendario', t: 'Calendario', ic: IC.calendar },
      { sez: 'comunicazioni', href: '#/comunicazioni', t: 'Comunicazioni', ic: IC.posta },
      { sez: 'posta', href: '#/posta', t: 'Posta in arrivo', ic: IC.inbox },
      { sez: 'fratelli', href: '#/fratelli', t: 'Fratelli', ic: IC.users },
      { sez: 'bussanti', href: '#/bussanti', t: 'Bussanti', ic: IC.user },
      { sez: 'piedilista', href: '#/piedilista', t: 'Piè di lista', ic: IC.lista },
      { sez: 'storia', href: '#/storia', t: 'Storia', ic: IC.storia },
      { sez: 'libromatricola', href: '#/libromatricola', t: 'Libro Matricola', ic: IC.storia },
      { sez: 'verbali', href: '#/verbali', t: 'Verbali e presenze', ic: IC.lavori },
      { sez: 'elezioni', href: '#/elezioni', t: 'Elezioni cariche', ic: IC.elezioni },
      { sez: 'completa', href: '#/completa', t: 'Dati da completare', ic: IC.lista },
      { sez: 'diario', href: '#/diario', t: 'Diario della segreteria', ic: IC.diario },
      { sez: 'procedure', href: '#/procedure', t: 'Procedure', ic: IC.procedure },
      { sez: 'template', href: '#/template', t: 'Template', ic: IC.template },
      { sez: 'archivio', href: '#/archivio', t: 'Archivio cartaceo', ic: IC.inbox },
      { sez: 'rinnovi', href: '#/rinnovi', t: 'Caselle e rinnovi', ic: IC.chiave },
      { sez: 'relazione', href: '#/relazione', t: 'Relazione annuale', ic: IC.lavori },
    ] },
    { sez: 'pagamenti', href: '#/pagamenti', t: 'Tesoreria', ic: IC.euro, sub: [{ sez: 'contogestione', href: '#/contogestione', t: 'Conto gestione', ic: IC.lista }] },
    { sez: 'lavori', href: '#/lavori', t: 'Lavori e tavole', ic: IC.lavori },
    { sez: 'biblioteca', href: '#/biblioteca', t: 'Biblioteca', ic: IC.libro },
    { gruppo: 'config', t: 'Info di sistema', ic: IC.gear, sub: [{ sez: 'loggia', href: '#/loggia', t: 'Loggia', ic: IC.building }, { sez: 'utenti', href: '#/utenti', t: 'Utenti del sistema', ic: IC.shield }, { sez: 'sistema', href: '#/sistema', t: 'Stato del sistema', ic: IC.gear }, { sez: 'registro', href: '#/registro', t: 'Registro attività', ic: IC.lavori }, { sez: 'privacy', href: '#/privacy', t: 'Privacy e consensi', ic: IC.shield }] },
  ];

  // "Adriano Lemmi" + numero → "Adriano Lemmi n. 812" (senza duplicare se il numero è già nel nome).
  function nomeLoggia(def) {
    const n = (state.loggia.nome || '').trim(), num = (state.loggia.numero || '').toString().trim();
    if (!n) return def;
    return num && !n.includes(num) ? `${n} n. ${num}` : n;
  }

  function menuHtml(p) {
    const puo = (sez) => ACCESSO_SEZ[sez].includes(p.ruolo);
    const titolo = (x) => (p.ruolo === 'fratello' && x.sez === 'home' ? 'La mia scheda' : p.ruolo === 'fratello' && x.sez === 'loggia' ? 'Il mio accesso' : x.t);
    const link = (x, cls) => `<a href="${x.href}" data-nav="${x.sez}"${cls ? ` class="${cls}"` : ''}>${x.ic}${x.corto ? `<span class="lungo">${esc(titolo(x))}</span><span class="corto">${esc(x.corto)}</span>` : `<span>${esc(titolo(x))}</span>`}</a>`;
    return MENU.map((x) => {
      if (!x.sub) return puo(x.sez) ? link(x) : '';
      const subs = x.sub.filter((s) => puo(s.sez));
      const conPagina = !!x.sez;
      const testa = conPagina
        ? (puo(x.sez) ? `<div class="nav-top">${link(x)}<button type="button" class="nav-tog" aria-expanded="false" aria-label="Apri o chiudi le sottovoci di ${esc(x.t)}"></button></div>` : '')
        : (subs.length ? `<button type="button" class="nav-head" aria-expanded="false">${x.ic}<span>${esc(p.ruolo === 'fratello' && x.gruppo === 'config' ? 'Account' : x.t)}</span></button>` : '');
      if (!testa && !subs.length) return '';
      return `<div class="nav-group chiudibile" data-grp="${esc(x.sez || x.gruppo)}">${testa}<div class="nav-sub">${subs.map((s) => link(s, 'sub')).join('')}</div></div>`;
    }).join('');
  }

  /* ---------- tema: automatico (segue il dispositivo), chiaro o scuro ---------- */
  const TEMI = [['auto', 'Automatico', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" fill="currentColor"/></svg>'], ['chiaro', 'Chiaro', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'], ['scuro', 'Scuro', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg>']];
  const temaAttuale = () => { try { return localStorage.getItem('lemmi.tema') || 'auto'; } catch (e) { return 'auto'; } };
  function applicaTema(t) {
    try { if (t === 'auto') localStorage.removeItem('lemmi.tema'); else localStorage.setItem('lemmi.tema', t); } catch (e) { /* solo per questa sessione */ }
    if (t === 'auto') delete document.documentElement.dataset.tema; else document.documentElement.dataset.tema = t;
    $$('.tema-sw button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tema === t ? 'true' : 'false'));
  }
  /* ---------- dimensione del testo: normale, grande, molto grande ---------- */
  const TESTI = [['m', 'Testo normale', '.85rem'], ['g', 'Testo grande', '1.05rem'], ['xg', 'Testo molto grande', '1.3rem']];
  const testoAttuale = () => { try { return localStorage.getItem('lemmi.testo') || 'm'; } catch (e) { return 'm'; } };
  function applicaTesto(t) {
    try { if (t === 'm') localStorage.removeItem('lemmi.testo'); else localStorage.setItem('lemmi.testo', t); } catch (e) { /* solo per questa sessione */ }
    if (t === 'm') delete document.documentElement.dataset.testo; else document.documentElement.dataset.testo = t;
    $$('.testo-sw button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.testo === t ? 'true' : 'false'));
  }
  function testoHtml() {
    const t = testoAttuale();
    return `<div class="testo-sw" role="group" aria-label="Dimensione del testo">${TESTI.map(([k, n, fs]) =>
      `<button type="button" data-testo="${k}" aria-pressed="${k === t}" title="${n}" aria-label="${n}" style="font-size:${fs}">A</button>`).join('')}</div>`;
  }
  function temaHtml() {
    const t = temaAttuale();
    return `<div class="tema-sw" role="group" aria-label="Tema dei colori">${TEMI.map(([k, n, ic]) =>
      `<button type="button" data-tema="${k}" aria-pressed="${k === t}" title="Tema: ${n}"><span class="t-ic" aria-hidden="true">${ic}</span><span class="t-txt">${n}</span></button>`).join('')}</div>`;
  }

  const IC_PREF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>';
  // Versione dell'app (da js/versione.js), in fondo al menu laterale
  function versioneHtml() {
    const v = window.LEMMI_VERSIONE;
    if (!v) return '';
    const d = v.data ? v.data.split('-').reverse().join('/') : '';
    return `<small class="ver">Versione ${esc(v.numero)}${d ? ' · aggiornata il ' + esc(d) : ''}</small>`;
  }

  function renderShell() {
    const p = state.profilo;
    $('#app').innerHTML = `<div class="shell">
      <aside class="side">
        <div class="brand"><div class="logo-mark">${logoSvg()}</div><div><b>Lemmi</b><small>${esc(nomeLoggia('Gestione di Loggia'))}</small></div></div>
        <nav class="nav">${menuHtml(p)}</nav>
        <div class="who"><div class="who-riga"><div class="who-nome"><b>${esc(p.nome_visualizzato || state.user.email)}</b><span>${esc(ETICHETTA_RUOLO[p.ruolo] || p.ruolo)}</span></div>
            <button class="btn ghost small b-logout" type="button">Esci</button>
            <button class="who-tog" type="button" aria-expanded="false" aria-controls="who-pannello" title="Tema, dimensione del testo e versione" aria-label="Tema, dimensione del testo e versione">${IC_PREF}</button></div>
          <div class="who-pannello" id="who-pannello" hidden>${temaHtml()}${testoHtml()}</div>${versioneHtml()}</div>
      </aside>
      <main id="view" data-stampa="${esc(nomeLoggia('Gestione di Loggia') + (state.loggia.oriente ? ' · Oriente di ' + state.loggia.oriente : ''))}"></main></div>
      <div class="altro-velo" hidden></div>
      <div class="altro-sheet" id="altro-sheet" role="dialog" aria-label="Altre sezioni" hidden><div class="altro-grid"></div>
        <div class="altro-account"><div class="who-nome"><b>${esc(p.nome_visualizzato || state.user.email)}</b><span>${esc(ETICHETTA_RUOLO[p.ruolo] || p.ruolo)}</span></div>
          ${temaHtml()}${testoHtml()}<button class="btn ghost b-logout" type="button">Esci</button>${versioneHtml()}</div></div>`;
    osservaTabelle.disconnect();
    osservaTabelle.observe(document.body, { childList: true, subtree: true });
    $$('.b-logout').forEach((b) => { b.onclick = () => state.sb.auth.signOut(); });
    // pannello delle preferenze nel menu laterale (chiuso di solito, così le voci del menu restano visibili)
    const tog = $('.who-tog');
    if (tog) {
      try { if (localStorage.getItem('lemmi.pref') === '1') { $('#who-pannello').hidden = false; tog.setAttribute('aria-expanded', 'true'); } } catch (e) { /* nessuna memoria */ }
      tog.addEventListener('click', () => {
        const pan = $('#who-pannello'), apri = pan.hidden;
        pan.hidden = !apri; tog.setAttribute('aria-expanded', apri ? 'true' : 'false');
        try { localStorage.setItem('lemmi.pref', apri ? '1' : '0'); } catch (e) { /* nessuna memoria */ }
      });
    }
    $$('.tema-sw button').forEach((b) => b.addEventListener('click', () => applicaTema(b.dataset.tema)));
    $$('.testo-sw button').forEach((b) => b.addEventListener('click', () => applicaTesto(b.dataset.testo)));
    $$('.nav-head, .nav-tog').forEach((b) => b.addEventListener('click', () => {
      const g = b.closest('.nav-group');
      const aperto = g.classList.toggle('open');
      b.setAttribute('aria-expanded', aperto ? 'true' : 'false');
    }));
    preparaBarraTelefono();
  }

  /* ---------- telefono: barra di navigazione in basso (4 voci principali + «Altro») ---------- */
  const IC_ALTRO = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
  function chiudiAltro() {
    const f = $('#altro-sheet'), v = $('.altro-velo'), b = $('.nav-altro');
    if (f) f.hidden = true; if (v) v.hidden = true; if (b) b.setAttribute('aria-expanded', 'false');
  }
  function preparaBarraTelefono() {
    const nav = $('.side .nav'), foglio = $('#altro-sheet');
    if (!nav || !foglio) return;
    // le quattro voci più usate che questo profilo può vedere (altre sezioni vanno in «Altro»)
    const PRIOR = ['home', 'calendario', 'fratelli', 'pagamenti', 'cerca'];
    const prim = PRIOR.filter((s) => nav.querySelector(`a[data-nav="${s}"]`)).slice(0, 4);
    nav.querySelectorAll('a[data-nav]').forEach((a) => a.classList.toggle('prim', prim.includes(a.dataset.nav)));
    const altre = [...nav.querySelectorAll('a[data-nav]')].filter((a) => !prim.includes(a.dataset.nav));
    $('.altro-grid', foglio).innerHTML = altre.map((a) => `<a href="${esc(a.getAttribute('href'))}" data-nav="${esc(a.dataset.nav)}">${a.querySelector('svg') ? a.querySelector('svg').outerHTML : ''}<span>${a.querySelector('span').innerHTML}</span></a>`).join('');
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'nav-altro'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'altro-sheet');
    btn.innerHTML = IC_ALTRO + '<span>Altro</span>';
    nav.appendChild(btn);
    btn.addEventListener('click', () => {
      const apri = foglio.hidden;
      foglio.hidden = !apri; $('.altro-velo').hidden = !apri; btn.setAttribute('aria-expanded', apri ? 'true' : 'false');
    });
    $('.altro-velo').addEventListener('click', chiudiAltro);
    foglio.addEventListener('click', (e) => { if (e.target.closest('a')) chiudiAltro(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') chiudiAltro(); });
  }

  /* ---------- router ---------- */
  // Una sola pagina alla volta: se si cambia scheda mentre un'altra sta caricando,
  // vale solo l'ultima richiesta (evita errori e sovrapposizioni).
  let ultimaRichiesta = 0;
  let codaRoute = Promise.resolve();
  function route() {
    const mia = ++ultimaRichiesta;
    codaRoute = codaRoute.then(() => eseguiRoute(mia));
    return codaRoute;
  }

  async function eseguiRoute(mia) {
    if (mia !== ultimaRichiesta) return;
    const parti = (location.hash.replace(/^#\/?/, '') || '').split('/');
    const sez = parti[0] || 'home';
    $$('.nav a, .altro-grid a').forEach((a) => a.classList.toggle('active', a.dataset.nav === sez));
    const bAltro = $('.nav-altro');
    if (bAltro) bAltro.classList.toggle('active', !!$(`.altro-grid a[data-nav="${sez}"]`));
    chiudiAltro();
    $$('.nav-group.chiudibile').forEach((g) => {
      if (g.querySelector('a.active')) { g.classList.add('open'); const h = $('.nav-head, .nav-tog', g); if (h) h.setAttribute('aria-expanded', 'true'); }
    });
    if (sez === 'home' && !ACCESSO_SEZ.home.includes(state.profilo.ruolo)) { location.hash = '#/pagamenti'; return; }
    const v = $('#view');
    if (ACCESSO_SEZ[sez] && !ACCESSO_SEZ[sez].includes(state.profilo.ruolo)) {
      v.innerHTML = '<div class="notice bad">Il tuo ruolo non ha accesso a questa sezione.</div>'; return;
    }
    v.innerHTML = SAGOMA;
    window.scrollTo(0, 0);
    try {
      if (API.viste[sez]) await API.viste[sez](v, parti);
      else if (sez === 'home') await vistaCruscotto(v);
      else if (sez === 'bussanti' && parti[1] === 'nuovo') await vistaForm(v, null);
      else if (sez === 'bussanti' && parti[1] && parti[2] === 'modifica') await vistaForm(v, parti[1]);
      else if (sez === 'bussanti' && parti[1]) await vistaDettaglio(v, parti[1]);
      else if (sez === 'bussanti') await vistaBussanti(v);
      else if (sez === 'loggia') await vistaLoggia(v);
      else v.innerHTML = '<div class="card empty">Pagina non trovata.</div>';
    } catch (e) {
      v.innerHTML = `<div class="notice bad"><b>Si è verificato un errore.</b><br>${esc(messaggioErrore(e))}</div>`;
    }
  }

  async function caricaFratelli() {
    if (!state.fratelli) state.fratelli = chk(await state.sb.from('fratelli').select('id,cognome,nome').order('cognome'));
    return state.fratelli;
  }

  /* ---------- cruscotto ---------- */
  async function vistaCruscotto(v) {
    if (state.profilo.ruolo === 'fratello') { await API.vistaFratello(v); return; }   // area personale del Fratello
    const anticipi = avviaAnticipi();   // i dati dei riquadri aggiuntivi partono subito, insieme a quelli qui sotto
    if (!SOCI.includes(state.profilo.ruolo)) {   // il Tesoriere vede solo la parte economica
      v.innerHTML = `<div class="page-head"><div><h1>Cruscotto</h1><p>${esc(nomeLoggia('La tua Loggia'))}${state.loggia.oriente ? ' · Oriente di ' + esc(state.loggia.oriente) : ''}</p></div></div>`;
      await estraCruscotto(v, anticipi);
      return;
    }
    const [bus, fr] = await Promise.all([
      state.sb.from('bussanti').select('id,cognome,nome,tipo_domanda,data_prima_votazione,data_seconda_votazione').order('cognome'),
      state.sb.from('fratelli').select('stato'),
    ]);
    const bussanti = chk(bus), fratelli = chk(fr);
    const perStato = {};
    fratelli.forEach((f) => { const s = f.stato || 'n/d'; perStato[s] = (perStato[s] || 0) + 1; });
    const attivi = perStato.attivo || 0;   // il numero in evidenza conta solo i Fratelli attivi
    const eventi = [];
    bussanti.forEach((b) => {
      if (b.data_prima_votazione && b.data_prima_votazione >= oggi()) eventi.push({ d: b.data_prima_votazione, t: 'Prima votazione', b });
      if (b.tipo_domanda === 'iniziazione' && b.data_seconda_votazione && b.data_seconda_votazione >= oggi()) eventi.push({ d: b.data_seconda_votazione, t: 'Seconda votazione', b });
    });
    eventi.sort((a, b) => a.d.localeCompare(b.d));
    v.innerHTML = `
      <div class="page-head"><div><h1>Cruscotto</h1><p>${esc(nomeLoggia('La tua Loggia'))}${state.loggia.oriente ? ' · Oriente di ' + esc(state.loggia.oriente) : ''}</p></div></div>
      <div class="cr-strip">
        <div class="cr-kpis">
          <div class="cr-kpi drillable" data-drill="fratelli" data-k="attivo" role="button" tabindex="0" title="Clicca per l’elenco dei Fratelli attivi"><b>${attivi}</b><span>Fratelli attivi</span></div>
          <div class="cr-kpi drillable" data-drill="bussanti" role="button" tabindex="0" title="Clicca per l’elenco"><b>${bussanti.length}</b><span>Bussanti</span></div>
          <div class="cr-kpi drillable" data-drill="votazioni" role="button" tabindex="0" title="Clicca per l’elenco"><b>${eventi.length}</b><span>Votazioni in programma</span></div>
        </div>
        <div class="cr-stati" aria-label="Fratelli per stato">${Object.entries(perStato).map(([st, n]) => `<span class="chip drillable" data-drill="fratelli" data-k="${esc(st)}" role="button" tabindex="0" title="Clicca per l’elenco">${esc(etichettaStato(st))} <b>${n}</b></span>`).join('')}</div>
        ${canEdit() ? `<a class="btn gold small" href="#/bussanti/nuovo">${IC.plus} Nuovo bussante</a>` : ''}
      </div>
      <div class="grid cr-seg" id="seg-cr">
        <div class="card compact"><h2>Prossime votazioni${eventi.length > 3 ? ` <small>${eventi.length} in totale</small>` : ''}</h2>
          ${eventi.length ? `<div class="table-wrap"><table><tbody>${eventi.slice(0, 3).map((e) => `
            <tr class="click" data-go="#/bussanti/${esc(e.b.id)}"><td><b>${fmtData(e.d)}</b></td><td>${esc(e.t)}</td><td>${esc(e.b.cognome)} ${esc(e.b.nome)}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="empty">Nessuna votazione in programma.</div>'}
        </div>
      </div>`;
    collegaRighe(v);
    await estraCruscotto(v, anticipi);
  }

  // riquadri aggiuntivi del Cruscotto (es. vista economica): un errore qui non deve rompere la pagina
  // Ogni riquadro può avere fn.carica(): i dati di tutti si chiedono subito e insieme, poi i riquadri si disegnano
  // nell'ordine di sempre (prima ognuno aspettava il precedente).
  function avviaAnticipi() {
    return (API.cruscottoExtra || []).map((fn) => {
      if (typeof fn.carica !== 'function') return null;
      try { const p = fn.carica(); return p ? Promise.resolve(p).catch((e) => ({ __errore: e })) : null; } catch (e) { return null; }
    });
  }
  async function estraCruscotto(v, anticipi) {
    const lista = API.cruscottoExtra || [];
    anticipi = anticipi || avviaAnticipi();
    for (let i = 0; i < lista.length; i++) { try { await lista[i](v, anticipi[i]); } catch (e) { /* facoltativo */ } }
    collegaRighe(v);
  }
  // usato dai riquadri del Cruscotto: i dati già chiesti in anticipo, oppure li chiede ora
  async function datiAnticipati(anticipo, carica) {
    const r = anticipo ? await anticipo : await carica();
    if (r && r.__errore) throw r.__errore;
    return r;
  }

  function collegaRighe(root) {
    $$('[data-go]', root).forEach((r) => r.addEventListener('click', () => { location.hash = r.dataset.go; }));
  }

  /* ---------- elenco bussanti ---------- */
  async function vistaBussanti(v) {
    const lista = chk(await state.sb.from('bussanti').select('id,cognome,nome,tipo_domanda,data_domanda,data_prima_votazione,data_seconda_votazione').order('cognome').order('nome'));
    v.innerHTML = `
      <div class="page-head"><div><h1>Bussanti</h1><p>Domande di iniziazione, riammissione e regolarizzazione</p></div>
        <div class="right actions">${canEdit() ? `<a class="btn gold" href="#/bussanti/nuovo">${IC.plus} Nuovo bussante</a>` : ''}</div></div>
      <div class="actions mb-14"><div class="searchbar">${IC.search}<input id="q" type="search" placeholder="Cerca per cognome o nome…"></div>
        <span class="muted" id="conta"></span></div>
      <div class="table-wrap"><table><thead><tr><th>Nominativo</th><th>Domanda</th><th>Presentata il</th><th>1ª votazione</th><th>2ª votazione</th></tr></thead>
      <tbody id="righe"></tbody></table></div>`;
    const disegna = () => {
      const q = $('#q').value.trim().toLowerCase();
      const f = lista.filter((b) => (b.cognome + ' ' + b.nome).toLowerCase().includes(q));
      $('#conta').textContent = f.length + (f.length === 1 ? ' pratica' : ' pratiche');
      $('#righe').innerHTML = f.length ? f.map((b) => `
        <tr class="click" data-go="#/bussanti/${esc(b.id)}"><td><b>${esc(b.cognome)} ${esc(b.nome)}</b></td>
        <td><span class="badge gold">${esc(TIPI_DOMANDA[b.tipo_domanda] || b.tipo_domanda)}</span></td>
        <td>${fmtData(b.data_domanda)}</td><td>${fmtData(b.data_prima_votazione)}</td>
        <td>${b.tipo_domanda === 'iniziazione' ? fmtData(b.data_seconda_votazione) : '—'}</td></tr>`).join('')
        : `<tr><td colspan="5"><div class="empty">${IC.inbox}<div>${lista.length ? 'Nessun risultato.' : 'Ancora nessun bussante inserito.' + (canEdit() ? '<div><a class="btn gold small" href="#/bussanti/nuovo">Nuovo bussante</a></div>' : '')}</div></div></td></tr>`;
      collegaRighe($('#righe'));
    };
    $('#q').addEventListener('input', disegna);
    disegna();
  }

  /* ---------- modulo bussante ---------- */
  const campo = (nome, label, val, o) => {
    o = o || {};
    const data = o.type === 'date';
    return `<div class="f ${o.cls || 's4'}"><label for="x-${nome}">${label}${o.req ? ' <span class="req">*</span>' : ''}</label>
      <input id="x-${nome}" name="${nome}" type="${data ? 'text' : (o.type || 'text')}" value="${esc(data ? isoToIt(val) : val)}"
        ${o.req ? 'data-req="1"' : ''} ${data ? 'data-date="1" inputmode="numeric" maxlength="10" placeholder="gg/mm/aaaa" autocomplete="off"' : ''}
        ${o.max ? 'maxlength="' + o.max + '"' : ''} ${o.ph ? 'placeholder="' + esc(o.ph) + '"' : ''} ${o.up ? 'style="text-transform:uppercase"' : ''}></div>`;
  };

  function dividiVia(ind) { return window.LemmiPDF.dividiVia(ind); }

  async function vistaForm(v, id) {
    if (!canEdit()) { v.innerHTML = '<div class="notice bad">Non hai i permessi per modificare i bussanti.</div>'; return; }
    const fratelli = await caricaFratelli();
    let b = { tipo_domanda: 'iniziazione', data_domanda: oggi(), provenienza: {}, referenti: [] };
    if (id) b = chk(await state.sb.from('bussanti').select('*').eq('id', id).single());
    const [via, civ] = dividiVia(b.indirizzo);
    const [dvia, dciv] = dividiVia(b.domicilio_indirizzo);
    const domVuoto = !b.domicilio_citta && !b.domicilio_indirizzo && !b.domicilio_cap;
    const pv = b.provenienza || {};
    const rif = [0, 1, 2].map((i) => (b.referenti && b.referenti[i]) || {});
    v.innerHTML = `
      <div class="crumb"><a href="#/bussanti">Bussanti</a> › ${id ? 'Modifica' : 'Nuovo'}</div>
      <div class="page-head"><h1>${id ? 'Modifica pratica' : 'Nuovo bussante'}</h1></div>
      <form id="f-b" novalidate><div class="card"><div class="form-grid">
        <div class="f hint" style="margin-bottom:-6px">I campi contrassegnati con <span class="req">*</span> sono obbligatori. Le date si scrivono nel formato gg/mm/aaaa.</div>
        <div class="section-title">Domanda</div>
        <div class="f s4"><label for="x-tipo_domanda">Tipo di domanda</label><select id="x-tipo_domanda" name="tipo_domanda">
          ${Object.entries(TIPI_DOMANDA).map(([k, t]) => `<option value="${k}" ${b.tipo_domanda === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        ${campo('data_domanda', 'Data della domanda', b.data_domanda, { type: 'date', cls: 's3', req: 1 })}
        <div class="f s5"><label for="x-presentatore_id">Fratello presentatore</label><select id="x-presentatore_id" name="presentatore_id">
          <option value="">— non indicato —</option>
          ${fratelli.map((f) => `<option value="${esc(f.id)}" ${b.presentatore_id === f.id ? 'selected' : ''}>${esc(f.cognome)} ${esc(f.nome)}</option>`).join('')}</select></div>

        <div class="section-title">Anagrafica</div>
        ${campo('cognome', 'Cognome', b.cognome, { req: 1, cls: 's4' })}
        ${campo('nome', 'Nome', b.nome, { req: 1, cls: 's4' })}
        ${campo('codice_fiscale', 'Codice fiscale', b.codice_fiscale, { max: 16, up: 1, cls: 's4', req: 1 })}
        ${campo('luogo_nascita', 'Luogo di nascita', b.luogo_nascita, { cls: 's5', req: 1 })}
        ${campo('provincia_nascita', 'Prov.', b.provincia_nascita, { max: 2, up: 1, cls: 's2', req: 1 })}
        ${campo('data_nascita', 'Data di nascita', b.data_nascita, { type: 'date', cls: 's5', req: 1 })}
        ${campo('cellulare', 'Telefono', b.cellulare, { type: 'tel', cls: 's4', req: 1 })}
        ${campo('email', 'E-mail', b.email, { type: 'email', cls: 's8', req: 1 })}
        ${campo('titolo_studio', 'Titolo di studio', b.titolo_studio, { cls: 's6', req: 1 })}
        ${campo('professione', 'Professione', b.professione, { cls: 's6', req: 1 })}

        <div class="section-title">Residenza</div>
        ${campo('via', 'Via / piazza', via, { cls: 's6', req: 1 })}
        ${campo('civ', 'N°', civ, { cls: 's2', req: 1 })}
        ${campo('cap', 'CAP', b.cap, { max: 5, cls: 's4', req: 1 })}
        ${campo('citta', 'Città', b.citta, { cls: 's8', req: 1 })}
        ${campo('provincia', 'Prov.', b.provincia, { max: 2, up: 1, cls: 's4', req: 1 })}

        <div class="section-title">Domicilio</div>
        <div class="f"><label class="check"><input type="checkbox" id="x-dom_same" name="dom_same" ${domVuoto ? 'checked' : ''}> Coincide con la residenza</label></div>
        <div id="blocco-dom" class="form-grid ${domVuoto ? 'hidden' : ''}" style="grid-column:span 12">
          ${campo('dvia', 'Domicilio: via / piazza', dvia, { cls: 's6', req: 1 })}
          ${campo('dciv', 'N°', dciv, { cls: 's2', req: 1 })}
          ${campo('dcap', 'CAP', b.domicilio_cap, { max: 5, cls: 's4', req: 1 })}
          ${campo('dcitta', 'Città', b.domicilio_citta, { cls: 's8', req: 1 })}
          ${campo('dprov', 'Prov.', b.domicilio_provincia, { max: 2, up: 1, cls: 's4', req: 1 })}
        </div>

        <div class="section-title">Competenza territoriale (C/1, pag. 2)</div>
        <div class="f s4"><label for="x-competenza_territoriale">Il bussante dichiara</label><select id="x-competenza_territoriale" name="competenza_territoriale">
          <option value="">— non indicato —</option>
          <option value="residenza" ${b.competenza_territoriale === 'residenza' ? 'selected' : ''}>Di avere la residenza in…</option>
          <option value="sede_lavoro" ${b.competenza_territoriale === 'sede_lavoro' ? 'selected' : ''}>Di avere la sede di lavoro in…</option></select></div>
        ${campo('competenza_luogo', 'Luogo (come scritto sul modulo)', b.competenza_luogo, { cls: 's8' })}

        <div id="blocco-prov" class="form-grid col-12">
          <div class="section-title col-12">Provenienza (solo per il C/1)</div>
          <div data-p="regolarizzazione" class="form-grid col-12">
            ${campo('p_obbedienza', 'Proveniente dall’Obbedienza', pv.obbedienza, { cls: 's6' })}
            ${campo('p_grado', 'Con il grado di', pv.grado, { cls: 's6' })}
          </div>
          <div data-p="cancellazione_pena" class="form-grid col-12">
            ${campo('p_espulso_sentenza_del', 'Espulso con sentenza del', pv.espulso_sentenza_del, { type: 'date', cls: 's4', req: 1 })}
            ${campo('p_espulso_definitiva_il', 'Definitiva il', pv.espulso_definitiva_il, { type: 'date', cls: 's4', req: 1 })}
            ${campo('p_grado_ricoperto', 'Ricopriva il grado di', pv.grado_ricoperto, { cls: 's4' })}
          </div>
          <div data-p="affiliazione_estero" class="form-grid col-12">
            ${campo('p_rl_nome', 'Proveniente dalla R∴L∴', pv.rl_nome, { cls: 's4' })}
            ${campo('p_rl_oriente', 'N. e Oriente', pv.rl_oriente, { cls: 's4' })}
            ${campo('p_gran_loggia', 'All’obbedienza della Gran Loggia', pv.gran_loggia, { cls: 's4' })}
            ${campo('p_grado_estero', 'Con il grado di', pv.grado_estero, { cls: 's4' })}
          </div>
        </div>

        <div class="section-title">Modello A/1 – persone che possono riferire</div>
        ${rif.map((r, i) => `${campo('ref_nome_' + (i + 1), (i + 1) + '° nominativo', r.nome, { cls: 's4' })}${campo('ref_ind_' + (i + 1), 'Indirizzo', r.indirizzo, { cls: 's8' })}`).join('')}
        <div class="f"><label for="x-note_dichiarazioni">Note sulle dichiarazioni (campo NOTE del modello)</label>
          <input id="x-note_dichiarazioni" name="note_dichiarazioni" value="${esc(b.note_dichiarazioni)}"></div>

        <div class="section-title">Date dell’iter</div>
        ${campo('data_presa_in_considerazione', 'Presa in considerazione', b.data_presa_in_considerazione, { type: 'date', cls: 's3' })}
        ${campo('data_comunicazione_collegio', 'Comunicata al Collegio', b.data_comunicazione_collegio, { type: 'date', cls: 's3' })}
        ${campo('data_prima_votazione', 'Prima votazione', b.data_prima_votazione, { type: 'date', cls: 's3', req: 1 })}
        <div id="wrap-seconda" class="f s3"><label for="x-data_seconda_votazione">Seconda votazione <span class="req">*</span></label>
          <input id="x-data_seconda_votazione" name="data_seconda_votazione" type="text" data-req="1" data-date="1" inputmode="numeric" maxlength="10" placeholder="gg/mm/aaaa" autocomplete="off" value="${esc(isoToIt(b.data_seconda_votazione))}"></div>
        <div class="f hint">Il C/1 va presentato indicando le date delle votazioni con almeno 60 giorni di margine (30 per le riammissioni).</div>
      </div></div>
      <div class="sticky-bar"><button class="btn gold" type="submit">Salva pratica</button>
        <a class="btn ghost" href="${id ? '#/bussanti/' + esc(id) : '#/bussanti'}">Annulla</a><span class="err" id="f-err"></span></div></form>`;

    const f = $('#f-b');
    if (window.LemmiLuoghi) window.LemmiLuoghi.collega(f, [{ comune: 'luogo_nascita', prov: 'provincia_nascita', estero: true }, { comune: 'citta', prov: 'provincia', cap: 'cap' }, { comune: 'dcitta', prov: 'dprov', cap: 'dcap' }]);
    const aggiorna = () => {
      const t = f.elements.tipo_domanda.value;
      $$('[data-p]', f).forEach((el) => el.classList.toggle('hidden', el.dataset.p !== t));
      $('#blocco-prov').classList.toggle('hidden', !['regolarizzazione', 'cancellazione_pena', 'affiliazione_estero'].includes(t));
      $('#wrap-seconda').classList.toggle('hidden', t !== 'iniziazione');
      $('#blocco-dom').classList.toggle('hidden', f.elements.dom_same.checked);
    };
    f.elements.tipo_domanda.addEventListener('change', aggiorna);
    f.elements.dom_same.addEventListener('change', aggiorna);
    aggiorna();

    mascheraDate(f);   // maschera gg/mm/aaaa: inserisce le barre mentre si scrive
    $$('input', f).forEach((inp) => inp.addEventListener('input', () => inp.classList.remove('invalid')));

    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const err = $('#f-err'); err.textContent = '';
      $$('.invalid', f).forEach((el) => el.classList.remove('invalid'));
      const visibile = (el) => !el.closest('.hidden');
      const nomeCampo = (el) => { const l = $('label[for="' + el.id + '"]', f); return l ? l.textContent.replace('*', '').trim() : el.name; };
      const segnala = (el, msg) => { el.classList.add('invalid'); err.textContent = msg; el.focus(); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); };

      const vuoti = $$('[data-req]', f).filter((el) => visibile(el) && !el.value.trim());
      if (vuoti.length) {
        vuoti.forEach((el) => el.classList.add('invalid'));
        return segnala(vuoti[0], vuoti.length === 1 ? 'Campo obbligatorio mancante: ' + nomeCampo(vuoti[0]) + '.' : 'Mancano ' + vuoti.length + ' campi obbligatori, a partire da: ' + nomeCampo(vuoti[0]) + '.');
      }
      const dateErrate = $$('[data-date]', f).filter((el) => visibile(el) && el.value.trim() && itToIso(el.value) === 'ERR');
      if (dateErrate.length) return segnala(dateErrate[0], 'Data non valida in “' + nomeCampo(dateErrate[0]) + '”: usa il formato gg/mm/aaaa (es. 14/03/1978).');

      const dati = leggiForm(f);
      const cfv = dati.codice_fiscale && window.CodiceFiscale ? window.CodiceFiscale.valida(dati.codice_fiscale) : { ok: true, errori: [] };
      const ctrl = [
        ['codice_fiscale', !cfv.ok, cfv.errori[0]],
        ['provincia_nascita', dati.provincia_nascita && !/^[A-Z]{2}$/.test(dati.provincia_nascita), 'La provincia di nascita va indicata con la sigla di 2 lettere (es. RM).'],
        ['provincia', dati.provincia && !/^[A-Z]{2}$/.test(dati.provincia), 'La provincia di residenza va indicata con la sigla di 2 lettere (es. RM).'],
        ['cap', dati.cap && !/^\d{5}$/.test(dati.cap), 'Il CAP deve essere di 5 cifre.'],
        ['email', dati.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dati.email), 'L’indirizzo e-mail non è valido.'],
        ['data_nascita', dati.data_nascita && dati.data_nascita >= oggi(), 'La data di nascita deve essere nel passato.'],
        ['data_seconda_votazione', dati.data_seconda_votazione && dati.data_prima_votazione && dati.data_seconda_votazione < dati.data_prima_votazione, 'La seconda votazione non può precedere la prima.'],
      ];
      if (!f.elements.dom_same.checked) {
        ctrl.push(['dprov', dati.domicilio_provincia && !/^[A-Z]{2}$/.test(dati.domicilio_provincia), 'La provincia del domicilio va indicata con la sigla di 2 lettere.']);
        ctrl.push(['dcap', dati.domicilio_cap && !/^\d{5}$/.test(dati.domicilio_cap), 'Il CAP del domicilio deve essere di 5 cifre.']);
      }
      const ko = ctrl.find((c) => c[1]);
      if (ko) return segnala(f.elements[ko[0]], ko[2]);
      const lv = window.LemmiLuoghi && window.LemmiLuoghi.verifica(f);
      if (lv) return segnala(lv.campo, lv.msg);
      const cd = window.LemmiDate ? window.LemmiDate.bussante(dati, oggi()) : { errori: [], avvisi: [] };
      if (cd.errori.length) return segnala(f.elements[cd.errori[0].campo] || f.elements.data_domanda, cd.errori[0].msg);
      const tel = window.LemmiControlli ? window.LemmiControlli.telefono(dati.cellulare) : {};
      if (tel.errore) return segnala(f.elements.cellulare, tel.errore);
      const avvisi = cd.avvisi.slice();
      if (tel.avviso) avvisi.push(tel.avviso);
      if (window.LemmiLuoghi) window.LemmiLuoghi.avvisi(f).forEach((a) => avvisi.push(a));
      if (dati.codice_fiscale && window.LemmiControlli) {
        const dop = await window.LemmiControlli.doppioni(state.sb, dati.codice_fiscale, id ? { tabella: 'bussanti', id } : null);
        if (dop.length) avvisi.push('Codice fiscale già presente in archivio: ' + dop.join('; ') + '.');
      }
      if (dati.codice_fiscale && window.CodiceFiscale) {
        const co = window.CodiceFiscale.controllaCoerenza(dati.codice_fiscale, { cognome: dati.cognome, nome: dati.nome, dataNascita: dati.data_nascita, codiceCatastale: window.LemmiLuoghi && window.LemmiLuoghi.catastale(f, 'luogo_nascita') });
        co.avvisi.forEach((a) => { if (!co.ok) avvisi.push('Codice fiscale: ' + a.charAt(0).toLowerCase() + a.slice(1)); });
      }
      if (avvisi.length && !(await window.LemmiDialogo.punti(avvisi))) return;
      const btn = $('button[type=submit]', f); btn.disabled = true;
      try {
        let rid = id;
        if (id) chk(await state.sb.from('bussanti').update(dati).eq('id', id));
        else rid = chk(await state.sb.from('bussanti').insert(dati).select('id').single()).id;
        toast('Pratica salvata', 'ok');
        location.hash = '#/bussanti/' + rid;
      } catch (e) { err.textContent = messaggioErrore(e); btn.disabled = false; }
    });
  }

  function leggiForm(f) {
    const val = (n) => (f.elements[n] ? String(f.elements[n].value).trim() : '');
    const nul = (n) => val(n) || null;
    const dt = (n) => { const r = itToIso(val(n)); return r === 'ERR' ? null : r; };
    const maius = (n) => (val(n) ? val(n).toUpperCase() : null);
    const indirizzo = (a, b) => { const x = val(a), y = val(b); return x ? (y ? x + ', ' + y : x) : null; };
    const tipo = val('tipo_domanda');
    const stessa = f.elements.dom_same.checked;
    let prov = {};
    if (tipo === 'regolarizzazione') prov = { obbedienza: val('p_obbedienza'), grado: val('p_grado') };
    if (tipo === 'cancellazione_pena') prov = { espulso_sentenza_del: dt('p_espulso_sentenza_del'), espulso_definitiva_il: dt('p_espulso_definitiva_il'), grado_ricoperto: val('p_grado_ricoperto') };
    if (tipo === 'affiliazione_estero') prov = { rl_nome: val('p_rl_nome'), rl_oriente: val('p_rl_oriente'), gran_loggia: val('p_gran_loggia'), grado_estero: val('p_grado_estero') };
    Object.keys(prov).forEach((k) => { if (!prov[k]) delete prov[k]; });
    return {
      tipo_domanda: tipo,
      data_domanda: dt('data_domanda'),
      presentatore_id: nul('presentatore_id'),
      cognome: val('cognome'), nome: val('nome'),
      codice_fiscale: maius('codice_fiscale'),
      luogo_nascita: nul('luogo_nascita'), provincia_nascita: maius('provincia_nascita'), data_nascita: dt('data_nascita'),
      cellulare: nul('cellulare'), email: nul('email'), titolo_studio: nul('titolo_studio'), professione: nul('professione'),
      indirizzo: indirizzo('via', 'civ'), cap: nul('cap'), citta: nul('citta'), provincia: maius('provincia'),
      domicilio_indirizzo: stessa ? null : indirizzo('dvia', 'dciv'), domicilio_cap: stessa ? null : nul('dcap'),
      domicilio_citta: stessa ? null : nul('dcitta'), domicilio_provincia: stessa ? null : maius('dprov'),
      competenza_territoriale: nul('competenza_territoriale'), competenza_luogo: nul('competenza_luogo'),
      note_dichiarazioni: nul('note_dichiarazioni'),
      referenti: [1, 2, 3].map((i) => ({ nome: val('ref_nome_' + i), indirizzo: val('ref_ind_' + i) })).filter((r) => r.nome || r.indirizzo),
      provenienza: prov,
      data_presa_in_considerazione: dt('data_presa_in_considerazione'),
      data_comunicazione_collegio: dt('data_comunicazione_collegio'),
      data_prima_votazione: dt('data_prima_votazione'),
      data_seconda_votazione: tipo === 'iniziazione' ? dt('data_seconda_votazione') : null,
    };
  }

  /* ---------- scheda bussante ---------- */
  async function vistaDettaglio(v, id) {
    const [bRes, dRes] = await Promise.all([
      state.sb.from('bussanti').select('*').eq('id', id).maybeSingle(),
      state.sb.from('documenti').select('*').eq('bussante_id', id).order('creato_il'),
    ]);
    const b = chk(bRes), docs = chk(dRes);
    if (!b) { v.innerHTML = '<div class="notice bad">Pratica non trovata.</div>'; return; }
    const fratelli = await caricaFratelli();
    const pres = fratelli.find((f) => f.id === b.presentatore_id);
    const completa = (cit, prov) => [cit, prov ? '(' + prov + ')' : ''].filter(Boolean).join(' ');
    const kv = (l, x) => `<div><span>${l}</span><b>${x ? esc(x) : '—'}</b></div>`;
    const mancanti = DOCUMENTI.filter((d) => d.obbl && !docs.some((x) => x.tipo === d.tipo)).length;

    v.innerHTML = `
      <div class="crumb"><a href="#/bussanti">Bussanti</a> › ${esc(b.cognome)} ${esc(b.nome)}</div>
      <div class="page-head"><div><h1>${esc(b.cognome)} ${esc(b.nome)}</h1>
        <p><span class="badge gold">${esc(TIPI_DOMANDA[b.tipo_domanda] || b.tipo_domanda)}</span>
        ${mancanti ? `<span class="badge warn">${mancanti} documenti obbligatori mancanti</span>` : '<span class="badge ok">Documenti completi</span>'}</p></div>
        <div class="right actions">${canEdit() ? `<a class="btn ghost" href="#/bussanti/${esc(id)}/modifica">Modifica</a>` : ''}
        ${isAdmin() ? '<button class="btn danger" id="b-del">Elimina</button>' : ''}</div></div>

      <div class="card gen"><h2>${IC.pdf} Moduli GOI precompilati</h2>
        <p>Genera i modelli ufficiali (ed. 2024) con i dati di questa scheda. Stampali e fai firmare a mano: la firma e la data restano in bianco.</p>
        ${!state.loggia.nome ? '<div class="notice">I dati della Loggia sono incompleti: compilali nella sezione <b>Loggia</b> per intestare correttamente i moduli.</div>' : ''}
        ${b.tipo_domanda === 'iniziazione' ? `<div class="actions">
          <button class="btn gold" data-gen="A1">${IC.pdf} Modello A/1</button>
          <button class="btn gold" data-gen="C1">${IC.pdf} Modello C/1</button>
          <button class="btn ghost" data-gen="ENTRAMBI">A/1 + C/1 in un unico PDF</button>
          <label class="check" style="margin-left:6px"><input type="checkbox" id="x-collegio"> Copia per il Collegio (A/1 senza pag. 5)</label>
        </div>` : `<div class="actions">
          <a class="btn gold" href="#/template/modulo/${b.tipo_domanda === 'regolarizzazione' ? 'AR' : 'A2'}/${esc(id)}">${IC.pdf} Modello ${b.tipo_domanda === 'regolarizzazione' ? 'A/R' : 'A/2'}</a>
          <button class="btn gold" data-gen="C1">${IC.pdf} Modello C/1</button>
          <label class="check" style="margin-left:6px"><input type="checkbox" id="x-collegio"> Copia per il Collegio</label>
        </div><p class="hint mt-8">Per questo tipo di domanda il modello è ${b.tipo_domanda === 'regolarizzazione' ? 'A/R (regolarizzazione)' : 'A/2 (riammissione / cancellazione della pena / affiliazione dall’estero)'}: si compila nella sezione Template, dove si aggiungono i dati che la scheda non contiene.</p>`}</div>

      <div class="card"><h2>Dati della pratica</h2><div class="kv">
        ${kv('Nato a', [b.luogo_nascita, b.provincia_nascita ? '(' + b.provincia_nascita + ')' : ''].filter(Boolean).join(' '))}
        ${kv('Data di nascita', b.data_nascita ? fmtData(b.data_nascita) : '')}
        ${kv('Codice fiscale', b.codice_fiscale)}
        ${kv('Residenza', [b.indirizzo, b.cap, completa(b.citta, b.provincia)].filter(Boolean).join(', '))}
        ${kv('Domicilio', b.domicilio_citta || b.domicilio_indirizzo ? [b.domicilio_indirizzo, b.domicilio_cap, completa(b.domicilio_citta, b.domicilio_provincia)].filter(Boolean).join(', ') : 'Come la residenza')}
        ${kv('Telefono', b.cellulare)}${kv('E-mail', b.email)}
        ${kv('Titolo di studio', b.titolo_studio)}${kv('Professione', b.professione)}
        ${kv('Presentatore', pres ? pres.cognome + ' ' + pres.nome : '')}
        ${kv('Domanda presentata il', b.data_domanda ? fmtData(b.data_domanda) : '')}
        ${kv('Prima votazione', b.data_prima_votazione ? fmtData(b.data_prima_votazione) : '')}
        ${b.tipo_domanda === 'iniziazione' ? kv('Seconda votazione', b.data_seconda_votazione ? fmtData(b.data_seconda_votazione) : '') : ''}
      </div></div>

      <div class="card"><h2>Documenti allegati <small>PDF, JPG o PNG · max 10 MB · archivio privato</small></h2>
        <div class="docs">${DOCUMENTI.map((d) => {
          const files = docs.filter((x) => x.tipo === d.tipo);
          const stato = files.length ? `<span class="badge ok">${files.length} caricat${files.length === 1 ? 'o' : 'i'}</span>` : d.obbl ? '<span class="badge warn">Mancante</span>' : '<span class="badge gray">Facoltativo</span>';
          return `<div class="doc"><div class="name">${esc(d.nome)}</div>${stato}
            ${canEdit() ? `<label class="btn ghost small" for="up-${d.tipo}">${IC.up} Carica</label><input type="file" id="up-${d.tipo}" data-up="${d.tipo}" accept="application/pdf,image/jpeg,image/png" multiple>` : ''}
            ${files.length ? `<div class="files">${files.map((x) => `<div class="file"><span class="fn" title="${esc(x.nome_file)}">${esc(x.nome_file)}</span>
              <span class="muted">${fmtData(x.creato_il)}</span>
              <button class="btn ghost small" data-open="${esc(x.percorso)}" data-nome="${esc(x.nome_file)}" data-mime="${esc(x.mime || '')}">Apri</button>
              ${isAdmin() ? `<button class="btn danger small" data-deldoc="${esc(x.id)}" data-path="${esc(x.percorso)}">Elimina</button>` : ''}</div>`).join('')}</div>` : ''}</div>`;
        }).join('')}</div></div>`;

    $$('[data-gen]', v).forEach((btn) => btn.addEventListener('click', () => generaPdf(b, pres, btn.dataset.gen, $('#x-collegio').checked, btn)));
    $$('[data-up]', v).forEach((inp) => inp.addEventListener('change', () => caricaFile(id, inp)));
    $$('[data-open]', v).forEach((btn) => btn.addEventListener('click', () => apriFile(btn.dataset.open, btn.dataset.nome, btn.dataset.mime)));
    $$('[data-deldoc]', v).forEach((btn) => btn.addEventListener('click', () => eliminaDoc(btn.dataset.deldoc, btn.dataset.path, id)));
    const del = $('#b-del');
    if (del) del.addEventListener('click', () => eliminaBussante(b, docs));
    for (const fn of (API.bussanteExtra || [])) { try { await fn(v, id, b); } catch (e) { /* facoltativo */ } }
  }

  /* ---------- documenti ---------- */
  async function caricaFile(bid, inp) {
    const tipo = inp.dataset.up;
    const files = Array.from(inp.files || []);
    if (!files.length) return;
    let ok = 0;
    for (const file of files) {
      let percorso = null;
      if (file.size > MAX_FILE) { toast(file.name + ': supera i 10 MB.', 'bad'); continue; }
      if (!/^(application\/pdf|image\/jpeg|image\/png)$/.test(file.type)) { toast(file.name + ': formato non consentito.', 'bad'); continue; }
      if (!(await window.LemmiDoppioni.controlla(state.sb, { tabella: 'documenti', colonna: 'nome_file', nome: file.name, data: 'creato_il', filtro: { bussante_id: bid }, inLista: files.slice(0, files.indexOf(file)).map((x) => x.name) }))) { toast(file.name + ': non caricato.', 'warn'); continue; }
      try {
        const pr = await window.Lemmi.zipFile.prepara(file);
        percorso = window.Lemmi.zipFile.suffisso(`bussanti/${bid}/${tipo}/${Date.now()}-${nomeFile(file.name)}`, pr.zippato);
        const up = await state.sb.storage.from(BUCKET).upload(percorso, pr.blob, { contentType: pr.tipo, upsert: false });
        if (up.error) throw up.error;
        const ins = await state.sb.from('documenti').insert({ bussante_id: bid, tipo, nome_file: file.name, percorso, mime: file.type, dimensione: file.size });
        if (ins.error) { await state.sb.storage.from(BUCKET).remove([percorso]); throw ins.error; }
        ok++;
      } catch (e) { toast(file.name + ': ' + messaggioErrore(e), 'bad'); }
    }
    if (ok) toast(ok === 1 ? 'Documento caricato' : ok + ' documenti caricati', 'ok');
    route();
  }

  async function apriFile(percorso, nome, mime) {
    const w = window.open('', '_blank');
    try { await window.Lemmi.zipFile.apri(BUCKET, percorso, nome, mime, w); }
    catch (e) { if (w) w.close(); toast(messaggioErrore(e), 'bad'); }
  }

  async function eliminaDoc(docId, percorso, bid) {
    if (!(await window.LemmiDialogo.chiedi('Eliminare definitivamente questo documento?', { elimina: true }))) return;
    try {
      const r1 = await state.sb.storage.from(BUCKET).remove([percorso]);
      if (r1.error) throw r1.error;
      chk(await state.sb.from('documenti').delete().eq('id', docId));
      toast('Documento eliminato', 'ok');
      route();
    } catch (e) { toast(messaggioErrore(e), 'bad'); }
  }

  async function eliminaBussante(b, docs) {
    if (!(await window.LemmiDialogo.chiedi('Eliminare la pratica di ' + b.cognome + ' ' + b.nome + ' e tutti i suoi documenti?\nL’operazione non si può annullare.', { elimina: true }))) return;
    try {
      if (docs.length) { const r = await state.sb.storage.from(BUCKET).remove(docs.map((d) => d.percorso)); if (r.error) throw r.error; }
      chk(await state.sb.from('bussanti').delete().eq('id', b.id));
      toast('Pratica eliminata', 'ok');
      location.hash = '#/bussanti';
    } catch (e) { toast(messaggioErrore(e), 'bad'); }
  }

  /* ---------- generazione PDF ---------- */
  async function modello(nome) {
    if (!state.templates[nome]) {
      const r = await fetch('templates/' + nome + '.pdf');
      if (!r.ok) throw new Error('Modello ' + nome + ' non trovato nella cartella templates.');
      state.templates[nome] = new Uint8Array(await r.arrayBuffer());
    }
    return state.templates[nome].slice();
  }

  async function generaPdf(b, pres, quale, copiaCollegio, btn) {
    const etichetta = btn.innerHTML;
    btn.disabled = true; btn.textContent = 'Genero…';
    try {
      await libreria('pdflib');
      const comuni = { bussante: b, loggia: state.loggia, presentatore: pres ? pres.cognome + ' ' + pres.nome : '', copiaCollegio };
      const out = [];
      if (quale === 'A1' || quale === 'ENTRAMBI') out.push(await window.LemmiPDF.genera({ ...comuni, modello: 'A1', templateBytes: await modello('A1') }));
      if (quale === 'C1' || quale === 'ENTRAMBI') out.push(await window.LemmiPDF.genera({ ...comuni, modello: 'C1', templateBytes: await modello('C1') }));
      const bytes = out.length === 1 ? out[0] : await window.LemmiPDF.unisci(out);
      const nome = (quale === 'ENTRAMBI' ? 'A1_C1' : quale) + '_' + nomeFile(b.cognome + '_' + b.nome) + '.pdf';
      scarica(bytes, nome);
      toast('PDF generato: ' + nome, 'ok');
    } catch (e) { toast('Errore nella generazione: ' + messaggioErrore(e), 'bad'); }
    btn.disabled = false; btn.innerHTML = etichetta;
  }

  function scarica(bytes, nome) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  /* ---------- dati della Loggia ---------- */
  async function vistaLoggia(v) {
    if (state.profilo.ruolo === 'fratello') {   // il Fratello qui gestisce solo il proprio accesso (password e notifiche)
      v.innerHTML = '<div class="page-head"><div><h1>Il mio accesso</h1><p>Password e notifiche su questo dispositivo</p></div></div>';
      API.estensioniLoggia.forEach((fn) => fn(v));
      return;
    }
    const l = state.loggia || {};
    const modifica = isAdmin();
    v.innerHTML = `
      <div class="page-head"><div><h1>Loggia</h1><p>Questi dati intestano i moduli GOI generati dall’app</p></div></div>
      <form id="f-l"><div class="card"><div class="form-grid">
        <div class="f s6"><label for="l-nome">Nome della R∴L∴</label><input id="l-nome" name="nome" value="${esc(l.nome)}" ${modifica ? '' : 'disabled'}></div>
        <div class="f s2"><label for="l-num">N°</label><input id="l-num" name="numero" value="${esc(l.numero)}" ${modifica ? '' : 'disabled'}></div>
        <div class="f s4"><label for="l-or">Oriente di</label><input id="l-or" name="oriente" value="${esc(l.oriente)}" ${modifica ? '' : 'disabled'}></div>
      </div></div>
      ${modifica ? '<div class="actions"><button class="btn gold" type="submit">Salva</button></div>' : '<p class="muted">Solo l’amministratore può modificare questi dati.</p>'}</form>`;
    API.estensioniLoggia.forEach((fn) => fn(v));
    if (!modifica) return;
    $('#f-l').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target.elements;
      const nuovi = { nome: f.nome.value.trim() || null, numero: f.numero.value.trim() || null, oriente: f.oriente.value.trim() || null };
      try {
        chk(await state.sb.from('loggia').update(nuovi).eq('id', true));
        Object.assign(state.loggia, nuovi);
        const sm = $('.brand small'); if (sm) sm.textContent = nuovi.nome || 'Gestione di Loggia';
        toast('Dati della Loggia salvati', 'ok');
      } catch (e) { toast(messaggioErrore(e), 'bad'); }
    });
  }

  function mascheraDate(root) {
    $$('[data-date]', root).forEach((inp) => inp.addEventListener('input', () => {
      let d = inp.value.replace(/\D/g, '').slice(0, 8);
      if (d.length > 4) d = d.slice(0, 2) + '/' + d.slice(2, 4) + '/' + d.slice(4);
      else if (d.length > 2) d = d.slice(0, 2) + '/' + d.slice(2);
      inp.value = d;
      inp.classList.remove('invalid');
    }));
  }

  // Interfaccia messa a disposizione dei moduli aggiuntivi (es. js/pagamenti.js)
  // importi in euro nel formato 1.234,56 €
  const eur = (x) => { const n = Math.round(Number(x || 0) * 100) / 100; const [i, d] = Math.abs(n).toFixed(2).split('.'); return (n < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d + ' €'; };
  const API = window.Lemmi = { state, $, $$, esc, chk, toast, eliminaConAnnulla, datiAnticipati, coloreStato, etichettaStato, badgeStato, badgeGrado, statoQuota, schedeTabelle, SAGOMA, vocetl, messaggioErrore, senzaRete, fmtData, isoToIt, itToIso, oggi, isoLocale, libreria, eur, canEdit, isAdmin, IC, campo, mascheraDate, route, caricaFratelli, viste: {}, estensioniLoggia: [] };
  API.estensioniLoggia.push(schedaPassword);

  function schedaPassword(v) {
    v.insertAdjacentHTML('beforeend', `<div class="card mt-18"><h2>Il tuo accesso</h2>
      <form id="f-pw" class="form-grid">
        <div class="f s4"><label for="pw1">Nuova password (almeno 8 caratteri)</label><input id="pw1" name="p1" type="password" autocomplete="new-password"></div>
        <div class="f s4"><label for="pw2">Ripeti la password</label><input id="pw2" name="p2" type="password" autocomplete="new-password"></div>
        <div class="f s4"><label>&nbsp;</label><button class="btn ghost" type="submit">Cambia password</button></div>
        <div class="f err" id="pw-err"></div></form></div>`);
    $('#f-pw').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target.elements; const err = $('#pw-err'); err.textContent = '';
      if (f.p1.value.length < 8) { err.textContent = 'La password deve avere almeno 8 caratteri.'; return; }
      if (f.p1.value !== f.p2.value) { err.textContent = 'Le due password non coincidono.'; return; }
      const { error } = await state.sb.auth.updateUser({ password: f.p1.value });
      if (error) { err.textContent = messaggioErrore(error); return; }
      f.p1.value = ''; f.p2.value = '';
      toast('Password aggiornata', 'ok');
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
