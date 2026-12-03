-- Lemmi - aggiornamento 60 (v0.80.0): capitazione automatica, in una o due rate a scelta di ogni Fratello
--  - fratelli.rate_capitazione: 1 = unica rata (25 gennaio), 2 = due rate (25 gennaio e 10 giugno). Di base 1.
--  - _capitazione_fratello(fratello, anno): crea le scadenze di capitazione di un Fratello per l'anno (importo per età
--    e rate secondo la sua scelta). Se esistono già ma con rate o età diverse le rifà, purché non ci siano versamenti,
--    sconti o eccezioni: in quel caso non tocca nulla ("bloccata").
--  - capitazione_automatica(anno, fratello facoltativo): la stessa cosa per tutti i Fratelli attivi (e per gli usciti
--    nell'anno, secondo le regole d'uscita). La chiama l'app all'apertura della Tesoreria.
--  - imposta_rate_capitazione(fratello, rate): cambia la scelta del Fratello e aggiorna le scadenze dell'anno in corso.
--  - un trigger su fratelli: nuovo Fratello, cambio di data di nascita, stato o scelta delle rate → capitazione
--    dell'anno in corso aggiornata da sola (solo se per quell'anno la capitazione è già stata avviata).
-- Da eseguire una volta in Supabase > SQL Editor. Si può rieseguire senza danni.

alter table public.fratelli add column if not exists rate_capitazione smallint not null default 1;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'fratelli_rate_capitazione_check') then
    alter table public.fratelli add constraint fratelli_rate_capitazione_check check (rate_capitazione in (1, 2));
  end if;
end $$;

-- risultato: creata | ricalcolata | gia_presente | bloccata | senza_data | senza_fascia | escluso
create or replace function public._capitazione_fratello(p_fratello uuid, p_anno integer)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  f public.fratelli%rowtype;
  v_voce public.voci_quota%rowtype;
  par public.parametri_quote%rowtype;
  v_mod text;
  rt record;
  n_rate integer;
  somma numeric(10,2);
  eta integer;
  totale numeric(10,2);
  imp numeric(10,2);
  idx integer := 0;
  esist integer;
  rifatta boolean := false;
begin
  select * into f from public.fratelli where id = p_fratello;
  if not found then return 'escluso'; end if;
  if not (lower(f.stato::text) = 'attivo'
          or (f.stato::text in ('oriente_eterno', 'trasferito') and f.data_uscita >= make_date(p_anno, 1, 1))) then
    return 'escluso';
  end if;
  if f.data_nascita is null then return 'senza_data'; end if;

  select * into v_voce from public.voci_quota where codice = 'CAPITAZIONE';
  if not found then raise exception 'Voce CAPITAZIONE non trovata.'; end if;
  select * into par from public.parametri_quote where id;
  v_mod := case when coalesce(f.rate_capitazione, 1) = 2 then 'due_rate' else 'unica' end;
  select count(*), coalesce(sum(percentuale), 0) into n_rate, somma
    from public.piano_rate where voce_id = v_voce.id and modalita = v_mod;
  if n_rate = 0 then raise exception 'Nessun piano rate "%" per la capitazione.', v_mod; end if;
  if somma <> 100 then raise exception 'Le percentuali del piano "%" sommano % invece di 100.', v_mod, somma; end if;

  eta := extract(year from age(make_date(p_anno, par.eta_mese, par.eta_giorno), f.data_nascita))::integer;
  select importo into totale from public.fasce_eta where eta_da <= eta order by eta_da desc limit 1;
  if totale is null then return 'senza_fascia'; end if;

  select count(*) into esist from public.scadenze where voce_id = v_voce.id and fratello_id = f.id and anno = p_anno;
  if esist > 0 then
    -- già a posto: stesso numero di rate, stessa età, stesso totale
    if esist = n_rate
       and not exists (select 1 from public.scadenze where voce_id = v_voce.id and fratello_id = f.id and anno = p_anno
                         and (rate_totali <> n_rate or eta_calcolata is distinct from eta))
       and (select sum(importo_base) from public.scadenze where voce_id = v_voce.id and fratello_id = f.id and anno = p_anno) = totale then
      return 'gia_presente';
    end if;
    -- da rifare: solo se non ci sono versamenti, sconti o eccezioni
    if exists (select 1 from public.scadenze s where s.voce_id = v_voce.id and s.fratello_id = f.id and s.anno = p_anno
                 and (s.sconto > 0 or s.motivo_eccezione is not null
                      or exists (select 1 from public.versamenti v where v.scadenza_id = s.id))) then
      return 'bloccata';
    end if;
    delete from public.scadenze where voce_id = v_voce.id and fratello_id = f.id and anno = p_anno;
    rifatta := true;
  end if;

  somma := 0;
  for rt in select * from public.piano_rate where voce_id = v_voce.id and modalita = v_mod order by rata_n loop
    idx := idx + 1;
    if idx = n_rate then imp := totale - somma;
    else imp := round(totale * rt.percentuale / 100, 2); somma := somma + imp;
    end if;
    insert into public.scadenze (voce_id, fratello_id, anno, rata_n, rate_totali, eta_calcolata, importo_base, data_scadenza)
    values (v_voce.id, f.id, p_anno, rt.rata_n, n_rate, eta, imp, make_date(p_anno, rt.mese, rt.giorno))
    on conflict (voce_id, fratello_id, anno, rata_n) do nothing;
  end loop;
  perform public.applica_uscita_fratello(f.id);
  return case when rifatta then 'ricalcolata' else 'creata' end;
