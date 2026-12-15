-- Lemmi - aggiornamento 66 (v0.92.0): manutenzione automatica e ricevute di lettura
-- 1) Pulizia dei registri tecnici dopo 12 mesi, come scritto nella liberatoria: ogni notte (alle 3:15) si cancellano
--    le righe più vecchie di 12 mesi di registro_attivita, cronologia_modifiche e del registro accessi di Supabase.
--    Non si tocca nient'altro (anagrafiche, verbali, Libro Matricola, tavole, tesoreria restano).
-- 2) «Segnale di vita» da GitHub: un'azione automatica del repository chiama segnale_vita() ogni 3 giorni, così il
--    progetto gratuito di Supabase non viene sospeso per inattività (per esempio durante la pausa estiva).
-- 3) Copia fuori da Supabase: quando l'amministratore scarica un backup si registra qui (chi, quando, che tipo),
--    così il promemoria vale per tutti i dispositivi e compare nel Cruscotto se l'ultima copia ha più di 30 giorni.
-- 4) Ricevute di lettura abbinate ai Fratelli: tabella ricevute_lettura e funzione registra_ricevute, alimentata
--    dalla casella della Loggia (funzione leggi-posta, azione «ricevute»).
-- Da eseguire una volta in Supabase > SQL Editor (progetto Lemmi812). Si può rieseguire senza danni.

-- ---------- stato della manutenzione (una riga per voce) ----------
create table if not exists public.stato_manutenzione (
  chiave text primary key,
  quando timestamptz not null default now(),
  dettaglio jsonb not null default '{}'::jsonb
);
alter table public.stato_manutenzione enable row level security;
drop policy if exists stato_manutenzione_lettura on public.stato_manutenzione;
create policy stato_manutenzione_lettura on public.stato_manutenzione for select to authenticated
  using (coalesce(public.ruolo_corrente()::text, '') = 'amministratore');
revoke insert, update, delete on public.stato_manutenzione from anon, authenticated;
grant select on public.stato_manutenzione to authenticated;

-- ---------- 1) pulizia dei registri oltre 12 mesi ----------
create or replace function public.pulisci_registri()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_limite timestamptz := now() - interval '12 months';
  n1 bigint := 0; n2 bigint := 0; n3 bigint := 0;
  v jsonb;
begin
  delete from public.registro_attivita where quando < v_limite;
  get diagnostics n1 = row_count;
  delete from public.cronologia_modifiche where quando < v_limite;
  get diagnostics n2 = row_count;
  begin
    delete from auth.audit_log_entries where created_at < v_limite;
    get diagnostics n3 = row_count;
  exception when others then n3 := 0;   -- se il registro di Supabase non è accessibile si va avanti
  end;
  v := jsonb_build_object('registro_attivita', n1, 'cronologia_modifiche', n2, 'accessi_supabase', n3, 'prima_del', v_limite);
  insert into public.stato_manutenzione (chiave, quando, dettaglio) values ('pulizia_registri', now(), v)
    on conflict (chiave) do update set quando = excluded.quando, dettaglio = excluded.dettaglio;
  return v;
end $$;
revoke all on function public.pulisci_registri() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'lemmi-pulizia-registri';
    perform cron.schedule('lemmi-pulizia-registri', '15 3 * * *', $c$select public.pulisci_registri()$c$);
  end if;
end $$;

-- ---------- 2) segnale di vita da GitHub ----------
create or replace function public.segnale_vita()
returns text language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.stato_manutenzione (chiave, quando, dettaglio) values ('segnale_github', now(), '{}'::jsonb)
    on conflict (chiave) do update set quando = excluded.quando;
  return 'ok';
end $$;
revoke all on function public.segnale_vita() from public;
grant execute on function public.segnale_vita() to anon, authenticated;

