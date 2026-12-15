// Lemmi - funzione "leggi-posta" (Supabase Edge Function), v0.92.0
// Legge la casella di posta della Loggia (posta normale ospitata su Aruba) in SOLA LETTURA, tramite IMAP sicuro
// sulla porta 993. La casella viene aperta in modalità di sola consultazione (EXAMINE): l'app non cancella,
// non sposta e non segna come letto nessun messaggio. Nulla viene salvato nel database.
// La usano amministratore, Venerabile e Segretario. Usa gli stessi segreti della funzione "invia-convocazione":
//   SMTP_USER      indirizzo della casella (nome utente)
//   SMTP_PASSWORD  password della casella
//   IMAP_HOST      (facoltativo) server in arrivo; se manca si ricava da SMTP_HOST (smtps.aruba.it -> imaps.aruba.it)
//   IMAP_PORT      (facoltativo) porta, predefinita 993
// Azioni: "cartelle" (elenco delle cartelle con i non letti), "elenco" (messaggi di una cartella, dal più recente,
//         a pagine, con ricerca per mittente o oggetto), "apri" (un messaggio: testo, HTML ed elenco allegati),
//         "allegato" (il contenuto di un allegato, in base64),
//         "ricevute" (v0.92.0: le ricevute di lettura arrivate da una data, con destinatario, Message-ID originale
//         ed esito, che l'app abbina ai Fratelli con la funzione registra_ricevute del database, script 66).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { ImapFlow } from 'npm:imapflow@2.12.2';
import PostalMime from 'npm:postal-mime@4.2.1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const RUOLI = ['amministratore', 'venerabile', 'segretario'];
const PER_PAGINA = 25;
const MAX_MESSAGGIO = 25 * 1024 * 1024;     // oltre questa dimensione il messaggio non si apre dall'app
const MAX_IMMAGINE_INTERNA = 2 * 1024 * 1024; // immagini incorporate nel testo (cid:) mostrate direttamente
const risposta = (dati: unknown, stato = 200) =>
  new Response(JSON.stringify(dati), { status: stato, headers: { ...CORS, 'Content-Type': 'application/json' } });

type Indirizzo = { name?: string; address?: string };
const indirizzo = (a?: Indirizzo | null) => (a ? { nome: String(a.name || ''), email: String(a.address || '') } : null);
const indirizzi = (l?: Indirizzo[] | null) => (Array.isArray(l) ? l.map(indirizzo).filter(Boolean) : []);

// nella struttura del messaggio: ci sono allegati veri? è una ricevuta di lettura?
// deno-lint-ignore no-explicit-any
function esamina(n: any, r = { allegati: false, ricevuta: false }) {
  if (!n) return r;
  const tipo = String(n.type || '').toLowerCase();
  if (tipo === 'message/disposition-notification' || (tipo === 'multipart/report' && /disposition-notification/i.test(String(n.parameters?.['report-type'] || '')))) r.ricevuta = true;
  if (String(n.disposition || '').toLowerCase() === 'attachment' || (n.dispositionParameters && n.dispositionParameters.filename)) r.allegati = true;
  (n.childNodes || []).forEach((c: unknown) => esamina(c, r));
  return r;
}

// campi della parte message/disposition-notification (RFC 8098)
const MAX_RICEVUTE = 300;
function leggiRicevuta(t: string) {
  const campo = (nome: string) => {
    const m = t.match(new RegExp('^' + nome + ':[ \\t]*([^\\r\\n]*(?:\\r?\\n[ \\t]+[^\\r\\n]*)*)', 'im'));
    return m ? m[1].replace(/\r?\n[ \t]+/g, ' ').trim() : '';
  };
  const mid = (campo('Original-Message-ID').match(/<[^>]+>/) || [''])[0];
  const fin = campo('Final-Recipient') || campo('Original-Recipient');
  const dest = ((fin.split(';')[1] || fin).trim().match(/[^\s<>]+@[^\s<>]+/) || [''])[0];
  const disp = campo('Disposition').toLowerCase();
  const esito = (disp.match(/(displayed|deleted|dispatched|processed|denied|failed)/) || [''])[0];
  return { original_mid: mid, destinatario: dest, esito };
}

