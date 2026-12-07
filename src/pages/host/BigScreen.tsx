import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { appBaseUrl } from '../../lib/supabase';
import { COLORS } from '../../lib/constants';
import type { GameEvent, PublicState } from '../../lib/types';
import { AnimatedNumber, Choices, Countdown, QuestionMedia } from '../../components/ui';

/** Grand écran projeté : lisible de loin, aucune commande. */
export default function BigScreen({ state, onExpire, lastEvent }:
  { state: PublicState; onExpire?: () => void; lastEvent: GameEvent | null }) {
  const s = state;
  const joinUrl = `${appBaseUrl()}/join/${s.code}`;
  const showTop = !['lobby', 'intro', 'finished'].includes(s.phase);

  return (
    <div className={`big phase-${s.phase}`}>
      {showTop && (
        <div className="big-top">
          <div className="pill">Manche {s.round_no}/{s.rounds_total}</div>
          {s.turn_kind === 'turn' && s.turn_no && <div className="pill">Tour {s.turn_no}/{s.turns_total} · {s.points ?? 0} pts</div>}
          {s.candidate && <div className="pill pill-cand">Candidat : <strong>{s.candidate.pseudo}</strong></div>}
          <div className="pill pill-gold">Cagnotte : <strong><AnimatedNumber value={s.pot} /></strong></div>
          <div className="pill">Adversaires : <strong><AnimatedNumber value={s.alive_count} /></strong></div>
        </div>
      )}

      <div className="big-body">
        <Phase s={s} joinUrl={joinUrl} onExpire={onExpire} />
      </div>

      <EventBanner ev={lastEvent} />
      {s.paused && <div className="big-paused">PAUSE</div>}
    </div>
  );
}

function EventBanner({ ev }: { ev: GameEvent | null }) {
  const [shown, setShown] = useState<GameEvent | null>(null);
  useEffect(() => {
    if (!ev || !['hacker', 'bonus', 'rescue', 'champion'].includes(ev.type)) return;
    if (ev.type === 'bonus' && ev.actor === 'player') return; // bonus individuels : discrets
    setShown(ev);
    const t = window.setTimeout(() => setShown(null), 6500);
    return () => window.clearTimeout(t);
  }, [ev?.seq]);
  if (!shown) return null;
  const color = shown.type === 'hacker' ? COLORS.hacker : shown.type === 'rescue' ? COLORS.rescue : COLORS.bonus;
  return (
    <div key={shown.seq} className={`big-event ${shown.type === 'hacker' ? 'flash-blink' : ''}`} style={{ background: color }}>
      {shown.text}
      {Array.isArray(shown.payload?.rescued) && shown.payload.rescued.length > 0 && shown.type !== 'hacker' && (
        <div className="big-event-names">{shown.payload.rescued.map((r: any) => r.pseudo).join(' · ')}</div>
      )}
    </div>
  );
}

