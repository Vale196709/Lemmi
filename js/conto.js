/* Lemmi - scheda "Conto di Loggia" (dentro Pagamenti).
 * Import dell'estratto conto della banca, categorie di costo, riconciliazione dei bonifici dei Fratelli. */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L || !L.tabsPagamenti) return;
  const { state, $, $$, esc, chk, toast, messaggioErrore, fmtData, isoToIt, itToIso, oggi, isAdmin, IC, campo } = L;
  const E = window.LemmiEstratto;

  const cs = { cat: [], mov: [], eventi: [], bussanti: [], tesoreria2: false, filtri: { q: '', stato: '', cat: '', tipo: '', conto: '' } };
  const STATO = { da_riconciliare: ['Da riconciliare', 'warn'], riconciliato: ['Riconciliato', 'ok'], ignorato: ['Ignorato', 'gray'] };
  const CAT_FRATELLI = 'Versamenti dei Fratelli';
  /* Conti bancari della Loggia: BancoPosta (attuale) e BNL (precedente). I movimenti dei giroconti tra i conti
   * (categoria di tipo «giroconto») restano nell'elenco ma non contano né come entrate né come uscite. */
  const CONTI_BASE = ['BancoPosta', 'BNL'];
  const contoDi = (x) => (x && x.conto) || 'BancoPosta';
  const contiNoti = () => Array.from(new Set(CONTI_BASE.concat(cs.mov.map(contoDi))));
  const reale = (x) => !x.giroconto;
  // partita di giro: entrata e uscita per lo stesso motivo che si annullano (es. quota versata due volte e restituita);
  // categoria «Partite di giro», di tipo escluso dai totali come i giroconti, ma non è un trasferimento tra conti
  const partita = (x) => !!x.giroconto && /partit[ae] di giro/i.test(x.categoria || '');
  const uuid = () => (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2));

  /* Saldi di ogni conto a inizio e fine anno: dal saldo di banca più vicino (estratti importati)
   * si sommano o si tolgono i movimenti del conto fino alla data voluta. */
  async function saldiConti(anno) {
    try {
      const [sal, mov] = await Promise.all([
        state.sb.from('conto_saldi').select('*').order('data'),
        state.sb.from('v_conto_movimenti').select('*'),
      ]);
      const S = chk(sal), M = chk(mov);
      // tutti i conti con saldi o movimenti: per quelli senza saldi di banca il saldo resta «non disponibile»
      const conti = Array.from(new Set(S.map(contoDi).concat(M.map(contoDi))));
      if (!conti.length) return null;
      const oggiIso = oggi();
      const inizio = (anno - 1) + '-12-31';
      const fine = (anno + '-12-31') < oggiIso ? anno + '-12-31' : oggiIso;
      const saldoAl = (k, data) => {
        const primo = S.filter((x) => contoDi(x) === k).map((x) => x.data).sort()[0];
        if (!primo) return { v: null, da: null, nessuno: true };
        if (data < primo) return { v: null, da: primo };   // prima del primo estratto importato: non si può sapere
        const anc = S.filter((x) => contoDi(x) === k)
          .sort((x, y) => Math.abs(new Date(x.data) - new Date(data)) - Math.abs(new Date(y.data) - new Date(data)))[0];
        const mk = M.filter((x) => contoDi(x) === k);
        let v = Number(anc.saldo);
        if (data >= anc.data) mk.forEach((x) => { if (x.data_operazione > anc.data && x.data_operazione <= data) v += Number(x.importo); });
        else mk.forEach((x) => { if (x.data_operazione > data && x.data_operazione <= anc.data) v -= Number(x.importo); });
        return { v: Math.round(v * 100) / 100, da: anc.data };
      };
      const righe = conti.map((k) => {
        const mk = M.filter((x) => contoDi(x) === k && x.data_operazione > inizio && x.data_operazione <= anno + '-12-31');
        const i = saldoAl(k, inizio), f = saldoAl(k, fine);
        const mv = mk.filter((x) => !x.giroconto);   // entrate e uscite come nei riquadri in alto; i giroconti a parte
        return { conto: k, iniziale: i.v, primo: i.da, senzaSaldi: !!i.nessuno, entrate: mv.filter((x) => Number(x.importo) > 0).reduce((a, x) => a + Number(x.importo), 0),
          uscite: mv.filter((x) => Number(x.importo) < 0).reduce((a, x) => a - Number(x.importo), 0),
          giro: mk.filter((x) => x.giroconto).reduce((a, x) => a + Number(x.importo), 0), finale: f.v, base: f.da };
      }).sort((x, y) => x.conto.localeCompare(y.conto));
      // giroconti con una sola gamba importata (es. uscita da BNL, ma l'estratto BancoPosta di quel periodo non c'è):
      // con due conti la controparte è certa e si aggiunge, col segno opposto, al conto che non ce l'ha
      if (righe.length === 2) {
        const nell = M.filter((x) => x.giroconto && !partita(x) && x.data_operazione > inizio && x.data_operazione <= anno + '-12-31');
        const giorni = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;
        nell.forEach((x) => {
          const imp = Number(x.importo);
          const gemello = nell.some((y) => contoDi(y) !== contoDi(x) && Math.abs(Number(y.importo) + imp) < 0.005 && giorni(y.data_operazione, x.data_operazione) <= 15);
          if (gemello) return;
          const altro = righe.find((r) => r.conto !== contoDi(x));
          altro.giro += -imp;
          altro.dedotti = (altro.dedotti || []).concat([{ da: contoDi(x), importo: -imp, data: x.data_operazione }]);
        });
      }
      return { righe, inizio, fine };
    } catch (e) { return null; }
  }

  async function carica(P) {
    const anno = P.pag.anno;
    try {
      const [m, k] = await Promise.all([
        state.sb.from('v_conto_movimenti').select('*').gte('data_operazione', anno + '-01-01').lte('data_operazione', anno + '-12-31').order('data_operazione', { ascending: false }),
        state.sb.from('categorie_movimento').select('*').order('nome'),
      ]);
      cs.mov = chk(m); cs.cat = chk(k);
      cs.disp = await saldiConti(anno);
      cs.eventi = []; cs.bussanti = []; cs.tesoreria2 = false;
      try {   // eventi e collegamenti ai bussanti (script lemmi_tesoreria_2.sql)
        const [ex, ev] = await Promise.all([
          state.sb.from('conto_movimenti').select('id,evento_id,bussante_id').gte('data_operazione', anno + '-01-01').lte('data_operazione', anno + '-12-31'),
          state.sb.from('eventi_conto').select('*').order('nome'),
        ]);
        const mappa = {}; chk(ex).forEach((x) => { mappa[x.id] = x; });
        cs.mov.forEach((x) => { const e = mappa[x.id]; x.evento_id = e ? e.evento_id : null; x.bussante_id = e ? e.bussante_id : null; });
        cs.eventi = chk(ev); cs.tesoreria2 = true;
      } catch (e) { cs.tesoreria2 = false; }
      try { cs.bussanti = chk(await state.sb.from('bussanti').select('id,cognome,nome')); } catch (e) { cs.bussanti = []; }
    } catch (e) {
      if (/schema cache|does not exist|Could not find/i.test((e && e.message) || '')) throw new Error('Mancano le tabelle del conto di Loggia: esegui lo script lemmi_pagamenti_2.sql nell\'editor SQL di Supabase.');
      throw e;
    }
  }

  const catPerTipo = (tipo, conFratelli) => cs.cat.filter((c) => c.attiva && (c.tipo === tipo || c.tipo === 'giroconto') && (conFratelli || c.nome !== CAT_FRATELLI));
  const catPerNome = (nome) => cs.cat.find((c) => c.nome === nome && c.attiva);


  /* Menu «⋯» delle azioni di riga: occupa poco spazio e non fa uscire la tabella dallo schermo */
  function menuAzioni(voci) {
    const v = voci.filter(Boolean);
    if (!v.length) return '';
    return `<details class="menu-az"><summary class="btn ghost small" title="Azioni" aria-label="Azioni">⋯</summary><div class="menu-pop" role="menu">${v.join('')}</div></details>`;
  }
  function attivaMenuAzioni(c) {
    $$('details.menu-az', c).forEach((d) => {
      d.addEventListener('toggle', () => {
        if (!d.open) return;
        d.dataset.aperto = String(Date.now());
        $$('details.menu-az[open]').forEach((o) => { if (o !== d) o.open = false; });
        const pop = $('.menu-pop', d), r = $('summary', d).getBoundingClientRect();
        pop.style.top = '0px'; pop.style.left = '0px';
        const w = pop.offsetWidth, h = pop.offsetHeight;
        const sotto = r.bottom + 4 + h <= window.innerHeight;
        pop.style.top = Math.max(8, sotto ? r.bottom + 4 : r.top - 4 - h) + 'px';
        pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
      });
      // l'istante del clic (l'evento «toggle» arriva dopo l'eventuale scorrimento della pagina)
      $('summary', d).addEventListener('click', () => { d.dataset.aperto = String(Date.now()); });
      $$('.menu-pop button', d).forEach((b) => b.addEventListener('click', () => { d.open = false; }));
    });
  }
  if (!window.__menuAzChiusura) {
    window.__menuAzChiusura = true;
    const chiudiTutti = (e) => $$('details.menu-az[open]').forEach((d) => { if (!e || !d.contains(e.target)) d.open = false; });
    document.addEventListener('click', chiudiTutti);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') chiudiTutti(); });
    // sul telefono aprire il menu può far scorrere la pagina da sola: nei primi istanti lo scorrimento non lo chiude
    window.addEventListener('scroll', () => $$('details.menu-az[open]').forEach((d) => { if (Date.now() - Number(d.dataset.aperto || 0) > 500) d.open = false; }), true);
    window.addEventListener('resize', () => chiudiTutti());
  }

  /* Categorie suggerite in fase di import: regole sul testo del movimento (modificabili a mano dopo l'import).
   * Le categorie che non esistono ancora vengono create al momento dell'importazione. */
  const REGOLE = [
    // BancoPosta: restituzione del canone del conto («RIACCREDITO CANONE CONTO BANCOPOSTA»)
    { tipo: 'entrata', re: /riaccredito canone/, cat: 'Riaccredito canone' },
    // BNL: causale ABI «66-Spese», canone e-banking, bollo, commissioni sui bonifici
    { tipo: 'uscita', re: /^66-spese|comm\.?\s?servizio e-banking|imposta (di )?bollo|spese (per )?(distinta|bonifico)|commissioni? (su |per )?bonific/, cat: 'Spese di tenuta conto' },
    // giroconti tra i conti della Loggia (in uscita da un conto, in entrata sull'altro)
    { tipo: 'giroconto', re: /apertura nuovo conto|giroconto|girofondi|(?<!des\/)ben:\s*associazione adriano lemmi|\bda associazione adriano lemmi/, cat: 'Giroconto tra conti' },
    { tipo: 'entrata', re: /interessi creditori|^18-interessi/, cat: 'Interessi bancari' },
    { tipo: 'entrata', re: /grande oriente/, cat: 'Rimborsi dal GOI' },
    { tipo: 'uscita', re: /(seconda|terza) rata (\(?\s*)?(compagno|maestro)|ammissione\/(seconda|terza) rata/, cat: 'Quote GOI passaggi di grado' },
    { tipo: 'uscita', re: /capitazioni consiglio/, cat: 'Versamento capitazioni al GOI' },
    { tipo: 'uscita', re: /modello eas|commercialist|studio associato/, cat: 'Consulenze e adempimenti fiscali' },
    { tipo: 'uscita', re: /\bpec\b|aruba|dominio|hosting/, cat: 'Servizi internet e PEC' },
    { tipo: 'uscita', re: /tenuta conto|canone (del )?conto|canone carta|commissioni utenze|imposta di bollo|spese.*conto|spese di gestione/, cat: 'Spese di tenuta conto' },
    { tipo: 'uscita', re: /(?=.*rimborso)(?=.*gran loggia)/, cat: 'Rimborso partecipazione Gran Loggia' },
    { tipo: 'uscita', re: /(?=.*grande oriente)(?=.*ammissione)/, cat: 'Quota di ammissione GOI (bussanti)' },
    { tipo: 'uscita', re: /(?=.*grande oriente)(?=.*(saldo estratto|capitazion))/, cat: 'Versamento capitazioni al GOI' },
    { tipo: 'uscita', re: /collegio dei mm/, cat: 'Quote Collegio dei MM.VV.' },
    { tipo: 'uscita', re: /r[io]mborso/, cat: 'Rimborsi spese ai Fratelli' },
    { tipo: 'uscita', re: /\bcena\b|agape|ristorante|villa grant|catering/, cat: 'Agapi e cene' },
    { tipo: 'entrata', re: /quota (di )?(ingresso|iscrizione)/, cat: 'Quote di ingresso bussanti' },
    { tipo: 'entrata', re: /agape|festa della luce|\bcena\b/, cat: 'Quote agapi ed eventi' },
  ];
  function regolaPer(m) {
    const d = E.norm(m.descrizione);
    const tipo = Number(m.importo) < 0 ? 'uscita' : 'entrata';
    return REGOLE.find((r) => (r.tipo === tipo || r.tipo === 'giroconto') && r.re.test(d)) || null;
  }
  function suggerisciCategoria(m) { const r = regolaPer(m); return r ? (catPerNome(r.cat) || null) : null; }
  function categorieMancanti(movs) {
    const viste = new Set(), out = [];
    movs.forEach((m) => { const r = regolaPer(m); if (r && !catPerNome(r.cat) && !viste.has(r.cat)) { viste.add(r.cat); out.push({ nome: r.cat, tipo: r.tipo }); } });
    return out;
  }
  function nomeCategoriaSuggerita(m) { const r = regolaPer(m); return r ? r.cat : null; }
  // movimenti già importati, ancora senza categoria, che oggi una regola riconosce (es. regola aggiunta dopo l'import)
  async function applicaRegoleEsistenti() {
    const da = cs.mov.filter((x) => !x.categoria_id && x.stato_riconciliazione === 'da_riconciliare' && regolaPer(x));
    if (!da.length) return 0;
    const nuove = categorieMancanti(da);
    if (nuove.length) { const cr = chk(await state.sb.from('categorie_movimento').insert(nuove).select('*')); cs.cat = cs.cat.concat(cr); }
    let n = 0;
    for (const x of da) {
      const k = suggerisciCategoria(x);
      if (!k) continue;
      chk(await state.sb.from('conto_movimenti').update({ categoria_id: k.id, stato_riconciliazione: 'riconciliato' }).eq('id', x.id));
      x.categoria_id = k.id; x.stato_riconciliazione = 'riconciliato'; if ('categoria' in x) x.categoria = k.nome;
      n++;
    }
    return n;
  }

  /* Lettore PDF (pdf.js): si carica solo quando serve */
  function caricaPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return new Promise((ok, ko) => {
      const sc = document.createElement('script');
      sc.src = 'vendor/pdf.min.js';
      sc.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; ok(window.pdfjsLib); };
      sc.onerror = () => ko(new Error('Lettore PDF non caricato: controlla che la cartella vendor sia stata pubblicata e ricarica la pagina.'));
      document.head.appendChild(sc);
    });
  }

  /* Fratello suggerito dal testo di un bonifico (cognome e nome presenti nella descrizione) */
  function suggerisciFratello(frat, descr) {
    const d = ' ' + E.norm(descr).replace(/[^a-z0-9 ]/g, ' ') + ' ';
    const punti = frat.map((f) => {
      const c = E.norm(f.cognome).replace(/[^a-z0-9 ]/g, ' ').trim(), n = E.norm(f.nome).replace(/[^a-z0-9 ]/g, ' ').trim();
      let p = 0;
      if (c.length >= 3 && d.includes(' ' + c + ' ')) p += 1;
      if (p && n.length >= 3 && d.includes(' ' + n + ' ')) p += 1;
      return { f, p };
    }).filter((x) => x.p > 0).sort((a, b) => b.p - a.p);
    if (!punti.length || (punti[1] && punti[1].p === punti[0].p)) return null;
    return punti[0].f;
  }

  /* Abbinamento che impara: dai bonifici già collegati a un Fratello (anche negli anni passati) si ricavano
   * le parole tipiche dell'ordinante (per esempio il nome della moglie o di una ditta che paga per lui).
   * Se un nuovo bonifico non contiene il nome del Fratello ma ha almeno due di queste parole, e una sola
   * persona corrisponde, il Fratello viene proposto. Le parole comuni a più Fratelli non contano. */
  const PAROLE_VUOTE = new Set(('bonifico bonifici sepa istantaneo istant favore vostro nostro quota quote capitazione capitazioni rata rate anno anni loggia lemmi adriano associazione ' +
    'ord ordinante ben beneficiario des descrizione causale cro trn accredito addebito saldo iban bic data valuta per del della dello dei degli delle con dal dalla nel nella sul ' +
    'gen feb mar apr mag giu lug ago set ott nov dic pagamento versamento disposizione operazione rif riferimento numero banca poste postale bancoposta bnl sig signor fratello frat ' +
    'aumento salario iniziazione agape cena festa luce tronco vedova goi seconda prima terza unica the and srl spa snc').split(' '));
  let memoriaOrdinanti = null;
  const paroleDi = (descr) => Array.from(new Set(E.norm(descr).replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !PAROLE_VUOTE.has(w))));
  async function caricaMemoria() {
    if (memoriaOrdinanti) return memoriaOrdinanti;
    const perFratello = {}, fratelliDi = {};
    try {
      chk(await state.sb.from('conto_movimenti').select('descrizione,fratello_id').not('fratello_id', 'is', null).gt('importo', 0)).forEach((m) => {
        paroleDi(m.descrizione).forEach((w) => {
          (perFratello[m.fratello_id] = perFratello[m.fratello_id] || new Set()).add(w);
          (fratelliDi[w] = fratelliDi[w] || new Set()).add(m.fratello_id);
        });
      });
    } catch (e) { /* senza memoria si usa solo il nome */ }
    memoriaOrdinanti = { perFratello, fratelliDi };
    return memoriaOrdinanti;
  }
  // { f, come: 'nome' | 'storico' } oppure null
  function riconosciFratello(frat, descr, mem) {
    const f = suggerisciFratello(frat, descr);
    if (f) return { f, come: 'nome' };
    if (!mem) return null;
    const parole = paroleDi(descr).filter((w) => mem.fratelliDi[w] && mem.fratelliDi[w].size === 1);
    const punti = {};
    parole.forEach((w) => { const id = Array.from(mem.fratelliDi[w])[0]; punti[id] = (punti[id] || 0) + 1; });
    const ord = Object.entries(punti).sort((a, b) => b[1] - a[1]);
    if (!ord.length || ord[0][1] < 2 || (ord[1] && ord[1][1] === ord[0][1])) return null;
    const trovato = frat.find((x) => x.id === ord[0][0]);
    return trovato ? { f: trovato, come: 'storico' } : null;
  }

  /* ---------- scheda ---------- */
  async function render(c, P) {
    memoriaOrdinanti = null;   // si rilegge a ogni apertura: include i collegamenti appena fatti
    await carica(P);
    const { eur, canPay } = P;
    if (canPay()) {
      // categoria «Partite di giro» (esclusa dai totali): si crea da sola la prima volta
      try {
        if (!cs.cat.some((k) => /partit[ae] di giro/i.test(k.nome))) {
          const cr = chk(await state.sb.from('categorie_movimento').insert({ nome: 'Partite di giro', tipo: 'giroconto' }).select('*'));
          cs.cat = cs.cat.concat(cr);
        }
      } catch (e) { /* senza permessi: si crea a mano da «Categorie» */ }
      try { const n = await applicaRegoleEsistenti(); if (n) toast(n === 1 ? '1 movimento categorizzato in automatico' : n + ' movimenti categorizzati in automatico', 'ok'); }
      catch (e) { /* senza permessi o rete: si categorizza a mano come prima */ }
    }
    const conti = contiNoti();
    const piuConti = new Set(cs.mov.map(contoDi)).size > 1;
    const daRic = cs.mov.filter((x) => x.stato_riconciliazione === 'da_riconciliare').length;
    c.innerHTML = `
      <div id="c-saldi"></div>
      ${daRic ? `<div class="notice drillable m-b14" id="c-daric" role="button" tabindex="0" title="Mostra i movimenti da riconciliare">⚠ <b>${daRic} ${daRic === 1 ? 'movimento da riconciliare' : 'movimenti da riconciliare'}</b> · <u>mostrali</u></div>` : ''}
      <div class="actions mb-14">
        <div class="searchbar">${IC.search}<input id="c-q" type="search" placeholder="Cerca nella descrizione…" value="${esc(cs.filtri.q)}"></div>
        <select id="c-conto" class="w-auto"><option value="">Tutti i conti</option>${conti.map((k) => `<option ${cs.filtri.conto === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
        <select id="c-tipo" class="w-auto"><option value="">Entrate e uscite</option><option value="e" ${cs.filtri.tipo === 'e' ? 'selected' : ''}>Solo entrate</option><option value="u" ${cs.filtri.tipo === 'u' ? 'selected' : ''}>Solo uscite</option></select>
        <select id="c-stato" class="w-auto"><option value="">Tutti gli stati</option>${Object.entries(STATO).map(([k, v]) => `<option value="${k}" ${cs.filtri.stato === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
        <select id="c-cat" class="w-auto"><option value="">Tutte le categorie</option><option value="-" ${cs.filtri.cat === '-' ? 'selected' : ''}>Senza categoria</option>${cs.cat.map((k) => `<option value="${esc(k.id)}" ${cs.filtri.cat === k.id ? 'selected' : ''}>${esc(k.nome)}</option>`).join('')}</select>
        <span class="muted" id="c-conta"></span>
        <button class="btn ghost" type="button" id="c-estr">Estratti salvati</button>
        ${canPay() ? `<span class="right actions"><button class="btn gold" id="c-imp">${IC.up} Importa estratto conto</button><button class="btn ghost" id="c-auto">Collega in automatico</button><button class="btn ghost" id="c-man">Nuovo movimento</button><button class="btn ghost" id="c-cat-g">Categorie</button>${cs.tesoreria2 ? '<button class="btn ghost" id="c-evt-g">Eventi</button>' : ''}</span>` : ''}
      </div>
      <div class="table-wrap"><table><thead><tr><th>Data</th><th>Descrizione</th><th>Categoria</th><th class="num">Importo</th><th>Stato</th><th></th></tr></thead><tbody id="c-righe"></tbody><tfoot id="c-totali"></tfoot></table></div>
      <details id="c-percat" class="mt-14"><summary class="lnk">Totali per categoria</summary><div id="c-percat-corpo" class="mt-10"></div></details>`;

    const disegnaSaldi = () => {
      const box = $('#c-saldi');
      if (!cs.disp) { box.innerHTML = '<div class="notice m-b14">Saldi dei conti: non ci sono ancora saldi di banca. Importa un estratto (PDF BancoPosta o Lista movimenti BNL) per vederli.</div>'; return; }
      const d = cs.disp, alFine = d.fine === P.pag.anno + '-12-31' ? 'al ' + fmtData(d.fine) : 'ad oggi (' + fmtData(d.fine) + ')';
      const righe = d.righe.filter((r) => !cs.filtri.conto || r.conto === cs.filtri.conto);
      if (!righe.length) { box.innerHTML = `<div class="notice m-b14">${esc(cs.filtri.conto)}: nessun saldo e nessun movimento importato.</div>`; return; }
      const somma = (c) => righe.reduce((a, r) => a + (r[c] || 0), 0);
      const nd = (r, c) => r[c] === null;
      const manca = righe.some((r) => nd(r, 'finale'));
      const fin = somma('finale');
      const conGiro = righe.some((r) => Math.abs(r.giro) > 0.004);
      const conSegno = (v) => (v > 0.004 ? '+' : '') + eur(v);
      const dedotti = [].concat(...righe.map((r) => (r.dedotti || []).map((d) => Object.assign({ a: r.conto }, d))));
      const titolo = cs.filtri.conto ? 'Saldo ' + esc(cs.filtri.conto) : 'Saldi dei conti';
      box.innerHTML = `<div class="card" style="margin:0 0 14px;padding:12px 16px">
        <div class="actions" style="justify-content:space-between;align-items:baseline"><b>${titolo} ${P.pag.anno}</b><span>Disponibile ${alFine}: <b style="font-size:1.3rem;color:${fin < 0 ? 'var(--bad)' : 'inherit'}">${manca && righe.length === 1 ? 'n.d.' : eur(fin) + (manca ? '*' : '')}</b></span></div>
        <div class="table-wrap mt-8"><table><thead><tr><th>Conto</th><th class="num">Saldo al ${fmtData(d.inizio)}</th><th class="num">Entrate</th><th class="num">Uscite</th>${conGiro ? '<th class="num">Giroconti</th>' : ''}<th class="num">Saldo ${alFine}</th>${canPay() ? '<th></th>' : ''}</tr></thead><tbody>
        ${righe.map((r) => `<tr><td><b>${esc(r.conto)}</b></td><td class="num">${nd(r, 'iniziale') ? '<span class="muted">n.d.*</span>' : eur(r.iniziale)}</td><td class="num t-ok">${eur(r.entrate)}</td><td class="num t-bad">${eur(r.uscite)}</td>${conGiro ? `<td class="num">${Math.abs(r.giro) > 0.004 ? conSegno(r.giro) + (r.dedotti ? '<sup>†</sup>' : '') : '—'}</td>` : ''}<td class="num saldo-fin"><b>${nd(r, 'finale') ? '<span class="muted">n.d.*</span>' : eur(r.finale)}</b></td>${canPay() ? `<td class="act"><button class="btn ghost small" type="button" data-sal="${esc(r.conto)}">Inserisci saldo</button></td>` : ''}</tr>`).join('')}
        ${righe.length > 1 ? `<tr class="riga-tot"><td><b>Totale</b></td><td class="num"><b>${eur(somma('iniziale'))}</b>${righe.some((r) => nd(r, 'iniziale')) ? '*' : ''}</td><td class="num t-ok"><b>${eur(somma('entrate'))}</b></td><td class="num t-bad"><b>${eur(somma('uscite'))}</b></td>${conGiro ? `<td class="num"><b>${Math.abs(somma('giro')) > 0.004 ? conSegno(somma('giro')) : eur(0)}</b></td>` : ''}<td class="num saldo-fin tot"><b>${eur(fin)}</b>${manca ? '*' : ''}</td>${canPay() ? '<td></td>' : ''}</tr>` : ''}
        <tr class="riga-ris ${somma('entrate') - somma('uscite') < 0 ? 'neg' : 'pos'}"><td><b>Risultato ${P.pag.anno}</b><div class="hint">entrate − uscite, giroconti esclusi</div></td><td></td><td class="num" colspan="2" style="text-align:center"><b style="color:${somma('entrate') - somma('uscite') < 0 ? 'var(--bad)' : 'var(--ok)'}">${eur(somma('entrate') - somma('uscite'))}</b></td>${conGiro ? '<td></td>' : ''}<td></td>${canPay() ? '<td></td>' : ''}</tr></tbody></table></div>
        <div class="hint mt-6">Saldo finale = saldo iniziale + entrate − uscite ± giroconti tra i conti della Loggia (che si annullano nel totale). Entrate e uscite sono le stesse dei riquadri in alto. Il saldo parte dall’ultimo estratto importato: i movimenti non ancora importati non sono considerati.
        ${dedotti.map((d) => `<br>† ${esc(d.a)}: ${conSegno(d.importo)} è il giroconto ${d.importo > 0 ? 'in uscita da' : 'in entrata su'} ${esc(d.da)} del ${fmtData(d.data)}, di cui manca ancora il movimento sull’estratto ${esc(d.a)} (va importato).`).join('')}
        ${righe.map((r) => r.senzaSaldi ? `<br>* ${esc(r.conto)}: nessun saldo di banca registrato. Reimporta l’estratto (es. il PDF BancoPosta: i movimenti già presenti non si duplicano e vengono salvati i saldi) oppure usa «Inserisci saldo» con un saldo letto dall’estratto.`
          : nd(r, 'iniziale') ? `<br>* ${esc(r.conto)}: saldo iniziale non disponibile, il primo estratto importato parte dal ${fmtData(r.primo)}.` : '').join('')}</div></div>`;
      $$('[data-sal]', box).forEach((b) => b.addEventListener('click', () => apriSaldo(b.dataset.sal, P)));
    };
    const disegna = () => {
      disegnaSaldi();
      const q = cs.filtri.q.trim().toLowerCase();
      const f = cs.mov.filter((x) => (!q || String(x.descrizione || '').toLowerCase().includes(q) || String(x.fratello || '').toLowerCase().includes(q))
        && (!cs.filtri.conto || contoDi(x) === cs.filtri.conto)
        && (!cs.filtri.tipo || (cs.filtri.tipo === 'e' ? Number(x.importo) > 0 : Number(x.importo) < 0))
        && (!cs.filtri.stato || x.stato_riconciliazione === cs.filtri.stato)
        && (!cs.filtri.cat || (cs.filtri.cat === '-' ? !x.categoria_id : x.categoria_id === cs.filtri.cat)));
      $('#c-conta').textContent = f.length + (f.length === 1 ? ' movimento' : ' movimenti');
      // totali calcolati sui movimenti mostrati (cambiano con i filtri)
      const fv = f.filter(reale), nGiro = f.length - fv.length, nPart = f.filter(partita).length;
      const tEnt = fv.filter((x) => Number(x.importo) > 0).reduce((q, x) => q + Number(x.importo), 0);
      const tUsc = fv.filter((x) => Number(x.importo) < 0).reduce((q, x) => q + Math.abs(Number(x.importo)), 0);
      $('#c-totali').innerHTML = f.length ? `<tr><td colspan="3"><b>Totale entrate</b></td><td class="num t-ok"><b>${eur(tEnt)}</b></td><td colspan="2"></td></tr>
        <tr><td colspan="3"><b>Totale uscite</b></td><td class="num t-bad"><b>${eur(tUsc)}</b></td><td colspan="2"></td></tr>
        <tr><td colspan="3"><b>Saldo (${f.length} ${f.length === 1 ? 'movimento' : 'movimenti'})</b></td><td class="num" style="color:${tEnt - tUsc < 0 ? 'var(--bad)' : 'inherit'}"><b>${eur(tEnt - tUsc)}</b></td><td colspan="2"></td></tr>${nGiro ? `<tr><td colspan="6" class="hint">${[nGiro - nPart ? (nGiro - nPart === 1 ? '1 giroconto tra i conti della Loggia' : (nGiro - nPart) + ' giroconti tra i conti della Loggia') : '', nPart ? (nPart === 1 ? '1 partita di giro' : nPart + ' partite di giro') : ''].filter(Boolean).join(' e ')} ${nGiro === 1 ? 'è escluso' : 'sono esclusi'} dai totali.</td></tr>` : ''}` : '';
      const perCat = {};
      fv.forEach((x) => { const k = x.categoria || 'Senza categoria'; const o = perCat[k] || (perCat[k] = { e: 0, u: 0 }); if (Number(x.importo) > 0) o.e += Number(x.importo); else o.u += Math.abs(Number(x.importo)); });
      $('#c-percat-corpo').innerHTML = f.length ? `<div class="table-wrap"><table><thead><tr><th>Categoria</th><th class="num">Entrate</th><th class="num">Uscite</th><th class="num">Saldo</th></tr></thead><tbody>${Object.entries(perCat).sort((p, q) => (q[1].e + q[1].u) - (p[1].e + p[1].u)).map(([k, o]) => `<tr><td>${esc(k)}</td><td class="num">${eur(o.e)}</td><td class="num">${eur(o.u)}</td><td class="num"><b>${eur(o.e - o.u)}</b></td></tr>`).join('')}</tbody></table></div>` : '<div class="muted">Nessun movimento.</div>';
      $('#c-righe').innerHTML = f.length ? f.map((x) => {
        const entrata = Number(x.importo) > 0; const st = STATO[x.stato_riconciliazione] || ['—', 'gray'];
        return `<tr><td>${fmtData(x.data_operazione)}</td>
          <td>${esc(x.descrizione)}${x.fratello ? ` <span class="badge info">${esc(x.fratello)}</span>` : ''}${x.evento_id && nomeEvento(x.evento_id) ? ` <span class="badge gold">${esc(nomeEvento(x.evento_id))}</span>` : ''}${x.bussante_id && nomeBussante(x.bussante_id) ? ` <span class="badge gray">Bussante: ${esc(nomeBussante(x.bussante_id))}</span>` : ''}${x.origine === 'manuale' ? ' <span class="badge gray">manuale</span>' : ''}${piuConti ? ` <span class="badge gray">${esc(contoDi(x))}</span>` : ''}${figlioDi(x) || figli(x).length ? ' <span class="badge gray" title="Movimento di banca diviso in due parti con categorie diverse">diviso</span>' : ''}${partita(x) ? ' <span class="badge gold">partita di giro</span>' : x.giroconto ? ' <span class="badge info">giroconto</span>' : ''}${x.note ? `<div class="hint">${esc(x.note)}</div>` : ''}</td>
          <td>${x.categoria ? esc(x.categoria) : '<span class="muted">—</span>'}</td>
          <td class="num" style="color:${entrata ? 'var(--ok)' : 'var(--bad)'}"><b>${eur(x.importo)}</b></td>
          <td>${L.badgeStato(x.stato_riconciliazione, st[0])}</td>
          <td class="act">${canPay() ? menuAzioni([
            entrata && x.stato_riconciliazione === 'da_riconciliare' ? `<button type="button" data-lega="${esc(x.id)}">Collega versamento</button>` : '',
            x.stato_riconciliazione !== 'ignorato' ? `<button type="button" data-cat="${esc(x.id)}">Categoria</button>` : '',
            cs.tesoreria2 ? `<button type="button" data-evt="${esc(x.id)}">Evento</button>` : '',
            x.stato_riconciliazione !== 'ignorato' && !figlioDi(x) ? `<button type="button" data-div="${esc(x.id)}">Dividi in due parti</button>` : '',
            isAdmin() && (figlioDi(x) || figli(x).length) ? `<button type="button" data-riu="${esc(x.id)}">Riunisci le parti</button>` : '',
            x.stato_riconciliazione === 'da_riconciliare' ? `<button type="button" data-ign="${esc(x.id)}">Ignora</button>` : '',
            x.stato_riconciliazione === 'ignorato' ? `<button type="button" data-rip="${esc(x.id)}">Ripristina</button>` : '',
            isAdmin() && x.origine === 'manuale' ? `<button type="button" class="pericolo" data-delm="${esc(x.id)}">Elimina</button>` : '',
          ]) : ''}</td></tr>`;
      }).join('') : `<tr><td colspan="6"><div class="empty">${IC.inbox}<div>${cs.mov.length ? 'Nessun risultato.' : 'Nessun movimento nel ' + P.pag.anno + '.' + (canPay() ? ' Importa l’estratto conto della banca per iniziare.' + L.azioneVuoto('#c-imp', 'Importa estratto conto') : '')}</div></div></td></tr>`;
      const trova = (id) => cs.mov.find((x) => x.id === id);
      attivaMenuAzioni(c);
      $$('[data-lega]', c).forEach((b) => b.addEventListener('click', () => apriCollega(trova(b.dataset.lega), P).catch((e) => toast(messaggioErrore(e), 'bad'))));
      $$('[data-cat]', c).forEach((b) => b.addEventListener('click', () => apriCategoria(trova(b.dataset.cat), P).catch((e) => toast(messaggioErrore(e), 'bad'))));
      $$('[data-evt]', c).forEach((b) => b.addEventListener('click', () => apriEvento(trova(b.dataset.evt), P)));
      $$('[data-div]', c).forEach((b) => b.addEventListener('click', () => apriDividi(trova(b.dataset.div), P)));
      $$('[data-riu]', c).forEach((b) => b.addEventListener('click', () => riunisci(trova(b.dataset.riu)).catch((e) => toast(messaggioErrore(e), 'bad'))));
      $$('[data-ign]', c).forEach((b) => b.addEventListener('click', () => cambiaStato(b.dataset.ign, 'ignorato')));
      $$('[data-rip]', c).forEach((b) => b.addEventListener('click', () => cambiaStato(b.dataset.rip, 'da_riconciliare')));
      $$('[data-delm]', c).forEach((b) => b.addEventListener('click', () => eliminaManuale(b.dataset.delm, b.closest('tr'))));
    };
    $('#c-q').addEventListener('input', (e) => { cs.filtri.q = e.target.value; disegna(); });
    const vaiDaRic = () => {
      cs.filtri = { q: '', stato: 'da_riconciliare', cat: '', tipo: '', conto: '' };
      $('#c-q').value = ''; $('#c-tipo').value = ''; $('#c-cat').value = ''; $('#c-conto').value = ''; $('#c-stato').value = 'da_riconciliare';
      disegna();
      const t = $('#c-righe'); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    if (daRic) {
      $('#c-daric').addEventListener('click', vaiDaRic);
      $('#c-daric').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); vaiDaRic(); } });
    }
    $('#c-conto').addEventListener('change', (e) => { cs.filtri.conto = e.target.value; disegna(); });
    $('#c-tipo').addEventListener('change', (e) => { cs.filtri.tipo = e.target.value; disegna(); });
    $('#c-stato').addEventListener('change', (e) => { cs.filtri.stato = e.target.value; disegna(); });
    $('#c-cat').addEventListener('change', (e) => { cs.filtri.cat = e.target.value; disegna(); });
    $('#c-estr').onclick = () => apriEstratti(P);
    if (canPay()) {
      $('#c-imp').onclick = () => apriImporta(P);
      $('#c-auto').onclick = () => apriCollegaAuto(P).catch((e) => toast(messaggioErrore(e), 'bad'));
      $('#c-man').onclick = () => apriManuale(P).catch((e) => toast(messaggioErrore(e), 'bad'));
      $('#c-cat-g').onclick = () => apriCategorie(P);
      if ($('#c-evt-g')) $('#c-evt-g').onclick = () => apriEventi(P);
    }
    disegna();
  }

  /* Saldo di banca inserito a mano (letto dall'estratto): ancora per calcolare i saldi del conto */
  function apriSaldo(conto, P) {
    const corpo = `<div class="form-grid">
      ${campo('data', 'Data del saldo', oggi(), { type: 'date', cls: 's6', req: 1 })}
      ${campo('saldo', 'Saldo contabile (€)', '', { cls: 's6', req: 1, ph: 'es. 10.995,55' })}
      <div class="f hint">Copia il saldo contabile a fine giornata scritto sull’estratto di ${esc(conto)} (es. «saldo finale» al 30/06). Il saldo del conto verrà ricalcolato da questo valore con i movimenti importati prima e dopo quella data.</div></div>`;
    P.modal('Inserisci saldo · ' + conto, corpo, {
      onSubmit: async (f, chiudi, errore) => {
        const data = itToIso(f.elements.data.value.trim());
        if (!data || data === 'ERR') return errore('Data non valida (gg/mm/aaaa).');
        const t = String(f.elements.saldo.value).trim();
        const v = E.parseImporto(t);
        if (v === null || isNaN(v)) return errore('Saldo non valido: scrivi l’importo, es. 10.995,55 (con il meno se negativo).');
        chk(await state.sb.from('conto_saldi').upsert({ conto, data, saldo: v, fonte: 'inserito a mano' }, { onConflict: 'conto,data' }));
        chiudi(); toast('Saldo registrato', 'ok'); L.route();
      },
    });
  }

  async function cambiaStato(id, stato) {
    try { chk(await state.sb.from('conto_movimenti').update({ stato_riconciliazione: stato }).eq('id', id)); L.route(); }
    catch (e) { toast(messaggioErrore(e), 'bad'); }
  }
  async function eliminaManuale(id, el) {
    L.eliminaConAnnulla({ domanda: 'Eliminare questo movimento dal Conto di Loggia?', messaggio: 'Movimento eliminato', el: el || null, esegui: async () => chk(await state.sb.from('conto_movimenti').delete().eq('id', id)) });
  }



  /* ---------- dividere un movimento in due parti (es. bonifico di 500 €: 260 partita di giro + 240 oblazione) ----------
   * Il movimento originale tiene la prima parte (e la sua impronta, così i reimport non creano doppioni); la seconda
   * parte diventa un movimento a sé, con riferimento «divisione:<id originale>». Il totale e i saldi non cambiano. */
  const RIF_DIV = 'divisione:';
  const figlioDi = (x) => (String(x.riferimento_banca || '').startsWith(RIF_DIV) ? String(x.riferimento_banca).slice(RIF_DIV.length) : null);
  const figli = (x) => cs.mov.filter((m) => m.riferimento_banca === RIF_DIV + x.id);

  function apriDividi(mov, P) {
    const tot = Math.abs(Number(mov.importo)), segno = Number(mov.importo) < 0 ? -1 : 1;
    const tipo = segno > 0 ? 'entrata' : 'uscita';
    const lista = catPerTipo(tipo, true);
    const sel = (id, val) => `<select id="${id}" name="${id}"><option value="">— nessuna —</option>${P.opzioni(lista.map((k) => ({ v: k.id, t: k.nome })), val || '')}</select>`;
    const corpo = `<div class="form-grid">
      <div class="f"><div class="kv"><div><span>Data</span><b>${fmtData(mov.data_operazione)}</b></div><div><span>Importo</span><b>${P.eur(mov.importo)}</b></div></div><div class="hint mt-6">${esc(mov.descrizione)}</div></div>
      <div class="f s4"><label for="dv-imp1">Prima parte (€)</label><input id="dv-imp1" name="imp1" inputmode="decimal" placeholder="es. 260,00"></div>
      <div class="f s8"><label for="dv-cat1">Categoria della prima parte</label>${sel('dv-cat1', mov.categoria_id)}</div>
      <div class="f s4"><label for="dv-imp2">Seconda parte (€)</label><input id="dv-imp2" name="imp2" readonly style="background:var(--bg)"></div>
      <div class="f s8"><label for="dv-cat2">Categoria della seconda parte</label>${sel('dv-cat2', '')}</div>
      ${campo('nota', 'Nota (motivo della divisione)', '', { cls: 's12', ph: 'es. Serretti: 260 € restituiti dal GOI, 240 € oblazione' })}
      <div class="f hint">Il totale resta ${P.eur(tot)} e il saldo del conto non cambia. Le due parti si possono riunire (amministratore).</div></div>`;
    const m = P.modal('Dividi il movimento in due parti', corpo, {
      conferma: 'Dividi',
      onSubmit: async (f, chiudi, errore) => {
        const p1 = P.leggiImporto(f.elements.imp1.value);
        if (!(p1 > 0) || p1 >= tot - 0.004) return errore('La prima parte deve essere maggiore di zero e minore di ' + P.eur(tot) + '.');
        const p2 = Math.round((tot - p1) * 100) / 100;
        const c1 = f.elements['dv-cat1'].value || null, c2 = f.elements['dv-cat2'].value || null;
        const nota = f.elements.nota.value.trim();
        chk(await state.sb.from('conto_movimenti').insert({
          conto: contoDi(mov), data_operazione: mov.data_operazione, data_valuta: mov.data_valuta || null, descrizione: mov.descrizione,
          importo: segno * p2, impronta: 'divisione-' + mov.id + '-' + uuid(), origine: 'manuale', riferimento_banca: RIF_DIV + mov.id,
          categoria_id: c2, fratello_id: mov.fratello_id || null, stato_riconciliazione: c2 ? 'riconciliato' : 'da_riconciliare',
          note: ('Parte (' + P.eur(p2) + ') di un movimento di ' + P.eur(tot) + (nota ? ' · ' + nota : '')).slice(0, 500),
        }));
        chk(await state.sb.from('conto_movimenti').update({ importo: segno * p1, categoria_id: c1, stato_riconciliazione: c1 ? 'riconciliato' : mov.stato_riconciliazione,
          note: ('Parte (' + P.eur(p1) + ') di un movimento di ' + P.eur(tot) + (nota ? ' · ' + nota : '') + (mov.note ? ' · ' + mov.note : '')).slice(0, 500) }).eq('id', mov.id));
        chiudi(); toast('Movimento diviso in ' + P.eur(p1) + ' + ' + P.eur(p2), 'ok'); L.route();
      },
    });
    const i1 = $('#dv-imp1', m.ov), i2 = $('#dv-imp2', m.ov);
    i1.addEventListener('input', () => { const v = P.leggiImporto(i1.value); i2.value = v > 0 && v < tot ? P.fmtInput(Math.round((tot - v) * 100) / 100) : ''; });
  }

  async function riunisci(mov) {
    const padreId = figlioDi(mov) || mov.id;
    const padre = cs.mov.find((m) => m.id === padreId), parti = cs.mov.filter((m) => m.riferimento_banca === RIF_DIV + padreId);
    if (!padre || !parti.length) throw new Error('Non trovo tutte le parti di questo movimento (forse sono in un altro anno).');
    const tot = Math.round((Number(padre.importo) + parti.reduce((a, m) => a + Number(m.importo), 0)) * 100) / 100;
    if (!(await window.LemmiDialogo.chiedi('Riunire le parti del movimento?\nTorna un solo movimento di ' + L.eur(tot) + ' con la categoria della prima parte.', { ok: 'Riunisci' }))) return;
    chk(await state.sb.from('conto_movimenti').update({ importo: tot, note: null }).eq('id', padre.id));
    chk(await state.sb.from('conto_movimenti').delete().in('id', parti.map((m) => m.id)));
    toast('Parti riunite', 'ok'); L.route();
  }

  /* ---------- estratti conto conservati (archivio «estratti-conto», script 59) ---------- */
  const ARCH_ESTRATTI = 'estratti-conto';
  const MIME_ESTRATTO = { pdf: 'application/pdf', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', txt: 'text/plain' };
  const nomeArchivio = (n) => String(n || 'estratto').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120);
  // salva il file appena importato; se lo stesso file (nome e dimensione) è già conservato non lo ricarica
  async function salvaFileEstratto(file, importId, conto, an) {
    if (!file || !importId) return '';
    const ok = (t) => `<div class="notice mt-10" style="background:var(--ok-bg);color:var(--ok)">${t}</div>`;
    const ko = (t) => `<div class="notice bad mt-10">${t}</div>`;
    try {
      const gia = await state.sb.from('import_estratti').select('id,file_path').eq('nome_file', file.name).eq('dimensione', file.size).not('file_path', 'is', null).neq('id', importId).limit(1);
      if (gia.error) throw gia.error;
      if (gia.data && gia.data.length) {
        chk(await state.sb.from('import_estratti').update({ file_path: gia.data[0].file_path, conto, dimensione: file.size }).eq('id', importId));
        return ok('Il file era già conservato nell’archivio degli estratti: non è stato salvato una seconda volta.');
      }
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const tipo = file.type || MIME_ESTRATTO[ext] || 'application/octet-stream';
      const anno = (an && an.movimenti && an.movimenti.length ? String(an.movimenti[0].data_operazione).slice(0, 4) : String(new Date().getFullYear()));
      const path = nomeArchivio(conto) + '/' + anno + '/' + importId + '_' + nomeArchivio(file.name);
      const up = await state.sb.storage.from(ARCH_ESTRATTI).upload(path, file, { contentType: tipo, upsert: false });
      if (up.error) throw up.error;
      chk(await state.sb.from('import_estratti').update({ file_path: path, file_tipo: tipo, dimensione: file.size, conto }).eq('id', importId));
      return ok('File dell’estratto conservato nell’archivio privato («Estratti salvati»).');
    } catch (e) {
      const t = String((e && e.message) || e);
      if (/bucket not found|file_path|column|schema cache/i.test(t)) return ko('<b>Il file non è stato conservato:</b> esegui lo script sql/lemmi_aggiornamento_59.sql nell’editor SQL di Supabase. I movimenti sono stati importati comunque.');
      return ko('<b>Il file non è stato conservato:</b> ' + esc(messaggioErrore(e)) + '. I movimenti sono stati importati comunque.');
    }
  }

  async function apriEstratti(P) {
    let righe;
    try { righe = chk(await state.sb.from('import_estratti').select('*').order('creato_il', { ascending: false })); }
    catch (e) { toast(messaggioErrore(e), 'bad'); return; }
    const conFile = righe.some((r) => 'file_path' in r);
    const kb = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
    const corpo = `${conFile ? '' : '<div class="notice bad m-b14">Per conservare i file degli estratti esegui lo script sql/lemmi_aggiornamento_59.sql nell’editor SQL di Supabase.</div>'}
      <p class="muted mt-0">Ogni importazione dell’estratto conto, dalla più recente. Gli estratti importati prima della versione 0.77.0 non hanno il file: puoi reimportarli (i movimenti non si duplicano) per conservarlo.</p>
      <div class="table-wrap"><table><thead><tr><th>Importato il</th><th>File</th><th>Conto</th><th>Periodo</th><th class="num">Movimenti nuovi</th><th></th></tr></thead><tbody>
      ${righe.length ? righe.map((r) => `<tr><td>${fmtData(r.creato_il)}</td><td><b>${esc(r.nome_file)}</b>${r.dimensione ? `<div class="hint">${kb(r.dimensione)}</div>` : ''}</td><td>${esc(r.conto || '—')}</td>
        <td>${r.periodo_dal ? fmtData(r.periodo_dal) + ' – ' + fmtData(r.periodo_al) : '—'}</td><td class="num">${r.righe_nuove == null ? '—' : Number(r.righe_nuove)} / ${Number(r.righe_totali || 0)}</td>
        <td class="act">${r.file_path ? `<button class="btn ghost small" type="button" data-est="${esc(r.id)}">Scarica</button>${isAdmin() ? ` <button class="btn danger small" type="button" data-estdel="${esc(r.id)}">Elimina file</button>` : ''}` : '<span class="muted">file non conservato</span>'}</td></tr>`).join('')
        : '<tr><td colspan="6"><div class="empty">Nessun estratto importato.</div></td></tr>'}</tbody></table></div>`;
    const m = P.modal('Estratti conto salvati', corpo, { senzaConferma: true });
    $('.modal', m.ov).classList.add('wide');
    $$('[data-est]', m.ov).forEach((b) => b.addEventListener('click', async () => {
      const r = righe.find((x) => x.id === b.dataset.est);
      try {
        const d = await state.sb.storage.from(ARCH_ESTRATTI).download(r.file_path);
        if (d.error) throw d.error;
        const url = URL.createObjectURL(d.data), a = document.createElement('a');
        a.href = url; a.download = r.nome_file || 'estratto'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      } catch (e) { toast(messaggioErrore(e), 'bad'); }
    }));
    $$('[data-estdel]', m.ov).forEach((b) => b.addEventListener('click', async () => {
      const r = righe.find((x) => x.id === b.dataset.estdel);
      if (!(await window.LemmiDialogo.chiedi('Eliminare il file «' + r.nome_file + '» dall’archivio degli estratti?\n\nI movimenti importati restano nel Conto di Loggia: si cancella solo il file conservato.', { elimina: true }))) return;
      try {
        const altri = righe.filter((x) => x.id !== r.id && x.file_path === r.file_path);
        if (!altri.length) { const rm = await state.sb.storage.from(ARCH_ESTRATTI).remove([r.file_path]); if (rm.error) throw rm.error; }
        chk(await state.sb.from('import_estratti').update({ file_path: null }).eq('id', r.id));
        toast('File eliminato', 'ok'); m.chiudi(); apriEstratti(P);
      } catch (e) { toast(messaggioErrore(e), 'bad'); }
    }));
  }

  /* ---------- import dell'estratto conto ---------- */
  async function apriImporta(P) {
    try { await L.libreria('xlsx'); } catch (e) { toast(e.message, 'bad'); return; }
    if (!E) { toast('Lettore degli estratti conto non caricato: ricarica la pagina.', 'bad'); return; }
    let an = null; let nomeFile = ''; let fileScelto = null;
    const corpo = `<div class="form-grid">
      <div class="f"><label for="i-file">File dell’estratto conto (PDF di BancoPosta, oppure .xls, .xlsx o .csv)</label><input id="i-file" class="vis" type="file" accept=".pdf,.xls,.xlsx,.csv,.txt"></div>
      <div class="f s6"><label for="i-conto">Conto a cui appartiene l’estratto</label><select id="i-conto">${contiNoti().map((k) => `<option>${esc(k)}</option>`).join('')}</select></div>
      <div class="f s6 hint self-end" id="i-conto-h">Viene riconosciuto dal file quando possibile; controllalo prima di importare.</div>
      <div class="f hint">I movimenti già importati in precedenza vengono riconosciuti e non si duplicano. Il file originale viene conservato nell’archivio privato degli estratti conto (pulsante «Estratti salvati»).</div>
      <div class="f" id="i-esito"></div></div>`;
    const m = P.modal('Importa estratto conto', corpo, {
      conferma: 'Importa i movimenti',
      onSubmit: async (f, chiudi, errore) => {
        if (!an || !an.movimenti.length) return errore('Scegli un file e controlla che i movimenti siano stati riconosciuti.');
        // senza lo script dell'aggiornamento 38 i movimenti non saprebbero a quale conto appartengono
        const prova = await state.sb.from('v_conto_movimenti').select('conto,giroconto').limit(1);
        if (prova.error) return errore('Prima esegui lo script sql/lemmi_aggiornamento_38.sql nell’editor SQL di Supabase (conti BancoPosta e BNL), poi riprova.');
        if (an.verifica && !an.verifica.ok && !($('#i-forza', m.ov) && $('#i-forza', m.ov).checked)) return errore('I movimenti non quadrano con i totali dell’estratto: controlla il file oppure spunta «Importa comunque».');
        const nuove = categorieMancanti(an.movimenti);
        if (nuove.length) { const cr = chk(await state.sb.from('categorie_movimento').insert(nuove).select('*')); cs.cat = cs.cat.concat(cr); }
        const conto = $('#i-conto', m.ov).value || 'BancoPosta';
        // l'impronta dei movimenti BancoPosta resta quella di prima (così i reimport non creano doppioni)
        const righe = an.movimenti.map((x) => { const k = suggerisciCategoria(x); return Object.assign({}, x, { conto, impronta: conto === 'BancoPosta' ? x.impronta : conto + '|' + x.impronta, categoria_id: k ? k.id : null }); });
        const auto = righe.filter((x) => x.categoria_id).length;
        const r = chk(await state.sb.rpc('importa_movimenti', { p_nome_file: nomeFile, p_righe: righe }));
        const extra = await collegaAutomatico(righe, an, conto);
        const salvato = await salvaFileEstratto(fileScelto, r.import_id, conto, an);
        chiudi();
        P.avviso('Estratto conto importato', `<div class="kv"><div><span>Movimenti nuovi</span><b>${Number(r.righe_nuove)}</b></div><div><span>Già presenti (ignorati)</span><b>${Number(r.righe_gia_presenti)}</b></div><div><span>Categorizzati in automatico</span><b>${auto}</b></div></div>
          <div class="notice mt-14">Ora assegna una categoria alle uscite rimaste e collega i bonifici dei Fratelli ai versamenti con «Collega versamento».</div>${salvato}${extra}`);
        L.route();
      },
    });
    const esito = $('#i-esito', m.ov);

    const verificaBanca = () => {
      const v = an.verifica, b = an.banca;
      if (v.ok) return `<div class="notice" style="margin-top:10px;background:var(--ok-bg);color:var(--ok)"><b>Quadra con l’estratto della banca</b> (${v.verificati.join(', ')}): entrate ${P.eur(v.entrate)}, uscite ${P.eur(v.uscite)}${b.saldoFinale !== null ? ', saldo finale ' + P.eur(b.saldoFinale) : ''}.</div>`;
      return `<div class="notice bad mt-10"><b>Attenzione: i movimenti letti non quadrano con i totali dell’estratto.</b> ${v.falliti.length ? 'Non tornano: ' + v.falliti.join(', ') + '. ' : ''}${v.senzaTotali ? 'Nel file non ho trovato i totali per il controllo. ' : ''}Letto: entrate ${P.eur(v.entrate)}, uscite ${P.eur(v.uscite)}.
        <label style="display:flex;gap:6px;align-items:center;font-weight:500;margin-top:8px"><input type="checkbox" id="i-forza"> Importa comunque (dopo aver controllato i movimenti)</label></div>`;
    };
    const disegna = () => {
      const r = E.riepilogo(an.movimenti);
      const opt = (sel) => `<option value="">— nessuna —</option>${an.etichette.map((t, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${E.lettera(i)} · ${esc(t)}</option>`).join('')}`;
      const mp = an.mappa;
      esito.innerHTML = `
        ${an.movimenti.length
          ? `<div class="notice" style="background:var(--ok-bg);color:var(--ok)"><b>${r.righe} movimenti</b> dal ${fmtData(r.dal)} al ${fmtData(r.al)} · entrate ${P.eur(r.entrate)} · uscite ${P.eur(r.uscite)}${an.scartate ? ` · ${an.scartate} righe non valide ignorate (totali, intestazioni…)` : ''}</div>`
          : '<div class="notice bad">Non sono riuscito a riconoscere i movimenti: indica qui sotto quali colonne contengono data e importo.</div>'}
        ${an.pdf ? '' : `<details ${an.movimenti.length ? '' : 'open'} class="mt-10"><summary class="lnk">Controlla il riconoscimento delle colonne</summary>
          <div class="form-grid mt-12">
            <div class="f s4"><label for="k-riga">Riga delle intestazioni</label><input id="k-riga" type="number" min="1" max="200" value="${an.rigaIntestazione + 1}"></div>
            <div class="f s4"><label for="k-data">Data dell’operazione</label><select id="k-data">${opt(mp.data)}</select></div>
            <div class="f s4"><label for="k-valuta">Data valuta</label><select id="k-valuta">${opt(mp.valuta)}</select></div>
            <div class="f s4"><label for="k-d1">Descrizione</label><select id="k-d1">${opt(mp.descrizione[0] === undefined ? null : mp.descrizione[0])}</select></div>
            <div class="f s4"><label for="k-d2">Descrizione (seconda colonna)</label><select id="k-d2">${opt(mp.descrizione[1] === undefined ? null : mp.descrizione[1])}</select></div>
            <div class="f s4"><label for="k-saldo">Saldo</label><select id="k-saldo">${opt(mp.saldo)}</select></div>
            <div class="f s4"><label for="k-imp">Importo (con segno)</label><select id="k-imp">${opt(mp.importo)}</select></div>
            <div class="f s4"><label for="k-dare">Dare / uscite</label><select id="k-dare">${opt(mp.dare)}</select></div>
            <div class="f s4"><label for="k-avere">Avere / entrate</label><select id="k-avere">${opt(mp.avere)}</select></div>
            <div class="f hint">Usa «Importo» se la banca ha una sola colonna con il segno, oppure «Dare» e «Avere» se sono separate.</div></div></details>`}
        ${an.verifica ? verificaBanca() : ''}
        ${an.movimenti.length ? `<div class="table-wrap mt-12"><table><thead><tr><th>Data</th><th>Descrizione</th><th>Categoria suggerita</th><th class="num">Importo</th></tr></thead><tbody>
          ${an.movimenti.slice(0, 6).map((x) => { const cn = nomeCategoriaSuggerita(x); return `<tr><td>${fmtData(x.data_operazione)}</td><td>${esc(x.descrizione.length > 110 ? x.descrizione.slice(0, 107) + '…' : x.descrizione)}</td><td>${cn ? esc(cn) + (catPerNome(cn) ? '' : ' <span class="badge info">nuova</span>') : '<span class="muted">—</span>'}</td><td class="num">${P.eur(x.importo)}</td></tr>`; }).join('')}
          ${an.movimenti.length > 6 ? `<tr><td colspan="4" class="muted">… e altri ${an.movimenti.length - 6} movimenti</td></tr>` : ''}</tbody></table></div>` : ''}`;
      if (!an.pdf) $$('select, input', esito).forEach((el) => el.addEventListener('change', ricalcola));
    };

    const ricalcola = () => {
      const g = (id) => { const v = $('#' + id, esito).value; return v === '' ? null : Number(v); };
      const riga = Math.max(0, (Number($('#k-riga', esito).value) || 1) - 1);
      const mappa = { data: g('k-data'), valuta: g('k-valuta'), descrizione: [g('k-d1'), g('k-d2')].filter((x) => x !== null), importo: g('k-imp'), dare: g('k-dare'), avere: g('k-avere'), saldo: g('k-saldo'), riferimento: null };
      const etichette = (an.griglia[riga] || []).map((c, i) => (String(c).trim() ? String(c).trim() : 'Colonna ' + E.lettera(i)));
      const { movimenti, scartate } = E.estrai(an.griglia, riga, mappa);
      an = Object.assign({}, an, { rigaIntestazione: riga, mappa, etichette: etichette.length ? etichette : an.etichette, movimenti, scartate, verifica: E.verificaSaldi(movimenti, an.banca) });
      disegna();
    };

    $('#i-file', m.ov).addEventListener('change', async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      nomeFile = file.name; fileScelto = file;
      esito.innerHTML = '<div class="loading" style="padding:20px"><span class="spin"></span></div>';
      try {
        if (/\.pdf$/i.test(file.name)) {
          if (!window.LemmiEstrattoPdf) throw new Error('Modulo di lettura PDF non caricato: ricarica la pagina.');
          const r = await window.LemmiEstrattoPdf.leggi(await file.arrayBuffer(), await caricaPdfJs());
          if (!r.movimenti.length) throw new Error('Non ho trovato movimenti nel PDF: è l’estratto conto BancoPosta originale? In alternativa usa il file Excel o CSV.');
          an = { pdf: true, movimenti: r.movimenti, scartate: 0, verifica: r.verifica, banca: Object.assign({ conto: 'BancoPosta' }, r.banca), griglia: [], etichette: [], mappa: { descrizione: [] }, rigaIntestazione: 0 };
        } else {
          const griglia = E.leggiFile(await file.arrayBuffer(), file.name);
          an = E.analizza(griglia);
        }
        const riconosciuto = an.banca && an.banca.conto;
        if (riconosciuto) {
          const sel = $('#i-conto', m.ov);
          if (![...sel.options].some((o) => o.value === riconosciuto)) sel.insertAdjacentHTML('beforeend', `<option>${esc(riconosciuto)}</option>`);
          sel.value = riconosciuto;
          $('#i-conto-h', m.ov).textContent = 'Riconosciuto dal file: ' + riconosciuto + '.';
        }
        disegna();
      } catch (e) {
        an = null;
        esito.innerHTML = `<div class="notice bad">Impossibile leggere il file: ${esc(e.message || e)}</div>`;
      }
    });
  }

  /* ---------- categoria di un movimento ---------- */
  /* ---------- eventi, bussanti e saldi (script lemmi_tesoreria_2.sql) ---------- */
  const nomeEvento = (id) => { const e = cs.eventi.find((x) => x.id === id); return e ? e.nome : ''; };
  const nomeBussante = (id) => { const b = cs.bussanti.find((x) => x.id === id); return b ? b.cognome + ' ' + b.nome : ''; };
  const paroleChiave = (ev) => String(ev.parole_chiave || '').split(',').map((t) => E.norm(t)).filter((t) => t.length >= 3);
  const eventoPerTesto = (descr) => { const d = E.norm(descr); return cs.eventi.find((ev) => paroleChiave(ev).some((k) => d.includes(k))) || null; };
  function bussantePerTesto(descr) {
    const d = ' ' + E.norm(descr).replace(/[^a-z0-9 ]/g, ' ') + ' ';
    const t = cs.bussanti.filter((b) => d.includes(' ' + E.norm(b.cognome).replace(/[^a-z0-9 ]/g, ' ') + ' ') && d.includes(' ' + E.norm(b.nome).replace(/[^a-z0-9 ]/g, ' ') + ' '));
    return t.length === 1 ? t[0] : null;
  }
  const CAT_BUSSANTI = ['Quote di ingresso bussanti', 'Quota di ammissione GOI (bussanti)'];

  async function aggiornaPerImpronte(campo, valore, impronte) {
    for (let i = 0; i < impronte.length; i += 80) chk(await state.sb.from('conto_movimenti').update({ [campo]: valore }).in('impronta', impronte.slice(i, i + 80)));
  }
  /* Dopo l'importazione: assegna gli eventi (parole chiave), collega i versamenti dei bussanti e registra i saldi della banca */
  async function collegaAutomatico(righe, an, conto) {
    let html = '';
    try {
      if (cs.tesoreria2) {
        const perEvento = {}, perBussante = {};
        righe.forEach((x) => {
          const ev = eventoPerTesto(x.descrizione); if (ev) (perEvento[ev.id] = perEvento[ev.id] || []).push(x.impronta);
          const r = regolaPer(x);
          if (r && CAT_BUSSANTI.includes(r.cat)) { const b = bussantePerTesto(x.descrizione); if (b) (perBussante[b.id] = perBussante[b.id] || []).push(x.impronta); }
        });
        for (const id of Object.keys(perEvento)) await aggiornaPerImpronte('evento_id', id, perEvento[id]);
        for (const id of Object.keys(perBussante)) await aggiornaPerImpronte('bussante_id', id, perBussante[id]);
        const nEv = Object.values(perEvento).reduce((a, l) => a + l.length, 0), nBu = Object.values(perBussante).reduce((a, l) => a + l.length, 0);
        if (nEv || nBu) html += `<div class="kv mt-12"><div><span>Assegnati a un evento</span><b>${nEv}</b></div><div><span>Collegati a un bussante</span><b>${nBu}</b></div></div>`;
      }
    } catch (e) { html += `<div class="notice mt-12">Collegamenti automatici non riusciti: ${esc(messaggioErrore(e))}</div>`; }
    try {
      if (an.banca && (an.pdf || (an.verifica && an.verifica.ok))) {
        const fonte = an.pdf ? 'estratto PDF' : 'estratto ' + conto;
        const sal = [];
        if (an.banca.saldoIniziale !== null && an.banca.dataSaldoIniziale) sal.push({ conto, data: an.banca.dataSaldoIniziale, saldo: an.banca.saldoIniziale, fonte });
        if (an.banca.saldoFinale !== null && an.banca.dataSaldoFinale) sal.push({ conto, data: an.banca.dataSaldoFinale, saldo: an.banca.saldoFinale, fonte });
        if (sal.length) chk(await state.sb.from('conto_saldi').upsert(sal, { onConflict: 'conto,data' }));
        if (sal.length) html += `<div class="kv mt-12">${sal.map((x) => `<div><span>Saldo ${esc(conto)} al ${fmtData(x.data)}</span><b>${L.eur ? L.eur(x.saldo) : x.saldo}</b></div>`).join('')}</div>`;
      }
    } catch (e) { /* senza la tabella dei saldi il Cruscotto userà solo i movimenti */ }
    return html;
  }

  function apriEvento(mov, P) {
    if (!mov) return;
    const corpo = `<div class="form-grid">
      <div class="f"><div class="kv"><div><span>Movimento</span><b>${esc(mov.descrizione.length > 90 ? mov.descrizione.slice(0, 87) + '…' : mov.descrizione)}</b></div><div><span>Importo</span><b>${P.eur(mov.importo)}</b></div></div></div>
      <div class="f s6"><label for="ev-sel">Evento</label><select id="ev-sel" name="evento"><option value="">— nessuno —</option>${cs.eventi.map((x) => `<option value="${esc(x.id)}" ${x.id === mov.evento_id ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}<option value="_nuovo">+ Nuovo evento…</option></select></div>
      <div class="f s6 hidden" id="ev-nw"><label for="ev-nome">Nome del nuovo evento</label><input id="ev-nome" name="nuovo" placeholder="es. Festa della Luce 2026"></div>
      ${cs.bussanti.length ? `<div class="f"><label for="ev-bus">Bussante a cui riferire il movimento (facoltativo)</label><input id="ev-bus" name="bussante" list="dl-ev-bus" autocomplete="off" value="${esc(mov.bussante_id ? nomeBussante(mov.bussante_id) : '')}" placeholder="Scrivi il cognome e scegli dall’elenco"><datalist id="dl-ev-bus">${cs.bussanti.map((b) => `<option value="${esc(b.cognome + ' ' + b.nome)}"></option>`).join('')}</datalist></div>` : ''}</div>`;
    const m = P.modal('Evento e bussante', corpo, {
      onSubmit: async (f, chiudi, errore) => {
        let evento_id = f.elements.evento.value || null;
        if (evento_id === '_nuovo') {
          const nome = f.elements.nuovo.value.trim();
          if (!nome) return errore('Indica il nome del nuovo evento.');
          const cr = chk(await state.sb.from('eventi_conto').insert({ nome }).select('*'));
          evento_id = cr[0].id;
        }
        let bussante_id = null;
        if (f.elements.bussante) {
          const t = E.norm(f.elements.bussante.value);
          if (t) {
            const b = cs.bussanti.find((x) => E.norm(x.cognome + ' ' + x.nome) === t || E.norm(x.nome + ' ' + x.cognome) === t);
            if (!b) return errore('Bussante non trovato: scegli dall’elenco oppure lascia vuoto.');
            bussante_id = b.id;
          }
        }
        chk(await state.sb.from('conto_movimenti').update({ evento_id, bussante_id }).eq('id', mov.id));
        chiudi(); toast('Movimento aggiornato', 'ok'); L.route();
      },
    });
    const sel = m.f.elements.evento;
    sel.addEventListener('change', () => $('#ev-nw', m.f).classList.toggle('hidden', sel.value !== '_nuovo'));
  }

  function totaliEvento(id) {
    const l = cs.mov.filter((x) => x.evento_id === id);
    const ent = l.filter((x) => Number(x.importo) > 0).reduce((a, x) => a + Number(x.importo), 0);
    const usc = l.filter((x) => Number(x.importo) < 0).reduce((a, x) => a - Number(x.importo), 0);
    return { n: l.length, ent, usc, ris: ent - usc };
  }

  function apriEventi(P) {
    const righe = cs.eventi.map((ev) => { const t = totaliEvento(ev.id); return `<tr><td><b>${esc(ev.nome)}</b>${ev.data_evento ? `<div class="hint">${fmtData(ev.data_evento)}</div>` : ''}${ev.parole_chiave ? `<div class="hint">Parole chiave: ${esc(ev.parole_chiave)}</div>` : ''}</td>
      <td class="num">${t.n}</td><td class="num">${P.eur(t.ent)}</td><td class="num">${P.eur(t.usc)}</td><td class="num" style="color:${t.ris >= 0 ? 'var(--ok)' : 'var(--bad)'}"><b>${P.eur(t.ris)}</b></td>
      <td class="act"><button class="btn ghost small" data-ev-mod="${esc(ev.id)}">Modifica</button></td></tr>`; }).join('');
    const corpo = `<p class="muted mt-0">Un evento raggruppa entrate e uscite di una stessa occasione (agape, festa, cena) e ne mostra il risultato. Le <b>parole chiave</b> servono ad assegnare da soli i movimenti all’importazione (es. «festa della luce, bomarzo, villa grant»).</p>
      <div class="table-wrap"><table><thead><tr><th>Evento</th><th class="num">Mov.</th><th class="num">Entrate</th><th class="num">Uscite</th><th class="num">Risultato</th><th></th></tr></thead><tbody>
      ${righe || '<tr><td colspan="6"><div class="empty">Nessun evento: creane uno con «Nuovo evento».</div></td></tr>'}</tbody></table></div>
      <div class="actions mt-12"><button class="btn gold" type="button" data-ev-new>Nuovo evento</button><button class="btn ghost" type="button" data-ev-appl>Applica le parole chiave ai movimenti senza evento</button></div>`;
    const m = P.modal('Eventi del ' + P.pag.anno, corpo, { senzaConferma: true });
    $('[data-ev-new]', m.ov).onclick = () => { m.chiudi(); apriEventoForm(null, P); };
    $$('[data-ev-mod]', m.ov).forEach((b) => b.addEventListener('click', () => { m.chiudi(); apriEventoForm(cs.eventi.find((x) => x.id === b.dataset.evMod), P); }));
    $('[data-ev-appl]', m.ov).onclick = async () => {
      try {
        const per = {};
        cs.mov.filter((x) => !x.evento_id).forEach((x) => { const ev = eventoPerTesto(x.descrizione); if (ev) (per[ev.id] = per[ev.id] || []).push(x.id); });
        let n = 0;
        for (const id of Object.keys(per)) { chk(await state.sb.from('conto_movimenti').update({ evento_id: id }).in('id', per[id])); n += per[id].length; }
        m.chiudi(); toast(n ? n + (n === 1 ? ' movimento assegnato' : ' movimenti assegnati') : 'Nessun movimento da assegnare', 'ok'); L.route();
      } catch (e) { toast(messaggioErrore(e), 'bad'); }
    };
  }

  function apriEventoForm(ev, P) {
    const corpo = `<div class="form-grid">
      <div class="f s8"><label for="ef-nome">Nome <span class="req">*</span></label><input id="ef-nome" name="nome" value="${esc(ev ? ev.nome : '')}" placeholder="es. Festa della Luce 2026"></div>
      <div class="f s4"><label for="ef-data">Data</label><input id="ef-data" name="data" value="${esc(ev ? isoToIt(ev.data_evento) : '')}" data-date="1" inputmode="numeric" maxlength="10" placeholder="gg/mm/aaaa" autocomplete="off"></div>
      <div class="f s12"><label for="ef-kw">Parole chiave (separate da virgola)</label><input id="ef-kw" name="kw" value="${esc(ev ? ev.parole_chiave || '' : '')}" placeholder="es. festa della luce, bomarzo, villa grant"></div>
      <div class="f s12"><label for="ef-note">Note</label><input id="ef-note" name="note" value="${esc(ev ? ev.note || '' : '')}"></div></div>`;
    const extra = ev ? '<button class="btn danger" type="button" data-ef-del>Elimina evento</button>' : '';
    const m = P.modal(ev ? 'Modifica evento' : 'Nuovo evento', corpo, {
      extra,
      onSubmit: async (f, chiudi, errore) => {
        const nome = f.elements.nome.value.trim();
        if (!nome) return errore('Indica il nome dell’evento.');
        const d = itToIso(f.elements.data.value);
        if (d === 'ERR') return errore('Data non valida: usa gg/mm/aaaa.');
        const dati = { nome, data_evento: d, parole_chiave: f.elements.kw.value.trim() || null, note: f.elements.note.value.trim() || null };
        if (ev) chk(await state.sb.from('eventi_conto').update(dati).eq('id', ev.id)); else chk(await state.sb.from('eventi_conto').insert(dati));
        chiudi(); toast('Evento salvato', 'ok'); L.route();
      },
    });
    const del = $('[data-ef-del]', m.ov);
    if (del) del.onclick = () => {
      m.chiudi();
      L.eliminaConAnnulla({ domanda: 'Eliminare questo evento? I movimenti collegati restano.', messaggio: 'Evento eliminato (i movimenti restano)', esegui: async () => chk(await state.sb.from('eventi_conto').delete().eq('id', ev.id)) });
    };
  }

  /* riquadro "Pagamenti" nella scheda del bussante */
  L.bussanteExtra = L.bussanteExtra || [];
  L.bussanteExtra.push(async (v, id) => {
    const [mv, ct] = await Promise.all([
      state.sb.from('conto_movimenti').select('data_operazione,descrizione,importo,categoria_id').eq('bussante_id', id).order('data_operazione'),
      state.sb.from('categorie_movimento').select('id,nome'),
    ]);
    const righe = chk(mv), cat = {}; chk(ct).forEach((k) => { cat[k.id] = k.nome; });
    const eurFmt = { format: (x) => L.eur(x) };
    const ent = righe.filter((x) => Number(x.importo) > 0).reduce((a, x) => a + Number(x.importo), 0);
    const usc = righe.filter((x) => Number(x.importo) < 0).reduce((a, x) => a - Number(x.importo), 0);
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `<h2>Pagamenti del bussante <small>${righe.length}</small></h2>
      ${righe.length ? `<div class="table-wrap"><table><tbody>${righe.map((x) => `<tr><td>${fmtData(x.data_operazione)}</td><td>${esc(x.descrizione.length > 80 ? x.descrizione.slice(0, 77) + '…' : x.descrizione)}<div class="hint">${esc(cat[x.categoria_id] || '')}</div></td>
        <td class="num" style="color:${Number(x.importo) > 0 ? 'var(--ok)' : 'var(--bad)'}"><b>${eurFmt.format(Number(x.importo))}</b></td></tr>`).join('')}</tbody></table></div>
        <div class="kv mt-10"><div><span>Incassato dal bussante</span><b>${eurFmt.format(ent)}</b></div><div><span>Girato al GOI</span><b>${eurFmt.format(usc)}</b></div><div><span>Resta alla Loggia</span><b>${eurFmt.format(ent - usc)}</b></div></div>`
        : '<div class="empty"><div>Nessun bonifico collegato. In Conto di Loggia, il pulsante «Evento» di un movimento permette di riferirlo a questo bussante.</div></div>'}`;
    v.appendChild(card);
  });

  async function apriCategoria(mov, P) {
    const frat = await P.fratelliPag();
    const tipo = Number(mov.importo) > 0 ? 'entrata' : 'uscita';
    const lista = catPerTipo(tipo);
    const corpo = `<div class="form-grid">
      <div class="f"><div class="kv"><div><span>Data</span><b>${fmtData(mov.data_operazione)}</b></div><div><span>Importo</span><b>${P.eur(mov.importo)}</b></div></div><div class="hint mt-6">${esc(mov.descrizione)}</div></div>
      <div class="f s6"><label for="x-cat">Categoria</label><select id="x-cat" name="categoria"><option value="">— nessuna —</option>${P.opzioni(lista.map((k) => ({ v: k.id, t: k.nome })), mov.categoria_id)}</select></div>
      ${P.campoFratello(frat, { id: 'x-frat', label: 'Fratello interessato (es. rimborso)', req: false })}
      ${campo('note', 'Note', mov.note || '', { cls: 's12' })}
      <div class="f hint">${tipo === 'entrata' ? 'Per i versamenti dei Fratelli usa «Collega versamento». Qui si classificano le altre entrate (interessi, rimborsi…).' : 'Se manca la categoria che ti serve, creala da «Categorie».'}</div></div>`;
    const m = P.modal('Categoria del movimento', corpo, {
      onSubmit: async (f, chiudi, errore) => {
        const nome = f.elements.fratello.value.trim();
        const fid = nome ? P.idFratello(frat, nome) : null;
        if (nome && !fid) return errore('Fratello non trovato: scrivi il cognome e scegli dall’elenco, oppure lascia vuoto.');
        const cat = f.elements.categoria.value || null;
        chk(await state.sb.from('conto_movimenti').update({ categoria_id: cat, fratello_id: fid, note: f.elements.note.value.trim() || null, stato_riconciliazione: cat ? 'riconciliato' : 'da_riconciliare' }).eq('id', mov.id));
        chiudi(); toast('Movimento aggiornato', 'ok'); L.route();
      },
    });
    const att = frat.find((x) => x.id === mov.fratello_id);
    if (att) m.f.elements.fratello.value = att.cognome + ' ' + att.nome;
  }

  /* ---------- collega un bonifico a un versamento ---------- */
  async function apriCollega(mov, P) {
    const frat = await P.fratelliPag();
    const voci = P.pag.voci;
    const anno0 = Number(String(mov.data_operazione).slice(0, 4));
    const ric = riconosciFratello(frat, mov.descrizione, await caricaMemoria());
    const sug = ric ? ric.f : null;
    const corpo = `<div class="form-grid">
      <div class="f"><div class="kv"><div><span>Data</span><b>${fmtData(mov.data_operazione)}</b></div><div><span>Importo</span><b>${P.eur(mov.importo)}</b></div></div><div class="hint mt-6">${esc(mov.descrizione)}</div></div>
      ${P.campoFratello(frat, { wid: 'w-frat', id: 'l-frat' })}
      <div class="f s6"><label for="l-voce">Voce</label><select id="l-voce" name="voce">${P.opzioni(voci.map((x) => ({ v: x.id, t: x.nome })), '')}</select></div>
      <div class="f s4" id="w-anno"><label for="l-anno">Anno della quota</label><input id="l-anno" name="anno" inputmode="numeric" maxlength="4" value="${anno0}"></div>
      <div class="f s8" id="w-scad"><label for="l-scad">Scadenza da saldare</label><select id="l-scad" name="scadenza"></select></div>
      ${campo('note', 'Note', '', { cls: 's12' })}
      ${sug ? `<div class="f hint">Fratello riconosciuto ${ric.come === 'storico' ? 'dai bonifici simili già collegati' : 'dalla descrizione del bonifico'}: ${esc(sug.cognome + ' ' + sug.nome)}. Verifica che sia corretto.</div>` : ''}</div>`;
    const m = P.modal('Collega il bonifico a un versamento', corpo, {
      conferma: 'Registra il versamento',
      onSubmit: async (f, chiudi, errore) => {
        const v = voci.find((x) => x.id === f.elements.voce.value);
        if (!v) return errore('Scegli la voce.');
        let fid = null, anno = anno0, scad = null;
        if (v.personale) {
          fid = P.idFratello(frat, f.elements.fratello.value);
          anno = Number(f.elements.anno.value);
          if (!fid) return errore('Indica il nome del Fratello: scrivi il cognome e scegli dall’elenco.');
          if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) return errore('Anno non valido (4 cifre).');
          scad = f.elements.scadenza.value || null;
        }
        chk(await state.sb.rpc('riconcilia_con_versamento', { p_movimento: mov.id, p_voce: v.id, p_fratello: fid, p_anno: anno, p_scadenza: scad, p_note: f.elements.note.value.trim() || null }));
        chiudi(); toast('Versamento registrato e movimento riconciliato', 'ok'); L.route();
      },
    });
    const f = m.f;
    if (sug) f.elements.fratello.value = sug.cognome + ' ' + sug.nome;
    const aggiorna = () => {
      const v = voci.find((x) => x.id === f.elements.voce.value);
      const pers = v ? v.personale : true;
      ['w-anno', 'w-scad'].forEach((id) => $('#' + id, f).classList.toggle('hidden', !pers));
      f.elements.fratello.disabled = !pers;
      f.elements.fratello.placeholder = pers ? 'Scrivi il cognome e scegli dall’elenco' : 'Voce collettiva: non serve indicare il Fratello';
      if (!pers) { f.elements.fratello.value = ''; return; }
      const fid = P.idFratello(frat, f.elements.fratello.value);
      const aperte = P.pag.righe.filter((r) => r.fratello_id === fid && v && r.voce_codice === v.codice && r.anno === Number(f.elements.anno.value) && Number(r.residuo) > 0);
      f.elements.scadenza.innerHTML = '<option value="">— nessuna (acconto non collegato) —</option>' + aperte.map((r) =>
        `<option value="${esc(r.id)}">${fmtData(r.data_scadenza)}${r.rate_totali > 1 ? ' · rata ' + r.rata_n + '/' + r.rate_totali : ''} · residuo ${P.eur(r.residuo)}</option>`).join('');
      if (aperte.length === 1) f.elements.scadenza.value = aperte[0].id;
    };
    // se il Fratello è riconosciuto, propone la voce che ha una scadenza aperta
    if (sug) {
      const aperta = P.pag.righe.find((r) => r.fratello_id === sug.id && Number(r.residuo) > 0 && r.anno === anno0);
      const vv = aperta && voci.find((x) => x.codice === aperta.voce_codice);
      if (vv) f.elements.voce.value = vv.id;
    }
    ['voce', 'fratello', 'anno'].forEach((n) => f.elements[n].addEventListener('change', aggiorna));
    f.elements.fratello.addEventListener('input', aggiorna);
    f.elements.anno.addEventListener('input', aggiorna);
    aggiorna();
  }

  /* ---------- collegamento automatico dei bonifici dei Fratelli (script lemmi_aggiornamento_39.sql) ----------
   * Per ogni entrata da riconciliare: Fratello riconosciuto dal nome nella descrizione, scadenze aperte dell'anno
   * riempite in ordine di data (es. 600 € = rata 1 + rata 2). Si controlla l'elenco e si conferma. */
  async function apriCollegaAuto(P) {
    const frat = await P.fratelliPag();
    const mem = await caricaMemoria();
    const voci = P.pag.voci;
    const residui = {};
    P.pag.righe.forEach((r) => { residui[r.id] = Number(r.residuo); });
    const entrate = cs.mov.filter((x) => Number(x.importo) > 0 && x.stato_riconciliazione === 'da_riconciliare' && !x.giroconto)
      .sort((a, b) => String(a.data_operazione).localeCompare(String(b.data_operazione)));
    const proposte = [], aMano = [];
    entrate.forEach((mov) => {
      const ric = riconosciFratello(frat, mov.descrizione, mem);
      if (!ric) { aMano.push({ mov, motivo: 'Fratello non riconosciuto dal testo' }); return; }
      const fr = ric.f;
      const anno = Number(String(mov.data_operazione).slice(0, 4));
      const imp = Number(mov.importo);
      const aperte = P.pag.righe.filter((r) => r.fratello_id === fr.id && r.anno === anno && residui[r.id] > 0.004)
        .sort((a, b) => String(a.data_scadenza || '').localeCompare(String(b.data_scadenza || '')) || (a.rata_n - b.rata_n));
      if (!aperte.length) { aMano.push({ mov, motivo: fr.cognome + ' ' + fr.nome + ': nessuna scadenza aperta nel ' + anno }); return; }
      const codici = [...new Set(aperte.map((r) => r.voce_codice))];
      const tot = (c) => aperte.filter((r) => r.voce_codice === c).reduce((a, r) => a + residui[r.id], 0);
      const codice = codici.find((c) => aperte.some((r) => r.voce_codice === c && Math.abs(residui[r.id] - imp) < 0.005))
        || codici.find((c) => tot(c) >= imp - 0.004) || codici[0];
      const voce = voci.find((v) => v.codice === codice);
      if (!voce) { aMano.push({ mov, motivo: 'Voce non trovata' }); return; }
      let resto = imp; const parti = [];
      aperte.filter((r) => r.voce_codice === codice).forEach((r) => {
        if (resto <= 0.004) return;
        const q = Math.min(resto, residui[r.id]);
        residui[r.id] -= q; resto -= q;
        parti.push({ id: r.id, t: (r.rate_totali > 1 ? 'rata ' + r.rata_n + '/' + r.rate_totali : 'scad. ' + fmtData(r.data_scadenza)) + ' ' + P.eur(q) });
      });
      if (resto > 0.004) parti.push({ id: null, t: 'acconto ' + P.eur(resto) });
      proposte.push({ mov, fr, voce, anno, parti, storico: ric.come === 'storico' });
    });
    const breve = (t) => { t = String(t || ''); return t.length > 70 ? t.slice(0, 67) + '…' : t; };
    const corpo = `${proposte.length ? `<div class="hint mb-8">${proposte.length} bonifici con Fratello e scadenza riconosciuti: togli la spunta a quelli da non collegare, poi conferma. Quelli «da verificare» (Fratello riconosciuto dai bonifici simili del passato) vanno spuntati a mano.</div>
      <div class="table-wrap"><table><thead><tr><th></th><th>Data</th><th class="num">Importo</th><th>Fratello</th><th>Voce e ripartizione</th></tr></thead><tbody>
      ${proposte.map((p, i) => `<tr><td><input type="checkbox" data-pr="${i}" ${p.storico ? '' : 'checked'} aria-label="Collega"></td><td>${fmtData(p.mov.data_operazione)}</td><td class="num">${P.eur(p.mov.importo)}</td>
        <td><b>${esc(p.fr.cognome + ' ' + p.fr.nome)}</b>${p.storico ? ' <span class="badge warn" title="Il nome non compare nel bonifico: riconosciuto dai bonifici simili già collegati a lui">da verificare</span>' : ''}<div class="hint">${esc(breve(p.mov.descrizione))}</div></td><td>${esc(p.voce.nome)}<div class="hint">${esc(p.parti.map((x) => x.t).join(' + '))}</div></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="notice">Nessun bonifico da collegare in automatico.</div>'}
      ${aMano.length ? `<details class="mt-12"><summary class="lnk">${aMano.length} da collegare a mano con «Collega versamento»</summary><div class="table-wrap mt-8"><table><tbody>
        ${aMano.map((x) => `<tr><td>${fmtData(x.mov.data_operazione)}</td><td class="num">${P.eur(x.mov.importo)}</td><td>${esc(breve(x.mov.descrizione))}<div class="hint">${esc(x.motivo)}</div></td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
    const m = P.modal('Collega in automatico i bonifici dei Fratelli', corpo, {
      conferma: 'Collega i bonifici spuntati',
      onSubmit: async (f, chiudi, errore) => {
        const scelte = $$('[data-pr]', m.ov).filter((c) => c.checked).map((c) => proposte[Number(c.dataset.pr)]);
        if (!scelte.length) return errore('Nessun bonifico spuntato.');
        let fatti = 0; const errori = [];
        for (const p of scelte) {
          const r = await state.sb.rpc('riconcilia_ripartito', { p_movimento: p.mov.id, p_voce: p.voce.id, p_fratello: p.fr.id, p_anno: p.anno, p_scadenze: p.parti.filter((x) => x.id).map((x) => x.id), p_note: null });
          if (r.error) {
            if (/riconcilia_ripartito|schema cache|does not exist/i.test(r.error.message || '')) return errore('Prima esegui lo script sql/lemmi_aggiornamento_39.sql nell’editor SQL di Supabase, poi riprova.');
            errori.push(fmtData(p.mov.data_operazione) + ' ' + p.fr.cognome + ': ' + messaggioErrore(r.error));
          } else fatti++;
        }
        chiudi();
        P.avviso('Bonifici collegati', `<div class="kv"><div><span>Collegati</span><b>${fatti}</b></div><div><span>Da collegare a mano</span><b>${aMano.length + errori.length}</b></div></div>${errori.length ? `<div class="notice bad mt-12">${errori.map(esc).join('<br>')}</div>` : ''}`);
        L.route();
      },
    });
  }

  /* ---------- movimento inserito a mano ---------- */
  async function apriManuale(P) {
    const frat = await P.fratelliPag();
    const corpo = `<div class="form-grid">
      <div class="f s4"><label for="y-tipo">Tipo</label><select id="y-tipo" name="tipo"><option value="uscita">Uscita (spesa)</option><option value="entrata">Entrata</option></select></div>
      ${campo('data', 'Data', oggi(), { type: 'date', cls: 's4' })}
      ${campo('importo', 'Importo (€)', '', { cls: 's4', ph: 'es. 150,00' })}
      <div class="f s6"><label for="y-cat">Categoria</label><select id="y-cat" name="categoria"></select></div>
      ${P.campoFratello(frat, { id: 'y-frat', label: 'Fratello interessato (es. rimborso)', req: false })}
      ${campo('descrizione', 'Descrizione', '', { cls: 's12', ph: 'es. Rimborso trasferta Gran Loggia' })}
      ${campo('note', 'Note', '', { cls: 's12' })}
      <div class="f hint">Usa questa scheda solo per movimenti che non compaiono sull’estratto conto (per esempio spese pagate in contanti): quelli della banca si importano dal file.</div></div>`;
    const m = P.modal('Nuovo movimento', corpo, {
      conferma: 'Registra',
      onSubmit: async (f, chiudi, errore) => {
        const data = itToIso(f.elements.data.value);
        if (!data || data === 'ERR') return errore('Inserisci la data nel formato gg/mm/aaaa.');
        const imp = P.leggiImporto(f.elements.importo.value);
        if (imp === null || Number.isNaN(imp) || imp <= 0) return errore('Importo non valido: usa cifre, ad esempio 150 oppure 150,50.');
        const descr = f.elements.descrizione.value.trim();
        if (!descr) return errore('Scrivi una descrizione.');
        const nome = f.elements.fratello.value.trim();
        const fid = nome ? P.idFratello(frat, nome) : null;
        if (nome && !fid) return errore('Fratello non trovato: scrivi il cognome e scegli dall’elenco, oppure lascia vuoto.');
        const uscita = f.elements.tipo.value === 'uscita';
        chk(await state.sb.from('conto_movimenti').insert({
          data_operazione: data, descrizione: descr, importo: uscita ? -imp : imp, impronta: 'manuale-' + uuid(), origine: 'manuale',
          stato_riconciliazione: 'riconciliato', categoria_id: f.elements.categoria.value || null, fratello_id: fid, note: f.elements.note.value.trim() || null,
        }));
        chiudi(); toast('Movimento registrato', 'ok'); L.route();
      },
    });
    const f = m.f;
    const agg = () => { f.elements.categoria.innerHTML = '<option value="">— nessuna —</option>' + catPerTipo(f.elements.tipo.value).map((k) => `<option value="${esc(k.id)}">${esc(k.nome)}</option>`).join(''); };
    f.elements.tipo.addEventListener('change', agg);
    agg();
  }

  /* ---------- gestione delle categorie ---------- */
  function apriCategorie(P) {
    const corpo = `<div id="cg-lista"></div>
      <div class="form-grid" style="margin-top:16px;border-top:1px dashed var(--line);padding-top:14px">
        <div class="f s6"><label for="cg-nome">Nuova categoria</label><input id="cg-nome" placeholder="es. Spese di cancelleria"></div>
        <div class="f s3"><label for="cg-tipo">Tipo</label><select id="cg-tipo"><option value="uscita">Uscita (costo)</option><option value="entrata">Entrata</option><option value="giroconto">Esclusa dai totali (giroconto tra conti o partita di giro)</option></select></div>
        <div class="f s3"><label>&nbsp;</label><button class="btn gold" type="button" id="cg-add">Aggiungi</button></div></div>`;
    const m = P.modal('Categorie di entrate e costi', corpo, { senzaConferma: true });
    const lista = $('#cg-lista', m.ov);
    const err = $('[data-err]', m.ov);
    const disegna = () => {
      lista.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Categoria</th><th>Tipo</th><th></th></tr></thead><tbody>${cs.cat.map((k) => `<tr>
        <td><b>${esc(k.nome)}</b>${k.attiva ? '' : ' <span class="badge gray">disattivata</span>'}</td><td><span class="badge ${k.tipo === 'entrata' ? 'ok' : k.tipo === 'giroconto' ? 'info' : 'warn'}">${k.tipo === 'entrata' ? 'Entrata' : k.tipo === 'giroconto' ? (/partit[ae] di giro/i.test(k.nome) ? 'Partita di giro' : 'Giroconto') : 'Uscita'}</span></td>
        <td class="act"><button class="btn ghost small" type="button" data-ren="${esc(k.id)}">Rinomina</button> <button class="btn ghost small" type="button" data-tog="${esc(k.id)}">${k.attiva ? 'Disattiva' : 'Riattiva'}</button></td></tr>`).join('') || '<tr><td colspan="3"><div class="empty">Nessuna categoria.</div></td></tr>'}</tbody></table></div>`;
      $$('[data-ren]', lista).forEach((b) => b.addEventListener('click', async () => {
        const k = cs.cat.find((x) => x.id === b.dataset.ren);
        const nuovo = (window.prompt('Nuovo nome della categoria:', k.nome) || '').trim();
        if (!nuovo || nuovo === k.nome) return;
        await modifica(k.id, { nome: nuovo });
      }));
      $$('[data-tog]', lista).forEach((b) => b.addEventListener('click', async () => {
        const k = cs.cat.find((x) => x.id === b.dataset.tog);
        await modifica(k.id, { attiva: !k.attiva });
      }));
    };
    const ricarica = async () => { cs.cat = chk(await state.sb.from('categorie_movimento').select('*').order('nome')); disegna(); L.route(); };
    const modifica = async (id, dati) => { err.textContent = ''; try { chk(await state.sb.from('categorie_movimento').update(dati).eq('id', id)); await ricarica(); } catch (e) { err.textContent = messaggioErrore(e); } };
    $('#cg-add', m.ov).onclick = async () => {
      err.textContent = '';
      const nome = $('#cg-nome', m.ov).value.trim();
      if (!nome) { err.textContent = 'Scrivi il nome della categoria.'; return; }
      try { chk(await state.sb.from('categorie_movimento').insert({ nome, tipo: $('#cg-tipo', m.ov).value })); $('#cg-nome', m.ov).value = ''; toast('Categoria aggiunta', 'ok'); await ricarica(); }
      catch (e) { err.textContent = messaggioErrore(e); }
    };
    disegna();
  }

  L.tabsPagamenti.push({ id: 'conto', titolo: 'Conto di Loggia', ruoli: ['amministratore', 'venerabile', 'tesoriere'], senzaKpi: true, render });
})();
