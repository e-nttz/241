import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import type { PublicState } from './types';

/**
 * Abonnement temps réel à l'état public d'une partie (table session_public).
 * - Supabase Realtime (postgres_changes) pour la diffusion instantanée ;
 * - relecture complète à la (re)connexion, au retour au premier plan, et en filet de sécurité toutes les 5 s.
 */
export function useSessionState(sessionId: string | null | undefined) {
  const [state, setState] = useState<PublicState | null>(null);
  const [connected, setConnected] = useState(false);
  const lastUpdate = useRef<string>('');

  useEffect(() => {
    if (!sessionId) return;
    let alive = true;

    const apply = (s: PublicState | null) => {
      if (!alive || !s) return;
      // ignore les états plus anciens que celui déjà affiché
      if (lastUpdate.current && s.updated_at && s.updated_at < lastUpdate.current) return;
      lastUpdate.current = s.updated_at;
      setState(s);
    };

    const fetchState = async () => {
      const { data } = await supabase.from('session_public').select('state').eq('session_id', sessionId).maybeSingle();
      if (data) apply(data.state as PublicState);
    };

    fetchState();
    const channel = supabase
      .channel(`session-${sessionId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'session_public', filter: `session_id=eq.${sessionId}` },
        (payload: any) => apply(payload.new?.state as PublicState))
      .subscribe((status: string) => {
        setConnected(status === 'SUBSCRIBED');
        if (status === 'SUBSCRIBED') fetchState();
      });

    const poll = window.setInterval(fetchState, 5000);
    const onVis = () => { if (document.visibilityState === 'visible') fetchState(); };
    const onOnline = () => fetchState();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);

    return () => {
      alive = false;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
      supabase.removeChannel(channel);
    };
  }, [sessionId]);

  return { state, connected };
}
