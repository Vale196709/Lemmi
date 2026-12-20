/* Lemmi - Scrivere dalla casella della Loggia: risposte, inoltri e allegati (v0.95.0, script 68)
 * 1) L.scriviPosta.leggiIndirizzi: «a@b.it, Nome <c@d.it>» -> indirizzi validi e parti da correggere (anche per Comunicazioni).
 * 2) L.scriviPosta.allegati: riquadro per scegliere i file da allegare, con peso totale e massimo (anche per Comunicazioni).
 * 3) L.scriviPosta.apri: finestra «Rispondi / Rispondi a tutti / Inoltra» della Posta in arrivo, che usa la funzione
 *    Edge «rispondi-posta». Nella casella si scrivono solo la copia in «Inviata» e il segno «risposto».
 * I file allegati partono come sono (non in ZIP) e non si salvano nel database né nell'archivio di Supabase. */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, $, esc, toast } = L;
  const MB = 1048576;
  const MAX_MB = 10;             // come nella funzione «rispondi-posta»
  const MAX_DESTINATARI = 30;
  const peso = (n) => (n >= MB ? (n / MB).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

  function leggiIndirizzi(t) {
    const ok = [], ko = [], visti = new Set();
    String(t || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).forEach((p) => {
      const m = p.match(/^(.*?)<([^<>]+)>$/);
      const email = (m ? m[2] : p).trim();
      const nome = m ? m[1].replace(/"/g, '').trim() : '';
      if (!/^[^\s@<>()"]+@[^\s@.][^\s@]*\.[A-Za-z]{2,}$/.test(email) || (window.LemmiControlli && window.LemmiControlli.email(email).errore)) { ko.push(p); return; }
      if (!visti.has(email.toLowerCase())) { visti.add(email.toLowerCase()); ok.push({ nome, email }); }
    });
    return { ok, ko };
  }
  // il nome non deve contenere i segni che separano gli indirizzi («Rossi, Mario» -> «Rossi Mario»)
  const scriviIndirizzi = (l) => (l || []).filter((x) => x && x.email).map((x) => {
    const n = String(x.nome || '').replace(/[,;<>"\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    return n && n.toLowerCase() !== x.email.toLowerCase() ? n + ' <' + x.email + '>' : x.email;
  }).join(', ');

  const inBase64 = (file) => new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => ko(new Error('Il file «' + file.name + '» non si legge: toglilo e riprova.'));
    r.readAsDataURL(file);
  });

  // riquadro degli allegati; gia() = peso degli allegati già compresi (quelli inoltrati)
  function allegati(el, o) {
    const max = (o.maxMB || MAX_MB) * MB, gia = o.gia || (() => 0);
    let file = [];
    el.innerHTML = `<div class="f"><label for="${o.id}">Allegati <span class="muted t-small">(facoltativi, fino a ${o.maxMB || MAX_MB} MB in totale; partono così come sono, non in ZIP)</span></label>
      <input id="${o.id}" class="vis" type="file" multiple><div class="pa-allegati mt-8" data-al-lista></div></div>`;
    const inp = el.querySelector('input'), lista = el.querySelector('[data-al-lista]');
    const totale = () => file.reduce((s, f) => s + f.size, 0) + gia();
    const disegna = () => {
      lista.innerHTML = file.map((f, i) => `<span class="badge">📎 ${esc(f.name)} · ${esc(peso(f.size))} <button type="button" class="sp-togli" data-al-togli="${i}" aria-label="Togli ${esc(f.name)}" title="Togli">✕</button></span>`).join(' ')
        + (totale() ? ` <span class="t-small" style="color:var(${totale() > max ? '--bad' : '--muted'})">Totale ${esc(peso(totale()))}${totale() > max ? ': troppo, il massimo è ' + (o.maxMB || MAX_MB) + ' MB' : ''}</span>` : '');
    };
    inp.addEventListener('change', () => {
      const vuoti = [], doppi = [];
      Array.from(inp.files || []).forEach((f) => {
        if (!f.size) vuoti.push(f.name);
        else if (file.some((x) => x.name.toLowerCase() === f.name.toLowerCase())) doppi.push(f.name);
        else file.push(f);
      });
      inp.value = '';
      if (vuoti.length) toast('File vuoto, non allegato: ' + vuoti.join(', '), 'bad');
      if (doppi.length) toast('C’è già un allegato con lo stesso nome: ' + doppi.join(', '), 'bad');
      disegna();
    });
    lista.addEventListener('click', (e) => { const b = e.target.closest('[data-al-togli]'); if (b) { file.splice(Number(b.dataset.alTogli), 1); disegna(); } });
    return {
      nomi: () => file.map((f) => f.name),
      troppo: () => totale() > max,
      leggi: () => Promise.all(file.map(async (f) => ({ nome: f.name, tipo: f.type || '', base64: await inBase64(f) }))),
      svuota: () => { file = []; disegna(); },
      aggiorna: disegna,
    };
  }

  async function chiama(corpo) {
    const { data: ses } = await state.sb.auth.getSession();
    const headers = ses && ses.session ? { Authorization: 'Bearer ' + ses.session.access_token } : {};
    const { data, error } = await state.sb.functions.invoke('rispondi-posta', { body: corpo, headers });
    if (error) {
      const st = error.context && error.context.status;
      let msg = '';
      try { const j = await error.context.json(); if (j && j.errore) msg = j.errore; } catch (_) { /* nessun dettaglio */ }
      if (!msg && st === 404) msg = 'La funzione «rispondi-posta» non risulta pubblicata su Supabase.';
      throw new Error(msg || 'Non so dire se il messaggio è partito: prima di riprovare controlla la cartella «Inviata».');
    }
    if (!data || !data.ok) throw new Error((data && data.errore) || 'Risposta non prevista: prima di riprovare controlla la cartella «Inviata».');
    return data;
  }

  const oggettoCon = (pref, re, o) => (re.test(o || '') ? o : pref + (o || '(senza oggetto)'));

  // m = messaggio aperto (da «leggi-posta»), modo = rispondi | tutti | inoltra, casella = indirizzo della Loggia, fatto() dopo l'invio
  async function apri(m, modo, casella, fatto) {
    const inoltro = modo === 'inoltra';
    const mia = String(casella || '').toLowerCase();
    const altri = (l) => (l || []).filter((x) => x && x.email && x.email.toLowerCase() !== mia);
    // a un messaggio inviato dalla Loggia si risponde ai suoi destinatari, agli altri al mittente
    const daMe = !!(m.da && String(m.da.email).toLowerCase() === mia);
    const base = daMe ? altri(m.a) : ((m.rispondi_a && m.rispondi_a.length) ? m.rispondi_a : [m.da]).filter(Boolean);
    const a = inoltro ? [] : base;
    const inA = new Set(a.map((x) => x.email.toLowerCase()));
    const cc = modo === 'tutti' ? altri((daMe ? [] : (m.a || [])).concat(m.cc || [])).filter((x) => !inA.has(x.email.toLowerCase())) : [];
    const orig = inoltro ? (m.allegati || []) : [];

    const ov = document.createElement('div');
    ov.className = 'modal-ov';
    ov.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="sp-t">
      <div class="modal-h"><h2 id="sp-t">${inoltro ? 'Inoltra' : modo === 'tutti' ? 'Rispondi a tutti' : 'Rispondi'}</h2><button class="btn ghost small" type="button" data-sp-chiudi>Chiudi</button></div>
      <div class="modal-b">
        <div class="form-grid">
          <div class="f s12"><label for="sp-a">A</label><input id="sp-a" autocapitalize="off" spellcheck="false" placeholder="Es. nome@esempio.it, Mario Bianchi &lt;mario@esempio.it&gt;" value="${esc(scriviIndirizzi(a))}"></div>
          <div class="f s6"><label for="sp-cc">Cc</label><input id="sp-cc" autocapitalize="off" spellcheck="false" value="${esc(scriviIndirizzi(cc))}"></div>
          <div class="f s6"><label for="sp-ccn">Ccn <span class="muted t-small">(nascosti agli altri)</span></label><input id="sp-ccn" autocapitalize="off" spellcheck="false"></div>
          <div class="f s12"><div class="hint" id="sp-info"></div></div>
          <div class="f s12"><label for="sp-ogg">Oggetto</label><input id="sp-ogg" value="${esc(inoltro ? oggettoCon('Fwd: ', /^\s*(fwd?|i|inoltro)\s*:/i, m.oggetto) : oggettoCon('Re: ', /^\s*(re|r|rif)\s*:/i, m.oggetto))}"></div>
          <div class="f s12"><label for="sp-txt">Testo</label><textarea id="sp-txt" rows="10"></textarea></div>
        </div>
        ${orig.length ? `<div class="f mt-8"><label>Allegati del messaggio originale</label><div class="cv-lista">${orig.map((x) => `<label class="chk-riga"><input type="checkbox" data-sp-orig="${x.indice}" checked><span>📎 ${esc(x.nome)} <span class="muted t-small">${esc(peso(x.dimensione))}</span></span></label>`).join('')}</div></div>` : ''}
        <div id="sp-all" class="mt-8"></div>
        ${inoltro ? '<p class="hint mt-8">Sotto il testo viene riportato tutto il messaggio originale.</p>' : '<label class="chk-riga mt-8"><input type="checkbox" id="sp-cita" checked> Cita il messaggio originale sotto la risposta</label>'}
        <label class="chk-riga"><input type="checkbox" id="sp-sigillo" checked> Sigillo della Loggia in fondo</label>
        <label class="chk-riga"><input type="checkbox" id="sp-ricevuta"> Chiedi la ricevuta di lettura</label>
        <div class="actions mt-8"><button class="btn gold" type="button" id="sp-invia">${inoltro ? 'Inoltra' : 'Invia risposta'}</button></div>
        <div id="sp-esito" class="mt-8"></div>
      </div></div>`;
    document.body.appendChild(ov);

    const c = (id) => $('#' + id, ov);
    const scelti = () => orig.filter((x) => { const k = ov.querySelector(`[data-sp-orig="${x.indice}"]`); return k && k.checked; });
    const all = allegati(c('sp-all'), { id: 'sp-file', maxMB: MAX_MB, gia: () => scelti().reduce((s, x) => s + (x.dimensione || 0), 0) });
    ov.querySelectorAll('[data-sp-orig]').forEach((k) => k.addEventListener('change', all.aggiorna));
    all.aggiorna();

    let toccato = false, inviando = false;
    ov.addEventListener('input', () => { toccato = true; });
    const togli = () => { ov.remove(); document.removeEventListener('keydown', tasti, true); };
    const chiudi = async () => {
      if (inviando) { toast('Invio in corso: attendi qualche secondo'); return; }
      if ((toccato || all.nomi().length) && !(await window.LemmiDialogo.chiedi('Chiudere senza inviare?\nIl testo scritto andrà perso.', { ok: 'Chiudi senza inviare' }))) return;
      togli();
    };
    const tasti = (e) => {
      if (e.key !== 'Escape' || document.querySelector('.modal.dlg')) return;   // prima si chiude la conferma
      e.preventDefault(); e.stopPropagation(); chiudi();
    };
    document.addEventListener('keydown', tasti, true);
    ov.querySelector('[data-sp-chiudi]').addEventListener('click', chiudi);

    const campi = () => ({ a: leggiIndirizzi(c('sp-a').value), cc: leggiIndirizzi(c('sp-cc').value), ccn: leggiIndirizzi(c('sp-ccn').value) });
    const info = () => {
      const k = campi(), ko = k.a.ko.concat(k.cc.ko, k.ccn.ko);
      c('sp-info').innerHTML = ko.length ? `<span style="color:var(--bad)">Da correggere: ${esc(ko.join(', '))}</span>` : 'Separa gli indirizzi con una virgola. Chi è in «A» e «Cc» vede gli altri indirizzi; chi è in «Ccn» resta nascosto.';
    };
    ['sp-a', 'sp-cc', 'sp-ccn'].forEach((id) => c(id).addEventListener('input', info));
    info();
    c(inoltro ? 'sp-a' : 'sp-txt').focus();

    // testo iniziale: formula fraterna se il destinatario è un Fratello, neutra per gli altri
    try {
      const [d, firma] = await Promise.all([L.posta.destinatari(), L.posta.firmaSegretario()]);
      const f = a.length === 1 && d.con.map((x) => x.f).find((x) => [x.email, x.email_2].some((e) => String(e || '').trim().toLowerCase() === a[0].email.toLowerCase()));
      const t = c('sp-txt');
      if (!t.value) {
        t.value = f ? 'Carissimo ' + (f.nome || 'Fratello') + ',\n\n\n\nUn triplice fraterno abbraccio.\n' + firma
          : (inoltro ? '' : 'Gentilissimi,') + '\n\n\n\nCordiali saluti.\n' + firma.replace(/^Fr∴ /, '');
        const p = t.value.indexOf('\n\n') + 2;
        t.setSelectionRange(p, p);
      }
    } catch (_) { /* si scrive da zero */ }

    c('sp-invia').addEventListener('click', async () => {
      const k = campi(), ko = k.a.ko.concat(k.cc.ko, k.ccn.ko), tutti = k.a.ok.concat(k.cc.ok, k.ccn.ok);
      if (ko.length) { toast('Correggi gli indirizzi: ' + ko.join(', '), 'bad'); return; }
      if (!k.a.ok.length) { toast('Scrivi almeno un destinatario nel campo «A»', 'bad'); c('sp-a').focus(); return; }
      if (tutti.length > MAX_DESTINATARI) { toast('Al massimo ' + MAX_DESTINATARI + ' destinatari per messaggio', 'bad'); return; }
      if (!c('sp-ogg').value.trim()) { toast('Scrivi l’oggetto', 'bad'); c('sp-ogg').focus(); return; }
      if (!inoltro && !c('sp-txt').value.trim()) { toast('Scrivi il testo della risposta', 'bad'); c('sp-txt').focus(); return; }
      if (all.troppo()) { toast('Allegati troppo pesanti: il massimo è ' + MAX_MB + ' MB in totale', 'bad'); return; }
      const nomi = scelti().map((x) => x.nome).concat(all.nomi());
      const punti = [['A', k.a.ok], ['Cc', k.cc.ok], ['Ccn', k.ccn.ok]].filter((x) => x[1].length).map((x) => x[0] + ': ' + x[1].map((y) => y.email).join(', '));
      punti.push(nomi.length ? 'Allegati: ' + nomi.join(', ') : 'Nessun allegato');
      if (!(await window.LemmiDialogo.conferma({ titolo: inoltro ? 'Inoltrare il messaggio?' : 'Inviare la risposta?', testo: 'Parte dalla casella della Loggia. L’invio non si può annullare.', punti, ok: 'Invia' }))) return;
      const b = c('sp-invia');
      b.disabled = true; inviando = true;
      c('sp-esito').innerHTML = '<div class="muted">Invio in corso, attendi qualche secondo…</div>';
      try {
        const r = await chiama({
          azione: 'invia', modo: inoltro ? 'inoltra' : 'rispondi', cartella: m.cartella, uid: m.uid, a: k.a.ok, cc: k.cc.ok, ccn: k.ccn.ok,
          oggetto: c('sp-ogg').value.trim(), testo: c('sp-txt').value, cita: inoltro || c('sp-cita').checked, sigillo: c('sp-sigillo').checked,
          ricevuta: c('sp-ricevuta').checked, originali: scelti().map((x) => x.indice), allegati: await all.leggi(),
        });
        inviando = false;
        const note = [];
        if (r.falliti && r.falliti.length) note.push('Non recapitata a: ' + r.falliti.join(', ') + '.');
        (r.avvisi || []).forEach((x) => note.push(x));
        togli();
        toast(inoltro ? 'Messaggio inoltrato' : 'Risposta inviata', 'ok');
        if (note.length) await window.LemmiDialogo.conferma({ titolo: 'Messaggio inviato, con un avviso', testo: 'Non inviarlo di nuovo.', punti: note, ok: 'Ho capito', annulla: 'Chiudi' });
        if (fatto) fatto();
      } catch (e) {
        inviando = false; b.disabled = false;
        c('sp-esito').innerHTML = `<div class="notice">${esc(e.message)}</div>`;
      }
    });
  }

  L.scriviPosta = { leggiIndirizzi, scriviIndirizzi, allegati, apri };
})();
