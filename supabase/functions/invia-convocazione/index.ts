// Lemmi - funzione "invia-convocazione" (Supabase Edge Function), aggiornamento 62
// Invia la convocazione di una tornata a tutti i Fratelli attivi dalla casella di posta della Loggia
// (posta normale ospitata su Aruba), tramite SMTP sicuro sulla porta 465.
// La usano amministratore, Venerabile e Segretario. Password e dati della casella restano nei segreti
// di Supabase (Edge Functions > Secrets) e non arrivano mai nel sito:
//   SMTP_PASSWORD  password della casella (obbligatoria, la inserisce l'amministratore)
//   SMTP_USER      indirizzo della casella, usato anche come mittente
//   SMTP_HOST      server in uscita (predefinito smtps.aruba.it)
//   SMTP_PORT      porta (predefinita 465; le porte 25 e 587 sono bloccate da Supabase)
//   SMTP_NOME      nome del mittente che vedono i Fratelli
//   SIGILLO_URL    (facoltativo) immagine in fondo all'e-mail; predefinita: icons/sigillo-loggia.png del repository
// Azioni: "verifica" (prova l'accesso alla casella, non invia nulla), "prova" (invia solo a chi la usa),
//         "invia" (ai Fratelli attivi scelti nell'app, o a tutti; in copia nascosta, a gruppi; registra l'invio
//         con l'elenco dei Fratelli raggiunti: colonna "elenco", script 63). Con "comunicazione": true si invia
//         senza tornata (pagina Comunicazioni); con "ricevuta": true si chiede la ricevuta di lettura (script 64).
// v0.92.0: ogni e-mail ha un Message-ID con l'identificativo dell'invio (lemmi-<id>-n@dominio), riportato dalle
//          ricevute di lettura, che così si abbinano al registro (funzione leggi-posta, azione "ricevute", script 66).
// v0.94.0: le comunicazioni possono andare anche ad altri destinatari, non Fratelli ("esterni": [{nome, email}]):
//          un'e-mail separata per ciascuno, così nessuno vede gli indirizzi degli altri; nel registro hanno "esterno": true.
// v0.95.0: allegati nelle comunicazioni ("allegati": [{nome, tipo, base64}], al massimo 5 MB in totale); nel registro
//          restano solo i nomi dei file (colonna "allegati", script 68).
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';
import MailComposer from 'npm:nodemailer@6.9.16/lib/mail-composer/index.js';
import { Buffer } from 'node:buffer';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const RUOLI = ['amministratore', 'venerabile', 'segretario'];
const GRUPPO = 10;   // destinatari in copia nascosta per ogni e-mail (prudenza verso i limiti di Aruba)
const risposta = (dati: unknown, stato = 200) =>
  new Response(JSON.stringify(dati), { status: stato, headers: { ...CORS, 'Content-Type': 'application/json' } });
