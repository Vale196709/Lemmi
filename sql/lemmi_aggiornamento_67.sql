-- Lemmi - aggiornamento 67 (v0.93.0): Biblioteca, chi ha caricato ogni file
-- I profili dei Fratelli non possono leggere la tabella profili né l'anagrafica completa: questa funzione restituisce
-- solo il nome di chi ha caricato gli elementi della Biblioteca che l'utente può già vedere (stesse regole di lettura).
-- Nome preso dall'anagrafica del Fratello collegato all'utente, altrimenti dal nome visualizzato del profilo.
-- Da eseguire una volta in Supabase > SQL Editor (progetto Lemmi812). Si può rieseguire senza danni.

create or replace function public.biblioteca_caricatori()
returns table(user_id uuid, nome text)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select distinct b.creato_da as user_id,
         coalesce(nullif(trim(coalesce(f.cognome, '') || ' ' || coalesce(f.nome, '')), ''),
                  nullif(trim(p.nome_visualizzato), ''), 'un Fratello') as nome
  from public.biblioteca b
  left join public.profili p on p.user_id = b.creato_da
  left join public.fratelli f on f.id = p.fratello_id
  where auth.uid() is not null
    and b.creato_da is not null
    and ( public.lemmi_ruolo_in('amministratore', 'venerabile', 'segretario')
          or b.creato_da = auth.uid()
          or (public.ruolo_corrente() is not null and b.visibilita = 'fratelli') )
$function$;

revoke all on function public.biblioteca_caricatori() from public, anon;
grant execute on function public.biblioteca_caricatori() to authenticated;
