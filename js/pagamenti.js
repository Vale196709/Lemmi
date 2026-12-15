/* Lemmi - sezione Tesoreria (pagamenti e quote).
 * Usa le tabelle e le viste create dallo script lemmi_pagamenti.sql. */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, $, $$, esc, chk, toast, messaggioErrore, fmtData, isoToIt, itToIso, oggi, isAdmin, IC, campo } = L;

  const canPay = () => ['amministratore', 'tesoriere'].includes(state.profilo.ruolo);
  const eur = (x) => L.eur(x);
  const num = (x) => Number(x || 0);
  const STATI = ['Scaduto', 'Da pagare', 'Parziale', 'Pagato', 'Esente'];
  const BADGE = { Pagato: 'ok', Scaduto: 'bad', Parziale: 'warn', 'Da pagare': 'info', Esente: 'gray', 'In regola': 'ok', 'Con scaduti': 'bad', 'In attesa': 'warn' };
  const MODALITA = ['contanti', 'bonifico', 'carta', 'assegno', 'altro'];
  const pag = { anno: new Date().getFullYear(), righe: [], vers: [], coll: [], voci: [], anni: [], fratelli: null, filtri: { q: '', stato: '', voce: '' }, vista: 'scadenza' };

  L.tabsPagamenti = [];

  /* ---------- utilità ---------- */
  // Campo "Fratello": si scrive il cognome e si sceglie dall'elenco
  function campoFratello(frat, o) {
    o = Object.assign({ nome: 'fratello', id: 'm-fratello', label: 'Fratello', req: true, cls: 's6', wid: '' }, o || {});
    return `<div class="f ${o.cls}" ${o.wid ? `id="${o.wid}"` : ''}><label for="${o.id}">${o.label}${o.req ? ' <span class="req">*</span>' : ''}</label>
      <input id="${o.id}" name="${o.nome}" list="dl-${o.id}" autocomplete="off" placeholder="Scrivi il cognome e scegli dall’elenco">
      <datalist id="dl-${o.id}">${frat.map((x) => `<option value="${esc(x.cognome + ' ' + x.nome)}"></option>`).join('')}</datalist></div>`;
  }
  function idFratello(frat, testo) {
    const t = String(testo || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!t) return null;
    const m = frat.find((x) => (x.cognome + ' ' + x.nome).toLowerCase() === t || (x.nome + ' ' + x.cognome).toLowerCase() === t);
    return m ? m.id : null;
  }
  function leggiImporto(s) {            // "600", "600,50", "1.000,50" -> numero ; vuoto -> null ; errore -> NaN
    let t = String(s || '').trim().replace(/\s/g, '');
    if (!t) return null;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
    return Number(t);
  }
  const fmtInput = (x) => (x === null || x === undefined || x === '' ? '' : L.eur(x).replace(/\s*€$/, ''));
  const opzioni = (lista, sel) => lista.map((o) => `<option value="${esc(o.v)}" ${o.v === sel ? 'selected' : ''}>${esc(o.t)}</option>`).join('');

  async function fratelliPag() {
    if (!pag.fratelli) {
      const tab = isAdmin() ? 'fratelli' : 'v_fratelli_tesoreria';
      pag.fratelli = chk(await state.sb.from(tab).select('id,cognome,nome,stato').order('cognome'));
    }
    return pag.fratelli;
  }

  async function carica(anno) {
    const sb = state.sb;
    try {
      const [s, v, c, vo, an] = await Promise.all([
        sb.from('v_scadenze_stato').select('*').eq('anno', anno).order('fratello').order('data_scadenza'),
        sb.from('v_versamenti_elenco').select('*').eq('anno', anno).order('data_versamento', { ascending: false }),
        sb.from('v_incassi_collettivi').select('*').eq('anno', anno),
        sb.from('voci_quota').select('*').eq('attiva', true).order('nome'),
        sb.from('v_scadenze_stato').select('anno'),
      ]);
      pag.righe = chk(s); pag.vers = chk(v); pag.coll = chk(c); pag.voci = chk(vo);
      const anni = new Set(chk(an).map((r) => r.anno));
      const ora = new Date().getFullYear();
      [ora, ora + 1, anno].forEach((a) => anni.add(a));
      pag.anni = Array.from(anni).sort((a, b) => b - a);
    } catch (e) {
      if (/schema cache|does not exist|Could not find/i.test((e && e.message) || '')) {
        throw new Error('Le tabelle dei pagamenti non sono ancora presenti: esegui lo script lemmi_pagamenti.sql nell\'editor SQL di Supabase.');
      }
      throw e;
    }
  }

  /* ---------- finestre ---------- */
  function modal(titolo, corpo, op) {
    op = op || {};
    const ov = document.createElement('div');
    ov.className = 'modal-ov';
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(titolo)}">
      <div class="modal-h"><h2>${esc(titolo)}</h2><button class="btn ghost small" type="button" data-x>Chiudi</button></div>
      <form class="modal-b" novalidate>${corpo}<div class="err mt-10" data-err></div>
        <div class="actions mt-14">
          ${op.senzaConferma ? '' : `<button class="btn gold" type="submit">${esc(op.conferma || 'Salva')}</button>`}
          ${op.extra || ''}
          <button class="btn ghost" type="button" data-x>${op.senzaConferma ? 'Chiudi' : 'Annulla'}</button>
        </div></form></div>`;
    document.body.appendChild(ov);
    const chiudi = () => ov.remove();
    $$('[data-x]', ov).forEach((b) => { b.onclick = chiudi; });
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) chiudi(); });
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') chiudi(); });
    const f = $('form', ov);
    L.mascheraDate(f);
    const err = $('[data-err]', ov);
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      err.textContent = '';
      const btn = $('button[type=submit]', f);
      if (btn) btn.disabled = true;
      try { if (op.onSubmit) await op.onSubmit(f, chiudi, (m) => { err.textContent = m; }); } catch (e) { err.textContent = messaggioErrore(e); }
      if (btn) btn.disabled = false;
    });
    const primo = $('input:not([type=hidden]):not([disabled]), select', f);
    if (primo) primo.focus();
    return { ov, f, chiudi };
  }

  function avviso(titolo, html) {
    modal(titolo, html, { senzaConferma: true });
  }

  const vocePerCodice = (cod) => pag.voci.find((x) => x.codice === cod);

  /* ---------- registra un versamento ---------- */
  async function apriVersamento(sc, preFratello) {
    const frat = sc ? [] : await fratelliPag();
    const personali = pag.voci;
    const corpo = `<div class="form-grid">
      ${sc ? `<div class="f"><div class="kv"><div><span>Fratello</span><b>${esc(sc.fratello)}</b></div><div><span>Voce</span><b>${esc(sc.voce)}${sc.rate_totali > 1 ? ' · rata ' + sc.rata_n + '/' + sc.rate_totali : ''}</b></div><div><span>Residuo</span><b>${eur(sc.residuo)}</b></div></div></div>` : `
        <div class="f s6"><label for="m-voce">Voce</label><select id="m-voce" name="voce">${opzioni(personali.map((x) => ({ v: x.id, t: x.nome })), '')}</select></div>
        ${campoFratello(frat, { wid: 'w-frat' })}
        <div class="f s4" id="w-anno"><label for="m-anno">Anno della quota</label><input id="m-anno" name="anno" inputmode="numeric" maxlength="4" value="${pag.anno}"></div>
        <div class="f s8" id="w-scad"><label for="m-scad">Scadenza da saldare</label><select id="m-scad" name="scadenza"></select></div>`}
      ${campo('data', 'Data del versamento', oggi(), { type: 'date', cls: 's4' })}
      ${campo('importo', 'Importo (€)', sc ? fmtInput(sc.residuo) : '', { cls: 's4', ph: 'es. 600,00' })}
      <div class="f s4"><label for="m-mod">Modalità</label><select id="m-mod" name="modalita"><option value="">—</option>${opzioni(MODALITA.map((x) => ({ v: x, t: x.charAt(0).toUpperCase() + x.slice(1) })), '')}</select></div>
      ${campo('riferimento', 'Riferimento (es. CRO del bonifico)', '', { cls: 's6' })}
      ${campo('note', 'Note', '', { cls: 's6' })}
    </div>`;
    const m = modal(sc ? 'Registra un versamento' : 'Nuovo versamento', corpo, {
      conferma: 'Registra',
      onSubmit: async (f, chiudi, errore) => {
        const data = itToIso(f.elements.data.value);
        if (!data || data === 'ERR') return errore('Inserisci la data del versamento nel formato gg/mm/aaaa.');
        const imp = leggiImporto(f.elements.importo.value);
        if (imp === null || Number.isNaN(imp) || imp <= 0) return errore('Importo non valido: usa cifre, ad esempio 600 oppure 600,50.');
        const pay = { data_versamento: data, importo: imp, modalita: f.elements.modalita.value || null, riferimento: f.elements.riferimento.value.trim() || null, note: f.elements.note.value.trim() || null };
        if (sc) {
          const v = vocePerCodice(sc.voce_codice);
          if (!v) return errore('Voce non trovata: ricarica la pagina.');
          Object.assign(pay, { voce_id: v.id, fratello_id: sc.fratello_id, anno: sc.anno, scadenza_id: sc.id });
        } else {
          const v = pag.voci.find((x) => x.id === f.elements.voce.value);
          if (!v) return errore('Scegli la voce.');
          pay.voce_id = v.id;
          if (v.personale) {
            const anno = Number(f.elements.anno.value);
            const fid = idFratello(frat, f.elements.fratello.value);
            if (!fid) return errore('Indica il nome del Fratello: scrivi il cognome e scegli dall’elenco.');
            if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) return errore('Anno non valido (4 cifre).');
            Object.assign(pay, { fratello_id: fid, anno, scadenza_id: f.elements.scadenza.value || null });
          } else {
            Object.assign(pay, { fratello_id: null, anno: Number(data.slice(0, 4)), scadenza_id: null });
          }
        }
        chk(await state.sb.from('versamenti').insert(pay));
        chiudi(); toast('Versamento registrato', 'ok'); L.route();
      },
    });
    if (sc) return;
    const f = m.f;
    const aggiorna = () => {
      const v = pag.voci.find((x) => x.id === f.elements.voce.value);
      const pers = v ? v.personale : true;
      ['w-anno', 'w-scad'].forEach((id) => $('#' + id, f).classList.toggle('hidden', !pers));
      f.elements.fratello.disabled = !pers;
      f.elements.fratello.placeholder = pers ? 'Scrivi il cognome e scegli dall’elenco' : 'Voce collettiva: non serve indicare il Fratello';
      if (!pers) { f.elements.fratello.value = ''; return; }
      const aperte = pag.righe.filter((r) => r.fratello_id === idFratello(frat, f.elements.fratello.value) && v && r.voce_codice === v.codice && r.anno === Number(f.elements.anno.value) && num(r.residuo) > 0);
      f.elements.scadenza.innerHTML = '<option value="">— nessuna (acconto non collegato) —</option>' + aperte.map((r) =>
        `<option value="${esc(r.id)}">${fmtData(r.data_scadenza)}${r.rate_totali > 1 ? ' · rata ' + r.rata_n + '/' + r.rate_totali : ''} · residuo ${eur(r.residuo)}</option>`).join('');
      if (aperte.length === 1) { f.elements.scadenza.value = aperte[0].id; if (!f.elements.importo.value) f.elements.importo.value = fmtInput(aperte[0].residuo); }
    };
    ['voce', 'fratello', 'anno'].forEach((n) => f.elements[n].addEventListener('change', aggiorna));
    f.elements.fratello.addEventListener('input', aggiorna);
    f.elements.anno.addEventListener('input', aggiorna);
    f.elements.scadenza.addEventListener('change', () => {
      const r = pag.righe.find((x) => x.id === f.elements.scadenza.value);
      if (r && !f.elements.importo.value) f.elements.importo.value = fmtInput(r.residuo);
    });
    if (preFratello) f.elements.fratello.value = preFratello;
    aggiorna();
  }

  /* ---------- genera la capitazione ---------- */
  async function apriGenera() {
    const frat = await fratelliPag();
    const stati = Array.from(new Set(frat.map((x) => x.stato).filter(Boolean)));
    const corpo = `<div class="form-grid">
      <div class="f s4"><label for="g-anno">Anno</label><input id="g-anno" name="anno" inputmode="numeric" maxlength="4" value="${pag.anno}"></div>
      <div class="f s8"><label for="g-mod">Modalità di pagamento</label><select id="g-mod" name="modalita">
        <option value="unica">In unica rata (scadenza 25 gennaio)</option>
        <option value="due_rate">In due rate (25 gennaio e 10 giugno, metà ciascuna)</option></select></div>
      <div class="f"><span class="lbl">Fratelli a cui assegnare la quota</span>
        ${stati.length ? stati.map((s, i) => `<label class="check"><input type="checkbox" name="stato" value="${esc(s)}" ${/attiv/i.test(s) ? 'checked' : ''}> ${esc(s)} <span class="muted">(${frat.filter((x) => x.stato === s).length})</span></label>`).join('')
          : '<span class="muted">Nessuno stato trovato nell\'anagrafica.</span>'}</div>
      <div class="f hint">L\'importo dipende dall\'età di ciascun Fratello (fasce nel database). Le scadenze già esistenti non vengono duplicate. I Fratelli usciti nell\'anno (Oriente Eterno o trasferiti, con la data in scheda) ricevono comunque la quota dell\'anno secondo le regole d\'uscita.</div></div>`;
    modal('Genera la capitazione', corpo, {
      conferma: 'Genera scadenze',
      onSubmit: async (f, chiudi, errore) => {
        const anno = Number(f.elements.anno.value);
        if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) return errore('Anno non valido (4 cifre).');
        const sel = $$('[name=stato]:checked', f).map((x) => x.value);
        if (!sel.length) return errore('Scegli almeno uno stato.');
        const r = chk(await state.sb.rpc('crea_scadenze_capitazione', { p_anno: anno, p_modalita: f.elements.modalita.value, p_stati: sel }));
        chiudi();
        pag.anno = anno;
        const righe = [`<div class="kv"><div><span>Scadenze create</span><b>${num(r.scadenze_create)}</b></div></div>`];
        if (num(r.senza_data_nascita)) righe.push(`<div class="notice">${num(r.senza_data_nascita) === 1 ? 'Un Fratello non ha' : num(r.senza_data_nascita) + ' Fratelli non hanno'} la data di nascita in anagrafica: completa il dato e rilancia, le scadenze già create non si duplicano.</div>`);
        if (num(r.senza_fascia)) righe.push(`<div class="notice">${num(r.senza_fascia) === 1 ? 'Un Fratello non rientra' : num(r.senza_fascia) + ' Fratelli non rientrano'} in nessuna fascia d'età.</div>`);
        if (num(r.con_altro_piano_rate)) righe.push(`<div class="notice">${num(r.con_altro_piano_rate) === 1 ? 'Un Fratello ha già scadenze' : num(r.con_altro_piano_rate) + ' Fratelli hanno già scadenze'} con un piano di rate diverso: non sono state toccate.</div>`);
        if (!num(r.scadenze_create) && !num(r.senza_data_nascita) && !num(r.con_altro_piano_rate)) righe.push('<div class="notice">Nessuna nuova scadenza: erano già tutte presenti, oppure nessun Fratello ha lo stato scelto.</div>');
        avviso('Capitazione ' + anno, righe.join(''));
        L.route();
      },
    });
  }


  /* ---------- capitazione automatica (script 60) ----------
   * All'apertura della Tesoreria, per l'anno in corso, si creano le scadenze di capitazione che mancano:
   * importo per età, una o due rate secondo la scelta di ogni Fratello. I nuovi Fratelli e i cambi di data di
   * nascita, stato o rate li aggiorna il database da solo. Senza lo script 60 resta il vecchio «Genera capitazione». */
  const annoCorrente = () => Number(oggi().slice(0, 4));
  async function capitazioneAuto() {
    if (!canPay() || pag.anno !== annoCorrente() || pag.autoFatto === pag.anno) return;
    pag.autoFatto = pag.anno;
    const r = await state.sb.rpc('capitazione_automatica', { p_anno: pag.anno });
    if (r.error) { if (/capitazione_automatica|function|schema cache/i.test(r.error.message || '')) pag.senzaAuto = true; return; }
    pag.senzaAuto = false;
    const n = num(r.data && r.data.creata) + num(r.data && r.data.ricalcolata);
    if (n) toast('Capitazione ' + pag.anno + ': ' + (n === 1 ? '1 Fratello aggiornato' : n + ' Fratelli aggiornati') + ' in automatico', 'ok');
  }

  async function apriRicalcola() {
    const corpo = `<div class="form-grid">
      <div class="f s4"><label for="rc-anno">Anno</label><input id="rc-anno" name="anno" inputmode="numeric" maxlength="4" value="${pag.anno}"></div>
      <div class="f hint">Crea le scadenze di capitazione che mancano e ricalcola quelle cambiate (età, data di nascita, scelta di una o due rate). Le scadenze con versamenti, sconti o eccezioni non vengono toccate. Per l'anno in corso succede già da solo all'apertura della Tesoreria: serve per un anno diverso o dopo aver corretto dei dati.</div></div>`;
    modal('Ricalcola la capitazione', corpo, {
      conferma: 'Ricalcola',
      onSubmit: async (f, chiudi, errore) => {
        const anno = Number(f.elements.anno.value);
        if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) return errore('Anno non valido (4 cifre).');
        const r = chk(await state.sb.rpc('capitazione_automatica', { p_anno: anno }));
        chiudi();
        pag.anno = anno;
        const righe = [`<div class="kv"><div><span>Create</span><b>${num(r.creata)}</b></div><div><span>Ricalcolate</span><b>${num(r.ricalcolata)}</b></div><div><span>Già a posto</span><b>${num(r.gia_presente)}</b></div></div>`];
        if (num(r.senza_data)) righe.push(`<div class="notice">${num(r.senza_data) === 1 ? 'Un Fratello non ha' : num(r.senza_data) + ' Fratelli non hanno'} la data di nascita in anagrafica: completala e la sua capitazione verrà creata da sola.</div>`);
        if (num(r.senza_fascia)) righe.push(`<div class="notice">${num(r.senza_fascia) === 1 ? 'Un Fratello non rientra' : num(r.senza_fascia) + ' Fratelli non rientrano'} in nessuna fascia d'età.</div>`);
        if (num(r.bloccata)) righe.push(`<div class="notice">Non ricalcolat${num(r.bloccata) === 1 ? 'o' : 'i'} perché ci sono già versamenti, sconti o eccezioni: <b>${esc((r.bloccati || []).join(', '))}</b>. Per loro le scadenze dell'anno restano come sono; se serve, correggile a mano con «Modifica».</div>`);
        avviso('Capitazione ' + anno, righe.join(''));
        L.route();
      },
    });
  }

  /* ---------- nuova scadenza singola ---------- */
  async function apriNuovaScadenza() {
    const frat = await fratelliPag();
    const voci = pag.voci.filter((x) => x.personale && x.tipo_importo !== 'per_eta');
    if (!voci.length) { toast('Nessuna voce disponibile per le scadenze singole.', 'bad'); return; }
    const fisso0 = voci[0].importo_fisso;
    const corpo = `<div class="form-grid">
      <div class="f s6"><label for="n-voce">Voce</label><select id="n-voce" name="voce">${opzioni(voci.map((x) => ({ v: x.codice, t: x.nome })), '')}</select></div>
      ${campoFratello(frat, { id: 'n-frat' })}
      <div class="f s3"><label for="n-anno">Anno</label><input id="n-anno" name="anno" inputmode="numeric" maxlength="4" value="${pag.anno}"></div>
      ${campo('importo', 'Importo (€)', fisso0 !== null && fisso0 !== undefined ? fisso0 : '', { cls: 's4', ph: 'es. 260,00' }).replace(`value="${esc(fisso0)}"`, `value="${esc(fmtInput(fisso0))}"`)}
      ${campo('scadenza', 'Scadenza (facoltativa)', '', { type: 'date', cls: 's5' })}
      <div class="f hidden" id="w-motivo"><label for="n-motivo">Motivo dell’importo diverso da quello previsto <span class="req">*</span></label><input id="n-motivo" name="motivo" placeholder="es. importo concordato con il Venerabile"></div>
      ${campo('note', 'Note', '', { cls: 's12' })}
      <div class="f hint" id="n-hint"></div></div>`;
    const m = modal('Nuova scadenza', corpo, {
      conferma: 'Crea scadenza',
      onSubmit: async (f, chiudi, errore) => {
        const anno = Number(f.elements.anno.value);
        const fid = idFratello(frat, f.elements.fratello.value);
        if (!fid) return errore('Indica il nome del Fratello: scrivi il cognome e scegli dall’elenco.');
        if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) return errore('Anno non valido (4 cifre).');
        const v = voci.find((x) => x.codice === f.elements.voce.value);
        const imp = leggiImporto(f.elements.importo.value);
        if (Number.isNaN(imp)) return errore('Importo non valido: usa cifre, ad esempio 260 oppure 260,50.');
        if (imp === null && (v.importo_fisso === null || v.importo_fisso === undefined)) return errore('Indica l’importo: per questa voce non c’è un importo prestabilito.');
        const dt = itToIso(f.elements.scadenza.value);
        if (dt === 'ERR') return errore('Scadenza non valida: usa il formato gg/mm/aaaa.');
        const diverso = imp !== null && v.importo_fisso !== null && v.importo_fisso !== undefined && imp !== num(v.importo_fisso);
        const motivo = f.elements.motivo.value.trim();
        if (diverso && !motivo) return errore('Indica il motivo dell’importo diverso da quello previsto.');
        const nuovoId = chk(await state.sb.rpc('crea_scadenza_singola', {
          p_voce_codice: v.codice, p_fratello: fid, p_anno: anno, p_importo: imp,
          p_data_scadenza: dt, p_motivo_eccezione: motivo || null, p_note: f.elements.note.value.trim() || null,
        }));
        chiudi();
        // Se la scadenza è nata con un'esenzione per età, lo si comunica subito
        let esente = null;
        try {
          const rr = chk(await state.sb.from('v_scadenze_stato').select('fratello,voce,importo_base,sconto,motivo_eccezione').eq('id', nuovoId).single());
          if (num(rr.sconto) > 0) esente = rr;
        } catch (e) { /* l'avviso è facoltativo */ }
        if (esente) {
          avviso('Scadenza creata con esenzione',
            `<div class="notice"><b>${esc(esente.fratello)}</b> · ${esc(esente.voce)}<br>Importo previsto ${eur(esente.importo_base)}, sconto applicato ${eur(esente.sconto)}.<br>${esc(esente.motivo_eccezione || '')}</div>
             <p class="muted">L’esenzione per età è automatica. Se non va applicata, apri la scadenza con «Modifica» e azzera lo sconto.</p>`);
        } else {
          toast('Scadenza creata', 'ok');
        }
        L.route();
      },
    });
    const f = m.f;
    const aggiorna = (cambiaVoce) => {
      const v = voci.find((x) => x.codice === f.elements.voce.value);
      if (cambiaVoce) f.elements.importo.value = v && v.importo_fisso !== null && v.importo_fisso !== undefined ? fmtInput(v.importo_fisso) : '';
      const imp = leggiImporto(f.elements.importo.value);
      const diverso = v && v.importo_fisso !== null && v.importo_fisso !== undefined && imp !== null && !Number.isNaN(imp) && imp !== num(v.importo_fisso);
      $('#w-motivo', f).classList.toggle('hidden', !diverso);
      const esenz = v && v.esenzione_eta_sotto ? ' L’esenzione per età si applica in automatico alla creazione (si può togliere da «Modifica»).' : '';
      $('#n-hint').textContent = v ? ((v.note || '') + esenz).trim() : '';
    };
    f.elements.voce.addEventListener('change', () => aggiorna(true));
    f.elements.importo.addEventListener('input', () => aggiorna(false));
    aggiorna(false);
  }

  /* ---------- modifica una scadenza ---------- */
  function apriModifica(r) {
    const corpo = `<div class="form-grid">
      <div class="f"><div class="kv"><div><span>Fratello</span><b>${esc(r.fratello)}</b></div><div><span>Voce</span><b>${esc(r.voce)}${r.rate_totali > 1 ? ' · rata ' + r.rata_n + '/' + r.rate_totali : ''}</b></div>
        <div><span>Importo base</span><b>${eur(r.importo_base)}</b></div><div><span>Versato finora</span><b>${eur(r.versato)}</b></div></div></div>
      ${campo('sconto', 'Sconto / esonero (€)', '', { cls: 's4', ph: 'es. 100,00' }).replace('value=""', `value="${esc(num(r.sconto) ? fmtInput(r.sconto) : '')}"`)}
      ${campo('scadenza', 'Scadenza', r.data_scadenza, { type: 'date', cls: 's4' })}
      ${campo('motivo', 'Motivo dello sconto o dell’eccezione', r.motivo_eccezione || '', { cls: 's12' })}
      ${campo('note', 'Note', r.note || '', { cls: 's12' })}</div>`;
    const extra = isAdmin() ? '<button class="btn danger" type="button" data-del>Elimina scadenza</button>' : '';
    const m = modal('Modifica scadenza', corpo, {
      extra,
      onSubmit: async (f, chiudi, errore) => {
        const sc = leggiImporto(f.elements.sconto.value);
        if (Number.isNaN(sc) || (sc !== null && sc < 0)) return errore('Sconto non valido: usa cifre, ad esempio 100 oppure 100,50.');
        if (sc !== null && sc > num(r.importo_base)) return errore('Lo sconto non può superare l’importo base (' + eur(r.importo_base) + ').');
        const dt = itToIso(f.elements.scadenza.value);
        if (dt === 'ERR') return errore('Scadenza non valida: usa il formato gg/mm/aaaa.');
        const motivo = f.elements.motivo.value.trim();
        if (sc && !motivo) return errore('Indica il motivo dello sconto.');
        chk(await state.sb.from('scadenze').update({ sconto: sc || 0, data_scadenza: dt, motivo_eccezione: motivo || null, note: f.elements.note.value.trim() || null }).eq('id', r.id));
        chiudi(); toast('Scadenza aggiornata', 'ok'); L.route();
      },
    });
    const del = $('[data-del]', m.ov);
    if (del) del.onclick = () => {
      if (num(r.versato) > 0) { $('[data-err]', m.ov).textContent = 'Non si può eliminare: ci sono versamenti collegati a questa scadenza.'; return; }
      m.chiudi();
      L.eliminaConAnnulla({ domanda: 'Eliminare questa scadenza?', messaggio: 'Scadenza eliminata', el: $('[data-mod="' + r.id + '"]') ? $('[data-mod="' + r.id + '"]').closest('tr') : null, esegui: async () => chk(await state.sb.from('scadenze').delete().eq('id', r.id)) });
    };
  }

  /* ---------- schede della sezione ---------- */
  function kpi() {
    const dovuto = pag.righe.reduce((a, r) => a + num(r.importo_dovuto), 0);
    const versato = pag.righe.reduce((a, r) => a + num(r.versato), 0);
    const residuo = pag.righe.reduce((a, r) => a + num(r.residuo), 0);
    const scaduto = pag.righe.filter((r) => r.stato === 'Scaduto').reduce((a, r) => a + num(r.residuo), 0);
    return `<div class="grid stats">
      <div class="stat"><div class="n">${eur(dovuto)}</div><div class="l">Dovuto nel ${pag.anno}</div></div>
      <div class="stat"><div class="n">${eur(versato)}</div><div class="l">Incassato (${dovuto ? Math.round(versato / dovuto * 100) : 0}%)</div></div>
      <div class="stat"><div class="n">${eur(residuo)}</div><div class="l">Residuo da incassare</div></div>
      <div class="stat"><div class="n" style="color:${scaduto ? 'var(--bad)' : 'inherit'}">${eur(scaduto)}</div><div class="l">Di cui già scaduto</div></div></div>`;
  }


  /* ---------- scheda economica del Fratello: tutti gli anni, dal più recente ---------- */
  const linkFratello = (id, nome) => (id ? `<a href="javascript:void(0)" class="lnk" data-sf="${esc(id)}" data-sfn="${esc(nome)}" title="Apri la scheda economica">${esc(nome)}</a>` : esc(nome));
  function collegaLinkFratello(c) {
    $$('[data-sf]', c).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); schedaFratello(a.dataset.sf, a.dataset.sfn).catch((er) => toast(messaggioErrore(er), 'bad')); }));
  }

  async function schedaFratello(fid, nome) {
    const sb = state.sb;
    const [sc, ve] = await Promise.all([
      sb.from('v_scadenze_stato').select('*').eq('fratello_id', fid).order('anno', { ascending: false }).order('data_scadenza'),
      sb.from('v_versamenti_elenco').select('*').eq('fratello_id', fid).order('data_versamento', { ascending: false }),
    ]);
    const scad = chk(sc), vers = chk(ve);
    let movs = [];
    try { movs = chk(await sb.from('conto_movimenti').select('id,data_operazione,descrizione,importo,conto').eq('fratello_id', fid).order('data_operazione', { ascending: false })); }
    catch (e) { movs = null; }                       // movimenti del conto non leggibili con questo profilo
    let rateCap = null;
    try { const fr = chk(await sb.from('fratelli').select('rate_capitazione').eq('id', fid).maybeSingle()); rateCap = fr ? fr.rate_capitazione : null; }
    catch (e) { rateCap = null; }                   // script 60 non ancora eseguito
    const conVersamento = new Set(vers.map((x) => x.movimento_id).filter(Boolean));
    const anni = Array.from(new Set([].concat(scad.map((r) => r.anno), vers.map((r) => r.anno), (movs || []).map((m) => Number(String(m.data_operazione).slice(0, 4)))))).filter(Boolean).sort((a, b) => b - a);
    const somma = (l, k) => l.reduce((a, r) => a + num(r[k]), 0);
    const tot = { dov: somma(scad, 'importo_dovuto'), ver: somma(scad, 'versato'), res: somma(scad, 'residuo'), scad: somma(scad.filter((r) => r.stato === 'Scaduto'), 'residuo') };

    const sezione = (a) => {
      const s = scad.filter((r) => r.anno === a), v = vers.filter((r) => r.anno === a), m = (movs || []).filter((x) => String(x.data_operazione).slice(0, 4) === String(a));
      const res = somma(s, 'residuo');
      return `<div class="card mt-14 sf-anno" data-anno="${a}"><h2>${a} <small>dovuto ${eur(somma(s, 'importo_dovuto'))} · versato ${eur(somma(s, 'versato'))} · residuo ${res > 0.004 ? '<b style="color:var(--bad)">' + eur(res) + '</b>' : eur(res)}</small></h2>
        <h3 class="sf-h">Quote</h3>
        ${s.length ? `<div class="table-wrap"><table><thead><tr><th>Voce</th><th class="num">Dovuto</th><th class="num">Versato</th><th class="num">Residuo</th><th>Scadenza</th><th>Stato</th></tr></thead><tbody>
          ${s.map((r) => { const st = L.statoQuota(r); return `<tr><td>${esc(r.voce)}${r.rate_totali > 1 ? ` <span class="muted">· rata ${r.rata_n}/${r.rate_totali}</span>` : ''}${r.motivo_eccezione ? `<div class="hint">Eccezione: ${esc(r.motivo_eccezione)}</div>` : ''}</td>
            <td class="num">${eur(r.importo_dovuto)}</td><td class="num">${eur(r.versato)}</td><td class="num"><b>${eur(r.residuo)}</b></td><td>${fmtData(r.data_scadenza)}</td><td>${L.badgeStato(st, st)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="hint">Nessuna quota per quest’anno.</div>'}
        <h3 class="sf-h">Versamenti</h3>
        ${v.length ? `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Voce</th><th class="num">Importo</th><th>Modalità</th><th>Riferimento</th></tr></thead><tbody>
          ${v.map((x) => `<tr><td>${fmtData(x.data_versamento)}</td><td>${esc(x.voce)}${x.non_collegato ? ' <span class="badge warn">Non collegato</span>' : ''}${x.note ? `<div class="hint">${esc(x.note)}</div>` : ''}</td><td class="num"><b>${eur(x.importo)}</b></td><td>${esc(x.modalita || '—')}</td><td>${esc(x.riferimento || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="hint">Nessun versamento registrato.</div>'}
        ${movs === null ? '' : `<h3 class="sf-h">Movimenti del conto</h3>
        ${m.length ? `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Descrizione</th><th>Conto</th><th class="num">Importo</th><th></th></tr></thead><tbody>
          ${m.map((x) => `<tr><td>${fmtData(x.data_operazione)}</td><td>${esc(x.descrizione || '')}</td><td>${esc(x.conto || '')}</td><td class="num">${eur(x.importo)}</td><td>${conVersamento.has(x.id) ? '<span class="badge ok">Versamento registrato</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="hint">Nessun movimento del conto collegato.</div>'}`}
      </div>`;
    };

    const corpo = `<div class="grid stats">
        <div class="stat"><div class="n">${eur(tot.dov)}</div><div class="l">Dovuto (tutti gli anni)</div></div>
        <div class="stat"><div class="n">${eur(tot.ver)}</div><div class="l">Versato</div></div>
        <div class="stat"><div class="n">${eur(tot.res)}</div><div class="l">Residuo</div></div>
        <div class="stat"><div class="n" style="color:${tot.scad ? 'var(--bad)' : 'inherit'}">${eur(tot.scad)}</div><div class="l">Di cui già scaduto</div></div></div>
      ${rateCap != null ? `<div class="actions mt-14"><label class="lbl" for="sf-rate">Capitazione</label>${canPay() ? `<select id="sf-rate" class="w-auto"><option value="1" ${rateCap !== 2 ? 'selected' : ''}>in unica rata (25 gennaio)</option><option value="2" ${rateCap === 2 ? 'selected' : ''}>in due rate (25 gennaio e 10 giugno)</option></select>` : `<b>${rateCap === 2 ? 'in due rate' : 'in unica rata'}</b>`}<span class="muted">scelta del Fratello</span></div>` : ''}
      <div class="actions mt-14"><label class="lbl" for="sf-anno">Anno</label><select id="sf-anno" class="w-auto"><option value="">Tutti gli anni</option>${anni.map((a) => `<option>${a}</option>`).join('')}</select>
        ${canPay() ? `<button class="btn gold small" type="button" id="sf-ver">${IC.plus} Nuovo versamento</button>` : ''}
        <button class="btn ghost small" type="button" id="sf-stampa">Stampa</button></div>
      <div id="sf-corpo">${anni.length ? anni.map(sezione).join('') : `<div class="empty mt-14">${IC.inbox}<div>Nessun movimento per questo Fratello.</div></div>`}</div>`;
    const m = modal(nome, corpo, { senzaConferma: true });
    $('.modal', m.ov).classList.add('wide');
    $('#sf-anno', m.ov).addEventListener('change', (e) => {
      $$('.sf-anno', m.ov).forEach((d) => d.classList.toggle('hidden', !!e.target.value && d.dataset.anno !== e.target.value));
    });
    if ($('#sf-rate', m.ov)) $('#sf-rate', m.ov).addEventListener('change', async (e) => {
      const n = Number(e.target.value);
      try {
        const r = chk(await sb.rpc('imposta_rate_capitazione', { p_fratello: fid, p_rate: n }));
        if (r === 'bloccata') toast('Scelta salvata. Per il ' + annoCorrente() + ' il piano resta com’è perché ci sono già versamenti, sconti o eccezioni: varrà dal prossimo anno.', 'warn');
        else toast(r === 'aggiornata' ? 'Scelta salvata: scadenze del ' + annoCorrente() + ' aggiornate' : 'Scelta salvata', 'ok');
        m.chiudi(); await schedaFratello(fid, nome); L.route();
      } catch (er) { toast(messaggioErrore(er), 'bad'); e.target.value = String(rateCap); }
    });
    if (canPay()) $('#sf-ver', m.ov).onclick = () => { m.chiudi(); apriVersamento(null, nome).catch((e) => toast(messaggioErrore(e), 'bad')); };
    $('#sf-stampa', m.ov).onclick = () => {
      const w = window.open('', '_blank');
      if (!w) { toast('Il browser ha bloccato la finestra di stampa: consenti le finestre a comparsa.', 'bad'); return; }
      const visibili = $$('.sf-anno', m.ov).filter((d) => !d.classList.contains('hidden')).map((d) => d.outerHTML).join('');
      w.document.write(`<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Situazione economica - ${esc(nome)}</title><style>
        body{font:13px/1.4 system-ui,sans-serif;color:#1b2440;margin:24px} h1{font-size:20px;margin:0 0 4px} h2{font-size:16px;margin:18px 0 6px;border-bottom:1px solid #ccd;padding-bottom:4px} h2 small{font-weight:400;color:#5f6b87;font-size:12px}
        h3{font-size:13px;margin:10px 0 4px;color:#46526f} table{width:100%;border-collapse:collapse;margin-bottom:6px} th,td{text-align:left;padding:4px 6px;border-bottom:1px solid #e2e7f1;vertical-align:top} th{font-size:11px;color:#5f6b87;text-transform:uppercase}
        .num{text-align:right;white-space:nowrap} .hint{color:#5f6b87;font-size:12px} .badge{font-size:11px;border:1px solid #ccd;border-radius:8px;padding:0 5px} .tot{display:flex;gap:24px;margin:10px 0}
      ${L.stampaCss ? L.stampaCss() : ''}</style></head><body>${L.stampaTesta ? L.stampaTesta('Situazione economica') : ''}<h1>Situazione economica · ${esc(nome)}</h1>
        <div class="tot"><div>Dovuto <b>${eur(tot.dov)}</b></div><div>Versato <b>${eur(tot.ver)}</b></div><div>Residuo <b>${eur(tot.res)}</b></div><div>Già scaduto <b>${eur(tot.scad)}</b></div></div>
        ${visibili}<script>window.onload=function(){window.print()}<\/script></body></html>`);
      w.document.close();
    };
  }

  const SITUAZIONI = ['Con scaduti', 'In attesa', 'In regola', 'Esente'];
  const situazione = (x) => (x.dov === 0 ? 'Esente' : x.res <= 0.004 ? 'In regola' : x.scad > 0 ? 'Con scaduti' : 'In attesa');

  function tabScadenze() {
    const c = $('#p-corpo');
    const perFr = pag.vista === 'fratello';
    const voci = Array.from(new Set(pag.righe.map((r) => r.voce)));
    if (perFr && pag.filtri.stato && !SITUAZIONI.includes(pag.filtri.stato)) pag.filtri.stato = '';
    if (!perFr && pag.filtri.stato && !STATI.includes(pag.filtri.stato)) pag.filtri.stato = '';
    const stati = perFr ? SITUAZIONI : STATI;
    c.innerHTML = `<div class="pvista" role="group" aria-label="Vista"><button type="button" class="ppill${perFr ? '' : ' on'}" data-vista="scadenza">Per scadenza</button><button type="button" class="ppill${perFr ? ' on' : ''}" data-vista="fratello">Per Fratello</button></div>
      <div class="actions mb-14">
      <div class="searchbar">${IC.search}<input id="p-q" type="search" placeholder="Cerca un Fratello…" value="${esc(pag.filtri.q)}"></div>
      <select id="p-stato" class="w-auto"><option value="">${perFr ? 'Tutte le situazioni' : 'Tutti gli stati'}</option>${opzioni(stati.map((x) => ({ v: x, t: x })), pag.filtri.stato)}</select>
      <select id="p-voce" class="w-auto"><option value="">Tutte le voci</option>${opzioni(voci.map((x) => ({ v: x, t: x })), pag.filtri.voce)}</select>
      <span class="muted" id="p-conta"></span></div>
      ${perFr ? '<div class="table-wrap"><table><thead><tr><th>Fratello</th><th class="num">Dovuto</th><th class="num">Versato</th><th class="num">Residuo</th><th class="num">Scadute</th><th>Situazione</th></tr></thead><tbody id="p-righe"></tbody><tfoot id="p-tot"></tfoot></table></div>'
        : '<div class="table-wrap"><table><thead><tr><th>Fratello</th><th>Voce</th><th>Età</th><th class="num">Dovuto</th><th class="num">Versato</th><th class="num">Residuo</th><th>Scadenza</th><th>Stato</th><th></th></tr></thead><tbody id="p-righe"></tbody></table></div>'}
      ${canPay() && !pag.senzaAuto ? '<div class="actions mt-14"><span class="muted">La capitazione si crea da sola, in una o due rate secondo la scelta di ciascun Fratello.</span><button type="button" class="btn ghost small" id="p-ricalc">Ricalcola capitazione…</button></div>' : ''}`;
    if ($('#p-ricalc', c)) $('#p-ricalc', c).onclick = () => apriRicalcola();
    const vuoto = (n) => `<tr><td colspan="${n}"><div class="empty">${IC.inbox}<div>${pag.righe.length ? 'Nessun risultato.' : 'Nessuna scadenza per il ' + pag.anno + '.' + (canPay() ? ' Usa «Genera capitazione» per crearle.' : '')}</div></div></td></tr>`;
    const disegnaScadenze = () => {
      const q = pag.filtri.q.trim().toLowerCase();
      const f = pag.righe.filter((r) => (!q || r.fratello.toLowerCase().includes(q)) && (!pag.filtri.stato || r.stato === pag.filtri.stato) && (!pag.filtri.voce || r.voce === pag.filtri.voce));
      $('#p-conta').textContent = f.length + (f.length === 1 ? ' scadenza' : ' scadenze');
      $('#p-righe').innerHTML = f.length ? f.map((r) => { const sv = L.statoQuota(r), col = L.coloreStato(sv); return `<tr class="${col === 'bad' || col === 'warn' ? 'st-' + col : ''}">
        <td><b>${linkFratello(r.fratello_id, r.fratello)}</b></td>
        <td>${esc(r.voce)}${r.rate_totali > 1 ? ` <span class="muted">· rata ${r.rata_n}/${r.rate_totali}</span>` : ''}${r.motivo_eccezione ? `<div class="hint">Eccezione: ${esc(r.motivo_eccezione)}</div>` : ''}</td>
        <td>${r.eta_calcolata === null || r.eta_calcolata === undefined ? '—' : esc(r.eta_calcolata)}</td>
        <td class="num">${eur(r.importo_dovuto)}</td><td class="num">${eur(r.versato)}</td><td class="num"><b>${eur(r.residuo)}</b></td>
        <td>${fmtData(r.data_scadenza)}</td><td>${L.badgeStato(sv, sv)}</td>
        <td class="act">${canPay() ? `${num(r.residuo) > 0 ? `<button class="btn ghost small" data-ver="${esc(r.id)}">Versamento</button> ` : ''}<button class="btn ghost small" data-mod="${esc(r.id)}">Modifica</button>` : ''}</td></tr>`; }).join('')
        : vuoto(9);
      $$('[data-ver]', c).forEach((b) => b.addEventListener('click', () => apriVersamento(pag.righe.find((x) => x.id === b.dataset.ver))));
      $$('[data-mod]', c).forEach((b) => b.addEventListener('click', () => apriModifica(pag.righe.find((x) => x.id === b.dataset.mod))));
      collegaLinkFratello(c);
    };
    // una riga per Fratello (ex scheda «Riepilogo»): chi deve di più in cima; il filtro per voce restringe i conti
    const disegnaFratelli = () => {
      const q = pag.filtri.q.trim().toLowerCase();
      const per = {};
      pag.righe.filter((r) => !pag.filtri.voce || r.voce === pag.filtri.voce).forEach((r) => {
        const x = per[r.fratello_id] || (per[r.fratello_id] = { id: r.fratello_id, nome: r.fratello, dov: 0, ver: 0, res: 0, scad: 0 });
        x.dov += num(r.importo_dovuto); x.ver += num(r.versato); x.res += num(r.residuo); if (r.stato === 'Scaduto') x.scad++;
      });
      const tutti = Object.values(per).sort((a, b) => b.res - a.res || a.nome.localeCompare(b.nome));
      const f = tutti.filter((x) => (!q || x.nome.toLowerCase().includes(q)) && (!pag.filtri.stato || situazione(x) === pag.filtri.stato));
      const nScad = tutti.filter((x) => situazione(x) === 'Con scaduti').length;
      $('#p-conta').textContent = f.length + (f.length === 1 ? ' Fratello' : ' Fratelli') + (nScad ? ' · ' + nScad + ' con scaduti' : '');
      $('#p-righe').innerHTML = f.length ? f.map((x) => { const st = situazione(x); return `<tr class="${st === 'Con scaduti' ? 'st-bad' : ''}"><td><b>${linkFratello(x.id, x.nome)}</b></td>
        <td class="num">${eur(x.dov)}</td><td class="num">${eur(x.ver)}</td><td class="num"><b>${eur(x.res)}</b></td><td class="num">${x.scad || '—'}</td><td>${L.badgeStato(st, st)}</td></tr>`; }).join('') : vuoto(6);
      const som = (k) => f.reduce((a, x) => a + x[k], 0);
      $('#p-tot').innerHTML = f.length > 1 ? `<tr><td><b>Totale</b></td><td class="num"><b>${eur(som('dov'))}</b></td><td class="num"><b>${eur(som('ver'))}</b></td><td class="num"><b>${eur(som('res'))}</b></td><td class="num"><b>${som('scad') || '—'}</b></td><td></td></tr>` : '';
      collegaLinkFratello(c);
    };
    const disegna = perFr ? disegnaFratelli : disegnaScadenze;
    $$('[data-vista]', c).forEach((b) => b.addEventListener('click', () => { if (pag.vista !== b.dataset.vista) { pag.vista = b.dataset.vista; tabScadenze(); } }));
    $('#p-q').addEventListener('input', (e) => { pag.filtri.q = e.target.value; disegna(); });
    $('#p-stato').addEventListener('change', (e) => { pag.filtri.stato = e.target.value; disegna(); });
    $('#p-voce').addEventListener('change', (e) => { pag.filtri.voce = e.target.value; disegna(); });
    disegna();
  }

  function tabVersamenti() {
    const c = $('#p-corpo');
    const totale = pag.vers.reduce((a, x) => a + num(x.importo), 0);
    const nonColl = pag.vers.filter((x) => x.non_collegato);
    c.innerHTML = `
      ${pag.coll.map((x) => `<div class="notice" style="background:var(--gold-soft);color:var(--gold-ink)"><b>${esc(x.voce)}</b> · ${num(x.n_versamenti)} versament${num(x.n_versamenti) === 1 ? 'o' : 'i'} nel ${pag.anno}: <b>${eur(x.totale)}</b></div>`).join('')}
      ${nonColl.length ? `<div class="notice">${nonColl.length} versament${nonColl.length === 1 ? 'o non è collegato' : 'i non sono collegati'} a una scadenza (${eur(nonColl.reduce((a, x) => a + num(x.importo), 0))}).</div>` : ''}
      <div class="table-wrap"><table><thead><tr><th>Data</th><th>Fratello</th><th>Voce</th><th class="num">Importo</th><th>Modalità</th><th>Riferimento</th><th></th><th></th></tr></thead><tbody>
      ${pag.vers.length ? pag.vers.map((x) => `<tr><td>${fmtData(x.data_versamento)}</td><td>${x.fratello ? '<b>' + esc(x.fratello) + '</b>' : '<span class="muted">Collettivo</span>'}</td><td>${esc(x.voce)}</td>
        <td class="num"><b>${eur(x.importo)}</b></td><td>${esc(x.modalita || '—')}</td><td>${esc(x.riferimento || '')}</td>
        <td>${x.non_collegato ? '<span class="badge warn">Non collegato</span>' : ''}</td>
        <td class="act">${isAdmin() ? `<button class="btn danger small" data-delv="${esc(x.id)}">Elimina</button>` : ''}</td></tr>`).join('')
        : `<tr><td colspan="8"><div class="empty">${IC.inbox}<div>Nessun versamento registrato per il ${pag.anno}.</div></div></td></tr>`}
      </tbody>${pag.vers.length ? `<tfoot><tr><td colspan="3"><b>Totale</b></td><td class="num"><b>${eur(totale)}</b></td><td colspan="4"></td></tr></tfoot>` : ''}</table></div>`;
    $$('[data-delv]', c).forEach((b) => b.addEventListener('click', () => {
      L.eliminaConAnnulla({ domanda: 'Eliminare questo versamento?', messaggio: 'Versamento eliminato', el: b.closest('tr'), esegui: async () => chk(await state.sb.from('versamenti').delete().eq('id', b.dataset.delv)) });
    }));
  }

  L.pagamenti = { schedaFratello, linkFratello, collegaLinkFratello, pag, modal, avviso, leggiImporto, fmtInput, opzioni, fratelliPag, eur, num, canPay, BADGE, campoFratello, idFratello, vocePerCodice };

  /* ---------- vista principale ---------- */
  L.viste.pagamenti = async function (v, parti) {
    const extra = L.tabsPagamenti.filter((t) => t.ruoli.includes(state.profilo.ruolo));
    const MOSTRA_VERSAMENTI = false;     // scheda «Versamenti» nascosta per ora: per riattivarla basta mettere true
    const elenco = extra.map((t) => ({ id: t.id, titolo: t.titolo })).concat([{ id: 'scadenze', titolo: 'Scadenze' }], MOSTRA_VERSAMENTI ? [{ id: 'versamenti', titolo: 'Versamenti' }] : []);
    if (parti[1] === 'riepilogo') { pag.vista = 'fratello'; parti = [parti[0], 'scadenze']; }   // vecchio indirizzo: ora è la vista «Per Fratello» di Scadenze
    const tab = elenco.some((t) => t.id === parti[1]) ? parti[1] : elenco[0].id;
    const tabExtra = extra.find((t) => t.id === tab);
    await capitazioneAuto();
    await carica(pag.anno);
    v.innerHTML = `
      <div class="page-head"><div><h1>Tesoreria</h1><p>Capitazione, aumenti di salario, iniziazioni e Tronco della Vedova</p></div>
        <div class="right actions">
          <label class="lbl" for="p-anno">Anno</label><select id="p-anno" class="w-auto">${pag.anni.map((a) => `<option value="${a}" ${a === pag.anno ? 'selected' : ''}>${a}</option>`).join('')}</select>
          ${canPay() ? `<button class="btn gold" id="b-nver">${IC.plus} Nuovo versamento</button><button class="btn ghost" id="b-nsc">Nuova scadenza</button>${pag.senzaAuto ? '<button class="btn ghost" id="b-gen">Genera capitazione</button>' : ''}` : ''}
        </div></div>
      ${tabExtra && tabExtra.senzaKpi ? '' : kpi()}
      <div class="tabs">${elenco.map((t) => `<a class="tab ${tab === t.id ? 'on' : ''}" href="#/pagamenti/${esc(t.id)}">${esc(t.titolo)}</a>`).join('')}</div>
      <div id="p-corpo"></div>`;
    $('#p-anno').addEventListener('change', (e) => { pag.anno = Number(e.target.value); pag.filtri = { q: '', stato: '', voce: '' }; L.route(); });
    if (canPay()) {
      $('#b-nver').onclick = () => apriVersamento(null).catch((e) => toast(messaggioErrore(e), 'bad'));
      $('#b-nsc').onclick = () => apriNuovaScadenza().catch((e) => toast(messaggioErrore(e), 'bad'));
      if ($('#b-gen')) $('#b-gen').onclick = () => apriGenera().catch((e) => toast(messaggioErrore(e), 'bad'));
    }
    if (tabExtra) await tabExtra.render($('#p-corpo'), L.pagamenti);
    else if (tab === 'versamenti') tabVersamenti(); else tabScadenze();
  };
})();