const emailValida = (e: string) => /^[^\s@,;<>()"]+@[^\s@.][^\s@]*\.[A-Za-z]{2,}$/.test(e) && !/\.\./.test(e.split('@')[1] || '');
const MAX_ESTERNI = 20;   // altri destinatari per ogni comunicazione
const MAX_ALLEGATI = 5 * 1024 * 1024;          // peso totale degli allegati di una comunicazione
const MAX_TRAFFICO = 80 * 1024 * 1024;         // allegati x numero di e-mail: oltre, la funzione rischia di fermarsi a metà
const nomeFile = (x: unknown) => String(x ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 180).replace(/[\\/:*?"<>|]/g, '_') || 'allegato';
type File_ = { filename: string; contentType: string; content: Buffer };
function leggiAllegati(l: unknown): File_[] {
  return (Array.isArray(l) ? l : []).slice(0, 50).map((x) => ({ filename: nomeFile(x?.nome),
    contentType: /^[\w.+-]+\/[\w.+-]+$/.test(String(x?.tipo || '')) ? String(x.tipo) : 'application/octet-stream',
    content: Buffer.from(String(x?.base64 || ''), 'base64') }));
}
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

// sigillo della Loggia in fondo all'e-mail (immagine incorporata, non un link esterno da sbloccare)
const SIGILLO_URL = Deno.env.get('SIGILLO_URL') || 'https://raw.githubusercontent.com/Vale196709/Lemmi/main/icons/sigillo-loggia.png';
let sigillo: Buffer | null = null;
async function caricaSigillo(): Promise<Buffer | null> {
  if (sigillo) return sigillo;
  try {
    const r = await fetch(SIGILLO_URL);
    if (r.ok) sigillo = Buffer.from(await r.arrayBuffer());
  } catch (_) { /* senza immagine */ }
  return sigillo;
}
const escHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// testo semplice -> HTML: a capo, link cliccabili, sigillo in fondo
async function messaggio(oggetto: string, testo: string) {
  const img = await caricaSigillo();
  const corpo = escHtml(testo).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>');
  const html = `<div style="font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.5;color:#1a1a1a">${corpo}`
    + (img ? '<br><br><img src="cid:sigillo@lemmi812" alt="R∴L∴ Adriano Lemmi n. 812 – Oriente di Roma" width="160" height="160" style="display:block;width:160px;height:auto">' : '') + '</div>';
  return { subject: oggetto, text: testo, html, attachments: img ? [{ filename: 'sigillo-loggia.png', content: img, contentType: 'image/png', cid: 'sigillo@lemmi812' }] : [] };
}

function errorePosta(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/auth|535|credentials|login/i.test(m)) return 'La casella ha rifiutato l’accesso: controlla indirizzo e password nei segreti di Supabase.';
  if (/ENOTFOUND|getaddrinfo|dns/i.test(m)) return 'Server di posta non trovato: controlla SMTP_HOST.';
  if (/timeout|ETIMEDOUT|ECONNREFUSED|connect/i.test(m)) return 'Il server di posta non risponde: controlla SMTP_HOST e SMTP_PORT (deve essere 465).';
  return 'Errore del server di posta: ' + m;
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
    if (!RUOLI.includes(String(ruolo))) return risposta({ errore: 'Solo amministratore, Venerabile e Segretario possono inviare le convocazioni.' }, 403);

    // 2. casella della Loggia
    const utente = (Deno.env.get('SMTP_USER') || '').trim();
    const password = Deno.env.get('SMTP_PASSWORD') || '';
    const host = (Deno.env.get('SMTP_HOST') || 'smtps.aruba.it').trim();
    const porta = Number(Deno.env.get('SMTP_PORT') || 465);
    const nome = (Deno.env.get('SMTP_NOME') || 'Segreteria della Loggia').trim();
    if (!utente || !password) return risposta({ configurata: false, errore: 'La casella della Loggia non è ancora configurata: manca ' + (!utente ? 'SMTP_USER' : 'SMTP_PASSWORD') + ' nei segreti di Supabase.' }, 400);
    if (porta === 25 || porta === 587) return risposta({ errore: 'Supabase blocca le porte 25 e 587: usa la porta 465.' }, 400);
    const posta = nodemailer.createTransport({ host, port: porta, secure: porta === 465, auth: { user: utente, pass: password }, connectionTimeout: 15000, greetingTimeout: 15000 });
    const mittente = { name: nome, address: utente };

    const b = await req.json().catch(() => ({}));
    const azione = String(b.azione || '');

    if (azione === 'verifica') {
      try { await posta.verify(); } catch (e) { return risposta({ configurata: true, ok: false, errore: errorePosta(e) }); }
      return risposta({ configurata: true, ok: true, mittente: utente });
    }

    const oggetto = String(b.oggetto || '').trim().slice(0, 300);
    const testo = String(b.testo || '').slice(0, 20000);
    if (!oggetto || !testo.trim()) return risposta({ errore: 'Oggetto e testo sono obbligatori.' }, 400);

    // allegati: solo per le comunicazioni (e la loro prova)
    const allegati = b.comunicazione === true ? leggiAllegati(b.allegati) : [];
    const vuoto = allegati.find((x) => !x.content.length);
    if (vuoto) return risposta({ errore: 'Il file «' + vuoto.filename + '» è vuoto o non è stato letto: toglilo e riprova.' }, 400);
    const pesoAllegati = allegati.reduce((s, x) => s + x.content.length, 0);
    if (pesoAllegati > MAX_ALLEGATI) return risposta({ errore: 'Allegati troppo pesanti: il massimo è 5 MB in totale.' }, 413);

    if (azione === 'prova') {
      const a = (u.user.email || '').trim();
      if (!emailValida(a)) return risposta({ errore: 'Il tuo utente non ha un’e-mail valida a cui mandare la prova.' }, 400);
      const prova: Record<string, unknown> = await messaggio('[PROVA] ' + oggetto, testo);
      if (b.ricevuta === true) prova.headers = { 'Disposition-Notification-To': utente, 'Return-Receipt-To': utente };
      prova.attachments = [...allegati, ...(prova.attachments as unknown[])];
      try { await posta.sendMail({ from: mittente, to: a, ...prova }); }
      catch (e) { return risposta({ errore: errorePosta(e) }, 502); }
      return risposta({ ok: true, a });
    }

    if (azione !== 'invia') return risposta({ errore: 'Azione non riconosciuta.' }, 400);
    // convocazione di una tornata, oppure comunicazione libera (pagina Comunicazioni, script 64)
    const comunicazione = b.comunicazione === true;
    let t: { id: string; stato: string } | null = null;
    if (!comunicazione) {
      const { data } = await admin.from('tornate').select('id,stato').eq('id', String(b.tornata_id || '')).maybeSingle();
      if (!data) return risposta({ errore: 'Tornata non trovata.' }, 404);
      t = data;
    }
    const ricevuta = b.ricevuta === true;

    // 3. destinatari: Fratelli attivi, prima e-mail o (se manca o è sbagliata) la seconda; nessun doppione
    // se l'app manda l'elenco dei Fratelli scelti, si invia solo a loro (sempre e solo tra i Fratelli attivi)
    const scelti: Set<string> | null = Array.isArray(b.fratelli) ? new Set(b.fratelli.map(String)) : null;
    // altri destinatari: solo per le comunicazioni, mai per le convocazioni
    const esterni: { nome: string; email: string }[] = [];
    if (comunicazione && Array.isArray(b.esterni)) {
      for (const x of b.esterni) {
        const email = String(x?.email || '').trim();
        if (!emailValida(email)) return risposta({ errore: 'Indirizzo non valido tra gli altri destinatari: ' + email.slice(0, 100) }, 400);
        if (!esterni.some((y) => y.email.toLowerCase() === email.toLowerCase())) esterni.push({ nome: String(x?.nome || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120), email });
      }
      if (esterni.length > MAX_ESTERNI) return risposta({ errore: 'Al massimo ' + MAX_ESTERNI + ' altri destinatari per ogni comunicazione.' }, 400);
    }
    if (scelti && !scelti.size && !esterni.length) return risposta({ errore: 'Nessun destinatario scelto.' }, 400);
    const { data: fr, error: eF } = await admin.from('fratelli').select('id,cognome,nome,email,email_2').eq('stato', 'attivo').order('cognome').order('nome');
    if (eF) return risposta({ errore: 'Elenco dei Fratelli non letto: ' + eF.message }, 500);
    const visti = new Set<string>(); const dest: string[] = []; let senza = 0;
    const elenco: { id: string | null; esterno?: boolean; nome: string; email: string; esito: string }[] = [];
    for (const f of fr || []) {
      if (scelti && !scelti.has(String(f.id))) continue;
      const e1 = String(f.email || '').trim(), e2 = String(f.email_2 || '').trim();
      const e = emailValida(e1) ? e1 : emailValida(e2) ? e2 : '';
      if (!e) { senza++; continue; }
      if (!visti.has(e.toLowerCase())) { visti.add(e.toLowerCase()); dest.push(e); }
      elenco.push({ id: String(f.id), nome: [f.cognome, f.nome].filter(Boolean).join(' '), email: e, esito: 'inviata' });
    }
    // chi è già tra i Fratelli scelti non riceve due volte la stessa e-mail
    const altri = esterni.filter((x) => !visti.has(x.email.toLowerCase()));
    altri.forEach((x) => elenco.push({ id: null, esterno: true, nome: x.nome || x.email, email: x.email, esito: 'inviata' }));
    if (!dest.length && !altri.length) return risposta({ errore: scelti ? 'Nessuno dei Fratelli scelti ha un’e-mail valida.' : 'Nessun Fratello attivo con un’e-mail valida.' }, 400);

    // 4. invio a gruppi: la casella stessa come destinatario principale, i Fratelli in copia nascosta
    const msg: Record<string, unknown> = await messaggio(oggetto, testo);
    // ricevuta di lettura classica: la chiede il programma di posta del Fratello, la risposta torna alla casella della Loggia
    if (ricevuta) msg.headers = { 'Disposition-Notification-To': utente, 'Return-Receipt-To': utente };
    // identificativo dell'invio nel Message-ID: le ricevute di lettura lo riportano e si abbinano al registro (script 66)
    const idInvio = crypto.randomUUID();
    const dominio = (utente.split('@')[1] || 'lemmi.app').toLowerCase();
    // con allegati il messaggio si prepara una volta sola e per ogni e-mail cambiano solo destinatario e identificativo
    let testa = '', corpo: Buffer | null = null;
    const SEGNA_A = 'segnaposto@lemmi.invalid', SEGNA_ID = '<lemmi-segnaposto@lemmi.invalid>';
    if (allegati.length) {
      const nInvii = Math.ceil(dest.length / GRUPPO) + altri.length;
      if (pesoAllegati * nInvii > MAX_TRAFFICO) return risposta({ errore: 'Allegati troppo pesanti per così tanti destinatari: riducili oppure dividi l’invio in due.' }, 413);
      const intero: Buffer = await new Promise((ok, ko) => new MailComposer({ from: mittente, to: SEGNA_A, messageId: SEGNA_ID, ...msg, attachments: [...allegati, ...(msg.attachments as unknown[])] })
        .compile().build((e: Error | null, m: Buffer) => (e ? ko(e) : ok(m))));
      const fine = intero.indexOf('\r\n\r\n');
      testa = intero.subarray(0, fine).toString('latin1'); corpo = intero.subarray(fine);
      if (!testa.includes(SEGNA_A) || !testa.includes(SEGNA_ID)) return risposta({ errore: 'Messaggio con allegati non preparato: nessuna e-mail inviata.' }, 500);
    }
    const spedisci = (a: string | { name: string; address: string }, bcc: string[], messageId: string) => {
      if (!corpo) return posta.sendMail({ from: mittente, to: a, ...(bcc.length ? { bcc } : {}), messageId, ...msg });
      const ind = typeof a === 'string' ? a : a.address;
      const raw = Buffer.concat([Buffer.from(testa.replace(SEGNA_A, () => ind).replace(SEGNA_ID, () => messageId), 'latin1'), corpo]);
      return posta.sendMail({ envelope: { from: utente, to: [ind, ...bcc] }, raw });
    };
    let inviati = 0; const falliti: string[] = []; let ultimoErrore = '';
    for (let i = 0; i < dest.length; i += GRUPPO) {
      const gruppo = dest.slice(i, i + GRUPPO);
      const messageId = '<lemmi-' + idInvio + '-' + (i / GRUPPO + 1) + '@' + dominio + '>';
      try { await spedisci(utente, gruppo, messageId); inviati += gruppo.length; }
      catch (e) { falliti.push(...gruppo); ultimoErrore = errorePosta(e); if (inviati === 0) break; }
      if (i + GRUPPO < dest.length) await pausa(1500);
    }
    // altri destinatari: un'e-mail ciascuno, indirizzata direttamente a lui
    const gruppi = Math.ceil(dest.length / GRUPPO);
    for (let i = 0; i < altri.length; i++) {
      if (dest.length && !inviati) break;   // la casella non sta inviando: inutile insistere
      if (i || dest.length) await pausa(1000);
      const x = altri[i];
      const messageId = '<lemmi-' + idInvio + '-' + (gruppi + i + 1) + '@' + dominio + '>';
      try { await spedisci(x.nome ? { name: x.nome, address: x.email } : x.email, [], messageId); inviati++; }
      catch (e) { falliti.push(x.email); ultimoErrore = errorePosta(e); }
    }
    if (!inviati) return risposta({ errore: ultimoErrore || 'Invio non riuscito.' }, 502);

    // 5. registro (con l'elenco dei Fratelli e l'esito di ciascuno) e stato della tornata
    const nonRecapitati = new Set(falliti.map((x) => x.toLowerCase()));
    elenco.forEach((x) => { if (nonRecapitati.has(x.email.toLowerCase())) x.esito = 'non_recapitata'; });
    const meta = u.user.user_metadata || {};
    const riga = { id: idInvio, tornata_id: t ? t.id : null, tipo: comunicazione ? 'comunicazione' : 'convocazione', canale: 'email_app', destinatari: inviati, senza_email: senza,
      non_recapitati: falliti.length, elenco, oggetto, testo, ricevuta, ...(allegati.length ? { allegati: allegati.map((x) => ({ nome: x.filename, dimensione: x.content.length })) } : {}), inviato_da: u.user.id, inviato_da_nome: String(meta.nome_visualizzato || u.user.email || '') };
    const { error: eReg } = await admin.from('invii_convocazione').insert(riga);
    if (eReg && comunicazione) console.error('registro comunicazioni: ' + eReg.message);
    if (eReg && !comunicazione) {   // script 64 non ancora eseguito: si registra almeno la convocazione
      const { tipo: _t, testo: _x, ricevuta: _r, ...base } = riga;
      await admin.from('invii_convocazione').insert(base);
    }
    if (t && b.convocata && t.stato === 'programmata') await admin.from('tornate').update({ stato: 'convocata' }).eq('id', t.id);
    return risposta({ ok: true, inviati, senza_email: senza, falliti, errore: falliti.length ? ultimoErrore : undefined });
  } catch (e) {
    return risposta({ errore: 'Errore imprevisto: ' + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
