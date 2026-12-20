-- Lemmi - STRUTTURA COMPLETA DEL DATABASE (esportata da Supabase il 25/11/2026 con sql/esporta_schema.sql)
-- Solo struttura, nessun dato. Serve come documentazione e per ricostruire il database in caso di emergenza.
-- Ordine: tipi, sequenze, tabelle (in ordine di dipendenza), indici, funzioni di base, viste, altre funzioni, trigger,
-- regole di sicurezza (RLS), poi, in fondo, i commenti con archivi file e pianificazioni da ricreare a mano.
-- Si esegue UNA volta in un progetto Supabase nuovo (SQL Editor > New query > Run). E' ripetibile: indici, trigger e regole
-- vengono prima cancellati e poi ricreati. Gli utenti di accesso (schema "auth") NON sono qui: vanno creati a parte,
-- prima di caricare i dati (la tabella profili punta a loro).
-- Verificato su PostgreSQL 16 con un ambiente di prova che imita Supabase: 0 errori, anche rieseguendolo.

do $t$ begin create type public.categoria_messaggio as enum ('convocazione', 'comunicazione', 'sollecito'); exception when duplicate_object then null; end $t$;

do $t$ begin create type public.grado_massonico as enum ('apprendista', 'compagno', 'maestro'); exception when duplicate_object then null; end $t$;

do $t$ begin create type public.ruolo_app as enum ('amministratore', 'venerabile', 'segretario', 'tesoriere', 'fratello'); exception when duplicate_object then null; end $t$;

do $t$ begin create type public.stato_fratello as enum ('attivo', 'in_sonno', 'oriente_eterno', 'trasferito'); exception when duplicate_object then null; end $t$;

do $t$ begin create type public.stato_messaggio as enum ('bozza', 'in_approvazione', 'approvato', 'inviato'); exception when duplicate_object then null; end $t$;

do $t$ begin create type public.tipo_documento as enum ('modulo_a1', 'modulo_c1', 'certificato_penale', 'carichi_pendenti', 'carichi_pendenti_oriente', 'curriculum', 'foto', 'altro'); exception when duplicate_object then null; end $t$;

do $t$ begin create type public.tipo_domanda as enum ('iniziazione', 'riammissione', 'cancellazione_pena', 'regolarizzazione', 'affiliazione_estero'); exception when duplicate_object then null; end $t$;

create sequence if not exists public.backup_esecuzioni_id_seq;

create sequence if not exists public.backup_righe_id_seq;

create sequence if not exists public.registro_attivita_id_seq;

create table if not exists public.fratelli (
  id uuid not null default gen_random_uuid(),
  cognome text not null,
  nome text not null,
  data_nascita date,
  matricola text,
  indirizzo text,
  cap text,
  citta text,
  provincia character(2),
  professione text,
  cellulare text,
  email text,
  email_2 text,
  stato stato_fratello not null default 'attivo'::stato_fratello,
  anno_iniziazione integer,
  data_iniziazione date,
  note_riservate text,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  luogo_nascita text,
  provincia_nascita character(2),
  codice_fiscale text,
  data_uscita date,
  rate_capitazione smallint not null default 1,
  loggia_destinazione text,
  exeat_rif text,
  note_uscita text,
  constraint fratelli_rate_capitazione_check CHECK ((rate_capitazione = ANY (ARRAY[1, 2]))),
  constraint fratelli_pkey PRIMARY KEY (id),
  constraint fratelli_matricola_key UNIQUE (matricola)
);
alter table public.fratelli enable row level security;

create table if not exists public.tornate (
  id uuid not null default gen_random_uuid(),
  data date not null,
  ora time without time zone,
  tipo text not null,
  grado text,
  luogo text,
  link_online text,
  di_famiglia boolean not null default false,
  formazione boolean not null default false,
  solennita text,
  ordine_del_giorno text,
  relatore text,
  stato text not null default 'programmata'::text,
  note text,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  con_agape boolean not null default false,
  quota_agape numeric(10,2),
  adesioni_entro date,
  obiettivo_coperti integer,
  constraint tornate_grado_check CHECK ((grado = ANY (ARRAY['apprendista'::text, 'compagno'::text, 'maestro'::text]))),
  constraint tornate_obiettivo_coperti_check CHECK (((obiettivo_coperti IS NULL) OR ((obiettivo_coperti >= 1) AND (obiettivo_coperti <= 500)))),
  constraint tornate_quota_agape_check CHECK (((quota_agape IS NULL) OR (quota_agape >= (0)::numeric))),
  constraint tornate_stato_check CHECK ((stato = ANY (ARRAY['programmata'::text, 'convocata'::text, 'svolta'::text, 'annullata'::text]))),
  constraint tornate_tipo_check CHECK ((tipo = ANY (ARRAY['ordinaria'::text, 'informale'::text, 'straordinaria'::text, 'agape'::text]))),
  constraint tornate_pkey PRIMARY KEY (id),
  constraint tornate_data_tipo_key UNIQUE (data, tipo)
);
alter table public.tornate enable row level security;

create table if not exists public.agape_adesioni (
  id uuid not null default gen_random_uuid(),
  tornata_id uuid not null,
  fratello_id uuid not null,
  partecipa boolean not null,
  ospiti integer not null default 0,
  note text,
  incassato numeric(10,2),
  risposta_da text not null default 'segreteria'::text,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint agape_adesioni_incassato_check CHECK (((incassato IS NULL) OR (incassato >= (0)::numeric))),
  constraint agape_adesioni_ospiti_check CHECK (((ospiti >= 0) AND (ospiti <= 20))),
  constraint agape_adesioni_risposta_da_check CHECK ((risposta_da = ANY (ARRAY['segreteria'::text, 'fratello'::text]))),
  constraint agape_adesioni_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE CASCADE,
  constraint agape_adesioni_tornata_id_fkey FOREIGN KEY (tornata_id) REFERENCES tornate(id) ON DELETE CASCADE,
  constraint agape_adesioni_pkey PRIMARY KEY (id),
  constraint agape_adesioni_tornata_id_fratello_id_key UNIQUE (tornata_id, fratello_id)
);
alter table public.agape_adesioni enable row level security;

create table if not exists public.agape_ospiti (
  id uuid not null default gen_random_uuid(),
  tornata_id uuid not null,
  cognome text not null,
  nome text not null,
  tipo text not null default 'ospite'::text,
  invitato_da uuid,
  contatto text,
  stato text not null default 'invitato'::text,
  note text,
  incassato numeric(10,2),
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint agape_ospiti_cognome_check CHECK ((length(TRIM(BOTH FROM cognome)) > 0)),
  constraint agape_ospiti_incassato_check CHECK (((incassato IS NULL) OR (incassato >= (0)::numeric))),
  constraint agape_ospiti_nome_check CHECK ((length(TRIM(BOTH FROM nome)) > 0)),
  constraint agape_ospiti_stato_check CHECK ((stato = ANY (ARRAY['invitato'::text, 'confermato'::text, 'rifiuta'::text]))),
  constraint agape_ospiti_tipo_check CHECK ((tipo = ANY (ARRAY['ospite'::text, 'visitatore'::text, 'familiare'::text]))),
  constraint agape_ospiti_invitato_da_fkey FOREIGN KEY (invitato_da) REFERENCES fratelli(id) ON DELETE SET NULL,
  constraint agape_ospiti_tornata_id_fkey FOREIGN KEY (tornata_id) REFERENCES tornate(id) ON DELETE CASCADE,
  constraint agape_ospiti_pkey PRIMARY KEY (id)
);
alter table public.agape_ospiti enable row level security;

create table if not exists public.bussanti (
  id uuid not null default gen_random_uuid(),
  tipo_domanda tipo_domanda not null default 'iniziazione'::tipo_domanda,
  cognome text not null,
  nome text not null,
  luogo_nascita text,
  provincia_nascita character(2),
  data_nascita date,
  indirizzo text,
  cap text,
  citta text,
  provincia character(2),
  domicilio_indirizzo text,
  domicilio_cap text,
  domicilio_citta text,
  domicilio_provincia character(2),
  codice_fiscale text,
  cellulare text,
  email text,
  titolo_studio text,
  professione text,
  competenza_territoriale text,
  competenza_luogo text,
  presentatore_id uuid,
  dichiarazioni jsonb not null default '{}'::jsonb,
  note_dichiarazioni text,
  referenti jsonb not null default '[]'::jsonb,
  provenienza jsonb not null default '{}'::jsonb,
  data_domanda date,
  data_presa_in_considerazione date,
  data_comunicazione_collegio date,
  data_prima_votazione date,
  data_seconda_votazione date,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint bussanti_codice_fiscale_check CHECK (((codice_fiscale IS NULL) OR (codice_fiscale ~ '^[A-Z0-9]{16}$'::text))),
  constraint bussanti_competenza_territoriale_check CHECK ((competenza_territoriale = ANY (ARRAY['residenza'::text, 'sede_lavoro'::text]))),
  constraint bussanti_referenti_check CHECK (((jsonb_typeof(referenti) = 'array'::text) AND (jsonb_array_length(referenti) <= 3))),
  constraint bussanti_presentatore_id_fkey FOREIGN KEY (presentatore_id) REFERENCES fratelli(id) ON DELETE SET NULL,
  constraint bussanti_pkey PRIMARY KEY (id)
);
alter table public.bussanti enable row level security;

create table if not exists public.categorie_movimento (
  id uuid not null default gen_random_uuid(),
  nome text not null,
  tipo text not null,
  attiva boolean not null default true,
  note text,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint categorie_movimento_tipo_check CHECK ((tipo = ANY (ARRAY['entrata'::text, 'uscita'::text, 'giroconto'::text]))),
  constraint categorie_movimento_pkey PRIMARY KEY (id),
  constraint categorie_movimento_nome_key UNIQUE (nome)
);
alter table public.categorie_movimento enable row level security;

create table if not exists public.eventi_conto (
  id uuid not null default gen_random_uuid(),
  nome text not null,
  data_evento date,
  parole_chiave text,
  note text,
  created_at timestamp with time zone not null default now(),
  tornata_id uuid,
  constraint eventi_conto_tornata_id_fkey FOREIGN KEY (tornata_id) REFERENCES tornate(id) ON DELETE SET NULL,
  constraint eventi_conto_pkey PRIMARY KEY (id)
);
alter table public.eventi_conto enable row level security;

create table if not exists public.import_estratti (
  id uuid not null default gen_random_uuid(),
  nome_file text not null,
  periodo_dal date,
  periodo_al date,
  righe_totali integer,
  righe_nuove integer,
  note text,
  caricato_da uuid default auth.uid(),
  creato_il timestamp with time zone not null default now(),
  file_path text,
  file_tipo text,
  dimensione bigint,
  conto text,
  constraint import_estratti_pkey PRIMARY KEY (id)
);
alter table public.import_estratti enable row level security;

create table if not exists public.conto_movimenti (
  id uuid not null default gen_random_uuid(),
  import_id uuid,
  data_operazione date not null,
  data_valuta date,
  descrizione text,
  importo numeric(12,2) not null,
  saldo numeric(12,2),
  riferimento_banca text,
  impronta text not null,
  stato_riconciliazione text not null default 'da_riconciliare'::text,
  note text,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  categoria_id uuid,
  fratello_id uuid,
  origine text not null default 'banca'::text,
  evento_id uuid,
  bussante_id uuid,
  conto text not null default 'BancoPosta'::text,
  constraint conto_movimenti_origine_check CHECK ((origine = ANY (ARRAY['banca'::text, 'manuale'::text]))),
  constraint conto_movimenti_stato_riconciliazione_check CHECK ((stato_riconciliazione = ANY (ARRAY['da_riconciliare'::text, 'riconciliato'::text, 'ignorato'::text]))),
  constraint conto_movimenti_bussante_id_fkey FOREIGN KEY (bussante_id) REFERENCES bussanti(id) ON DELETE SET NULL,
  constraint conto_movimenti_categoria_id_fkey FOREIGN KEY (categoria_id) REFERENCES categorie_movimento(id) ON DELETE SET NULL,
  constraint conto_movimenti_evento_id_fkey FOREIGN KEY (evento_id) REFERENCES eventi_conto(id) ON DELETE SET NULL,
  constraint conto_movimenti_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE SET NULL,
  constraint conto_movimenti_import_id_fkey FOREIGN KEY (import_id) REFERENCES import_estratti(id) ON DELETE SET NULL,
  constraint conto_movimenti_pkey PRIMARY KEY (id),
  constraint conto_movimenti_impronta_key UNIQUE (impronta)
);
alter table public.conto_movimenti enable row level security;

create table if not exists public.agape_pagamenti (
  id uuid not null default gen_random_uuid(),
  tornata_id uuid not null,
  fratello_id uuid,
  ospite_id uuid,
  importo numeric(10,2) not null,
  metodo text not null,
  data date not null default CURRENT_DATE,
  nota text,
  versato_il date,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  movimento_id uuid,
  versamento_id uuid,
  constraint agape_pagamenti_banca_check CHECK ((((movimento_id IS NULL) OR (metodo = 'bonifico'::text)) AND ((versamento_id IS NULL) OR (metodo = 'contanti'::text)))),
  constraint agape_pagamenti_check CHECK ((num_nonnulls(fratello_id, ospite_id) = 1)),
  constraint agape_pagamenti_check1 CHECK (((versato_il IS NULL) OR (metodo = 'contanti'::text))),
  constraint agape_pagamenti_importo_check CHECK ((importo > (0)::numeric)),
  constraint agape_pagamenti_metodo_check CHECK ((metodo = ANY (ARRAY['bonifico'::text, 'contanti'::text]))),
  constraint agape_pagamenti_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE RESTRICT,
  constraint agape_pagamenti_movimento_id_fkey FOREIGN KEY (movimento_id) REFERENCES conto_movimenti(id) ON DELETE SET NULL,
  constraint agape_pagamenti_ospite_id_fkey FOREIGN KEY (ospite_id) REFERENCES agape_ospiti(id) ON DELETE CASCADE,
  constraint agape_pagamenti_tornata_id_fkey FOREIGN KEY (tornata_id) REFERENCES tornate(id) ON DELETE CASCADE,
  constraint agape_pagamenti_versamento_id_fkey FOREIGN KEY (versamento_id) REFERENCES conto_movimenti(id) ON DELETE SET NULL,
  constraint agape_pagamenti_pkey PRIMARY KEY (id)
);
alter table public.agape_pagamenti enable row level security;

create table if not exists public.backup_esecuzioni (
  id bigint not null default nextval('backup_esecuzioni_id_seq'::regclass),
  tipo text not null,
  origine text not null default 'manuale'::text,
  avviato_il timestamp with time zone not null default now(),
  concluso_il timestamp with time zone,
  esito text not null default 'in corso'::text,
  base_id bigint,
  tabelle integer,
  righe_nuove bigint not null default 0,
  righe_eliminate bigint not null default 0,
  byte bigint not null default 0,
  nota text,
  constraint backup_esecuzioni_tipo_check CHECK ((tipo = ANY (ARRAY['completo'::text, 'incrementale'::text]))),
  constraint backup_esecuzioni_pkey PRIMARY KEY (id)
);
alter table public.backup_esecuzioni enable row level security;

create table if not exists public.backup_righe (
  id bigint not null default nextval('backup_righe_id_seq'::regclass),
  esecuzione_id bigint not null,
  tabella text not null,
  hash text not null,
  dati jsonb,
  eliminata boolean not null default false,
  constraint backup_righe_esecuzione_id_fkey FOREIGN KEY (esecuzione_id) REFERENCES backup_esecuzioni(id) ON DELETE CASCADE,
  constraint backup_righe_pkey PRIMARY KEY (id)
);
alter table public.backup_righe enable row level security;

create table if not exists public.biblioteca (
  id uuid not null default gen_random_uuid(),
  titolo text not null,
  categoria text not null default 'altro'::text,
  autore text,
  anno integer,
  descrizione text,
  visibilita text not null default 'ufficio'::text,
  file_path text not null,
  file_nome text not null,
  file_tipo text,
  dimensione_originale bigint,
  dimensione bigint,
  compresso boolean not null default false,
  creato_il timestamp with time zone not null default now(),
  creato_da uuid default auth.uid(),
  constraint biblioteca_categoria_check CHECK ((categoria = ANY (ARRAY['libro'::text, 'pubblicazione'::text, 'foto'::text, 'documento'::text, 'altro'::text]))),
  constraint biblioteca_visibilita_check CHECK ((visibilita = ANY (ARRAY['ufficio'::text, 'fratelli'::text]))),
  constraint biblioteca_pkey PRIMARY KEY (id)
);
alter table public.biblioteca enable row level security;

create table if not exists public.elenco_cariche (
  nome text not null,
  ordine integer not null default 100,
  constraint elenco_cariche_pkey PRIMARY KEY (nome)
);
alter table public.elenco_cariche enable row level security;

create table if not exists public.cariche_storico (
  id uuid not null default gen_random_uuid(),
  fratello_id uuid not null,
  carica text not null,
  anno_dal integer,
  anno_al integer,
  note text,
  constraint cariche_storico_check CHECK (((anno_dal IS NULL) OR (anno_al IS NULL) OR (anno_al >= anno_dal))),
  constraint cariche_storico_carica_fkey FOREIGN KEY (carica) REFERENCES elenco_cariche(nome),
  constraint cariche_storico_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE CASCADE,
  constraint cariche_storico_pkey PRIMARY KEY (id)
);
alter table public.cariche_storico enable row level security;

create table if not exists public.conto_saldi (
  id uuid not null default gen_random_uuid(),
  data date not null,
  saldo numeric(12,2) not null,
  fonte text,
  created_at timestamp with time zone not null default now(),
  conto text not null default 'BancoPosta'::text,
  constraint conto_saldi_pkey PRIMARY KEY (id),
  constraint conto_saldi_conto_data_key UNIQUE (conto, data)
);
alter table public.conto_saldi enable row level security;

create table if not exists public.cronologia_modifiche (
  id bigint not null generated always as identity,
  quando timestamp with time zone not null default now(),
  utente uuid,
  tabella text not null,
  operazione text not null,
  riga_id text,
  prima jsonb,
  dopo jsonb,
  constraint cronologia_modifiche_pkey PRIMARY KEY (id)
);
alter table public.cronologia_modifiche enable row level security;

create table if not exists public.documenti (
  id uuid not null default gen_random_uuid(),
  bussante_id uuid,
  fratello_id uuid,
  tipo tipo_documento not null,
  nome_file text not null,
  percorso text not null,
  mime text,
  dimensione bigint,
  note text,
  caricato_da uuid default auth.uid(),
  creato_il timestamp with time zone not null default now(),
  constraint documenti_check CHECK ((num_nonnulls(bussante_id, fratello_id) = 1)),
  constraint documenti_bussante_id_fkey FOREIGN KEY (bussante_id) REFERENCES bussanti(id) ON DELETE CASCADE,
  constraint documenti_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE CASCADE,
  constraint documenti_pkey PRIMARY KEY (id),
  constraint documenti_percorso_key UNIQUE (percorso)
);
alter table public.documenti enable row level security;

create table if not exists public.elezioni (
  id uuid not null default gen_random_uuid(),
  anno_massonico integer not null,
  data_elezione date,
  tornata_id uuid,
  nulla_osta_data date,
  nulla_osta_note text,
  dati jsonb not null default '{}'::jsonb,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint elezioni_tornata_id_fkey FOREIGN KEY (tornata_id) REFERENCES tornate(id) ON DELETE SET NULL,
  constraint elezioni_pkey PRIMARY KEY (id),
  constraint elezioni_anno_massonico_key UNIQUE (anno_massonico)
);
alter table public.elezioni enable row level security;

create table if not exists public.fasce_eta (
  id uuid not null default gen_random_uuid(),
  eta_da integer not null,
  importo numeric(10,2) not null,
  descrizione text,
  aggiornato_il timestamp with time zone not null default now(),
  constraint fasce_eta_eta_da_check CHECK (((eta_da >= 0) AND (eta_da <= 120))),
  constraint fasce_eta_importo_check CHECK ((importo >= (0)::numeric)),
  constraint fasce_eta_pkey PRIMARY KEY (id),
  constraint fasce_eta_eta_da_key UNIQUE (eta_da)
);
alter table public.fasce_eta enable row level security;

