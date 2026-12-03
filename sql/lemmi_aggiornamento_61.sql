-- Lemmi - aggiornamento 61 (v0.82.0): Conto gestione salvato nel database
--  - una riga per anno: i valori corretti a mano (valori) e le spese scelte o tolte da «Spese gestione» (spese);
--    tutto il resto l'app lo ricalcola dai dati (Conto di Loggia, versamenti, iniziazioni, passaggi di grado).
--  - riepilogo: i valori finali del modulo, aggiornati quando il Tesoriere apre la pagina (li usa l'insediamento).
--  - leggono amministratore, Venerabile, Tesoriere e Segretario (che lo usa nel pacchetto di insediamento);
--    modificano solo amministratore e Tesoriere.
-- Da eseguire una volta in Supabase > SQL Editor. Si può rieseguire senza danni.

create table if not exists public.conto_gestione (
  anno integer not null,
  valori jsonb not null default '{}'::jsonb,
  spese jsonb not null default '{}'::jsonb,
  riepilogo jsonb,
  aggiornato_da uuid default auth.uid(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint conto_gestione_pkey primary key (anno),
  constraint conto_gestione_anno_check check (anno >= 2000 and anno <= 2100)
);
alter table public.conto_gestione add column if not exists riepilogo jsonb;
alter table public.conto_gestione enable row level security;

drop policy if exists conto_gestione_lettura on public.conto_gestione;
create policy conto_gestione_lettura on public.conto_gestione as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'tesoriere'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists conto_gestione_inserimento on public.conto_gestione;
create policy conto_gestione_inserimento on public.conto_gestione as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists conto_gestione_modifica on public.conto_gestione;
create policy conto_gestione_modifica on public.conto_gestione as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists conto_gestione_cancellazione on public.conto_gestione;
create policy conto_gestione_cancellazione on public.conto_gestione as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

-- controllo: deve comparire «ok»
select case when to_regclass('public.conto_gestione') is not null then 'ok' else 'qualcosa non è andato' end as esito;
