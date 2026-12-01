import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Décalage (ms) entre l'horloge du serveur et celle de l'appareil. */
let offset = 0;
let synced = false;

export function serverNow(): number {
  return Date.now() + offset;
}

/** Mesure le décalage via un aller-retour RPC (on retient la mesure au plus faible temps de trajet). */
export async function syncClock(samples = 3): Promise<void> {
  let best: { rtt: number; off: number } | null = null;
  for (let i = 0; i < samples; i++) {
    const t0 = Date.now();
    const { data, error } = await supabase.rpc('server_now');
    const t1 = Date.now();
    if (error || !data) continue;
    const srv = new Date(data as string).getTime();
    const rtt = t1 - t0;
    const off = srv - (t0 + rtt / 2);
    if (!best || rtt < best.rtt) best = { rtt, off };
  }
  if (best) {
    offset = best.off;
    synced = true;
  }
}

export function isClockSynced() {
  return synced;
}

/** Secondes restantes avant l'échéance (calculées sur l'heure serveur), rafraîchies 10×/s. */
export function useRemaining(deadline: string | null | undefined, paused: boolean, pausedAt?: string | null) {
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    if (!deadline) return;
    const id = window.setInterval(() => setNow(serverNow()), 100);
    return () => window.clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  const ref = paused && pausedAt ? new Date(pausedAt).getTime() : now;
  return Math.max(0, (new Date(deadline).getTime() - ref) / 1000);
}