create table if not exists public.lavori (
  id uuid not null default gen_random_uuid(),
  titolo text not null,
  tema text,
  tipo text not null default 'tavola'::text,
  fratello_id uuid,
  autore_esterno text,
  grado_autore text,
  grado_tornata text,
  tornata_id uuid,
  data_assegnazione date default CURRENT_DATE,
  data_consegna_prevista date,
  data_presentazione date,
  data_discussione date,
  stato text not null default 'assegnato'::text,
  note text,
  file_path text,
  file_nome text,
  file_tipo text,
  file_dimensione bigint,
  created_by uuid default auth.uid(),
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  caricata_da uuid,
  constraint lavori_grado_autore_check CHECK ((grado_autore = ANY (ARRAY['apprendista'::text, 'compagno'::text, 'maestro'::text]))),
  constraint lavori_grado_tornata_check CHECK ((grado_tornata = ANY (ARRAY['apprendista'::text, 'compagno'::text, 'maestro'::text]))),
  constraint lavori_stato_check CHECK ((stato = ANY (ARRAY['assegnato'::text, 'in_preparazione'::text, 'consegnato'::text, 'presentato'::text, 'archiviato'::text]))),
  constraint lavori_tipo_check CHECK ((tipo = ANY (ARRAY['tavola'::text, 'formazione'::text, 'relazione'::text, 'altro'::text]))),
  constraint lavori_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE SET NULL,
  constraint lavori_tornata_id_fkey FOREIGN KEY (tornata_id) REFERENCES tornate(id) ON DELETE SET NULL,
  constraint lavori_caricata_da_fkey FOREIGN KEY (caricata_da) REFERENCES fratelli(id) ON DELETE SET NULL,
  constraint lavori_pkey PRIMARY KEY (id)
);
alter table public.lavori enable row level security;

create table if not exists public.loggia (
  id boolean not null default true,
  nome text,
  numero text,
  oriente text,
  aggiornato_il timestamp with time zone not null default now(),
  constraint loggia_id_check CHECK (id),
  constraint loggia_pkey PRIMARY KEY (id)
);
alter table public.loggia enable row level security;

create table if not exists public.modelli_messaggio (
  id uuid not null default gen_random_uuid(),
  codice text not null,
  nome text not null,
  categoria categoria_messaggio not null,
  oggetto text not null,
  corpo text not null,
  campi jsonb not null default '[]'::jsonb,
  attivo boolean not null default true,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint modelli_messaggio_pkey PRIMARY KEY (id),
  constraint modelli_messaggio_codice_key UNIQUE (codice)
);
alter table public.modelli_messaggio enable row level security;

create table if not exists public.messaggi (
  id uuid not null default gen_random_uuid(),
  modello_id uuid,
  categoria categoria_messaggio not null,
  oggetto text not null,
  corpo text not null,
  valori jsonb not null default '{}'::jsonb,
  stato stato_messaggio not null default 'bozza'::stato_messaggio,
  canale text,
  creato_da uuid default auth.uid(),
  approvato_da uuid,
  approvato_il timestamp with time zone,
  inviato_il timestamp with time zone,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint messaggi_modello_id_fkey FOREIGN KEY (modello_id) REFERENCES modelli_messaggio(id) ON DELETE SET NULL,
  constraint messaggi_pkey PRIMARY KEY (id)
);
alter table public.messaggi enable row level security;

create table if not exists public.messaggi_destinatari (
  id uuid not null default gen_random_uuid(),
  messaggio_id uuid not null,
  fratello_id uuid,
  email text not null,
  esito text,
  constraint messaggi_destinatari_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE SET NULL,
  constraint messaggi_destinatari_messaggio_id_fkey FOREIGN KEY (messaggio_id) REFERENCES messaggi(id) ON DELETE CASCADE,
  constraint messaggi_destinatari_pkey PRIMARY KEY (id),
  constraint messaggi_destinatari_messaggio_id_fratello_id_key UNIQUE (messaggio_id, fratello_id)
);
alter table public.messaggi_destinatari enable row level security;

create table if not exists public.modelli_loggia (
  id uuid not null default gen_random_uuid(),
  categoria text not null default 'altro'::text,
  nome text not null,
  descrizione text,
  file_path text not null,
  file_nome text,
  mime text,
  dimensione bigint,
  creato_il timestamp with time zone not null default now(),
  creato_da uuid default auth.uid(),
  constraint modelli_loggia_pkey PRIMARY KEY (id)
);
alter table public.modelli_loggia enable row level security;

create table if not exists public.caselle_rinnovi (
  id uuid not null default gen_random_uuid(),
  tipo text not null,
  nome text not null,
  indirizzo text,
  gestore text,
  scadenza date,
  rinnovo_automatico boolean not null default false,
  preavviso_giorni integer not null default 30,
  recapiti_recupero text,
  due_passaggi boolean not null default false,
  ultimo_cambio_password date,
  custodia_credenziali text,
  chi_accede text,
  note text,
  attivo boolean not null default true,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  creato_da uuid default auth.uid(),
  constraint caselle_rinnovi_pkey primary key (id),
  constraint caselle_rinnovi_tipo_check check (tipo = any (array['pec'::text, 'peo'::text, 'dominio'::text, 'firma'::text, 'altro'::text])),
  constraint caselle_rinnovi_preavviso_check check (preavviso_giorni between 0 and 365)
);
alter table public.caselle_rinnovi enable row level security;

create table if not exists public.segreteria_attivita (
  id uuid not null default gen_random_uuid(),
  data date not null default current_date,
  oggetto text not null,
  destinatario text,
  ricorrente text,
  anno_riferimento integer,
  stato text not null default 'aperta',
  prossimo_adempimento text,
  attesa_da text,
  scadenza date,
  rif_archivio text,
  note text,
  chiusa_il date,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  creato_da uuid default auth.uid(),
  constraint segreteria_attivita_pkey primary key (id),
  constraint segreteria_attivita_stato_check check (stato = any (array['aperta'::text, 'attesa'::text, 'chiusa'::text]))
);
alter table public.segreteria_attivita enable row level security;

create table if not exists public.originali_cartacei (
  id uuid not null default gen_random_uuid(),
  cartellina text not null,
  descrizione text not null,
  riferimento text,
  data_ricezione date,
  stato text not null default 'in_archivio'::text,
  destinatario text,
  data_uscita date,
  rientro_previsto date,
  copia_in_cartellina boolean not null default false,
  scansionato boolean not null default false,
  note text,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  creato_da uuid default auth.uid(),
  constraint originali_cartacei_cartellina_check CHECK ((cartellina = ANY (ARRAY['bussanti'::text, 'regolarizzazioni'::text, 'assemblee_goi'::text, 'elezioni'::text, 'associazione'::text, 'passaggi_grado'::text]))),
  constraint originali_cartacei_stato_check CHECK ((stato = ANY (ARRAY['in_archivio'::text, 'prelevato'::text, 'trasmesso'::text]))),
  constraint originali_cartacei_uscita_check CHECK (((stato = 'in_archivio'::text) OR ((destinatario IS NOT NULL) AND (data_uscita IS NOT NULL)))),
  constraint originali_cartacei_pkey PRIMARY KEY (id)
);
alter table public.originali_cartacei enable row level security;

create table if not exists public.segreteria_eventi (
  id uuid not null default gen_random_uuid(),
  attivita_id uuid not null,
  data date not null default current_date,
  tipo text not null,
  descrizione text,
  mezzo text,
  creato_il timestamp with time zone not null default now(),
  creato_da uuid default auth.uid(),
  constraint segreteria_eventi_pkey primary key (id),
  constraint segreteria_eventi_attivita_fkey foreign key (attivita_id) references public.segreteria_attivita(id) on delete cascade,
  constraint segreteria_eventi_tipo_check check (tipo = any (array['invio'::text, 'riscontro'::text, 'sollecito'::text, 'documento'::text, 'nota'::text]))
);
alter table public.segreteria_eventi enable row level security;

create table if not exists public.originali_movimenti (
  id uuid not null default gen_random_uuid(),
  originale_id uuid not null,
  data date not null,
  evento text not null,
  destinatario text,
  rientro_previsto date,
  note text,
  creato_il timestamp with time zone not null default now(),
  creato_da uuid default auth.uid(),
  constraint originali_movimenti_evento_check CHECK ((evento = ANY (ARRAY['prelievo'::text, 'trasmissione'::text, 'rientro'::text]))),
  constraint originali_movimenti_originale_fkey FOREIGN KEY (originale_id) REFERENCES originali_cartacei(id) ON DELETE CASCADE,
  constraint originali_movimenti_pkey PRIMARY KEY (id)
);
alter table public.originali_movimenti enable row level security;

create table if not exists public.parametri_quote (
  id boolean not null default true,
  eta_giorno integer not null default 1,
  eta_mese integer not null default 1,
  aggiornato_il timestamp with time zone not null default now(),
  constraint parametri_quote_eta_giorno_check CHECK (((eta_giorno >= 1) AND (eta_giorno <= 31))),
  constraint parametri_quote_eta_mese_check CHECK (((eta_mese >= 1) AND (eta_mese <= 12))),
  constraint parametri_quote_id_check CHECK (id),
  constraint parametri_quote_pkey PRIMARY KEY (id)
);
alter table public.parametri_quote enable row level security;

create table if not exists public.passaggi_grado (
  id uuid not null default gen_random_uuid(),
  fratello_id uuid not null,
  grado grado_massonico not null,
  anno integer,
  data date,
  constraint passaggi_grado_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE CASCADE,
  constraint passaggi_grado_pkey PRIMARY KEY (id)
);
alter table public.passaggi_grado enable row level security;

create table if not exists public.voci_quota (
  id uuid not null default gen_random_uuid(),
  codice text not null,
  nome text not null,
  personale boolean not null default true,
  tipo_importo text not null,
  importo_fisso numeric(10,2),
  gradi_applicabili text[],
  attiva boolean not null default true,
  note text,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  esenzione_eta_sotto integer,
  esenzione_importo numeric(10,2),
  constraint voce_fisso_ha_importo CHECK (((tipo_importo <> 'fisso'::text) OR (importo_fisso IS NOT NULL))),
  constraint voci_quota_importo_fisso_check CHECK (((importo_fisso IS NULL) OR (importo_fisso >= (0)::numeric))),
  constraint voci_quota_tipo_importo_check CHECK ((tipo_importo = ANY (ARRAY['fisso'::text, 'per_eta'::text, 'libero'::text]))),
  constraint voci_quota_pkey PRIMARY KEY (id),
  constraint voci_quota_codice_key UNIQUE (codice)
);
alter table public.voci_quota enable row level security;

create table if not exists public.piano_rate (
  id uuid not null default gen_random_uuid(),
  voce_id uuid not null,
  modalita text not null,
  rata_n integer not null,
  giorno integer not null,
  mese integer not null,
  percentuale numeric(5,2) not null,
  constraint piano_rate_giorno_check CHECK (((giorno >= 1) AND (giorno <= 31))),
  constraint piano_rate_mese_check CHECK (((mese >= 1) AND (mese <= 12))),
  constraint piano_rate_modalita_check CHECK ((modalita = ANY (ARRAY['unica'::text, 'due_rate'::text]))),
  constraint piano_rate_percentuale_check CHECK (((percentuale > (0)::numeric) AND (percentuale <= (100)::numeric))),
  constraint piano_rate_rata_n_check CHECK ((rata_n >= 1)),
  constraint piano_rate_voce_id_fkey FOREIGN KEY (voce_id) REFERENCES voci_quota(id) ON DELETE CASCADE,
  constraint piano_rate_pkey PRIMARY KEY (id),
  constraint piano_rate_voce_id_modalita_rata_n_key UNIQUE (voce_id, modalita, rata_n)
);
alter table public.piano_rate enable row level security;

create table if not exists public.pratiche (
  id uuid not null default gen_random_uuid(),
  procedura text not null,
  titolo text not null,
  rif_tipo text,
  rif_id text,
  rif_nome text,
  stato text not null default 'in_corso'::text,
  creata_il timestamp with time zone not null default now(),
  creata_da uuid default auth.uid(),
  chiusa_il timestamp with time zone,
  constraint pratiche_procedura_check CHECK ((procedura = ANY (ARRAY['bussante'::text, 'grado'::text, 'exeat'::text, 'consegne'::text]))),
  constraint pratiche_rif_tipo_check CHECK ((rif_tipo = ANY (ARRAY['bussante'::text, 'fratello'::text]))),
  constraint pratiche_stato_check CHECK ((stato = ANY (ARRAY['in_corso'::text, 'conclusa'::text, 'annullata'::text]))),
  constraint pratiche_pkey PRIMARY KEY (id)
);
alter table public.pratiche enable row level security;

create table if not exists public.pratiche_date (
  pratica_id uuid not null,
  chiave text not null,
  valore text not null,
  constraint pratiche_date_pratica_id_fkey FOREIGN KEY (pratica_id) REFERENCES pratiche(id) ON DELETE CASCADE,
  constraint pratiche_date_pkey PRIMARY KEY (pratica_id, chiave)
);
alter table public.pratiche_date enable row level security;

create table if not exists public.pratiche_passi (
  pratica_id uuid not null,
  indice integer not null,
  data_fatto date not null default CURRENT_DATE,
  fatto_da uuid default auth.uid(),
  constraint pratiche_passi_pratica_id_fkey FOREIGN KEY (pratica_id) REFERENCES pratiche(id) ON DELETE CASCADE,
  constraint pratiche_passi_pkey PRIMARY KEY (pratica_id, indice)
);
alter table public.pratiche_passi enable row level security;

create table if not exists public.verbali (
  id uuid not null default gen_random_uuid(),
  data date not null,
  grado text not null,
  presenti integer not null default 0,
  ospiti text,
  testo text,
  dati jsonb,
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  creato_da uuid default auth.uid(),
  constraint verbali_grado_check CHECK ((grado = ANY (ARRAY['apprendista'::text, 'compagno'::text, 'maestro'::text]))),
  constraint verbali_pkey PRIMARY KEY (id),
  constraint verbali_data_grado_key UNIQUE (data, grado)
);
alter table public.verbali enable row level security;

create table if not exists public.presenze_verbale (
  id bigint not null generated always as identity,
  verbale_id uuid not null,
  fratello_id text not null,
  esito text not null,
  constraint presenze_verbale_esito_check CHECK ((esito = ANY (ARRAY['presente'::text, 'giustificato'::text, 'assente'::text]))),
  constraint presenze_verbale_verbale_id_fkey FOREIGN KEY (verbale_id) REFERENCES verbali(id) ON DELETE CASCADE,
  constraint presenze_verbale_pkey PRIMARY KEY (id),
  constraint presenze_verbale_verbale_id_fratello_id_key UNIQUE (verbale_id, fratello_id)
);
alter table public.presenze_verbale enable row level security;

create table if not exists public.profili (
  user_id uuid not null,
  ruolo ruolo_app not null,
  nome_visualizzato text,
  fratello_id uuid,
  constraint profili_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE SET NULL,
  constraint profili_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint profili_pkey PRIMARY KEY (user_id)
);
alter table public.profili enable row level security;

create table if not exists public.push_chiavi (
  id integer not null default 1,
  pubblica text not null,
  privata text not null,
  creato_il timestamp with time zone not null default now(),
  segreto_cron text,
  constraint push_chiavi_id_check CHECK ((id = 1)),
  constraint push_chiavi_pkey PRIMARY KEY (id)
);
alter table public.push_chiavi enable row level security;

create table if not exists public.push_inviati (
  chiave text not null,
  inviato_il timestamp with time zone not null default now(),
  constraint push_inviati_pkey PRIMARY KEY (chiave)
);
alter table public.push_inviati enable row level security;

create table if not exists public.push_iscrizioni (
  endpoint text not null,
  user_id uuid not null default auth.uid(),
  chiavi jsonb not null,
  dispositivo text,
  creato_il timestamp with time zone not null default now(),
  constraint push_iscrizioni_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint push_iscrizioni_pkey PRIMARY KEY (endpoint)
);
alter table public.push_iscrizioni enable row level security;

create table if not exists public.registro_attivita (
  id bigint not null default nextval('registro_attivita_id_seq'::regclass),
  quando timestamp with time zone not null default now(),
  utente_id uuid,
  utente_email text,
  tabella text not null,
  operazione text not null,
  riga_id text,
  prima jsonb,
  dopo jsonb,
  constraint registro_attivita_operazione_check CHECK ((operazione = ANY (ARRAY['inserimento'::text, 'modifica'::text, 'eliminazione'::text]))),
  constraint registro_attivita_pkey PRIMARY KEY (id)
);
alter table public.registro_attivita enable row level security;

create table if not exists public.scadenze (
  id uuid not null default gen_random_uuid(),
  voce_id uuid not null,
  fratello_id uuid not null,
  anno integer not null,
  rata_n integer not null default 1,
  rate_totali integer not null default 1,
  eta_calcolata integer,
  importo_base numeric(10,2) not null,
  sconto numeric(10,2) not null default 0,
  importo_dovuto numeric(10,2) generated always as (GREATEST((importo_base - sconto), (0)::numeric)) stored,
  data_scadenza date,
  motivo_eccezione text,
  note text,
  creato_da uuid default auth.uid(),
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint scadenze_anno_check CHECK (((anno >= 2000) AND (anno <= 2100))),
  constraint scadenze_check CHECK ((rata_n <= rate_totali)),
  constraint scadenze_importo_base_check CHECK ((importo_base >= (0)::numeric)),
  constraint scadenze_rata_n_check CHECK ((rata_n >= 1)),
  constraint scadenze_rate_totali_check CHECK ((rate_totali >= 1)),
  constraint scadenze_sconto_check CHECK ((sconto >= (0)::numeric)),
  constraint scadenze_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE RESTRICT,
  constraint scadenze_voce_id_fkey FOREIGN KEY (voce_id) REFERENCES voci_quota(id),
  constraint scadenze_pkey PRIMARY KEY (id),
  constraint scadenze_voce_id_fratello_id_anno_rata_n_key UNIQUE (voce_id, fratello_id, anno, rata_n)
);
alter table public.scadenze enable row level security;

create table if not exists public.versamenti (
  id uuid not null default gen_random_uuid(),
  data_versamento date not null,
  voce_id uuid not null,
  fratello_id uuid,
  anno integer not null,
  importo numeric(10,2) not null,
  scadenza_id uuid,
  modalita text,
  riferimento text,
  movimento_id uuid,
  note text,
  creato_da uuid default auth.uid(),
  creato_il timestamp with time zone not null default now(),
  aggiornato_il timestamp with time zone not null default now(),
  constraint versamenti_anno_check CHECK (((anno >= 2000) AND (anno <= 2100))),
  constraint versamenti_importo_check CHECK ((importo > (0)::numeric)),
  constraint versamenti_modalita_check CHECK ((modalita = ANY (ARRAY['contanti'::text, 'bonifico'::text, 'carta'::text, 'assegno'::text, 'altro'::text]))),
  constraint versamenti_fratello_id_fkey FOREIGN KEY (fratello_id) REFERENCES fratelli(id) ON DELETE RESTRICT,
  constraint versamenti_movimento_id_fkey FOREIGN KEY (movimento_id) REFERENCES conto_movimenti(id) ON DELETE SET NULL,
  constraint versamenti_scadenza_id_fkey FOREIGN KEY (scadenza_id) REFERENCES scadenze(id) ON DELETE RESTRICT,
  constraint versamenti_voce_id_fkey FOREIGN KEY (voce_id) REFERENCES voci_quota(id),
  constraint versamenti_pkey PRIMARY KEY (id)
);
alter table public.versamenti enable row level security;

CREATE INDEX IF NOT EXISTS agape_adesioni_tornata_idx ON public.agape_adesioni USING btree (tornata_id);

CREATE INDEX IF NOT EXISTS agape_ospiti_tornata_idx ON public.agape_ospiti USING btree (tornata_id);

CREATE INDEX IF NOT EXISTS agape_pagamenti_movimento_idx ON public.agape_pagamenti USING btree (movimento_id);

