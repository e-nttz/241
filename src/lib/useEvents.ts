import { useEffect, useMemo, useRef, useState } from 'react';
import { publicUrl, rpc, supabase } from './supabase';
import { SoundManager } from './sounds';
import type { GameEvent, PublicState } from './types';

/** Appelle `onEvent` à chaque nouvel événement (ignore celui déjà présent au chargement de la page). */
export function useNewEvents(state: PublicState | null, onEvent: (e: GameEvent, s: PublicState) => void) {
  const last = useRef<number | null>(null);
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    if (!state) return;
    const seq = state.event?.seq ?? 0;
    if (last.current === null) { last.current = seq; return; }
    if (seq > last.current && state.event) {
      last.current = seq;
      cb.current(state.event, state);
    }
  }, [state?.event?.seq, state]);
}

/**
 * Coupe les sons en cours dès que la partie change d'étape (phase, tour ou manche) ou se met en pause.
 * À appeler AVANT useNewEvents : les effets s'exécutent dans l'ordre, donc les sons de la nouvelle
 * étape démarrent juste après la coupure.
 */
export function useStopSoundsOnStep(state: PublicState | null, manager: SoundManager) {
  const step = state ? `${state.round_no}|${state.turn_id}|${state.phase}` : null;
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (step === null) return;
    if (last.current !== null && last.current !== step) manager.stop();
    last.current = step;
  }, [step, manager]);
  useEffect(() => {
    if (state?.paused) manager.stop();
  }, [state?.paused, manager]);
}

/** Charge les sons : tous ceux de l'animateur (pupitre) ou seulement ceux marqués « joueurs ». */
export function useSoundManager(sessionId: string | null | undefined, mode: 'host' | 'player') {
  const manager = useMemo(() => new SoundManager(), []);
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    (async () => {
      try {
        let list: { event: string; path: string }[] = [];
        if (mode === 'host') {
          const { data } = await supabase.from('sounds').select('event, path');
          list = (data as any[]) || [];
        } else {
          list = (await rpc<{ event: string; path: string }[]>('player_sounds', { p_session: sessionId })) || [];
        }
        if (cancelled) return;
        manager.load(list.map((s) => ({ event: s.event, url: publicUrl('sounds', s.path) })));
        setCount(list.length);
      } catch {
        /* pas de son : on continue sans */
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; manager.stop(); };
  }, [sessionId, mode, manager]);

  return { manager, ready, count };
}
