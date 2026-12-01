-- Lemmi - aggiornamento 58 (v0.75.0): convocazioni per e-mail
--  - dati della Loggia: link della riunione Google Meet ricorrente (conferenze via web del 2° e 4° lunedì);
--  - registro degli invii delle convocazioni (chi, quando, a quanti Fratelli, quanti senza e-mail).
-- Nessuna password e nessun invio automatico: l'e-mail parte dal programma di posta di chi la invia.
-- Da eseguire una volta in Supabase > SQL Editor. Si può rieseguire senza danni.

alter table public.loggia add column if not exists link_meet text;

create table if not exists public.invii_convocazione (
  id uuid not null default gen_random_uuid(),
  tornata_id uuid not null references public.tornate(id) on delete cascade,
  canale text not null default 'email',
  destinatari integer,
  senza_email integer,
  oggetto text,
  inviato_da uuid default auth.uid(),
  inviato_da_nome text,
  inviato_il timestamp with time zone not null default now(),
  constraint invii_convocazione_pkey primary key (id),
  constraint invii_convocazione_canale_check check (canale in ('email', 'whatsapp'))
);
create index if not exists invii_convocazione_tornata_idx on public.invii_convocazione (tornata_id);
alter table public.invii_convocazione enable row level security;

drop policy if exists invii_convocazione_lettura on public.invii_convocazione;
create policy invii_convocazione_lettura on public.invii_convocazione as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists invii_convocazione_inserimento on public.invii_convocazione;
create policy invii_convocazione_inserimento on public.invii_convocazione as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))
              and inviato_da = auth.uid());

drop policy if exists invii_convocazione_cancellazione on public.invii_convocazione;
create policy invii_convocazione_cancellazione on public.invii_convocazione as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));