CREATE INDEX IF NOT EXISTS agape_pagamenti_tornata_idx ON public.agape_pagamenti USING btree (tornata_id);

CREATE INDEX IF NOT EXISTS agape_pagamenti_versamento_idx ON public.agape_pagamenti USING btree (versamento_id);

CREATE INDEX IF NOT EXISTS backup_righe_esec_idx ON public.backup_righe USING btree (esecuzione_id, tabella);

CREATE INDEX IF NOT EXISTS backup_righe_hash_idx ON public.backup_righe USING btree (tabella, hash);

CREATE INDEX IF NOT EXISTS bussanti_cf_idx ON public.bussanti USING btree (codice_fiscale);

CREATE INDEX IF NOT EXISTS bussanti_cognome_idx ON public.bussanti USING btree (cognome, nome);

CREATE INDEX IF NOT EXISTS cariche_storico_fratello_id_idx ON public.cariche_storico USING btree (fratello_id);

CREATE INDEX IF NOT EXISTS conto_movimenti_bussante_idx ON public.conto_movimenti USING btree (bussante_id);

CREATE INDEX IF NOT EXISTS conto_movimenti_categoria_idx ON public.conto_movimenti USING btree (categoria_id);

CREATE INDEX IF NOT EXISTS conto_movimenti_conto_idx ON public.conto_movimenti USING btree (conto, data_operazione);

CREATE INDEX IF NOT EXISTS conto_movimenti_data_idx ON public.conto_movimenti USING btree (data_operazione);

CREATE INDEX IF NOT EXISTS conto_movimenti_evento_idx ON public.conto_movimenti USING btree (evento_id);

CREATE INDEX IF NOT EXISTS documenti_bussante_idx ON public.documenti USING btree (bussante_id);

CREATE INDEX IF NOT EXISTS documenti_fratello_idx ON public.documenti USING btree (fratello_id);

CREATE UNIQUE INDEX IF NOT EXISTS eventi_conto_tornata_uq ON public.eventi_conto USING btree (tornata_id) WHERE (tornata_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS lavori_fratello_idx ON public.lavori USING btree (fratello_id);

CREATE INDEX IF NOT EXISTS lavori_stato_idx ON public.lavori USING btree (stato);

CREATE INDEX IF NOT EXISTS lavori_tornata_idx ON public.lavori USING btree (tornata_id);

CREATE INDEX IF NOT EXISTS messaggi_destinatari_messaggio_id_idx ON public.messaggi_destinatari USING btree (messaggio_id);

create index if not exists caselle_rinnovi_scadenza_idx on public.caselle_rinnovi (attivo, scadenza);
create index if not exists segreteria_attivita_data_idx on public.segreteria_attivita (data desc);
create index if not exists segreteria_attivita_ricorrente_idx on public.segreteria_attivita (ricorrente, anno_riferimento);
create index if not exists segreteria_eventi_attivita_idx on public.segreteria_eventi (attivita_id, data);
CREATE INDEX IF NOT EXISTS originali_cartacei_cartellina_idx ON public.originali_cartacei USING btree (cartellina, stato);

CREATE INDEX IF NOT EXISTS originali_movimenti_originale_idx ON public.originali_movimenti USING btree (originale_id, data);

CREATE INDEX IF NOT EXISTS passaggi_grado_fratello_id_idx ON public.passaggi_grado USING btree (fratello_id);

CREATE INDEX IF NOT EXISTS pratiche_rif_idx ON public.pratiche USING btree (rif_tipo, rif_id);

CREATE INDEX IF NOT EXISTS pratiche_stato_idx ON public.pratiche USING btree (stato);

CREATE INDEX IF NOT EXISTS presenze_verbale_fratello_idx ON public.presenze_verbale USING btree (fratello_id);

CREATE INDEX IF NOT EXISTS registro_attivita_quando_idx ON public.registro_attivita USING btree (quando DESC);

CREATE INDEX IF NOT EXISTS registro_attivita_tabella_idx ON public.registro_attivita USING btree (tabella, quando DESC);

CREATE INDEX IF NOT EXISTS scadenze_fratello_idx ON public.scadenze USING btree (fratello_id, anno);

CREATE INDEX IF NOT EXISTS tornate_data_idx ON public.tornate USING btree (data);

CREATE INDEX IF NOT EXISTS versamenti_fratello_idx ON public.versamenti USING btree (fratello_id, anno);

CREATE INDEX IF NOT EXISTS versamenti_scadenza_idx ON public.versamenti USING btree (scadenza_id);

set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public._ripristino_confronta(p_esec bigint, p_tabella text, p_campioni boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_pk text[]; v_ele int; v_mod int; v_nuo int; v_inv int; v_ce jsonb := '[]'; v_cm jsonb := '[]';
begin
  v_pk := public._ripristino_prepara(p_esec, p_tabella);
  select count(*) into v_ele from _rk_bk b where not exists (select 1 from _rk_cur c where c.chiave = b.chiave);
  select count(*) into v_mod from _rk_bk b join _rk_cur c on c.chiave = b.chiave where b.hash <> c.hash;
  select count(*) into v_nuo from _rk_cur c where not exists (select 1 from _rk_bk b where b.chiave = c.chiave);
  select count(*) into v_inv from _rk_bk b join _rk_cur c on c.chiave = b.chiave where b.hash = c.hash;
  if p_campioni then
    select coalesce(jsonb_agg(x.dati), '[]') into v_ce
    from (select b.dati from _rk_bk b where not exists (select 1 from _rk_cur c where c.chiave = b.chiave) limit 5) x;
    select coalesce(jsonb_agg(jsonb_build_object('prima', x.bd, 'ora', x.cd)), '[]') into v_cm
    from (select b.dati as bd, c.dati as cd from _rk_bk b join _rk_cur c on c.chiave = b.chiave where b.hash <> c.hash limit 5) x;
  end if;
  return jsonb_build_object('eliminate', v_ele, 'modificate', v_mod, 'nuove', v_nuo, 'invariate', v_inv,
                            'con_chiave', cardinality(v_pk) > 0, 'esempi_eliminate', v_ce, 'esempi_modificate', v_cm);
end;
$function$
;

CREATE OR REPLACE FUNCTION public._ripristino_prepara(p_esec bigint, p_tabella text)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_pk text[]; v_nonpk text[];
begin
  perform public._tabella_ok(p_tabella);
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}') into v_pk
  from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
  where i.indrelid = ('public.' || quote_ident(p_tabella))::regclass and i.indisprimary;
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}') into v_nonpk
  from pg_attribute a
  where a.attrelid = ('public.' || quote_ident(p_tabella))::regclass and a.attnum > 0 and not a.attisdropped
    and not (a.attname::text = any (v_pk));
  if cardinality(v_pk) = 0 then v_nonpk := '{}'; end if;     -- senza chiave primaria la chiave è la riga intera

  drop table if exists _rk_cur;
  drop table if exists _rk_bk;
  execute format('create temp table _rk_cur on commit drop as select (to_jsonb(x) - %L::text[]) as chiave, md5(to_jsonb(x)::text) as hash, to_jsonb(x) as dati from public.%I x', v_nonpk, p_tabella);
  create temp table _rk_bk on commit drop as
    select (s.dati - v_nonpk) as chiave, s.hash, s.dati from public._ripristino_stato(p_esec, p_tabella) s;
  return v_pk;
end;
$function$
;