-- ---------- 3) copie scaricate fuori da Supabase ----------
create or replace function public.registra_copia_esterna(p_tipo text, p_byte bigint default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_nome text;
begin
  if coalesce(public.ruolo_corrente()::text, '') <> 'amministratore' then
    raise exception 'Solo l''amministratore registra le copie di sicurezza';
  end if;
  select coalesce(nome_visualizzato, '') into v_nome from public.profili where user_id = auth.uid();
  insert into public.stato_manutenzione (chiave, quando, dettaglio)
    values ('copia_esterna', now(), jsonb_build_object('tipo', left(coalesce(p_tipo, ''), 40), 'byte', p_byte, 'da', v_nome, 'utente', auth.uid()))
    on conflict (chiave) do update set quando = excluded.quando, dettaglio = excluded.dettaglio;
  insert into public.stato_manutenzione (chiave, quando, dettaglio)
    values ('copia_esterna_' || left(coalesce(p_tipo, 'altro'), 40), now(), jsonb_build_object('byte', p_byte, 'da', v_nome))
    on conflict (chiave) do update set quando = excluded.quando, dettaglio = excluded.dettaglio;
end $$;
revoke all on function public.registra_copia_esterna(text, bigint) from public, anon;
grant execute on function public.registra_copia_esterna(text, bigint) to authenticated;

-- ---------- 4) ricevute di lettura ----------
create table if not exists public.ricevute_lettura (
  id bigint generated always as identity primary key,
  invio_id uuid not null references public.invii_convocazione(id) on delete cascade,
  fratello_id uuid,
  email text not null,
  letta_il timestamptz,
  registrata_il timestamptz not null default now(),
  constraint ricevute_lettura_unica unique (invio_id, email)
);
create index if not exists ricevute_lettura_invio on public.ricevute_lettura (invio_id);
alter table public.ricevute_lettura enable row level security;
drop policy if exists ricevute_lettura_lettura on public.ricevute_lettura;
create policy ricevute_lettura_lettura on public.ricevute_lettura for select to authenticated
  using (coalesce(public.ruolo_corrente()::text, '') in ('amministratore', 'venerabile', 'segretario'));
revoke insert, update, delete on public.ricevute_lettura from anon, authenticated;
grant select on public.ricevute_lettura to authenticated;

-- p: elenco di ricevute lette dalla casella: [{ da, destinatario, original_mid, oggetto, data, esito }]
-- Abbinamento: prima con l'identificativo del messaggio inviato dall'app (lemmi-<id invio>-...), altrimenti con
-- l'oggetto della ricevuta che contiene quello dell'invio, tra gli invii con ricevuta degli ultimi 90 giorni.
create or replace function public.registra_ricevute(p jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r jsonb; v_invio uuid; v_mid text; v_data timestamptz; e1 text; e2 text;
  v_fr text; v_em text; n integer; tot integer := 0;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'venerabile', 'segretario') then
    raise exception 'Operazione riservata ad amministratore, Venerabile e Segretario';
  end if;
  if p is null or jsonb_typeof(p) <> 'array' then return 0; end if;
  for r in select x from jsonb_array_elements(p) as t(x) limit 1000 loop
    if lower(coalesce(r->>'esito', '')) in ('deleted', 'denied', 'failed') then continue; end if;
    e1 := lower(trim(coalesce(r->>'destinatario', '')));
    e2 := lower(trim(coalesce(r->>'da', '')));
    begin v_data := (r->>'data')::timestamptz; exception when others then v_data := now(); end;
    v_data := coalesce(v_data, now());
    v_invio := null;
    v_mid := substring(coalesce(r->>'original_mid', '') from 'lemmi-([0-9a-fA-F-]{36})-');
    if v_mid is not null then
      select id into v_invio from public.invii_convocazione where id = v_mid::uuid;
    end if;
    if v_invio is null then
      select i.id into v_invio from public.invii_convocazione i
       where i.ricevuta and i.canale = 'email_app'
         and i.inviato_il <= v_data + interval '1 hour' and i.inviato_il >= v_data - interval '90 days'
         and coalesce(i.oggetto, '') <> ''
         and position(lower(i.oggetto) in lower(coalesce(r->>'oggetto', ''))) > 0
         and exists (select 1 from jsonb_array_elements(coalesce(i.elenco, '[]'::jsonb)) el where lower(el->>'email') in (e1, e2))
       order by i.inviato_il desc limit 1;
    end if;
    if v_invio is null then continue; end if;
    v_fr := null; v_em := null;
    select el->>'id', el->>'email' into v_fr, v_em
      from public.invii_convocazione i, jsonb_array_elements(coalesce(i.elenco, '[]'::jsonb)) el
     where i.id = v_invio and lower(el->>'email') in (e1, e2) limit 1;
    if v_em is null then continue; end if;   -- non era tra i destinatari di quell'invio
    insert into public.ricevute_lettura (invio_id, fratello_id, email, letta_il)
      values (v_invio, case when v_fr ~ '^[0-9a-fA-F-]{36}$' then v_fr::uuid end, lower(v_em), v_data)
      on conflict (invio_id, email) do nothing;
    get diagnostics n = row_count;
    tot := tot + n;
  end loop;
  insert into public.stato_manutenzione (chiave, quando, dettaglio) values ('ricevute_lettura', now(), jsonb_build_object('nuove', tot))
    on conflict (chiave) do update set quando = excluded.quando, dettaglio = excluded.dettaglio;
  return tot;
end $$;
revoke all on function public.registra_ricevute(jsonb) from public, anon;
grant execute on function public.registra_ricevute(jsonb) to authenticated;
