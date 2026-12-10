-- Lemmi - aggiornamento 62 (v0.86.0): invio delle convocazioni dall'app (casella della Loggia, SMTP Aruba)
-- Il registro degli invii distingue l'invio dall'app ("email_app") da quello dal proprio programma di posta
-- ("email") e da WhatsApp, e conta gli indirizzi eventualmente non recapitati.
-- Da eseguire una volta in Supabase > SQL Editor (progetto Lemmi812). Si può rieseguire senza danni.

alter table public.invii_convocazione add column if not exists non_recapitati integer;
alter table public.invii_convocazione drop constraint if exists invii_convocazione_canale_check;
alter table public.invii_convocazione add constraint invii_convocazione_canale_check
  check (canale in ('email', 'email_app', 'whatsapp'));
