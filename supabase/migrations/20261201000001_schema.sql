-- =====================================================================
-- Quiz « 1 contre tous » — Schéma de base, RLS, stockage
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Animateurs
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Contenus
-- ---------------------------------------------------------------------
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);
create index if not exists games_owner_idx on public.games(owner);

create table if not exists public.themes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now(),
  unique (game_id, name)
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  theme_id uuid not null references public.themes(id) on delete cascade,
  level int not null check (level between 1 and 50),
  prompt text not null check (length(trim(prompt)) > 0),
  choice1 text not null,
  choice2 text not null,
  choice3 text not null,
  correct int not null check (correct between 0 and 2),   -- index 0..2
  extra_choice text,                                       -- 4e proposition (fausse)
  media_type text check (media_type in ('image','audio','video')),
  media_url text,
  is_selection boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists questions_game_level_idx on public.questions(game_id, level);

create table if not exists public.sounds (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event text not null check (event in ('suspense','correct','wrong','rescue','elimination','champion','intro','hacker','bonus',
                                     'themes','answers_closed','victory','background')),
  name text not null,
  path text not null,             -- chemin dans le bucket "sounds"
  created_at timestamptz not null default now()
);
create index if not exists sounds_owner_idx on public.sounds(owner);

-- Réglage "jouer aussi chez les joueurs" par événement (une ligne par animateur/événement)
create table if not exists public.sound_settings (
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event text not null,
  play_on_players boolean not null default false,
  primary key (owner, event)
);

-- ---------------------------------------------------------------------
-- Parties
-- ---------------------------------------------------------------------
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete restrict,
  name text,
  code text not null unique,
  hacker_code text not null,
  settings jsonb not null,
  status text not null default 'lobby' check (status in ('lobby','running','finished')),
  phase text not null default 'lobby',
  locked boolean not null default false,
  paused boolean not null default false,
  paused_at timestamptz,
  round_no int not null default 0,
  current_round_id uuid,
  current_turn_id uuid,
  ui jsonb not null default '{}'::jsonb,       -- données d'affichage de l'étape en cours
  last_event jsonb,                            -- dernier événement annoncé
  event_seq int not null default 0,
  dirty boolean not null default false,       -- diffusion différée (inscriptions, bonus du public)
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists sessions_owner_idx on public.sessions(owner);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  pseudo text not null,
  token uuid not null default gen_random_uuid(),
  status text not null default 'alive' check (status in ('alive','eliminated','kicked')),
  role text not null default 'public' check (role in ('public','candidate')),
  immunity boolean not null default false,
  streak int not null default 0,
  score int not null default 0,
  bonus jsonb not null default '{}'::jsonb,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create unique index if not exists players_pseudo_uq on public.players(session_id, lower(pseudo));
create unique index if not exists players_token_uq on public.players(token);

create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  number int not null,
  candidate_id uuid references public.players(id) on delete set null,
  pot int not null default 0,
  survivors int,
  gain int,
  immunity_awarded boolean not null default false,
  double_rescue boolean not null default false,
  candidate_bonus jsonb not null default '{}'::jsonb,
  status text not null default 'selection' check (status in ('selection','playing','finished')),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  kind text not null check (kind in ('selection','turn')),
  number int not null,
  level int,
  theme_options jsonb not null default '[]'::jsonb,   -- [{theme_id, theme_name, question_id}]
  chosen_idx int,
  question_id uuid references public.questions(id) on delete set null,
  extra_choice text,
  choice_order int[],          -- ordre d'affichage des propositions (indices d'origine) quand il y a une 4e proposition
  see_questions boolean not null default false,
  phase text not null default 'theme_choice',
  started_at timestamptz,
  deadline timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists turns_round_idx on public.turns(round_id);