function erroreCasella(e: unknown): string {
  // deno-lint-ignore no-explicit-any
  const x = e as any;
  const m = [x?.message, x?.responseText, x?.code].filter(Boolean).join(' ');
  if (x?.authenticationFailed || /auth|login|credentials|NO \[AUTH/i.test(m)) return 'La casella ha rifiutato l’accesso: controlla indirizzo e password nei segreti di Supabase.';
  if (/ENOTFOUND|getaddrinfo|dns/i.test(m)) return 'Server della posta in arrivo non trovato: controlla IMAP_HOST nei segreti di Supabase.';
  if (/timeout|ETIMEDOUT|ECONNREFUSED|ECONNRESET|connect/i.test(m)) return 'Il server della posta in arrivo non risponde: controlla IMAP_HOST e IMAP_PORT (deve essere 993).';
  if (x?.mailboxMissing) return 'Cartella non trovata nella casella.';
  return 'Errore della casella di posta: ' + (m || 'sconosciuto');
}

// deno-lint-ignore no-explicit-any
async function consulta(cfg: { host: string; porta: number; utente: string; password: string }, lavoro: (c: ImapFlow) => Promise<any>) {
  const c = new ImapFlow({
    host: cfg.host, port: cfg.porta, secure: cfg.porta === 993,
    auth: { user: cfg.utente, pass: cfg.password },
    logger: false, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 60000,
  });
  c.on('error', () => { /* gestito dal chiamante */ });
  await c.connect();
  try { return await lavoro(c); }
  finally { try { await c.logout(); } catch (_) { c.close(); } }
}

// apre la cartella in sola lettura ed esegue il lavoro
// deno-lint-ignore no-explicit-any
async function inCartella(c: ImapFlow, cartella: string, lavoro: () => Promise<any>) {
  const lock = await c.getMailboxLock(cartella, { readOnly: true });
  try { return await lavoro(); } finally { lock.release(); }
}

async function scaricaMessaggio(c: ImapFlow, uid: number) {
  const m = await c.fetchOne(String(uid), { uid: true, size: true, flags: true, source: true }, { uid: true });
  if (!m || !m.source) return null;
  if ((m.size || m.source.length) > MAX_MESSAGGIO) return { troppoGrande: true, size: m.size || m.source.length };
  const p = await PostalMime.parse(m.source, { attachmentEncoding: 'base64' });
  return { m, p };
}

export async function gestisci(azione: string, b: Record<string, unknown>, cfg: { host: string; porta: number; utente: string; password: string }) {
  const cartella = String(b.cartella || 'INBOX').slice(0, 200);

  if (azione === 'verifica') return consulta(cfg, async () => ({ ok: true, casella: cfg.utente }));

  if (azione === 'cartelle') {
    return consulta(cfg, async (c) => {
      const l = await c.list({ statusQuery: { messages: true, unseen: true } });
      const cartelle = l.filter((x) => !(x.flags && x.flags.has('\\Noselect'))).map((x) => ({
        percorso: x.path, nome: x.name, speciale: x.specialUse || (x.path.toUpperCase() === 'INBOX' ? '\\Inbox' : ''),
        totale: x.status?.messages ?? null, non_letti: x.status?.unseen ?? null,
      }));
      return { casella: cfg.utente, cartelle };
    });
  }

  if (azione === 'elenco') {
    const pagina = Math.max(1, Math.floor(Number(b.pagina) || 1));
    const per = Math.min(100, Math.max(5, Math.floor(Number(b.per_pagina) || PER_PAGINA)));
    const cerca = String(b.cerca || '').trim().slice(0, 100);
    const soloNonLetti = b.non_letti === true;
    return consulta(cfg, (c) => inCartella(c, cartella, async () => {
      // deno-lint-ignore no-explicit-any
      const q: any = cerca ? { or: [{ from: cerca }, { subject: cerca }] } : { all: true };
      if (soloNonLetti) q.seen = false;
      const uids = ((await c.search(q, { uid: true })) || []).slice().sort((x, y) => y - x);
      const totale = uids.length;
      const scelti = uids.slice((pagina - 1) * per, pagina * per);
      // deno-lint-ignore no-explicit-any
      const messaggi: any[] = [];
      if (scelti.length) {
        for await (const m of c.fetch(scelti.join(','), { uid: true, envelope: true, flags: true, bodyStructure: true, size: true, internalDate: true }, { uid: true })) {
          const s = esamina(m.bodyStructure);
          const e = m.envelope || {};
          messaggi.push({
            uid: m.uid, oggetto: e.subject || '', data: (e.date || m.internalDate || null),
            da: indirizzo(e.from && e.from[0]), a: indirizzi(e.to),
            letto: !!(m.flags && m.flags.has('\\Seen')), risposto: !!(m.flags && m.flags.has('\\Answered')),
            allegati: s.allegati, ricevuta: s.ricevuta, dimensione: m.size || 0,
          });
        }
        messaggi.sort((x, y) => y.uid - x.uid);
      }
      return { casella: cfg.utente, cartella, totale, pagina, per_pagina: per, pagine: Math.max(1, Math.ceil(totale / per)), messaggi };
    }));
  }

  if (azione === 'ricevute') {
    // da quando cercare: al massimo 180 giorni indietro, predefinito 60
    const min = Date.now() - 180 * 86400000;
    let dal = new Date(String(b.dal || ''));
    if (isNaN(dal.getTime())) dal = new Date(Date.now() - 60 * 86400000);
    if (dal.getTime() < min) dal = new Date(min);
    return consulta(cfg, (c) => inCartella(c, 'INBOX', async () => {
      const uids = ((await c.search({ since: dal }, { uid: true })) || []).slice().sort((x, y) => y - x);
      const candidati: number[] = [];
      for (let i = 0; i < uids.length && candidati.length < MAX_RICEVUTE; i += 200) {
        const blocco = uids.slice(i, i + 200);
        for await (const m of c.fetch(blocco.join(','), { uid: true, bodyStructure: true }, { uid: true })) {
          if (esamina(m.bodyStructure).ricevuta && candidati.length < MAX_RICEVUTE) candidati.push(m.uid);
        }
      }
      // deno-lint-ignore no-explicit-any
      const ricevute: any[] = [];
      for (const uid of candidati) {
        const m = await c.fetchOne(String(uid), { uid: true, envelope: true, internalDate: true, source: true }, { uid: true });
        if (!m || !m.source) continue;
        let grezzo = new TextDecoder('latin1').decode(m.source);
        let rr = leggiRicevuta(grezzo);
        if (!rr.original_mid && !rr.destinatario) {
          // la parte della ricevuta può essere codificata: si legge dal messaggio analizzato
          try {
            const p = await PostalMime.parse(m.source, { attachmentEncoding: 'base64' });
            const parte = (p.attachments || []).find((a) => /disposition-notification/i.test(a.mimeType || ''));
            if (parte) { grezzo = atob(String(parte.content || '')); rr = leggiRicevuta(grezzo); }
          } catch (_) { /* si usa quello che c'è */ }
        }
        const e = m.envelope || {};
        ricevute.push({ uid: m.uid, oggetto: e.subject || '', data: e.date || m.internalDate || null,
          da: (e.from && e.from[0] && e.from[0].address) || '', ...rr });
      }
      return { casella: cfg.utente, dal: dal.toISOString(), ricevute };
    }));
  }

  if (azione === 'apri' || azione === 'allegato') {
    const uid = Math.floor(Number(b.uid));
    if (!uid || uid < 1) return { errore: 'Messaggio non indicato.', stato: 400 };
    return consulta(cfg, (c) => inCartella(c, cartella, async () => {
      const r = await scaricaMessaggio(c, uid);
      if (!r) return { errore: 'Messaggio non trovato: forse è stato spostato o cancellato dalla casella.', stato: 404 };
      if ('troppoGrande' in r) return { errore: 'Il messaggio è troppo grande per essere aperto dall’app (' + Math.round(Number(r.size) / 1048576) + ' MB): aprilo dalla webmail di Aruba.', stato: 413 };
      const { m, p } = r;
      const allegati = (p.attachments || []);

      if (azione === 'allegato') {
        const i = Math.floor(Number(b.indice));
        const a = allegati[i];
        if (!a) return { errore: 'Allegato non trovato.', stato: 404 };
        return { nome: a.filename || ('allegato-' + (i + 1)), tipo: a.mimeType || 'application/octet-stream', base64: String(a.content || '') };
      }

      // immagini incorporate nel testo (cid:): sostituite con il loro contenuto, così si vedono senza scaricarle
      let html = p.html || '';
      const interne = new Set<number>();
      if (html) {
        allegati.forEach((a, i) => {
          const id = String(a.contentId || '').replace(/^<|>$/g, '');
          const peso = Math.floor(String(a.content || '').length * 3 / 4);
          if (!id || !/^image\//i.test(a.mimeType || '') || peso > MAX_IMMAGINE_INTERNA) return;
          const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp('cid:' + esc, 'gi');
          if (re.test(html)) { html = html.replace(re, 'data:' + a.mimeType + ';base64,' + a.content); interne.add(i); }
        });
      }
      const s = esamina(m.bodyStructure);
      return {
        uid: m.uid, cartella, oggetto: p.subject || '', data: p.date || null,
        da: indirizzo(p.from as Indirizzo), a: indirizzi(p.to as Indirizzo[]), cc: indirizzi(p.cc as Indirizzo[]),
        rispondi_a: indirizzi(p.replyTo as Indirizzo[]),
        letto: !!(m.flags && m.flags.has('\\Seen')), ricevuta: s.ricevuta || allegati.some((a) => /disposition-notification/i.test(a.mimeType || '')),
        testo: (p.text || '').slice(0, 500000), html: html.slice(0, 3000000),
        allegati: allegati.map((a, i) => ({ indice: i, nome: a.filename || ('allegato-' + (i + 1)), tipo: a.mimeType || '', dimensione: Math.floor(String(a.content || '').length * 3 / 4), interno: interne.has(i) }))
          .filter((a) => !a.interno),
        dimensione: m.size || 0,
      };
    }));
  }

  return { errore: 'Azione non riconosciuta.', stato: 400 };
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
    if (!RUOLI.includes(String(ruolo))) return risposta({ errore: 'Solo amministratore, Venerabile e Segretario possono leggere la posta della Loggia.' }, 403);

    // 2. casella della Loggia (stessi segreti dell'invio)
    const utente = (Deno.env.get('SMTP_USER') || '').trim();
    const password = Deno.env.get('SMTP_PASSWORD') || '';
    const smtp = (Deno.env.get('SMTP_HOST') || 'smtps.aruba.it').trim();
    const host = (Deno.env.get('IMAP_HOST') || (/^smtps?\./i.test(smtp) ? smtp.replace(/^smtps?\./i, 'imaps.') : 'imaps.aruba.it')).trim();
    const porta = Number(Deno.env.get('IMAP_PORT') || 993);
    if (!utente || !password) return risposta({ configurata: false, errore: 'La casella della Loggia non è ancora configurata: manca ' + (!utente ? 'SMTP_USER' : 'SMTP_PASSWORD') + ' nei segreti di Supabase.' }, 400);

    const b = await req.json().catch(() => ({}));
    try {
      const r = await gestisci(String(b.azione || ''), b, { host, porta, utente, password });
      if (r && r.errore) return risposta({ errore: r.errore }, r.stato || 400);
      return risposta({ ok: true, ...r });
    } catch (e) {
      return risposta({ errore: erroreCasella(e) }, 502);
    }
  } catch (e) {
    return risposta({ errore: 'Errore imprevisto: ' + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