CREATE OR REPLACE FUNCTION public._ripristino_stato(p_esec bigint, p_tabella text)
 RETURNS TABLE(hash text, dati jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with run as (
    select id, case when tipo = 'completo' then id else base_id end as base
    from public.backup_esecuzioni where id = p_esec and esito = 'riuscito'
  ),
  catena as (
    select e.id from public.backup_esecuzioni e, run
    where e.esito = 'riuscito' and (e.id = run.base or e.base_id = run.base) and e.id <= run.id
  ),
  stato as (
    select r.hash from public.backup_righe r join catena c on c.id = r.esecuzione_id
    where r.tabella = p_tabella
    group by r.hash
    having sum(case when r.eliminata then -1 else 1 end) > 0
  )
  select s.hash,
         (select r2.dati from public.backup_righe r2 join catena c2 on c2.id = r2.esecuzione_id
          where r2.tabella = p_tabella and r2.hash = s.hash and not r2.eliminata
          order by r2.id limit 1)
  from stato s;
$function$
;

CREATE OR REPLACE FUNCTION public._tabella_ok(p_tabella text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if p_tabella is null or p_tabella !~ '^[a-z_][a-z0-9_]*$' or p_tabella like 'backup\_%' or p_tabella = 'registro_attivita'
     or not exists (select 1 from pg_tables where schemaname = 'public' and tablename = p_tabella) then
    raise exception 'Tabella non valida: %', p_tabella;
  end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.aderisci_agape(p_tornata uuid, p_partecipa boolean, p_ospiti integer DEFAULT 0, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_fr uuid := public.fratello_mio();
  t public.tornate%rowtype;
begin
  if v_fr is null then raise exception 'Il tuo accesso non è collegato a una scheda di Fratello'; end if;
  select * into t from public.tornate where id = p_tornata;
  if not found then raise exception 'Tornata non trovata'; end if;
  if not (t.tipo = 'agape' or t.con_agape) then raise exception 'Per questa tornata non è prevista un''agape'; end if;
  if t.stato = 'annullata' then raise exception 'La tornata è stata annullata'; end if;
  if t.data < current_date then raise exception 'L''agape si è già svolta'; end if;
  if t.adesioni_entro is not null and current_date > t.adesioni_entro then
    raise exception 'Le adesioni si sono chiuse il %: rivolgiti al Segretario', to_char(t.adesioni_entro, 'DD/MM/YYYY');
  end if;
  insert into public.agape_adesioni (tornata_id, fratello_id, partecipa, ospiti, note, risposta_da)
  values (p_tornata, v_fr, p_partecipa, case when p_partecipa then greatest(0, least(coalesce(p_ospiti, 0), 20)) else 0 end,
          nullif(trim(coalesce(p_note, '')), ''), 'fratello')
  on conflict (tornata_id, fratello_id) do update
    set partecipa = excluded.partecipa, ospiti = excluded.ospiti, note = excluded.note, risposta_da = 'fratello';
end $function$
;

CREATE OR REPLACE FUNCTION public.agape_aggiornato()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin new.aggiornato_il := now(); return new; end $function$
;

CREATE OR REPLACE FUNCTION public.agape_ospiti_aggiornato()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin new.aggiornato_il := now(); return new; end $function$
;

CREATE OR REPLACE FUNCTION public.agape_pagamenti_aggiornato()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin new.aggiornato_il := now(); return new; end $function$
;

CREATE OR REPLACE FUNCTION public.anteprima_ripristino(p_esec bigint, p_tabella text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  t record; r jsonb := '{}'::jsonb;
begin
  if not public.lemmi_e_admin() then raise exception 'Solo l''amministratore'; end if;
  if not exists (select 1 from public.backup_esecuzioni where id = p_esec and esito = 'riuscito') then
    raise exception 'Backup non trovato';
  end if;
  if p_tabella is not null then
    return public._ripristino_confronta(p_esec, p_tabella, true);
  end if;
  for t in select tablename from pg_tables
           where schemaname = 'public' and tablename not like 'backup\_%' and tablename <> 'registro_attivita'
           order by tablename loop
    r := r || jsonb_build_object(t.tablename, public._ripristino_confronta(p_esec, t.tablename, false));
  end loop;
  return r;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.applica_uscita_fratello(p_fratello uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  f public.fratelli%rowtype;
  motivo text;
  n integer;
begin
  select * into f from public.fratelli where id = p_fratello;
  if not found or f.data_uscita is null or f.stato::text not in ('oriente_eterno', 'trasferito') then return 0; end if;
  motivo := case f.stato::text when 'oriente_eterno' then 'Passato all''Oriente Eterno il ' else 'Trasferito ad altra Loggia il ' end
            || to_char(f.data_uscita, 'DD/MM/YYYY');
  update public.scadenze s
     set sconto = s.importo_base, motivo_eccezione = motivo
   where s.fratello_id = f.id
     and (s.anno > extract(year from f.data_uscita)::int
          or (f.stato::text = 'oriente_eterno' and s.anno = extract(year from f.data_uscita)::int
              and s.data_scadenza is not null and s.data_scadenza > f.data_uscita))
     and (s.sconto <> s.importo_base or s.motivo_eccezione is distinct from motivo);
  get diagnostics n = row_count;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.approva_messaggio(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not coalesce(ruolo_corrente() in ('amministratore', 'venerabile'), false) then
    raise exception 'Operazione non consentita per il tuo ruolo';
  end if;
  update messaggi
     set stato = 'approvato', approvato_da = auth.uid(), approvato_il = now()
   where id = p_id and stato = 'in_approvazione';
  if not found then
    raise exception 'Il messaggio non è in attesa di approvazione';
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.biblioteca_file_mio(p_path text, p_proprietario text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.lemmi_ruolo_in('amministratore')
      or (public.puo_caricare_biblioteca()
          and (p_proprietario = auth.uid()::text
               or exists (select 1 from public.biblioteca b where b.file_path = p_path and b.creato_da = auth.uid())))
$function$
;

-- aggiornamento 67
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

CREATE OR REPLACE FUNCTION public.biblioteca_file_visibile(p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.lemmi_ruolo_in('amministratore', 'venerabile', 'segretario')
      or exists (select 1 from public.biblioteca b where b.file_path = p_path and b.creato_da = auth.uid())
      or (public.ruolo_corrente() is not null
          and exists (select 1 from public.biblioteca b where b.file_path = p_path and b.visibilita = 'fratelli'))
$function$
;

CREATE OR REPLACE FUNCTION public.collega_utente_fratello(p_user uuid, p_fratello text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t text;
begin
  if not public.lemmi_ruolo_in('amministratore') then raise exception 'Operazione riservata all''amministratore'; end if;
  select format_type(a.atttypid, a.atttypmod) into t
    from pg_attribute a where a.attrelid = 'public.profili'::regclass and a.attname = 'fratello_id' and not a.attisdropped;
  execute format('update public.profili set fratello_id = nullif(%L, '''')::%s where user_id = %L::uuid', coalesce(p_fratello, ''), t, p_user);
end $function$
;

CREATE OR REPLACE FUNCTION public.controlla_versamento()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v public.voci_quota%rowtype;
  s public.scadenze%rowtype;
begin
  select * into v from public.voci_quota where id = new.voce_id;
  if v.personale and new.fratello_id is null then
    raise exception 'La voce "%" è personale: indica il Fratello.', v.nome;
  end if;
  if not v.personale and new.fratello_id is not null then
    raise exception 'La voce "%" è collettiva: non va collegata a un Fratello.', v.nome;
  end if;
  if new.scadenza_id is not null then
    select * into s from public.scadenze where id = new.scadenza_id;
    if s.voce_id <> new.voce_id or s.fratello_id <> new.fratello_id or s.anno <> new.anno then
      raise exception 'Il versamento non corrisponde alla scadenza scelta (voce, Fratello o anno diversi).';
    end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.crea_scadenza_singola(p_voce_codice text, p_fratello uuid, p_anno integer, p_importo numeric DEFAULT NULL::numeric, p_data_scadenza date DEFAULT NULL::date, p_motivo_eccezione text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.voci_quota%rowtype;
  grado text;
  imp numeric(10,2);
  nuovo uuid;
  nascita date;
  eta integer;
  sconto_aut numeric(10,2) := 0;
  motivo_aut text := null;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'tesoriere') then
    raise exception 'Operazione riservata ad amministratore e Tesoriere.';
  end if;
  select * into v from public.voci_quota where codice = upper(p_voce_codice) and attiva;
  if not found then raise exception 'Voce "%" non trovata o non attiva.', p_voce_codice; end if;
  if not v.personale then
    raise exception 'La voce "%" è collettiva: i suoi incassi si registrano senza Fratello.', v.nome;
  end if;
  if v.tipo_importo = 'per_eta' then
    raise exception 'Per la voce "%" usa crea_scadenze_capitazione.', v.nome;
  end if;
  if v.gradi_applicabili is not null then
    select grado_attuale::text into grado from public.v_fratelli_completi where id = p_fratello;
    if grado is null or not exists (select 1 from unnest(v.gradi_applicabili) g where lower(g) = lower(grado)) then
      raise exception 'La voce "%" si applica solo ai gradi: %. Grado attuale del Fratello: %.',
        v.nome, array_to_string(v.gradi_applicabili, ', '), coalesce(grado, 'non indicato');
    end if;
  end if;
  imp := coalesce(p_importo, v.importo_fisso);
  if imp is null then raise exception 'Importo obbligatorio per la voce "%".', v.nome; end if;
  if v.importo_fisso is not null and imp <> v.importo_fisso and coalesce(trim(p_motivo_eccezione), '') = '' then
    raise exception 'L''importo è diverso da quello previsto (% €): indica il motivo dell''eccezione.', v.importo_fisso;
  end if;

  -- esenzione per età
  if v.esenzione_eta_sotto is not null then
    select data_nascita into nascita from public.fratelli where id = p_fratello;
    if nascita is not null then
      eta := extract(year from age(current_date, nascita))::integer;
      if eta < v.esenzione_eta_sotto then
        if v.esenzione_importo is null then
          sconto_aut := imp;
          motivo_aut := format('Esente: meno di %s anni', v.esenzione_eta_sotto);
        else
          sconto_aut := least(v.esenzione_importo, imp);
          motivo_aut := format('Quota esentata (%s €): meno di %s anni', v.esenzione_importo, v.esenzione_eta_sotto);
        end if;
      end if;
    end if;
  end if;

  insert into public.scadenze (voce_id, fratello_id, anno, importo_base, sconto, data_scadenza, motivo_eccezione, note)
  values (v.id, p_fratello, p_anno, imp, sconto_aut, p_data_scadenza,
          nullif(concat_ws(' · ', nullif(trim(p_motivo_eccezione), ''), motivo_aut), ''), p_note)
  returning id into nuovo;
  return nuovo;
end $function$
;

CREATE OR REPLACE FUNCTION public.crea_scadenze_capitazione(p_anno integer, p_modalita text DEFAULT 'unica'::text, p_stati text[] DEFAULT ARRAY['attivo'::text])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_voce public.voci_quota%rowtype;
  par public.parametri_quote%rowtype;
  rif date;
  r record;
  rt record;
  n_rate integer;
  somma numeric(10,2);
  eta integer;
  totale numeric(10,2);
  imp numeric(10,2);
  idx integer;
  nrow integer;
  creati integer := 0;
  senza_data integer := 0;
  senza_fascia integer := 0;
  altro_piano integer := 0;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'tesoriere') then
    raise exception 'Operazione riservata ad amministratore e Tesoriere.';
  end if;
  select * into v_voce from public.voci_quota where codice = 'CAPITAZIONE';
  if not found then raise exception 'Voce CAPITAZIONE non trovata.'; end if;
  select * into par from public.parametri_quote where id;
  select count(*), coalesce(sum(percentuale), 0) into n_rate, somma
    from public.piano_rate where voce_id = v_voce.id and modalita = p_modalita;
  if n_rate = 0 then raise exception 'Nessun piano rate "%" per la capitazione.', p_modalita; end if;
  if somma <> 100 then
    raise exception 'Le percentuali del piano "%" sommano % invece di 100.', p_modalita, somma;
  end if;
  rif := make_date(p_anno, par.eta_mese, par.eta_giorno);

  for r in
    select f.id, f.data_nascita from public.fratelli f
    where lower(f.stato::text) = any (select lower(x) from unnest(p_stati) as x)
       -- usciti nel corso dell'anno (Oriente Eterno, trasferiti): la quota dell'anno resta dovuta secondo le regole d'uscita
       or (f.stato::text in ('oriente_eterno', 'trasferito') and f.data_uscita >= make_date(p_anno, 1, 1))
  loop
    if r.data_nascita is null then senza_data := senza_data + 1; continue; end if;
    if exists (select 1 from public.scadenze s
               where s.voce_id = v_voce.id and s.fratello_id = r.id and s.anno = p_anno and s.rate_totali <> n_rate) then
      altro_piano := altro_piano + 1; continue;
    end if;
    eta := extract(year from age(rif, r.data_nascita))::integer;
    select importo into totale from public.fasce_eta where eta_da <= eta order by eta_da desc limit 1;
    if totale is null then senza_fascia := senza_fascia + 1; continue; end if;
    somma := 0; idx := 0;
    for rt in select * from public.piano_rate where voce_id = v_voce.id and modalita = p_modalita order by rata_n loop
      idx := idx + 1;
      if idx = n_rate then imp := totale - somma;
      else imp := round(totale * rt.percentuale / 100, 2); somma := somma + imp;
      end if;
      insert into public.scadenze (voce_id, fratello_id, anno, rata_n, rate_totali, eta_calcolata, importo_base, data_scadenza)
      values (v_voce.id, r.id, p_anno, rt.rata_n, n_rate, eta, imp, make_date(p_anno, rt.mese, rt.giorno))
      on conflict (voce_id, fratello_id, anno, rata_n) do nothing;
      get diagnostics nrow = row_count;
      creati := creati + nrow;
    end loop;
  end loop;

  -- regole d'uscita: per l'Oriente Eterno si annullano le rate successive alla data
  perform public.applica_uscita_fratello(x.id) from public.fratelli x
   where x.stato::text in ('oriente_eterno', 'trasferito') and x.data_uscita is not null;

  return jsonb_build_object('scadenze_create', creati, 'senza_data_nascita', senza_data,
                            'senza_fascia', senza_fascia, 'con_altro_piano_rate', altro_piano);
end $function$
;

CREATE OR REPLACE FUNCTION public.elimina_utente_sistema(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if not public.lemmi_ruolo_in('amministratore') then
    raise exception 'Solo l''amministratore può eliminare gli utenti.';
  end if;
  if p_user = auth.uid() then
    raise exception 'Non puoi eliminare il tuo stesso utente.';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'Utente non trovato (forse è già stato eliminato).';
  end if;
  delete from public.profili where user_id = p_user;
  delete from auth.users where id = p_user;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.esegui_backup(p_tipo text DEFAULT 'auto'::text, p_origine text DEFAULT 'manuale'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tipo text := p_tipo;
  v_base bigint;
  v_base_data timestamptz;
  v_id bigint;
  v_nuove bigint := 0;
  v_elim bigint := 0;
  v_tab int := 0;
  t record;
begin
  if auth.uid() is not null and not public.lemmi_e_admin() then
    raise exception 'Solo l''amministratore può eseguire il backup';
  end if;
  if p_tipo not in ('auto', 'completo', 'incrementale') then
    raise exception 'Tipo di backup non valido: %', p_tipo;
  end if;
  if not pg_try_advisory_xact_lock(7426001) then
    raise exception 'Un altro backup è già in corso';
  end if;

  select id, avviato_il into v_base, v_base_data
  from public.backup_esecuzioni
  where tipo = 'completo' and esito = 'riuscito'
  order by avviato_il desc, id desc limit 1;

  if v_tipo = 'auto' then
    v_tipo := case when v_base is null or v_base_data <= now() - interval '6 days' then 'completo' else 'incrementale' end;
  elsif v_tipo = 'incrementale' and v_base is null then
    v_tipo := 'completo';
  end if;

  begin
    insert into public.backup_esecuzioni (tipo, origine, base_id)
    values (v_tipo, case when p_origine = 'automatico' then 'automatico' else 'manuale' end,
            case when v_tipo = 'incrementale' then v_base end)
    returning id into v_id;

    -- fotografia dello stato attuale di tutte le tabelle dell'app
    drop table if exists _cur;
    drop table if exists _stato;
    create temp table _cur (tabella text, hash text, dati jsonb) on commit drop;
    for t in select tablename from pg_tables
             where schemaname = 'public' and tablename not like 'backup\_%' and tablename <> 'registro_attivita'
             order by tablename loop
      execute format(
        'insert into _cur select distinct on (h) %L, h, j from (select to_jsonb(x) as j, md5(to_jsonb(x)::text) as h from public.%I x) s',
        t.tablename, t.tablename);
      v_tab := v_tab + 1;
    end loop;

    if v_tipo = 'completo' then
      insert into public.backup_righe (esecuzione_id, tabella, hash, dati)
      select v_id, tabella, hash, dati from _cur;
      get diagnostics v_nuove = row_count;
    else
      -- stato dell'ultimo completo + incrementali successivi
      create temp table _stato on commit drop as
        select r.tabella, r.hash
        from public.backup_righe r
        join public.backup_esecuzioni e on e.id = r.esecuzione_id
        where e.esito = 'riuscito' and (e.id = v_base or e.base_id = v_base)
        group by r.tabella, r.hash
        having sum(case when r.eliminata then -1 else 1 end) > 0;

      insert into public.backup_righe (esecuzione_id, tabella, hash, dati)
      select v_id, c.tabella, c.hash, c.dati from _cur c
      where not exists (select 1 from _stato s where s.tabella = c.tabella and s.hash = c.hash);
      get diagnostics v_nuove = row_count;

      insert into public.backup_righe (esecuzione_id, tabella, hash, dati, eliminata)
      select v_id, s.tabella, s.hash, null, true from _stato s
      where not exists (select 1 from _cur c where c.tabella = s.tabella and c.hash = s.hash);
      get diagnostics v_elim = row_count;
    end if;

    update public.backup_esecuzioni set
      esito = 'riuscito', concluso_il = now(), tabelle = v_tab,
      righe_nuove = v_nuove, righe_eliminate = v_elim,
      byte = coalesce((select sum(pg_column_size(r.dati) + 60) from public.backup_righe r where r.esecuzione_id = v_id), 0)
    where id = v_id;

    -- si conservano gli ultimi 5 backup completi (circa 5 settimane) con i loro incrementali
    delete from public.backup_esecuzioni
    where id in (select id from public.backup_esecuzioni where tipo = 'completo' and esito = 'riuscito' order by avviato_il desc, id desc offset 5)
       or base_id in (select id from public.backup_esecuzioni where tipo = 'completo' and esito = 'riuscito' order by avviato_il desc, id desc offset 5)
       or (esito = 'fallito' and avviato_il < now() - interval '60 days');

    perform public.pulisci_registro();
    return jsonb_build_object('id', v_id, 'tipo', v_tipo, 'esito', 'riuscito', 'nuove', v_nuove, 'eliminate', v_elim);
  exception when others then
    -- l'errore annulla le scritture di questo blocco: si registra solo l'esito negativo
    insert into public.backup_esecuzioni (tipo, origine, esito, concluso_il, nota, base_id)
    values (case when v_tipo = 'incrementale' then 'incrementale' else 'completo' end,
            case when p_origine = 'automatico' then 'automatico' else 'manuale' end,
            'fallito', now(), left(sqlerrm, 500), case when v_tipo = 'incrementale' then v_base end);
    return jsonb_build_object('esito', 'fallito', 'nota', left(sqlerrm, 500));
  end;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fratello_collegato()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(p.fratello_id,
           (select min(f.id::text)::uuid from public.fratelli f join auth.users u on lower(u.email) = lower(f.email)
             where u.id = auth.uid() having count(*) = 1))
  from public.profili p where p.user_id = auth.uid()
$function$
;

CREATE OR REPLACE FUNCTION public.fratello_mio()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- collegamento salvato nel profilo oppure, se manca, il Fratello con la stessa e-mail dell'utente (solo se è uno)
  select coalesce(p.fratello_id,
           (select min(f.id::text)::uuid from public.fratelli f join auth.users u on lower(u.email) = lower(f.email)
             where u.id = auth.uid() having count(*) = 1))
  from public.profili p where p.user_id = auth.uid() and p.ruolo::text = 'fratello'
$function$
;

CREATE OR REPLACE FUNCTION public.genera_calendario(p_anno integer, p_ora_ordinaria time without time zone DEFAULT NULL::time without time zone, p_ora_informale time without time zone DEFAULT NULL::time without time zone, p_estate_dal date DEFAULT NULL::date, p_estate_al date DEFAULT NULL::date, p_inverno_dal date DEFAULT NULL::date, p_inverno_al_gen date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
declare
  v_estate_dal  date := coalesce(p_estate_dal,     make_date(p_anno, 6, 24));
  v_estate_al   date := coalesce(p_estate_al,      make_date(p_anno, 9, 20));
  v_inv_dal     date := coalesce(p_inverno_dal,    make_date(p_anno, 12, 21));
  v_inv_al_gen  date := coalesce(p_inverno_al_gen, make_date(p_anno, 1, 7));
  d             date;
  n             int;
  inseriti      int := 0;
  righe         int;
begin
  for d in
    select g::date
    from generate_series(make_date(p_anno,1,1), make_date(p_anno,12,31), interval '1 day') g
  loop
    -- salta i giorni di sospensione
    if d between v_estate_dal and v_estate_al then continue; end if;
    if d >= v_inv_dal then continue; end if;
    if d <= v_inv_al_gen then continue; end if;

    n := ((extract(day from d)::int - 1) / 7) + 1;   -- n-esimo giorno della settimana nel mese

    if extract(isodow from d) = 3 and n in (1,3) then
      insert into public.tornate (data, ora, tipo, link_online)
      values (d, p_ora_ordinaria, 'ordinaria', null)
      on conflict (data, tipo) do nothing;
      get diagnostics righe = row_count;
      inseriti := inseriti + righe;

    elsif extract(isodow from d) = 1 and n in (2,4) then
      insert into public.tornate (data, ora, tipo)
      values (d, p_ora_informale, 'informale')
      on conflict (data, tipo) do nothing;
      get diagnostics righe = row_count;
      inseriti := inseriti + righe;
    end if;
  end loop;

  return inseriti;   -- numero di tornate create (quelle già presenti non si duplicano)
end $function$
;

CREATE OR REPLACE FUNCTION public.genera_destinatari(p_messaggio_id uuid, p_gruppo text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n int;
begin
  if not puo_modificare_messaggio(p_messaggio_id) then
    raise exception 'Operazione non consentita o messaggio non più modificabile';
  end if;
  if p_gruppo not in ('tutti_attivi', 'apprendisti', 'compagni', 'maestri') then
    raise exception 'Gruppo non valido: usa tutti_attivi, apprendisti, compagni o maestri';
  end if;
  insert into messaggi_destinatari (messaggio_id, fratello_id, email)
  select p_messaggio_id, f.id, f.email
  from fratelli f
  where f.stato = 'attivo'
    and coalesce(trim(f.email), '') <> ''
    and (p_gruppo = 'tutti_attivi'
         or (select p.grado::text from passaggi_grado p
              where p.fratello_id = f.id
              order by p.grado desc limit 1)
            = case p_gruppo when 'apprendisti' then 'apprendista'
                            when 'compagni'    then 'compagno'
                            when 'maestri'     then 'maestro' end)
  on conflict (messaggio_id, fratello_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.grado_mio()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select g.grado_attuale::text from public.v_fratelli_completi g where g.id = public.fratello_mio()), 'apprendista')
  where public.fratello_mio() is not null
$function$
;

CREATE OR REPLACE FUNCTION public.importa_movimenti(p_nome_file text, p_righe jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_imp uuid;
  tot integer;
  nuove integer;
  dal date;
  al date;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'tesoriere') then
    raise exception 'Operazione riservata ad amministratore e Tesoriere.';
  end if;
  if p_righe is null or jsonb_typeof(p_righe) <> 'array' or jsonb_array_length(p_righe) = 0 then
    raise exception 'Nessuna riga da importare.';
  end if;
  tot := jsonb_array_length(p_righe);
  if tot > 5000 then raise exception 'Troppe righe in un solo import (massimo 5000).'; end if;

  select min((x ->> 'data_operazione')::date), max((x ->> 'data_operazione')::date)
    into dal, al from jsonb_array_elements(p_righe) as x;

  insert into public.import_estratti (nome_file, periodo_dal, periodo_al, righe_totali)
  values (coalesce(nullif(trim(p_nome_file), ''), 'estratto'), dal, al, tot)
  returning id into v_imp;

  with ins as (
    insert into public.conto_movimenti
      (import_id, data_operazione, data_valuta, descrizione, importo, saldo, riferimento_banca,
       impronta, categoria_id, stato_riconciliazione, origine, conto)
    select v_imp,
           (x ->> 'data_operazione')::date,
           nullif(x ->> 'data_valuta', '')::date,
           x ->> 'descrizione',
           (x ->> 'importo')::numeric,
           nullif(x ->> 'saldo', '')::numeric,
           nullif(x ->> 'riferimento_banca', ''),
           x ->> 'impronta',
           nullif(x ->> 'categoria_id', '')::uuid,
           case when nullif(x ->> 'categoria_id', '') is null then 'da_riconciliare' else 'riconciliato' end, 'banca',
           coalesce(nullif(trim(x ->> 'conto'), ''), 'BancoPosta')
    from jsonb_array_elements(p_righe) as x
    on conflict (impronta) do nothing
    returning 1
  )
  select count(*) into nuove from ins;

  update public.import_estratti set righe_nuove = nuove where id = v_imp;
  return jsonb_build_object('import_id', v_imp, 'righe_totali', tot, 'righe_nuove', nuove,
                            'righe_gia_presenti', tot - nuove);
end $function$
;

CREATE OR REPLACE FUNCTION public.imposta_aggiornato_il()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.aggiornato_il := now();
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.imposta_disattivazione_utente(p_user uuid, p_disattiva boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if not public.lemmi_ruolo_in('amministratore') then
    raise exception 'Solo l''amministratore può disattivare o riattivare gli utenti.';
  end if;
  if p_user = auth.uid() then
    raise exception 'Non puoi disattivare il tuo stesso utente.';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'Utente non trovato.';
  end if;
  update auth.users
     set banned_until = case when p_disattiva then now() + interval '100 years' else null end
   where id = p_user;
  if p_disattiva then
    delete from auth.sessions where user_id = p_user;   -- chiude le sessioni aperte (esce entro circa un'ora)
  end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.imposta_ruolo_utente(p_user uuid, p_ruolo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_righe int;
begin
  if not public.lemmi_e_admin() then
    raise exception 'Solo l''amministratore può cambiare i profili';
  end if;
  if p_ruolo not in ('amministratore', 'venerabile', 'segretario', 'tesoriere', 'fratello') then
    raise exception 'Profilo non valido: %', p_ruolo;
  end if;
  if p_user = auth.uid() then
    raise exception 'Il tuo profilo non si cambia da qui (per non restare senza amministratore)';
  end if;
  execute format('update public.profili set ruolo = %L where user_id = $1', p_ruolo) using p_user;
  get diagnostics v_righe = row_count;
  if v_righe = 0 then
    raise exception 'Utente non trovato tra i profili';
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.info_spazio()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v jsonb;
  v_file jsonb := '[]'::jsonb;
begin
  if not public.lemmi_e_admin() then
    raise exception 'Solo l''amministratore';
  end if;

  begin
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'byte', s, 'file', n) order by s desc), '[]'::jsonb)
      from (select bucket_id, coalesce(sum((metadata->>'size')::bigint), 0) as s, count(*) as n
            from storage.objects group by bucket_id) y
    $q$ into v_file;
  exception when others then
    v_file := '[]'::jsonb;
  end;

  select jsonb_build_object(
    'db_totale', pg_database_size(current_database()),
    'dati', coalesce((select sum(pg_total_relation_size(c.oid)) from pg_class c
                      join pg_namespace n on n.oid = c.relnamespace
                      where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 'backup\_%'), 0),
    'backup', coalesce((select sum(pg_total_relation_size(c.oid)) from pg_class c
                        join pg_namespace n on n.oid = c.relnamespace
                        where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'backup\_%'), 0),
    'tabelle', (select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'byte', b, 'righe', r) order by b desc), '[]'::jsonb)
                from (select c.relname as nome, pg_total_relation_size(c.oid) as b,
                             coalesce((select n_live_tup from pg_stat_user_tables u where u.relid = c.oid), 0) as r
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where n.nspname = 'public' and c.relkind = 'r'
                      order by 2 desc limit 8) z),
    'file', v_file
  ) into v;
  return v;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.info_utenti_sistema()
 RETURNS TABLE(user_id text, email text, nome text, cognome text, grado text, ruolo text, nome_visualizzato text, fratello_id text, collegamento text, ultimo_accesso timestamp with time zone, disattivato boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select p.user_id::text, u.email::text, f.nome::text, f.cognome::text, v.grado_attuale::text, p.ruolo::text,
         p.nome_visualizzato::text, f.id::text,
         case when p.fratello_id is not null then 'manuale' when f.id is not null then 'e-mail' else null end,
         u.last_sign_in_at,
         (u.banned_until is not null and u.banned_until > now())
    from public.profili p
    join auth.users u on u.id = p.user_id
    left join public.fratelli f on f.id = coalesce(p.fratello_id,
         (select f2.id from public.fratelli f2 where u.email is not null and lower(f2.email) = lower(u.email) limit 1))
    left join public.v_fratelli_completi v on v.id = f.id
   where public.lemmi_ruolo_in('amministratore')
   order by case p.ruolo::text when 'amministratore' then 0 when 'venerabile' then 1 when 'segretario' then 2 when 'tesoriere' then 3 else 4 end,
            f.cognome, f.nome;
$function$
;

CREATE OR REPLACE FUNCTION public.lemmi_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_old jsonb; v_new jsonb; v_prima jsonb; v_dopo jsonb; v_id text; v_email text; v_op text;
begin
  begin
    if TG_OP = 'INSERT' then
      v_new := to_jsonb(NEW); v_dopo := v_new; v_op := 'inserimento';
      v_id := coalesce(v_new->>'id', v_new->>'user_id');
    elsif TG_OP = 'DELETE' then
      v_old := to_jsonb(OLD); v_prima := v_old; v_op := 'eliminazione';
      v_id := coalesce(v_old->>'id', v_old->>'user_id');
    else
      v_old := to_jsonb(OLD); v_new := to_jsonb(NEW); v_op := 'modifica';
      select jsonb_object_agg(e.key, e.value), jsonb_object_agg(e.key, v_old->e.key)
        into v_dopo, v_prima
      from jsonb_each(v_new) e
      where v_old->e.key is distinct from e.value;
      v_id := coalesce(v_new->>'id', v_new->>'user_id');
    end if;
    if v_op = 'modifica' and v_dopo is null then
      return NEW;                                   -- nessun campo cambiato
    end if;
    begin
      select u.email into v_email from auth.users u where u.id = auth.uid();
    exception when others then
      v_email := null;
    end;
    insert into public.registro_attivita (utente_id, utente_email, tabella, operazione, riga_id, prima, dopo)
    values (auth.uid(), v_email, TG_TABLE_NAME, v_op, v_id, v_prima, v_dopo);
  exception when others then
    null;                                           -- il registro non deve mai bloccare il lavoro
  end;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.lemmi_e_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.profili p
    where p.user_id = auth.uid() and p.ruolo::text = 'amministratore'
  );
$function$
;

CREATE OR REPLACE FUNCTION public.lemmi_ruolo_in(VARIADIC r text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.profili p where p.user_id = auth.uid() and p.ruolo::text = any (r));
$function$
;

CREATE OR REPLACE FUNCTION public.mie_quote()
 RETURNS TABLE(id uuid, anno integer, voce text, rata_n integer, rate_totali integer, importo_dovuto numeric, data_scadenza date, versato numeric, residuo numeric, stato text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select s.id, s.anno, q.nome, s.rata_n, s.rate_totali, s.importo_dovuto, s.data_scadenza,
         coalesce(p.versato, 0)::numeric(10,2),
         (s.importo_dovuto - coalesce(p.versato, 0))::numeric(10,2),
         case when s.importo_dovuto = 0 then 'Esente'
              when s.importo_dovuto - coalesce(p.versato, 0) <= 0 then 'Pagato'
              when s.data_scadenza is not null and s.data_scadenza < current_date then 'Scaduto'
              when coalesce(p.versato, 0) > 0 then 'Parziale'
              else 'Da pagare' end
  from public.scadenze s
  join public.voci_quota q on q.id = s.voce_id
  left join (select v.scadenza_id, sum(v.importo) as versato from public.versamenti v where v.scadenza_id is not null group by v.scadenza_id) p
    on p.scadenza_id = s.id
  where public.fratello_mio() is not null and s.fratello_id = public.fratello_mio()
  order by s.anno desc, s.data_scadenza nulls last
$function$
;

CREATE OR REPLACE FUNCTION public.pulisci_registro()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  delete from public.registro_attivita where quando < now() - interval '24 months';
$function$
;

CREATE OR REPLACE FUNCTION public.puo_caricare_biblioteca()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.lemmi_ruolo_in('amministratore', 'venerabile', 'segretario')
      or exists (select 1 from public.v_fratelli_completi g
                 where g.id = public.fratello_collegato() and g.grado_attuale::text = 'maestro')
$function$
;

CREATE OR REPLACE FUNCTION public.puo_modificare_messaggio(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from messaggi m
    where m.id = p_id
      and (ruolo_corrente() = 'amministratore'
           or (m.stato in ('bozza', 'in_approvazione')
               and (ruolo_corrente() = 'segretario'
                    or (ruolo_corrente() = 'tesoriere' and m.categoria = 'sollecito'))))
  )
$function$
;

CREATE OR REPLACE FUNCTION public.puo_vedere_messaggio(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from messaggi m
    where m.id = p_id
      and (ruolo_corrente() in ('amministratore', 'venerabile', 'segretario')
           or (ruolo_corrente() = 'tesoriere' and m.categoria = 'sollecito'))
  )
$function$
;

CREATE OR REPLACE FUNCTION public.registra_modifica()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_prima jsonb;
  v_dopo  jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_prima := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_dopo  := to_jsonb(new); end if;
  insert into cronologia_modifiche (utente, tabella, operazione, riga_id, prima, dopo)
  values (auth.uid(), tg_table_name, tg_op,
          coalesce(v_dopo ->> 'id', v_prima ->> 'id'), v_prima, v_dopo);
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.registra_movimento_originale(p_id uuid, p_evento text, p_data date, p_destinatario text DEFAULT NULL::text, p_rientro_previsto date DEFAULT NULL::date, p_copia boolean DEFAULT NULL::boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  o public.originali_cartacei;
begin
  if p_evento not in ('prelievo', 'trasmissione', 'rientro') then
    raise exception 'Movimento non valido.';
  end if;
  if p_data is null then
    raise exception 'Indica la data del movimento.';
  end if;
  select * into o from public.originali_cartacei where id = p_id for update;
  if not found then
    raise exception 'Originale non trovato.';
  end if;
  if p_evento = 'rientro' then
    if o.stato = 'in_archivio' then
      raise exception 'Questo originale risulta già in archivio.';
    end if;
    update public.originali_cartacei
       set stato = 'in_archivio', destinatario = null, data_uscita = null, rientro_previsto = null, aggiornato_il = now()
     where id = p_id;
    insert into public.originali_movimenti (originale_id, data, evento, destinatario, note)
    values (p_id, p_data, 'rientro', o.destinatario, nullif(trim(p_note), ''));
  else
    if o.stato <> 'in_archivio' then
      raise exception 'Questo originale è già fuori dall''archivio: registra prima il rientro.';
    end if;
    if p_destinatario is null or length(trim(p_destinatario)) = 0 then
      raise exception 'Indica a chi o dove va l''originale.';
    end if;
    update public.originali_cartacei
       set stato = case p_evento when 'prelievo' then 'prelevato' else 'trasmesso' end,
           destinatario = trim(p_destinatario), data_uscita = p_data,
           rientro_previsto = case p_evento when 'prelievo' then p_rientro_previsto else null end,
           copia_in_cartellina = coalesce(p_copia, copia_in_cartellina), aggiornato_il = now()
     where id = p_id;
    insert into public.originali_movimenti (originale_id, data, evento, destinatario, rientro_previsto, note)
    values (p_id, p_data, p_evento, trim(p_destinatario), case p_evento when 'prelievo' then p_rientro_previsto else null end, nullif(trim(p_note), ''));
  end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.registra_uscita_fratello(p_fratello uuid, p_stato text, p_data date, p_loggia text DEFAULT NULL::text, p_exeat text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n_rip integer := 0;
  n_ann integer := 0;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'segretario') then
    raise exception 'Operazione riservata ad amministratore e Segretario.';
  end if;
  if p_stato not in ('oriente_eterno', 'trasferito', 'attivo') then raise exception 'Stato non valido.'; end if;
  if p_stato <> 'attivo' and p_data is null then raise exception 'Indica la data.'; end if;
  if not exists (select 1 from public.fratelli where id = p_fratello) then raise exception 'Fratello non trovato.'; end if;

  -- ripristina le quote annullate da una registrazione precedente (data o stato cambiati)
  update public.scadenze set sconto = 0, motivo_eccezione = null
   where fratello_id = p_fratello
     and (motivo_eccezione like 'Passato all''Oriente Eterno il %' or motivo_eccezione like 'Trasferito ad altra Loggia il %');
  get diagnostics n_rip = row_count;

  update public.fratelli
     set stato = p_stato::stato_fratello,
         data_uscita = case when p_stato = 'attivo' then null else p_data end,
         loggia_destinazione = case when p_stato = 'trasferito' then nullif(trim(p_loggia), '') end,
         exeat_rif = case when p_stato = 'trasferito' then nullif(trim(p_exeat), '') end,
         note_uscita = case when p_stato = 'attivo' then null else nullif(trim(p_note), '') end
   where id = p_fratello;

  n_ann := public.applica_uscita_fratello(p_fratello);
  return jsonb_build_object('quote_annullate', n_ann, 'quote_ripristinate', n_rip);
end $function$
;

CREATE OR REPLACE FUNCTION public.reimposta_password_utente(p_user uuid, p_password text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'extensions'
AS $function$
begin
  if not public.lemmi_ruolo_in('amministratore') then
    raise exception 'Solo l''amministratore può reimpostare le password.';
  end if;
  if p_user = auth.uid() then
    raise exception 'La tua password si cambia dalla pagina Loggia.';
  end if;
  if p_password is null or length(p_password) < 8 then
    raise exception 'La password deve avere almeno 8 caratteri.';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'Utente non trovato.';
  end if;
  update auth.users
     set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now()
   where id = p_user;
  delete from auth.sessions where user_id = p_user;   -- chiude le sessioni aperte con la vecchia password
end;
$function$
;

CREATE OR REPLACE FUNCTION public.riconcilia_con_versamento(p_movimento uuid, p_voce uuid, p_fratello uuid, p_anno integer, p_scadenza uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  m public.conto_movimenti%rowtype;
  nuovo uuid;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'tesoriere') then
    raise exception 'Operazione riservata ad amministratore e Tesoriere.';
  end if;
  select * into m from public.conto_movimenti where id = p_movimento for update;
  if not found then raise exception 'Movimento non trovato.'; end if;
  if m.importo <= 0 then raise exception 'Solo le entrate si collegano a un versamento.'; end if;
  if m.stato_riconciliazione = 'riconciliato' then raise exception 'Il movimento è già riconciliato.'; end if;

  insert into public.versamenti
    (data_versamento, voce_id, fratello_id, anno, importo, scadenza_id, modalita, riferimento, movimento_id, note)
  values (m.data_operazione, p_voce, p_fratello, p_anno, m.importo, p_scadenza, 'bonifico', m.riferimento_banca, m.id, p_note)
  returning id into nuovo;

  update public.conto_movimenti
     set stato_riconciliazione = 'riconciliato',
         fratello_id = p_fratello,
         categoria_id = coalesce(categoria_id, (select id from public.categorie_movimento where nome = 'Versamenti dei Fratelli'))
   where id = m.id;
  return nuovo;
end $function$
;

CREATE OR REPLACE FUNCTION public.riconcilia_ripartito(p_movimento uuid, p_voce uuid, p_fratello uuid, p_anno integer, p_scadenze uuid[] DEFAULT '{}'::uuid[], p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  m public.conto_movimenti%rowtype;
  resto numeric(12,2);
  sc uuid;
  res numeric(12,2);
  quota numeric(12,2);
  n integer := 0;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'tesoriere') then
    raise exception 'Operazione riservata ad amministratore e Tesoriere.';
  end if;
  select * into m from public.conto_movimenti where id = p_movimento for update;
  if not found then raise exception 'Movimento non trovato.'; end if;
  if m.importo <= 0 then raise exception 'Solo le entrate si collegano a un versamento.'; end if;
  if m.stato_riconciliazione = 'riconciliato' then raise exception 'Il movimento è già riconciliato.'; end if;
  if p_fratello is null then raise exception 'Manca il Fratello.'; end if;

  resto := m.importo;
  foreach sc in array coalesce(p_scadenze, '{}'::uuid[]) loop
    exit when resto <= 0;
    select s.importo_dovuto - coalesce((select sum(v.importo) from public.versamenti v where v.scadenza_id = s.id), 0)
      into res from public.scadenze s
     where s.id = sc and s.fratello_id = p_fratello and s.voce_id = p_voce;
    continue when res is null or res <= 0;
    quota := least(resto, res);
    insert into public.versamenti (data_versamento, voce_id, fratello_id, anno, importo, scadenza_id, modalita, riferimento, movimento_id, note)
    values (m.data_operazione, p_voce, p_fratello, p_anno, quota, sc, 'bonifico', m.riferimento_banca, m.id, p_note);
    resto := resto - quota; n := n + 1;
  end loop;
  if resto > 0 then   -- eccedenza (o nessuna scadenza aperta): acconto non collegato
    insert into public.versamenti (data_versamento, voce_id, fratello_id, anno, importo, scadenza_id, modalita, riferimento, movimento_id, note)
    values (m.data_operazione, p_voce, p_fratello, p_anno, resto, null, 'bonifico', m.riferimento_banca, m.id, p_note);
    n := n + 1;
  end if;

  update public.conto_movimenti
     set stato_riconciliazione = 'riconciliato',
         fratello_id = p_fratello,
         categoria_id = coalesce(categoria_id, (select id from public.categorie_movimento where nome = 'Versamenti dei Fratelli'))
   where id = m.id;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.ripristina_tabella(p_esec bigint, p_tabella text, p_modo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_pk text[]; v_cols text; v_set text; v_sel text; v_nonpk text[]; v_n int := 0; v_sic jsonb; v_arr jsonb;
begin
  if not public.lemmi_e_admin() then raise exception 'Solo l''amministratore'; end if;
  if p_modo not in ('eliminate', 'modificate') then raise exception 'Modo non valido'; end if;
  if not exists (select 1 from public.backup_esecuzioni where id = p_esec and esito = 'riuscito') then
    raise exception 'Backup non trovato';
  end if;

  -- 1) si legge ora il backup scelto (prima che il backup di sicurezza possa far ruotare quelli vecchi)
  v_pk := public._ripristino_prepara(p_esec, p_tabella);

  -- 2) backup di sicurezza dello stato attuale (incrementale: non fa ruotare i backup, quindi non può cancellare quello in uso)
  v_sic := public.esegui_backup('incrementale', 'manuale');
  if coalesce(v_sic->>'esito', '') <> 'riuscito' then
    raise exception 'Backup di sicurezza non riuscito (%): ripristino annullato', coalesce(v_sic->>'nota', 'errore');
  end if;

  -- colonne scrivibili (non generate)
  select string_agg(quote_ident(a.attname::text), ',' order by a.attnum),
         array_agg(a.attname::text order by a.attnum) filter (where not (a.attname::text = any (v_pk)))
    into v_cols, v_nonpk
  from pg_attribute a
  where a.attrelid = ('public.' || quote_ident(p_tabella))::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';

  if p_modo = 'eliminate' then
    select jsonb_agg(b.dati) into v_arr
    from _rk_bk b where not exists (select 1 from _rk_cur c where c.chiave = b.chiave);
    if v_arr is not null then
      execute format('insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, $1) on conflict do nothing',
                     p_tabella, v_cols) using v_arr;
      get diagnostics v_n = row_count;
    end if;
  else
    if cardinality(v_pk) = 0 or v_nonpk is null or cardinality(v_nonpk) = 0 then
      raise exception 'Questa tabella non ha una chiave: si possono solo recuperare le righe eliminate';
    end if;
    select string_agg(quote_ident(x), ',') into v_set from unnest(v_nonpk) x;
    select string_agg('r.' || quote_ident(x), ',') into v_sel from unnest(v_nonpk) x;
    select jsonb_agg(b.dati) into v_arr
    from _rk_bk b join _rk_cur c on c.chiave = b.chiave where b.hash <> c.hash;
    if v_arr is not null then
      execute format(
        'update public.%1$I t set (%2$s) = (select %3$s from jsonb_populate_record(null::public.%1$I, b.dati) r) '
        'from (select d as dati, (d - %4$L::text[]) as chiave from jsonb_array_elements($1) d) b '
        'where (to_jsonb(t) - %4$L::text[]) = b.chiave',
        p_tabella, v_set, v_sel, v_nonpk) using v_arr;
      get diagnostics v_n = row_count;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'tabella', p_tabella, 'modo', p_modo, 'righe', v_n, 'backup_sicurezza', v_sic->'id');
end;
$function$
;

CREATE OR REPLACE FUNCTION public.registra_tronco(p_tornata uuid, p_importo numeric, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_ruolo text := public.ruolo_corrente()::text;
  v_data date;
  v_voce uuid;
  v_rif text := 'tornata:' || p_tornata::text;
  v_id uuid;
begin
  if v_ruolo is null or v_ruolo not in ('amministratore', 'segretario', 'tesoriere') then
    raise exception 'Solo amministratore, Segretario o Tesoriere possono registrare il Tronco della Vedova.';
  end if;
  if p_importo is null or p_importo < 0 then
    raise exception 'Importo non valido.';
  end if;
  select data into v_data from public.tornate where id = p_tornata;
  if v_data is null then
    raise exception 'Tornata non trovata.';
  end if;
  select q.id into v_voce from public.voci_quota q
   where not q.personale and (q.codice ilike '%tronco%' or q.nome ilike '%tronco%' or q.nome ilike '%vedova%')
   order by q.attiva desc, q.creato_il limit 1;
  if v_voce is null then
    raise exception 'In Tesoreria manca la voce del Tronco della Vedova (voce non personale con «Tronco» nel nome).';
  end if;

  select id into v_id from public.versamenti where riferimento = v_rif and voce_id = v_voce limit 1;
  if p_importo = 0 then
    if v_id is not null then delete from public.versamenti where id = v_id; end if;
    return null;
  end if;
  if v_id is null then
    insert into public.versamenti (data_versamento, voce_id, fratello_id, anno, importo, modalita, riferimento, note)
    values (v_data, v_voce, null, extract(year from v_data)::int, round(p_importo, 2), 'contanti', v_rif,
            coalesce(nullif(trim(p_note), ''), 'Tronco della Vedova della tornata del ' || to_char(v_data, 'DD/MM/YYYY')))
    returning id into v_id;
  else
    update public.versamenti set importo = round(p_importo, 2), data_versamento = v_data, anno = extract(year from v_data)::int,
           note = coalesce(nullif(trim(p_note), ''), note), aggiornato_il = now()
     where id = v_id;
  end if;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.registra_operazione_utente(p_user uuid, p_azione text, p_dettaglio jsonb default '{}'::jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'auth', 'pg_temp'
as $function$
declare
  v_azioni text[] := array['creazione', 'profilo', 'collegamento', 'disattivazione', 'riattivazione', 'password', 'eliminazione', 'avviso'];
  v_email_admin text;
  v_email text;
  v_det jsonb := coalesce(p_dettaglio, '{}'::jsonb) - 'password';   -- la password non si registra mai
begin
  if not public.lemmi_e_admin() then
    raise exception 'Solo l''amministratore può registrare operazioni sugli utenti.';
  end if;
  if p_azione is null or array_position(v_azioni, p_azione) is null then
    raise exception 'Operazione non riconosciuta.';
  end if;
  select email::text into v_email_admin from auth.users where id = auth.uid();
  select email::text into v_email from auth.users where id = p_user;
  insert into public.registro_attivita (utente_id, utente_email, tabella, operazione, riga_id, prima, dopo)
  values (auth.uid(), v_email_admin, 'utenti_sistema',
          case p_azione when 'creazione' then 'inserimento' when 'eliminazione' then 'eliminazione' else 'modifica' end,
          p_user::text, null,
          jsonb_build_object('azione', p_azione, 'utente', coalesce(v_det->>'email', v_email)) || v_det);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.ruolo_corrente()
 RETURNS ruolo_app
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select ruolo from profili where user_id = auth.uid()
$function$
;

CREATE OR REPLACE FUNCTION public.segna_inviato(p_id uuid, p_canale text DEFAULT 'manuale'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  m messaggi%rowtype;
begin
  select * into m from messaggi where id = p_id;
  if not found then
    raise exception 'Messaggio non trovato';
  end if;
  if not coalesce(ruolo_corrente() in ('amministratore', 'segretario')
                  or (ruolo_corrente() = 'tesoriere' and m.categoria = 'sollecito'), false) then
    raise exception 'Operazione non consentita per il tuo ruolo';
  end if;
  if m.stato = 'inviato' then
    raise exception 'Il messaggio risulta già inviato';
  end if;
  if m.categoria <> 'sollecito' and m.stato <> 'approvato' then
    raise exception 'Il messaggio deve prima essere approvato dal Maestro Venerabile';
  end if;
  if not exists (select 1 from messaggi_destinatari where messaggio_id = p_id) then
    raise exception 'Il messaggio non ha destinatari';
  end if;
  update messaggi
     set stato = 'inviato', inviato_il = now(), canale = p_canale
   where id = p_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.stato_backup()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_pian text;
begin
  if not public.lemmi_e_admin() then
    raise exception 'Solo l''amministratore';
  end if;
  begin
    select schedule into v_pian from cron.job where jobname = 'lemmi-backup-giornaliero' and active limit 1;
  exception when others then
    v_pian := null;
  end;
  return jsonb_build_object('pianificazione', v_pian);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.tavola_file_visibile(p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ select exists (select 1 from public.tavole_per_grado() t where t.file_path = p_path) $function$
;

CREATE OR REPLACE FUNCTION public.elenco_autori_tavole()
 returns table(id uuid, cognome text, nome text, stato text)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select f.id, f.cognome, f.nome, f.stato::text
    from public.fratelli f
   where public.ruolo_corrente() is not null
   order by f.cognome, f.nome
$function$
;

CREATE OR REPLACE FUNCTION public.fratello_salva_tavola(
  p_id uuid, p_titolo text, p_tema text, p_grado text, p_data date, p_discussa date,
  p_file_path text, p_file_nome text, p_file_tipo text, p_file_dimensione bigint,
  p_autore uuid default null, p_autore_esterno text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  fm uuid := public.fratello_mio();
  gradi text[] := array['apprendista', 'compagno', 'maestro'];
  mio text := public.grado_mio();
  l public.lavori;
  nuovo_id uuid;
  v_aut uuid;
  v_est text := nullif(left(trim(coalesce(p_autore_esterno, '')), 120), '');
  v_car uuid;
begin
  if public.ruolo_corrente() is distinct from 'fratello'::public.ruolo_app or fm is null then
    raise exception 'Solo un Fratello collegato alla propria scheda può gestire le tavole.';
  end if;
  if p_titolo is null or length(trim(p_titolo)) = 0 then
    raise exception 'Scrivi il titolo della tavola.';
  end if;
  if p_grado is null or array_position(gradi, p_grado) is null then
    raise exception 'Scegli il grado della tavola.';
  end if;
  if array_position(gradi, p_grado) > coalesce(array_position(gradi, mio), 1) then
    raise exception 'Non puoi indicare un grado superiore al tuo.';
  end if;
  if p_file_path is not null and (p_file_path not like 'fratelli/' || fm::text || '/%' or length(p_file_path) > 300) then
    raise exception 'Il file deve stare nella tua cartella.';
  end if;
  -- autore: nome scritto a mano, un Fratello dell'anagrafica, oppure (se non indicato) chi carica
  if v_est is not null then
    v_aut := null;
  else
    v_aut := coalesce(p_autore, fm);
    if not exists (select 1 from public.fratelli where id = v_aut) then
      raise exception 'Autore non trovato in anagrafica.';
    end if;
  end if;

  if p_id is null then
    if p_file_path is null or p_file_nome is null then
      raise exception 'Scegli il file della tavola.';
    end if;
    v_car := case when v_aut is not distinct from fm then null else fm end;
    insert into public.lavori (titolo, tema, tipo, fratello_id, autore_esterno, caricata_da, stato, grado_autore, grado_tornata, data_presentazione,
                               data_discussione, data_assegnazione, file_path, file_nome, file_tipo, file_dimensione)
    values (left(trim(p_titolo), 200), nullif(left(trim(coalesce(p_tema, '')), 300), ''), 'tavola', v_aut, v_est, v_car, 'presentato', p_grado, p_grado,
            coalesce(p_data, current_date), p_discussa, current_date, p_file_path, left(p_file_nome, 200), p_file_tipo, p_file_dimensione)
    returning id into nuovo_id;
    return jsonb_build_object('id', nuovo_id, 'vecchio_file', null);
  end if;

  select * into l from public.lavori where id = p_id for update;
  if not found or not (l.caricata_da = fm or (l.caricata_da is null and l.fratello_id = fm)) then
    raise exception 'Questa tavola non l''hai caricata tu: chiedi al Segretario di modificarla.';
  end if;
  -- se cambia l'autore, chi modifica ne diventa il responsabile; se resta lo stesso, si conserva chi l'aveva caricata
  v_car := case when v_aut is not distinct from fm then null
                when v_aut is not distinct from l.fratello_id and v_est is not distinct from l.autore_esterno then l.caricata_da
                else fm end;
  update public.lavori
     set titolo = left(trim(p_titolo), 200), tema = nullif(left(trim(coalesce(p_tema, '')), 300), ''),
         fratello_id = v_aut, autore_esterno = v_est, caricata_da = v_car,
         grado_autore = p_grado, grado_tornata = p_grado, data_presentazione = coalesce(p_data, l.data_presentazione, current_date), data_discussione = p_discussa,
         stato = 'presentato', updated_at = now(),
         file_path = coalesce(p_file_path, l.file_path), file_nome = case when p_file_path is null then l.file_nome else left(p_file_nome, 200) end,
         file_tipo = case when p_file_path is null then l.file_tipo else p_file_tipo end,
         file_dimensione = case when p_file_path is null then l.file_dimensione else p_file_dimensione end
   where id = p_id;
  return jsonb_build_object('id', p_id, 'vecchio_file', case when p_file_path is not null and l.file_path is distinct from p_file_path then l.file_path else null end);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fratello_elimina_tavola(p_id uuid)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  fm uuid := public.fratello_mio();
  l public.lavori;
begin
  if public.ruolo_corrente() is distinct from 'fratello'::public.ruolo_app or fm is null then
    raise exception 'Solo un Fratello collegato alla propria scheda può eliminare le tavole.';
  end if;
  select * into l from public.lavori where id = p_id for update;
  if not found or not (l.caricata_da = fm or (l.caricata_da is null and l.fratello_id = fm)) then
    raise exception 'Questa tavola non l''hai caricata tu: chiedi al Segretario di eliminarla.';
  end if;
  delete from public.lavori where id = p_id;
  return l.file_path;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.tavole_per_grado()
 returns table(id uuid, titolo text, tema text, tipo text, autore text, grado_tornata text, stato text, data_presentazione date,
               data_consegna_prevista date, file_path text, file_nome text, mia boolean, data_discussione date,
               autore_id uuid, autore_esterno text, caricata_da_nome text, gestibile boolean)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select l.id, l.titolo, l.tema, l.tipo,
         coalesce(nullif(trim(coalesce(f.cognome, '') || ' ' || coalesce(f.nome, '')), ''), l.autore_esterno, '—') as autore,
         coalesce(l.grado_tornata, l.grado_autore) as grado_tornata, l.stato,
         l.data_presentazione, l.data_consegna_prevista, l.file_path, l.file_nome,
         coalesce(l.fratello_id = public.fratello_mio(), false) as mia, l.data_discussione,
         l.fratello_id as autore_id, l.autore_esterno,
         nullif(trim(coalesce(c.cognome, '') || ' ' || coalesce(c.nome, '')), '') as caricata_da_nome,
         (l.caricata_da = public.fratello_mio() or (l.caricata_da is null and l.fratello_id = public.fratello_mio())) as gestibile
  from public.lavori l
  left join public.fratelli f on f.id = l.fratello_id
  left join public.fratelli c on c.id = l.caricata_da
  where public.fratello_mio() is not null
    and ( l.fratello_id = public.fratello_mio()
          or l.caricata_da = public.fratello_mio()
          or public.grado_mio() = 'maestro'
          or (public.grado_mio() = 'compagno' and coalesce(l.grado_tornata, l.grado_autore) in ('apprendista', 'compagno')) )
  order by coalesce(l.data_presentazione, l.data_consegna_prevista, l.data_assegnazione) desc nulls last
$function$
;

create or replace function public.novita_documenti(p_giorni integer default 30, p_limite integer default 3)
returns table(genere text, id uuid, titolo text, dettaglio text, grado text, categoria text, quando timestamptz)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  with tav as (
    select 'tavola'::text as genere, l.id, l.titolo,
           coalesce(nullif(trim(coalesce(f.cognome, '') || ' ' || coalesce(f.nome, '')), ''), l.autore_esterno) as dettaglio,
           coalesce(l.grado_tornata, l.grado_autore) as grado, null::text as categoria,
           coalesce(o.created_at, l.created_at) as quando
    from public.lavori l
    left join public.fratelli f on f.id = l.fratello_id
    left join storage.objects o on o.bucket_id = 'tavole' and o.name = l.file_path
    where l.file_path is not null
      and ( public.ruolo_corrente() in ('amministratore', 'venerabile', 'segretario')
            or ( public.fratello_mio() is not null
                 and ( l.fratello_id = public.fratello_mio()
                       or l.caricata_da = public.fratello_mio()
                       or public.grado_mio() = 'maestro'
                       or (public.grado_mio() = 'compagno' and coalesce(l.grado_tornata, l.grado_autore) in ('apprendista', 'compagno')) ) ) )
  ), bib as (
    select 'biblioteca'::text, b.id, b.titolo, b.autore, null::text, b.categoria, b.creato_il
    from public.biblioteca b
    where public.lemmi_ruolo_in(variadic array['amministratore', 'venerabile', 'segretario'])
       or b.creato_da = auth.uid()
       or (public.ruolo_corrente() is not null and b.visibilita = 'fratelli')
  )
  select * from (select * from tav union all select * from bib) x
  where auth.uid() is not null
    and x.quando >= now() - make_interval(days => greatest(coalesce(p_giorni, 30), 1))
  order by x.quando desc
  limit least(greatest(coalesce(p_limite, 3), 1), 20)
$function$;

CREATE OR REPLACE FUNCTION public.tornate_set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at := now();
  return new;
end $function$
;

create or replace view public.v_conto_movimenti as
 SELECT m.id,
    m.data_operazione,
    m.data_valuta,
    m.descrizione,
    m.importo,
    m.saldo,
    m.riferimento_banca,
    m.origine,
    m.stato_riconciliazione,
    m.categoria_id,
    c.nome AS categoria,
    m.fratello_id,
        CASE
            WHEN f.id IS NULL THEN NULL::text
            ELSE (f.cognome || ' '::text) || f.nome
        END AS fratello,
    m.note,
    m.import_id,
    m.conto,
    COALESCE(c.tipo = 'giroconto'::text, false) AS giroconto
   FROM conto_movimenti m
     LEFT JOIN categorie_movimento c ON c.id = m.categoria_id
     LEFT JOIN fratelli f ON f.id = m.fratello_id
  WHERE ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app]);

create or replace view public.v_fratelli_completi as
 SELECT id,
    cognome,
    nome,
    data_nascita,
    matricola,
    indirizzo,
    cap,
    citta,
    provincia,
    professione,
    cellulare,
    email,
    stato,
    anno_iniziazione,
    data_iniziazione,
    CASE
        WHEN ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]) THEN note_riservate
        ELSE NULL::text
    END AS note_riservate,
    creato_il,
    aggiornato_il,
    ( SELECT p.grado
           FROM passaggi_grado p
          WHERE p.fratello_id = f.id
          ORDER BY p.grado DESC
         LIMIT 1) AS grado_attuale,
    ( SELECT string_agg(c.carica, ', '::text ORDER BY c.carica) AS string_agg
           FROM cariche_storico c
          WHERE c.fratello_id = f.id AND c.anno_al IS NULL) AS carica_attuale
   FROM fratelli f
  WHERE (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app])) OR f.id = fratello_mio();

create or replace view public.v_fratelli_tesoreria as
 SELECT id,
    cognome,
    nome,
    email,
    cellulare,
    stato
   FROM fratelli
  WHERE ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app]);

create or replace view public.v_incassi_collettivi as
 SELECT v.anno,
    q.codice AS voce_codice,
    q.nome AS voce,
    count(*) AS n_versamenti,
    sum(v.importo) AS totale
   FROM versamenti v
     JOIN voci_quota q ON q.id = v.voce_id
  WHERE NOT q.personale AND (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app]))
  GROUP BY v.anno, q.codice, q.nome;

create or replace view public.v_scadenze_stato as
 SELECT s.id,
    s.anno,
    s.rata_n,
    s.rate_totali,
    s.fratello_id,
    (f.cognome || ' '::text) || f.nome AS fratello,
    q.codice AS voce_codice,
    q.nome AS voce,
    s.eta_calcolata,
    s.importo_base,
    s.sconto,
    s.importo_dovuto,
    s.data_scadenza,
    COALESCE(p.versato, 0::numeric)::numeric(10,2) AS versato,
    (s.importo_dovuto - COALESCE(p.versato, 0::numeric))::numeric(10,2) AS residuo,
        CASE
            WHEN s.importo_dovuto = 0::numeric THEN 'Esente'::text
            WHEN (s.importo_dovuto - COALESCE(p.versato, 0::numeric)) <= 0::numeric THEN 'Pagato'::text
            WHEN s.data_scadenza IS NOT NULL AND s.data_scadenza < CURRENT_DATE THEN 'Scaduto'::text
            WHEN COALESCE(p.versato, 0::numeric) > 0::numeric THEN 'Parziale'::text
            ELSE 'Da pagare'::text
        END AS stato,
    s.motivo_eccezione,
    s.note
   FROM scadenze s
     JOIN voci_quota q ON q.id = s.voce_id
     JOIN fratelli f ON f.id = s.fratello_id
     LEFT JOIN ( SELECT versamenti.scadenza_id,
            sum(versamenti.importo) AS versato
           FROM versamenti
          WHERE versamenti.scadenza_id IS NOT NULL
          GROUP BY versamenti.scadenza_id) p ON p.scadenza_id = s.id
  WHERE ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app]);

create or replace view public.v_riepilogo_fratello as
 SELECT anno,
    fratello_id,
    fratello,
    sum(importo_dovuto) AS dovuto,
    sum(versato) AS versato,
    sum(residuo) AS residuo,
    count(*) FILTER (WHERE stato = 'Scaduto'::text) AS scadenze_scadute
   FROM v_scadenze_stato
  GROUP BY anno, fratello_id, fratello;

create or replace view public.v_versamenti_elenco as
 SELECT v.id,
    v.data_versamento,
    v.anno,
    q.codice AS voce_codice,
    q.nome AS voce,
    v.fratello_id,
        CASE
            WHEN f.id IS NULL THEN NULL::text
            ELSE (f.cognome || ' '::text) || f.nome
        END AS fratello,
    v.importo,
    v.modalita,
    v.riferimento,
    v.scadenza_id,
    v.scadenza_id IS NULL AND q.personale AS non_collegato,
    v.movimento_id,
    v.note
   FROM versamenti v
     JOIN voci_quota q ON q.id = v.voce_id
     LEFT JOIN fratelli f ON f.id = v.fratello_id
  WHERE ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app]);

DROP TRIGGER IF EXISTS agape_aggiornato ON public.agape_adesioni;
CREATE TRIGGER agape_aggiornato BEFORE UPDATE ON public.agape_adesioni FOR EACH ROW EXECUTE FUNCTION agape_aggiornato();

DROP TRIGGER IF EXISTS agape_ospiti_aggiornato ON public.agape_ospiti;
CREATE TRIGGER agape_ospiti_aggiornato BEFORE UPDATE ON public.agape_ospiti FOR EACH ROW EXECUTE FUNCTION agape_ospiti_aggiornato();

DROP TRIGGER IF EXISTS agape_pagamenti_aggiornato ON public.agape_pagamenti;
CREATE TRIGGER agape_pagamenti_aggiornato BEFORE UPDATE ON public.agape_pagamenti FOR EACH ROW EXECUTE FUNCTION agape_pagamenti_aggiornato();

DROP TRIGGER IF EXISTS elezioni_updated_at ON public.elezioni;
CREATE TRIGGER elezioni_updated_at BEFORE UPDATE ON public.elezioni FOR EACH ROW EXECUTE FUNCTION tornate_set_updated_at();

DROP TRIGGER IF EXISTS lavori_updated_at ON public.lavori;
CREATE TRIGGER lavori_updated_at BEFORE UPDATE ON public.lavori FOR EACH ROW EXECUTE FUNCTION tornate_set_updated_at();

DROP TRIGGER IF EXISTS lemmi_audit ON public.cariche_storico;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.cariche_storico FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.modelli_messaggio;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.modelli_messaggio FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.fratelli;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.fratelli FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.agape_pagamenti;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.agape_pagamenti FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.profili;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.profili FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.elenco_cariche;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.elenco_cariche FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.passaggi_grado;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.passaggi_grado FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.bussanti;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.bussanti FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.documenti;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.documenti FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.loggia;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.loggia FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

drop trigger if exists lemmi_audit on public.caselle_rinnovi;
create trigger lemmi_audit after insert or update or delete on public.caselle_rinnovi for each row execute function public.lemmi_audit();
drop trigger if exists lemmi_audit on public.segreteria_attivita;
create trigger lemmi_audit after insert or update or delete on public.segreteria_attivita for each row execute function public.lemmi_audit();
drop trigger if exists lemmi_audit on public.segreteria_eventi;
create trigger lemmi_audit after insert or update or delete on public.segreteria_eventi for each row execute function public.lemmi_audit();
DROP TRIGGER IF EXISTS lemmi_audit ON public.originali_cartacei;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.originali_cartacei FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.originali_movimenti;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.originali_movimenti FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.fasce_eta;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.fasce_eta FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.parametri_quote;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.parametri_quote FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.piano_rate;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.piano_rate FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.scadenze;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.scadenze FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.import_estratti;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.import_estratti FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.versamenti;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.versamenti FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.conto_movimenti;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.conto_movimenti FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.tornate;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.tornate FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.voci_quota;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.voci_quota FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.categorie_movimento;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.categorie_movimento FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.lavori;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.lavori FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.elezioni;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.elezioni FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.eventi_conto;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.eventi_conto FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.modelli_loggia;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.modelli_loggia FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.conto_saldi;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.conto_saldi FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.verbali;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.verbali FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.agape_adesioni;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.agape_adesioni FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.presenze_verbale;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.presenze_verbale FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.pratiche;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.pratiche FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.pratiche_passi;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.pratiche_passi FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.pratiche_date;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.pratiche_date FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.biblioteca;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.biblioteca FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.agape_ospiti;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.agape_ospiti FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.messaggi;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.messaggi FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS lemmi_audit ON public.messaggi_destinatari;
CREATE TRIGGER lemmi_audit AFTER INSERT OR DELETE OR UPDATE ON public.messaggi_destinatari FOR EACH ROW EXECUTE FUNCTION lemmi_audit();

DROP TRIGGER IF EXISTS tornate_updated_at ON public.tornate;
CREATE TRIGGER tornate_updated_at BEFORE UPDATE ON public.tornate FOR EACH ROW EXECUTE FUNCTION tornate_set_updated_at();

DROP TRIGGER IF EXISTS trg_bussanti_aggiornato ON public.bussanti;
CREATE TRIGGER trg_bussanti_aggiornato BEFORE UPDATE ON public.bussanti FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_bussanti_cronologia ON public.bussanti;
CREATE TRIGGER trg_bussanti_cronologia AFTER INSERT OR DELETE OR UPDATE ON public.bussanti FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_categorie_movimento_aggiornato ON public.categorie_movimento;
CREATE TRIGGER trg_categorie_movimento_aggiornato BEFORE UPDATE ON public.categorie_movimento FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_categorie_movimento_cronologia ON public.categorie_movimento;
CREATE TRIGGER trg_categorie_movimento_cronologia AFTER INSERT OR DELETE OR UPDATE ON public.categorie_movimento FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_conto_movimenti_aggiornato ON public.conto_movimenti;
CREATE TRIGGER trg_conto_movimenti_aggiornato BEFORE UPDATE ON public.conto_movimenti FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_conto_movimenti_cronologia ON public.conto_movimenti;
CREATE TRIGGER trg_conto_movimenti_cronologia AFTER INSERT OR DELETE OR UPDATE ON public.conto_movimenti FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_documenti_cronologia ON public.documenti;
CREATE TRIGGER trg_documenti_cronologia AFTER INSERT OR DELETE OR UPDATE ON public.documenti FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_fasce_eta_aggiornato ON public.fasce_eta;
CREATE TRIGGER trg_fasce_eta_aggiornato BEFORE UPDATE ON public.fasce_eta FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_fasce_eta_cronologia ON public.fasce_eta;
CREATE TRIGGER trg_fasce_eta_cronologia AFTER INSERT OR DELETE OR UPDATE ON public.fasce_eta FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_fratelli_aggiornato ON public.fratelli;
CREATE TRIGGER trg_fratelli_aggiornato BEFORE UPDATE ON public.fratelli FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_log_cariche ON public.cariche_storico;
CREATE TRIGGER trg_log_cariche AFTER INSERT OR DELETE OR UPDATE ON public.cariche_storico FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_log_destinatari ON public.messaggi_destinatari;
CREATE TRIGGER trg_log_destinatari AFTER INSERT OR DELETE OR UPDATE ON public.messaggi_destinatari FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_log_fratelli ON public.fratelli;
CREATE TRIGGER trg_log_fratelli AFTER INSERT OR DELETE OR UPDATE ON public.fratelli FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_log_messaggi ON public.messaggi;
CREATE TRIGGER trg_log_messaggi AFTER INSERT OR DELETE OR UPDATE ON public.messaggi FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_log_modelli ON public.modelli_messaggio;
CREATE TRIGGER trg_log_modelli AFTER INSERT OR DELETE OR UPDATE ON public.modelli_messaggio FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_log_passaggi ON public.passaggi_grado;
CREATE TRIGGER trg_log_passaggi AFTER INSERT OR DELETE OR UPDATE ON public.passaggi_grado FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_loggia_aggiornato ON public.loggia;
CREATE TRIGGER trg_loggia_aggiornato BEFORE UPDATE ON public.loggia FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_messaggi_aggiornato ON public.messaggi;
CREATE TRIGGER trg_messaggi_aggiornato BEFORE UPDATE ON public.messaggi FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_modelli_aggiornato ON public.modelli_messaggio;
CREATE TRIGGER trg_modelli_aggiornato BEFORE UPDATE ON public.modelli_messaggio FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_parametri_quote_aggiornato ON public.parametri_quote;
CREATE TRIGGER trg_parametri_quote_aggiornato BEFORE UPDATE ON public.parametri_quote FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_scadenze_aggiornato ON public.scadenze;
CREATE TRIGGER trg_scadenze_aggiornato BEFORE UPDATE ON public.scadenze FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_scadenze_cronologia ON public.scadenze;
CREATE TRIGGER trg_scadenze_cronologia AFTER INSERT OR DELETE OR UPDATE ON public.scadenze FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_versamenti_aggiornato ON public.versamenti;
CREATE TRIGGER trg_versamenti_aggiornato BEFORE UPDATE ON public.versamenti FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_versamenti_controllo ON public.versamenti;
CREATE TRIGGER trg_versamenti_controllo BEFORE INSERT OR UPDATE ON public.versamenti FOR EACH ROW EXECUTE FUNCTION controlla_versamento();

DROP TRIGGER IF EXISTS trg_versamenti_cronologia ON public.versamenti;
CREATE TRIGGER trg_versamenti_cronologia AFTER INSERT OR DELETE OR UPDATE ON public.versamenti FOR EACH ROW EXECUTE FUNCTION registra_modifica();

DROP TRIGGER IF EXISTS trg_voci_quota_aggiornato ON public.voci_quota;
CREATE TRIGGER trg_voci_quota_aggiornato BEFORE UPDATE ON public.voci_quota FOR EACH ROW EXECUTE FUNCTION imposta_aggiornato_il();

DROP TRIGGER IF EXISTS trg_voci_quota_cronologia ON public.voci_quota;
CREATE TRIGGER trg_voci_quota_cronologia AFTER INSERT OR DELETE OR UPDATE ON public.voci_quota FOR EACH ROW EXECUTE FUNCTION registra_modifica();

drop policy if exists agape_gestione on public.agape_adesioni;
create policy agape_gestione on public.agape_adesioni as PERMISSIVE for ALL to authenticated
  using (((ruolo_corrente())::text = ANY (ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text, 'tesoriere'::text])))
  with check (((ruolo_corrente())::text = ANY (ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text, 'tesoriere'::text])));

drop policy if exists agape_propria_lettura on public.agape_adesioni;
create policy agape_propria_lettura on public.agape_adesioni as PERMISSIVE for SELECT to authenticated
  using ((fratello_id = fratello_mio()));

drop policy if exists agape_ospiti_gestione on public.agape_ospiti;
create policy agape_ospiti_gestione on public.agape_ospiti as PERMISSIVE for ALL to authenticated
  using (((ruolo_corrente())::text = ANY (ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text, 'tesoriere'::text])))
  with check (((ruolo_corrente())::text = ANY (ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text, 'tesoriere'::text])));

drop policy if exists agape_pagamenti_gestione on public.agape_pagamenti;
create policy agape_pagamenti_gestione on public.agape_pagamenti as PERMISSIVE for ALL to authenticated
  using (((ruolo_corrente())::text = ANY (ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text, 'tesoriere'::text])))
  with check (((ruolo_corrente())::text = ANY (ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text, 'tesoriere'::text])));

drop policy if exists backup_esecuzioni_admin on public.backup_esecuzioni;
create policy backup_esecuzioni_admin on public.backup_esecuzioni as PERMISSIVE for SELECT to authenticated
  using (lemmi_e_admin());

drop policy if exists backup_righe_admin on public.backup_righe;
create policy backup_righe_admin on public.backup_righe as PERMISSIVE for SELECT to authenticated
  using (lemmi_e_admin());

drop policy if exists biblioteca_cancellazione on public.biblioteca;
create policy biblioteca_cancellazione on public.biblioteca as PERMISSIVE for DELETE to authenticated
  using ((lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text]) OR (puo_caricare_biblioteca() AND (creato_da = auth.uid()))));

drop policy if exists biblioteca_inserimento on public.biblioteca;
create policy biblioteca_inserimento on public.biblioteca as PERMISSIVE for INSERT to authenticated
  with check ((puo_caricare_biblioteca() AND (creato_da = auth.uid())));

drop policy if exists biblioteca_lettura on public.biblioteca;
create policy biblioteca_lettura on public.biblioteca as PERMISSIVE for SELECT to authenticated
  using ((lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text]) OR (creato_da = auth.uid()) OR ((ruolo_corrente() IS NOT NULL) AND (visibilita = 'fratelli'::text))));

drop policy if exists biblioteca_modifica on public.biblioteca;
create policy biblioteca_modifica on public.biblioteca as PERMISSIVE for UPDATE to authenticated
  using ((lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text]) OR (puo_caricare_biblioteca() AND (creato_da = auth.uid()))))
  with check ((lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text]) OR (puo_caricare_biblioteca() AND (creato_da = auth.uid()))));

drop policy if exists bussanti_cancellazione on public.bussanti;
create policy bussanti_cancellazione on public.bussanti as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists bussanti_inserimento on public.bussanti;
create policy bussanti_inserimento on public.bussanti as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists bussanti_lettura on public.bussanti;
create policy bussanti_lettura on public.bussanti as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists bussanti_modifica on public.bussanti;
create policy bussanti_modifica on public.bussanti as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists cariche_storico_cancellazione on public.cariche_storico;
create policy cariche_storico_cancellazione on public.cariche_storico as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists cariche_storico_inserimento on public.cariche_storico;
create policy cariche_storico_inserimento on public.cariche_storico as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists cariche_storico_lettura on public.cariche_storico;
create policy cariche_storico_lettura on public.cariche_storico as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists cariche_storico_modifica on public.cariche_storico;
create policy cariche_storico_modifica on public.cariche_storico as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists fratello_proprie_cariche on public.cariche_storico;
create policy fratello_proprie_cariche on public.cariche_storico as PERMISSIVE for SELECT to authenticated
  using ((fratello_id = fratello_mio()));

drop policy if exists categorie_movimento_cancellazione on public.categorie_movimento;
create policy categorie_movimento_cancellazione on public.categorie_movimento as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists categorie_movimento_inserimento on public.categorie_movimento;
create policy categorie_movimento_inserimento on public.categorie_movimento as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists categorie_movimento_lettura on public.categorie_movimento;
create policy categorie_movimento_lettura on public.categorie_movimento as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists categorie_movimento_modifica on public.categorie_movimento;
create policy categorie_movimento_modifica on public.categorie_movimento as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists conto_movimenti_cancellazione on public.conto_movimenti;
create policy conto_movimenti_cancellazione on public.conto_movimenti as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists conto_movimenti_inserimento on public.conto_movimenti;
create policy conto_movimenti_inserimento on public.conto_movimenti as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists conto_movimenti_lettura on public.conto_movimenti;
create policy conto_movimenti_lettura on public.conto_movimenti as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists conto_movimenti_modifica on public.conto_movimenti;
create policy conto_movimenti_modifica on public.conto_movimenti as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists conto_saldi_lettura on public.conto_saldi;
create policy conto_saldi_lettura on public.conto_saldi as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists conto_saldi_scrittura on public.conto_saldi;
create policy conto_saldi_scrittura on public.conto_saldi as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists cronologia_lettura on public.cronologia_modifiche;
create policy cronologia_lettura on public.cronologia_modifiche as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists documenti_cancellazione on public.documenti;
create policy documenti_cancellazione on public.documenti as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists documenti_inserimento on public.documenti;
create policy documenti_inserimento on public.documenti as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists documenti_lettura on public.documenti;
create policy documenti_lettura on public.documenti as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists documenti_modifica on public.documenti;
create policy documenti_modifica on public.documenti as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists cariche_elenco_admin on public.elenco_cariche;
create policy cariche_elenco_admin on public.elenco_cariche as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app))
  with check ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists cariche_elenco_lettura on public.elenco_cariche;
create policy cariche_elenco_lettura on public.elenco_cariche as PERMISSIVE for SELECT to public
  using ((auth.uid() IS NOT NULL));

drop policy if exists elezioni_cancellazione on public.elezioni;
create policy elezioni_cancellazione on public.elezioni as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists elezioni_inserimento on public.elezioni;
create policy elezioni_inserimento on public.elezioni as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists elezioni_lettura on public.elezioni;
create policy elezioni_lettura on public.elezioni as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists elezioni_modifica on public.elezioni;
create policy elezioni_modifica on public.elezioni as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists eventi_conto_lettura on public.eventi_conto;
create policy eventi_conto_lettura on public.eventi_conto as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists eventi_conto_scrittura on public.eventi_conto;
create policy eventi_conto_scrittura on public.eventi_conto as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists fasce_eta_admin on public.fasce_eta;
create policy fasce_eta_admin on public.fasce_eta as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app))
  with check ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists fasce_eta_lettura on public.fasce_eta;
create policy fasce_eta_lettura on public.fasce_eta as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists fratelli_cancellazione on public.fratelli;
create policy fratelli_cancellazione on public.fratelli as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists fratelli_inserimento on public.fratelli;
create policy fratelli_inserimento on public.fratelli as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists fratelli_lettura on public.fratelli;
create policy fratelli_lettura on public.fratelli as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists fratelli_modifica on public.fratelli;
create policy fratelli_modifica on public.fratelli as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists fratelli_modifica_ammin_segretario on public.fratelli;
create policy fratelli_modifica_ammin_segretario on public.fratelli as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists fratello_propria_scheda on public.fratelli;
create policy fratello_propria_scheda on public.fratelli as PERMISSIVE for SELECT to authenticated
  using ((id = fratello_mio()));

drop policy if exists import_estratti_cancellazione on public.import_estratti;
create policy import_estratti_cancellazione on public.import_estratti as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists import_estratti_inserimento on public.import_estratti;
create policy import_estratti_inserimento on public.import_estratti as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists import_estratti_lettura on public.import_estratti;
create policy import_estratti_lettura on public.import_estratti as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists import_estratti_modifica on public.import_estratti;
create policy import_estratti_modifica on public.import_estratti as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists fratello_propri_lavori on public.lavori;
create policy fratello_propri_lavori on public.lavori as PERMISSIVE for SELECT to authenticated
  using ((fratello_id = fratello_mio()));

drop policy if exists fratello_lavori_caricati on public.lavori;
create policy fratello_lavori_caricati on public.lavori as PERMISSIVE for SELECT to authenticated
  using (((caricata_da IS NOT NULL) AND (caricata_da = fratello_mio())));

drop policy if exists lavori_cancellazione on public.lavori;
create policy lavori_cancellazione on public.lavori as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists lavori_inserimento on public.lavori;
create policy lavori_inserimento on public.lavori as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists lavori_lettura on public.lavori;
create policy lavori_lettura on public.lavori as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists lavori_modifica on public.lavori;
create policy lavori_modifica on public.lavori as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists loggia_admin on public.loggia;
create policy loggia_admin on public.loggia as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app))
  with check ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists loggia_lettura on public.loggia;
create policy loggia_lettura on public.loggia as PERMISSIVE for SELECT to public
  using ((auth.uid() IS NOT NULL));

drop policy if exists messaggi_cancellazione on public.messaggi;
create policy messaggi_cancellazione on public.messaggi as PERMISSIVE for DELETE to public
  using (((ruolo_corrente() = 'amministratore'::ruolo_app) OR ((stato = 'bozza'::stato_messaggio) AND ((ruolo_corrente() = 'segretario'::ruolo_app) OR ((ruolo_corrente() = 'tesoriere'::ruolo_app) AND (categoria = 'sollecito'::categoria_messaggio))))));

drop policy if exists messaggi_inserimento on public.messaggi;
create policy messaggi_inserimento on public.messaggi as PERMISSIVE for INSERT to public
  with check (((stato = 'bozza'::stato_messaggio) AND ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])) OR ((ruolo_corrente() = 'tesoriere'::ruolo_app) AND (categoria = 'sollecito'::categoria_messaggio)))));

drop policy if exists messaggi_lettura on public.messaggi;
create policy messaggi_lettura on public.messaggi as PERMISSIVE for SELECT to public
  using (((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])) OR ((ruolo_corrente() = 'tesoriere'::ruolo_app) AND (categoria = 'sollecito'::categoria_messaggio))));

drop policy if exists messaggi_modifica on public.messaggi;
create policy messaggi_modifica on public.messaggi as PERMISSIVE for UPDATE to public
  using (((ruolo_corrente() = 'amministratore'::ruolo_app) OR ((stato = ANY (ARRAY['bozza'::stato_messaggio, 'in_approvazione'::stato_messaggio])) AND ((ruolo_corrente() = 'segretario'::ruolo_app) OR ((ruolo_corrente() = 'tesoriere'::ruolo_app) AND (categoria = 'sollecito'::categoria_messaggio))))))
  with check (((ruolo_corrente() = 'amministratore'::ruolo_app) OR ((stato = ANY (ARRAY['bozza'::stato_messaggio, 'in_approvazione'::stato_messaggio])) AND ((ruolo_corrente() = 'segretario'::ruolo_app) OR ((ruolo_corrente() = 'tesoriere'::ruolo_app) AND (categoria = 'sollecito'::categoria_messaggio))))));

drop policy if exists destinatari_cancellazione on public.messaggi_destinatari;
create policy destinatari_cancellazione on public.messaggi_destinatari as PERMISSIVE for DELETE to public
  using (puo_modificare_messaggio(messaggio_id));

drop policy if exists destinatari_inserimento on public.messaggi_destinatari;
create policy destinatari_inserimento on public.messaggi_destinatari as PERMISSIVE for INSERT to public
  with check (puo_modificare_messaggio(messaggio_id));

drop policy if exists destinatari_lettura on public.messaggi_destinatari;
create policy destinatari_lettura on public.messaggi_destinatari as PERMISSIVE for SELECT to public
  using (puo_vedere_messaggio(messaggio_id));

drop policy if exists destinatari_modifica on public.messaggi_destinatari;
create policy destinatari_modifica on public.messaggi_destinatari as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app))
  with check ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists modelli_cancellazione on public.modelli_loggia;
create policy modelli_cancellazione on public.modelli_loggia as PERMISSIVE for DELETE to authenticated
  using (lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'segretario'::text]));

drop policy if exists modelli_inserimento on public.modelli_loggia;
create policy modelli_inserimento on public.modelli_loggia as PERMISSIVE for INSERT to authenticated
  with check (lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'segretario'::text]));

drop policy if exists modelli_lettura on public.modelli_loggia;
create policy modelli_lettura on public.modelli_loggia as PERMISSIVE for SELECT to authenticated
  using (lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text]));

drop policy if exists modelli_modifica on public.modelli_loggia;
create policy modelli_modifica on public.modelli_loggia as PERMISSIVE for UPDATE to authenticated
  using (lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'segretario'::text]))
  with check (lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'segretario'::text]));

drop policy if exists modelli_lettura on public.modelli_messaggio;
create policy modelli_lettura on public.modelli_messaggio as PERMISSIVE for SELECT to public
  using (((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])) OR ((ruolo_corrente() = 'tesoriere'::ruolo_app) AND (categoria = 'sollecito'::categoria_messaggio))));

drop policy if exists modelli_scrittura on public.modelli_messaggio;
create policy modelli_scrittura on public.modelli_messaggio as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists caselle_rinnovi_lettura on public.caselle_rinnovi;
create policy caselle_rinnovi_lettura on public.caselle_rinnovi as permissive for select to authenticated
  using (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app, 'venerabile'::public.ruolo_app]));
drop policy if exists caselle_rinnovi_scrittura on public.caselle_rinnovi;
create policy caselle_rinnovi_scrittura on public.caselle_rinnovi as permissive for all to authenticated
  using (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app]))
  with check (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app]));

drop policy if exists segreteria_attivita_lettura on public.segreteria_attivita;
create policy segreteria_attivita_lettura on public.segreteria_attivita as permissive for select to authenticated
  using (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app, 'venerabile'::public.ruolo_app]));
drop policy if exists segreteria_attivita_scrittura on public.segreteria_attivita;
create policy segreteria_attivita_scrittura on public.segreteria_attivita as permissive for all to authenticated
  using (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app]))
  with check (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app]));
drop policy if exists segreteria_eventi_lettura on public.segreteria_eventi;
create policy segreteria_eventi_lettura on public.segreteria_eventi as permissive for select to authenticated
  using (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app, 'venerabile'::public.ruolo_app]));
drop policy if exists segreteria_eventi_scrittura on public.segreteria_eventi;
create policy segreteria_eventi_scrittura on public.segreteria_eventi as permissive for all to authenticated
  using (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app]))
  with check (public.ruolo_corrente() = any (array['amministratore'::public.ruolo_app, 'segretario'::public.ruolo_app]));

drop policy if exists originali_cartacei_lettura on public.originali_cartacei;
create policy originali_cartacei_lettura on public.originali_cartacei as PERMISSIVE for SELECT to authenticated
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app, 'venerabile'::ruolo_app])));

drop policy if exists originali_cartacei_scrittura on public.originali_cartacei;
create policy originali_cartacei_scrittura on public.originali_cartacei as PERMISSIVE for ALL to authenticated
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists originali_movimenti_lettura on public.originali_movimenti;
create policy originali_movimenti_lettura on public.originali_movimenti as PERMISSIVE for SELECT to authenticated
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app, 'venerabile'::ruolo_app])));

drop policy if exists originali_movimenti_scrittura on public.originali_movimenti;
create policy originali_movimenti_scrittura on public.originali_movimenti as PERMISSIVE for ALL to authenticated
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists parametri_quote_admin on public.parametri_quote;
create policy parametri_quote_admin on public.parametri_quote as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app))
  with check ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists parametri_quote_lettura on public.parametri_quote;
create policy parametri_quote_lettura on public.parametri_quote as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists fratello_propri_passaggi on public.passaggi_grado;
create policy fratello_propri_passaggi on public.passaggi_grado as PERMISSIVE for SELECT to authenticated
  using ((fratello_id = fratello_mio()));

drop policy if exists passaggi_cancellazione on public.passaggi_grado;
create policy passaggi_cancellazione on public.passaggi_grado as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists passaggi_inserimento on public.passaggi_grado;
create policy passaggi_inserimento on public.passaggi_grado as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists passaggi_lettura on public.passaggi_grado;
create policy passaggi_lettura on public.passaggi_grado as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists passaggi_modifica on public.passaggi_grado;
create policy passaggi_modifica on public.passaggi_grado as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists piano_rate_admin on public.piano_rate;
create policy piano_rate_admin on public.piano_rate as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app))
  with check ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists piano_rate_lettura on public.piano_rate;
create policy piano_rate_lettura on public.piano_rate as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists pratiche_lettura on public.pratiche;
create policy pratiche_lettura on public.pratiche as PERMISSIVE for SELECT to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app, 'venerabile'::ruolo_app]))))));

drop policy if exists pratiche_scrittura on public.pratiche;
create policy pratiche_scrittura on public.pratiche as PERMISSIVE for ALL to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))))
  with check ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))));

drop policy if exists pratiche_date_lettura on public.pratiche_date;
create policy pratiche_date_lettura on public.pratiche_date as PERMISSIVE for SELECT to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app, 'venerabile'::ruolo_app]))))));

drop policy if exists pratiche_date_scrittura on public.pratiche_date;
create policy pratiche_date_scrittura on public.pratiche_date as PERMISSIVE for ALL to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))))
  with check ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))));

drop policy if exists pratiche_passi_lettura on public.pratiche_passi;
create policy pratiche_passi_lettura on public.pratiche_passi as PERMISSIVE for SELECT to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app, 'venerabile'::ruolo_app]))))));

drop policy if exists pratiche_passi_scrittura on public.pratiche_passi;
create policy pratiche_passi_scrittura on public.pratiche_passi as PERMISSIVE for ALL to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))))
  with check ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))));

drop policy if exists presenze_lettura on public.presenze_verbale;
create policy presenze_lettura on public.presenze_verbale as PERMISSIVE for SELECT to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))))));

drop policy if exists presenze_scrittura on public.presenze_verbale;
create policy presenze_scrittura on public.presenze_verbale as PERMISSIVE for ALL to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))))
  with check ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))));

drop policy if exists profili_admin on public.profili;
create policy profili_admin on public.profili as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app))
  with check ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists profili_lettura on public.profili;
create policy profili_lettura on public.profili as PERMISSIVE for SELECT to public
  using (((user_id = auth.uid()) OR (ruolo_corrente() = 'amministratore'::ruolo_app)));

drop policy if exists push_proprie_cancellazione on public.push_iscrizioni;
create policy push_proprie_cancellazione on public.push_iscrizioni as PERMISSIVE for DELETE to authenticated
  using ((user_id = auth.uid()));

drop policy if exists push_proprie_inserimento on public.push_iscrizioni;
create policy push_proprie_inserimento on public.push_iscrizioni as PERMISSIVE for INSERT to authenticated
  with check ((user_id = auth.uid()));

drop policy if exists push_proprie_lettura on public.push_iscrizioni;
create policy push_proprie_lettura on public.push_iscrizioni as PERMISSIVE for SELECT to authenticated
  using ((user_id = auth.uid()));

drop policy if exists registro_attivita_admin on public.registro_attivita;
create policy registro_attivita_admin on public.registro_attivita as PERMISSIVE for SELECT to authenticated
  using (lemmi_e_admin());

drop policy if exists scadenze_cancellazione on public.scadenze;
create policy scadenze_cancellazione on public.scadenze as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists scadenze_inserimento on public.scadenze;
create policy scadenze_inserimento on public.scadenze as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists scadenze_lettura on public.scadenze;
create policy scadenze_lettura on public.scadenze as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists scadenze_modifica on public.scadenze;
create policy scadenze_modifica on public.scadenze as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists tornate_cancellazione on public.tornate;
create policy tornate_cancellazione on public.tornate as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists tornate_inserimento on public.tornate;
create policy tornate_inserimento on public.tornate as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists tornate_lettura on public.tornate;
create policy tornate_lettura on public.tornate as PERMISSIVE for SELECT to public
  using ((auth.uid() IS NOT NULL));

drop policy if exists tornate_modifica on public.tornate;
create policy tornate_modifica on public.tornate as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists verbali_lettura on public.verbali;
create policy verbali_lettura on public.verbali as PERMISSIVE for SELECT to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))))));

drop policy if exists verbali_scrittura on public.verbali;
create policy verbali_scrittura on public.verbali as PERMISSIVE for ALL to authenticated
  using ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))))
  with check ((EXISTS ( SELECT 1
   FROM profili p
  WHERE ((p.user_id = auth.uid()) AND (p.ruolo = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))))));

drop policy if exists versamenti_cancellazione on public.versamenti;
create policy versamenti_cancellazione on public.versamenti as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists versamenti_inserimento on public.versamenti;
create policy versamenti_inserimento on public.versamenti as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists versamenti_lettura on public.versamenti;
create policy versamenti_lettura on public.versamenti as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists versamenti_modifica on public.versamenti;
create policy versamenti_modifica on public.versamenti as PERMISSIVE for UPDATE to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])))
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists voci_quota_admin on public.voci_quota;
create policy voci_quota_admin on public.voci_quota as PERMISSIVE for ALL to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app))
  with check ((ruolo_corrente() = 'amministratore'::ruolo_app));

drop policy if exists voci_quota_lettura on public.voci_quota;
create policy voci_quota_lettura on public.voci_quota as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app, 'tesoriere'::ruolo_app])));

drop policy if exists biblioteca_file_cancellazione on storage.objects;
create policy biblioteca_file_cancellazione on storage.objects as PERMISSIVE for DELETE to authenticated
  using (((bucket_id = 'biblioteca'::text) AND biblioteca_file_mio(name, owner_id)));

drop policy if exists biblioteca_file_inserimento on storage.objects;
create policy biblioteca_file_inserimento on storage.objects as PERMISSIVE for INSERT to authenticated
  with check (((bucket_id = 'biblioteca'::text) AND puo_caricare_biblioteca()));

drop policy if exists biblioteca_file_lettura on storage.objects;
create policy biblioteca_file_lettura on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'biblioteca'::text) AND biblioteca_file_visibile(name)));

drop policy if exists biblioteca_file_modifica on storage.objects;
create policy biblioteca_file_modifica on storage.objects as PERMISSIVE for UPDATE to authenticated
  using (((bucket_id = 'biblioteca'::text) AND biblioteca_file_mio(name, owner_id)))
  with check (((bucket_id = 'biblioteca'::text) AND biblioteca_file_mio(name, owner_id)));

drop policy if exists documenti_loggia_cancellazione on storage.objects;
create policy documenti_loggia_cancellazione on storage.objects as PERMISSIVE for DELETE to authenticated
  using (((bucket_id = 'documenti-loggia'::text) AND (ruolo_corrente() = 'amministratore'::ruolo_app)));

drop policy if exists documenti_loggia_inserimento on storage.objects;
create policy documenti_loggia_inserimento on storage.objects as PERMISSIVE for INSERT to authenticated
  with check (((bucket_id = 'documenti-loggia'::text) AND (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'segretario'::ruolo_app]))));

drop policy if exists documenti_loggia_lettura on storage.objects;
create policy documenti_loggia_lettura on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'documenti-loggia'::text) AND (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))));

drop policy if exists "lemmi modelli cancellazione" on storage.objects;
create policy "lemmi modelli cancellazione" on storage.objects as PERMISSIVE for DELETE to authenticated
  using (((bucket_id = 'modelli'::text) AND lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'segretario'::text])));

drop policy if exists "lemmi modelli inserimento" on storage.objects;
create policy "lemmi modelli inserimento" on storage.objects as PERMISSIVE for INSERT to authenticated
  with check (((bucket_id = 'modelli'::text) AND lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'segretario'::text])));

drop policy if exists "lemmi modelli lettura" on storage.objects;
create policy "lemmi modelli lettura" on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'modelli'::text) AND lemmi_ruolo_in(VARIADIC ARRAY['amministratore'::text, 'venerabile'::text, 'segretario'::text])));

drop policy if exists tavole_cancellazione on storage.objects;
create policy tavole_cancellazione on storage.objects as PERMISSIVE for DELETE to authenticated
  using (((bucket_id = 'tavole'::text) AND (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))));

drop policy if exists tavole_inserimento on storage.objects;
create policy tavole_inserimento on storage.objects as PERMISSIVE for INSERT to authenticated
  with check (((bucket_id = 'tavole'::text) AND (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))));

drop policy if exists tavole_lettura on storage.objects;
create policy tavole_lettura on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'tavole'::text) AND (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))));

drop policy if exists tavole_lettura_fratelli on storage.objects;
create policy tavole_lettura_fratelli on storage.objects as PERMISSIVE for SELECT to authenticated
  using (((bucket_id = 'tavole'::text) AND tavola_file_visibile(name)));

drop policy if exists tavole_modifica on storage.objects;
create policy tavole_modifica on storage.objects as PERMISSIVE for UPDATE to authenticated
  using (((bucket_id = 'tavole'::text) AND (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))))
  with check (((bucket_id = 'tavole'::text) AND (ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app]))));

-- Tavole semplificate (aggiornamento 48)
drop policy if exists tavole_inserimento_fratello on storage.objects;
create policy tavole_inserimento_fratello on storage.objects as permissive for insert to authenticated
  with check (bucket_id = 'tavole'
    and public.ruolo_corrente() = 'fratello'::public.ruolo_app
    and public.fratello_mio() is not null
    and (storage.foldername(name))[1] = 'fratelli'
    and (storage.foldername(name))[2] = public.fratello_mio()::text);

-- 3) e toglie solo file della propria cartella che non servono ad altre tavole
drop policy if exists tavole_lettura_cartella_fratello on storage.objects;
create policy tavole_lettura_cartella_fratello on storage.objects as permissive for select to authenticated
  using (bucket_id = 'tavole'
    and public.ruolo_corrente() = 'fratello'::public.ruolo_app
    and public.fratello_mio() is not null
    and (storage.foldername(name))[1] = 'fratelli'
    and (storage.foldername(name))[2] = public.fratello_mio()::text);

drop policy if exists tavole_cancellazione_fratello on storage.objects;
create policy tavole_cancellazione_fratello on storage.objects as permissive for delete to authenticated
  using (bucket_id = 'tavole'
    and public.ruolo_corrente() = 'fratello'::public.ruolo_app
    and public.fratello_mio() is not null
    and (storage.foldername(name))[1] = 'fratelli'
    and (storage.foldername(name))[2] = public.fratello_mio()::text
    and not exists (select 1 from public.lavori l where l.file_path = storage.objects.name));

-- (fratello_salva_tavola e fratello_elimina_tavola: vedi sopra, versione dello script 54)

-- Capitazione automatica, una o due rate a scelta del Fratello (aggiornamento 60)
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
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'tesoriere') then
    raise exception 'Operazione riservata ad amministratore e Tesoriere.';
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

-- Conto gestione salvato (aggiornamento 61)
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

-- Convocazioni e comunicazioni per e-mail (aggiornamenti 58, 62, 63 e 64): link Meet ricorrente e registro degli invii
alter table public.loggia add column if not exists link_meet text;
create table if not exists public.invii_convocazione (
  id uuid not null default gen_random_uuid(),
  tornata_id uuid references public.tornate(id) on delete cascade,
  tipo text not null default 'convocazione',
  canale text not null default 'email',
  destinatari integer,
  senza_email integer,
  non_recapitati integer,
  elenco jsonb,
  oggetto text,
  testo text,
  ricevuta boolean not null default false,
  allegati jsonb,
  inviato_da uuid default auth.uid(),
  inviato_da_nome text,
  inviato_il timestamp with time zone not null default now(),
  constraint invii_convocazione_pkey primary key (id),
  constraint invii_convocazione_canale_check check (canale in ('email', 'email_app', 'whatsapp')),
  constraint invii_convocazione_tipo_check check (tipo in ('convocazione', 'comunicazione', 'risposta', 'inoltro'))
);
create index if not exists invii_convocazione_tipo_idx on public.invii_convocazione (tipo, inviato_il desc);
create index if not exists invii_convocazione_tornata_idx on public.invii_convocazione (tornata_id);
alter table public.invii_convocazione enable row level security;

drop policy if exists invii_convocazione_lettura on public.invii_convocazione;
create policy invii_convocazione_lettura on public.invii_convocazione as PERMISSIVE for SELECT to public
  using ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])));

drop policy if exists invii_convocazione_inserimento on public.invii_convocazione;
create policy invii_convocazione_inserimento on public.invii_convocazione as PERMISSIVE for INSERT to public
  with check ((ruolo_corrente() = ANY (ARRAY['amministratore'::ruolo_app, 'venerabile'::ruolo_app, 'segretario'::ruolo_app])) and inviato_da = auth.uid());

drop policy if exists invii_convocazione_cancellazione on public.invii_convocazione;
create policy invii_convocazione_cancellazione on public.invii_convocazione as PERMISSIVE for DELETE to public
  using ((ruolo_corrente() = 'amministratore'::ruolo_app));

-- Liberatoria al primo accesso e consensi privacy (aggiornamento 65)
-- Ogni utente, al primo accesso (e a ogni nuova versione del testo), accetta le condizioni d'uso e l'impegno di
-- riservatezza con due caselle obbligatorie e due consensi facoltativi (foto, recapiti visibili agli altri Fratelli).
-- Qui si registra chi ha accettato, quando, quale versione del testo (con la sua impronta SHA-256) e quali consensi.
-- I consensi facoltativi si cambiano solo con la funzione aggiorna_consensi_privacy; nessuno può modificare o cancellare
-- un'accettazione (resta come prova). Legge il singolo utente le proprie righe, l'amministratore tutte.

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

-- Manutenzione automatica e ricevute di lettura (aggiornamento 66)
-- Pulizia dei registri oltre 12 mesi, segnale di vita da GitHub, copie scaricate fuori da Supabase, ricevute di lettura.

-- ---------- stato della manutenzione (una riga per voce) ----------
create table if not exists public.stato_manutenzione (
  chiave text primary key,
  quando timestamptz not null default now(),
  dettaglio jsonb not null default '{}'::jsonb
);
alter table public.stato_manutenzione enable row level security;
drop policy if exists stato_manutenzione_lettura on public.stato_manutenzione;
create policy stato_manutenzione_lettura on public.stato_manutenzione for select to authenticated
  using (coalesce(public.ruolo_corrente()::text, '') = 'amministratore');
revoke insert, update, delete on public.stato_manutenzione from anon, authenticated;
grant select on public.stato_manutenzione to authenticated;

-- ---------- 1) pulizia dei registri oltre 12 mesi ----------
create or replace function public.pulisci_registri()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_limite timestamptz := now() - interval '12 months';
  n1 bigint := 0; n2 bigint := 0; n3 bigint := 0;
  v jsonb;
begin
  delete from public.registro_attivita where quando < v_limite;
  get diagnostics n1 = row_count;
  delete from public.cronologia_modifiche where quando < v_limite;
  get diagnostics n2 = row_count;
  begin
    delete from auth.audit_log_entries where created_at < v_limite;
    get diagnostics n3 = row_count;
  exception when others then n3 := 0;   -- se il registro di Supabase non è accessibile si va avanti
  end;
  v := jsonb_build_object('registro_attivita', n1, 'cronologia_modifiche', n2, 'accessi_supabase', n3, 'prima_del', v_limite);
  insert into public.stato_manutenzione (chiave, quando, dettaglio) values ('pulizia_registri', now(), v)
    on conflict (chiave) do update set quando = excluded.quando, dettaglio = excluded.dettaglio;
  return v;
end $$;
revoke all on function public.pulisci_registri() from public, anon, authenticated;


-- ---------- 2) segnale di vita da GitHub ----------
create or replace function public.segnale_vita()
returns text language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.stato_manutenzione (chiave, quando, dettaglio) values ('segnale_github', now(), '{}'::jsonb)
    on conflict (chiave) do update set quando = excluded.quando;
  return 'ok';
end $$;
revoke all on function public.segnale_vita() from public;
grant execute on function public.segnale_vita() to anon, authenticated;

-- ---------- 3) copie scaricate fuori da Supabase ----------
create or replace function public.registra_copia_esterna(p_tipo text, p_byte bigint default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_nome text;
begin
  if coalesce(public.ruolo_corrente()::text, '') <> 'amministratore' then
    raise exception 'Solo l''amministratore registra le copie di sicurezza';
  end if;
  select coalesce(nome_visualizzato, '') into v_nome from public.profili where user_id = auth.uid();
  insert into public.stato_manutenzione (chiave, quando, dettaglio)
    values ('copia_esterna', now(), jsonb_build_object('tipo', left(coalesce(p_tipo, ''), 40), 'byte', p_byte, 'da', v_nome, 'utente', auth.uid()))
    on conflict (chiave) do update set quando = excluded.quando, dettaglio = excluded.dettaglio;
  insert into public.stato_manutenzione (chiave, quando, dettaglio)
    values ('copia_esterna_' || left(coalesce(p_tipo, 'altro'), 40), now(), jsonb_build_object('byte', p_byte, 'da', v_nome))
    on conflict (chiave) do update set quando = excluded.quando, dettaglio = excluded.dettaglio;
end $$;
revoke all on function public.registra_copia_esterna(text, bigint) from public, anon;
grant execute on function public.registra_copia_esterna(text, bigint) to authenticated;

-- ---------- 4) ricevute di lettura ----------
create table if not exists public.ricevute_lettura (
  id bigint generated always as identity primary key,
  invio_id uuid not null references public.invii_convocazione(id) on delete cascade,
  fratello_id uuid,
  email text not null,
  letta_il timestamptz,
  registrata_il timestamptz not null default now(),
  constraint ricevute_lettura_unica unique (invio_id, email)
);
create index if not exists ricevute_lettura_invio on public.ricevute_lettura (invio_id);
alter table public.ricevute_lettura enable row level security;
drop policy if exists ricevute_lettura_lettura on public.ricevute_lettura;
create policy ricevute_lettura_lettura on public.ricevute_lettura for select to authenticated
  using (coalesce(public.ruolo_corrente()::text, '') in ('amministratore', 'venerabile', 'segretario'));
revoke insert, update, delete on public.ricevute_lettura from anon, authenticated;
grant select on public.ricevute_lettura to authenticated;

-- p: elenco di ricevute lette dalla casella: [{ da, destinatario, original_mid, oggetto, data, esito }]
-- Abbinamento: prima con l'identificativo del messaggio inviato dall'app (lemmi-<id invio>-...), altrimenti con
-- l'oggetto della ricevuta che contiene quello dell'invio, tra gli invii con ricevuta degli ultimi 90 giorni.
create or replace function public.registra_ricevute(p jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r jsonb; v_invio uuid; v_mid text; v_data timestamptz; e1 text; e2 text;
  v_fr text; v_em text; n integer; tot integer := 0;
begin
  if coalesce(public.ruolo_corrente()::text, '') not in ('amministratore', 'venerabile', 'segretario') then
    raise exception 'Operazione riservata ad amministratore, Venerabile e Segretario';
  end if;
  if p is null or jsonb_typeof(p) <> 'array' then return 0; end if;
  for r in select x from jsonb_array_elements(p) as t(x) limit 1000 loop
    if lower(coalesce(r->>'esito', '')) in ('deleted', 'denied', 'failed') then continue; end if;
    e1 := lower(trim(coalesce(r->>'destinatario', '')));
    e2 := lower(trim(coalesce(r->>'da', '')));
    begin v_data := (r->>'data')::timestamptz; exception when others then v_data := now(); end;
    v_data := coalesce(v_data, now());
    v_invio := null;
    v_mid := substring(coalesce(r->>'original_mid', '') from 'lemmi-([0-9a-fA-F-]{36})-');
    if v_mid is not null then
      select id into v_invio from public.invii_convocazione where id = v_mid::uuid;
    end if;
    if v_invio is null then
      select i.id into v_invio from public.invii_convocazione i
       where i.ricevuta and i.canale = 'email_app'
         and i.inviato_il <= v_data + interval '1 hour' and i.inviato_il >= v_data - interval '90 days'
         and coalesce(i.oggetto, '') <> ''
         and position(lower(i.oggetto) in lower(coalesce(r->>'oggetto', ''))) > 0
         and exists (select 1 from jsonb_array_elements(coalesce(i.elenco, '[]'::jsonb)) el where lower(el->>'email') in (e1, e2))
       order by i.inviato_il desc limit 1;
    end if;
    if v_invio is null then continue; end if;
    v_fr := null; v_em := null;
    select el->>'id', el->>'email' into v_fr, v_em
      from public.invii_convocazione i, jsonb_array_elements(coalesce(i.elenco, '[]'::jsonb)) el
     where i.id = v_invio and lower(el->>'email') in (e1, e2) limit 1;
    if v_em is null then continue; end if;   -- non era tra i destinatari di quell'invio
    insert into public.ricevute_lettura (invio_id, fratello_id, email, letta_il)
      values (v_invio, case when v_fr ~ '^[0-9a-fA-F-]{36}$' then v_fr::uuid end, lower(v_em), v_data)
      on conflict (invio_id, email) do nothing;
    get diagnostics n = row_count;
    tot := tot + n;
  end loop;
  insert into public.stato_manutenzione (chiave, quando, dettaglio) values ('ricevute_lettura', now(), jsonb_build_object('nuove', tot))
    on conflict (chiave) do update set quando = excluded.quando, dettaglio = excluded.dettaglio;
  return tot;
end $$;
revoke all on function public.registra_ricevute(jsonb) from public, anon;
grant execute on function public.registra_ricevute(jsonb) to authenticated;

-- archivio file: biblioteca (privato: t, limite: 52428800 byte)

-- archivio file: estratti-conto (privato: t, limite: 20971520 byte; creato dallo script 59)

-- archivio file: documenti-loggia (privato: t, limite: 10485760 byte)

-- archivio file: modelli (privato: t, limite: 10485760 byte)

-- archivio file: tavole (privato: t, limite: 10485760 byte)

-- pianificazione lemmi-backup-giornaliero: 30 1 * * * (attiva: t)

-- pianificazione lemmi-notifiche: 0 7 * * * (attiva: t)

-- pianificazione lemmi-pulizia-registri: 15 3 * * * (attiva: t; creata dallo script 66)

revoke all on function public.registra_tronco(uuid, numeric, text) from public, anon;
grant execute on function public.registra_tronco(uuid, numeric, text) to authenticated;
revoke all on function public.elenco_autori_tavole() from public, anon;
grant execute on function public.elenco_autori_tavole() to authenticated;
revoke all on function public.fratello_salva_tavola(uuid, text, text, text, date, date, text, text, text, bigint, uuid, text) from public, anon;
grant execute on function public.fratello_salva_tavola(uuid, text, text, text, date, date, text, text, text, bigint, uuid, text) to authenticated;
revoke all on function public.fratello_elimina_tavola(uuid) from public, anon;
grant execute on function public.fratello_elimina_tavola(uuid) to authenticated;
revoke all on function public.registra_operazione_utente(uuid, text, jsonb) from public, anon;
grant execute on function public.registra_operazione_utente(uuid, text, jsonb) to authenticated;
