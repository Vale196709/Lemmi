// Prova delle pagine in un browser vero (Chromium), con dati finti al posto di Supabase.
// Per ogni profilo e ogni pagina controlla che:
//   - non ci siano errori JavaScript e non compaia «Si è verificato un errore»;
//   - la pagina non scorra di lato (su telefono) e le tabelle non escano dal riquadro (su computer);
// e salva una foto di ogni pagina in test/foto/risultati (su GitHub: scaricabili da «Artifacts» della prova).
// Uso: npm run test:pagine   (la prima volta: npx playwright install chromium)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const radice = path.resolve(__dirname, '..', '..');
const cartellaFoto = path.join(__dirname, 'risultati');
const FINTO = 'https://finto.supabase.co';

/* ---------- dati finti ---------- */
const oggi = new Date();
const isoTra = (g) => new Date(oggi.getTime() + g * 86400000).toISOString().slice(0, 10);
const anno = oggi.getFullYear();
const NOMI = [['Rossi', 'Mario', 'maestro'], ['Bianchi', 'Luca', 'compagno'], ['Verdi', 'Paolo', 'apprendista'], ['Neri', 'Giorgio', 'maestro'],
  ['Gallo', 'Andrea', 'maestro'], ['Conti', 'Marco', 'apprendista'], ['Russo', 'Stefano', 'maestro'], ['Ferri', 'Davide', 'compagno']];
const fratelli = NOMI.map(([cognome, nome, grado], i) => ({
  id: '00000000-0000-0000-0000-00000000000' + i, cognome, nome, stato: 'attivo', grado_attuale: grado, carica_attuale: i === 0 ? 'Segretario' : null,
  matricola: String(1000 + i), data_nascita: (1960 + i) + '-0' + ((i % 9) + 1) + '-1' + i, cellulare: '333123456' + i,
  email: nome.toLowerCase() + '@esempio.it', email_2: null, citta: 'Roma', provincia: 'RM', cap: '00100', indirizzo: 'Via Roma ' + (i + 1),
  anno_iniziazione: 2000 + i, data_iniziazione: (2000 + i) + '-03-15', professione: 'Impiegato',
}));
const tornate = [
  { id: 't0', data: isoTra(0), tipo: 'ordinaria', grado: 'apprendista', ora: '20:30:00', stato: 'programmata', luogo: 'Casa massonica', relatore: 'Fr. Mario Rossi', ordine_del_giorno: '1. Lettura del verbale\n2. Tavola del Fr. Rossi\n3. Varie' },
  { id: 't1', data: isoTra(7), tipo: 'ordinaria', grado: 'apprendista', ora: '20:30:00', stato: 'programmata', luogo: 'Casa massonica' },
  { id: 't2', data: isoTra(14), tipo: 'informale', grado: null, ora: '21:00:00', stato: 'programmata', link_online: 'https://meet.example/abc',
    ordine_del_giorno: 'test\n\n(Nessun titolo)\nLunedì, 4 gennaio 2027 · 21:00 - 22:00\nFuso orario: Europe/Rome\nInformazioni per partecipare di Google Meet\nLink alla videochiamata: https://meet.google.com/wnd-rhmg-gqv-collegamento-molto-lungo-senza-spazi' },
];
const bussanti = [{ id: 'b1', cognome: 'Bruni', nome: 'Alberto', tipo_domanda: 'iniziazione', data_domanda: isoTra(-40), data_prima_votazione: isoTra(20), data_seconda_votazione: isoTra(50) }];
const scadenze = fratelli.slice(0, 5).map((f, i) => ({ id: 's' + i, anno, rata_n: 1, rate_totali: 1, fratello_id: f.id, fratello: f.cognome + ' ' + f.nome, voce: 'Capitazione', voce_codice: 'capitazione',
  importo_base: 600, sconto: 0, importo_dovuto: 600, versato: i % 2 ? 600 : 0, residuo: i % 2 ? 0 : 600, data_scadenza: anno + '-01-25', stato: i % 2 ? 'Pagato' : 'Scaduto' }));
