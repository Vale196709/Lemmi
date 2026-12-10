-- Lemmi - aggiornamento 64 (v0.89.0): Comunicazioni ai Fratelli e ricevuta di lettura
-- Il registro degli invii accoglie anche le comunicazioni libere (senza tornata), con il testo inviato,
-- e ricorda se è stata chiesta la ricevuta di lettura.
-- Da eseguire una volta in Supabase > SQL Editor (progetto Lemmi812). Si può rieseguire senza danni.

alter table public.invii_convocazione alter column tornata_id drop not null;
alter table public.invii_convocazione add column if not exists tipo text not null default 'convocazione';
alter table public.invii_convocazione add column if not exists testo text;
alter table public.invii_convocazione add column if not exists ricevuta boolean not null default false;
alter table public.invii_convocazione drop constraint if exists invii_convocazione_tipo_check;
alter table public.invii_convocazione add constraint invii_convocazione_tipo_check
  check (tipo in ('convocazione', 'comunicazione'));
create index if not exists invii_convocazione_tipo_idx on public.invii_convocazione (tipo, inviato_il desc);
