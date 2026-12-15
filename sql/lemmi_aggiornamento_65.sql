-- Lemmi - aggiornamento 65 (v0.91.0): liberatoria al primo accesso e consensi privacy
-- Ogni utente, al primo accesso (e a ogni nuova versione del testo), accetta le condizioni d'uso e l'impegno di
-- riservatezza con due caselle obbligatorie e due consensi facoltativi (foto, recapiti visibili agli altri Fratelli).
-- Qui si registra chi ha accettato, quando, quale versione del testo (con la sua impronta SHA-256) e quali consensi.
-- I consensi facoltativi si cambiano solo con la funzione aggiorna_consensi_privacy; nessuno può modificare o cancellare
-- un'accettazione (resta come prova). Legge il singolo utente le proprie righe, l'amministratore tutte.
-- Da eseguire una volta in Supabase > SQL Editor (progetto Lemmi812). Si può rieseguire senza danni.

create table if not exists public.liberatoria_accettazioni (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  versione text not null,
  hash_testo text not null,
  condizioni boolean not null default false,
  manleva boolean not null default false,
  consenso_foto boolean not null default false,
  consenso_recapiti boolean not null default false,
  accettata_il timestamp with time zone not null default now(),
  consensi_aggiornati_il timestamp with time zone,
  dispositivo text,
  constraint liberatoria_accettazioni_pkey primary key (id),
  constraint liberatoria_accettazioni_user_fkey foreign key (user_id) references auth.users(id) on delete cascade,
  constraint liberatoria_accettazioni_unica unique (user_id, versione),
  constraint liberatoria_accettazioni_obbligatorie check (condizioni and manleva)
);
alter table public.liberatoria_accettazioni enable row level security;
create index if not exists liberatoria_accettazioni_user_idx on public.liberatoria_accettazioni (user_id, accettata_il desc);

-- data, ora e utente li mette il database (non il telefono o il computer di chi accetta)
create or replace function public.liberatoria_prepara()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
begin
  NEW.user_id := auth.uid();
  NEW.accettata_il := now();
  NEW.consensi_aggiornati_il := null;
  NEW.dispositivo := left(NEW.dispositivo, 200);
  return NEW;
end;
$function$;

drop trigger if exists liberatoria_prepara on public.liberatoria_accettazioni;
create trigger liberatoria_prepara before insert on public.liberatoria_accettazioni for each row execute function public.liberatoria_prepara();
drop trigger if exists lemmi_audit on public.liberatoria_accettazioni;
create trigger lemmi_audit after insert or update or delete on public.liberatoria_accettazioni for each row execute function public.lemmi_audit();

-- cambio dei consensi facoltativi (casella C: foto; casella D: recapiti) sull'ultima accettazione dell'utente
create or replace function public.aggiorna_consensi_privacy(p_foto boolean, p_recapiti boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto'; end if;
  if p_foto is null or p_recapiti is null then raise exception 'Indicare entrambi i consensi'; end if;
  select a.id into v_id from public.liberatoria_accettazioni a
   where a.user_id = auth.uid() order by a.accettata_il desc limit 1;
  if v_id is null then raise exception 'Nessuna accettazione da aggiornare'; end if;
  update public.liberatoria_accettazioni
     set consenso_foto = p_foto, consenso_recapiti = p_recapiti, consensi_aggiornati_il = now()
   where id = v_id;
end;
$function$;
revoke all on function public.aggiorna_consensi_privacy(boolean, boolean) from public, anon;
grant execute on function public.aggiorna_consensi_privacy(boolean, boolean) to authenticated;

drop policy if exists liberatoria_lettura on public.liberatoria_accettazioni;
create policy liberatoria_lettura on public.liberatoria_accettazioni as PERMISSIVE for SELECT to public
  using ((user_id = auth.uid()) or (ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists liberatoria_inserimento on public.liberatoria_accettazioni;
create policy liberatoria_inserimento on public.liberatoria_accettazioni as PERMISSIVE for INSERT to public
  with check ((auth.uid() is not null) and (user_id = auth.uid()));
