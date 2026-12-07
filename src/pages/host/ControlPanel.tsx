import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { appBaseUrl, rpc } from '../../lib/supabase';
import { LETTERS, PHASE_LABELS, SOUND_EVENTS } from '../../lib/constants';
import { exportSession } from '../../lib/exportSession';
import type { PublicState } from '../../lib/types';
import type { SoundManager } from '../../lib/sounds';
import { Modal, letterOf } from '../../components/ui';
import { StockTable, type StockReport } from '../dashboard/NewSession';

interface Props {
  state: PublicState;
  hv: any;
  sounds: SoundManager;
  soundOn: boolean;
  setSoundOn: (v: boolean) => void;
  bgOn: boolean;
  setBgOn: (v: boolean) => void;
  toast: (t: string, k?: 'info' | 'error' | 'ok') => void;
  refresh: () => void;
}

function nextLabel(s: PublicState): string | null {
  switch (s.phase) {
    case 'lobby': return 'Lancer la partie';
    case 'intro': return `Manche ${s.round_no + 1} : sélection du champion`;
    case 'selection_question': return 'Clôturer la sélection';
    case 'selection_tie': return 'Nouvelle question de sélection';
    case 'selection_result': return 'Tour 1 : afficher les thématiques';
    case 'theme_choice': return 'Tirer une thématique au hasard';
    case 'question': return 'Clôturer les réponses';
    case 'closed': return 'Révéler la réponse';
    case 'revealed': return (s.turn_no ?? 0) >= s.turns_total ? 'Fin de manche : calcul du gain' : `Tour ${(s.turn_no ?? 0) + 1}`;
    case 'round_end': return s.round_no >= s.rounds_total ? 'Terminer la partie' : `Manche ${s.round_no + 1}`;
    default: return null;
  }
}

