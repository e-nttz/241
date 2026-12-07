import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { rpc } from '../../lib/supabase';
import { useSessionState } from '../../lib/useSessionState';
import { useNewEvents, useSoundManager, useStopSoundsOnStep } from '../../lib/useEvents';
import { syncClock } from '../../lib/time';
import { eventFx, sharedSounds } from '../../lib/eventFx';
import { COLORS, LETTERS } from '../../lib/constants';
import type { PlayerView, PublicState } from '../../lib/types';
import { Choices, letterOf, Countdown, FlashOverlay, QuestionMedia, StatusBanner, Toasts, useFlash, useToasts } from '../../components/ui';
import { loadPlayer, playerKey } from './JoinPage';

export default function PlayPage() {
  const { code = '' } = useParams();
  const nav = useNavigate();
  const stored = useMemo(() => loadPlayer(code), [code]);
  const { state, connected } = useSessionState(stored?.session_id);
  const [pv, setPv] = useState<PlayerView | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const { manager, count } = useSoundManager(stored?.session_id, 'player');
  const [soundAsked, setSoundAsked] = useState(false);
  const { flash, banner, show, setBanner, close } = useFlash();
  const { items, push } = useToasts();
  const prevStatus = useRef<string | null>(null);
  const lastBonusSound = useRef(0);

  useEffect(() => { if (!stored) nav(`/join/${code}`, { replace: true }); }, [stored, code, nav]);
  useEffect(() => { syncClock(); }, []);
  // musique de fond chez les joueurs uniquement si l'animateur l'a cochée « jouer aussi chez les joueurs »
  useEffect(() => { manager.setBackground(true); }, [manager]);

  const refresh = useCallback(async () => {
    if (!stored) return;
    try {
      const v = await rpc<PlayerView>('player_view', { p_token: stored.token });
      setPv(v);
    } catch (e: any) {
      if (/introuvable/i.test(e.message)) {
        localStorage.removeItem(playerKey(code));
        nav(`/join/${code}`, { replace: true });
      }
    }
  }, [stored?.token, code, nav]);

  useEffect(() => { refresh(); }, [state?.updated_at, refresh]);
  // « Voir les réponses les plus choisies » : rafraîchissement en direct
  useEffect(() => {
    if (!pv?.has_dist || state?.phase !== 'question') return;
    const id = window.setInterval(refresh, 1000);
    return () => window.clearInterval(id);
  }, [pv?.has_dist, state?.phase, refresh]);
  useEffect(() => { setPending(null); }, [state?.turn_id, state?.question?.prompt]);

  const meId = pv?.player.id || null;
  const me = state?.players.find((p) => p.id === meId);

  useStopSoundsOnStep(state, manager);
  useNewEvents(state, (e, s) => {
    const fx = eventFx(e, s, meId, prevStatus.current === 'alive');
    if (fx) {
      if (fx.full) show(fx.color, fx.title, fx.text, fx.blink);
      else setBanner({ color: fx.color, text: fx.text ? `${fx.title} — ${fx.text}` : fx.title });
    }
    // sons communs + sons personnels (bonne/mauvaise réponse, élimination, repêchage : seulement si je suis concerné)
    let sounds = sharedSounds(e.sounds);
    // évite une cascade de jingles quand beaucoup de joueurs utilisent un bonus
    if (e.type === 'bonus' && e.actor === 'player') {
      if (Date.now() - lastBonusSound.current < 3000) sounds = [];
      else lastBonusSound.current = Date.now();
    }
    sounds = [...(fx?.personal || []), ...sounds];
    if (sounds.length) manager.playSequence(sounds);
  });
  // statut mémorisé APRÈS le traitement de l'événement (pour savoir si le joueur était en jeu avant)
  useEffect(() => { if (me) prevStatus.current = me.status; }, [state?.updated_at, me?.status]);

  // bandeau persistant de statut
  useEffect(() => {
    if (!state || !pv) return;
    if (state.phase === 'theme_choice' || state.phase === 'selection_question') setBanner(null);
  }, [state?.phase]);

  if (!stored) return null;
  if (!state || !pv) return <div className="center-page"><div className="spinner" /><p>Connexion à la partie…</p></div>;

  const p = pv.player;
  const isCand = p.role === 'candidate';
  const alive = p.status === 'alive';
  const answer = pending ?? pv.my_answer;

  // La réponse reste modifiable jusqu'à la fin du chrono
  const submit = async (i: number) => {
    if (i === answer) return;
    setPending(i);
    try { await rpc('submit_answer', { p_token: stored.token, p_choice: i }); refresh(); }
    catch (e: any) { setPending(null); push(e.message, 'error'); refresh(); }
  };
  const bonus = async (kind: string) => {
    try { await rpc('use_bonus', { p_token: stored.token, p_kind: kind }); refresh(); }
    catch (e: any) { push(e.message, 'error'); }
  };
  const chooseTheme = async (idx: number) => {
    try { await rpc('candidate_choose_theme', { p_token: stored.token, p_idx: idx }); }
    catch (e: any) { push(e.message, 'error'); }
  };

  const statusChip = p.status === 'kicked' ? <span className="chip chip-red">exclu</span>
    : isCand ? <span className="chip chip-gold">👑 candidat</span>
    : alive ? <span className="chip chip-green">en jeu</span>
    : <span className="chip chip-red">éliminé</span>;

  return (
    <div className={`play ${isCand ? 'play-cand' : ''} ${!alive && !isCand ? 'play-out' : ''}`}>
      <header className="play-head">
        <div className="play-me"><strong>{p.pseudo}</strong> {statusChip} {p.immunity && <span className="chip chip-violet">🛡 immunité</span>}</div>
        <div className="play-info">
          {state.round_no > 0 && <span>M{state.round_no}{state.turn_no ? ` · T${state.turn_no}/${state.turns_total}` : ''}</span>}
          {state.status === 'running' && <span>💰 {state.pot}</span>}
          <span className={`conn ${connected ? 'on' : 'off'}`} />
        </div>
      </header>
      <StatusBanner banner={banner} />

      <main className="play-main">
        {p.status === 'kicked' ? (
          <div className="center-col"><h2>Vous avez été exclu de la partie.</h2></div>
        ) : (
          <PlayerPhase s={state} pv={pv} answer={answer} onAnswer={submit} onBonus={bonus} onTheme={chooseTheme} />
        )}
      </main>

      {count > 0 && !soundAsked && !manager.isUnlocked() && (
        <div className="sound-gate" onClick={async () => { await manager.unlock(); setSoundAsked(true); }}>
          <button className="btn btn-primary btn-lg">🔊 Activer le son</button>
          <button className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); manager.enabled = false; setSoundAsked(true); }}>Continuer sans le son</button>
        </div>
      )}
      <FlashOverlay flash={flash} onClose={close} />
      <Toasts items={items} />
    </div>
  );
}

