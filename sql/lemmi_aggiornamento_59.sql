-- Lemmi - aggiornamento 59 (v0.77.0): gli estratti conto importati in Tesoreria vengono conservati
--  - archivio privato «estratti-conto» su Supabase Storage (max 20 MB per file: PDF, Excel, CSV, ZIP);
--  - nella tabella import_estratti il percorso del file salvato, il conto, il tipo e la dimensione;
--  - solo amministratore e Tesoriere caricano; amministratore, Venerabile e Tesoriere leggono e scaricano;
--    solo l'amministratore elimina.
-- Da eseguire una volta in Supabase > SQL Editor. Si può rieseguire senza danni.

alter table public.import_estratti add column if not exists file_path text;
alter table public.import_estratti add column if not exists file_tipo text;
alter table public.import_estratti add column if not exists dimensione bigint;
alter table public.import_estratti add column if not exists conto text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('estratti-conto', 'estratti-conto', false, 20971520,
        array['application/pdf', 'application/vnd.ms-excel',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'text/csv', 'text/plain', 'application/zip', 'application/octet-stream'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists estratti_conto_lettura on storage.objects;
create policy estratti_conto_lettura on storage.objects as permissive for select to authenticated
  using (bucket_id = 'estratti-conto'
    and public.ruolo_corrente() = any (array['amministratore', 'venerabile', 'tesoriere']::public.ruolo_app[]));

drop policy if exists estratti_conto_inserimento on storage.objects;
create policy estratti_conto_inserimento on storage.objects as permissive for insert to authenticated
  with check (bucket_id = 'estratti-conto'
    and public.ruolo_corrente() = any (array['amministratore', 'tesoriere']::public.ruolo_app[]));

drop policy if exists estratti_conto_cancellazione on storage.objects;
create policy estratti_conto_cancellazione on storage.objects as permissive for delete to authenticated
  using (bucket_id = 'estratti-conto'
    and public.ruolo_corrente() = 'amministratore'::public.ruolo_app);

-- controllo: deve comparire una riga «estratti-conto», privato
select id as archivio, public as pubblico, pg_size_pretty(file_size_limit::bigint) as dimensione_massima
  from storage.buckets where id = 'estratti-conto';
