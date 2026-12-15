/* Lemmi - Liberatoria al primo accesso e pagina «Privacy e consensi».
 * Al primo accesso (e a ogni nuova VERSIONE del testo) ogni utente vede la liberatoria a tutta pagina: deve scorrerla fino
 * in fondo e spuntare le due caselle obbligatorie (A: condizioni d'uso e riservatezza; B: approvazione specifica di manleva
 * e violazioni, artt. 1341-1342 c.c.); due consensi facoltativi (C: foto; D: recapiti visibili agli altri Fratelli).
 * L'accettazione si registra in liberatoria_accettazioni (script SQL 65) con versione e impronta SHA-256 del testo.
 * Una volta accettata la schermata non compare più: il testo si rilegge solo a richiesta da Info di sistema › Privacy e
 * consensi, dove si cambiano i consensi facoltativi. L'amministratore vede lì anche chi ha accettato e quando.
 * Se lo script 65 non è ancora stato eseguito, nessuno viene bloccato.
 * PER CAMBIARE IL TESTO: modificare TESTO e/o INFORMATIVA e aumentare VERSIONE: verrà ripresentato a tutti. */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, $, $$, esc, chk, toast, messaggioErrore, fmtData } = L;

  const VERSIONE = '1.0';
  const DATA_VERSIONE = '2026-12-15';
  const CHIAVE = (uid) => 'lemmi.liberatoria.' + uid;

  // Testo della liberatoria: [titolo del punto, testo]. «{NOME}» viene sostituito con il nome dell'utente.
  const TESTO = [
    ['', 'Il sottoscritto {NOME}, utente della piattaforma informatica «App Adriano Lemmi n. 812» (di seguito «l’App»), riservata esclusivamente agli utenti autorizzati della R.L. Adriano Lemmi n. 812 all’Oriente di Roma (di seguito «la Loggia»), DICHIARA E ACCETTA QUANTO SEGUE.'],
    ['1. Natura dell’App e credenziali.', 'L’App ha carattere strettamente privato ed è destinata alla vita associativa della Loggia. Le credenziali di accesso sono personali e non cedibili. Il sottoscritto si impegna a custodirle con cura, a non consentirne l’uso a terzi e a segnalare senza ritardo al Segretario o all’amministratore ogni uso non autorizzato o sospetto.'],
    ['2. Autorizzazione alla pubblicazione dei contenuti.', 'Il sottoscritto autorizza, a titolo gratuito e non esclusivo, la pubblicazione, l’archiviazione e la condivisione all’interno dell’App di scritti, tavole, elaborati, documenti, fotografie, immagini e ogni altro materiale da lui caricato o fornito per la condivisione, per sole finalità culturali, informative e associative. Il sottoscritto conserva la titolarità dei diritti d’autore e può rimuovere in ogni momento i materiali da lui caricati. In caso di cessazione del rapporto associativo, le sue tavole restano nell’archivio storico della Loggia, salvo sua esplicita richiesta di rimozione.'],
    ['3. Responsabilità e manleva.', 'Il sottoscritto dichiara di avere la legittima disponibilità dei materiali che carica e garantisce che gli stessi non violano diritti di terzi, obblighi di riservatezza o disposizioni di legge. Si impegna a manlevare e tenere indenni la Loggia, gli amministratori e i gestori dell’App da pretese, contestazioni, richieste risarcitorie e spese legali conseguenti a violazioni a lui imputabili, ferme restando le responsabilità inderogabili previste dalla legge.'],
    ['4. Obbligo di riservatezza.', 'Il sottoscritto si impegna a mantenere la massima riservatezza su contenuti, documenti, immagini, informazioni personali e identità degli altri utenti presenti nell’App. In particolare si astiene dal divulgarli, riprodurli, fotografarli o catturarne schermate, inoltrarli, scaricarli per renderli accessibili o comunque renderli noti a soggetti esterni, senza la preventiva autorizzazione degli aventi diritto. Restano salvi gli obblighi di legge e l’esercizio dei propri diritti. L’obbligo di riservatezza permane anche dopo la cessazione dell’uso dell’App o del rapporto associativo.'],
    ['5. Violazioni.', 'La violazione dei punti 1, 3 e 4 comporta la disattivazione dell’utente da parte dell’amministratore, ferma restando l’applicazione delle norme della Costituzione e del Regolamento del Grande Oriente d’Italia e ogni altra tutela prevista dalla legge.'],
    ['6. Dati personali.', 'Il sottoscritto dichiara di aver preso visione dell’Informativa sul trattamento dei dati personali dell’App, che integra l’informativa del Grande Oriente d’Italia già sottoscritta all’atto dell’iniziazione o dell’affiliazione. Prende atto che il trattamento interno dei dati relativi alla propria appartenenza alla Loggia avviene ai sensi dell’art. 9, par. 2, lett. d) del Regolamento UE 2016/679, senza comunicazione all’esterno della Loggia e della Comunione. Esprime inoltre, separatamente e liberamente, i consensi facoltativi indicati nella schermata di accettazione, che può revocare in ogni momento dalla sezione «Privacy e consensi» dell’App, senza pregiudizio per la liceità del trattamento effettuato prima della revoca. È esclusa qualsiasi diffusione pubblica dei dati e dei materiali presenti nell’App.'],
    ['7. Modifiche.', 'In caso di modifica del presente testo, la nuova versione viene ripresentata al primo accesso successivo e l’uso dell’App resta subordinato alla sua accettazione.'],
    ['Accettazione.', 'L’accettazione avviene mediante spunta delle caselle nella schermata dedicata ed è registrata elettronicamente dall’App con nominativo dell’utente, data, ora e versione del testo. Il testo accettato resta consultabile nell’App e si può stampare o salvare in PDF.'],
  ];

  const CASELLE = [
    { k: 'condizioni', l: 'A', obbl: true, t: 'Ho letto e accetto le condizioni d’uso, l’autorizzazione alla pubblicazione e l’impegno di riservatezza (punti 1, 2, 4, 5, 7) e ho preso visione dell’Informativa privacy (punto 6).' },
    { k: 'manleva', l: 'B', obbl: true, t: 'Ai sensi degli artt. 1341 e 1342 c.c. approvo specificamente il punto 3 (responsabilità e manleva) e il punto 5 (violazioni).' },
    { k: 'consenso_foto', l: 'C', obbl: false, t: 'Acconsento alla pubblicazione nell’App di fotografie e immagini che mi ritraggono (art. 10 c.c., artt. 96-97 L. 633/1941).' },
    { k: 'consenso_recapiti', l: 'D', obbl: false, t: 'Acconsento che telefono ed e-mail siano visibili agli altri Fratelli che usano l’App (senza consenso restano visibili solo a Venerabile, Segretario, Tesoriere e amministratore).' },
  ];

  const INFORMATIVA = [
    ['', 'Informativa sul trattamento dei dati personali nell’App Adriano Lemmi n. 812 (artt. 13 e 14 del Regolamento UE 2016/679). Integra quella del Grande Oriente d’Italia sottoscritta all’atto dell’iniziazione o dell’affiliazione e riguarda solo l’uso dell’App.'],
    ['Titolare del trattamento.', 'La R.L. Adriano Lemmi n. 812 all’Oriente di Roma, articolazione territoriale del Grande Oriente d’Italia, nella persona del Maestro Venerabile pro tempore. Contatto: Segretario di Loggia, lazio.812@grandeoriente.org – PEC adrianolemmi_812@pec.it.'],
    ['Dati trattati.', 'Dati anagrafici e codice fiscale; recapiti (indirizzo, telefono, e-mail); dati sul percorso massonico (grado, date di iniziazione e passaggi, cariche, presenze alle tornate, tavole); dati sulle quote e sui versamenti; fotografie, se acconsentito; dati tecnici di accesso (data e ora degli accessi, operazioni svolte nell’App).'],
    ['Finalità e basi giuridiche.', 'Gestione del rapporto associativo – anagrafica, segreteria, tesoreria, adempimenti verso GOI e Collegio (art. 6.1.b e 6.1.c; per i dati sull’appartenenza, art. 9.2.d). Condivisione di tavole e materiali culturali tra i Fratelli (art. 6.1.b e 9.2.d). Sicurezza dell’App e registro delle operazioni (art. 6.1.f, legittimo interesse). Pubblicazione di foto e visibilità dei recapiti agli altri Fratelli (art. 6.1.a e 9.2.a, consenso facoltativo e revocabile).'],
    ['Chi vede i dati.', 'Ogni utente vede i dati secondo il proprio ruolo: amministratore, Maestro Venerabile, Segretario e Tesoriere per quanto di competenza; i Fratelli in sola lettura, secondo il grado. I dati non sono diffusi all’esterno; sono comunicati al GOI e al Collegio Circoscrizionale solo per gli adempimenti previsti.'],
    ['Fornitori tecnici.', 'Supabase (database e archivio dei file, server nell’Unione Europea), nominato responsabile del trattamento; Aruba (invio e lettura della posta della Loggia); GitHub (ospita solo il codice dell’App, nessun dato personale).'],
    ['Conservazione.', 'Per tutta la durata del rapporto associativo e, dopo la sua cessazione, per gli adempimenti di legge e per l’archivio storico della Loggia (Libro Matricola, verbali, tavole). I registri tecnici di accesso sono conservati per 12 mesi.'],
    ['Diritti.', 'Ogni utente può chiedere accesso, rettifica, cancellazione, limitazione, portabilità e opposizione (artt. 15-22 GDPR) scrivendo al Segretario, revocare i consensi facoltativi dalla sezione «Privacy e consensi» e proporre reclamo al Garante per la protezione dei dati personali (www.garanteprivacy.it).'],
  ];

  const RUOLI = { amministratore: 'Amministratore', venerabile: 'Maestro Venerabile', segretario: 'Segretario', tesoriere: 'Tesoriere', fratello: 'Fratello' };
  const TITOLO = 'Condizioni d’uso, autorizzazione alla pubblicazione e impegno di riservatezza';
  const nomeUtente = () => (state.profilo && state.profilo.nome_visualizzato) || (state.user && state.user.email) || '';
  const paragrafiHtml = (blocchi, nome) => blocchi.map(([t, p]) =>
    `<p>${t ? `<b>${esc(t)}</b> ` : ''}${esc(p).replace('{NOME}', `<b>${esc(nome || '')}</b>`)}</p>`).join('');
  const testoSemplice = () => [TITOLO, 'Versione ' + VERSIONE]
    .concat(TESTO.map(([t, p]) => (t ? t + ' ' : '') + p), CASELLE.map((c) => c.l + ') ' + c.t), INFORMATIVA.map(([t, p]) => (t ? t + ' ' : '') + p)).join('\n');

  async function impronta() {
    try {
      const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(testoSemplice()));
      return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
    } catch (e) { return 'non-calcolata'; }
  }

  const mancante = (err) => {
    if (!err) return false;
    const c = String(err.code || ''), m = String(err.message || '');
    return ['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703', '42883'].includes(c) || /could not find|does not exist|schema cache/i.test(m);
  };

  /* ---------- controllo all'avvio ---------- */
  function inCache(uid) { try { return localStorage.getItem(CHIAVE(uid)) === VERSIONE; } catch (e) { return false; } }
  function salvaCache(uid) { try { localStorage.setItem(CHIAVE(uid), VERSIONE); } catch (e) { /* facoltativo */ } }

  // true = si può entrare; false = va mostrata la liberatoria
  async function controlla(uid) {
    try {
      const r = await state.sb.from('liberatoria_accettazioni').select('id').eq('user_id', uid).eq('versione', VERSIONE).limit(1);
      if (r.error) return mancante(r.error) ? true : inCache(uid);   // script 65 non ancora eseguito: nessun blocco
      if (r.data && r.data.length) { salvaCache(uid); return true; }
      try { localStorage.removeItem(CHIAVE(uid)); } catch (e) { /* facoltativo */ }
      return false;
    } catch (e) { return inCache(uid) || !navigator.onLine; }   // senza rete non si blocca chi è già entrato
  }

  /* ---------- schermata a tutta pagina ---------- */
  function mostra(dopo) {
    const nome = nomeUtente();
    $('#app').innerHTML = `<div class="login lib-sfondo"><div class="login-card lib-card" role="dialog" aria-labelledby="lib-tit">
      <div class="logo-mark"><svg viewBox="0 0 64 64" width="26" height="26"><path d="M22 14v32h22" fill="none" stroke="#c9a24b" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
      <h1 id="lib-tit">Prima di entrare</h1>
      <p>Leggi le condizioni d’uso dell’App fino in fondo: le caselle si attivano alla fine del testo.</p>
      <div class="lib-testo" id="lib-testo" tabindex="0" aria-label="Testo della liberatoria">
        <h2>${esc(TITOLO)}</h2><p class="muted">Versione ${esc(VERSIONE)} del ${fmtData(DATA_VERSIONE)}</p>
        ${paragrafiHtml(TESTO, nome)}
        <details class="lib-info"><summary>Leggi l’Informativa privacy dell’App</summary>${paragrafiHtml(INFORMATIVA)}</details>
      </div>
      <div class="lib-caselle" id="lib-caselle">
        ${CASELLE.map((c) => `<label class="lib-casella${c.obbl ? ' obbl' : ''}"><input type="checkbox" data-k="${c.k}" disabled>
          <span><b>${c.l}</b> ${c.obbl ? '<span class="badge warn">obbligatoria</span>' : '<span class="badge gray">facoltativa</span>'}<br>${esc(c.t)}</span></label>`).join('')}
      </div>
      <p class="lib-nota" id="lib-nota">Scorri il testo fino in fondo per continuare.</p>
      <button class="btn gold" id="lib-ok" type="button" disabled>Accetto e accedo</button>
      <div class="lib-azioni"><button class="btn ghost small" id="lib-stampa" type="button">Stampa o salva in PDF</button>
        <button class="btn ghost small" id="lib-esci" type="button">Esci</button></div>
    </div></div>`;
    const box = $('#lib-testo'), ok = $('#lib-ok'), nota = $('#lib-nota');
    const caselle = $$('#lib-caselle input');
    let letto = false;
    const aggiorna = () => {
      const obbl = caselle.filter((i) => CASELLE.find((c) => c.k === i.dataset.k).obbl);
      const pronte = letto && obbl.every((i) => i.checked);
      ok.disabled = !pronte;
      nota.textContent = !letto ? 'Scorri il testo fino in fondo per continuare.' : pronte ? '' : 'Spunta le caselle A e B per accedere. C e D sono facoltative.';
    };
    const sblocca = () => {
      if (letto) return;
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 12) { letto = true; caselle.forEach((i) => { i.disabled = false; }); aggiorna(); }
    };
    box.addEventListener('scroll', sblocca);
    setTimeout(sblocca, 50);   // schermi grandi: il testo può stare tutto senza scorrere
    caselle.forEach((i) => i.addEventListener('change', aggiorna));
    $('#lib-stampa').onclick = () => stampa(null);
    $('#lib-esci').onclick = () => state.sb.auth.signOut();
    ok.onclick = async () => {
      ok.disabled = true; ok.textContent = 'Registrazione…';
      const val = {}; caselle.forEach((i) => { val[i.dataset.k] = i.checked; });
      try {
        chk(await state.sb.from('liberatoria_accettazioni').insert({
          versione: VERSIONE, hash_testo: await impronta(),
          condizioni: val.condizioni, manleva: val.manleva, consenso_foto: val.consenso_foto, consenso_recapiti: val.consenso_recapiti,
          dispositivo: String(navigator.userAgent || '').slice(0, 200),
        }));
        salvaCache(state.user.id);
        toast('Accettazione registrata', 'ok');
        dopo();
      } catch (e) {
        if (/duplicate key/i.test(String(e.message || e))) { salvaCache(state.user.id); dopo(); return; }   // già accettata da un altro dispositivo
        toast(messaggioErrore(e), 'bad'); ok.textContent = 'Accetto e accedo'; aggiorna();
      }
    };
  }

  /* ---------- stampa (anche «Salva come PDF» del browser) ---------- */
  function stampa(acc) {
    const w = window.open('', '_blank');
    if (!w) { toast('Il browser ha bloccato la finestra di stampa: consenti le finestre per questo sito.', 'bad'); return; }
    const sp = (x) => (x ? 'Sì' : 'No');
    const reg = acc ? `<hr><p><b>Accettazione registrata elettronicamente</b> il ${fmtData(acc.accettata_il)} alle ${esc(new Date(acc.accettata_il).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }))} dall’utente ${esc(nomeUtente())} (${esc(state.user.email || '')}), versione ${esc(acc.versione)}.</p>
      <p>A) condizioni d’uso: ${sp(acc.condizioni)} · B) approvazione specifica punti 3 e 5: ${sp(acc.manleva)} · C) foto: ${sp(acc.consenso_foto)} · D) recapiti visibili ai Fratelli: ${sp(acc.consenso_recapiti)}${acc.consensi_aggiornati_il ? ' (consensi C e D aggiornati il ' + fmtData(acc.consensi_aggiornati_il) + ')' : ''}</p>
      <p style="font-size:9pt;color:#555">Impronta SHA-256 del testo: ${esc(acc.hash_testo)}</p>` : `<hr>${CASELLE.map((c) => `<p>☐ <b>${c.l}</b> ${esc(c.t)}</p>`).join('')}`;
    w.document.write(`<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>Liberatoria – Adriano Lemmi n. 812</title>
      <style>body{font:11pt/1.5 Georgia,serif;max-width:720px;margin:30px auto;padding:0 20px;color:#111}h1{font-size:14pt;text-align:center}h2{font-size:12pt;margin-top:28px}p{margin:0 0 9px;text-align:justify}${L.stampaCss ? L.stampaCss() : ''}</style></head><body>
      ${L.stampaTesta ? L.stampaTesta('Liberatoria e informativa privacy') : ''}<h1>${esc(TITOLO.toUpperCase())}</h1><p style="text-align:center">Versione ${esc(VERSIONE)} del ${fmtData(DATA_VERSIONE)}</p>
      ${paragrafiHtml(TESTO, nomeUtente())}${reg}<h2>Informativa privacy dell’App</h2>${paragrafiHtml(INFORMATIVA)}
      <script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }

  /* ---------- pagina Info di sistema › Privacy e consensi ---------- */
  async function vista(v) {
    const r = await state.sb.from('liberatoria_accettazioni').select('*').eq('user_id', state.user.id).order('accettata_il', { ascending: false }).limit(1);
    if (r.error && mancante(r.error)) {
      v.innerHTML = '<div class="page-head"><div><h1>Privacy e consensi</h1></div></div><div class="notice warn">La liberatoria non è ancora attiva: va eseguito lo script SQL 65 su Supabase.</div>';
      return;
    }
    const acc = chk(r)[0] || null;
    v.innerHTML = `<div class="page-head"><div><h1>Privacy e consensi</h1><p>Il testo che hai accettato e i tuoi consensi facoltativi</p></div></div>
      <div class="card"><h2>La tua accettazione</h2>
        ${acc ? `<p>Hai accettato la versione <b>${esc(acc.versione)}</b> il <b>${fmtData(acc.accettata_il)}</b> alle ${esc(new Date(acc.accettata_il).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }))}.${acc.versione !== VERSIONE ? ' <span class="badge warn">C’è una nuova versione: ti verrà proposta al prossimo accesso</span>' : ''}</p>` : '<p class="muted">Nessuna accettazione registrata.</p>'}
        <div class="actions" style="justify-content:flex-start"><button class="btn ghost" id="pv-leggi" type="button">Leggi il testo accettato</button>
          <button class="btn ghost" id="pv-stampa" type="button">Stampa o salva in PDF</button></div>
        <div id="pv-testo" class="lib-testo" hidden>${paragrafiHtml(TESTO, nomeUtente())}<h3>Informativa privacy</h3>${paragrafiHtml(INFORMATIVA)}</div>
      </div>
      ${acc ? `<div class="card"><h2>Consensi facoltativi</h2><p class="muted">Puoi cambiarli quando vuoi. La revoca vale da ora in avanti.</p>
        ${CASELLE.filter((c) => !c.obbl).map((c) => `<label class="lib-casella"><input type="checkbox" data-k="${c.k}"${acc[c.k] ? ' checked' : ''}><span><b>${c.l}</b> ${esc(c.t)}</span></label>`).join('')}
        ${acc.consensi_aggiornati_il ? `<p class="muted">Ultima modifica: ${fmtData(acc.consensi_aggiornati_il)}</p>` : ''}
        <div class="actions" style="justify-content:flex-start"><button class="btn gold" id="pv-salva" type="button">Salva i consensi</button></div></div>` : ''}
      ${L.isAdmin() ? '<div class="card" id="pv-admin"><h2>Accettazioni degli utenti</h2><div class="loading"><span class="spin"></span></div></div>' : ''}`;
    $('#pv-leggi').onclick = () => { const t = $('#pv-testo'); t.hidden = !t.hidden; $('#pv-leggi').textContent = t.hidden ? 'Leggi il testo accettato' : 'Nascondi il testo'; };
    $('#pv-stampa').onclick = () => stampa(acc);
    const bs = $('#pv-salva');
    if (bs) bs.onclick = async () => {
      const val = {}; $$('.card input[data-k]', v).forEach((i) => { val[i.dataset.k] = i.checked; });
      bs.disabled = true;
      try {
        chk(await state.sb.rpc('aggiorna_consensi_privacy', { p_foto: !!val.consenso_foto, p_recapiti: !!val.consenso_recapiti }));
        toast('Consensi aggiornati', 'ok');
        L.route();
      } catch (e) { toast(messaggioErrore(e), 'bad'); bs.disabled = false; }
    };
    if (L.isAdmin()) await elencoAdmin();
  }

  async function elencoAdmin() {
    const box = $('#pv-admin');
    try {
      const [utenti, tutte] = await Promise.all([
        state.sb.rpc('info_utenti_sistema').then(chk),
        state.sb.from('liberatoria_accettazioni').select('user_id,versione,accettata_il,consenso_foto,consenso_recapiti').order('accettata_il', { ascending: false }).then(chk),
      ]);
      const ultima = {}; tutte.forEach((a) => { if (!ultima[a.user_id]) ultima[a.user_id] = a; });
      const sp = (x) => (x ? '<span class="badge ok">Sì</span>' : '<span class="badge gray">No</span>');
      const daFare = utenti.filter((u) => !u.disattivato && !(ultima[u.user_id] && ultima[u.user_id].versione === VERSIONE)).length;
      box.innerHTML = `<h2>Accettazioni degli utenti</h2>
        <p class="muted">Versione in vigore: ${esc(VERSIONE)} · ${daFare ? `<b>${daFare}</b> utenti attivi devono ancora accettarla (la vedranno al prossimo accesso)` : 'tutti gli utenti attivi l’hanno accettata'}</p>
        <div class="table-wrap"><table><thead><tr><th>Utente</th><th>Ruolo</th><th>Versione</th><th>Accettata il</th><th>Foto</th><th>Recapiti</th></tr></thead><tbody>
        ${utenti.map((u) => { const a = ultima[u.user_id]; const nome = [u.cognome, u.nome].filter(Boolean).join(' ') || u.nome_visualizzato || u.email;
          return `<tr><td>${esc(nome)}${u.disattivato ? ' <span class="badge gray">disattivato</span>' : ''}</td><td>${esc(RUOLI[u.ruolo] || u.ruolo)}</td>
            <td>${a ? esc(a.versione) + (a.versione !== VERSIONE ? ' <span class="badge warn">vecchia</span>' : '') : '<span class="badge warn">da accettare</span>'}</td>
            <td>${a ? fmtData(a.accettata_il) : '—'}</td><td>${a ? sp(a.consenso_foto) : '—'}</td><td>${a ? sp(a.consenso_recapiti) : '—'}</td></tr>`; }).join('')}
        </tbody></table></div>`;
    } catch (e) { box.innerHTML = `<h2>Accettazioni degli utenti</h2><div class="notice bad">${esc(messaggioErrore(e))}</div>`; }
  }

  L.liberatoria = { VERSIONE, inCache, controlla, mostra };
  L.viste.privacy = vista;
})();
