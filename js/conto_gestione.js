/* Lemmi - Conto gestione (Tesoreria › Conto gestione): il «Conto riassuntivo Entrate ed Uscite» da inviare alla
 * Gran Segreteria con la relazione sui lavori (modulo F della circolare GOI sulle elezioni, modello 2026).
 * Regole di calcolo (decise dalla Loggia):
 *  - Capitazioni: versamenti dei Fratelli sulla voce Capitazione;
 *  - Quote iniz., promoz., ecc. e Quote per N.O. al G.O.I.: 260 € per ogni Fratello iniziato e per ogni passaggio di grado dell'anno;
 *  - Oblazioni ed eventuali quote di Loggia: quote di associazione meno 260 €, interessi, quote di agapi e feste, più le entrate scelte a mano;
 *  - Residuo gestioni precedenti: saldi di banca al 31/12 dell'anno prima;
 *  - Capitazioni al G.O.I.: bonifici al GOI con la dicitura «capitazione»;
 *  - Capitazioni al Collegio: bonifici al Collegio;
 *  - Spese locali: bonifici al Consiglio dei Maestri Venerabili;
 *  - il costo di ogni bonifico (commissioni), a qualsiasi titolo: Spese gestione;
 *  - Spese gestione: le altre uscite, scelte una per una da un elenco;
 *  - Tronco della Vedova: versamenti sulla voce Tronco; beneficenza dalle uscite con categoria di beneficenza.
 * Le correzioni a mano e le scelte delle spese si salvano nel database (tabella conto_gestione, script 61),
 * insieme al riepilogo finale che usa anche il pacchetto di insediamento. */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, $, $$, esc, chk, toast, messaggioErrore, oggi, fmtData } = L;

  const QUOTA_GOI = 260;
  const VOCI_ENT = [['capitazioni', 'Capitazioni'], ['quoteIniz', 'Quote iniziazioni, promozioni, ecc.'], ['oblazioni', 'Oblazioni ed eventuali quote di Loggia'], ['residuoPrec', 'Residuo gestioni precedenti']];
  const VOCI_USC = [['capGoi', 'Capitazioni al G.O.I.'], ['quoteNo', 'Quote per N.O. al G.O.I.'], ['capCollegio', 'Capitazioni al Collegio'], ['speseLocali', 'Spese locali'], ['speseGestione', 'Spese gestione']];
  const ALTRE = [['accLoggia', 'Accantonamenti (Loggia)'], ['troncoEntrate', 'Entrate del Tronco'], ['beneficenza', 'Beneficenza'], ['accTronco', 'Accantonamenti (Tronco)']];
  const ETICHETTA = Object.fromEntries(VOCI_ENT.concat(VOCI_USC, ALTRE));
  const COME = {
    capitazioni: 'Versamenti dei Fratelli registrati sulla voce Capitazione nell’anno.',
    quoteIniz: QUOTA_GOI + ' € per ogni Fratello iniziato e per ogni passaggio di grado dell’anno.',
    oblazioni: 'Quote di associazione meno i 260 € già nelle quote, interessi, quote di agapi e feste, più le altre entrate che porti in «Oblazioni» nella quadratura qui sotto; si può anche inserire un valore a mano.',
    residuoPrec: 'Somma dei saldi di banca di ogni conto al 31 dicembre dell’anno precedente (ultimo saldo registrato).',
    capGoi: 'Bonifici al GOI con la dicitura «capitazione».',
    quoteNo: QUOTA_GOI + ' € per ogni bussante iniziato e per ogni aumento di grado dell’anno.',
    capCollegio: 'Bonifici al Collegio.',
    speseLocali: 'Bonifici al Consiglio dei Maestri Venerabili (le commissioni dei bonifici vanno nelle spese di gestione).',
    speseGestione: 'Le altre uscite spuntate nell’elenco qui sotto.',
    accLoggia: 'Totale entrate meno totale uscite.',
    troncoEntrate: 'Versamenti registrati sulla voce Tronco della Vedova nell’anno.',
    beneficenza: 'Uscite con categoria di beneficenza.',
    accTronco: 'Entrate del Tronco meno beneficenza.',
  };
  const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
  // 1.234,56 sempre (l'italiano di serie non mette il punto sulle migliaia a 4 cifre)
  const fmt = (x) => { const v = r2(x), [i, d] = Math.abs(v).toFixed(2).split('.'); return (v < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d; };
  const leggi = (s) => { const t = String(s == null ? '' : s).trim().replace(/[€\s]/g, ''); if (!t) return 0; const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t); return Number.isFinite(n) ? n : 0; };
  const ok = async (p) => { try { return chk(await p); } catch (e) { return null; } };
  // commissioni dei bonifici, canoni e tenuta conto, imposta di bollo, servizi e home/internet banking
  const BANCA = /commission|canone|tenuta (del )?conto|spese (di |per )?(tenuta|bonific|incass|operazion|liquidazion)|imposta (di )?bollo|\bbollo\b|internet banking|home banking|\bbanking\b|(costo|costi|spese|canone|commissione) (del |dei |per )?servizi?o?|servizio (bancario|bonifico|conto|sms|notifiche)|competenze|spese bancarie|spese di tenuta conto/;
  // costo di un'operazione della banca: per categoria, oppure dalla descrizione che comincia con la voce di costo
  // (es. «COMMISSIONI ...», «CANONE ...», «IMPOSTA DI BOLLO ...», «COSTO BONIFICO ...»)
  const costoBanca = (x) => {
    const cat = norm(x.categoria), d = norm(x.descrizione);
    if (/tenuta conto|spese bancarie|commission|costi bancari/.test(cat)) return true;
    if (/^(commission|comm\.|costo|costi|spese|canone|imposta|bollo|competenze|addebito (canone|commission|spese)|internet banking|home banking)/.test(d)) return true;
    return /(commission|spese|costo)[a-z]* (su |per |del |di )?(bonific|postagir|giroconto|operazion)/.test(d) || BANCA.test(d) && !/bonifico (a|a favore|disposto|ordinato)|\bben(eficiario)?:/.test(d);
  };
  const FESTE = /agap|\bfest[ae]\b|festa della luce|solstizi|\bcena\b|pranzo|ristorant|banchett|catering|rinfresc|buffet|gala\b/;
  const nomeF = (f) => (f ? f.cognome + ' ' + f.nome : 'un Fratello');

  /* ---------- dati dell'anno e classificazione ---------- */
  async function raccogli(Y) {
    const sb = state.sb, dal = Y + '-01-01', al = Y + '-12-31';
    const [movTutti, vers, sal, fra, pas] = await Promise.all([
      ok(sb.from('v_conto_movimenti').select('*').gte('data_operazione', dal).lte('data_operazione', al).order('data_operazione')),
      ok(sb.from('v_versamenti_elenco').select('voce,importo,data_versamento,movimento_id').gte('data_versamento', dal).lte('data_versamento', al)),
      ok(sb.from('conto_saldi').select('*').lte('data', (Y - 1) + '-12-31').order('data', { ascending: false })),
      ok(sb.from('fratelli').select('id,cognome,nome,data_iniziazione,anno_iniziazione')),
      ok(sb.from('passaggi_grado').select('fratello_id,grado,anno,data')),
    ]);
    if (!movTutti) throw new Error('Non riesco a leggere il Conto di Loggia con i tuoi permessi.');
    const mov = movTutti.filter((x) => !x.giroconto);
    // giroconti tra i conti e partite di giro restano fuori; delle partite di giro si tiene il conto per la quadratura
    const partite = movTutti.filter((x) => x.giroconto && /partit[ae] di giro/i.test(x.categoria || ''));
    const uscite = mov.filter((x) => Number(x.importo) < 0);
    const testo = (x) => norm((x.descrizione || '') + ' ' + (x.categoria || ''));
    const goi = (x) => /\bg\.?\s?o\.?\s?i\b|grande oriente/.test(testo(x));
    const usati = new Set();
    const prendi = (filtro) => { const l = uscite.filter((x) => !usati.has(x.id) && filtro(x)); l.forEach((x) => usati.add(x.id)); return l; };
    const gruppi = {};
    // 1) costi della banca prima di tutto: la commissione di un bonifico (anche al GOI, al Collegio o al Consiglio)
    //    è sempre una spesa di gestione, non la voce del bonifico a cui si riferisce
    gruppi.banca = prendi(costoBanca);
    gruppi.beneficenza = prendi((x) => /benefic/.test(norm(x.categoria)));
    // agapi, feste e altri eventi non sono capitazioni anche se pagati al GOI, al Collegio o al Consiglio:
    // restano fuori dalle voci di capitazione e vanno nelle spese di gestione
    const festa = (x) => !!x.evento_id || FESTE.test(testo(x));
    // prima Consiglio e Collegio, poi il GOI: i loro bonifici possono citare anche il Grande Oriente
    gruppi.speseLocali = prendi((x) => !festa(x) && /consiglio|\bcons\.? (dei |d\.? ?)?(mm|maestri)/.test(testo(x)));
    gruppi.capCollegio = prendi((x) => !festa(x) && /collegio/.test(testo(x)));
    gruppi.capGoi = prendi((x) => !festa(x) && ((goi(x) && /capitazion/.test(testo(x))) || /versamento capitazioni al goi/.test(norm(x.categoria))));
    // tutte le altre uscite: da spuntare per «Spese gestione» (di base sì, tranne i bonifici al GOI, già conteggiati nelle quote per N.O.)
    // Fratello a cui si riferisce un movimento: collegato nel Conto di Loggia, oppure cognome nella descrizione
    const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cognomi = (fra || []).filter((f) => f.cognome && norm(f.cognome).length >= 3).map((f) => [f.id, new RegExp('\\b' + escRe(norm(f.cognome)) + '\\b')]);
    const trovaF = (x) => x.fratello_id || ((cognomi.find(([, re]) => re.test(norm(x.descrizione))) || [])[0]) || null;
    const altre = uscite.filter((x) => !usati.has(x.id)).map((x) => Object.assign({}, x, { base: festa(x) || !goi(x), goi: goi(x) && !festa(x), festa: festa(x), fratelloQuota: goi(x) && !festa(x) ? trovaF(x) : null }))
      .sort((a, b) => Number(a.importo) - Number(b.importo) || String(a.data_operazione).localeCompare(String(b.data_operazione)));   // dalla spesa più alta
    const anno = (d, a) => (d ? String(d).slice(0, 4) === String(Y) : Number(a) === Y);
    const iniziati = (fra || []).filter((f) => anno(f.data_iniziazione, f.anno_iniziazione));
    const perId = Object.fromEntries((fra || []).map((f) => [f.id, f]));
    const passaggi = (pas || []).filter((p) => anno(p.data, p.anno) && /compagno|maestro/.test(String(p.grado).toLowerCase()));
    const perVoce = (re) => (vers || []).filter((x) => re.test(norm(x.voce || ''))).reduce((a, x) => a + Number(x.importo), 0);
    // entrate del conto: quelle collegate a un versamento di capitazione o del Tronco sono già nel riassuntivo,
    // le altre si possono portare in «Oblazioni» o lasciare fuori (quadratura con il Conto di Loggia)
    const giaIn = {};
    (vers || []).forEach((v) => { if (v.movimento_id && /capitazion|tronco|vedova/.test(norm(v.voce))) giaIn[v.movimento_id] = /capitazion/.test(norm(v.voce)) ? 'Capitazioni' : 'Tronco della Vedova'; });
    // regole della Loggia per le entrate in «Oblazioni»: quote di associazione (meno i 260 € già nelle quote
    // iniziazioni e N.O.), interessi, quote di agapi e feste. Le altre restano fuori, salvo scelta a mano.
    const regola = (x) => {
      const t = testo(x), imp = Number(x.importo);
      if (/quot[ae] (di )?associazion|quot[ae] (di )?ingresso|iniziazion/.test(t)) return { base: 'oblazioni', valore: r2(Math.max(0, imp - QUOTA_GOI)), nota: 'quota di associazione: ' + fmt(imp) + ' − ' + QUOTA_GOI + ' già nelle quote', fratelloQuota: trovaF(x) };
      if (/interess/.test(t)) return { base: 'oblazioni', valore: imp, nota: 'interessi' };
      if (/riaccredit/.test(t)) return { base: 'oblazioni', valore: imp, nota: 'riaccredito' };
      if (/oblazion/.test(t)) return { base: 'oblazioni', valore: imp, nota: 'oblazione' };
      if (festa(x)) return { base: 'oblazioni', valore: imp, nota: 'agapi e feste' };
      return { base: '', valore: imp, nota: '' };
    };
    const entrate = mov.filter((x) => Number(x.importo) > 0).map((x) => Object.assign({}, x, { compresa: giaIn[x.id] || null }, regola(x)))
      .sort((a, b) => Number(b.importo) - Number(a.importo) || String(a.data_operazione).localeCompare(String(b.data_operazione)));
    const ultimi = {}; (sal || []).forEach((x) => { const k = x.conto || 'BancoPosta'; if (!ultimi[k]) ultimi[k] = x; });
    const somma = (l) => r2(l.reduce((a, x) => a - Number(x.importo), 0));
    return {
      Y, gruppi, altre, entrate, uscite, partite, fratelli: (fra || []).slice().sort((a, b) => nomeF(a).localeCompare(nomeF(b))),
      quoteBase: iniziati.map((f) => f.id).concat(passaggi.map((p) => p.fratello_id)),
      persone: { iniziati: iniziati.map(nomeF), passaggi: passaggi.map((p) => nomeF(perId[p.fratello_id]) + ' (' + String(p.grado).toLowerCase() + ')') },
      base: {
        capitazioni: r2(perVoce(/capitazion/)),
        quoteIniz: r2(QUOTA_GOI * (iniziati.length + passaggi.length)),
        oblazioni: 0,
        residuoPrec: r2(Object.values(ultimi).reduce((a, x) => a + Number(x.saldo), 0)),
        capGoi: somma(gruppi.capGoi), quoteNo: r2(QUOTA_GOI * (iniziati.length + passaggi.length)),
        capCollegio: somma(gruppi.capCollegio), speseLocali: somma(gruppi.speseLocali),
        troncoEntrate: r2(perVoce(/tronco|vedova/)), beneficenza: somma(gruppi.beneficenza),
      },
      info: { movimenti: mov.length, versamenti: vers ? vers.length : null, senzaSaldi: !sal || !sal.length, conti: Object.keys(ultimi) },
    };
  }

  // Fratelli per cui si contano le quote (iniziazioni, passaggi): scelti a mano, altrimenti calcolati
  const idsQuote = (dati, man) => (Array.isArray((man || {})._fratelliQuote) ? man._fratelliQuote : dati.quoteBase);
  // uscita al GOI per la quota (N.O.) di uno di questi Fratelli: è già nella voce «Quote per N.O.», non nelle spese
  const uscitaQuota = (x, ids) => !!(x.fratelloQuota && ids.includes(x.fratelloQuota));
  const sceltaEntrata = (x, scelte) => ((scelte || {})[x.id] !== undefined ? (scelte[x.id] === 'oblazioni' ? 'oblazioni' : '') : x.base);
  function totali(c, parziale) {
    const totEntrate = r2(VOCI_ENT.reduce((a, [k]) => a + (Number(c[k]) || 0), 0));
    const totUscite = r2(VOCI_USC.reduce((a, [k]) => a + (Number(c[k]) || 0), 0));
    const pareggio = r2(totEntrate + (Number(c.troncoEntrate) || 0));
    const diff = parziale ? 0 : r2(totUscite + (Number(c.accLoggia) || 0) + (Number(c.beneficenza) || 0) + (Number(c.accTronco) || 0) - pareggio);
    return { totEntrate, totUscite, pareggio, diff };
  }
  // valori finali: calcolati + scelte delle spese + correzioni a mano
  function valori(dati, salv) {
    const man = (salv && salv.valori) || {}, spese = (salv && salv.spese) || {};
    const c = Object.assign({}, dati.base);
    // Fratelli per cui si versano le quote (iniziazioni, passaggi): scelti a mano se indicati, altrimenti calcolati
    if (Array.isArray(man._fratelliQuote)) c.quoteIniz = c.quoteNo = r2(QUOTA_GOI * man._fratelliQuote.length);
    // entrate del conto portate in «Oblazioni» dalla quadratura
    const scelte = man._entrate || {};
    c.oblazioni = r2(dati.entrate.filter((x) => !x.compresa && sceltaEntrata(x, scelte) === 'oblazioni').reduce((a, x) => a + x.valore, 0));
    const ids = idsQuote(dati, man);
    c.speseGestione = r2(dati.gruppi.banca.concat(dati.altre.filter((x) => !uscitaQuota(x, ids) && (x.id in spese ? spese[x.id] : x.base))).reduce((a, x) => a - Number(x.importo), 0));
    Object.keys(man).forEach((k) => { if (k in ETICHETTA && k !== 'accLoggia' && k !== 'accTronco') c[k] = r2(man[k]); });
    const t = totali(c, true);
    c.accLoggia = 'accLoggia' in man ? r2(man.accLoggia) : r2(Math.max(0, t.totEntrate - t.totUscite));
    c.accTronco = 'accTronco' in man ? r2(man.accTronco) : r2(Math.max(0, c.troncoEntrate - c.beneficenza));
    return c;
  }

  async function leggiSalvato(Y) {
    const r = await state.sb.from('conto_gestione').select('*').eq('anno', Y).maybeSingle();
    if (r.error) { if (/conto_gestione|schema cache|does not exist/i.test(r.error.message || '')) return { mancaTabella: true }; throw r.error; }
    return r.data || null;
  }

  // valori per altri moduli (insediamento): il riepilogo salvato dal Tesoriere, altrimenti calcolo al momento
  async function perAnno(Y) {
    let s = null; try { s = await leggiSalvato(Y); } catch (e) { s = null; }
    if (s && s.riepilogo) return s.riepilogo;
    return valori(await raccogli(Y), s && !s.mancaTabella ? s : null);
  }

  /* ---------- PDF: modulo GOI 2026 «Conto riassuntivo Entrate ed Uscite» ---------- */
  async function pdf(anno, c) {
    await L.libreria('pdflib');
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const r = await fetch('templates/CONTO_GESTIONE.pdf');
    if (!r.ok) throw new Error('Modello CONTO_GESTIONE non trovato nella cartella templates.');
    const doc = await PDFDocument.load(new Uint8Array(await r.arrayBuffer()));
    const p = doc.getPages()[0], H = p.getHeight();
    const fh = await doc.embedFont(StandardFonts.Helvetica), fhb = await doc.embedFont(StandardFonts.HelveticaBold), ftb = await doc.embedFont(StandardFonts.TimesRomanBold);
    const bianco = rgb(1, 1, 1), nero = rgb(0.05, 0.05, 0.35);
    // anno del titolo («... 31 DICEMBRE 2026») e numero di pagina del fascicolo originale
    p.drawRectangle({ x: 401.5, y: H - 127.3, width: 26, height: 12, color: bianco });
    p.drawText(String(anno), { x: 402.1, y: H - 125.3, size: 12, font: ftb, color: rgb(0, 0, 0) });
    p.drawRectangle({ x: 280, y: H - 783, width: 36, height: 12, color: bianco });
    // importi: coprono i puntini e si allineano a destra
    const val = (x0, x1, top, v, bold) => {
      p.drawRectangle({ x: x0 - 1, y: H - top - 12.5, width: x1 - x0 + 2, height: 11, color: bianco });
      const s = fmt(v), f = bold ? fhb : fh, sz = 10;
      p.drawText(s, { x: x1 - f.widthOfTextAtSize(s, sz), y: H - top - 8.6, size: sz, font: f, color: nero });
      p.drawLine({ start: { x: x0, y: H - top - 11 }, end: { x: x1, y: H - top - 11 }, thickness: 0.4, color: rgb(0.4, 0.4, 0.4) });
    };
    const t = totali(c), SX = [216.7, 282.7], DX = [464.3, 530.3];
    val(...SX, 303.4, c.capitazioni); val(...SX, 319.4, c.quoteIniz); val(...SX, 351.1, c.oblazioni); val(...SX, 366.9, c.residuoPrec); val(...SX, 398.7, t.totEntrate, true);
    val(...DX, 303.4, c.capGoi); val(...DX, 319.4, c.quoteNo); val(...DX, 335.2, c.capCollegio); val(...DX, 351.1, c.speseLocali); val(...DX, 366.9, c.speseGestione);
    val(...DX, 398.7, t.totUscite, true); val(...DX, 414.6, c.accLoggia);
    val(...SX, 499.4, c.troncoEntrate);
    val(...DX, 499.4, c.beneficenza); val(...DX, 515.2, c.accTronco); val(...DX, 531.2, t.pareggio, true);
    // intestazione della Loggia in alto (nel fascicolo GOI è nella pagina della relazione)
    const l = state.loggia || {};
    const testa = ['R.·. L.·. ' + (l.nome || ''), l.numero ? 'N. ' + l.numero : '', l.oriente ? 'Or.·. di ' + l.oriente : ''].filter(Boolean).join('   ');
    if (l.nome) { const sz = 10; p.drawText(testa, { x: (p.getWidth() - fh.widthOfTextAtSize(testa, sz)) / 2, y: H - 80, size: sz, font: fh, color: nero }); }
    return doc.save();
  }

  // sostituisce una pagina di un PDF già compilato con il conto gestione 2026 (usato dall'insediamento)
  async function sostituisciPagina(bytes, indice, anno, c) {
    await L.libreria('pdflib');
    const { PDFDocument } = window.PDFLib;
    const doc = await PDFDocument.load(bytes), cg = await PDFDocument.load(await pdf(anno, c));
    const [pag] = await doc.copyPages(cg, [0]);
    doc.removePage(indice); doc.insertPage(indice, pag);
    return doc.save();
  }

  /* ---------- pagina ---------- */
  L.viste.contogestione = async function (v) {
    const canPay = ['amministratore', 'tesoriere'].includes(state.profilo.ruolo);
    const ac = Number(oggi().slice(0, 4)), mese = Number(oggi().slice(5, 7));
    const st = L.contoGestioneStato || (L.contoGestioneStato = { anno: mese <= 2 ? ac - 1 : ac });   // a gennaio e febbraio si chiude l'anno prima
    const anni = []; for (let a = ac; a >= 2024; a--) anni.push(a);
    v.innerHTML = `<div class="page-head"><div><h1>Conto gestione</h1><p>Conto riassuntivo delle entrate e delle uscite da inviare alla Gran Segreteria con la relazione sui lavori</p></div>
      <div class="right actions"><label class="lbl" for="cg-anno">Anno</label><select id="cg-anno" class="w-auto">${anni.map((a) => `<option ${a === st.anno ? 'selected' : ''}>${a}</option>`).join('')}</select>
        <button class="btn gold" type="button" id="cg-pdf">Scarica il modulo GOI (PDF)</button></div></div>
      <div id="cg-corpo">${L.SAGOMA || ''}</div>`;
    $('#cg-anno', v).addEventListener('change', (e) => { st.anno = Number(e.target.value); L.route(); });
    const Y = st.anno;
    let dati, salv;
    try { [dati, salv] = await Promise.all([raccogli(Y), leggiSalvato(Y)]); } catch (e) { $('#cg-corpo', v).innerHTML = `<div class="notice bad">${esc(messaggioErrore(e))}</div>`; return; }
    const senzaTabella = !!(salv && salv.mancaTabella);
    const S = { valori: Object.assign({}, (salv && !senzaTabella && salv.valori) || {}), spese: Object.assign({}, (salv && !senzaTabella && salv.spese) || {}) };
    let c = valori(dati, S);
    const puoScrivere = canPay && !senzaTabella;

    const elenco = (l) => (l.length ? `<details class="cg-det"><summary>${l.length} ${l.length === 1 ? 'movimento' : 'movimenti'}</summary><ul>${l.map((x) => `<li>${fmtData(x.data_operazione)} · ${esc(x.descrizione || '')} · <b>${fmt(-Number(x.importo))}</b></li>`).join('')}</ul></details>` : '<div class="cg-det muted">nessun movimento trovato</div>');
    const perIdF = Object.fromEntries(dati.fratelli.map((f) => [f.id, f]));
    const persone = () => {
      const scelti = Array.isArray(S.valori._fratelliQuote) ? S.valori._fratelliQuote : null;
      const testo = scelti ? `${scelti.length} ${scelti.length === 1 ? 'Fratello scelto' : 'Fratelli scelti'}${scelti.length ? ': ' + esc(scelti.map((id) => nomeF(perIdF[id])).join(', ')) : ''}`
        : `${dati.persone.iniziati.length} iniziat${dati.persone.iniziati.length === 1 ? 'o' : 'i'}${dati.persone.iniziati.length ? ' (' + esc(dati.persone.iniziati.join(', ')) + ')' : ''} e ${dati.persone.passaggi.length} passaggi di grado${dati.persone.passaggi.length ? ' (' + esc(dati.persone.passaggi.join(', ')) + ')' : ''}`;
      const ids = idsQuote(dati, S.valori);
      const ent = dati.entrate.filter((x) => x.fratelloQuota && ids.includes(x.fratelloQuota)), usc = dati.altre.filter((x) => uscitaQuota(x, ids));
      const mov = (l, segno) => l.map((x) => `<li>${fmtData(x.data_operazione)} · ${esc(nomeF(perIdF[x.fratelloQuota]))} · ${esc(x.descrizione || '')} · <b>${segno}${fmt(Math.abs(Number(x.importo)))}</b></li>`).join('');
      return `<div class="cg-det muted cg-persone">${testo} × ${QUOTA_GOI} €${puoScrivere ? ' · <a href="javascript:void(0)" class="lnk" data-scegli="1">scegli i Fratelli</a>' : ''}
        ${ent.length || usc.length ? `<details><summary>movimenti assegnati: ${ent.length} in entrata, ${usc.length} in uscita</summary><ul>${mov(ent, '+')}${mov(usc, '−')}</ul></details>` : '<div>nessun movimento del conto trovato per questi Fratelli (quota di associazione in entrata, bonifico al GOI in uscita)</div>'}</div>`;
    };
    const dettaglio = { quoteIniz: persone, quoteNo: persone, speseGestione: () => (dati.gruppi.banca.length ? `<div class="cg-det muted">Comprende d’ufficio i costi della banca (commissioni, canoni, imposta di bollo, servizi, banking):</div>${elenco(dati.gruppi.banca)}` : ''), capGoi: () => elenco(dati.gruppi.capGoi), capCollegio: () => elenco(dati.gruppi.capCollegio), speseLocali: () => elenco(dati.gruppi.speseLocali), beneficenza: () => elenco(dati.gruppi.beneficenza) };
    const riga = (k) => `<div class="cg-riga"><label for="cg-${k}">${esc(ETICHETTA[k])}<button type="button" class="cg-info" data-info="${k}" aria-label="Come è calcolato" title="${esc(COME[k] || '')}">?</button></label>
      <span class="cg-val"><input id="cg-${k}" data-k="${k}" inputmode="decimal" value="${fmt(c[k])}" ${puoScrivere ? '' : 'readonly'}><button type="button" class="cg-rip" data-rip="${k}" title="Torna al valore calcolato" ${k in S.valori ? '' : 'hidden'}>↺</button></span></div>
      ${dettaglio[k] ? dettaglio[k]() : ''}`;
    const tot = (id, t) => `<div class="cg-riga cg-tot"><span>${esc(t)}</span><b id="${id}"></b></div>`;
    $('#cg-corpo', v).innerHTML = `
      ${senzaTabella ? '<div class="notice bad">Per salvare le correzioni esegui lo script sql/lemmi_aggiornamento_61.sql nell’editor SQL di Supabase. Intanto i valori sono solo calcolati.</div>' : ''}
      ${Y === ac ? `<div class="notice">L’anno ${Y} non è ancora chiuso: i valori cresceranno con i movimenti e i versamenti dei prossimi giorni.</div>` : ''}
      <div class="card"><h2>Gestione Loggia ${Y}</h2>
        <div class="grid cols-2"><div><h3 class="cg-h">Entrate</h3>${VOCI_ENT.map(([k]) => riga(k)).join('')}${tot('cg-totE', 'Totale entrate')}</div>
          <div><h3 class="cg-h">Uscite</h3>${VOCI_USC.map(([k]) => riga(k)).join('')}${tot('cg-totU', 'Totale uscite')}${riga('accLoggia')}</div></div></div>
      <div class="card mt-14"><h2>Quadratura con il Conto di Loggia ${Y}</h2>
        <p class="muted mt-0">Le entrate del riassuntivo non vengono dai movimenti del conto (capitazioni dai versamenti registrati, quote 260 € per Fratello, oblazioni a zero). Qui sotto il confronto con il saldo dei conti e le entrate del conto non ancora assegnate, da portare in «Oblazioni ed eventuali quote di Loggia» o lasciare fuori.</p>
        <div id="cg-quad-sint"></div>
        ${dati.entrate.filter((x) => !x.compresa).length ? `<div class="actions mt-14"><b>Entrate non assegnate</b><span class="muted" id="cg-nen"></span><a href="javascript:void(0)" class="lnk" id="cg-mostra">mostra anche quelle in Oblazioni</a></div><div class="table-wrap mt-10 cg-entrate"><table><thead><tr><th>Data</th><th>Descrizione</th><th>Categoria</th><th class="num">Importo</th><th>Nel riassuntivo</th></tr></thead><tbody>
          ${dati.entrate.filter((x) => !x.compresa).map((x) => `<tr data-riga-en="${esc(x.id)}"><td>${fmtData(x.data_operazione)}</td><td>${esc(x.descrizione || '')}${x.fratello ? ` <span class="badge info">${esc(x.fratello)}</span>` : ''}</td><td class="cg-cat">${esc(x.categoria || '—')}</td><td class="num">${fmt(x.importo)}</td>
            <td><select data-en="${esc(x.id)}" class="w-auto" ${puoScrivere ? '' : 'disabled'}><option value="fuori">Fuori</option><option value="oblazioni" ${sceltaEntrata(x, S.valori._entrate) === 'oblazioni' ? 'selected' : ''}>In Oblazioni${x.valore !== Number(x.importo) ? ' (' + fmt(x.valore) + ')' : ''}</option></select>${x.nota ? `<div class="hint">${esc(x.nota)}</div>` : ''}</td></tr>`).join('')}
          </tbody></table></div>${puoScrivere ? '<div class="actions mt-10"><button class="btn ghost small" type="button" data-entutte="1">Tutte in Oblazioni</button><button class="btn ghost small" type="button" data-entutte="0">Tutte fuori</button></div>' : ''}` : '<div class="empty">Tutte le entrate del conto sono già comprese nel riassuntivo.</div>'}
        ${dati.partite.length ? `<details class="hint mt-10 cg-det"><summary>Partite di giro escluse: ${dati.partite.length} movimenti (entrate € ${fmt(dati.partite.filter((x) => Number(x.importo) > 0).reduce((a, x) => a + Number(x.importo), 0))}, uscite € ${fmt(-dati.partite.filter((x) => Number(x.importo) < 0).reduce((a, x) => a + Number(x.importo), 0))}${Math.abs(dati.partite.reduce((a, x) => a + Number(x.importo), 0)) >= 0.005 ? ' — <b class="t-bad">attenzione: non si annullano, differenza € ' + fmt(dati.partite.reduce((a, x) => a + Number(x.importo), 0)) + '</b>' : ', si annullano'}) · <span class="lnk">vedi quali</span></summary>
          <ul>${dati.partite.map((x) => `<li>${fmtData(x.data_operazione)} · ${esc(x.descrizione || '')} · <b>${Number(x.importo) > 0 ? '+' : '−'}${fmt(Math.abs(Number(x.importo)))}</b></li>`).join('')}</ul></details>` : ''}
        ${dati.entrate.some((x) => x.compresa) ? `<div class="hint mt-10">Già comprese (collegate a un versamento): ${dati.entrate.filter((x) => x.compresa).length} entrate per € ${fmt(dati.entrate.filter((x) => x.compresa).reduce((a, x) => a + Number(x.importo), 0))}.</div>` : ''}
      </div>
      <div class="card mt-14"><h2>Spese gestione: quali uscite includere <small id="cg-nsp"></small></h2>
        <p class="muted mt-0">Sono le uscite dell’anno che non rientrano nelle altre voci. Spunta quelle da contare come spese di gestione: in cima quelle non spuntate, poi le spuntate, ciascun gruppo dalla più alta. I costi della banca (commissioni dei bonifici, canoni e tenuta conto, imposta di bollo, servizi e banking) sono già inclusi d’ufficio e non compaiono qui. I bonifici al GOI non legati alla capitazione sono tolti di base, perché sono già conteggiati nelle quote per N.O.</p>
        ${dati.altre.length ? `<div class="table-wrap"><table><thead><tr><th></th><th>Data</th><th>Descrizione</th><th>Categoria</th><th class="num">Importo</th></tr></thead><tbody>
          ${dati.altre.slice().sort((a, b) => Number(!!(a.id in S.spese ? S.spese[a.id] : a.base)) - Number(!!(b.id in S.spese ? S.spese[b.id] : b.base)) || Number(a.importo) - Number(b.importo)).map((x) => `<tr data-riga-sp="${esc(x.id)}"><td><input type="checkbox" data-sp="${esc(x.id)}" ${(x.id in S.spese ? S.spese[x.id] : x.base) ? 'checked' : ''} ${puoScrivere ? '' : 'disabled'} aria-label="Includi"></td><td>${fmtData(x.data_operazione)}</td><td>${esc(x.descrizione || '')}${x.goi ? ' <span class="badge info">GOI</span>' : ''}${x.festa ? ' <span class="badge gold">evento</span>' : ''}</td><td class="cg-cat">${esc(x.categoria || '—')}</td><td class="num">${fmt(-Number(x.importo))}</td></tr>`).join('')}
          </tbody></table></div>${puoScrivere ? '<div class="actions mt-10"><button class="btn ghost small" type="button" data-tutte="1">Spunta tutte</button><button class="btn ghost small" type="button" data-tutte="0">Togli tutte</button></div>' : ''}` : '<div class="empty">Nessun’altra uscita nell’anno.</div>'}</div>
      <div class="card mt-14"><h2>Tronco della Vedova ${Y}</h2>
        <div class="grid cols-2"><div><h3 class="cg-h">Entrate</h3>${riga('troncoEntrate')}</div>
          <div><h3 class="cg-h">Uscite</h3>${riga('beneficenza')}${riga('accTronco')}${tot('cg-par', 'Totale a pareggio')}</div></div></div>
      <div id="cg-msg" class="mt-14"></div>
      <div class="actions mt-14">${puoScrivere ? '<button class="btn ghost" type="button" id="cg-reset">Ripristina tutto ai valori calcolati</button>' : ''}<span class="muted" id="cg-stato"></span></div>`;

    let timer = null;
    const riepilogo = () => { const t = totali(c); return Object.assign({}, c, { totEntrate: t.totEntrate, totUscite: t.totUscite, pareggio: t.pareggio }); };
    const salva = () => {
      if (!puoScrivere) return;
      clearTimeout(timer);
      $('#cg-stato', v).textContent = 'Salvataggio…';
      timer = setTimeout(async () => {
        try {
          chk(await state.sb.from('conto_gestione').upsert({ anno: Y, valori: S.valori, spese: S.spese, riepilogo: riepilogo(), aggiornato_il: new Date().toISOString() }));
          $('#cg-stato', v).textContent = 'Salvato nel database alle ' + new Date().toTimeString().slice(0, 5);
        } catch (e) { $('#cg-stato', v).textContent = ''; toast(messaggioErrore(e), 'bad'); }
      }, 600);
    };
    const ridisegna = (salta) => {
      c = valori(dati, S);
      $$('[data-k]', v).forEach((i) => { if (i !== salta) i.value = fmt(c[i.dataset.k]); i.classList.toggle('cg-mod', i.dataset.k in S.valori); });
      $$('[data-rip]', v).forEach((b) => { b.hidden = !(b.dataset.rip in S.valori); });
      $$('.cg-persone', v).forEach((d) => { d.outerHTML = persone(); });
      collegaScelta();
      const t = totali(c);
      $('#cg-totE', v).textContent = '€ ' + fmt(t.totEntrate); $('#cg-totU', v).textContent = '€ ' + fmt(t.totUscite); $('#cg-par', v).textContent = '€ ' + fmt(t.pareggio);
      const idsQ = idsQuote(dati, S.valori);
      $$('[data-riga-sp]', v).forEach((tr) => { const x = dati.altre.find((m) => String(m.id) === tr.dataset.rigaSp); tr.hidden = uscitaQuota(x, idsQ); });
      const sp = dati.altre.filter((x) => !uscitaQuota(x, idsQ) && (x.id in S.spese ? S.spese[x.id] : x.base));
      if ($('#cg-nsp', v)) $('#cg-nsp', v).textContent = sp.length + ' di ' + dati.altre.filter((x) => !uscitaQuota(x, idsQ)).length + ' spuntate · € ' + fmt(c.speseGestione);
      const mod = Object.keys(S.valori).filter((k) => k in ETICHETTA);
      quadratura();
      $('#cg-msg', v).innerHTML = (Math.abs(t.diff) < 0.005 ? '<div class="notice" style="background:var(--ok-bg);color:var(--ok)">Il conto pareggia: uscite, accantonamenti e beneficenza corrispondono al totale a pareggio.</div>'
        : `<div class="notice bad">Il conto non pareggia: la differenza è di € ${fmt(t.diff)}. Correggi gli accantonamenti.</div>`)
        + (dati.info.senzaSaldi ? `<div class="notice mt-10">Nessun saldo di banca registrato al 31/12/${Y - 1}: il residuo delle gestioni precedenti è 0. Se non è così, inseriscilo a mano.</div>` : '')
        + (dati.info.versamenti === null ? '<div class="notice mt-10">Con il tuo profilo non si leggono i versamenti: capitazioni e Tronco risultano a zero.</div>' : '')
        + (mod.length ? `<div class="notice mt-10">Valori inseriti a mano: ${mod.map((k) => esc(ETICHETTA[k] || k)).join(', ')}. Con ↺ torni al valore calcolato.</div>` : '');
    };
    // confronto tra gli accantonamenti del riassuntivo e il saldo che risulta dai movimenti del conto
    function quadratura() {
      const box = $('#cg-quad-sint', v); if (!box) return;
      const somma = (l) => l.reduce((a, x) => a + Number(x.importo), 0);
      const entConto = somma(dati.entrate), uscConto = -somma(dati.uscite);
      const saldoMov = r2(c.residuoPrec + entConto - uscConto);
      const acc = r2((Number(c.accLoggia) || 0) + (Number(c.accTronco) || 0));
      const scelte = S.valori._entrate || {};
      const ids = idsQuote(dati, S.valori);
      // la parte da 260 € di una quota di associazione di un Fratello delle quote è già nelle «Quote iniziazioni»
      const fuori = r2(dati.entrate.filter((x) => !x.compresa).reduce((a, x) => a + (sceltaEntrata(x, scelte) === 'oblazioni' ? (x.fratelloQuota && ids.includes(x.fratelloQuota) ? 0 : Number(x.importo) - x.valore) : Number(x.importo)), 0));
      const tolte = r2(-somma(dati.altre.filter((x) => !uscitaQuota(x, ids) && !(x.id in S.spese ? S.spese[x.id] : x.base))));
      const diff = r2(saldoMov - acc), resto = r2(diff - fuori - tolte);
      const tutte = $('.cg-entrate', v) && $('.cg-entrate', v).classList.contains('tutte');
      let nNon = 0;
      $$('[data-riga-en]', v).forEach((tr) => { const x = dati.entrate.find((e) => String(e.id) === tr.dataset.rigaEn); const ass = sceltaEntrata(x, scelte) === 'oblazioni'; tr.classList.toggle('cg-ass', ass); tr.hidden = ass && !tutte; if (!ass) nNon++; });
      if ($('#cg-nen', v)) $('#cg-nen', v).textContent = nNon ? nNon + (nNon === 1 ? ' entrata' : ' entrate') : 'nessuna: tutte assegnate';
      box.innerHTML = `<div class="cg-quad">
        <div><span>Saldo dei conti ${Y === ac ? 'a oggi' : 'al 31/12/' + Y} dai movimenti</span><b>€ ${fmt(saldoMov)}</b><small>residuo iniziale € ${fmt(c.residuoPrec)} + entrate € ${fmt(entConto)} − uscite € ${fmt(uscConto)} (giroconti esclusi)</small></div>
        <div><span>Accantonamenti del riassuntivo</span><b>€ ${fmt(acc)}</b><small>Loggia € ${fmt(c.accLoggia)} + Tronco € ${fmt(c.accTronco)}</small></div>
        <div class="${Math.abs(diff) < 0.005 ? 'ok' : 'ko'}"><span>Differenza</span><b>€ ${fmt(diff)}</b><small>${Math.abs(diff) < 0.005 ? 'il riassuntivo quadra con il conto' : 'spiegata qui sotto'}</small></div></div>
        ${Math.abs(diff) < 0.005 ? '' : `<ul class="cg-spieg">
          <li>Entrate del conto lasciate fuori: <b>€ ${fmt(fuori)}</b></li>
          <li>Uscite del conto non spuntate nelle spese di gestione: <b>− € ${fmt(tolte)}</b></li>
          <li>Altre differenze: <b>€ ${fmt(resto)}</b> <span class="muted">(capitazioni e Tronco dai versamenti registrati invece che dai bonifici, quote 260 € per Fratello rispetto ai movimenti assegnati, valori inseriti a mano)</span></li></ul>`}`;
    }
    if ($('#cg-mostra', v)) $('#cg-mostra', v).onclick = (e) => { const t = $('.cg-entrate', v).classList.toggle('tutte'); e.target.textContent = t ? 'mostra solo le non assegnate' : 'mostra anche quelle in Oblazioni'; quadratura(); };
    $$('[data-en]', v).forEach((sel) => sel.addEventListener('change', () => {
      const m = Object.assign({}, S.valori._entrate || {});
      const x = dati.entrate.find((e) => String(e.id) === sel.dataset.en);
      if ((sel.value === 'oblazioni' ? 'oblazioni' : '') === x.base) delete m[sel.dataset.en]; else m[sel.dataset.en] = sel.value;
      if (Object.keys(m).length) S.valori._entrate = m; else delete S.valori._entrate;
      ridisegna(); salva();
    }));
    $$('[data-entutte]', v).forEach((b) => b.addEventListener('click', () => {
      const si = b.dataset.entutte === '1', m = {};
      dati.entrate.filter((x) => !x.compresa).forEach((x) => { if ((si ? 'oblazioni' : '') !== x.base) m[x.id] = si ? 'oblazioni' : 'fuori'; });
      if (Object.keys(m).length) S.valori._entrate = m; else delete S.valori._entrate;
      $$('[data-en]', v).forEach((sel) => { sel.value = si ? 'oblazioni' : 'fuori'; });
      ridisegna(); salva();
    }));
    // scelta dei Fratelli per cui si versano le quote di iniziazione/passaggio e per N.O.
    function collegaScelta() {
      $$('[data-scegli]', v).forEach((a) => { a.onclick = () => {
        const scelti = new Set(Array.isArray(S.valori._fratelliQuote) ? S.valori._fratelliQuote : dati.quoteBase);
        const corpo = `<p class="muted mt-0">Spunta i Fratelli iniziati o passati di grado nel ${Y}: per ognuno si contano ${QUOTA_GOI} € nelle quote iniziazioni/promozioni e nelle quote per N.O. al G.O.I.</p>
          <div class="searchbar" style="max-width:none;margin-bottom:10px">${L.IC.search}<input id="cgf-q" type="search" placeholder="Cerca un Fratello…"></div>
          <div class="cg-lista">${dati.fratelli.map((f) => `<label class="check" data-n="${esc(norm(nomeF(f)))}"><input type="checkbox" value="${esc(f.id)}" ${scelti.has(f.id) ? 'checked' : ''}> ${esc(nomeF(f))}</label>`).join('')}</div>
          <div class="actions mt-10"><button type="button" class="btn ghost small" id="cgf-calc">Torna al calcolo automatico</button></div>`;
        const m = L.pagamenti.modal('Fratelli per le quote ' + Y, corpo, {
          conferma: 'Salva',
          onSubmit: async (f, chiudi) => { S.valori._fratelliQuote = $$('.cg-lista input:checked', f).map((x) => x.value); chiudi(); ridisegna(); salva(); },
        });
        $('#cgf-q', m.ov).addEventListener('input', (e) => { const q = norm(e.target.value); $$('.cg-lista label', m.ov).forEach((l) => { l.hidden = !!q && !l.dataset.n.includes(q); }); });
        $('#cgf-calc', m.ov).onclick = () => { delete S.valori._fratelliQuote; m.chiudi(); ridisegna(); salva(); };
      }; });
    }
    $$('[data-k]', v).forEach((i) => {
      i.addEventListener('input', () => { S.valori[i.dataset.k] = r2(leggi(i.value)); ridisegna(i); salva(); });
      i.addEventListener('blur', () => { i.value = fmt(c[i.dataset.k]); });
    });
    $$('[data-rip]', v).forEach((b) => b.addEventListener('click', () => { delete S.valori[b.dataset.rip]; ridisegna(); salva(); }));
    $$('[data-sp]', v).forEach((cb) => cb.addEventListener('change', () => {
      const x = dati.altre.find((m) => String(m.id) === cb.dataset.sp);
      if (cb.checked === x.base) delete S.spese[x.id]; else S.spese[x.id] = cb.checked;
      ridisegna(); salva();
    }));
    $$('[data-tutte]', v).forEach((b) => b.addEventListener('click', () => {
      const si = b.dataset.tutte === '1';
      dati.altre.forEach((x) => { if (si === x.base) delete S.spese[x.id]; else S.spese[x.id] = si; });
      $$('[data-sp]', v).forEach((cb) => { cb.checked = si; });
      ridisegna(); salva();
    }));
    $$('.cg-info', v).forEach((b) => b.addEventListener('click', () => toast(COME[b.dataset.info] || '', 'info')));
    if ($('#cg-reset', v)) $('#cg-reset', v).onclick = async () => {
      if (!(await window.LemmiDialogo.chiedi('Tornare ai valori calcolati?\nSi perdono le correzioni a mano e le scelte delle spese del ' + Y + '.', { ok: 'Ripristina', elimina: true }))) return;
      S.valori = {}; S.spese = {};
      $$('[data-en]', v).forEach((sel) => { const x = dati.entrate.find((e) => String(e.id) === sel.dataset.en); sel.value = x.base || 'fuori'; });
      $$('[data-sp]', v).forEach((cb) => { const x = dati.altre.find((m) => String(m.id) === cb.dataset.sp); cb.checked = x.base; });
      ridisegna(); salva();
    };
    $('#cg-pdf', v).onclick = async (e) => {
      const b = e.currentTarget, et = b.textContent; b.disabled = true; b.textContent = 'Preparo…';
      try {
        const out = await pdf(Y, c);
        const url = URL.createObjectURL(new Blob([out], { type: 'application/pdf' })), a = document.createElement('a');
        a.href = url; a.download = 'Conto_gestione_' + Y + '.pdf'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        toast('Modulo scaricato: Conto_gestione_' + Y + '.pdf', 'ok');
      } catch (er) { toast(messaggioErrore(er), 'bad'); }
      finally { b.disabled = false; b.textContent = et; }
    };
    ridisegna();
    // il riepilogo nel database resta allineato ai dati (lo usa l'insediamento)
    if (puoScrivere && (!salv || JSON.stringify(salv.riepilogo || {}) !== JSON.stringify(riepilogo()))) salva();
  };

  L.contoGestione = { raccogli, valori, totali, perAnno, pdf, sostituisciPagina, fmt };
})();
