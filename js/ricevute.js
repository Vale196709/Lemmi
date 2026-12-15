/* Lemmi - ricevute di lettura abbinate ai Fratelli (v0.92.0, script SQL 66)
 * Le ricevute chieste con le convocazioni e le comunicazioni inviate dall'app arrivano nella casella della Loggia.
 * Qui l'app le legge (funzione leggi-posta, azione «ricevute», sempre in sola lettura), le abbina all'invio e al
 * Fratello (funzione registra_ricevute del database) e nei registri segna accanto a ogni nome «letta il …».
 * Il controllo della casella parte da solo quando si apre un registro, al massimo ogni 10 minuti; il pulsante
 * «Controlla ora» lo ripete subito. Riservato ad amministratore, Venerabile e Segretario.
 * Nota: la ricevuta la manda il programma di posta del Fratello solo se lui acconsente; chi non la manda può aver
 * letto lo stesso. */
(function () {
  'use strict';
  const L = window.Lemmi;
  if (!L) return;
  const { state, esc, chk } = L;
  const OGNI_MS = 10 * 60 * 1000;
  const CHIAVE = 'lemmi_ricevute_controllo';
  const puo = () => ['amministratore', 'venerabile', 'segretario'].includes((state.profilo && state.profilo.ruolo) || '');
  const dataOra = (ts) => { const d = new Date(ts); return d.toLocaleDateString('it-IT') + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); };
  let inCorso = null;

  function ultimo() { try { return Number(sessionStorage.getItem(CHIAVE)) || 0; } catch (_) { return 0; } }
  function segna() { try { sessionStorage.setItem(CHIAVE, String(Date.now())); } catch (_) { /* senza memoria si ricontrolla */ } }

  // legge le ricevute dalla casella e le registra; restituisce quante sono nuove (o null se non si può)
  async function aggiorna(forza) {
    if (!puo()) return null;
    if (!forza && Date.now() - ultimo() < OGNI_MS) return 0;
    if (inCorso) return inCorso;
    inCorso = (async () => {
      try {
        const da = new Date(Date.now() - 90 * 86400000).toISOString();
        const invii = chk(await state.sb.from('invii_convocazione').select('inviato_il').eq('ricevuta', true).eq('canale', 'email_app')
          .gte('inviato_il', da).order('inviato_il', { ascending: true }).limit(1));
        segna();
        if (!invii || !invii.length) return 0;
        const { data: ses } = await state.sb.auth.getSession();
        const headers = ses && ses.session ? { Authorization: 'Bearer ' + ses.session.access_token } : {};
        const { data, error } = await state.sb.functions.invoke('leggi-posta', { body: { azione: 'ricevute', dal: invii[0].inviato_il }, headers });
        if (error || !data || !Array.isArray(data.ricevute)) return null;
        if (!data.ricevute.length) return 0;
        const r = await state.sb.rpc('registra_ricevute', { p: data.ricevute });
        if (r.error) return null;
        return Number(r.data) || 0;
      } catch (_) { return null; }
      finally { inCorso = null; }
    })();
    return inCorso;
  }

  // segna le ricevute nei registri già disegnati in root ([data-ric-invio] con i nomi in li[data-email])
  async function disegna(root) {
    const blocchi = Array.from(root.querySelectorAll('[data-ric-invio]'));
    const ids = [...new Set(blocchi.map((b) => b.dataset.ricInvio).filter(Boolean))];
    if (!ids.length) return;
    let righe = [];
    try { righe = chk(await state.sb.from('ricevute_lettura').select('invio_id,email,letta_il').in('invio_id', ids)) || []; }
    catch (_) { return; }   // script 66 non ancora eseguito
    const per = {};
    righe.forEach((r) => { (per[r.invio_id] = per[r.invio_id] || {})[String(r.email).toLowerCase()] = r.letta_il; });
    blocchi.forEach((b) => {
      const m = per[b.dataset.ricInvio] || {};
      const nomi = Array.from(b.querySelectorAll('li[data-email]'));
      let n = 0;
      nomi.forEach((li) => {
        const old = li.querySelector('.ric-letta'); if (old) old.remove();
        const t = m[li.dataset.email];
        li.classList.toggle('letta', !!t);
        if (t) { n++; li.insertAdjacentHTML('beforeend', ` <span class="badge ok ric-letta" title="Ricevuta di lettura arrivata nella casella della Loggia">letta ${esc(t ? dataOra(t) : '')}</span>`); }
      });
      const c = b.querySelector('[data-ric-conta]');
      if (c) c.innerHTML = `· <b>letta da ${n} su ${nomi.length}</b>`;
      if (!b.querySelector('.ric-azioni')) {
        const lista = b.querySelector('ol');
        if (lista) lista.insertAdjacentHTML('beforebegin', `<div class="ric-azioni hint mt-8">Ricevute di lettura: segnate da sole leggendo la casella della Loggia. Chi non la manda può aver letto lo stesso.
          <button class="btn ghost small" type="button" data-ric-ora>Controlla ora</button></div>`);
        const bt = b.querySelector('[data-ric-ora]');
        if (bt) bt.addEventListener('click', async (e) => {
          e.preventDefault(); bt.disabled = true; bt.textContent = 'Controllo la casella…';
          const k = await aggiorna(true);
          await disegna(root);
          bt.disabled = false; bt.textContent = 'Controlla ora';
          L.toast(k === null ? 'Casella non raggiungibile: riprova più tardi' : k ? k + (k === 1 ? ' nuova ricevuta' : ' nuove ricevute') : 'Nessuna nuova ricevuta', k === null ? 'bad' : 'ok');
        });
      }
    });
  }

  // dopo aver disegnato un registro: mostra subito quello che c'è, poi controlla la casella e aggiorna
  async function decora(root) {
    if (!root || !puo() || !root.querySelector('[data-ric-invio]')) return;
    await disegna(root);
    const k = await aggiorna(false);
    if (k) await disegna(root);
  }

  L.ricevute = { aggiorna, decora };
})();
