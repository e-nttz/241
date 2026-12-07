-- =====================================================================
-- Mise à jour du 7 décembre 2026 — à exécuter sur une base déjà installée.
-- Script rejouable sans risque. Contient le moteur complet.
--  • la 4e proposition n'est plus toujours en dernier :
--    - thématique piégée avant le choix : les 4 propositions sont mélangées ;
--    - 4e proposition ajoutée pendant la question : insérée à une position aléatoire.
-- =====================================================================
alter table public.turns add column if not exists choice_order int[];
alter table public.answers add column if not exists spectator boolean not null default false;
alter table public.sounds drop constraint if exists sounds_event_check;
alter table public.sounds add constraint sounds_event_check check (event in
  ('suspense','correct','wrong','rescue','elimination','champion','intro','hacker','bonus',
   'themes','answers_closed','victory','background'));

-- =====================================================================
-- Quiz « 1 contre tous » — Moteur de jeu (autorité serveur)
-- Toute la logique sensible est ici : tirages, horodatage, éliminations,
-- repêchages, calculs de gain, bonus/malus, annulation.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilitaires internes
-- ---------------------------------------------------------------------
create or replace function public._rand_code(n int)
returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random()*32)::int, 1), '')
  from generate_series(1, n);
$$;

create or replace function public._setting_int(p_settings jsonb, p_key text, p_default int)
returns int language sql immutable as $$
  select coalesce(nullif(p_settings->>p_key, '')::int, p_default);
$$;

create or replace function public._points(p_settings jsonb, p_level int)
returns int language sql immutable as $$
  select coalesce((p_settings->'points'->>(p_level-1))::int, 0);
$$;

-- Ordre d'affichage aléatoire des 4 propositions (indices d'origine 0..3)
create or replace function public._shuffle4()
returns int[] language sql volatile as $$
  select array_agg(x order by random()) from unnest(array[0, 1, 2, 3]) x;
$$;

-- Insère la 4e proposition (indice 3) à une position aléatoire, sans déplacer les 3 autres
create or replace function public._insert_extra(p_order int[])
returns int[] language plpgsql volatile as $$
declare v int[] := coalesce(p_order, array[0, 1, 2]); pos int := floor(random() * (coalesce(array_length(p_order, 1), 3) + 1))::int;
begin
  return v[1:pos] || array[3] || v[pos + 1:array_length(v, 1)];
end $$;

-- Session de l'animateur connecté (verrouillée pour mise à jour)
create or replace function public._host_session(p_sid uuid)
returns public.sessions language plpgsql security definer set search_path = public as $$
declare s public.sessions;
begin
  select * into s from public.sessions where id = p_sid and owner = auth.uid() for update;
  if not found then raise exception 'Partie introuvable ou accès refusé'; end if;
  return s;
end $$;

create or replace function public._hacker_session(p_code text, p_hacker text)
returns public.sessions language plpgsql security definer set search_path = public as $$
declare s public.sessions;
begin
  select * into s from public.sessions
   where code = upper(trim(p_code)) and hacker_code = upper(trim(p_hacker)) for update;
  if not found then raise exception 'Code Hacker invalide'; end if;
  return s;
end $$;

create or replace function public._player(p_token uuid)
returns public.players language plpgsql security definer set search_path = public as $$
declare p public.players;
begin
  select * into p from public.players where token = p_token;
  if not found then raise exception 'Joueur introuvable'; end if;
  return p;
end $$;

-- Photographie de l'état (pour « annuler la dernière action »)
create or replace function public._snapshot(p_sid uuid)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'session', (select to_jsonb(s) from public.sessions s where s.id = p_sid),
    'players', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.players p where p.session_id = p_sid),
    'rounds',  (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.rounds r where r.session_id = p_sid),
    'turns',   (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.turns t where t.session_id = p_sid),
    'answers', (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.answers a
                 where a.turn_id = (select current_turn_id from public.sessions where id = p_sid)),
    'effects', (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from public.player_effects e
                 where e.turn_id = (select current_turn_id from public.sessions where id = p_sid)),
    'used',    (select coalesce(jsonb_agg(u.question_id), '[]') from public.used_questions u where u.session_id = p_sid)
  );
$$;