create table if not exists public.answers (
  id uuid primary key default gen_random_uuid(),
  turn_id uuid not null references public.turns(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  choice int not null,
  answered_at timestamptz not null default clock_timestamp(),
  correct boolean,
  eliminated boolean not null default false,
  spectator boolean not null default false,     -- réponse d'un joueur déjà éliminé (sans effet sur la partie)
  unique (turn_id, player_id)
);

create table if not exists public.player_effects (
  turn_id uuid not null references public.turns(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  kind text not null check (kind in ('remove','dist')),
  data jsonb not null default '{}'::jsonb,
  primary key (turn_id, player_id, kind)
);

create table if not exists public.used_questions (
  session_id uuid not null references public.sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  primary key (session_id, question_id)
);

create table if not exists public.events (
  id bigserial primary key,
  session_id uuid not null references public.sessions(id) on delete cascade,
  round_no int,
  turn_no int,
  type text not null,
  actor text,                    -- host | hacker | candidate | player | system
  payload jsonb not null default '{}'::jsonb,
  snapshot jsonb,                -- état avant l'action (pour « annuler »)
  undone boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists events_session_idx on public.events(session_id, id);

-- État public diffusé en temps réel (ne contient JAMAIS la bonne réponse avant révélation)
create table if not exists public.session_public (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.profiles       enable row level security;
alter table public.games          enable row level security;
alter table public.themes         enable row level security;
alter table public.questions      enable row level security;
alter table public.sounds         enable row level security;
alter table public.sound_settings enable row level security;
alter table public.sessions       enable row level security;
alter table public.players        enable row level security;
alter table public.rounds         enable row level security;
alter table public.turns          enable row level security;
alter table public.answers        enable row level security;
alter table public.player_effects enable row level security;
alter table public.used_questions enable row level security;
alter table public.events         enable row level security;
alter table public.session_public enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select to authenticated using (id = auth.uid());

drop policy if exists "own games" on public.games;
create policy "own games" on public.games for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "own themes" on public.themes;
create policy "own themes" on public.themes for all to authenticated
  using (exists (select 1 from public.games g where g.id = game_id and g.owner = auth.uid()))
  with check (exists (select 1 from public.games g where g.id = game_id and g.owner = auth.uid()));

drop policy if exists "own questions" on public.questions;
create policy "own questions" on public.questions for all to authenticated
  using (exists (select 1 from public.games g where g.id = game_id and g.owner = auth.uid()))
  with check (exists (select 1 from public.games g where g.id = game_id and g.owner = auth.uid())
              and exists (select 1 from public.themes t where t.id = theme_id and t.game_id = game_id));

drop policy if exists "own sounds" on public.sounds;
create policy "own sounds" on public.sounds for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "own sound settings" on public.sound_settings;
create policy "own sound settings" on public.sound_settings for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

-- Sessions : lecture/suppression par l'animateur ; création et mises à jour via RPC uniquement
drop policy if exists "own sessions read" on public.sessions;
create policy "own sessions read" on public.sessions for select to authenticated using (owner = auth.uid());
drop policy if exists "own sessions delete" on public.sessions;
create policy "own sessions delete" on public.sessions for delete to authenticated using (owner = auth.uid());

-- Données de jeu : lecture par l'animateur propriétaire (les joueurs passent par des RPC)
do $$
declare t text;
begin
  foreach t in array array['players','rounds','turns','events'] loop
    execute format('drop policy if exists "owner read" on public.%I', t);
    execute format('create policy "owner read" on public.%I for select to authenticated
       using (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()))', t);
  end loop;
end $$;

drop policy if exists "owner read" on public.answers;
create policy "owner read" on public.answers for select to authenticated
  using (exists (select 1 from public.turns tu join public.sessions s on s.id = tu.session_id
                 where tu.id = turn_id and s.owner = auth.uid()));

-- L'état public est lisible par tous (nécessaire au temps réel des joueurs anonymes).
drop policy if exists "public state read" on public.session_public;
create policy "public state read" on public.session_public for select to anon, authenticated using (true);

-- Aucune écriture directe sur les tables de jeu : tout passe par les fonctions SECURITY DEFINER.

-- ---------------------------------------------------------------------
-- Temps réel
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.session_public;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Stockage : sons (MP3, 10 Mo) et médias des questions
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('sounds', 'sounds', true, 10485760, array['audio/mpeg','audio/mp3'])
    on conflict (id) do update set public = true, file_size_limit = 10485760,
      allowed_mime_types = array['audio/mpeg','audio/mp3'];

    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media', 'media', true, 52428800,
            array['image/png','image/jpeg','image/gif','image/webp','image/svg+xml',
                  'audio/mpeg','audio/mp3','audio/wav','audio/ogg','video/mp4','video/webm'])
    on conflict (id) do update set public = true;

    execute 'drop policy if exists "sounds owner write" on storage.objects';
    execute $p$create policy "sounds owner write" on storage.objects for insert to authenticated
      with check (bucket_id in ('sounds','media') and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute 'drop policy if exists "sounds owner update" on storage.objects';
    execute $p$create policy "sounds owner update" on storage.objects for update to authenticated
      using (bucket_id in ('sounds','media') and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute 'drop policy if exists "sounds owner delete" on storage.objects';
    execute $p$create policy "sounds owner delete" on storage.objects for delete to authenticated
      using (bucket_id in ('sounds','media') and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute 'drop policy if exists "sounds owner read" on storage.objects';
    execute $p$create policy "sounds owner read" on storage.objects for select to authenticated
      using (bucket_id in ('sounds','media') and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
end $$;
