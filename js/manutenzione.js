/* Lemmi - manutenzione (v0.92.0, script SQL 66)
 * - Copia fuori da Supabase: ogni backup scaricato dall'amministratore si registra nel database (chi, quando, che tipo),
 *   così il promemoria vale per tutti i dispositivi; nel Cruscotto dell'amministratore compare un avviso se l'ultima
 *   copia ha più di 30 giorni (o se non ce n'è nessuna).
 * - Segnale di vita da GitHub (ogni 3 giorni) e pulizia dei registri oltre 12 mesi (ogni notte): lo stato si legge qui
 *   e compare in Info di sistema › Stato del sistema.
 * Tutto riservato all'amministratore (policy RLS sulla tabella stato_manutenzione). */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, esc, chk } = L;
  const GIORNI_COPIA = 30;
  const isAdmin = () => !!(state.profilo && state.profilo.ruolo === 'amministratore');
  const giorniFa = (ts) => Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);
  const quando = (gg) => (gg <= 0 ? 'oggi' : gg === 1 ? 'ieri' : gg + ' giorni fa');
  const TIPO = { completo: 'backup completo dell’applicazione (ZIP cifrato)', excel: 'copia dei dati in Excel', backup: 'backup in Excel' };

  // dopo uno scaricamento: si registra in silenzio (se lo script 66 manca, il promemoria resta per dispositivo)
  async function segnaCopia(tipo, byte) {
    if (!isAdmin()) return;
    try { await state.sb.rpc('registra_copia_esterna', { p_tipo: tipo, p_byte: byte || null }); } catch (_) { /* facoltativo */ }
  }

  // stato di tutte le voci: { chiave: { quando, dettaglio } } oppure null se lo script 66 non è stato eseguito
  async function stato() {
    if (!isAdmin()) return null;
    try {
      const righe = chk(await state.sb.from('stato_manutenzione').select('chiave,quando,dettaglio'));
      const m = {}; (righe || []).forEach((r) => { m[r.chiave] = r; }); return m;
    } catch (_) { return null; }
  }

  /* ---------- Cruscotto: promemoria della copia fuori da Supabase ---------- */
  L.cruscottoExtra = L.cruscottoExtra || [];
  const extraCopia = async (v, anticipo) => {
    if (!isAdmin()) return;
    let m; try { m = await L.datiAnticipati(anticipo, stato); } catch (_) { return; }
    if (!m) return;
    const avvisi = [];
    const c = m.copia_esterna;
    if (!c) avvisi.push('<b>Copia di sicurezza:</b> non risulta ancora nessun backup scaricato fuori da Supabase. Se il progetto andasse perso, andrebbero persi anche i backup interni.');
    else if (giorniFa(c.quando) > GIORNI_COPIA) avvisi.push(`<b>Copia di sicurezza:</b> l’ultimo backup scaricato fuori da Supabase risale a ${giorniFa(c.quando)} giorni fa${c.dettaglio && c.dettaglio.da ? ' (' + esc(c.dettaglio.da) + ')' : ''}. Conviene scaricarne uno al mese.`);
    const s = m.segnale_github;
    if (s && giorniFa(s.quando) > 7) avvisi.push(`<b>Segnale di vita:</b> GitHub non chiama Supabase da ${giorniFa(s.quando)} giorni: controlla in GitHub › Actions che «Segnale di vita a Supabase» sia attiva.`);
    if (!avvisi.length) return;
    const el = document.createElement('div');
    el.className = 'notice warn'; el.style.marginTop = '14px';
    el.innerHTML = avvisi.join('<br>') + ' <a href="#/sistema">Apri Stato del sistema</a>';
    v.appendChild(el);
  };
  extraCopia.carica = () => (isAdmin() ? stato() : null);
  L.cruscottoExtra.push(extraCopia);

  /* ---------- righe per il riepilogo di Stato del sistema ---------- */
  // add(livello, titolo, testo, cosa, vai) come in js/sistema.js
  function righeSintesi(m, add) {
    if (!m) { add('warn', 'Manutenzione automatica', 'Non attiva: manca lo script SQL 66.', 'Esegui sql/lemmi_aggiornamento_66.sql su Supabase.', 'sys-script'); return false; }
    const c = m.copia_esterna;
    const nota = 'I backup interni stanno nello stesso database di Supabase: una copia scaricata e tenuta altrove protegge anche se il progetto andasse perso o sospeso.';
    if (!c) add('warn', 'Copia fuori da Supabase', 'Non risulta nessun backup scaricato, da nessun dispositivo.', 'Scarica il backup completo dell’applicazione (o almeno l’Excel) e conservalo su un PC o una chiavetta della Loggia. ' + nota, 'sys-backup-completo');
    else {
      const gg = giorniFa(c.quando), d = c.dettaglio || {};
      const testo = 'Ultima copia scaricata ' + quando(gg) + (d.tipo ? ': ' + (TIPO[d.tipo] || d.tipo) : '') + (d.da ? ', da ' + d.da : '') + '.';
      if (gg > GIORNI_COPIA) add('warn', 'Copia fuori da Supabase', testo, 'Scaricane una aggiornata (consigliata una al mese). ' + nota, 'sys-backup-completo');
      else add('ok', 'Copia fuori da Supabase', testo, '', 'sys-backup-completo');
    }
    const s = m.segnale_github;
    if (!s) add('warn', 'Segnale di vita da GitHub', 'Nessun segnale ricevuto finora.', 'In GitHub › Actions avvia a mano «Segnale di vita a Supabase» (Run workflow) e controlla che sia attiva.', 'sys-backup');
    else if (giorniFa(s.quando) > 7) add('warn', 'Segnale di vita da GitHub', 'L’ultimo è di ' + giorniFa(s.quando) + ' giorni fa (ne è previsto uno ogni 3 giorni).', 'GitHub ferma le azioni pianificate dopo 60 giorni senza modifiche al repository: riattivala da Actions › Segnale di vita › Enable workflow.', 'sys-backup');
    else add('ok', 'Segnale di vita da GitHub', 'Supabase resta attivo: ultimo segnale ' + quando(giorniFa(s.quando)) + '.', '', 'sys-backup');
    const p = m.pulizia_registri;
    if (!p) add('warn', 'Pulizia dei registri (12 mesi)', 'Non ancora eseguita.', 'Parte da sola ogni notte alle 3:15: ricontrolla domani.', 'sys-backup');
    else if (giorniFa(p.quando) > 3) add('warn', 'Pulizia dei registri (12 mesi)', 'L’ultima è di ' + giorniFa(p.quando) + ' giorni fa.', 'Controlla che pg_cron sia attivo su Supabase.', 'sys-backup');
    else {
      const d = p.dettaglio || {}, n = (Number(d.registro_attivita) || 0) + (Number(d.cronologia_modifiche) || 0) + (Number(d.accessi_supabase) || 0);
      add('ok', 'Pulizia dei registri (12 mesi)', 'Ogni notte, come previsto dalla liberatoria · ultima ' + quando(giorniFa(p.quando)) + (n ? ', ' + n + ' righe vecchie cancellate' : ', niente da cancellare') + '.', '', 'sys-backup');
    }
    return true;
  }

  L.manutenzione = { segnaCopia, stato, righeSintesi };
})();