const movimenti = [
  { id: 'm1', conto_id: 'c1', conto: 'BancoPosta', data_operazione: anno + '-02-03', descrizione: 'BONIFICO DA ROSSI MARIO QUOTA', importo: 600, categoria: 'Quote', stato: 'riconciliato' },
  { id: 'm2', conto_id: 'c1', conto: 'BancoPosta', data_operazione: anno + '-03-10', descrizione: 'SPESE TENUTA CONTO', importo: -12.5, categoria: 'Spese bancarie', stato: 'da_riconciliare' },
];
const TABELLE = {
  liberatoria_accettazioni: [{ id: 'la1', user_id: '11111111-1111-1111-1111-111111111111', versione: '1.0', hash_testo: 'abc123', condizioni: true, manleva: true, consenso_foto: true, consenso_recapiti: false, accettata_il: '2026-12-15T09:30:00Z', consensi_aggiornati_il: null }],
  fratelli, v_fratelli_completi: fratelli, v_fratelli_tesoreria: fratelli, tornate, bussanti,
  loggia: [{ id: 1, nome: 'Adriano Lemmi', numero: '812', oriente: 'Roma', indirizzo: 'Via di prova 1' }],
  v_scadenze_stato: scadenze, v_conto_movimenti: movimenti, conto_movimenti: movimenti,
  conti: [{ id: 'c1', nome: 'BancoPosta', attivo: true }], voci_quota: [{ id: 'v1', codice: 'capitazione', nome: 'Capitazione', personale: true }],
};
const lavori = [
  { id: 'l1', titolo: 'I Quattro Triangoli Elementali', tema: 'Terra - Acqua - Aria - Fuoco', tipo: 'tavola', fratello_id: fratelli[0].id, stato: 'presentato', grado_autore: 'apprendista', grado_tornata: 'apprendista', data_presentazione: isoTra(0), file_path: 'fratelli/' + fratelli[0].id + '/u1/1_quattro.pdf.zip', file_nome: 'quattro.pdf' },
  { id: 'l3', titolo: 'La Luce e le Tenebre', tipo: 'tavola', fratello_id: fratelli[2].id, caricata_da: fratelli[0].id, stato: 'presentato', grado_autore: 'apprendista', grado_tornata: 'apprendista', data_presentazione: isoTra(-400), file_path: 'fratelli/' + fratelli[0].id + '/u3/3_luce.pdf', file_nome: 'luce.pdf' },
  { id: 'l2', titolo: 'Il silenzio dell’Apprendista', tipo: 'tavola', fratello_id: fratelli[3].id, stato: 'presentato', grado_autore: 'maestro', grado_tornata: 'apprendista', data_presentazione: isoTra(-30), file_path: 'fratelli/x/u2/2_silenzio.pdf', file_nome: 'silenzio.pdf' },
];
TABELLE.lavori = lavori;
TABELLE.caselle_rinnovi = [
  { id: 'r1', tipo: 'pec', nome: 'PEC della Loggia', indirizzo: 'loggia812@pec.esempio.it', gestore: 'Aruba', scadenza: isoTra(20), preavviso_giorni: 30, rinnovo_automatico: false, recapiti_recupero: 'segretario@esempio.it', due_passaggi: true, ultimo_cambio_password: isoTra(-400), custodia_credenziali: 'Busta chiusa, cartella 04', chi_accede: 'Venerabile e Segretario', attivo: true },
  { id: 'r2', tipo: 'dominio', nome: 'Dominio del sito', indirizzo: 'lemmi812.esempio.it', gestore: 'Aruba', scadenza: isoTra(200), preavviso_giorni: 30, rinnovo_automatico: true, recapiti_recupero: null, due_passaggi: false, ultimo_cambio_password: isoTra(-30), custodia_credenziali: null, attivo: true },
  { id: 'r3', tipo: 'peo', nome: 'Vecchia casella', indirizzo: 'vecchia@esempio.it', gestore: 'Libero', scadenza: isoTra(-10), preavviso_giorni: 30, rinnovo_automatico: false, due_passaggi: false, attivo: false },
];
TABELLE.segreteria_attivita = [
  { id: 'd1', data: isoTra(-150), oggetto: 'Invio piè di lista al 30 giugno', destinatario: 'Anagrafe, Gran Segreteria e Segreteria del Collegio', ricorrente: 'piedilista_giugno', anno_riferimento: anno, stato: 'chiusa', chiusa_il: isoTra(-140), rif_archivio: 'x_Invio_pie_di_lista_al_30_giugno_Anagrafe' },
  { id: 'd2', data: isoTra(-20), oggetto: 'Richiesta Nulla Osta per l’insediamento', destinatario: 'Segreteria del Collegio', stato: 'attesa', prossimo_adempimento: 'Attendere il Nulla Osta', attesa_da: 'Collegio', scadenza: isoTra(-2), rif_archivio: 'x_Richiesta_Nulla_Osta_Segreteria_del_Collegio' },
];
TABELLE.segreteria_eventi = [{ id: 'ev1', attivita_id: 'd2', data: isoTra(-20), tipo: 'invio', mezzo: 'PEC', descrizione: 'Inviata con il verbale delle elezioni' }];
TABELLE.elezioni = [{ id: 'e1', anno_massonico: 2027, data_elezione: isoTra(-60) }];
TABELLE.invii_convocazione = [{ id: 'ic2', tornata_id: null, tipo: 'comunicazione', canale: 'email_app', destinatari: 3, non_recapitati: 0, oggetto: 'Auguri di Buon Natale', testo: 'Carissimi Fratelli,\nauguri a tutti.\nFr∴ Mario Rossi\nSegretario', ricevuta: true, inviato_da_nome: 'Segretario', inviato_il: new Date().toISOString(),
  elenco: fratelli.slice(0, 2).map((f) => ({ id: f.id, nome: f.cognome + ' ' + f.nome, email: f.email, esito: 'inviata' })).concat([{ id: null, esterno: true, nome: 'Anna Bianchi', email: 'anna@esempio.it', esito: 'inviata' }]) }, { id: 'ic1', tornata_id: 't0', canale: 'email_app', destinatari: 3, senza_email: 0, non_recapitati: 1, oggetto: 'Convocazione', inviato_da_nome: 'Segretario', inviato_il: new Date().toISOString(),
  elenco: fratelli.slice(0, 3).map((f, i) => ({ id: f.id, nome: f.cognome + ' ' + f.nome, email: f.email, esito: i === 2 ? 'non_recapitata' : 'inviata' })) }];
