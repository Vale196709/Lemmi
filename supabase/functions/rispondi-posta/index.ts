// Lemmi - funzione "rispondi-posta" (Supabase Edge Function), v0.95.0
// Risponde a un messaggio della casella della Loggia (posta normale su Aruba) o lo inoltra, con allegati.
// La usano amministratore, Venerabile e Segretario. Stessi segreti di "invia-convocazione" e "leggi-posta":
// SMTP_USER, SMTP_PASSWORD, SMTP_HOST, SMTP_PORT, SMTP_NOME, IMAP_HOST, IMAP_PORT, SIGILLO_URL.
// Nella casella scrive SOLO due cose: la copia del messaggio nella cartella «Inviata» e il segno «risposto»
// (o «inoltrato») sull'originale. Non cancella, non sposta e non segna come letto nulla.
// Azione "invia": { modo: "rispondi"|"inoltra", cartella, uid, a, cc, ccn: [{nome, email}], oggetto, testo, cita, sigillo,
//   ricevuta, allegati: [{nome, tipo, base64}], originali: [indici degli allegati dell'originale, per l'inoltro] }
// Nel registro (invii_convocazione, script 68) restano destinatari, oggetto, testo scritto e nomi degli allegati:
// mai il messaggio originale citato, né il contenuto dei file.
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';
import MailComposer from 'npm:nodemailer@6.9.16/lib/mail-composer/index.js';
import { ImapFlow } from 'npm:imapflow@2.12.2';
import PostalMime from 'npm:postal-mime@4.2.1';
import { Buffer } from 'node:buffer';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const RUOLI = ['amministratore', 'venerabile', 'segretario'];
const MAX_DESTINATARI = 30;
const MAX_ALLEGATI = 10 * 1024 * 1024;     // peso totale degli allegati, compresi quelli inoltrati
const MAX_ORIGINALE = 25 * 1024 * 1024;
const risposta = (dati: unknown, stato = 200) =>
  new Response(JSON.stringify(dati), { status: stato, headers: { ...CORS, 'Content-Type': 'application/json' } });