end $function$;
revoke all on function public._capitazione_fratello(uuid, integer) from public, anon, authenticated;

create or replace function public.capitazione_automatica(p_anno integer, p_fratello uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r record;
  esito text;
  c jsonb := '{"creata":0,"ricalcolata":0,"gia_presente":0,"bloccata":0,"senza_data":0,"senza_fascia":0}'::jsonb;
  bloccati text[] := '{}';
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'tesoriere') then
    raise exception 'Operazione riservata ad amministratore e Tesoriere.';
  end if;
  if p_anno is null or p_anno < 2000 or p_anno > 2100 then raise exception 'Anno non valido.'; end if;
  for r in select f.id, f.cognome, f.nome from public.fratelli f
            where (p_fratello is null or f.id = p_fratello)
              and (lower(f.stato::text) = 'attivo'
                   or (f.stato::text in ('oriente_eterno', 'trasferito') and f.data_uscita >= make_date(p_anno, 1, 1)))
            order by f.cognome, f.nome loop
    esito := public._capitazione_fratello(r.id, p_anno);
    if c ? esito then c := jsonb_set(c, array[esito], to_jsonb((c ->> esito)::int + 1)); end if;
    if esito = 'bloccata' then bloccati := bloccati || (r.cognome || ' ' || r.nome); end if;
  end loop;
  return c || jsonb_build_object('bloccati', to_jsonb(bloccati));
end $function$;
revoke all on function public.capitazione_automatica(integer, uuid) from public, anon;
grant execute on function public.capitazione_automatica(integer, uuid) to authenticated;

-- cambia la scelta del Fratello (1 o 2 rate) e aggiorna la capitazione dell'anno in corso (tramite il trigger)
create or replace function public.imposta_rate_capitazione(p_fratello uuid, p_rate integer)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  anno_c integer := extract(year from current_date)::int;
  attese integer;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'tesoriere', 'segretario') then
    raise exception 'Operazione riservata ad amministratore, Tesoriere e Segretario.';
  end if;
  if p_rate not in (1, 2) then raise exception 'Le rate possono essere 1 o 2.'; end if;
  update public.fratelli set rate_capitazione = p_rate where id = p_fratello;
  if not found then raise exception 'Fratello non trovato.'; end if;
  if not exists (select 1 from public.scadenze s join public.voci_quota v on v.id = s.voce_id
                  where v.codice = 'CAPITAZIONE' and s.fratello_id = p_fratello and s.anno = anno_c) then
    return 'nessuna';              -- capitazione dell'anno non ancora creata: varrà da quando sarà creata
  end if;
  select count(*) into attese from public.piano_rate pr join public.voci_quota v on v.id = pr.voce_id
   where v.codice = 'CAPITAZIONE' and pr.modalita = case when p_rate = 2 then 'due_rate' else 'unica' end;
  if exists (select 1 from public.scadenze s join public.voci_quota v on v.id = s.voce_id
              where v.codice = 'CAPITAZIONE' and s.fratello_id = p_fratello and s.anno = anno_c and s.rate_totali <> attese) then
    return 'bloccata';             -- ci sono già versamenti, sconti o eccezioni: il piano dell'anno resta com'è
  end if;
  return 'aggiornata';
end $function$;
revoke all on function public.imposta_rate_capitazione(uuid, integer) from public, anon;
grant execute on function public.imposta_rate_capitazione(uuid, integer) to authenticated;

-- nuovo Fratello o dati che cambiano l'importo: si aggiorna la capitazione dell'anno, se è già stata avviata
create or replace function public.trg_capitazione_fratello()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  anno_c integer := extract(year from current_date)::int;
begin
  if exists (select 1 from public.scadenze s join public.voci_quota v on v.id = s.voce_id
              where v.codice = 'CAPITAZIONE' and s.anno = anno_c) then
    perform public._capitazione_fratello(new.id, anno_c);
  end if;
  return null;
end $function$;
revoke all on function public.trg_capitazione_fratello() from public, anon, authenticated;

drop trigger if exists capitazione_automatica_fratello on public.fratelli;
create trigger capitazione_automatica_fratello
  after insert or update of rate_capitazione, data_nascita, stato, data_uscita on public.fratelli
  for each row execute function public.trg_capitazione_fratello();

-- controllo: deve comparire «ok»
select case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fratelli' and column_name = 'rate_capitazione')
             and exists (select 1 from pg_proc where proname = 'capitazione_automatica')
            then 'ok' else 'qualcosa non è andato' end as esito;
