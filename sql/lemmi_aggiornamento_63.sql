-- Lemmi - aggiornamento 63 (v0.88.0): elenco dei Fratelli a cui è partita ogni convocazione
-- Per ogni invio registrato si salva chi l'ha ricevuta: [{ "id", "nome", "email", "esito" }]
-- (esito: "inviata" oppure "non_recapitata"). Gli invii già fatti restano con i soli numeri.
-- Da eseguire una volta in Supabase > SQL Editor (progetto Lemmi812). Si può rieseguire senza danni.

alter table public.invii_convocazione add column if not exists elenco jsonb;