const emailValida = (e: string) => /^[^\s@,;<>()"]+@[^\s@.][^\s@]*\.[A-Za-z]{2,}$/.test(e) && !/\.\./.test(e.split('@')[1] || '');
const riga = (x: unknown, n: number) => String(x ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);
const nomeFile = (x: unknown) => riga(x, 180).replace(/[\\/:*?"<>|]/g, '_') || 'allegato';
const escHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inHtml = (t: string) => escHtml(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\r?\n/g, '<br>');

type Ind = { nome: string; email: string };
class Rifiuto extends Error { stato: number; constructor(m: string, stato = 400) { super(m); this.stato = stato; } }

const SIGILLO_URL = Deno.env.get('SIGILLO_URL') || 'https://raw.githubusercontent.com/Vale196709/Lemmi/main/icons/sigillo-loggia.png';
let sigillo: Buffer | null = null;
async function caricaSigillo(): Promise<Buffer | null> {
  if (sigillo) return sigillo;
  try { const r = await fetch(SIGILLO_URL); if (r.ok) sigillo = Buffer.from(await r.arrayBuffer()); } catch (_) { /* senza immagine */ }
  return sigillo;
}

function errorePosta(e: unknown): string {
  // deno-lint-ignore no-explicit-any
  const x = e as any;
  const m = [x?.message, x?.responseText, x?.code].filter(Boolean).join(' ');
  if (x?.authenticationFailed || /EAUTH|\b535\b|credentials|NO \[AUTH/i.test(m)) return 'La casella ha rifiutato l’accesso: controlla indirizzo e password nei segreti di Supabase.';
  if (/\b552\b|too large|size limit|message size/i.test(m)) return 'Il server di Aruba ha rifiutato il messaggio perché troppo grande: riduci gli allegati.';
  if (/recipients were rejected/i.test(m)) return 'Il server di posta non ha accettato nessun destinatario: controlla gli indirizzi. Il messaggio non è partito.';
  if (/ENOTFOUND|getaddrinfo|dns/i.test(m)) return 'Server di posta non trovato: controlla i segreti di Supabase.';
  if (/timeout|ETIMEDOUT|ECONNREFUSED|ECONNRESET/i.test(m)) return 'Il server di posta non risponde: riprova tra qualche minuto.';
  return 'Errore del server di posta: ' + (m || 'sconosciuto');
}

type Cfg = { host: string; porta: number; utente: string; password: string };
async function consulta<T>(cfg: Cfg, lavoro: (c: ImapFlow) => Promise<T>): Promise<T> {
  const c = new ImapFlow({ host: cfg.host, port: cfg.porta, secure: cfg.porta === 993, auth: { user: cfg.utente, pass: cfg.password },
    logger: false, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 60000 });
  c.on('error', () => { /* gestito dal chiamante */ });
  await c.connect();
  try { return await lavoro(c); } finally { try { await c.logout(); } catch (_) { c.close(); } }
}

function leggiDestinatari(b: Record<string, unknown>) {
  const visti = new Set<string>();
  const leggi = (l: unknown): Ind[] => {
    const out: Ind[] = [];
    for (const x of Array.isArray(l) ? l : []) {
      const email = String(x?.email || '').trim();
      if (!emailValida(email)) throw new Rifiuto('Indirizzo non valido: ' + email.slice(0, 100));
      if (visti.has(email.toLowerCase())) continue;
      visti.add(email.toLowerCase());
      out.push({ nome: riga(x?.nome, 120), email });
    }
    return out;
  };
  const a = leggi(b.a), cc = leggi(b.cc), ccn = leggi(b.ccn);
  if (!a.length) throw new Rifiuto('Scrivi almeno un destinatario nel campo «A».');
  if (visti.size > MAX_DESTINATARI) throw new Rifiuto('Al massimo ' + MAX_DESTINATARI + ' destinatari per messaggio.');
  return { a, cc, ccn, tutti: [...a, ...cc, ...ccn] };
}

function leggiAllegati(l: unknown) {
  return (Array.isArray(l) ? l : []).slice(0, 50).map((x) => {
    const tipo = String(x?.tipo || '');
    const content = Buffer.from(String(x?.base64 || ''), 'base64');
    if (!content.length) throw new Rifiuto('Il file «' + nomeFile(x?.nome) + '» è vuoto o non è stato letto: toglilo e riprova.');
    return { filename: nomeFile(x?.nome), contentType: /^[\w.+-]+\/[\w.+-]+$/.test(tipo) ? tipo : 'application/octet-stream', content };
  });
}

// il messaggio originale citato: solo il corpo, senza script né intestazioni della pagina
function corpoCitato(html: string) {
  const m = html.match(/<body[^>]*>([\s\S]*?)(<\/body>|$)/i);
  return (m ? m[1] : html).replace(/<(script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<\/?(html|head|body|meta|base|link|script|title)\b[^>]*>/gi, '').replace(/<!doctype[^>]*>/gi, '');
}
const dataItaliana = (d: unknown) => {
  const x = new Date(String(d || ''));
  return isNaN(x.getTime()) ? '' : x.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Rome' })
    + ' alle ' + x.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
};
// deno-lint-ignore no-explicit-any
const persona = (p: any) => (p ? (p.name ? p.name + ' <' + (p.address || '') + '>' : String(p.address || '')) : '');
// deno-lint-ignore no-explicit-any
const persone = (l: any) => (Array.isArray(l) ? l.map(persona).filter(Boolean).join(', ') : '');

// deno-lint-ignore no-explicit-any
async function leggiOriginale(cfg: Cfg, cartella: string, uid: number, intero: boolean): Promise<any> {
  return await consulta(cfg, async (c) => {
    const lock = await c.getMailboxLock(cartella, { readOnly: true });
    try {
      const m = await c.fetchOne(String(uid), { uid: true, size: true, envelope: true, headers: ['references', 'in-reply-to'] }, { uid: true });
      if (!m) throw new Rifiuto('Messaggio originale non trovato: forse è stato spostato o cancellato dalla casella.', 404);
      const testa = new TextDecoder('latin1').decode(m.headers || new Uint8Array()).replace(/\r?\n[ \t]+/g, ' ');
      const campo = (n: string) => ((testa.match(new RegExp('^' + n + ':(.*)$', 'im')) || ['', ''])[1].match(/<[^<>\s]+>/g) || []) as string[];
      const mid = String(m.envelope?.messageId || '').trim();
      const prima = campo('references').length ? campo('references') : campo('in-reply-to');
      const riferimenti = [...new Set([...prima, mid].filter((x) => /^<[^<>\s]+>$/.test(x)))].slice(-20);
      if (!intero) return { mid, riferimenti, p: null };
      if ((m.size || 0) > MAX_ORIGINALE) throw new Rifiuto('Il messaggio originale è troppo grande: togli la spunta a «Cita il messaggio originale» e riprova.', 413);
      const s = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!s || !s.source) throw new Rifiuto('Messaggio originale non leggibile.', 404);
      return { mid, riferimenti, p: await PostalMime.parse(s.source) };
    } finally { lock.release(); }
  });
}

// copia in «Inviata» e segno sull'originale; gli errori qui non annullano l'invio, che è già avvenuto
async function dopoInvio(cfg: Cfg, grezzo: Buffer, cartella: string, uid: number, modo: string): Promise<string[]> {
  const avvisi: string[] = [];
  try {
    await consulta(cfg, async (c) => {
      try {
        const l = (await c.list()).filter((x) => !(x.flags && x.flags.has('\\Noselect')));
        const inviata = l.find((x) => x.specialUse === '\\Sent') || l.find((x) => /^(inviata|inviati|posta inviata|sent|sent items|sent messages)$/i.test(x.name));
        if (!inviata) avvisi.push('La copia non è stata salvata: nella casella non c’è la cartella «Inviata».');
        else if (!(await c.append(inviata.path, grezzo, ['\\Seen']))) avvisi.push('La copia in «Inviata» non è stata salvata.');
      } catch (e) { avvisi.push('La copia in «Inviata» non è stata salvata. ' + errorePosta(e)); }
      try {
        const lock = await c.getMailboxLock(cartella);
        try { await c.messageFlagsAdd(String(uid), [modo === 'inoltra' ? '$Forwarded' : '\\Answered'], { uid: true }); } finally { lock.release(); }
      } catch (_) { if (modo !== 'inoltra') avvisi.push('Il messaggio originale non è stato segnato come «risposto».'); }
    });
  } catch (e) { avvisi.push('La copia in «Inviata» non è stata salvata. ' + errorePosta(e)); }
  return avvisi;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const url = Deno.env.get('SUPABASE_URL')!, chiave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(url, chiave, { auth: { persistSession: false, autoRefreshToken: false } });

    // 1. chi chiama: amministratore, Venerabile o Segretario
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return risposta({ errore: 'Accesso richiesto.' }, 401);
    const { data: u, error: eU } = await admin.auth.getUser(token);
    if (eU || !u?.user) return risposta({ errore: 'Accesso non riconosciuto: esci e rientra nell’app.' }, 401);
    const comeUtente = createClient(url, chiave, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: 'Bearer ' + token } } });
    const { data: ruolo } = await comeUtente.rpc('ruolo_corrente');
    if (!RUOLI.includes(String(ruolo))) return risposta({ errore: 'Solo amministratore, Venerabile e Segretario possono rispondere dalla casella della Loggia.' }, 403);

    // 2. casella della Loggia
    const utente = (Deno.env.get('SMTP_USER') || '').trim();
    const password = Deno.env.get('SMTP_PASSWORD') || '';
    if (!utente || !password) return risposta({ errore: 'La casella della Loggia non è ancora configurata: manca ' + (!utente ? 'SMTP_USER' : 'SMTP_PASSWORD') + ' nei segreti di Supabase.' }, 400);
    const smtpHost = (Deno.env.get('SMTP_HOST') || 'smtps.aruba.it').trim();
    const smtpPorta = Number(Deno.env.get('SMTP_PORT') || 465);
    const nome = (Deno.env.get('SMTP_NOME') || 'Segreteria della Loggia').trim();
    const cfg: Cfg = { utente, password, porta: Number(Deno.env.get('IMAP_PORT') || 993),
      host: (Deno.env.get('IMAP_HOST') || (/^smtps?\./i.test(smtpHost) ? smtpHost.replace(/^smtps?\./i, 'imaps.') : 'imaps.aruba.it')).trim() };

    const b = await req.json().catch(() => ({}));
    if (b.azione !== 'invia') return risposta({ errore: 'Azione non riconosciuta.' }, 400);

    // 3. controlli, prima di qualsiasi invio
    const modo = b.modo === 'inoltra' ? 'inoltra' : 'rispondi';
    const cartella = String(b.cartella || 'INBOX').slice(0, 200);
    const uid = Math.floor(Number(b.uid));
    if (!uid || uid < 1) throw new Rifiuto('Messaggio originale non indicato.');
    const dest = leggiDestinatari(b);
    const oggetto = riga(b.oggetto, 300), testo = String(b.testo || '').slice(0, 20000);
    if (!oggetto) throw new Rifiuto('Scrivi l’oggetto.');
    if (modo === 'rispondi' && !testo.trim()) throw new Rifiuto('Scrivi il testo della risposta.');
    const allegati = leggiAllegati(b.allegati);
    const cita = modo === 'inoltra' || b.cita === true;

    // 4. originale: riferimenti per la conversazione, testo citato, allegati da inoltrare
    const o = await leggiOriginale(cfg, cartella, uid, cita);
    let testoPieno = testo, html = `<div style="font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.5;color:#1a1a1a">${inHtml(testo)}</div>`;
    // deno-lint-ignore no-explicit-any
    const parti: any[] = allegati.slice();
    if (b.sigillo !== false) {
      const img = await caricaSigillo();
      if (img) {
        html += '<br><img src="cid:sigillo@lemmi812" alt="R∴L∴ Adriano Lemmi n. 812 – Oriente di Roma" width="160" height="160" style="display:block;width:160px;height:auto">';
        parti.push({ filename: 'sigillo-loggia.png', content: img, contentType: 'image/png', cid: 'sigillo@lemmi812' });
      }
    }
    const nomiAllegati = allegati.map((x) => ({ nome: x.filename, dimensione: x.content.length }));
    let peso = allegati.reduce((s, x) => s + x.content.length, 0);
    if (o.p) {
      const p = o.p, originali: unknown[] = Array.isArray(b.originali) ? b.originali.map(Number) : [];
      const testoOrig = String(p.text || '') || String(p.html || '').replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
      const corpo = p.html ? corpoCitato(String(p.html)) : `<div style="white-space:pre-wrap">${escHtml(testoOrig)}</div>`;
      if (modo === 'inoltra') {
        const t = [['Da', persona(p.from)], ['Data', dataItaliana(p.date)], ['Oggetto', String(p.subject || '')], ['A', persone(p.to)], ['Cc', persone(p.cc)]].filter((x) => x[1]);
        testoPieno += '\n\n---------- Messaggio inoltrato ----------\n' + t.map((x) => x.join(': ')).join('\n') + '\n\n' + testoOrig;
        html += '<br><div>---------- Messaggio inoltrato ----------<br>' + t.map((x) => `<b>${x[0]}:</b> ${escHtml(x[1])}`).join('<br>') + '</div><br>' + corpo;
      } else {
        const chi = 'Il ' + (dataItaliana(p.date) || 'giorno indicato') + ', ' + persona(p.from) + ' ha scritto:';
        testoPieno += '\n\n' + chi + '\n' + testoOrig.trimEnd().split(/\r?\n/).map((r) => '> ' + r).join('\n');
        html += `<br><div>${escHtml(chi)}</div><blockquote style="margin:0 0 0 .8ex;border-left:2px solid #ccc;padding-left:1ex">${corpo}</blockquote>`;
      }
      // immagini incorporate nel testo citato (cid:) e allegati scelti per l'inoltro
      // deno-lint-ignore no-explicit-any
      (p.attachments || []).forEach((a: any, i: number) => {
        const cid = String(a.contentId || '').replace(/^<|>$/g, '');
        const interno = !!cid && (cid !== 'sigillo@lemmi812' || b.sigillo === false) && /^image\//i.test(a.mimeType || '') && corpo.includes('cid:' + cid);
        const scelto = modo === 'inoltra' && originali.includes(i);
        if (!interno && !scelto) return;
        const content = typeof a.content === 'string' ? Buffer.from(a.content) : Buffer.from(a.content);
        const filename = nomeFile(a.filename || 'allegato-' + (i + 1));
        peso += content.length;
        parti.push({ filename, content, contentType: a.mimeType || 'application/octet-stream', ...(interno ? { cid } : {}) });
        if (scelto && !interno) nomiAllegati.push({ nome: filename, dimensione: content.length });
      });
    }
    if (peso > MAX_ALLEGATI) throw new Rifiuto('Allegati troppo pesanti (' + (peso / 1048576).toFixed(1).replace('.', ',') + ' MB): il massimo è 10 MB in totale.', 413);

    // 5. messaggio completo: lo stesso identico contenuto parte e viene copiato in «Inviata»
    const idInvio = crypto.randomUUID();
    const dominio = (utente.split('@')[1] || 'lemmi.app').toLowerCase();
    const ind = (l: Ind[]) => l.map((x) => (x.nome ? { name: x.nome, address: x.email } : x.email));
    const inviaRicevuta: Record<string, string> = b.ricevuta === true ? { 'Disposition-Notification-To': utente, 'Return-Receipt-To': utente } : {};
    const grezzo: Buffer = await new Promise((ok, ko) => new MailComposer({
      from: { name: nome, address: utente }, to: ind(dest.a), cc: ind(dest.cc), subject: oggetto, text: testoPieno, html, attachments: parti,
      messageId: '<lemmi-' + idInvio + '-1@' + dominio + '>', headers: inviaRicevuta,
      ...(o.riferimenti.length ? { references: o.riferimenti } : {}), ...(modo === 'rispondi' && o.mid ? { inReplyTo: o.mid } : {}),
    }).compile().build((e: Error | null, m: Buffer) => (e ? ko(e) : ok(m))));

    const posta = nodemailer.createTransport({ host: smtpHost, port: smtpPorta, secure: smtpPorta === 465, auth: { user: utente, pass: password }, connectionTimeout: 15000, greetingTimeout: 15000 });
    const esitoInvio = await posta.sendMail({ envelope: { from: utente, to: dest.tutti.map((x) => x.email) }, raw: grezzo });
    const rifiutati = new Set((esitoInvio.rejected || []).map((x: unknown) => String(x).toLowerCase()));

    // 6. da qui il messaggio è partito: i problemi diventano avvisi, mai errori (altrimenti si rischia un doppio invio)
    const avvisi: string[] = [];
    try { avvisi.push(...await dopoInvio(cfg, grezzo, cartella, uid, modo)); } catch (_) { avvisi.push('La copia in «Inviata» non è stata salvata.'); }
    try {
      const { data: fr } = await admin.from('fratelli').select('id,cognome,nome,email,email_2');
      const elenco = dest.tutti.map((x) => {
        const e = x.email.toLowerCase();
        const f = (fr || []).find((y) => [y.email, y.email_2].some((z) => String(z || '').trim().toLowerCase() === e));
        return { id: f ? String(f.id) : null, ...(f ? {} : { esterno: true }), nome: f ? [f.cognome, f.nome].filter(Boolean).join(' ') : (x.nome || x.email), email: x.email, esito: rifiutati.has(e) ? 'non_recapitata' : 'inviata' };
      });
      const meta = u.user.user_metadata || {};
      const { error } = await admin.from('invii_convocazione').insert({ id: idInvio, tornata_id: null, tipo: modo === 'inoltra' ? 'inoltro' : 'risposta', canale: 'email_app',
        destinatari: dest.tutti.length - rifiutati.size, senza_email: 0, non_recapitati: rifiutati.size, elenco, oggetto, testo, allegati: nomiAllegati,
        ricevuta: b.ricevuta === true, inviato_da: u.user.id, inviato_da_nome: String(meta.nome_visualizzato || u.user.email || '') });
      if (error) throw error;
    } catch (e) { console.error('registro risposte: ' + JSON.stringify(e)); avvisi.push('L’invio non è stato scritto nello storico di Comunicazioni.'); }
    return risposta({ ok: true, inviati: dest.tutti.length - rifiutati.size, falliti: [...rifiutati], avvisi });
  } catch (e) {
    if (e instanceof Rifiuto) return risposta({ errore: e.message }, e.stato);
    return risposta({ errore: errorePosta(e) }, 502);
  }
});