function PlayerPhase({ s, pv, answer, onAnswer, onBonus, onTheme }:
  { s: PublicState; pv: PlayerView; answer: number | null; onAnswer: (i: number) => void; onBonus: (k: string) => void; onTheme: (i: number) => void }) {
  const p = pv.player;
  const isCand = p.role === 'candidate';
  const alive = p.status === 'alive';
  const cb = pv.candidate_bonus || {};
  const pb = p.bonus || {};

  switch (s.phase) {
    case 'lobby':
      return (
        <div className="center-col">
          <h2>Vous êtes inscrit !</h2>
          <p>En attente du lancement par l'animateur…</p>
          <p className="muted">{s.players.length} joueur(s) connecté(s)</p>
          <div className="spinner" />
        </div>
      );
    case 'intro':
      return <div className="center-col"><div className="logo-big zoom-in"><span>1</span> contre tous</div><p>Préparez-vous !</p></div>;

    case 'selection_question':
    case 'selection_tie':
    case 'selection_result': {
      const q = s.question;
      const live = s.phase === 'selection_question';
      return (
        <div className="pq">
          <div className="pq-title">⚡ Sélection du champion : le plus rapide gagne</div>
          {q && <QuestionView s={s} live={live} />}
          {q && <Choices choices={q.choices} order={q.order} selected={answer} correct={q.correct ?? null}
            disabled={!live || s.paused} onPick={live ? onAnswer : undefined} />}
          {live && answer !== null && <div className="pq-wait">Réponse {letterOf(answer, q!.choices, q!.order)} enregistrée — vous pouvez encore la changer<br /><small className="muted">c'est votre dernier choix qui compte, y compris pour la rapidité</small></div>}
          {s.phase === 'selection_tie' && <div className="pq-wait">{s.ui?.message}</div>}
          {s.phase === 'selection_result' && (
            <div className="champion-small zoom-in">
              {s.ui?.champion_id === p.id ? '👑 Vous êtes le champion !' : <>Champion : <strong>{s.ui?.champion}</strong></>}
            </div>
          )}
        </div>
      );
    }

    case 'theme_choice':
      return (
        <div className="pq">
          <div className="pq-title">Tour {s.turn_no} — {s.points} points</div>
          {isCand ? (
            <>
              <h3>Choisissez une thématique</h3>
              <div className="theme-buttons">
                {(s.themes || []).map((t) => {
                  const peek = pv.peek?.find((x) => x.idx === t.idx);
                  return (
                    <button key={t.idx} className="theme-btn" disabled={s.paused} onClick={() => onTheme(t.idx)}>
                      <span>{t.name}</span>
                      {peek && <small>{peek.prompt}</small>}
                    </button>
                  );
                })}
              </div>
              <div className="bonus-bar">
                <button className="bonus-btn" disabled={!cb.see || !!pv.peek} onClick={() => onBonus('see')}>👁 Voir les questions <b>{cb.see ?? 0}</b></button>
              </div>
            </>
          ) : (
            <>
              <p><strong>{s.candidate?.pseudo}</strong> choisit une thématique…</p>
              <div className="theme-list-small">{(s.themes || []).map((t) => <span key={t.idx} className="chip">{t.name}</span>)}</div>
            </>
          )}
        </div>
      );

    case 'question':
    case 'closed':
    case 'revealed': {
      const q = s.question;
      if (!q) return null;
      const live = s.phase === 'question';
      const canPlay = live && !s.paused;   // éliminés compris (réponse sans effet), réponse modifiable
      return (
        <div className="pq">
          <div className="pq-title">{s.chosen_theme} · {s.points} pts {isCand && '· vous êtes le candidat'}</div>
          {!isCand && !alive && (
            <div className="out-notice">Vous êtes éliminé
              <small>Vous pouvez continuer à répondre pour vous entraîner (sans effet sur la partie) et vous pouvez être repêché.</small>
            </div>
          )}
          <QuestionView s={s} live={live} />
          <Choices choices={q.choices} order={q.order} selected={answer} correct={q.correct ?? null} removed={pv.removed}
            disabled={!canPlay} onPick={canPlay ? onAnswer : undefined} dist={pv.dist} />
          {live && answer !== null && <div className="pq-wait">Réponse {letterOf(answer, q.choices, q.order)} enregistrée — modifiable jusqu'à la fin du chrono</div>}
          {s.phase === 'closed' && <div className="pq-wait pulse">Suspense…</div>}
          {s.phase === 'revealed' && (isCand || pv.my_correct !== null) && (
            <div className="pq-result" style={{ background: pv.my_correct ? COLORS.correct : COLORS.wrong }}>
              {pv.my_correct ? 'Bonne réponse !' : 'Mauvaise réponse'}{!isCand && !alive && ' (hors jeu)'}
            </div>
          )}
          {live && isCand && (
            <div className="bonus-bar">
              <button className="bonus-btn" disabled={!cb.change || s.paused} onClick={() => confirm('Changer de question ? Les réponses de tous seront annulées.') && onBonus('change')}>🔄 Changer de question <b>{cb.change ?? 0}</b></button>
              <button className="bonus-btn" disabled={!cb.remove} onClick={() => onBonus('remove')}>✂ Retirer une mauvaise réponse <b>{cb.remove ?? 0}</b></button>
            </div>
          )}
          {live && !isCand && alive && (
            <div className="bonus-bar">
              <button className="bonus-btn" disabled={!pb.remove} onClick={() => onBonus('remove')}>✂ Retirer une mauvaise <b>{pb.remove ?? 0}</b></button>
              <button className="bonus-btn" disabled={!pb.dist || pv.has_dist} onClick={() => onBonus('dist')}>📊 Réponses les plus choisies <b>{pb.dist ?? 0}</b></button>
            </div>
          )}
        </div>
      );
    }

    case 'round_end': {
      const ui = s.ui || {};
      return (
        <div className="center-col round-end-small">
          <h2>Fin de la manche {s.round_no}</h2>
          <p><strong>{ui.candidate}</strong> remporte</p>
          <div className="gain-small">{ui.gain} points</div>
          <p className="muted">{ui.all_out ? 'Tout le public a été éliminé !' : `${ui.survivors} survivant(s) se partagent la cagnotte de ${ui.pot}`}</p>
          {isCand && <p>Bravo champion !</p>}
          {!isCand && alive && <p>Vous avez survécu jusqu'au bout 💪</p>}
        </div>
      );
    }
    case 'finished':
      return <div className="center-col"><h2>Partie terminée</h2><p>Merci d'avoir joué !</p></div>;
    default:
      return null;
  }
}

function QuestionView({ s, live }: { s: PublicState; live: boolean }) {
  const q = s.question!;
  return (
    <div className="pq-q">
      <div className="pq-prompt">{q.prompt}</div>
      {live && <Countdown key={s.deadline ?? ''} deadline={s.deadline} startedAt={s.started_at} paused={s.paused} pausedAt={s.paused_at} size={64} />}
      <QuestionMedia q={q} />
    </div>
  );
}
