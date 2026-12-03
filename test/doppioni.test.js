const test = require('node:test');
const assert = require('node:assert/strict');
const { pagina } = require('./aiuti');

// finto Supabase: from(t).select().not().eq() -> { data }
function finto(righe) {
  const q = { select: () => q, not: () => q, eq: (k, v) => { q._f = [k, v]; return q; },
    then: (ok) => ok({ data: righe.filter((r) => !q._f || r[q._f[0]] === q._f[1]), error: null }) };
  return { from: () => { q._f = null; return q; } };
}

test('stessoNome: maiuscole, spazi e ZIP non contano; estensioni diverse sì', () => {
  const w = pagina('<div></div>', ['js/dialogo.js', 'js/doppioni.js']);
  const s = w.LemmiDoppioni.stessoNome;
  assert.equal(s('Tavola.pdf', ' tavola.PDF '), true);
  assert.equal(s('Tavola.pdf', 'Tavola.zip'), true);
  assert.equal(s('Tavola.zip', 'tavola.docx'), true);
  assert.equal(s('Tavola.pdf', 'Tavola.docx'), false);
  assert.equal(s('Tavola.pdf', 'Tavola 2.pdf'), false);
  assert.equal(s('', ''), false);
});

test('controlla: nessun doppione = via libera; doppione = chiede, Annulla blocca', async () => {
  const w = pagina('<div></div>', ['js/dialogo.js', 'js/doppioni.js']);
  const sb = finto([{ id: 'a', file_nome: 'Luce.pdf', titolo: 'La Luce', creato_il: '2026-10-12T10:00:00Z', bussante_id: 'b1' }]);
  const D = w.LemmiDoppioni, q = (x) => w.document.querySelector(x);
  assert.equal(await D.controlla(sb, { tabella: 't', colonna: 'file_nome', nome: 'Altro.pdf' }), true);
  assert.equal(await D.controlla(sb, { tabella: 't', colonna: 'file_nome', nome: 'luce.pdf', escludi: 'a' }), true, 'la riga in modifica non conta');
  assert.equal(await D.controlla(sb, { tabella: 't', colonna: 'file_nome', nome: 'luce.pdf', filtro: { bussante_id: 'b2' } }), true, 'altro bussante');
  let p = D.controlla(sb, { tabella: 't', colonna: 'file_nome', nome: 'luce.zip', data: 'creato_il', titolo: 'titolo', cosa: 'tavola' });
  await new Promise((r) => setTimeout(r, 5));
  assert.match(q('.dlg-punti').textContent, /12\/10\/2026/);
  assert.equal(w.document.activeElement.dataset.r, 'no');
  q('[data-r="no"]').click(); assert.equal(await p, false);
  p = D.controlla(sb, { tabella: 't', colonna: 'file_nome', nome: 'Luce.pdf' });
  await new Promise((r) => setTimeout(r, 5));
  q('[data-r="si"]').click(); assert.equal(await p, true);
});

test('controlla: se la ricerca fallisce non blocca', async () => {
  const w = pagina('<div></div>', ['js/dialogo.js', 'js/doppioni.js']);
  const sb = { from: () => { throw new Error('rete'); } };
  assert.equal(await w.LemmiDoppioni.controlla(sb, { tabella: 't', colonna: 'file_nome', nome: 'x.pdf' }), true);
});