create or replace function public._restore(p_sid uuid, snap jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_turn uuid := (snap->'session'->>'current_turn_id')::uuid;
begin
  delete from public.turns where session_id = p_sid
    and id not in (select (x->>'id')::uuid from jsonb_array_elements(snap->'turns') x);
  delete from public.rounds where session_id = p_sid
    and id not in (select (x->>'id')::uuid from jsonb_array_elements(snap->'rounds') x);

  update public.rounds r set candidate_id = x.candidate_id, pot = x.pot, survivors = x.survivors, gain = x.gain,
         immunity_awarded = x.immunity_awarded, double_rescue = x.double_rescue,
         candidate_bonus = x.candidate_bonus, status = x.status, finished_at = x.finished_at
    from jsonb_populate_recordset(null::public.rounds, snap->'rounds') x where r.id = x.id;

  update public.turns t set level = x.level, theme_options = x.theme_options, chosen_idx = x.chosen_idx,
         question_id = x.question_id, extra_choice = x.extra_choice, choice_order = x.choice_order,
         see_questions = x.see_questions,
         phase = x.phase, started_at = x.started_at, deadline = x.deadline
    from jsonb_populate_recordset(null::public.turns, snap->'turns') x where t.id = x.id;

  update public.players p set status = x.status, role = x.role, immunity = x.immunity, streak = x.streak,
         score = x.score, bonus = x.bonus
    from jsonb_populate_recordset(null::public.players, snap->'players') x where p.id = x.id;

  if v_turn is not null then
    delete from public.answers where turn_id = v_turn;
    insert into public.answers select * from jsonb_populate_recordset(null::public.answers, snap->'answers');
    delete from public.player_effects where turn_id = v_turn;
    insert into public.player_effects select * from jsonb_populate_recordset(null::public.player_effects, snap->'effects');
  end if;

  delete from public.used_questions where session_id = p_sid;
  insert into public.used_questions(session_id, question_id)
    select p_sid, (x #>> '{}')::uuid from jsonb_array_elements(snap->'used') x
    on conflict do nothing;

  update public.sessions s set status = x.status, phase = x.phase, locked = x.locked, paused = x.paused,
         paused_at = x.paused_at, round_no = x.round_no, current_round_id = x.current_round_id,
         current_turn_id = x.current_turn_id, ui = x.ui, finished_at = x.finished_at
    from jsonb_populate_record(null::public.sessions, snap->'session') x where s.id = p_sid;
end $$;

-- Journal + annonce temps réel
create or replace function public._event(
  p_sid uuid, p_type text, p_actor text, p_text text,
  p_sounds text[] default '{}', p_flash boolean default true,
  p_payload jsonb default '{}'::jsonb, p_snapshot jsonb default null, p_announce boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions; v_turn_no int;
begin
  select * into s from public.sessions where id = p_sid;
  select case when kind = 'turn' then number end into v_turn_no from public.turns where id = s.current_turn_id;
  insert into public.events(session_id, round_no, turn_no, type, actor, payload, snapshot)
  values (p_sid, s.round_no, v_turn_no, p_type, p_actor,
          coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('text', p_text), p_snapshot);
  if p_announce then
    update public.sessions set event_seq = event_seq + 1,
      last_event = jsonb_build_object('seq', event_seq + 1, 'type', p_type, 'actor', p_actor, 'text', p_text,
                                      'sounds', to_jsonb(coalesce(p_sounds, '{}'::text[])), 'flash', p_flash,
                                      'payload', coalesce(p_payload, '{}'::jsonb), 'at', clock_timestamp())
    where id = p_sid;
  end if;
end $$;

-- Reconstruit et diffuse l'état public
create or replace function public._push(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.sessions; r public.rounds; t public.turns; q public.questions;
  v_players jsonb; v_q jsonb; v_themes jsonb; v_choices jsonb; v_cand jsonb; v_state jsonb;
  v_alive int; v_elim int;
begin
  select * into s from public.sessions where id = p_sid;
  if s.current_round_id is not null then select * into r from public.rounds where id = s.current_round_id; end if;
  if s.current_turn_id is not null then select * into t from public.turns where id = s.current_turn_id; end if;
  if t.question_id is not null then select * into q from public.questions where id = t.question_id; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'pseudo', p.pseudo, 'status', p.status,
                     'role', p.role, 'immune', p.immunity, 'score', p.score) order by p.joined_at), '[]'),
         count(*) filter (where p.status = 'alive' and p.role = 'public'),
         count(*) filter (where p.status = 'eliminated')
    into v_players, v_alive, v_elim
    from public.players p where p.session_id = p_sid and p.status <> 'kicked';

  if r.candidate_id is not null then
    select jsonb_build_object('id', p.id, 'pseudo', p.pseudo) into v_cand from public.players p where p.id = r.candidate_id;
  end if;

  if q.id is not null and s.phase in ('selection_question','selection_result','selection_tie','question','closed','revealed') then
    v_choices := jsonb_build_array(q.choice1, q.choice2, q.choice3);
    if t.extra_choice is not null then v_choices := v_choices || to_jsonb(t.extra_choice); end if;
    v_q := jsonb_build_object('prompt', q.prompt, 'choices', v_choices, 'media_type', q.media_type,
                              'media_url', q.media_url,
                              'order', to_jsonb(coalesce(t.choice_order,
                                         case when t.extra_choice is not null then array[0, 1, 2, 3] else array[0, 1, 2] end)),
                              'theme', (select name from public.themes where id = q.theme_id));
    if s.phase in ('selection_result','selection_tie','revealed') then
      v_q := v_q || jsonb_build_object('correct', q.correct);
    end if;
  end if;

  if t.id is not null and t.kind = 'turn' and s.phase = 'theme_choice' then
    select jsonb_agg(jsonb_build_object('idx', o.ord - 1, 'name', o.v->>'theme_name') order by o.ord)
      into v_themes from jsonb_array_elements(t.theme_options) with ordinality o(v, ord);
  end if;

  v_state := jsonb_build_object(
    'session_id', s.id, 'code', s.code, 'name', s.name, 'status', s.status, 'phase', s.phase,
    'paused', s.paused, 'paused_at', s.paused_at, 'locked', s.locked,
    'round_no', s.round_no, 'rounds_total', public._setting_int(s.settings, 'rounds', 1),
    'turn_kind', t.kind, 'turn_id', t.id,
    'turn_no', case when t.kind = 'turn' then t.number end,
    'turns_total', public._setting_int(s.settings, 'turns', 10),
    'level', t.level,
    'points', case when t.level is not null then public._points(s.settings, t.level) end,
    'pot', coalesce(r.pot, 0), 'candidate', v_cand,
    'themes', v_themes,
    'chosen_theme', case when t.chosen_idx is not null then t.theme_options->t.chosen_idx->>'theme_name' end,
    'question', v_q, 'deadline', t.deadline, 'started_at', t.started_at,
    'players', v_players, 'alive_count', v_alive, 'eliminated_count', v_elim,
    'ui', s.ui, 'event', s.last_event,
    'updated_at', clock_timestamp()
  );

  insert into public.session_public(session_id, state, updated_at) values (p_sid, v_state, now())
  on conflict (session_id) do update set state = excluded.state, updated_at = excluded.updated_at;
  update public.sessions set dirty = false where id = p_sid and dirty;
end $$;

-- ---------------------------------------------------------------------
-- Contrôle de stock
-- ---------------------------------------------------------------------
create or replace function public.stock_check(p_game uuid, p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_rounds int := public._setting_int(p_settings, 'rounds', 1);
  v_turns int := public._setting_int(p_settings, 'turns', 10);
  v_tpt int := public._setting_int(p_settings, 'themes_per_turn', 3);
  v_sel int; v_deficit int; v_levels jsonb := '[]'; v_issues jsonb := '[]'; v_warn jsonb := '[]';
  v_avail int; v_need int; v_themes int; v_missing text; l int;
begin
  if not exists (select 1 from public.games where id = p_game and owner = auth.uid()) then
    raise exception 'Jeu introuvable';
  end if;
  select count(*) into v_sel from public.questions where game_id = p_game and is_selection;
  v_deficit := greatest(0, v_rounds - v_sel);
  if v_deficit > 0 then
    v_warn := v_warn || to_jsonb(format('%s question(s) de sélection du champion manquante(s) : des questions de niveau 1 seront utilisées.', v_deficit));
  end if;
  if v_sel < v_rounds * 2 then
    v_warn := v_warn || to_jsonb('Prévoyez des questions de sélection supplémentaires en cas d''égalité.'::text);
  end if;

  for l in 1..v_turns loop
    select count(*), count(distinct theme_id) into v_avail, v_themes
      from public.questions where game_id = p_game and level = l and not is_selection;
    v_need := v_rounds + case when l = 1 then v_deficit else 0 end;
    select string_agg(name, ', ') into v_missing from public.themes th
      where th.game_id = p_game
        and not exists (select 1 from public.questions q where q.theme_id = th.id and q.level = l and not q.is_selection);
    v_levels := v_levels || jsonb_build_object('level', l, 'available', v_avail, 'needed', v_need,
                                               'themes', v_themes, 'themes_missing', v_missing);
    if v_avail < v_need then
      v_issues := v_issues || to_jsonb(format('Niveau %s : %s question(s) disponible(s), %s nécessaire(s).', l, v_avail, v_need));
    elsif v_themes < v_tpt then
      v_warn := v_warn || to_jsonb(format('Niveau %s : seulement %s thématique(s) disponible(s) (%s souhaitées). Thématiques sans question : %s.',
                                          l, v_themes, v_tpt, coalesce(v_missing, '—')));
    end if;
  end loop;

  return jsonb_build_object('ok', jsonb_array_length(v_issues) = 0, 'issues', v_issues,
                            'warnings', v_warn, 'levels', v_levels, 'selection', v_sel);
end $$;

-- ---------------------------------------------------------------------
-- Tirages
-- ---------------------------------------------------------------------
create or replace function public._draw_themes(p_sid uuid, p_level int, p_exclude uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions; v jsonb; n int;
begin
  select * into s from public.sessions where id = p_sid;
  n := public._setting_int(s.settings, 'themes_per_turn', 3);
  with cand as (
    select q.id, q.theme_id, th.name,
           row_number() over (partition by q.theme_id order by random()) rn
      from public.questions q join public.themes th on th.id = q.theme_id
     where q.game_id = s.game_id and q.level = p_level and not q.is_selection
       and not (q.id = any(coalesce(p_exclude, '{}')))
       and not exists (select 1 from public.used_questions u where u.session_id = p_sid and u.question_id = q.id)
  )
  select coalesce(jsonb_agg(jsonb_build_object('theme_id', x.theme_id, 'theme_name', x.name, 'question_id', x.id)), '[]')
    into v from (select * from cand where rn = 1 order by random() limit n) x;
  return v;
end $$;

create or replace function public._rescue(p_sid uuid, p_n int, p_target uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with picked as (
    select id from public.players
     where session_id = p_sid and status = 'eliminated'
       and (p_target is null or id = p_target)
     order by random() limit greatest(p_n, 0)
  ), upd as (
    update public.players p set status = 'alive', streak = 0
      from picked where p.id = picked.id
    returning p.id, p.pseudo
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'pseudo', pseudo)), '[]') into v from upd;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Enchaînement des étapes
-- ---------------------------------------------------------------------
create or replace function public._start_selection(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions; q public.questions; v_turn uuid; v_n int;
begin
  select * into s from public.sessions where id = p_sid;
  select * into q from public.questions qq
   where qq.game_id = s.game_id
     and not exists (select 1 from public.used_questions u where u.session_id = p_sid and u.question_id = qq.id)
   order by qq.is_selection desc, qq.level asc, random() limit 1;
  if not found then raise exception 'Plus aucune question disponible pour la sélection du champion'; end if;

  insert into public.used_questions(session_id, question_id) values (p_sid, q.id) on conflict do nothing;
  select count(*) + 1 into v_n from public.turns where round_id = s.current_round_id and kind = 'selection';
  insert into public.turns(session_id, round_id, kind, number, level, question_id, phase, started_at, deadline)
  values (p_sid, s.current_round_id, 'selection', v_n, q.level, q.id, 'question', clock_timestamp(),
          clock_timestamp() + make_interval(secs => public._setting_int(s.settings, 'selection_time', 15)))
  returning id into v_turn;

  update public.sessions set phase = 'selection_question', current_turn_id = v_turn, ui = '{}'::jsonb where id = p_sid;
  perform public._event(p_sid, 'suspense', 'system',
    case when v_n = 1 then 'Sélection du champion : le plus rapide gagne !' else 'Nouvelle question de sélection' end,
    array['suspense'], false);
end $$;

create or replace function public._start_round(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions; v_round uuid;
begin
  select * into s from public.sessions where id = p_sid;
  insert into public.rounds(session_id, number, candidate_bonus, status)
  values (p_sid, s.round_no + 1, coalesce(s.settings->'cand_bonus', '{}'::jsonb), 'selection')
  returning id into v_round;
  update public.players set status = 'alive', role = 'public', immunity = false, streak = 0, score = 0,
         bonus = coalesce(s.settings->'public_bonus', '{}'::jsonb)
   where session_id = p_sid and status <> 'kicked';
  update public.sessions set round_no = s.round_no + 1, current_round_id = v_round, current_turn_id = null
   where id = p_sid;
  perform public._start_selection(p_sid);
end $$;

create or replace function public._start_turn(p_sid uuid, p_number int)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions; v_opts jsonb; v_turn uuid;
begin
  select * into s from public.sessions where id = p_sid;
  v_opts := public._draw_themes(p_sid, p_number);
  if jsonb_array_length(v_opts) = 0 then
    raise exception 'Plus aucune question disponible au niveau %. Terminez la manche.', p_number;
  end if;
  insert into public.turns(session_id, round_id, kind, number, level, theme_options, phase)
  values (p_sid, s.current_round_id, 'turn', p_number, p_number, v_opts, 'theme_choice')
  returning id into v_turn;
  update public.sessions set phase = 'theme_choice', current_turn_id = v_turn, ui = '{}'::jsonb where id = p_sid;
  update public.rounds set status = 'playing' where id = s.current_round_id;
  perform public._event(p_sid, 'themes', 'system', format('Tour %s : choix de la thématique', p_number), array['themes'], false);
end $$;

create or replace function public._choose_theme(p_sid uuid, p_idx int, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions; t public.turns; v_opt jsonb; v_qid uuid;
begin
  select * into s from public.sessions where id = p_sid;
  if s.phase <> 'theme_choice' then raise exception 'Ce n''est pas le moment de choisir une thématique'; end if;
  if s.paused then raise exception 'La partie est en pause'; end if;
  select * into t from public.turns where id = s.current_turn_id for update;
  v_opt := t.theme_options->p_idx;
  if v_opt is null then raise exception 'Thématique invalide'; end if;
  v_qid := (v_opt->>'question_id')::uuid;
  insert into public.used_questions(session_id, question_id) values (p_sid, v_qid) on conflict do nothing;
  update public.turns set chosen_idx = p_idx, question_id = v_qid, phase = 'question',
         extra_choice = nullif(v_opt->>'extra', ''),
         choice_order = case when nullif(v_opt->>'extra', '') is not null then public._shuffle4() end,
         started_at = clock_timestamp(),
         deadline = clock_timestamp() + make_interval(secs => public._setting_int(s.settings, 'question_time', 20))
   where id = t.id;
  update public.sessions set phase = 'question', ui = '{}'::jsonb where id = p_sid;
  perform public._event(p_sid, 'suspense', p_actor, 'Thématique : ' || (v_opt->>'theme_name'), array['suspense'], false);
end $$;

create or replace function public._close(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions; t public.turns; q public.questions; v_first record; v_second record; v_ms int;
begin
  select * into s from public.sessions where id = p_sid;
  select * into t from public.turns where id = s.current_turn_id;
  if s.phase = 'question' then
    update public.turns set phase = 'closed' where id = t.id;
    update public.sessions set phase = 'closed' where id = p_sid;
    perform public._event(p_sid, 'closed', 'system', 'Fin des réponses', array['answers_closed'], false);
    return;
  end if;
  if s.phase <> 'selection_question' then raise exception 'Aucune question en cours'; end if;

  -- Sélection du champion : bonne réponse la plus rapide (horodatage serveur, µs)
  select * into q from public.questions where id = t.question_id;
  update public.answers set correct = (choice = q.correct) where turn_id = t.id;
  select a.player_id, a.answered_at into v_first from public.answers a
    join public.players p on p.id = a.player_id and p.status <> 'kicked'
   where a.turn_id = t.id and a.correct order by a.answered_at asc limit 1;
  select a.player_id, a.answered_at into v_second from public.answers a
    join public.players p on p.id = a.player_id and p.status <> 'kicked'
   where a.turn_id = t.id and a.correct order by a.answered_at asc offset 1 limit 1;
  update public.turns set phase = 'closed' where id = t.id;

  if v_first.player_id is null then
    update public.sessions set phase = 'selection_tie',
      ui = jsonb_build_object('message', 'Aucune bonne réponse : nouvelle question de sélection.') where id = p_sid;
    perform public._event(p_sid, 'info', 'system', 'Aucune bonne réponse', array['answers_closed'], false);
  elsif v_second.player_id is not null
        and date_trunc('milliseconds', v_second.answered_at) = date_trunc('milliseconds', v_first.answered_at) then
    update public.sessions set phase = 'selection_tie',
      ui = jsonb_build_object('message', 'Égalité parfaite : nouvelle question de sélection.') where id = p_sid;
    perform public._event(p_sid, 'info', 'system', 'Égalité parfaite', array['answers_closed'], false);
  else
    v_ms := floor(extract(epoch from (v_first.answered_at - t.started_at)) * 1000);
    update public.players set role = 'candidate' where id = v_first.player_id;
    update public.rounds set candidate_id = v_first.player_id, status = 'playing' where id = s.current_round_id;
    update public.sessions set phase = 'selection_result',
      ui = jsonb_build_object('champion', (select pseudo from public.players where id = v_first.player_id),
                              'champion_id', v_first.player_id, 'champion_ms', v_ms,
                              'correct_count', (select count(*) from public.answers where turn_id = t.id and correct))
     where id = p_sid;
    perform public._event(p_sid, 'champion', 'system',
      (select pseudo from public.players where id = v_first.player_id) || ' est le champion !',
      array['answers_closed','champion'], true, jsonb_build_object('player_id', v_first.player_id, 'ms', v_ms));
  end if;
end $$;

create or replace function public._reveal(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.sessions; r public.rounds; t public.turns; q public.questions; p record;
  v_cand_ok boolean; v_ok boolean; v_n int; v_elim int := 0; v_rescued jsonb := '[]';
  v_saved jsonb := '[]'; v_immune jsonb; v_pts int; v_sounds text[] := '{}'; v_streak int;
  v_text text;
begin
  select * into s from public.sessions where id = p_sid;
  if s.phase <> 'closed' then raise exception 'Clôturez d''abord la question'; end if;
  select * into r from public.rounds where id = s.current_round_id for update;
  select * into t from public.turns where id = s.current_turn_id;
  select * into q from public.questions where id = t.question_id;
  v_n := public._setting_int(s.settings, 'immunity_streak', 3);
  v_pts := public._points(s.settings, t.level);

  update public.answers set correct = (choice = q.correct) where turn_id = t.id;
  update public.answers a set spectator = false from public.players pl
   where a.turn_id = t.id and pl.id = a.player_id and pl.status = 'alive';
  v_cand_ok := exists (select 1 from public.answers where turn_id = t.id and player_id = r.candidate_id and correct);

  -- Public
  for p in select * from public.players where session_id = p_sid and status = 'alive' and role = 'public' order by joined_at loop
    v_ok := exists (select 1 from public.answers where turn_id = t.id and player_id = p.id and correct);
    if v_ok then
      v_streak := p.streak + 1;
      update public.players set streak = v_streak, score = score + 1 where id = p.id;
      if v_streak >= v_n and not r.immunity_awarded and not p.immunity then
        update public.players set immunity = true where id = p.id;
        update public.rounds set immunity_awarded = true where id = r.id;
        r.immunity_awarded := true;
        v_immune := jsonb_build_object('id', p.id, 'pseudo', p.pseudo);
      end if;
    elsif p.immunity then
      update public.players set immunity = false, streak = 0 where id = p.id;
      v_saved := v_saved || jsonb_build_object('id', p.id, 'pseudo', p.pseudo);
    else
      update public.players set status = 'eliminated', streak = 0 where id = p.id;
      update public.answers set eliminated = true where turn_id = t.id and player_id = p.id;
      if not found then
        -- aucune réponse : on trace quand même l'élimination
        insert into public.answers(turn_id, player_id, choice, correct, eliminated, answered_at)
        values (t.id, p.id, -1, false, true, coalesce(t.deadline, clock_timestamp()));
      end if;
      v_elim := v_elim + 1;
    end if;
  end loop;

  -- Candidat
  if v_cand_ok then
    update public.rounds set pot = pot + v_pts where id = r.id;
    update public.players set score = score + 1 where id = r.candidate_id;
    v_sounds := v_sounds || 'correct'::text;
    v_text := format('Bonne réponse ! +%s points', v_pts);
  else
    if not exists (select 1 from public.answers where turn_id = t.id and player_id = r.candidate_id) then
      insert into public.answers(turn_id, player_id, choice, correct, answered_at)
      values (t.id, r.candidate_id, -1, false, coalesce(t.deadline, clock_timestamp()));
    end if;
    v_rescued := public._rescue(p_sid, case when r.double_rescue then 2 else 1 end);
    update public.rounds set double_rescue = false where id = r.id;
    v_sounds := v_sounds || 'wrong'::text;
    v_text := 'Mauvaise réponse du candidat';
  end if;
  if v_elim > 0 then v_sounds := v_sounds || 'elimination'::text; end if;
  if jsonb_array_length(v_rescued) > 0 then v_sounds := v_sounds || 'rescue'::text; end if;
  if v_immune is not null then v_sounds := v_sounds || 'bonus'::text; end if;

  update public.turns set phase = 'revealed' where id = t.id;
  update public.sessions set phase = 'revealed',
    ui = jsonb_build_object('candidate_correct', v_cand_ok, 'points', case when v_cand_ok then v_pts else 0 end,
                            'eliminated_now', v_elim, 'rescued', v_rescued, 'saved', v_saved,
                            'immunity', v_immune,
                            'eliminated_ids', (select coalesce(jsonb_agg(player_id), '[]') from public.answers
                                                where turn_id = t.id and eliminated),
                            'correct_ids', (select coalesce(jsonb_agg(player_id), '[]') from public.answers
                                                where turn_id = t.id and correct),
                            'wrong_ids', (select coalesce(jsonb_agg(player_id), '[]') from public.answers
                                                where turn_id = t.id and not correct))
   where id = p_sid;
  perform public._event(p_sid, 'reveal', 'system', v_text, v_sounds, true,
    jsonb_build_object('candidate_correct', v_cand_ok, 'eliminated', v_elim, 'rescued', v_rescued, 'immunity', v_immune));
end $$;

create or replace function public._end_round(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions; r public.rounds; v_surv int; v_gain int; v_cand text;
begin
  select * into s from public.sessions where id = p_sid;
  select * into r from public.rounds where id = s.current_round_id;
  if r.id is null then return; end if;
  select count(*) into v_surv from public.players where session_id = p_sid and status = 'alive' and role = 'public';
  v_gain := case when v_surv = 0 then r.pot else floor(r.pot::numeric / (v_surv + 1))::int end;
  update public.rounds set survivors = v_surv, gain = v_gain, status = 'finished', finished_at = now() where id = r.id;
  select pseudo into v_cand from public.players where id = r.candidate_id;
  update public.sessions set phase = 'round_end',
    ui = jsonb_build_object('candidate', v_cand, 'pot', r.pot, 'survivors', v_surv, 'gain', v_gain,
                            'all_out', v_surv = 0)
   where id = p_sid;
  perform public._event(p_sid, 'round_end', 'system',
    format('Fin de la manche %s : %s remporte %s points', s.round_no, coalesce(v_cand, '—'), v_gain), array['victory'], true);
end $$;

create or replace function public._finish(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'candidate', p.pseudo, 'pot', r.pot,
                                              'survivors', r.survivors, 'gain', r.gain) order by r.number), '[]')
    into v from public.rounds r left join public.players p on p.id = r.candidate_id
   where r.session_id = p_sid and r.status = 'finished';
  update public.sessions set status = 'finished', phase = 'finished', finished_at = now(), paused = false,
         ui = jsonb_build_object('rounds', v) where id = p_sid;
  perform public._event(p_sid, 'finished', 'host', 'Partie terminée', '{}', true);
end $$;

-- =====================================================================
-- API ANIMATEUR
-- =====================================================================
create or replace function public.host_create_session(p_game uuid, p_settings jsonb, p_name text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_code text; i int := 0;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if not exists (select 1 from public.games where id = p_game and owner = auth.uid()) then
    raise exception 'Jeu introuvable';
  end if;
  loop
    v_code := public._rand_code(6);
    exit when not exists (select 1 from public.sessions where code = v_code);
    i := i + 1; if i > 50 then raise exception 'Impossible de générer un code'; end if;
  end loop;
  insert into public.sessions(owner, game_id, name, code, hacker_code, settings)
  values (auth.uid(), p_game, nullif(trim(coalesce(p_name, '')), ''), v_code, public._rand_code(6), p_settings)
  returning id into v_id;
  perform public._push(v_id);
  return v_id;
end $$;

create or replace function public.host_update_settings(p_sid uuid, p_settings jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid);
begin
  if s.status <> 'lobby' then raise exception 'Paramètres modifiables uniquement avant le lancement'; end if;
  update public.sessions set settings = p_settings where id = p_sid;
  perform public._push(p_sid);
end $$;

create or replace function public.host_set_lock(p_sid uuid, p_locked boolean)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid);
begin
  update public.sessions set locked = p_locked where id = s.id;
  perform public._push(p_sid);
end $$;

create or replace function public.host_start(p_sid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_check jsonb;
begin
  if s.status <> 'lobby' then raise exception 'La partie a déjà démarré'; end if;
  v_check := public.stock_check(s.game_id, s.settings);
  if not (v_check->>'ok')::boolean then return v_check; end if;
  if not exists (select 1 from public.players where session_id = p_sid and status <> 'kicked') then
    raise exception 'Aucun joueur connecté';
  end if;
  update public.sessions set status = 'running', locked = true, phase = 'intro', ui = '{}'::jsonb where id = p_sid;
  perform public._event(p_sid, 'intro', 'host', 'Que le jeu commence !', array['intro'], true);
  perform public._push(p_sid);
  return v_check;
end $$;

-- « Étape suivante » : fait avancer la partie selon la phase courante
create or replace function public.host_next(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); t public.turns; v_snap jsonb := public._snapshot(p_sid);
begin
  if s.paused then raise exception 'La partie est en pause'; end if;
  select * into t from public.turns where id = s.current_turn_id;
  case s.phase
    when 'intro' then perform public._start_round(p_sid);
    when 'selection_question' then perform public._close(p_sid);
    when 'selection_tie' then perform public._start_selection(p_sid);
    when 'selection_result' then perform public._start_turn(p_sid, 1);
    when 'theme_choice' then
      -- candidat absent : l'animateur tire une thématique au hasard
      perform public._choose_theme(p_sid, floor(random() * jsonb_array_length(t.theme_options))::int, 'host');
    when 'question' then perform public._close(p_sid);
    when 'closed' then perform public._reveal(p_sid);
    when 'revealed' then
      if t.number >= public._setting_int(s.settings, 'turns', 10) then
        perform public._end_round(p_sid);
      else
        perform public._start_turn(p_sid, t.number + 1);
      end if;
    when 'round_end' then
      if s.round_no >= public._setting_int(s.settings, 'rounds', 1) then
        perform public._finish(p_sid);
      else
        perform public._start_round(p_sid);
      end if;
    else raise exception 'Aucune étape suivante (phase %)', s.phase;
  end case;
  perform public._event(p_sid, 'step', 'host',
    case s.phase when 'intro' then 'Lancement de la manche'
                 when 'selection_question' then 'Clôture de la sélection'
                 when 'selection_tie' then 'Nouvelle question de sélection'
                 when 'selection_result' then 'Début du tour 1'
                 when 'theme_choice' then 'Thématique tirée par l''animateur'
                 when 'question' then 'Clôture de la question'
                 when 'closed' then 'Révélation de la réponse'
                 when 'revealed' then 'Passage au tour suivant'
                 when 'round_end' then 'Manche suivante / fin de partie'
                 else s.phase end,
    '{}', false, '{}', v_snap, false);
  perform public._push(p_sid);
end $$;

-- Fin du chrono (appelé automatiquement par l'écran animateur) : vérifié sur l'heure serveur
create or replace function public.host_tick(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); t public.turns;
begin
  if s.paused or s.phase not in ('question','selection_question') then return; end if;
  select * into t from public.turns where id = s.current_turn_id;
  if t.deadline is not null and clock_timestamp() >= t.deadline then
    perform public._close(p_sid);
    perform public._push(p_sid);
  end if;
end $$;

create or replace function public.host_choose_theme(p_sid uuid, p_idx int)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_snap jsonb := public._snapshot(p_sid);
begin
  perform public._choose_theme(p_sid, p_idx, 'host');
  perform public._event(p_sid, 'host_theme', 'host', 'Thématique choisie par l''animateur', '{}', false, '{}', v_snap, false);
  perform public._push(p_sid);
end $$;

create or replace function public.host_pause(p_sid uuid, p_pause boolean)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_delta interval;
begin
  if p_pause and not s.paused then
    update public.sessions set paused = true, paused_at = clock_timestamp() where id = p_sid;
    perform public._event(p_sid, 'pause', 'host', 'Pause', '{}', false);
  elsif not p_pause and s.paused then
    v_delta := clock_timestamp() - s.paused_at;
    update public.turns set deadline = deadline + v_delta
     where id = s.current_turn_id and deadline is not null and s.phase in ('question','selection_question');
    update public.sessions set paused = false, paused_at = null where id = p_sid;
    perform public._event(p_sid, 'resume', 'host', 'Reprise', '{}', false);
  end if;
  perform public._push(p_sid);
end $$;

create or replace function public.host_extend(p_sid uuid, p_seconds int)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid);
begin
  if s.phase not in ('question','selection_question') then raise exception 'Aucun chrono en cours'; end if;
  update public.turns set deadline = greatest(deadline, clock_timestamp()) + make_interval(secs => p_seconds)
   where id = s.current_turn_id;
  perform public._event(p_sid, 'extend', 'host', format('Chrono prolongé de %s s', p_seconds), '{}', false);
  perform public._push(p_sid);
end $$;

create or replace function public.host_rescue(p_sid uuid, p_target uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_snap jsonb := public._snapshot(p_sid); v jsonb;
begin
  v := public._rescue(p_sid, 1, p_target);
  if jsonb_array_length(v) > 0 then
    update public.sessions set ui = ui || jsonb_build_object('rescued', coalesce(ui->'rescued', '[]') || v) where id = p_sid;
    perform public._event(p_sid, 'rescue', 'host', 'Repêchage : ' || (v->0->>'pseudo'), array['rescue'], true,
                          jsonb_build_object('rescued', v), v_snap);
  else
    perform public._event(p_sid, 'info', 'host', 'Aucun joueur éliminé à repêcher', '{}', false);
  end if;
  perform public._push(p_sid);
  return v;
end $$;

create or replace function public.host_kick(p_sid uuid, p_player uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_snap jsonb := public._snapshot(p_sid); v_pseudo text;
begin
  update public.players set status = 'kicked' where id = p_player and session_id = p_sid returning pseudo into v_pseudo;
  if v_pseudo is null then raise exception 'Joueur introuvable'; end if;
  perform public._event(p_sid, 'kick', 'host', v_pseudo || ' a été exclu', '{}', false,
                        jsonb_build_object('player_id', p_player), v_snap, false);
  perform public._push(p_sid);
end $$;

-- Correction : statut d'un joueur (annuler une élimination, éliminer manuellement)
create or replace function public.host_set_status(p_sid uuid, p_player uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_snap jsonb := public._snapshot(p_sid); v_pseudo text;
begin
  if p_status not in ('alive','eliminated') then raise exception 'Statut invalide'; end if;
  update public.players set status = p_status where id = p_player and session_id = p_sid and role = 'public'
  returning pseudo into v_pseudo;
  if v_pseudo is null then raise exception 'Joueur introuvable (ou candidat)'; end if;
  if p_status = 'alive' then
    update public.answers set eliminated = false where turn_id = s.current_turn_id and player_id = p_player;
  end if;
  perform public._event(p_sid, 'correction', 'host',
    format('Correction : %s %s', v_pseudo, case when p_status = 'alive' then 'remis en jeu' else 'éliminé' end),
    '{}', false, jsonb_build_object('player_id', p_player, 'status', p_status), v_snap);
  perform public._push(p_sid);
end $$;

-- Correction : changer une réponse jugée (tour révélé en cours)
create or replace function public.host_judge(p_sid uuid, p_player uuid, p_correct boolean)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_snap jsonb := public._snapshot(p_sid);
        r public.rounds; t public.turns; p public.players; v_was boolean; v_pts int;
begin
  if s.phase <> 'revealed' then raise exception 'Correction possible uniquement après la révélation'; end if;
  select * into r from public.rounds where id = s.current_round_id;
  select * into t from public.turns where id = s.current_turn_id;
  select * into p from public.players where id = p_player and session_id = p_sid;
  if p.id is null then raise exception 'Joueur introuvable'; end if;
  select correct into v_was from public.answers where turn_id = t.id and player_id = p_player;
  v_was := coalesce(v_was, false);
  if v_was = p_correct then return; end if;
  insert into public.answers(turn_id, player_id, choice, correct, answered_at)
  values (t.id, p_player, -1, p_correct, clock_timestamp())
  on conflict (turn_id, player_id) do update set correct = excluded.correct;
  v_pts := public._points(s.settings, t.level);
  if p.id = r.candidate_id then
    update public.rounds set pot = greatest(0, pot + case when p_correct then v_pts else -v_pts end) where id = r.id;
    update public.players set score = greatest(0, score + case when p_correct then 1 else -1 end) where id = p.id;
  else
    if p_correct then
      update public.players set status = 'alive', score = score + 1 where id = p.id;
      update public.answers set eliminated = false where turn_id = t.id and player_id = p.id;
    else
      update public.players set status = 'eliminated', score = greatest(0, score - 1), streak = 0 where id = p.id;
      update public.answers set eliminated = true where turn_id = t.id and player_id = p.id;
    end if;
  end if;
  perform public._event(p_sid, 'correction', 'host',
    format('Correction : réponse de %s jugée %s', p.pseudo, case when p_correct then 'correcte' else 'fausse' end),
    '{}', false, jsonb_build_object('player_id', p_player, 'correct', p_correct), v_snap);
  perform public._push(p_sid);
end $$;

create or replace function public.host_adjust_pot(p_sid uuid, p_delta int)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_snap jsonb := public._snapshot(p_sid);
begin
  update public.rounds set pot = greatest(0, pot + p_delta) where id = s.current_round_id;
  perform public._event(p_sid, 'correction', 'host', format('Cagnotte corrigée (%s)', p_delta), '{}', false,
                        jsonb_build_object('delta', p_delta), v_snap);
  perform public._push(p_sid);
end $$;

create or replace function public.host_end_round(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_snap jsonb := public._snapshot(p_sid);
begin
  if s.current_round_id is null or s.phase in ('round_end','finished','lobby','intro') then
    raise exception 'Aucune manche en cours';
  end if;
  perform public._end_round(p_sid);
  perform public._event(p_sid, 'end_round', 'host', 'Manche terminée par l''animateur', '{}', false, '{}', v_snap, false);
  perform public._push(p_sid);
end $$;

create or replace function public.host_end_game(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); v_snap jsonb := public._snapshot(p_sid);
begin
  if s.status = 'finished' then return; end if;
  if s.current_round_id is not null and s.phase not in ('round_end') then
    perform public._end_round(p_sid);
  end if;
  perform public._finish(p_sid);
  perform public._event(p_sid, 'end_game', 'host', 'Partie terminée par l''animateur', '{}', false, '{}', v_snap, false);
  perform public._push(p_sid);
end $$;

create or replace function public.host_undo(p_sid uuid)
returns text language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._host_session(p_sid); e public.events;
begin
  select * into e from public.events
   where session_id = p_sid and snapshot is not null and not undone order by id desc limit 1;
  if e.id is null then raise exception 'Rien à annuler'; end if;
  perform public._restore(p_sid, e.snapshot);
  update public.events set undone = true where id = e.id;
  perform public._event(p_sid, 'undo', 'host', 'Action annulée : ' || coalesce(e.payload->>'text', e.type), '{}', false,
                        jsonb_build_object('event_id', e.id));
  perform public._push(p_sid);
  return coalesce(e.payload->>'text', e.type);
end $$;

-- Diffusion différée : appelée périodiquement par le pupitre
create or replace function public.host_sync(p_sid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.sessions where id = p_sid and owner = auth.uid() and dirty) then
    perform public._push(p_sid);
  end if;
end $$;

-- Vue détaillée pour le pupitre (sans révéler la réponse du candidat à l'écran projeté)
create or replace function public.host_view(p_sid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions; t public.turns; r public.rounds; v_answered int; v_alive int; v_ids jsonb; v_correct int; v_out int;
        v_cand_answered boolean; v_undo text;
begin
  select * into s from public.sessions where id = p_sid and owner = auth.uid();
  if not found then raise exception 'Accès refusé'; end if;
  select * into t from public.turns where id = s.current_turn_id;
  select * into r from public.rounds where id = s.current_round_id;
  select count(*) filter (where not spectator), coalesce(jsonb_agg(player_id) filter (where not spectator), '[]'),
         count(*) filter (where spectator)
    into v_answered, v_ids, v_out
    from public.answers where turn_id = t.id and choice >= 0;
  select correct into v_correct from public.questions where id = t.question_id;
  v_cand_answered := exists (select 1 from public.answers where turn_id = t.id and player_id = r.candidate_id);
  select coalesce(payload->>'text', type) into v_undo from public.events
   where session_id = p_sid and snapshot is not null and not undone order by id desc limit 1;
  return jsonb_build_object(
    'server_now', clock_timestamp(), 'code', s.code, 'hacker_code', s.hacker_code, 'settings', s.settings,
    'game_id', s.game_id, 'answered', v_answered, 'answered_ids', v_ids, 'answered_out', v_out, 'candidate_answered', v_cand_answered,
    'correct', v_correct, 'double_rescue', r.double_rescue, 'candidate_bonus', r.candidate_bonus,
    'undo_label', v_undo,
    'order', to_jsonb(coalesce(t.choice_order,
               case when t.extra_choice is not null then array[0, 1, 2, 3] else array[0, 1, 2] end)),
    'theme_options', case when t.kind = 'turn' then t.theme_options end);
end $$;

create or replace function public.host_export(p_sid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions;
begin
  select * into s from public.sessions where id = p_sid and owner = auth.uid();
  if not found then raise exception 'Accès refusé'; end if;
  return jsonb_build_object(
    'session', jsonb_build_object('code', s.code, 'name', s.name, 'created_at', s.created_at,
                                  'finished_at', s.finished_at, 'settings', s.settings,
                                  'game', (select name from public.games where id = s.game_id)),
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object('manche', r.number, 'candidat', p.pseudo,
                 'cagnotte', r.pot, 'survivants', r.survivors, 'gain', r.gain) order by r.number), '[]')
                 from public.rounds r left join public.players p on p.id = r.candidate_id where r.session_id = p_sid),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object(
                  'manche', r.number,
                  'etape', case when t.kind = 'selection' then 'Sélection ' || t.number else 'Tour ' || t.number end,
                  'niveau', t.level, 'joueur', p.pseudo,
                  'role', case when t.kind = 'turn' and r.candidate_id = p.id then 'Candidat' else 'Public' end,
                  'question', q.prompt,
                  'reponse', case when a.choice < 0 then '(aucune)'
                                  when a.choice = 3 then t.extra_choice
                                  else (array[q.choice1, q.choice2, q.choice3])[a.choice + 1] end,
                  'correcte', a.correct, 'elimine', a.eliminated, 'hors_jeu', a.spectator,
                  'temps_ms', case when a.choice >= 0 then floor(extract(epoch from (a.answered_at - t.started_at)) * 1000) end
                ) order by r.number, t.created_at, p.pseudo), '[]')
                from public.answers a
                join public.turns t on t.id = a.turn_id
                join public.rounds r on r.id = t.round_id
                join public.players p on p.id = a.player_id
                left join public.questions q on q.id = t.question_id
               where t.session_id = p_sid),
    'players', (select coalesce(jsonb_agg(jsonb_build_object(
                  'joueur', p.pseudo, 'statut', p.status,
                  'bonnes_reponses', (select count(*) from public.answers a join public.turns t on t.id = a.turn_id
                                       where a.player_id = p.id and a.correct and not a.spectator and t.kind = 'turn'),
                  'eliminations', (select count(*) from public.answers a where a.player_id = p.id and a.eliminated),
                  'temps_moyen_ms', (select floor(avg(extract(epoch from (a.answered_at - t.started_at)) * 1000))
                                       from public.answers a join public.turns t on t.id = a.turn_id
                                      where a.player_id = p.id and a.choice >= 0),
                  'fois_candidat', (select count(*) from public.rounds r where r.candidate_id = p.id)
                ) order by p.pseudo), '[]') from public.players p where p.session_id = p_sid),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('date', e.created_at, 'manche', e.round_no,
                  'tour', e.turn_no, 'type', e.type, 'acteur', e.actor, 'detail', e.payload->>'text',
                  'annule', e.undone) order by e.id), '[]')
                from public.events e where e.session_id = p_sid)
  );
end $$;

create or replace function public.duplicate_game(p_game uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_new uuid;
begin
  if not exists (select 1 from public.games where id = p_game and owner = auth.uid()) then
    raise exception 'Jeu introuvable';
  end if;
  insert into public.games(owner, name) values (auth.uid(), p_name) returning id into v_new;
  create temporary table _map on commit drop as
    select id as old_id, gen_random_uuid() as new_id, name from public.themes where game_id = p_game;
  insert into public.themes(id, game_id, name) select new_id, v_new, name from _map;
  insert into public.questions(game_id, theme_id, level, prompt, choice1, choice2, choice3, correct,
                               extra_choice, media_type, media_url, is_selection)
  select v_new, m.new_id, q.level, q.prompt, q.choice1, q.choice2, q.choice3, q.correct,
         q.extra_choice, q.media_type, q.media_url, q.is_selection
    from public.questions q join _map m on m.old_id = q.theme_id where q.game_id = p_game;
  drop table _map;
  return v_new;
end $$;

-- =====================================================================
-- API JOUEURS (anonymes, identifiés par jeton)
-- =====================================================================
create or replace function public.server_now()
returns timestamptz language sql volatile as $$ select clock_timestamp(); $$;

create or replace function public.session_lookup(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions;
begin
  select * into s from public.sessions where code = upper(trim(p_code));
  if not found then raise exception 'Code de partie inconnu'; end if;
  return jsonb_build_object('session_id', s.id, 'name', s.name, 'status', s.status, 'locked', s.locked);
end $$;

create or replace function public.join_session(p_code text, p_pseudo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions; v_pseudo text := trim(regexp_replace(coalesce(p_pseudo, ''), '\s+', ' ', 'g'));
        p public.players;
begin
  select * into s from public.sessions where code = upper(trim(p_code)) for update;
  if not found then raise exception 'Code de partie inconnu'; end if;
  if s.status <> 'lobby' or s.locked then raise exception 'Les inscriptions sont fermées pour cette partie'; end if;
  if length(v_pseudo) < 1 or length(v_pseudo) > 20 then raise exception 'Le pseudo doit faire entre 1 et 20 caractères'; end if;
  if exists (select 1 from public.players where session_id = s.id and lower(pseudo) = lower(v_pseudo)) then
    raise exception 'Ce pseudo est déjà pris dans cette partie, choisissez-en un autre';
  end if;
  insert into public.players(session_id, pseudo, bonus)
  values (s.id, v_pseudo, coalesce(s.settings->'public_bonus', '{}'::jsonb)) returning * into p;
  -- Pas de diffusion immédiate : le pupitre regroupe les inscriptions (host_sync) pour
  -- rester sous le quota de messages temps réel lors des arrivées en rafale.
  update public.sessions set dirty = true where id = s.id;
  return jsonb_build_object('player_id', p.id, 'token', p.token, 'session_id', s.id, 'pseudo', p.pseudo, 'code', s.code);
end $$;

create or replace function public.player_view(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.players; s public.sessions; t public.turns; r public.rounds;
        v_ans public.answers; v_removed jsonb := '[]'; v_dist jsonb; v_peek jsonb; v_has_dist boolean;
begin
  update public.players set last_seen = now() where token = p_token returning * into p;
  if p.id is null then raise exception 'Joueur introuvable'; end if;
  select * into s from public.sessions where id = p.session_id;
  select * into t from public.turns where id = s.current_turn_id;
  select * into r from public.rounds where id = s.current_round_id;
  select * into v_ans from public.answers where turn_id = t.id and player_id = p.id;
  select coalesce(data->'removed', '[]') into v_removed from public.player_effects
   where turn_id = t.id and player_id = p.id and kind = 'remove';
  v_has_dist := exists (select 1 from public.player_effects where turn_id = t.id and player_id = p.id and kind = 'dist');
  if v_has_dist and s.phase in ('question','closed','revealed') then
    select jsonb_build_object('total', count(*),
             'counts', jsonb_build_array(count(*) filter (where a.choice = 0), count(*) filter (where a.choice = 1),
                                         count(*) filter (where a.choice = 2), count(*) filter (where a.choice = 3)))
      into v_dist
      from public.answers a where a.turn_id = t.id and a.player_id <> coalesce(r.candidate_id, gen_random_uuid())
       and a.player_id <> p.id and a.choice >= 0 and not a.spectator;
  end if;
  if p.role = 'candidate' and t.see_questions and s.phase = 'theme_choice' then
    select jsonb_agg(jsonb_build_object('idx', o.ord - 1, 'theme', o.v->>'theme_name', 'prompt', q.prompt) order by o.ord)
      into v_peek
      from jsonb_array_elements(t.theme_options) with ordinality o(v, ord)
      join public.questions q on q.id = (o.v->>'question_id')::uuid;
  end if;
  return jsonb_build_object(
    'server_now', clock_timestamp(),
    'player', jsonb_build_object('id', p.id, 'pseudo', p.pseudo, 'status', p.status, 'role', p.role,
                                 'immunity', p.immunity, 'streak', p.streak, 'score', p.score, 'bonus', p.bonus),
    'session_id', s.id, 'code', s.code,
    'turn_id', t.id,
    'my_answer', case when v_ans.id is not null and v_ans.choice >= 0 then v_ans.choice end,
    'my_correct', case when s.phase in ('revealed','selection_result','selection_tie') then v_ans.correct end,
    'removed', coalesce(v_removed, '[]'), 'dist', v_dist, 'has_dist', v_has_dist,
    'candidate_bonus', case when p.role = 'candidate' then r.candidate_bonus end,
    'peek', v_peek);
end $$;

create or replace function public.submit_answer(p_token uuid, p_choice int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.players := public._player(p_token); s public.sessions; t public.turns; v_now timestamptz := clock_timestamp();
        v_removed jsonb; v_spect boolean; v_prev int;
begin
  select * into s from public.sessions where id = p.session_id;
  if s.paused then raise exception 'La partie est en pause'; end if;
  if p.status = 'kicked' then raise exception 'Vous avez été exclu de la partie'; end if;
  if s.phase not in ('selection_question', 'question') then raise exception 'Les réponses sont closes'; end if;
  select * into t from public.turns where id = s.current_turn_id;
  if v_now > t.deadline + interval '1 second' then raise exception 'Temps écoulé'; end if;
  if p_choice < 0 or p_choice > (case when t.extra_choice is not null then 3 else 2 end) then
    raise exception 'Proposition invalide';
  end if;
  select data->'removed' into v_removed from public.player_effects
   where turn_id = t.id and player_id = p.id and kind = 'remove';
  if v_removed is not null and v_removed @> to_jsonb(p_choice) then raise exception 'Proposition retirée'; end if;
  -- un joueur éliminé peut répondre pour s'entraîner : sa réponse est sans effet sur la partie
  v_spect := s.phase = 'question' and p.status = 'eliminated';
  select choice into v_prev from public.answers where turn_id = t.id and player_id = p.id;
  if v_prev = p_choice then return jsonb_build_object('ok', true, 'changed', false); end if;
  -- la réponse reste modifiable jusqu'à la fin du chrono ; l'horodatage retenu est celui du dernier choix
  insert into public.answers(turn_id, player_id, choice, answered_at, spectator) values (t.id, p.id, p_choice, v_now, v_spect)
  on conflict (turn_id, player_id) do update
    set choice = excluded.choice, answered_at = excluded.answered_at, spectator = excluded.spectator;
  return jsonb_build_object('ok', true, 'changed', v_prev is not null, 'answered_at', v_now);
end $$;

create or replace function public._remove_wrong(p_turn public.turns, p_player uuid)
returns int language plpgsql security definer set search_path = public as $$
declare q public.questions; v_removed jsonb; v_pool int[]; v_pick int; i int;
begin
  select * into q from public.questions where id = p_turn.question_id;
  select coalesce(data->'removed', '[]') into v_removed from public.player_effects
   where turn_id = p_turn.id and player_id = p_player and kind = 'remove';
  v_removed := coalesce(v_removed, '[]');
  v_pool := '{}';
  for i in 0..(case when p_turn.extra_choice is not null then 3 else 2 end) loop
    if i <> q.correct and not (v_removed @> to_jsonb(i)) then v_pool := v_pool || i; end if;
  end loop;
  if coalesce(array_length(v_pool, 1), 0) < 2 then raise exception 'Plus aucune proposition à retirer'; end if;
  v_pick := v_pool[1 + floor(random() * array_length(v_pool, 1))::int];
  insert into public.player_effects(turn_id, player_id, kind, data)
  values (p_turn.id, p_player, 'remove', jsonb_build_object('removed', v_removed || to_jsonb(v_pick)))
  on conflict (turn_id, player_id, kind) do update set data = excluded.data;
  return v_pick;
end $$;

-- Bonus : 'remove' (candidat ou public), 'dist' (public), 'change' et 'see' (candidat)
create or replace function public.use_bonus(p_token uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.players := public._player(p_token); s public.sessions; t public.turns; r public.rounds;
        v_left int; v_snap jsonb; v_new public.questions; v_old public.questions; v_pick int;
        v_labels jsonb := '{"remove":"Retirer une mauvaise proposition","dist":"Voir les réponses les plus choisies","change":"Changer de question","see":"Voir les questions"}';
begin
  select * into s from public.sessions where id = p.session_id for update;
  if s.paused then raise exception 'La partie est en pause'; end if;
  select * into t from public.turns where id = s.current_turn_id;
  select * into r from public.rounds where id = s.current_round_id for update;

  if p.role = 'candidate' and s.phase in ('theme_choice','question','closed') then
    v_left := coalesce((r.candidate_bonus->>p_kind)::int, 0);
    if p_kind not in ('remove','change','see') then raise exception 'Bonus indisponible'; end if;
    if v_left <= 0 then raise exception 'Bonus épuisé'; end if;
    v_snap := public._snapshot(s.id);

    if p_kind = 'see' then
      if s.phase <> 'theme_choice' then raise exception 'Utilisable avant le choix de la thématique'; end if;
      if t.see_questions then raise exception 'Déjà utilisé pour ce tour'; end if;
      update public.turns set see_questions = true where id = t.id;
    elsif p_kind = 'remove' then
      if s.phase <> 'question' then raise exception 'Utilisable pendant la question'; end if;
      v_pick := public._remove_wrong(t, p.id);
    elsif p_kind = 'change' then
      if s.phase <> 'question' then raise exception 'Utilisable une fois la question affichée'; end if;
      select * into v_old from public.questions where id = t.question_id;
      select * into v_new from public.questions q
       where q.game_id = s.game_id and q.level = t.level and not q.is_selection and q.id <> v_old.id
         and not exists (select 1 from public.used_questions u where u.session_id = s.id and u.question_id = q.id)
         and not exists (select 1 from jsonb_array_elements(t.theme_options) o where (o->>'question_id')::uuid = q.id)
       order by (q.theme_id = v_old.theme_id) desc, random() limit 1;
      if v_new.id is null then raise exception 'Aucune autre question disponible à ce niveau'; end if;
      delete from public.used_questions where session_id = s.id and question_id = v_old.id;   -- considérée non posée
      insert into public.used_questions(session_id, question_id) values (s.id, v_new.id) on conflict do nothing;
      delete from public.answers where turn_id = t.id;
      delete from public.player_effects where turn_id = t.id;
      update public.turns set question_id = v_new.id, extra_choice = null, choice_order = null, started_at = clock_timestamp(),
             deadline = clock_timestamp() + make_interval(secs => public._setting_int(s.settings, 'question_time', 20)),
             theme_options = jsonb_set(theme_options, array[chosen_idx::text, 'question_id'], to_jsonb(v_new.id))
       where id = t.id;
    end if;
    update public.rounds set candidate_bonus = jsonb_set(candidate_bonus, array[p_kind], to_jsonb(v_left - 1)) where id = r.id;
    perform public._event(s.id, 'bonus', 'candidate', 'Le candidat utilise « ' || (v_labels->>p_kind) || ' »',
      array['bonus'], true, jsonb_build_object('kind', p_kind, 'by', 'candidate'), v_snap);
    perform public._push(s.id);
    return jsonb_build_object('ok', true, 'removed', v_pick);
  end if;

  -- Public
  if p.role <> 'public' or p.status <> 'alive' then raise exception 'Bonus indisponible'; end if;
  if s.phase <> 'question' then raise exception 'Utilisable pendant une question'; end if;
  v_left := coalesce((p.bonus->>p_kind)::int, 0);
  if p_kind not in ('remove','dist') then raise exception 'Bonus indisponible'; end if;
  if v_left <= 0 then raise exception 'Bonus épuisé'; end if;
  if exists (select 1 from public.player_effects where turn_id = t.id and player_id = p.id and kind = p_kind and p_kind = 'dist') then
    raise exception 'Déjà actif pour cette question';
  end if;
  if p_kind = 'remove' then
    v_pick := public._remove_wrong(t, p.id);
  else
    insert into public.player_effects(turn_id, player_id, kind) values (t.id, p.id, 'dist') on conflict do nothing;
  end if;
  update public.players set bonus = jsonb_set(bonus, array[p_kind], to_jsonb(v_left - 1)) where id = p.id;
  perform public._event(s.id, 'bonus', 'player', p.pseudo || ' utilise « ' || (v_labels->>p_kind) || ' »',
    array['bonus'], false, jsonb_build_object('kind', p_kind, 'by', p.id));
  update public.sessions set dirty = true where id = s.id;   -- diffusé au prochain host_sync (≤ 1,5 s)
  return jsonb_build_object('ok', true, 'removed', v_pick);
end $$;

create or replace function public.candidate_choose_theme(p_token uuid, p_idx int)
returns void language plpgsql security definer set search_path = public as $$
declare p public.players := public._player(p_token); v_snap jsonb;
begin
  if p.role <> 'candidate' then raise exception 'Seul le candidat choisit la thématique'; end if;
  perform 1 from public.sessions where id = p.session_id for update;
  v_snap := public._snapshot(p.session_id);
  perform public._choose_theme(p.session_id, p_idx, 'candidate');
  perform public._event(p.session_id, 'theme', 'candidate', 'Choix de thématique', '{}', false, '{}', v_snap, false);
  perform public._push(p.session_id);
end $$;

create or replace function public.player_sounds(p_session uuid)
returns jsonb language sql security definer set search_path = public as $$
  -- Bonne/mauvaise réponse, repêchage et élimination : toujours disponibles sur l'écran du joueur
  -- (ils ne sont joués que chez le joueur concerné) ; les autres selon la case « jouer chez les joueurs ».
  select coalesce(jsonb_agg(jsonb_build_object('event', so.event, 'path', so.path)), '[]')
    from public.sounds so
    join public.sessions s on s.owner = so.owner and s.id = p_session
    left join public.sound_settings ss on ss.owner = so.owner and ss.event = so.event
   where so.event in ('correct','wrong','rescue','elimination') or coalesce(ss.play_on_players, false);
$$;

-- =====================================================================
-- API HACKER
-- =====================================================================
create or replace function public.hacker_view(p_code text, p_hacker text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions; t public.turns; r public.rounds; v_opts jsonb; v_cur jsonb;
begin
  select * into s from public.sessions where code = upper(trim(p_code)) and hacker_code = upper(trim(p_hacker));
  if not found then raise exception 'Code Hacker invalide'; end if;
  select * into t from public.turns where id = s.current_turn_id;
  select * into r from public.rounds where id = s.current_round_id;
  if t.kind = 'turn' then
    select jsonb_agg(jsonb_build_object('idx', o.ord - 1, 'theme', o.v->>'theme_name', 'prompt', q.prompt,
             'choices', jsonb_build_array(q.choice1, q.choice2, q.choice3), 'correct', q.correct,
             'extra_choice', q.extra_choice, 'armed_extra', o.v->>'extra') order by o.ord)
      into v_opts
      from jsonb_array_elements(t.theme_options) with ordinality o(v, ord)
      join public.questions q on q.id = (o.v->>'question_id')::uuid;
  end if;
  if t.question_id is not null then
    select jsonb_build_object('prompt', q.prompt, 'choices', jsonb_build_array(q.choice1, q.choice2, q.choice3),
             'correct', q.correct, 'extra_choice', q.extra_choice, 'extra_shown', t.extra_choice,
             'order', to_jsonb(coalesce(t.choice_order,
                        case when t.extra_choice is not null then array[0, 1, 2, 3] else array[0, 1, 2] end)))
      into v_cur from public.questions q where q.id = t.question_id;
  end if;
  return jsonb_build_object(
    'server_now', clock_timestamp(), 'session_id', s.id,
    'players', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'pseudo', p.pseudo, 'status', p.status,
                  'role', p.role, 'score', p.score, 'immunity', p.immunity, 'streak', p.streak)
                  order by p.score desc, p.pseudo), '[]')
                from public.players p where p.session_id = s.id and p.status <> 'kicked'),
    'options', v_opts, 'current', v_cur, 'double_rescue', coalesce(r.double_rescue, false),
    'candidate_answered', exists (select 1 from public.answers a where a.turn_id = t.id and a.player_id = r.candidate_id)
  );
end $$;

create or replace function public.hacker_action(p_code text, p_hacker text, p_action text, p_arg jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.sessions := public._hacker_session(p_code, p_hacker); t public.turns; q public.questions;
        v_snap jsonb := public._snapshot(s.id); v jsonb; v_text text; v_opts jsonb; v_excl uuid[];
        v_idx int; v_opt jsonb;
begin
  if s.status <> 'running' then raise exception 'La partie n''est pas en cours'; end if;
  select * into t from public.turns where id = s.current_turn_id;

  if p_action = 'double_rescue' then
    if s.current_round_id is null then raise exception 'Aucune manche en cours'; end if;
    update public.rounds set double_rescue = true where id = s.current_round_id;
    perform public._event(s.id, 'hacker', 'hacker', 'Le Hacker active le DOUBLE REPÊCHAGE !', array['hacker'], true,
                          jsonb_build_object('action', p_action), v_snap);

  elsif p_action = 'rescue' then
    v := public._rescue(s.id, 1, nullif(p_arg->>'player_id', '')::uuid);
    if jsonb_array_length(v) = 0 then raise exception 'Aucun joueur éliminé à repêcher'; end if;
    update public.sessions set ui = ui || jsonb_build_object('rescued', coalesce(ui->'rescued', '[]') || v) where id = s.id;
    perform public._event(s.id, 'hacker', 'hacker', 'Le Hacker repêche ' || (v->0->>'pseudo') || ' !',
                          array['hacker','rescue'], true, jsonb_build_object('action', p_action, 'rescued', v), v_snap);

  elsif p_action = 'extra_choice' then
    if s.phase = 'theme_choice' then
      -- piège posé AVANT le choix : la 4e proposition apparaîtra si le candidat choisit cette thématique
      v_idx := nullif(p_arg->>'idx', '')::int;
      v_opt := t.theme_options->v_idx;
      if v_idx is null or v_opt is null then raise exception 'Choisissez la thématique à piéger'; end if;
      if coalesce(v_opt->>'extra', '') <> '' then raise exception 'Cette thématique est déjà piégée'; end if;
      select * into q from public.questions where id = (v_opt->>'question_id')::uuid;
    elsif s.phase = 'question' then
      if t.extra_choice is not null then raise exception 'La 4e proposition est déjà affichée'; end if;
      select * into q from public.questions where id = t.question_id;
    else
      raise exception 'Utilisable pendant le choix de la thématique ou pendant une question';
    end if;
    v_text := coalesce(nullif(trim(coalesce(p_arg->>'text', '')), ''), q.extra_choice);
    if v_text is null then raise exception 'Saisissez la 4e proposition (aucune n''est enregistrée pour cette question)'; end if;
    if lower(v_text) = lower((array[q.choice1, q.choice2, q.choice3])[q.correct + 1]) then
      raise exception 'La 4e proposition doit être fausse';
    end if;
    if s.phase = 'theme_choice' then
      update public.turns set theme_options = jsonb_set(theme_options, array[v_idx::text, 'extra'], to_jsonb(v_text)) where id = t.id;
      perform public._event(s.id, 'hacker', 'hacker', 'Le Hacker a piégé une thématique avec une 4e proposition !', array['hacker'], true,
                            jsonb_build_object('action', p_action), v_snap);
    else
      -- position aléatoire, sans déplacer les propositions que les joueurs lisent déjà
      update public.turns set extra_choice = v_text, choice_order = public._insert_extra(choice_order) where id = t.id;
      perform public._event(s.id, 'hacker', 'hacker', 'Le Hacker ajoute une 4e proposition !', array['hacker'], true,
                            jsonb_build_object('action', p_action), v_snap);
    end if;

  elsif p_action = 'extra_all' then
    -- Piège toutes les thématiques du tour avec la 4e proposition enregistrée de chaque question
    if s.phase <> 'theme_choice' then raise exception 'Utilisable pendant le choix de la thématique'; end if;
    select coalesce(jsonb_agg(
             case when coalesce(o.v->>'extra', '') = '' and coalesce(trim(qq.extra_choice), '') <> ''
                  then o.v || jsonb_build_object('extra', trim(qq.extra_choice)) else o.v end
             order by o.ord), '[]'),
           count(*) filter (where coalesce(o.v->>'extra', '') = '' and coalesce(trim(qq.extra_choice), '') <> '')
      into v_opts, v_idx
      from jsonb_array_elements(t.theme_options) with ordinality o(v, ord)
      left join public.questions qq on qq.id = (o.v->>'question_id')::uuid;
    if v_idx = 0 then
      raise exception 'Aucune thématique à piéger : déjà piégées, ou aucune 4e proposition enregistrée pour ces questions';
    end if;
    update public.turns set theme_options = v_opts where id = t.id;
    perform public._event(s.id, 'hacker', 'hacker', 'Le Hacker a piégé les thématiques avec une 4e proposition !', array['hacker'], true,
                          jsonb_build_object('action', p_action, 'count', v_idx), v_snap);
    v := jsonb_build_object('count', v_idx);

  elsif p_action = 'reroll_themes' then
    if s.phase <> 'theme_choice' then raise exception 'Utilisable avant le choix de la thématique'; end if;
    select array_agg((o->>'question_id')::uuid) into v_excl from jsonb_array_elements(t.theme_options) o;
    v_opts := public._draw_themes(s.id, t.level, v_excl);
    if jsonb_array_length(v_opts) = 0 then raise exception 'Pas assez de questions en stock pour changer les thématiques'; end if;
    update public.turns set theme_options = v_opts, see_questions = false where id = t.id;
    perform public._event(s.id, 'hacker', 'hacker', 'Le Hacker change les thématiques !', array['hacker'], true,
                          jsonb_build_object('action', p_action), v_snap);
  else
    raise exception 'Action inconnue';
  end if;
  perform public._push(s.id);
  return jsonb_build_object('ok', true, 'result', v);
end $$;

-- ---------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like '\_%' escape '\' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon, authenticated', f.sig);
    end if;
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function public.server_now() to anon, authenticated;
    grant execute on function public.session_lookup(text) to anon, authenticated;
    grant execute on function public.join_session(text, text) to anon, authenticated;
    grant execute on function public.player_view(uuid) to anon, authenticated;
    grant execute on function public.submit_answer(uuid, int) to anon, authenticated;
    grant execute on function public.use_bonus(uuid, text) to anon, authenticated;
    grant execute on function public.candidate_choose_theme(uuid, int) to anon, authenticated;
    grant execute on function public.player_sounds(uuid) to anon, authenticated;
    grant execute on function public.hacker_view(text, text) to anon, authenticated;
    grant execute on function public.hacker_action(text, text, text, jsonb) to anon, authenticated;
    revoke execute on function public.host_create_session(uuid, jsonb, text) from anon;
    revoke execute on function public.stock_check(uuid, jsonb) from anon;
  end if;
end $$;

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