const NV_ORA = Date.now();   // orario fisso per le «Novità» (non cambia tra una richiesta e l'altra)
const RPC = {
  elenco_autori_tavole: fratelli.map((f, i) => ({ id: f.id, cognome: f.cognome, nome: f.nome, stato: i === 2 ? 'oriente_eterno' : 'attivo' })),
  tavole_per_grado: lavori.map((l) => ({ id: l.id, titolo: l.titolo, tema: l.tema || null, tipo: 'tavola', autore: l.fratello_id === fratelli[0].id ? 'Rossi Mario' : 'Neri Giorgio', grado_tornata: l.grado_tornata, stato: l.stato, data_presentazione: l.data_presentazione, file_path: l.file_path, file_nome: l.file_nome, mia: l.fratello_id === fratelli[0].id, autore_id: l.fratello_id, autore_esterno: null, caricata_da_nome: l.caricata_da ? 'Rossi Mario' : null, gestibile: l.fratello_id === fratelli[0].id || l.caricata_da === fratelli[0].id })),
};
const UTENTI = [
  { user_id: '11111111-1111-1111-1111-111111111111', email: 'prova@esempio.it', nome: 'Utente', cognome: 'di prova', ruolo: 'amministratore', ultimo_accesso: new Date().toISOString(), disattivato: false },
  { user_id: 'u2', email: 'mario@esempio.it', nome: 'Mario', cognome: 'Rossi', grado: 'maestro', ruolo: 'segretario', fratello_id: fratelli[0].id, collegamento: 'manuale', ultimo_accesso: new Date(Date.now() - 3 * 86400000).toISOString(), disattivato: false },
  { user_id: 'u3', email: 'luca@esempio.it', nome: 'Luca', cognome: 'Bianchi', grado: 'compagno', ruolo: 'fratello', fratello_id: fratelli[1].id, collegamento: 'e-mail', ultimo_accesso: new Date(Date.now() - 200 * 86400000).toISOString(), disattivato: false },
  { user_id: 'u4', email: 'paolo@esempio.it', nome: 'Paolo', cognome: 'Verdi', grado: 'apprendista', ruolo: 'fratello', fratello_id: fratelli[2].id, collegamento: 'manuale', ultimo_accesso: null, disattivato: true },
];
TABELLE.registro_attivita = [
  { quando: new Date(Date.now() - 3600000).toISOString(), utente_email: 'prova@esempio.it', tabella: 'utenti_sistema', operazione: 'modifica', dopo: { azione: 'password', utente: 'luca@esempio.it' } },
  { quando: new Date(Date.now() - 86400000).toISOString(), utente_email: 'prova@esempio.it', tabella: 'profili', operazione: 'modifica', prima: { ruolo: 'fratello' }, dopo: { ruolo: 'segretario', nome_visualizzato: 'Mario Rossi' } },
];
const ruoloDi = { fratello: { ruolo: 'fratello', nome_visualizzato: 'Rossi Mario', fratello_id: fratelli[0].id } };

/* ---------- server del sito ---------- */
const TIPI = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.pdf': 'application/pdf', '.webmanifest': 'application/manifest+json' };
function avviaSito() {
  return new Promise((ok) => {
    const s = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(radice, p);
      if (!file.startsWith(radice) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
      let corpo = fs.readFileSync(file);
      if (p === '/js/config.js') corpo = Buffer.from(`window.LEMMI_CONFIG = { SUPABASE_URL: '${FINTO}', SUPABASE_ANON_KEY: 'sb_publishable_prova' };`);
      res.writeHead(200, { 'Content-Type': TIPI[path.extname(file)] || 'application/octet-stream' });
      res.end(corpo);
    });
    s.listen(0, '127.0.0.1', () => ok(s));
  });
}

