/* Lemmi - Convocazioni per e-mail (gratuito, nessuna password nell'app).
 * Pulsante «E-mail» accanto a WhatsApp nel Calendario e nella modalità Tornata: apre una finestra con
 * anteprima modificabile (oggetto e testo), destinatari (Fratelli attivi con e-mail valida, in Ccn) e
 * l'elenco di chi non ha un'e-mail valida. «Apri nel programma di posta» usa un link mailto:, quindi
 * l'e-mail parte dalla casella di chi la invia (es. Aruba). Dopo l'invio «Segna come inviata» la registra
 * (registro degli invii, script 58) e, se si vuole, porta la tornata allo stato «Convocata».
 * Dalla v0.86.0 anche «Invio dall'app»: la funzione Edge «invia-convocazione» spedisce dalla casella della
 * Loggia (SMTP Aruba, porta 465; password solo nei segreti di Supabase) a gruppi di Fratelli in Ccn e registra l'invio.
 * Conferenze via web: se la tornata non ha un collegamento si usa il link Meet ricorrente dei dati della Loggia. */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, $, esc, chk, toast, messaggioErrore, fmtData, eur } = L;

  const RUOLI = ['amministratore', 'venerabile', 'segretario'];
  const puo = () => RUOLI.includes(state.profilo && state.profilo.ruolo);
  const LIMITE_MAILTO = 1900;   // oltre questa lunghezza alcuni programmi di posta tagliano il link

  const IC_MAIL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/></svg>';
  const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const dataLunga = (iso) => { if (!iso) return ''; const [a, m, g] = iso.split('-').map(Number); return GIORNI[new Date(Date.UTC(a, m - 1, g)).getUTCDay()] + ' ' + g + ' ' + MESI[m - 1] + ' ' + a; };
  const TIPI = { ordinaria: 'Tornata rituale', informale: 'Conferenza via web', straordinaria: 'Tornata straordinaria', agape: 'Agape' };
  const GRADO = { apprendista: 'di Apprendista', compagno: 'di Compagno d’Arte', maestro: 'di Maestro' };
  const hhmm = (t) => (t ? String(t).slice(0, 5) : '');

  // collegamento della tornata, o quello ricorrente della Loggia per le conferenze via web
  function collegamento(t) {
    if (t && t.link_online) return t.link_online;
    const meet = state.loggia && state.loggia.link_meet;
    return t && t.tipo === 'informale' && meet ? meet : '';
  }
  L.collegamentoTornata = collegamento;

  function intestazione() {
    const l = state.loggia || {};
    return ['R∴L∴ ' + (l.nome || ''), l.numero ? 'n. ' + l.numero : '', l.oriente ? '– Or∴ di ' + l.oriente : ''].filter(Boolean).join(' ').trim();
  }

  function oggetto(t) {
    if (t.tipo === 'informale') return (t.stato === 'annullata' ? 'ANNULLATA – ' : 'Convocazione – ') + 'Tornata Informale telematica – ' + dataLunga(t.data);
    const tipo = TIPI[t.tipo] || 'Tornata';
    const grado = t.tipo !== 'informale' && t.tipo !== 'agape' && t.grado ? ' ' + (GRADO[t.grado] || '') : '';
    return (t.stato === 'annullata' ? 'ANNULLATA – ' : 'Convocazione – ') + tipo + grado + ' – ' + dataLunga(t.data);
  }

  const oraVirgola = (t) => (t ? String(t).slice(0, 5).replace(':', ',') : '');

  // firma: «Fr∴ Nome Cognome / Segretario», dal Segretario più recente della Storia delle cariche
  // (anno di inizio fino all'anno prossimo: il nuovo Segretario firma già dall'insediamento di fine anno)
  async function firmaSegretario() {
    try {
      const anno = new Date().getFullYear();
      const r = chk(await state.sb.from('cariche_storico').select('carica, anno_dal, fratelli(nome, cognome)').ilike('carica', 'segretario')
        .not('anno_dal', 'is', null).lte('anno_dal', anno + 1).order('anno_dal', { ascending: false }).limit(1));
      const f = r && r[0] && r[0].fratelli;
      if (f && (f.nome || f.cognome)) return 'Fr∴ ' + [f.nome, f.cognome].filter(Boolean).join(' ') + '\nSegretario';
    } catch (e) { /* firma generica */ }
    return 'Il Segretario';
  }

  function testo(t, firma) {
    firma = firma || 'Il Segretario';
    const tipo = TIPI[t.tipo] || 'Tornata';
    const grado = t.tipo !== 'informale' && t.tipo !== 'agape' && t.grado ? ' ' + (GRADO[t.grado] || '') : '';
    const link = collegamento(t);

    // conferenza via web: modello della Segreteria
    if (t.tipo === 'informale') {
      const r = ['Carissimi Fratelli,'];
      if (t.stato === 'annullata') {
        r.push(`d’ordine del Maestro Venerabile Vi informo che la Tornata Informale telematica prevista per ${dataLunga(t.data)} è ANNULLATA.`);
      } else {
        r.push(`d’ordine del Maestro Venerabile Vi informo che ${dataLunga(t.data)}${oraVirgola(t.ora) ? ' alle ore ' + oraVirgola(t.ora) : ''} ci riuniremo in Tornata Informale telematica utilizzando il seguente link`, '', link || '[link da inserire]');
        if (t.relatore) r.push('', 'Relatore: ' + t.relatore);
        if (t.ordine_del_giorno) r.push('', 'Ordine del giorno:', t.ordine_del_giorno);
      }
      r.push('', '', 'In attesa di incontrarVi, Vi giunga forte il TFA mio e del nostro Maestro Venerabile.', firma);
      return r.join('\n');
    }

    const r = [intestazione(), '', 'Carissimi Fratelli,', ''];
    if (t.stato === 'annullata') r.push(`vi comunico che la ${tipo.toLowerCase()}${grado} prevista per ${dataLunga(t.data)} è ANNULLATA.`);
    else r.push(`siete convocati alla ${tipo.toLowerCase()}${grado} che si terrà ${dataLunga(t.data)}${hhmm(t.ora) ? ' alle ore ' + hhmm(t.ora) : ''}.`);
    if (t.stato !== 'annullata') {
      r.push('');
      if (link) r.push('Collegamento: ' + link);
      if (t.luogo) r.push('Luogo: ' + t.luogo);
      if (t.relatore) r.push('Relatore: ' + t.relatore);
      if (t.ordine_del_giorno) r.push('', 'Ordine del giorno:', t.ordine_del_giorno);
      if (t.con_agape && t.tipo !== 'agape') r.push('', 'Seguirà l’agape fraterna' + (t.quota_agape ? ' (' + eur(t.quota_agape) + ' a persona)' : '') + ': conferma la presenza' + (t.adesioni_entro ? ' entro il ' + fmtData(t.adesioni_entro) : '') + ' dall’app o rispondendo a questa e-mail.');
      else if (t.tipo === 'agape') r.push('', 'Conferma la presenza' + (t.adesioni_entro ? ' entro il ' + fmtData(t.adesioni_entro) : '') + ' dall’app o rispondendo a questa e-mail' + (t.quota_agape ? ' (quota ' + eur(t.quota_agape) + ' a persona)' : '') + '.');
    }
    r.push('', 'Un triplice fraterno abbraccio.', '', firma);
    return r.join('\n');
  }

  // Fratelli attivi: chi ha un'e-mail valida (prima o, se manca o è sbagliata, la seconda) e chi no
  async function destinatari() {
    const [righe, gradi] = await Promise.all([
      state.sb.from('fratelli').select('id,cognome,nome,email,email_2,stato').eq('stato', 'attivo').order('cognome').order('nome').then(chk),
      state.sb.from('v_fratelli_completi').select('id,grado_attuale').eq('stato', 'attivo').then((r) => (r.error ? [] : r.data || [])),
    ]);
    const gradoDi = new Map(gradi.map((g) => [g.id, g.grado_attuale]));
    righe.forEach((f) => { f.grado = gradoDi.get(f.id) || null; });
    const valida = (e) => !!String(e || '').trim() && !(window.LemmiControlli && window.LemmiControlli.email(e).errore);
    const con = [], senza = [], visti = new Set();
    righe.forEach((f) => {
      const e = valida(f.email) ? String(f.email).trim() : valida(f.email_2) ? String(f.email_2).trim() : '';
      if (!e) { senza.push({ f, motivo: (f.email || f.email_2) ? 'e-mail non valida' : 'e-mail mancante' }); return; }
      const k = e.toLowerCase();
      if (visti.has(k)) return;              // stessa e-mail per due schede: una sola volta
      visti.add(k); con.push({ f, e });
    });
    return { con, senza };
  }

  // chiamata alla funzione Edge «invia-convocazione»
  async function chiama(corpo) {
    const { data: ses } = await state.sb.auth.getSession();
    const headers = ses && ses.session ? { Authorization: 'Bearer ' + ses.session.access_token } : {};
    const { data, error } = await state.sb.functions.invoke('invia-convocazione', { body: corpo, headers });
    if (error) {
      let msg = error.message || 'Errore';
      const st = error.context && error.context.status;
      try { const j = await error.context.json(); if (j && j.errore) msg = j.errore; } catch (_) { /* nessun dettaglio */ }
      if (st === 404 || /failed to send|fetch/i.test(msg)) msg = 'La funzione «invia-convocazione» non risulta pubblicata su Supabase.';
      throw new Error(msg);
    }
    if (data && data.errore && !data.ok) throw new Error(data.errore);
    return data || {};
  }

  async function registro(ids) {
    if (!ids.length) return [];
    try { return chk(await state.sb.from('invii_convocazione').select('*').in('tornata_id', ids).order('inviato_il', { ascending: false })); }
    catch (e) { return null; }   // script 58 non ancora eseguito
  }
  const dataOra = (ts) => { const d = new Date(ts); return d.toLocaleDateString('it-IT') + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); };
  const CANALE = { email_app: 'dall’app', email: 'dal programma di posta', whatsapp: 'WhatsApp' };
  const rigaInvio = (r) => `${dataOra(r.inviato_il)} · ${esc(r.inviato_da_nome || '')} · ${esc(CANALE[r.canale] || '')} · ${r.destinatari || 0} Fratelli${r.senza_email ? ` (${r.senza_email} senza e-mail)` : ''}${r.non_recapitati ? ` · ${r.non_recapitati} non recapitati` : ''}`;
  // riga del registro apribile con l'elenco dei Fratelli raggiunti (dagli invii registrati dalla v0.88.0)
  function voceInvio(r) {
    const el = Array.isArray(r.elenco) ? r.elenco : null;
    if (!el || !el.length) return `<li>${rigaInvio(r)}${r.canale !== 'whatsapp' ? ' <span class="muted t-small">(elenco dei nomi non disponibile)</span>' : ''}</li>`;
    const ko = el.filter((x) => x.esito === 'non_recapitata');
    const ric = r.ricevuta && r.canale === 'email_app' ? ` data-ric-invio="${esc(r.id)}"` : '';
    return `<li><details class="cv-reg"${ric}><summary>${rigaInvio(r)}${ric ? ' <span class="ric-conta" data-ric-conta></span>' : ''} · <u>vedi i nomi</u></summary>
      ${ko.length ? `<div class="notice mt-8"><b>Non recapitata a:</b> ${ko.map((x) => esc(x.nome + ' (' + x.email + ')')).join(', ')}</div>` : ''}
      <ol class="cv-reg-lista mt-8">${el.map((x) => `<li class="${x.esito === 'non_recapitata' ? 'ko' : ''}" data-email="${esc(String(x.email || '').toLowerCase())}">${esc(x.nome)} <span class="muted t-small">${esc(x.email)}${x.esito === 'non_recapitata' ? ' · non recapitata' : ''}</span></li>`).join('')}</ol>
    </details></li>`;
  }

  async function copia(t, ok) {
    try { await navigator.clipboard.writeText(t); toast(ok, 'ok'); return true; } catch (e) { toast('Copia non riuscita: seleziona il testo e copialo a mano', 'bad'); return false; }
  }

  async function apri(t) {
    const ov = document.createElement('div');
    ov.className = 'modal-ov';
    ov.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="cv-t">
      <div class="modal-h"><h2 id="cv-t">Convocazione per e-mail</h2><button class="btn ghost small" type="button" data-chiudi>Chiudi</button></div>
      <div class="modal-b" id="cv-b">${L.attesa('Preparo i destinatari')}</div></div>`;
    document.body.appendChild(ov);
    const chiudi = () => { ov.remove(); document.removeEventListener('keydown', esc_); };
    const esc_ = (e) => { if (e.key === 'Escape') chiudi(); };
    document.addEventListener('keydown', esc_);
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-chiudi]')) chiudi(); });

    let d, invii;
    let firma;
    try { [d, invii, firma] = await Promise.all([destinatari(), registro([t.id]), firmaSegretario()]); }
    catch (e) { $('#cv-b', ov).innerHTML = `<div class="notice">${esc(messaggioErrore(e))}</div>`; return; }
    // destinatari scelti: per le tornate di grado, preselezionati solo i Fratelli che possono partecipare
    const AMMESSI = { maestro: ['maestro'], compagno: ['compagno', 'maestro'] };
    const ammesso = (f, g) => !AMMESSI[g] || !f.grado || AMMESSI[g].includes(f.grado);
    const gradoTornata = ['ordinaria', 'straordinaria'].includes(t.tipo) ? t.grado : null;
    const scelti = new Set(d.con.filter((x) => ammesso(x.f, gradoTornata)).map((x) => x.f.id));
    const sel = () => d.con.filter((x) => scelti.has(x.f.id));
    const indirizzi = () => sel().map((x) => x.e);
    const GR = { apprendista: 'Apprendista', compagno: 'Compagno', maestro: 'Maestro' };
    const mio = (state.user && state.user.email) || '';
    const senzaLink = t.tipo === 'informale' && !collegamento(t);

    $('#cv-b', ov).innerHTML = `
      ${senzaLink ? '<div class="notice mb-14">Conferenza via web senza collegamento: inserisci il link nella tornata o il link Meet ricorrente in Configurazione › Loggia.</div>' : ''}
      <div class="grid cols-3 mb-14">
        <div class="stat"><div class="n" id="cv-n">${scelti.size}</div><div class="l">Fratelli scelti (in copia nascosta)</div></div>
        <div class="stat"><div class="n">${d.senza.length}</div><div class="l">Fratelli attivi senza e-mail valida</div></div>
        <div class="stat"><div class="n">${invii === null ? '—' : invii.length}</div><div class="l">Invii già registrati</div></div></div>
      <div class="form-grid">
        <div class="f s12"><label for="cv-ogg">Oggetto</label><input id="cv-ogg" value="${esc(oggetto(t))}"></div>
        <div class="f s12"><label for="cv-txt">Testo (puoi modificarlo prima di inviare)</label><textarea id="cv-txt" rows="14">${esc(testo(t, firma))}</textarea></div>
      </div>
      <details class="card mt-8" id="cv-dest" ${scelti.size < d.con.length ? 'open' : ''}>
        <summary><b>Destinatari</b>: <span id="cv-dest-n">${scelti.size}</span> di ${d.con.length} Fratelli con e-mail${gradoTornata && AMMESSI[gradoTornata] ? ` <span class="muted">(tornata di ${esc(GR[gradoTornata])}: preselezionati solo i Fratelli di quel grado${gradoTornata === 'compagno' ? ' e i Maestri' : ''})</span>` : ''}</summary>
        <div class="actions mt-8" style="flex-wrap:wrap">
          <button class="btn ghost small" type="button" data-cv-scegli="tutti">Tutti</button>
          <button class="btn ghost small" type="button" data-cv-scegli="nessuno">Nessuno</button>
          <button class="btn ghost small" type="button" data-cv-scegli="compagno">Compagni e Maestri</button>
          <button class="btn ghost small" type="button" data-cv-scegli="maestro">Solo Maestri</button>
          <input type="search" id="cv-cerca" placeholder="Cerca un Fratello…" style="max-width:220px">
        </div>
        <div class="cv-lista mt-8">${d.con.map((x) => `<label class="chk-riga cv-fr" data-nome="${esc((x.f.cognome + ' ' + x.f.nome).toLowerCase())}">
          <input type="checkbox" data-cv-id="${esc(x.f.id)}" ${scelti.has(x.f.id) ? 'checked' : ''}>
          <span>${esc(x.f.cognome + ' ' + x.f.nome)} <span class="muted t-small">${esc(GR[x.f.grado] || 'grado non indicato')} · ${esc(x.e)}</span></span></label>`).join('')}</div>
      </details>
      <div class="card mt-8">
        <p class="m-b6"><b>Invio dall’app</b> con la casella della Loggia: parte ai Fratelli scelti in copia nascosta, con il sigillo della Loggia in fondo, e resta nel registro.</p>
        ${t.stato === 'programmata' ? '<label class="chk-riga"><input type="checkbox" id="cv-app-stato" checked> Porta la tornata allo stato «Convocata»</label>' : ''}
        <label class="chk-riga"><input type="checkbox" id="cv-ricevuta" checked> Chiedi la ricevuta di lettura <span class="muted t-small">(le ricevute arrivano nella casella della Loggia)</span></label>
        <div class="actions mt-8" style="flex-wrap:wrap">
          <button class="btn ghost" type="button" id="cv-prova">Invia una prova a me</button>
          <button class="btn gold" type="button" id="cv-app" ${scelti.size ? '' : 'disabled'}>Invia ai Fratelli scelti (${scelti.size})</button>
        </div>
        <div id="cv-app-esito" class="mt-8"></div>
      </div>
      <p class="mt-14 m-b6"><b>Oppure dal tuo programma di posta</b></p>
      <div class="actions mt-8" style="flex-wrap:wrap">
        <button class="btn ghost" type="button" id="cv-apri" ${scelti.size ? '' : 'disabled'}>Apri nel programma di posta</button>
        <button class="btn ghost" type="button" id="cv-ind" ${scelti.size ? '' : 'disabled'}>Copia gli indirizzi</button>
        <button class="btn ghost" type="button" id="cv-cop">Copia il testo</button>
      </div>
      <div class="hint mt-8">L’e-mail parte dalla tua casella (quella impostata nel programma di posta del dispositivo)${mio ? ', con te stesso come destinatario principale' : ''} e i Fratelli in copia nascosta: nessuno vede gli indirizzi degli altri. Da qui il sigillo della Loggia non si può aggiungere in automatico.</div>
      <div id="cv-dopo" class="card mt-14" hidden>
        <p class="m-b6"><b>Hai inviato l’e-mail?</b> Registrala, così resta traccia di quando e a quanti Fratelli è partita.</p>
        ${t.stato === 'programmata' ? '<label class="chk-riga"><input type="checkbox" id="cv-stato" checked> Porta la tornata allo stato «Convocata»</label>' : ''}
        <div class="actions mt-8"><button class="btn gold" type="button" id="cv-segna">Segna come inviata</button></div></div>
      ${d.senza.length ? `<details class="mt-14"><summary><b>Senza e-mail valida (${d.senza.length})</b>: da avvisare in altro modo</summary>
        <ul class="mt-8">${d.senza.map((x) => `<li><a href="#/fratelli/${esc(x.f.id)}" data-chiudi>${esc(x.f.cognome + ' ' + x.f.nome)}</a> <span class="muted">— ${esc(x.motivo)}</span></li>`).join('')}</ul>
        <div class="hint">Compaiono anche in Info di sistema › Dati da completare.</div></details>` : ''}
      <div class="mt-14"><b>Registro degli invii</b>
        ${invii === null ? '<div class="notice mt-8">Il registro non è attivo: esegui lo script SQL 58 in Supabase.</div>'
          : invii.length ? `<ul class="mt-8">${invii.map(voceInvio).join('')}</ul>` : '<div class="muted mt-8">Nessun invio registrato per questa tornata.</div>'}</div>`;
    if (L.ricevute && invii && invii.length) L.ricevute.decora($('#cv-b', ov));

    const ogg = () => $('#cv-ogg', ov).value.trim();
    const txt = () => $('#cv-txt', ov).value;
    const aggiornaScelti = () => {
      const n = scelti.size;
      ['#cv-n', '#cv-dest-n'].forEach((q) => { const el = $(q, ov); if (el) el.textContent = n; });
      const ba = $('#cv-app', ov); if (ba) ba.textContent = 'Invia ai Fratelli scelti (' + n + ')';
      ['#cv-app', '#cv-apri', '#cv-ind'].forEach((q) => { const el = $(q, ov); if (el) el.disabled = !n; });
      ov.querySelectorAll('[data-cv-id]').forEach((c) => { c.checked = scelti.has(c.dataset.cvId); });
    };
    ov.querySelectorAll('[data-cv-id]').forEach((c) => c.addEventListener('change', () => {
      if (c.checked) scelti.add(c.dataset.cvId); else scelti.delete(c.dataset.cvId);
      aggiornaScelti();
    }));
    ov.querySelectorAll('[data-cv-scegli]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.cvScegli;
      scelti.clear();
      d.con.forEach((x) => { if (k === 'tutti' || (k !== 'nessuno' && ammesso(x.f, k))) scelti.add(x.f.id); });
      aggiornaScelti();
    }));
    $('#cv-cerca', ov).addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      ov.querySelectorAll('.cv-fr').forEach((r) => { r.hidden = !!q && !r.dataset.nome.includes(q); });
    });
    $('#cv-cop', ov).addEventListener('click', () => copia(ogg() + '\n\n' + txt(), 'Oggetto e testo copiati'));
    $('#cv-ind', ov).addEventListener('click', () => copia(indirizzi().join(', '), indirizzi().length + ' indirizzi copiati: incollali nel campo Ccn'));
    // invio dall'app: funzione Edge «invia-convocazione» (casella della Loggia, SMTP Aruba)
    const esitoApp = (html, cls) => { $('#cv-app-esito', ov).innerHTML = `<div class="${cls || 'muted'}">${html}</div>`; };
    $('#cv-prova', ov).addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; esitoApp('Invio della prova in corso…');
      try { const r = await chiama({ azione: 'prova', oggetto: ogg(), testo: txt(), ricevuta: !!($('#cv-ricevuta', ov) || {}).checked }); esitoApp('Prova inviata a ' + esc(r.a) + ': controlla la posta (anche nello spam).', 'notice ok-esito'); }
      catch (err) { esitoApp(esc(err.message), 'notice'); }
      b.disabled = false;
    });
    $('#cv-app', ov).addEventListener('click', async (e) => {
      const b = e.currentTarget;   // va letto subito: dopo l'attesa della conferma non è più disponibile
      if (!(await window.LemmiDialogo.chiedi('Inviare la convocazione a ' + scelti.size + ' Fratelli dalla casella della Loggia?\nL’invio non si può annullare.', { ok: 'Invia' }))) return;
      b.disabled = true; esitoApp('Invio in corso, attendi qualche secondo…');
      const cb = $('#cv-app-stato', ov);
      try {
        const r = await chiama({ azione: 'invia', tornata_id: t.id, oggetto: ogg(), testo: txt(), convocata: !!(cb && cb.checked), fratelli: Array.from(scelti), ricevuta: !!($('#cv-ricevuta', ov) || {}).checked });
        if (r.falliti && r.falliti.length) {
          esitoApp(`Inviata a ${r.inviati} Fratelli. <b>Non recapitata a ${r.falliti.length}</b>: ${esc(r.falliti.join(', '))}. ${esc(r.errore || '')}`, 'notice');
        } else {
          toast('Convocazione inviata a ' + r.inviati + ' Fratelli', 'ok');
          chiudi();
          if (L.route) L.route();
        }
      } catch (err) { esitoApp(esc(err.message), 'notice'); b.disabled = false; }
    });
    $('#cv-apri', ov).addEventListener('click', async () => {
      const q = (bcc) => 'mailto:' + encodeURIComponent(mio) + '?' + [bcc ? 'bcc=' + encodeURIComponent(indirizzi().join(',')) : '', 'subject=' + encodeURIComponent(ogg()), 'body=' + encodeURIComponent(txt())].filter(Boolean).join('&');
      let url = q(true);
      if (url.length > LIMITE_MAILTO) {
        // link troppo lungo per alcuni programmi: si apre senza Ccn e gli indirizzi vanno negli appunti
        url = q(false);
        await copia(indirizzi().join(', '), 'Indirizzi copiati negli appunti: incollali nel campo Ccn');
        toast('Molti destinatari: nel messaggio che si apre incolla gli indirizzi nel campo Ccn', 'warn');
      }
      location.href = url;
      $('#cv-dopo', ov).hidden = false;
    });
    $('#cv-segna', ov).addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        chk(await state.sb.from('invii_convocazione').insert({ tornata_id: t.id, canale: 'email', destinatari: scelti.size, senza_email: d.senza.length, oggetto: ogg(),
          inviato_da: state.user && state.user.id, inviato_da_nome: (state.profilo && state.profilo.nome_visualizzato) || mio,
          elenco: sel().map((x) => ({ id: x.f.id, nome: x.f.cognome + ' ' + x.f.nome, email: x.e, esito: 'inviata' })) }));
        const cb = $('#cv-stato', ov);
        if (cb && cb.checked) { chk(await state.sb.from('tornate').update({ stato: 'convocata' }).eq('id', t.id)); t.stato = 'convocata'; }
        toast('Invio registrato', 'ok');
        chiudi();
        if (cb && cb.checked && L.route) L.route();
        else document.querySelectorAll(`[data-mail-stato="${t.id}"]`).forEach((x) => segna(x, [{ inviato_il: new Date().toISOString() }]));
      } catch (err) {
        b.disabled = false;
        toast(/invii_convocazione/.test(String(err.message || err)) ? 'Il registro non è attivo: esegui lo script SQL 58 in Supabase.' : messaggioErrore(err), 'bad');
      }
    });
  }

  function segna(el, invii) {
    if (!el || !invii || !invii.length) return;
    const ult = invii[0];
    el.innerHTML = `<span class="badge ok" title="${esc('Ultimo invio il ' + new Date(ult.inviato_il).toLocaleDateString('it-IT') + ' · ' + invii.length + (invii.length === 1 ? ' invio registrato' : ' invii registrati'))}">✉ inviata ${esc(new Date(ult.inviato_il).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }))}</span>`;
  }

  /* ---------- interfaccia per Calendario e modalità Tornata ---------- */
  L.posta = {
    tornate: {},
    puo,
    // pulsante «E-mail» (solo amministratore, Venerabile e Segretario)
    tornata: (t, etichetta) => (puo() ? `<button type="button" class="btn ghost small mail" data-mail-tornata="${esc(t.id)}" title="Convocazione per e-mail ai Fratelli">${IC_MAIL}${etichetta ? ' ' + esc(etichetta) : ''}</button>` : ''),
    // segnaposto per «✉ inviata il …», riempito da segnaInviate
    stato: (t) => (puo() ? `<span class="mail-stato" data-mail-stato="${esc(t.id)}"></span>` : ''),
    // dopo aver disegnato una pagina: segnala le tornate già convocate per e-mail
    async segnaInviate(root) {
      if (!puo() || !root) return;
      const els = Array.from(root.querySelectorAll('[data-mail-stato]'));
      const ids = els.map((x) => x.dataset.mailStato);
      const invii = await registro(ids);
      if (!invii) return;
      els.forEach((x) => segna(x, invii.filter((r) => r.tornata_id === x.dataset.mailStato)));
    },
    oggetto, testo, collegamento,
    // per la pagina Comunicazioni
    destinatari, voceInvio, chiama, firmaSegretario,
  };

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mail-tornata]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const t = L.posta.tornate[b.dataset.mailTornata];
    if (t) apri(t);
  }, true);

  /* ---------- Configurazione › Loggia: link Meet ricorrente ---------- */
  L.estensioniLoggia.push((v) => {
    if (!state.profilo || state.profilo.ruolo === 'fratello') return;
    const admin = L.isAdmin();
    const val = (state.loggia && state.loggia.link_meet) || '';
    v.insertAdjacentHTML('beforeend', `<div class="card mt-14"><h2>Conferenze via web</h2>
      <p class="muted m-b10">Link della riunione Google Meet ricorrente (2° e 4° lunedì): entra da solo nelle convocazioni delle conferenze che non hanno un collegamento proprio.</p>
      <form id="f-meet"><div class="form-grid"><div class="f s12"><label for="l-meet">Link Meet ricorrente</label>
        <input id="l-meet" name="link_meet" value="${esc(val)}" placeholder="https://meet.google.com/abc-defg-hij" ${admin ? '' : 'disabled'}></div></div>
      ${admin ? '<div class="actions"><button class="btn gold" type="submit">Salva il link</button></div>' : ''}</form>
      <details class="mt-8"><summary>Come creare la riunione ricorrente</summary><ol class="mt-8">
        <li>Apri Google Calendar e crea un evento il prossimo 2° lunedì del mese, all’ora della conferenza.</li>
        <li>In «Non si ripete» scegli «Personalizza»: ogni mese, il secondo lunedì; ripeti per il quarto lunedì (lo stesso link va bene per entrambi).</li>
        <li>Premi «Aggiungi videoconferenza di Google Meet», salva, riapri l’evento e copia il link meet.google.com/…</li>
      </ol></details></div>`);
    if (!admin) return;
    // salvataggio: con «Salva il link», uscendo dal campo e anche con il «Salva» dei dati della Loggia
    const campoLink = $('#l-meet', v);
    async function salvaLink() {
      let link = campoLink.value.trim();
      if (link && !/^https?:\/\//i.test(link)) link = 'https://' + link;   // «meet.google.com/…» scritto senza https
      if (link && !/^https:\/\/\S+\.\S+/i.test(link)) { toast('Il link non è valido: copialo per intero da Google Calendar', 'bad'); return; }
      if ((link || null) === ((state.loggia && state.loggia.link_meet) || null)) return;
      try {
        const r = chk(await state.sb.from('loggia').update({ link_meet: link || null }).eq('id', true).select('link_meet'));
        if (!r || !r.length) throw new Error('Il link non è stato salvato: ricarica la pagina e riprova.');
        state.loggia = Object.assign(state.loggia || {}, { link_meet: link || null });
        campoLink.value = link;
        toast(link ? 'Link Meet salvato' : 'Link Meet tolto', 'ok');
      } catch (e) {
        toast(/link_meet/.test(String(e.message || e)) ? 'Esegui prima lo script SQL 58 in Supabase.' : messaggioErrore(e), 'bad');
      }
    }
    $('#f-meet', v).addEventListener('submit', (ev) => { ev.preventDefault(); salvaLink(); });
    campoLink.addEventListener('change', salvaLink);
    const fl = $('#f-l', v);
    if (fl) fl.addEventListener('submit', () => salvaLink());
  });
})();
