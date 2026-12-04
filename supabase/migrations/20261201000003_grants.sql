-- =====================================================================
-- Droits explicites (GRANT) pour l'API Supabase.
-- Les projets Supabase récents n'accordent plus automatiquement les droits
-- aux rôles anon / authenticated sur les tables créées par script.
-- La sécurité ligne à ligne reste assurée par les politiques RLS.
-- =====================================================================
grant usage on schema public to anon, authenticated;

-- Contenus de l'animateur (RLS : propriétaire uniquement)
grant select, insert, update, delete on public.games, public.themes, public.questions,
  public.sounds, public.sound_settings to authenticated;

-- Parties : lecture et suppression par l'animateur (création/mise à jour via RPC)
grant select, delete on public.sessions to authenticated;
grant select on public.profiles, public.players, public.rounds, public.turns,
  public.answers, public.events to authenticated;

-- État public diffusé en temps réel (joueurs anonymes compris)
grant select on public.session_public to anon, authenticated;

-- Fonctions appelables par l'animateur connecté
grant execute on function
  public.host_create_session(uuid, jsonb, text),
  public.host_update_settings(uuid, jsonb),
  public.host_set_lock(uuid, boolean),
  public.host_start(uuid),
  public.host_next(uuid),
  public.host_tick(uuid),
  public.host_sync(uuid),
  public.host_choose_theme(uuid, int),
  public.host_pause(uuid, boolean),
  public.host_extend(uuid, int),
  public.host_rescue(uuid, uuid),
  public.host_kick(uuid, uuid),
  public.host_set_status(uuid, uuid, text),
  public.host_judge(uuid, uuid, boolean),
  public.host_adjust_pot(uuid, int),
  public.host_end_round(uuid),
  public.host_end_game(uuid),
  public.host_undo(uuid),
  public.host_view(uuid),
  public.host_export(uuid),
  public.duplicate_game(uuid, text),
  public.stock_check(uuid, jsonb)
to authenticated;

-- Fonctions appelables par les joueurs et le Hacker (anonymes)
grant execute on function
  public.server_now(),
  public.session_lookup(text),
  public.join_session(text, text),
  public.player_view(uuid),
  public.submit_answer(uuid, int),
  public.use_bonus(uuid, text),
  public.candidate_choose_theme(uuid, int),
  public.player_sounds(uuid),
  public.hacker_view(text, text),
  public.hacker_action(text, text, text, jsonb)
to anon, authenticated;