function Phase({ s, joinUrl, onExpire }: { s: PublicState; joinUrl: string; onExpire?: () => void }) {
  // nombre d'adversaires avant la révélation, pour animer le compteur qui décroît
  const [aliveBefore, setAliveBefore] = useState(s.alive_count);
  useEffect(() => {
    if (s.phase !== 'revealed') setAliveBefore(s.alive_count);
  }, [s.phase, s.alive_count]);

  switch (s.phase) {
    case 'lobby': {
      const players = s.players;
      return (
        <div className="lobby">
          <div className="lobby-join">
            <div className="logo-big"><span>1</span> contre tous</div>
            <div className="qr"><QRCodeSVG value={joinUrl} size={260} includeMargin /></div>
            <div className="join-url">{joinUrl.replace(/^https?:\/\//, '')}</div>
            <div className="join-code">Code : <strong>{s.code}</strong></div>
          </div>
          <div className="lobby-players">
            <h2>{players.length} joueur{players.length > 1 ? 's' : ''} connecté{players.length > 1 ? 's' : ''}</h2>
            <div className="player-cloud">
              {players.map((p) => <span key={p.id} className="player-tag pop">{p.pseudo}</span>)}
            </div>
            {s.locked && <p className="muted">Inscriptions verrouillées</p>}
          </div>
        </div>
      );
    }
    case 'intro':
      return (
        <div className="center-col">
          <div className="logo-giant zoom-in"><span>1</span> contre tous</div>
          <p className="big-sub">{s.players.length} joueurs prêts · {s.rounds_total} manche{s.rounds_total > 1 ? 's' : ''}</p>
        </div>
      );
    case 'selection_question':
    case 'selection_tie':
    case 'selection_result':
      return (
        <div className="question-wrap">
          <h2 className="phase-title">Sélection du champion {s.round_no > 0 && `— manche ${s.round_no}`}</h2>
          {s.question && <QuestionBlock s={s} onExpire={onExpire} />}
          {s.phase === 'selection_tie' && <div className="big-msg">{s.ui?.message}</div>}
          {s.phase === 'selection_result' && (
            <div className="champion zoom-in">
              <div className="champion-label">Le champion est</div>
              <div className="champion-name">{s.ui?.champion}</div>
              <div className="muted">Bonne réponse en {(s.ui?.champion_ms / 1000).toFixed(3)} s</div>
            </div>
          )}
        </div>
      );
    case 'theme_choice':
      return (
        <div className="center-col">
          <h2 className="phase-title">Tour {s.turn_no} — {s.points} points en jeu</h2>
          <p className="big-sub"><strong>{s.candidate?.pseudo}</strong> choisit une thématique…</p>
          <div className="theme-cards">
            {(s.themes || []).map((t, i) => (
              <div key={`${s.turn_id}-${t.name}`} className="theme-card" style={{ animationDelay: `${i * 200}ms` }}>{t.name}</div>
            ))}
          </div>
        </div>
      );
    case 'question':
    case 'closed':
      return (
        <div className="question-wrap">
          <h2 className="phase-title">{s.chosen_theme} · niveau {s.level}</h2>
          {s.question && <QuestionBlock s={s} onExpire={onExpire} />}
          {s.phase === 'closed' && <div className="big-msg pulse">Réponses closes… suspense !</div>}
        </div>
      );
    case 'revealed': {
      const ui = s.ui || {};
      return (
        <div className="question-wrap">
          <h2 className="phase-title">{s.chosen_theme} · niveau {s.level}</h2>
          {s.question && <QuestionBlock s={s} />}
          <div className="result-row">
            <div className={`result-card ${ui.candidate_correct ? 'ok' : 'ko'} zoom-in`}>
              <div className="result-title">{ui.candidate_correct ? 'Bonne réponse du candidat !' : 'Le candidat s\'est trompé'}</div>
              {ui.candidate_correct && <div className="result-big">+{ui.points} pts</div>}
            </div>
            <div className="result-card elim zoom-in" style={{ animationDelay: '300ms' }}>
              <div className="result-title">{ui.eliminated_now} éliminé{ui.eliminated_now > 1 ? 's' : ''}</div>
              <div className="result-big"><AnimatedNumber value={s.alive_count} from={aliveBefore} duration={2000} /></div>
              <div className="muted">adversaire{s.alive_count > 1 ? 's' : ''} restant{s.alive_count > 1 ? 's' : ''}</div>
            </div>
            {Array.isArray(ui.rescued) && ui.rescued.length > 0 && (
              <div className="result-card rescue zoom-in" style={{ animationDelay: '700ms' }}>
                <div className="result-title">Repêché{ui.rescued.length > 1 ? 's' : ''}</div>
                {ui.rescued.map((r: any) => <div key={r.id} className="rescued-name">{r.pseudo}</div>)}
              </div>
            )}
            {ui.immunity && (
              <div className="result-card bonus zoom-in" style={{ animationDelay: '900ms' }}>
                <div className="result-title">Immunité</div>
                <div className="rescued-name">{ui.immunity.pseudo}</div>
              </div>
            )}
            {Array.isArray(ui.saved) && ui.saved.length > 0 && (
              <div className="result-card bonus zoom-in">
                <div className="result-title">Sauvé par l'immunité</div>
                {ui.saved.map((r: any) => <div key={r.id} className="rescued-name">{r.pseudo}</div>)}
              </div>
            )}
          </div>
        </div>
      );
    }
    case 'round_end': {
      const ui = s.ui || {};
      return (
        <div className="center-col round-end">
          <h2 className="phase-title">Fin de la manche {s.round_no}</h2>
          <div className="gain zoom-in">
            <div className="champion-name">{ui.candidate}</div>
            {ui.all_out ? (
              <p className="big-sub">a éliminé tout le public et remporte la cagnotte complète !</p>
            ) : (
              <p className="big-sub">Cagnotte {ui.pot} ÷ ({ui.survivors} survivant{ui.survivors > 1 ? 's' : ''} + 1)</p>
            )}
            <div className="gain-value"><AnimatedNumber value={ui.gain ?? 0} duration={2000} /> points</div>
          </div>
        </div>
      );
    }
    case 'finished': {
      const rounds: any[] = s.ui?.rounds || [];
      return (
        <div className="center-col">
          <div className="logo-big"><span>1</span> contre tous</div>
          <h2 className="phase-title">Partie terminée — merci !</h2>
          <table className="big-table">
            <thead><tr><th>Manche</th><th>Candidat</th><th>Cagnotte</th><th>Survivants</th><th>Gain</th></tr></thead>
            <tbody>{rounds.map((r) => <tr key={r.number}><td>{r.number}</td><td>{r.candidate}</td><td>{r.pot}</td><td>{r.survivors}</td><td><strong>{r.gain}</strong></td></tr>)}</tbody>
          </table>
        </div>
      );
    }
    default:
      return null;
  }
}

function QuestionBlock({ s, onExpire }: { s: PublicState; onExpire?: () => void }) {
  const q = s.question!;
  const live = s.phase === 'question' || s.phase === 'selection_question';
  return (
    <div className="qblock" key={`${s.turn_id}-${q.prompt}`}>
      <div className="q-head">
        <div className="q-prompt">{q.prompt}</div>
        {live && <Countdown key={s.deadline ?? ''} deadline={s.deadline} startedAt={s.started_at} paused={s.paused} pausedAt={s.paused_at} size={140} onExpire={onExpire} />}
      </div>
      <QuestionMedia q={q} big />
      <Choices choices={q.choices} order={q.order} correct={q.correct ?? null} big />
    </div>
  );
}
