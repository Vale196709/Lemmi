/* Lemmi - Conto gestione (Tesoreria › Conto gestione): il «Conto riassuntivo Entrate ed Uscite» da inviare alla
 * Gran Segreteria con la relazione sui lavori (circolare GOI sulle elezioni annuali, modulo F).
 * I valori si calcolano da soli dal Conto di Loggia e dai versamenti dell'anno; si possono correggere a mano
 * (le correzioni restano su questo dispositivo) e si scarica il modulo GOI compilato (templates/CONTO_GESTIONE.pdf).
 * Firme e timbro restano in bianco. */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, $, $$, esc, chk, toast, messaggioErrore, oggi } = L;

  const VOCI_ENT = [['capitazioni', 'Capitazioni'], ['quoteIniz', 'Quote iniziazioni, promozioni, ecc.'], ['oblazioni', 'Oblazioni ed eventuali quote di Loggia'], ['residuoPrec', 'Residuo gestioni precedenti']];
  const VOCI_USC = [['capGoi', 'Capitazioni al G.O.I.'], ['quoteNo', 'Quote per N.O. al G.O.I.'], ['capCollegio', 'Capitazioni al Collegio'], ['speseLocali', 'Spese locali'], ['speseGestione', 'Spese gestione']];
  const COME = {
    capitazioni: 'Versamenti dei Fratelli registrati sulla voce Capitazione nell’anno.',
    quoteIniz: 'Movimenti in entrata con categoria «Quote di ingresso» più i versamenti di aumento di salario, iniziazione e promozione.',
    oblazioni: 'Tutte le altre entrate del Conto di Loggia (giroconti e Tronco della Vedova esclusi).',
    residuoPrec: 'Somma dei saldi di banca di ogni conto al 31 dicembre dell’anno precedente (ultimo saldo registrato).',
    capGoi: 'Uscite con categoria «Versamento capitazioni al GOI».',
    quoteNo: 'Uscite con categoria di ammissione al GOI o passaggi di grado.',
    capCollegio: 'Uscite con categoria del Collegio dei MM.VV.',
    speseLocali: 'Uscite con categoria che parla di locali, affitto, sede o tempio.',
    speseGestione: 'Tutte le altre uscite (beneficenza e giroconti esclusi).',
    accLoggia: 'Totale entrate meno totale uscite: quello che resta alla Loggia.',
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
  const chiave = (anno) => 'lemmi.contogestione.' + anno;

  /* ---------- calcolo dai dati dell'app ---------- */
  async function calcola(Y) {
    const sb = state.sb, dal = Y + '-01-01', al = Y + '-12-31';
    const [mov, vers, sal] = await Promise.all([
      ok(sb.from('v_conto_movimenti').select('*').gte('data_operazione', dal).lte('data_operazione', al)).then((r) => r && r.filter((x) => !x.giroconto)),
      ok(sb.from('v_versamenti_elenco').select('voce,importo,data_versamento').gte('data_versamento', dal).lte('data_versamento', al)),
      ok(sb.from('conto_saldi').select('*').lte('data', (Y - 1) + '-12-31').order('data', { ascending: false })),
    ]);
    if (!mov) throw new Error('Non riesco a leggere il Conto di Loggia con i tuoi permessi.');
    const cat = (x) => norm(x.categoria || '');
    const sommaUsc = (re) => mov.filter((x) => Number(x.importo) < 0 && re.test(cat(x))).reduce((a, x) => a - Number(x.importo), 0);
    const totE = mov.filter((x) => Number(x.importo) > 0).reduce((a, x) => a + Number(x.importo), 0);
    const totU = mov.filter((x) => Number(x.importo) < 0).reduce((a, x) => a - Number(x.importo), 0);
    const perVoce = (re) => (vers || []).filter((x) => re.test(norm(x.voce || ''))).reduce((a, x) => a + Number(x.importo), 0);
    const capitazioni = perVoce(/capitazion/);
    const tronco = perVoce(/tronco|vedova/);
    const quoteIngresso = mov.filter((x) => Number(x.importo) > 0 && /quote di ingresso/.test(cat(x))).reduce((a, x) => a + Number(x.importo), 0);
    const quoteIniz = quoteIngresso + perVoce(/aumento|promoz|iniziazion/);
    const oblazioni = Math.max(0, totE - capitazioni - quoteIniz - tronco);
    const capGoi = sommaUsc(/versamento capitazioni al goi/), quoteNo = sommaUsc(/ammissione goi|passaggi di grado/), capCollegio = sommaUsc(/collegio dei mm/);
    const speseLocali = sommaUsc(/\b(local|affitt|sede|tempio)/);
    const beneficenza = sommaUsc(/benefic/);
    const speseGestione = Math.max(0, totU - capGoi - quoteNo - capCollegio - speseLocali - beneficenza);
    const ultimi = {}; (sal || []).forEach((x) => { const k = x.conto || 'BancoPosta'; if (!ultimi[k]) ultimi[k] = x; });
    const residuoPrec = Object.values(ultimi).reduce((a, x) => a + Number(x.saldo), 0);
    const c = { capitazioni, quoteIniz, oblazioni, residuoPrec, capGoi, quoteNo, capCollegio, speseLocali, speseGestione, troncoEntrate: tronco, beneficenza };
    Object.keys(c).forEach((k) => { c[k] = r2(c[k]); });
    const e = c.capitazioni + c.quoteIniz + c.oblazioni + c.residuoPrec, u = c.capGoi + c.quoteNo + c.capCollegio + c.speseLocali + c.speseGestione;
    c.accLoggia = r2(Math.max(0, e - u));
    c.accTronco = r2(Math.max(0, c.troncoEntrate - c.beneficenza));
    return { conto: c, info: { movimenti: mov.length, versamenti: (vers || []).length, contiConSaldo: Object.keys(ultimi), nonNoti: !sal || !sal.length } };
  }

  const totali = (c) => {
    const totEntrate = r2(VOCI_ENT.reduce((a, [k]) => a + (Number(c[k]) || 0), 0));
    const totUscite = r2(VOCI_USC.reduce((a, [k]) => a + (Number(c[k]) || 0), 0));
    const pareggio = r2(totEntrate + (Number(c.troncoEntrate) || 0));
    const diff = r2(totUscite + (Number(c.accLoggia) || 0) + (Number(c.beneficenza) || 0) + (Number(c.accTronco) || 0) - pareggio);
    return { totEntrate, totUscite, pareggio, diff };
  };

  /* ---------- PDF: modulo GOI «Conto riassuntivo Entrate ed Uscite» ---------- */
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
    // intestazione della Loggia in alto (il modulo originale la ha nella pagina precedente)
    const l = state.loggia || {};
    const testa = ['R.·. L.·. ' + (l.nome || ''), l.numero ? 'N. ' + l.numero : '', l.oriente ? 'Or.·. di ' + l.oriente : ''].filter(Boolean).join('   ');
    if (l.nome) { const sz = 10; p.drawText(testa, { x: (p.getWidth() - fh.widthOfTextAtSize(testa, sz)) / 2, y: H - 80, size: sz, font: fh, color: nero }); }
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
    let calc;
    try { calc = await calcola(Y); } catch (e) { $('#cg-corpo', v).innerHTML = `<div class="notice bad">${esc(messaggioErrore(e))}</div>`; return; }
    let salvato = null; try { salvato = JSON.parse(localStorage.getItem(chiave(Y)) || 'null'); } catch (e) { salvato = null; }
    const c = Object.assign({}, calc.conto, salvato || {});
    const modificati = () => Object.keys(calc.conto).filter((k) => Math.abs((Number(c[k]) || 0) - calc.conto[k]) >= 0.005);
    const campo = (k, t) => `<div class="cg-riga"><label for="cg-${k}">${esc(t)}<button type="button" class="cg-info" data-info="${k}" aria-label="Come è calcolato" title="${esc(COME[k] || '')}">?</button></label>
      <input id="cg-${k}" data-k="${k}" inputmode="decimal" value="${fmt(c[k])}" ${canPay ? '' : 'readonly'}></div>`;
    const tot = (id, t) => `<div class="cg-riga cg-tot"><span>${esc(t)}</span><b id="${id}"></b></div>`;
    $('#cg-corpo', v).innerHTML = `
      ${Y === ac ? `<div class="notice">L’anno ${Y} non è ancora chiuso: i valori cresceranno con i movimenti e i versamenti dei prossimi giorni.</div>` : ''}
      <div class="card"><h2>Gestione Loggia ${Y}</h2>
        <div class="grid cols-2"><div><h3 class="cg-h">Entrate</h3>${VOCI_ENT.map(([k, t]) => campo(k, t)).join('')}${tot('cg-totE', 'Totale entrate')}</div>
          <div><h3 class="cg-h">Uscite</h3>${VOCI_USC.map(([k, t]) => campo(k, t)).join('')}${tot('cg-totU', 'Totale uscite')}${campo('accLoggia', 'Accantonamenti')}</div></div></div>
      <div class="card mt-14"><h2>Tronco della Vedova ${Y}</h2>
        <div class="grid cols-2"><div><h3 class="cg-h">Entrate</h3>${campo('troncoEntrate', 'Entrate')}</div>
          <div><h3 class="cg-h">Uscite</h3>${campo('beneficenza', 'Beneficenza')}${campo('accTronco', 'Accantonamenti')}${tot('cg-par', 'Totale a pareggio')}</div></div></div>
      <div id="cg-msg" class="mt-14"></div>
      <div class="actions mt-14">${canPay ? '<button class="btn ghost" type="button" id="cg-reset">Ripristina i valori calcolati</button>' : ''}
        <span class="muted">Calcolato da ${calc.info.movimenti} movimenti del Conto di Loggia e ${calc.info.versamenti} versamenti del ${Y}. Passa sul «?» accanto a ogni voce per vedere come è calcolata.</span></div>`;
    const aggiorna = () => {
      const t = totali(c);
      $('#cg-totE', v).textContent = '€ ' + fmt(t.totEntrate); $('#cg-totU', v).textContent = '€ ' + fmt(t.totUscite); $('#cg-par', v).textContent = '€ ' + fmt(t.pareggio);
      const mod = modificati();
      $('#cg-msg', v).innerHTML = (Math.abs(t.diff) < 0.005 ? '<div class="notice" style="background:var(--ok-bg);color:var(--ok)">Il conto pareggia: uscite, accantonamenti e beneficenza corrispondono al totale a pareggio.</div>'
        : `<div class="notice bad">Il conto non pareggia: la differenza è di € ${fmt(t.diff)}. Correggi gli accantonamenti.</div>`)
        + (calc.info.nonNoti ? `<div class="notice mt-10">Nessun saldo di banca registrato al 31/12/${Y - 1}: il residuo delle gestioni precedenti è 0. Se non è così, inseriscilo a mano o registra il saldo nel Conto di Loggia («Inserisci saldo»).</div>` : '')
        + (mod.length ? `<div class="notice mt-10">Valori corretti a mano (salvati su questo dispositivo): ${mod.map((k) => esc((VOCI_ENT.concat(VOCI_USC).find((x) => x[0] === k) || [k, { accLoggia: 'Accantonamenti Loggia', troncoEntrate: 'Entrate Tronco', beneficenza: 'Beneficenza', accTronco: 'Accantonamenti Tronco' }[k] || k])[1])).join(', ')}.</div>` : '');
      $$('[data-k]', v).forEach((i) => i.classList.toggle('cg-mod', mod.includes(i.dataset.k)));
    };
    $$('[data-k]', v).forEach((i) => {
      i.addEventListener('input', () => {
        c[i.dataset.k] = r2(leggi(i.value));
        if (['capitazioni', 'quoteIniz', 'oblazioni', 'residuoPrec', 'capGoi', 'quoteNo', 'capCollegio', 'speseLocali', 'speseGestione'].includes(i.dataset.k) && !modificati().includes('accLoggia')) {
          const t = totali(c); c.accLoggia = r2(Math.max(0, t.totEntrate - t.totUscite)); $('#cg-accLoggia', v).value = fmt(c.accLoggia);
        }
        if (['troncoEntrate', 'beneficenza'].includes(i.dataset.k) && !modificati().includes('accTronco')) {
          c.accTronco = r2(Math.max(0, c.troncoEntrate - c.beneficenza)); $('#cg-accTronco', v).value = fmt(c.accTronco);
        }
        const mod = {}; modificati().forEach((k) => { mod[k] = c[k]; });
        try { if (Object.keys(mod).length) localStorage.setItem(chiave(Y), JSON.stringify(mod)); else localStorage.removeItem(chiave(Y)); } catch (e) { /* solo per questa sessione */ }
        aggiorna();
      });
      i.addEventListener('blur', () => { i.value = fmt(c[i.dataset.k]); });
    });
    $$('.cg-info', v).forEach((b) => b.addEventListener('click', () => toast(COME[b.dataset.info] || '', 'info')));
    if ($('#cg-reset', v)) $('#cg-reset', v).onclick = () => { try { localStorage.removeItem(chiave(Y)); } catch (e) { /* niente */ } L.route(); };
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
    aggiorna();
  };

  L.contoGestione = { calcola, totali, pdf };
})();