/* ---------- Supabase finto ---------- */
function rispostaSupabase(route, ruolo) {
  const req = route.request(), url = new URL(req.url());
  const json = (dati, extra) => route.fulfill({ status: 200, contentType: 'application/json', headers: Object.assign({ 'access-control-allow-origin': '*' }, extra || {}), body: JSON.stringify(dati) });
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (url.pathname.startsWith('/auth/v1/')) return json(utente);
  if (url.pathname === '/functions/v1/leggi-posta') return json(postaFinta(JSON.parse(req.postData() || '{}')));
  if (url.pathname === '/functions/v1/rispondi-posta') return json({ ok: true, inviati: 2, falliti: [], avvisi: [] });
  if (url.pathname.startsWith('/functions/v1/')) return json({});
  if (url.pathname.startsWith('/storage/v1/')) return json([]);
  const m = /^\/rest\/v1\/(rpc\/)?([a-z_0-9]+)/.exec(url.pathname);
  if (!m) return json([]);
  if (m[1] && m[2] === 'info_utenti_sistema') return json(UTENTI);
  if (m[1] && m[2] === 'novita_documenti') {
    const t0 = NV_ORA;   // «Novità» nel Cruscotto: il Tesoriere vede solo la Biblioteca
    const tutte = [
      { genere: 'tavola', id: 'nv1', titolo: 'Il silenzio come strumento di lavoro', dettaglio: 'Rossi Mario', grado: 'apprendista', categoria: null, quando: new Date(t0 - 2 * 3600e3).toISOString() },
      { genere: 'biblioteca', id: 'nv2', titolo: 'Costituzione e Regolamento dell’Ordine', dettaglio: 'Grande Oriente d’Italia', grado: null, categoria: 'documento', quando: new Date(t0 - 3 * 86400e3).toISOString() },
      { genere: 'tavola', id: 'nv3', titolo: 'Simbolismo della squadra e del compasso', dettaglio: 'Neri Giorgio', grado: 'compagno', categoria: null, quando: new Date(t0 - 9 * 86400e3).toISOString() },
    ];
    return json(ruolo === 'tesoriere' ? tutte.filter((r) => r.genere === 'biblioteca') : tutte);
  }
  if (m[1]) return json(ruolo === 'fratello' ? (RPC[m[2]] || []) : []);
  let dati = m[2] === 'profili' ? [ruoloDi[ruolo] || { ruolo, nome_visualizzato: 'Utente di prova' }] : (TABELLE[m[2]] || []);
  const id = url.searchParams.get('id');
  if (id && /^eq\./.test(id)) dati = dati.filter((x) => String(x.id) === id.slice(3));
  if (/vnd\.pgrst\.object/.test(req.headers().accept || '')) {
    if (!dati.length) return route.fulfill({ status: 406, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST116', message: '0 righe' }) });
    return json(dati[0]);
  }
  return json(dati, { 'content-range': `0-${Math.max(dati.length - 1, 0)}/${dati.length}` });
}
/* casella della Loggia finta per «Posta in arrivo» (funzione leggi-posta) */
function postaFinta(b) {
  const msg = [
    { uid: 12, oggetto: 'Letto: Convocazione tornata del 15/12/2026', data: '2026-12-11T08:00:00Z', da: { nome: 'Bianchi Luca', email: 'luca@esempio.it' }, a: [], letto: false, risposto: false, allegati: false, ricevuta: true, dimensione: 900 },
    { uid: 11, oggetto: 'Tavola per la tornata di lunedì con un oggetto molto lungo che non deve allargare la tabella', data: '2026-12-10T09:30:00Z', da: { nome: 'Rossi Mario', email: 'mario@esempio.it' }, a: [{ nome: '', email: 'lazio.812@esempio.it' }, { nome: 'Verdi, Gino', email: 'gino@esempio.it' }], letto: true, risposto: false, allegati: true, ricevuta: false, dimensione: 250000 },
  ];
  if (b.azione === 'cartelle') return { ok: true, casella: 'lazio.812@esempio.it', cartelle: [{ percorso: 'INBOX', nome: 'INBOX', speciale: '\\Inbox', totale: 2, non_letti: 1 }, { percorso: 'Inviata', nome: 'Inviata', speciale: '\\Sent', totale: 0, non_letti: 0 }] };
  if (b.azione === 'elenco') return { ok: true, casella: 'lazio.812@esempio.it', cartella: 'INBOX', totale: 2, pagina: 1, per_pagina: 25, pagine: 1, messaggi: msg };
  if (b.azione === 'apri') {
    const m = msg.find((x) => x.uid === b.uid) || msg[0];
    return Object.assign({}, m, { ok: true, cartella: 'INBOX', cc: [], rispondi_a: [], testo: 'Carissimi Fratelli, in allegato la tavola.', html: m.uid === 11 ? '<p>Carissimi <b>Fratelli</b>, in allegato la tavola. <img src="https://esempio.it/x.png"></p>' : '',
      allegati: m.allegati ? [{ indice: 0, nome: 'tavola.pdf', tipo: 'application/pdf', dimensione: 250000, interno: false }] : [] });
  }
  return { ok: true };
}
const ora = Math.floor(Date.now() / 1000);
const utente = { id: '11111111-1111-1111-1111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'prova@esempio.it', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const sessione = { access_token: 'a.b.c', token_type: 'bearer', expires_in: 3600, expires_at: ora + 3600, refresh_token: 'r', user: utente };

/* ---------- pagine da provare ---------- */
const TUTTE = ['', 'cerca', 'calendario', 'pagamenti', 'fratelli', 'fratelli/' + fratelli[0].id, 'bussanti', 'bussanti/nuovo', 'storia', 'verbali', 'lavori',
  'elezioni', 'piedilista', 'libromatricola', 'procedure', 'archivio', 'template', 'biblioteca', 'relazione', 'completa', 'loggia', 'utenti', 'sistema', 'registro', 'tornata', 'tornata/t2', 'rinnovi', 'diario', 'comunicazioni', 'posta', 'privacy'];
const PROVE = [
  { ruolo: 'amministratore', pagine: TUTTE },
  { ruolo: 'venerabile', pagine: ['tornata/t0', 'rinnovi', 'diario'] },
  { ruolo: 'segretario', pagine: ['', 'fratelli', 'procedure', 'tornata/t0', 'comunicazioni', 'posta'] },
  { ruolo: 'tesoriere', pagine: ['', 'pagamenti'] },
  { ruolo: 'fratello', pagine: ['', 'calendario', 'biblioteca', 'loggia', 'privacy'] },
];
const SCHERMI = [{ nome: 'computer', viewport: { width: 1366, height: 860 } }, { nome: 'telefono', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }];

(async () => {
  fs.rmSync(cartellaFoto, { recursive: true, force: true });
  fs.mkdirSync(cartellaFoto, { recursive: true });
  const sito = await avviaSito();
  const base = `http://127.0.0.1:${sito.address().port}/`;
  const browser = await chromium.launch();
  const problemi = [];
  let pagineProvate = 0;
  for (const schermo of SCHERMI) {
    for (const prova of PROVE) {
      const ctx = await browser.newContext({ viewport: schermo.viewport, isMobile: !!schermo.isMobile, hasTouch: !!schermo.hasTouch, serviceWorkers: 'block', locale: 'it-IT', timezoneId: 'Europe/Rome' });
      await ctx.route(FINTO + '/**', (r) => rispostaSupabase(r, prova.ruolo));
      await ctx.addInitScript((s) => { localStorage.setItem('sb-finto-auth-token', s); }, JSON.stringify(sessione));
      const pg = await ctx.newPage();
      let errori = [];
      pg.on('pageerror', (e) => { const t = String(e.message || e); if (!/sandboxed and lacks the 'allow-same-origin'/.test(t)) errori.push(t); });
      // i messaggi della cornice protetta della posta (about:srcdoc) non contano: lì il blocco di script e immagini è voluto
      pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text()) && !/^about:srcdoc/.test((m.location() || {}).url || '') && !/sandboxed and lacks the 'allow-same-origin'|violates the following Content Security Policy directive: "img-src data:"/.test(m.text())) errori.push(m.text()); });
      for (const h of prova.pagine) {
        errori = [];
        const nome = `${schermo.nome}_${prova.ruolo}_${(h || 'cruscotto').replace(/\//g, '-').replace(/-0{8}.*$/, '-scheda')}`;
        await pg.goto(base + '#/' + h);
        try { await pg.waitForFunction(() => { const v = document.querySelector('#view'); return v && !v.querySelector('.sk-wrap, .spin') && v.textContent.trim().length > 0; }, null, { timeout: 8000 }); } catch (e) { /* si controlla sotto */ }
        await pg.waitForTimeout(400);
        const esito = await pg.evaluate((telefono) => {
          const v = document.querySelector('#view');
          const fuori = [];
          if (document.documentElement.scrollWidth > window.innerWidth + 1) fuori.push('la pagina scorre di lato (' + document.documentElement.scrollWidth + ' px su ' + window.innerWidth + ')');
          if (!telefono) document.querySelectorAll('#view .table-wrap').forEach((t, i) => { if (t.scrollWidth > t.clientWidth + 2) fuori.push('tabella ' + (i + 1) + ' esce dal riquadro di ' + (t.scrollWidth - t.clientWidth) + ' px'); });
          return { vuota: !v || !v.textContent.trim(), errore: !!(v && /Si è verificato un errore|Pagina non trovata|non ha accesso/.test(v.textContent)), testo: v ? v.textContent.trim().slice(0, 140) : '', fuori };
        }, !!schermo.isMobile);
        await pg.screenshot({ path: path.join(cartellaFoto, nome + '.png'), fullPage: true });
        // Calendario: la vista a griglia del mese si apre, non fa scorrere la pagina di lato, e si torna all'elenco
        if (h === 'calendario' && await pg.$('[data-vista="mese"]')) {
          await pg.click('[data-vista="mese"]');
          await pg.waitForTimeout(250);
          const mese = await pg.evaluate(() => ({ griglia: !!document.querySelector('.cm-griglia'), celle: document.querySelectorAll('.cm-cella:not(.fuori)').length, lato: document.documentElement.scrollWidth > window.innerWidth + 1 }));
          if (!mese.griglia || mese.celle < 28) esito.fuori.push('calendario: la vista Mese non si apre (' + mese.celle + ' giorni)');
          if (mese.lato) esito.fuori.push('calendario: la vista Mese fa scorrere la pagina di lato');
          await pg.screenshot({ path: path.join(cartellaFoto, nome + '_mese.png'), fullPage: true });
          await pg.click('[data-vista="elenco"]');
        }
        // ogni campo per scegliere un file deve essere visibile, oppure avere un pulsante (label) che lo apre
        const fileNascosti = async () => pg.evaluate(() => [...document.querySelectorAll('input[type=file]')]
          .filter((i) => i.offsetParent === null && !(i.id && document.querySelector('label.btn[for="' + i.id + '"]')))
          .map((i) => i.id || i.name || 'senza nome'));
        // convocazione per e-mail: la finestra si apre con anteprima e destinatari
        if (h === 'tornata/t0' && await pg.$('[data-mail-tornata]')) {
          await pg.click('[data-mail-tornata]');
          try { await pg.waitForSelector('#cv-txt', { timeout: 5000 }); } catch (e) { esito.fuori.push('convocazione per e-mail: la finestra non si apre'); }
          if (await pg.$('#cv-txt')) {
            const cv = await pg.evaluate(() => ({ ogg: document.querySelector('#cv-ogg').value, txt: document.querySelector('#cv-txt').value, n: document.querySelector('.modal .stat .n').textContent }));
            if (!/Convocazione/.test(cv.ogg) || !/siete convocati/.test(cv.txt)) esito.fuori.push('convocazione per e-mail: oggetto o testo non preparati');
            if (cv.n !== String(fratelli.length)) esito.fuori.push('convocazione per e-mail: destinatari ' + cv.n + ' invece di ' + fratelli.length);
            // registro con i nomi: «vedi i nomi» apre l'elenco con i non recapitati in evidenza
            const reg = '.cv-reg:has(li.ko)';   // l'invio di prova con un non recapitato (i dati finti non filtrano per tornata)
            if (await pg.$(reg + ' summary')) {
              await pg.click(reg + ' summary');
              const nomi = await pg.evaluate((q) => [document.querySelectorAll(q + ' .cv-reg-lista li').length, document.querySelectorAll(q + ' .cv-reg-lista li.ko').length], reg);
              if (nomi[0] !== 3 || nomi[1] !== 1) esito.fuori.push('registro degli invii: elenco dei nomi ' + nomi.join('/') + ' invece di 3/1');
            } else esito.fuori.push('registro degli invii: manca «vedi i nomi»');
            await pg.screenshot({ path: path.join(cartellaFoto, nome + '_email.png') });
            // destinatari selezionabili: «Solo Maestri» riduce l'elenco e aggiorna il pulsante
            await pg.evaluate(() => { document.querySelector('#cv-dest').open = true; });
            await pg.click('[data-cv-scegli="maestro"]');
            const n = await pg.evaluate(() => [document.querySelector('#cv-n').textContent, (document.querySelector('#cv-app').textContent.match(/\((\d+)\)/) || [])[1], document.querySelectorAll('[data-cv-id]:checked').length]);
            const maestri = fratelli.filter((f) => f.grado_attuale === 'maestro').length;
            if (n[0] !== String(maestri) || n[1] !== String(maestri) || n[2] !== maestri) esito.fuori.push('destinatari: «Solo Maestri» dà ' + n.join('/') + ' invece di ' + maestri);
            await pg.screenshot({ path: path.join(cartellaFoto, nome + '_email-destinatari.png') });
            // «Invia ai Fratelli scelti»: dopo la conferma parte la richiesta alla funzione con i Fratelli scelti
            const richiesta = pg.waitForRequest((r) => r.url().includes('/functions/v1/invia-convocazione') && r.method() === 'POST', { timeout: 5000 }).catch(() => null);
            await pg.click('#cv-app');
            await pg.waitForSelector('.dlg [data-r="si"]', { timeout: 3000 }).catch(() => esito.fuori.push('invio dall’app: la conferma non compare'));
            if (await pg.$('.dlg [data-r="si"]')) await pg.click('.dlg [data-r="si"]');
            const req = await richiesta;
            if (!req) esito.fuori.push('invio dall’app: dopo la conferma non parte nessuna richiesta');
            else {
              const corpo = JSON.parse(req.postData() || '{}');
              if (corpo.azione !== 'invia' || !Array.isArray(corpo.fratelli) || corpo.fratelli.length !== maestri) esito.fuori.push('invio dall’app: richiesta non corretta ' + req.postData());
            }
            await pg.waitForTimeout(300);
            if (await pg.$('.modal [data-chiudi]')) await pg.click('.modal [data-chiudi]');
            if (await pg.$('.modal [data-chiudi]')) await pg.click('.modal [data-chiudi]');
          }
        }
        // Conto di Loggia: il pulsante «⋯» di una riga apre il menu delle azioni
        if (h === 'pagamenti' && await pg.$('details.menu-az summary')) {
          await pg.click('details.menu-az summary'); await pg.waitForTimeout(250);
          if (!(await pg.isVisible('details.menu-az[open] .menu-pop'))) esito.fuori.push('Conto di Loggia: il menu «⋯» delle azioni non si apre');
          else await pg.screenshot({ path: path.join(cartellaFoto, nome + '_menu-azioni.png') });
          await pg.keyboard.press('Escape');
        }
        if (h === 'comunicazioni' && await pg.$('#cm-invia')) {
          await pg.fill('#cm-ogg', 'Prova');
          // altri destinatari: un indirizzo sbagliato blocca l'invio, quelli giusti partono con i Fratelli scelti
          await pg.fill('#cm-est', 'sbagliato@, Anna Bianchi <anna@esempio.it>');
          if (!/Da correggere: sbagliato@/.test(await pg.textContent('#cm-est-info'))) esito.fuori.push('comunicazioni: indirizzo sbagliato non segnalato');
          await pg.click('#cm-invia'); await pg.waitForTimeout(200);
          if (await pg.$('.dlg [data-r="si"]')) esito.fuori.push('comunicazioni: si può inviare con un indirizzo sbagliato');
          await pg.fill('#cm-est', 'Anna Bianchi <anna@esempio.it>; info@esempio.it, ANNA@esempio.it');
          if (!/^Gentilissimi/.test(await pg.inputValue('#cm-txt'))) esito.fuori.push('comunicazioni: il testo iniziale non diventa neutro');
          await pg.setInputFiles('#cm-file', [{ name: 'circolare.pdf', mimeType: 'application/pdf', buffer: Buffer.from('ciao') }, { name: 'grande.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(6 * 1048576, 1) }]);
          await pg.click('#cm-invia'); await pg.waitForTimeout(200);
          if (await pg.$('.dlg [data-r="si"]')) esito.fuori.push('comunicazioni: si può inviare con allegati oltre 5 MB');
          await pg.click('#cm-all [data-al-togli="1"]');
          await pg.screenshot({ path: path.join(cartellaFoto, nome + '_altri-destinatari.png'), fullPage: true });
          const rq = pg.waitForRequest((r) => r.url().includes('/functions/v1/invia-convocazione') && r.method() === 'POST', { timeout: 5000 }).catch(() => null);
          await pg.click('#cm-invia');
          await pg.waitForSelector('.dlg [data-r="si"]', { timeout: 3000 }).catch(() => esito.fuori.push('comunicazioni: la conferma non compare'));
          if (await pg.$('.dlg [data-r="si"]')) await pg.click('.dlg [data-r="si"]');
          const r = await rq;
          const corpo = r ? JSON.parse(r.postData() || '{}') : null;
          if (!corpo || corpo.comunicazione !== true || corpo.fratelli.length !== fratelli.length || corpo.ricevuta !== true || JSON.stringify(corpo.allegati) !== JSON.stringify([{ nome: 'circolare.pdf', tipo: 'application/pdf', base64: 'Y2lhbw==' }]) || JSON.stringify(corpo.esterni) !== JSON.stringify([{ nome: 'Anna Bianchi', email: 'anna@esempio.it' }, { nome: '', email: 'info@esempio.it' }])) esito.fuori.push('comunicazioni: richiesta di invio non corretta ' + (r ? r.postData() : 'assente'));
        }
        // Posta in arrivo: elenco dalla casella finta, apertura di un messaggio in cornice protetta con allegato
        if (h === 'posta') {
          const n = await pg.evaluate(() => document.querySelectorAll('.pa-riga').length);
          if (n !== 2) esito.fuori.push('posta in arrivo: ' + n + ' messaggi invece di 2');
          if (!(await pg.$('.pa-riga.pa-nuovo'))) esito.fuori.push('posta in arrivo: il messaggio non letto non è in evidenza');
          if (await pg.$('[data-pa-uid="11"]')) {
            await pg.click('[data-pa-uid="11"]');
            await pg.waitForSelector('.pa-cornice', { timeout: 4000 }).catch(() => esito.fuori.push('posta in arrivo: il messaggio non si apre'));
            const c = await pg.evaluate(() => { const f = document.querySelector('.pa-cornice'); return f ? [f.getAttribute('sandbox'), /img-src data:"/.test(f.srcdoc), !!document.querySelector('[data-pa-all]'), !!document.querySelector('#pa-mostra')] : null; });
            if (!c || /allow-scripts|allow-same-origin/.test(c[0]) || !c[1] || !c[2] || !c[3]) esito.fuori.push('posta in arrivo: cornice, allegati o blocco delle immagini non corretti ' + JSON.stringify(c));
            await pg.screenshot({ path: path.join(cartellaFoto, nome + '_messaggio.png') });
            // Rispondi a tutti: destinatari pronti, conferma prima di chiudere, invio con allegato e originale citato
            await pg.click('[data-pa-scrivi="tutti"]');
            await pg.waitForFunction(() => document.querySelector('#sp-txt') && document.querySelector('#sp-txt').value, null, { timeout: 4000 }).catch(() => esito.fuori.push('risposta: il testo iniziale non compare'));
            const s = await pg.evaluate(() => ['#sp-a', '#sp-cc', '#sp-ogg'].map((x) => document.querySelector(x).value));
            if (s[0] !== 'Rossi Mario <mario@esempio.it>' || s[1] !== 'Verdi Gino <gino@esempio.it>' || !/^Re: Tavola/.test(s[2])) esito.fuori.push('risposta: campi iniziali non corretti ' + JSON.stringify(s));
            await pg.fill('#sp-txt', 'Grazie della tavola.');
            await pg.setInputFiles('#sp-file', { name: 'verbale.pdf', mimeType: 'application/pdf', buffer: Buffer.from('ciao') });
            await pg.screenshot({ path: path.join(cartellaFoto, nome + '_rispondi.png') });
            await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
            if (!(await pg.$('.dlg [data-r="no"]'))) esito.fuori.push('risposta: si chiude con Esc senza chiedere conferma');
            else { await pg.keyboard.press('Escape'); await pg.waitForTimeout(150); }
            if (!(await pg.$('#sp-invia')) || await pg.$('.dlg')) esito.fuori.push('risposta: Esc sulla conferma non torna al testo');
            const rq = pg.waitForRequest((r) => r.url().includes('/functions/v1/rispondi-posta') && r.method() === 'POST', { timeout: 5000 }).catch(() => null);
            await pg.click('#sp-invia'); await pg.waitForSelector('.dlg [data-r="si"]', { timeout: 3000 });
            await pg.click('.dlg [data-r="si"]');
            const r = await rq, corpo = r ? JSON.parse(r.postData() || '{}') : {};
            if (corpo.modo !== 'rispondi' || corpo.uid !== 11 || corpo.cartella !== 'INBOX' || corpo.cita !== true || corpo.a.length !== 1 || corpo.cc.length !== 1 || corpo.allegati.length !== 1 || corpo.allegati[0].base64 !== 'Y2lhbw==') esito.fuori.push('risposta: richiesta di invio non corretta ' + JSON.stringify(corpo));
            await pg.waitForTimeout(400);
            if (await pg.$('.modal') || !/risposto/.test(await pg.textContent('[data-pa-uid="11"]'))) esito.fuori.push('risposta: dopo l’invio le finestre restano aperte o manca «risposto»');
            // Inoltra: nessun destinatario, allegato originale già spuntato
            await pg.click('[data-pa-uid="11"]'); await pg.waitForSelector('[data-pa-scrivi="inoltra"]', { timeout: 4000 });
            await pg.click('[data-pa-scrivi="inoltra"]'); await pg.waitForTimeout(300);
            const n2 = await pg.evaluate(() => [document.querySelector('#sp-a').value, document.querySelectorAll('[data-sp-orig]:checked').length, document.querySelector('#sp-ogg').value.slice(0, 5)]);
            if (n2[0] !== '' || n2[1] !== 1 || n2[2] !== 'Fwd: ') esito.fuori.push('inoltro: campi iniziali non corretti ' + JSON.stringify(n2));
            await pg.screenshot({ path: path.join(cartellaFoto, nome + '_inoltra.png') });
            await pg.click('[data-sp-chiudi]'); await pg.waitForTimeout(150);
            await pg.click('.modal [data-chiudi]');
          }
        }
        if (prova.ruolo === 'fratello' && h === '' && await pg.$('#tv-carica')) {
          await pg.click('#tv-carica'); await pg.waitForTimeout(300);
          await pg.selectOption('#tv-chi', 'altro'); await pg.waitForTimeout(100);
          if (await pg.isVisible('#tv-autore-est')) esito.fuori.push('modulo tavola: il campo «autore non in anagrafica» si vede anche scegliendo un Fratello');
          await pg.screenshot({ path: path.join(cartellaFoto, nome + '_carica-tavola.png') });
          (await fileNascosti()).forEach((x) => esito.fuori.push('campo file nascosto senza pulsante: ' + x));
          await pg.click('.modal [data-x]');
        } else (await fileNascosti()).forEach((x) => esito.fuori.push('campo file nascosto senza pulsante: ' + x));
        pagineProvate++;
        const elenco = [];
        if (esito.vuota) elenco.push('pagina vuota');
        if (esito.errore) elenco.push('messaggio di errore: ' + esito.testo);
        errori.forEach((e) => elenco.push('errore JavaScript: ' + e.slice(0, 200)));
        esito.fuori.forEach((f) => elenco.push(f));
        if (elenco.length) problemi.push(nome + '\n   - ' + elenco.join('\n   - '));
        console.log((elenco.length ? 'KO  ' : 'OK  ') + nome);
      }
      await ctx.close();
    }
  }
  await browser.close();
  sito.close();
  console.log(`\n${pagineProvate} pagine provate, foto in test/foto/risultati`);
  if (problemi.length) { console.error('\nProblemi trovati:\n' + problemi.join('\n')); process.exit(1); }
  console.log('Nessun problema trovato');
})().catch((e) => { console.error(e); process.exit(1); });
