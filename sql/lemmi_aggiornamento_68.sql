-- Lemmi - aggiornamento 68 (v0.95.0): risposte e inoltri dalla Posta in arrivo, allegati
-- Il registro degli invii accoglie anche le risposte e gli inoltri e ricorda i nomi dei file allegati
-- (solo nome e dimensione: il contenuto resta nella casella di posta, mai nel database).
-- Da eseguire una volta in Supabase > SQL Editor (progetto Lemmi812). Si può rieseguire senza danni.

alter table public.invii_convocazione add column if not exists allegati jsonb;
alter table public.invii_convocazione drop constraint if exists invii_convocazione_tipo_check;
alter table public.invii_convocazione add constraint invii_convocazione_tipo_check
  check (tipo in ('convocazione', 'comunicazione', 'risposta', 'inoltro'));
