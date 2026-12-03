/* Lemmi - avviso prima di caricare un file con lo stesso nome di uno già presente.
 * LemmiDoppioni.stessoNome(a, b) -> true se i due nomi vanno considerati uguali:
 *   maiuscole/minuscole e spazi ai bordi non contano; «Tavola.pdf» e «Tavola.zip» sono lo stesso file.
 * LemmiDoppioni.controlla(sb, { tabella, colonna, nome, data, titolo, filtro, escludi, cosa, inLista }) -> Promise<boolean>
 *   cerca nella tabella i file con lo stesso nome (solo tra quelli che il profilo può leggere);
 *   se ne trova, chiede «Carica comunque» / «Annulla». true = si può caricare.
 *   filtro: { colonna: valore } per restringere (es. i documenti di un solo bussante);
 *   escludi: id della riga che si sta modificando; inLista: nomi già scelti nello stesso caricamento.
 *   Se la ricerca non riesce (rete, permessi) non blocca il caricamento. */
(function () {
  'use strict';

  const pulisci = (n) => String(n == null ? '' : n).trim().replace(/\s+/g, ' ').toLowerCase();
  const senzaEst = (n) => n.replace(/\.[^./\\]+$/, '');

  function stessoNome(a, b) {
    a = pulisci(a); b = pulisci(b);
    if (!a || !b) return false;
    if (a === b) return true;
    // un file compresso in ZIP conta come l'originale: «tavola.zip» = «tavola.pdf»
    if (/\.zip$/.test(a) || /\.zip$/.test(b)) return senzaEst(a) === senzaEst(b);
    return false;
  }

  function fmtData(v) {
    if (!v) return '';
    const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }

  async function cerca(sb, o) {
    const campi = ['id', o.colonna].concat(o.data ? [o.data] : [], o.titolo ? [o.titolo] : []);
    let q = sb.from(o.tabella).select(campi.join(',')).not(o.colonna, 'is', null);
    Object.keys(o.filtro || {}).forEach((k) => { q = q.eq(k, o.filtro[k]); });
    const r = await q;
    if (r.error) throw r.error;
    return (r.data || []).filter((x) => x.id !== o.escludi && stessoNome(x[o.colonna], o.nome));
  }

  async function controlla(sb, o) {
    o = o || {};
    let trovati = [];
    try { if (sb && o.tabella && o.colonna && o.nome) trovati = await cerca(sb, o); }
    catch (e) { trovati = []; }                                  // ricerca non riuscita: non si blocca il caricamento
    const punti = trovati.slice(0, 5).map((x) => {
      const parti = ['«' + x[o.colonna] + '»'];
      if (o.titolo && x[o.titolo] && pulisci(x[o.titolo]) !== pulisci(x[o.colonna])) parti.push((o.cosa || 'voce') + ' «' + x[o.titolo] + '»');
      if (o.data && x[o.data]) parti.push('caricato il ' + fmtData(x[o.data]));
      return parti.join(' · ');
    });
    if (trovati.length > 5) punti.push('… e altri ' + (trovati.length - 5));
    if ((o.inLista || []).some((n) => stessoNome(n, o.nome))) punti.push('«' + o.nome + '» · già scelto in questo stesso caricamento');
    if (!punti.length) return true;
    const D = window.LemmiDialogo;
    const testo = 'Esiste già un file con lo stesso nome di «' + o.nome + '». Il file già presente non verrà toccato: se continui, avrai due file con lo stesso nome.';
    if (!D || !D.conferma) return window.confirm('File già caricato\n\n' + testo + '\n\n- ' + punti.join('\n- ') + '\n\nCaricarlo comunque?');
    return D.conferma({ titolo: 'File già caricato', testo, punti, ok: 'Carica comunque', annulla: 'Annulla', focus: 'annulla' });
  }

  window.LemmiDoppioni = { stessoNome, controlla };
})();