export default function ControlPanel({ state: s, hv, sounds, soundOn, setSoundOn, bgOn, setBgOn, toast, refresh }: Props) {
  const [busy, setBusy] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const [stock, setStock] = useState<StockReport | null>(null);
  const [potDelta, setPotDelta] = useState(0);
  const [filter, setFilter] = useState('');
  const sid = s.session_id;

  const call = async (fn: string, args: Record<string, unknown> = {}, okMsg?: string) => {
    setBusy(true);
    try {
      const r = await rpc(fn, { p_sid: sid, ...args });
      if (okMsg) toast(okMsg, 'ok');
      refresh();
      return r;
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const next = async () => {
    if (s.phase === 'lobby') {
      const r: any = await call('host_start');
      if (r && r.ok === false) setStock(r);
      return;
    }
    if (s.phase === 'round_end' && s.round_no >= s.rounds_total && !confirm('Terminer la partie ?')) return;
    await call('host_next');
  };

  const confirmCall = (msg: string, fn: string, args: Record<string, unknown> = {}, ok?: string) => {
    if (confirm(msg)) call(fn, args, ok);
  };

  const label = nextLabel(s);
  const hackerUrl = `${appBaseUrl()}/hacker/${s.code}`;
  const players = s.players.filter((p) => !filter || p.pseudo.toLowerCase().includes(filter.toLowerCase()));
  const answeredIds: string[] = hv?.answered_ids || [];
  const live = s.phase === 'question' || s.phase === 'selection_question';

  return (
    <div className="panel">
      <div className="panel-section">
        <div className="row-between">
          <strong>{PHASE_LABELS[s.phase] || s.phase}</strong>
          <span className="chip">Code {s.code}</span>
        </div>
        {label && (
          <button className="btn btn-primary btn-lg btn-block" disabled={busy || (s.paused && s.phase !== 'lobby')} onClick={next}>
            {label} <kbd>→</kbd>
          </button>
        )}
        {s.phase === 'theme_choice' && (
          <div className="theme-pick">
            <span className="muted small">Choisir à la place du candidat :</span>
            {(s.themes || []).map((t) => (
              <button key={t.idx} className="btn btn-sm" disabled={busy} onClick={() => call('host_choose_theme', { p_idx: t.idx })}>{t.name}</button>
            ))}
          </div>
        )}
        <div className="btn-row">
          {s.status === 'running' && (
            <button className="btn btn-sm" onClick={() => call('host_pause', { p_pause: !s.paused })}>{s.paused ? '▶ Reprendre' : '⏸ Pause'}</button>
          )}
          {live && <button className="btn btn-sm" onClick={() => call('host_extend', { p_seconds: 10 }, '+10 s')}>+10 s</button>}
          {s.phase === 'lobby' && (
            <button className="btn btn-sm" onClick={() => call('host_set_lock', { p_locked: !s.locked })}>{s.locked ? '🔓 Rouvrir les inscriptions' : '🔒 Verrouiller les inscriptions'}</button>
          )}
          <button className="btn btn-sm" disabled={!hv?.undo_label} title={hv?.undo_label || ''}
            onClick={() => confirmCall(`Annuler : « ${hv?.undo_label} » ?`, 'host_undo', {}, 'Action annulée')}>↶ Annuler</button>
        </div>
        {hv?.undo_label && <div className="muted small">Dernière action annulable : {hv.undo_label}</div>}
      </div>

      {s.status === 'running' && (
        <div className="panel-section">
          <h4>En direct</h4>
          {live && <div>Réponses : <strong>{hv?.answered ?? 0}</strong> / {s.phase === 'selection_question' ? s.players.length : s.alive_count + 1}
            {s.phase === 'question' && (hv?.answered_out ?? 0) > 0 && <span className="muted small"> (+ {hv.answered_out} éliminé{hv.answered_out > 1 ? 's' : ''} hors jeu)</span>}</div>}
          {s.phase === 'question' && <div>Candidat : {hv?.candidate_answered ? '✅ a répondu' : '⏳ réfléchit'}</div>}
          {hv?.correct != null && ['question', 'closed', 'selection_question'].includes(s.phase) && (
            <div>Bonne réponse : {showAnswer ? <strong>{letterOf(hv.correct, s.question?.choices || [], hv.order)} — {s.question?.choices[hv.correct]}</strong>
              : <button className="btn btn-sm btn-ghost" onClick={() => setShowAnswer(true)}>afficher (pupitre uniquement)</button>}</div>
          )}
          {hv?.double_rescue && <div className="chip chip-yellow">Double repêchage armé par le Hacker</div>}
          {s.players.filter((p) => p.immune).map((p) => <div key={p.id} className="chip chip-violet">Immunité : {p.pseudo}</div>)}
          {hv?.candidate_bonus && (
            <div className="muted small">Bonus candidat restants — changer : {hv.candidate_bonus.change ?? 0} · voir : {hv.candidate_bonus.see ?? 0} · retirer : {hv.candidate_bonus.remove ?? 0}</div>
          )}
          <div className="btn-row">
            <button className="btn btn-sm" onClick={() => call('host_rescue', {}, 'Repêchage effectué')}>Forcer un repêchage</button>
            <button className="btn btn-sm btn-ghost" onClick={() => confirmCall('Terminer la manche maintenant (calcul du gain) ?', 'host_end_round')}>Terminer la manche</button>
            <button className="btn btn-sm btn-danger" onClick={() => confirmCall('Terminer la partie maintenant ?', 'host_end_game')}>Terminer la partie</button>
          </div>
          <div className="row">
            <input className="input input-sm" type="number" value={potDelta} onChange={(e) => setPotDelta(Number(e.target.value))} />
            <button className="btn btn-sm" disabled={!potDelta} onClick={() => { call('host_adjust_pot', { p_delta: potDelta }, 'Cagnotte corrigée'); setPotDelta(0); }}>Corriger la cagnotte</button>
          </div>
        </div>
      )}

      <div className="panel-section">
        <div className="row-between">
          <h4>Joueurs ({s.players.length})</h4>
          <input className="input input-sm" placeholder="filtrer" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <ul className="plist">
          {players.map((p) => (
            <li key={p.id} className={`p-${p.status}`}>
              <span className="p-name">
                {p.role === 'candidate' && '👑 '}{p.pseudo}{p.immune && ' 🛡'}
                {live && answeredIds.includes(p.id) && <span className="dot" title="a répondu" />}
              </span>
              <span className="p-status">{p.role === 'candidate' ? 'candidat' : p.status === 'alive' ? 'en jeu' : 'éliminé'}</span>
              <span className="p-actions">
                {p.status === 'eliminated' && s.status === 'running' && <button className="btn-icon" title="Repêcher" onClick={() => call('host_rescue', { p_target: p.id })}>↑</button>}
                {p.role === 'public' && s.status === 'running' && (
                  <button className="btn-icon" title={p.status === 'alive' ? 'Éliminer (correction)' : 'Annuler l\'élimination'}
                    onClick={() => call('host_set_status', { p_player: p.id, p_status: p.status === 'alive' ? 'eliminated' : 'alive' })}>
                    {p.status === 'alive' ? '✗' : '↺'}
                  </button>
                )}
                {s.phase === 'revealed' && (
                  <>
                    <button className="btn-icon" title="Juger sa réponse correcte" onClick={() => call('host_judge', { p_player: p.id, p_correct: true })}>✓</button>
                    <button className="btn-icon" title="Juger sa réponse fausse" onClick={() => call('host_judge', { p_player: p.id, p_correct: false })}>✕</button>
                  </>
                )}
                <button className="btn-icon" title="Exclure" onClick={() => confirmCall(`Exclure ${p.pseudo} ?`, 'host_kick', { p_player: p.id })}>⛔</button>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="panel-section">
        <div className="row-between">
          <h4>Soundboard</h4>
          <label className="check small"><input type="checkbox" checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} /> sons sur cet onglet</label>
        </div>
        <label className="check small"><input type="checkbox" checked={bgOn} disabled={!sounds.has('background')} onChange={(e) => setBgOn(e.target.checked)} /> musique de fond {!sounds.has('background') && '(aucune musique téléversée)'}</label>
        <div className="soundboard">
          {SOUND_EVENTS.filter((e) => !e.background).map((e) => (
            <button key={e.key} className="btn btn-sm" disabled={!sounds.has(e.key)} onClick={() => sounds.play(e.key)}>{e.label}</button>
          ))}
          <button className="btn btn-sm btn-ghost" onClick={() => sounds.stop()}>■ Stop</button>
        </div>
      </div>

      <div className="panel-section">
        <h4>Accès Hacker</h4>
        <div className="hacker-access">
          <QRCodeSVG value={hackerUrl} size={90} />
          <div>
            <div>Lien : <a href={hackerUrl} target="_blank" rel="noreferrer">{hackerUrl.replace(/^https?:\/\//, '')}</a></div>
            <div>Code Hacker : <strong className="mono">{hv?.hacker_code}</strong></div>
          </div>
        </div>
      </div>

      {s.status !== 'lobby' && (
        <div className="panel-section">
          <h4>Résultats</h4>
          <div className="btn-row">
            <button className="btn btn-sm" onClick={() => exportSession(sid, 'xlsx').catch((e) => toast(e.message, 'error'))}>Export Excel</button>
            <button className="btn btn-sm btn-ghost" onClick={() => exportSession(sid, 'csv').catch((e) => toast(e.message, 'error'))}>Export CSV</button>
            {s.phase === 'round_end' && (
              <button className="btn btn-sm" onClick={() => exportSession(sid, 'xlsx', s.round_no).catch((e) => toast(e.message, 'error'))}>Export de la manche {s.round_no}</button>
            )}
          </div>
        </div>
      )}

      {stock && (
        <Modal title="Lancement impossible : stock de questions insuffisant" onClose={() => setStock(null)} wide>
          <StockTable report={stock} />
        </Modal>
      )}
    </div>
  );
}
