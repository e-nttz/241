import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { rpc } from '../../lib/supabase';
import { useSessionState } from '../../lib/useSessionState';
import { useNewEvents, useSoundManager, useStopSoundsOnStep } from '../../lib/useEvents';
import { serverNow, syncClock } from '../../lib/time';
import { sharedSounds } from '../../lib/eventFx';
import type { GameEvent } from '../../lib/types';
import { Toasts, useToasts } from '../../components/ui';
import BigScreen from './BigScreen';
import ControlPanel from './ControlPanel';

/**
 * Pupitre de l'animateur = grand écran projeté.
 * - /host/:id            écran + panneau de commandes escamotable (touche H)
 * - /host/:id?mode=screen écran seul (à projeter, ouvert dans un second onglet / second écran)
 * - /host/:id?mode=controls commandes seules (tablette ou ordinateur de l'animateur)
 */
export default function HostPage() {
  const { sessionId } = useParams();
  const [params] = useSearchParams();
  const mode = (params.get('mode') || 'both') as 'both' | 'screen' | 'controls';
  const { state, connected } = useSessionState(sessionId);
  const [hv, setHv] = useState<any>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [lastEvent, setLastEvent] = useState<GameEvent | null>(null);
  const { manager, count } = useSoundManager(sessionId, 'host');
  const soundKey = `quiz.hostSound.${mode}`;
  const [soundOn, setSoundOnState] = useState(() => (localStorage.getItem(soundKey) ?? (mode === 'controls' ? '0' : '1')) === '1');
  const [unlocked, setUnlocked] = useState(false);
  const { items, push } = useToasts();
  const ticking = useRef(false);

  const setSoundOn = (v: boolean) => { setSoundOnState(v); localStorage.setItem(soundKey, v ? '1' : '0'); };
  useEffect(() => { manager.enabled = soundOn; }, [soundOn, manager]);
  // musique de fond : jouée quand aucun autre son ne joue
  const [bgOn, setBgOnState] = useState(() => localStorage.getItem('quiz.hostBackground') !== '0');
  const setBgOn = (v: boolean) => { setBgOnState(v); localStorage.setItem('quiz.hostBackground', v ? '1' : '0'); };
  useEffect(() => { manager.setBackground(bgOn); }, [bgOn, manager]);
  useEffect(() => { syncClock(); }, []);

  const refresh = useCallback(() => {
    if (!sessionId) return;
    rpc('host_view', { p_sid: sessionId }).then(setHv).catch(() => undefined);
  }, [sessionId]);

  useEffect(() => { refresh(); }, [state?.updated_at, refresh]);
  // compteur de réponses rafraîchi pendant les questions
  useEffect(() => {
    if (!state || !['question', 'selection_question'].includes(state.phase)) return;
    const id = window.setInterval(refresh, 1000);
    return () => window.clearInterval(id);
  }, [state?.phase, refresh]);

  // Diffusion groupée des inscriptions et des bonus du public (quota temps réel Supabase)
  useEffect(() => {
    if (!sessionId || state?.status === 'finished') return;
    const id = window.setInterval(() => { rpc('host_sync', { p_sid: sessionId }).catch(() => undefined); }, 1500);
    return () => window.clearInterval(id);
  }, [sessionId, state?.status]);

  useStopSoundsOnStep(state, manager);
  useNewEvents(state, (e) => {
    setLastEvent(e);
    // bonne/mauvaise réponse, élimination, repêchage : jamais sur le grand écran (écran du joueur concerné uniquement)
    const sounds = sharedSounds(e.sounds);
    if (soundOn && sounds.length) manager.playSequence(sounds);
  });

  // Fin de chrono : le serveur vérifie l'échéance sur sa propre horloge
  const onExpire = useCallback(() => {
    if (!sessionId || ticking.current) return;
    ticking.current = true;
    const attempt = (n: number) => {
      rpc('host_tick', { p_sid: sessionId }).catch(() => undefined).finally(() => {
        if (n > 0) window.setTimeout(() => attempt(n - 1), 700); else ticking.current = false;
      });
    };
    attempt(3);
  }, [sessionId]);

  // filet de sécurité si l'écran n'a pas déclenché la fin de chrono
  useEffect(() => {
    if (!state?.deadline || !['question', 'selection_question'].includes(state.phase) || state.paused) return;
    const id = window.setInterval(() => {
      if (serverNow() > new Date(state.deadline!).getTime() + 500) onExpire();
    }, 1000);
    return () => window.clearInterval(id);
  }, [state?.deadline, state?.phase, state?.paused, onExpire]);

  // Raccourcis clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'h' || e.key === 'H') setPanelOpen((x) => !x);
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
      if (e.key === 'ArrowRight' && mode !== 'screen') {
        (document.querySelector('.panel .btn-primary.btn-block') as HTMLButtonElement | null)?.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  if (!state) return <div className="center-page"><div className="spinner" /><p>Chargement de la partie…</p></div>;

  const unlock = async () => { await manager.unlock(); setUnlocked(true); };
  const showPanel = mode === 'controls' || (mode === 'both' && panelOpen);

  return (
    <div className={`host host-${mode} ${showPanel ? 'with-panel' : ''}`}>
      {mode !== 'controls' && <BigScreen state={state} onExpire={onExpire} lastEvent={lastEvent} />}

      {mode !== 'screen' && (
        <aside className={`panel-wrap ${showPanel ? 'open' : 'closed'}`}>
          <div className="panel-top">
            <Link to="/app/sessions" className="btn btn-sm btn-ghost">← Parties</Link>
            {mode === 'both' && <button className="btn btn-sm btn-ghost" onClick={() => setPanelOpen(false)} title="Masquer (H)">Masquer ⟩</button>}
            <a className="btn btn-sm btn-ghost" href={`/host/${sessionId}?mode=screen`} target="_blank" rel="noreferrer">Écran de projection ↗</a>
            <button className="btn btn-sm btn-ghost" onClick={toggleFullscreen}>Plein écran</button>
            <span className={`conn ${connected ? 'on' : 'off'}`} title={connected ? 'Temps réel connecté' : 'Reconnexion…'} />
          </div>
          <ControlPanel state={state} hv={hv} sounds={manager} soundOn={soundOn} setSoundOn={setSoundOn} bgOn={bgOn} setBgOn={setBgOn} toast={push} refresh={refresh} />
        </aside>
      )}
      {mode === 'both' && !panelOpen && (
        <button className="panel-handle" onClick={() => setPanelOpen(true)} title="Commandes (H)">⟨</button>
      )}

      {soundOn && count > 0 && !unlocked && (
        <button className="sound-unlock" onClick={unlock}>🔊 Activer le son</button>
      )}
      <Toasts items={items} />
    </div>
  );
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => undefined);
}
