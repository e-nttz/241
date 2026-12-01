import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && key);

export const supabase = createClient(url || 'http://localhost:54321', key || 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true },
  realtime: { params: { eventsPerSecond: 20 } },
});

/** Appel RPC avec message d'erreur lisible (les exceptions SQL sont rédigées en français). */
export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(cleanError(error.message));
  return data as T;
}

export function cleanError(msg: string): string {
  return (msg || 'Erreur inconnue').replace(/^.*?ERROR:\s*/, '').replace(/\s*CONTEXT:.*$/s, '');
}

export function publicUrl(bucket: string, path: string): string {
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

export function appBaseUrl(): string {
  const env = import.meta.env.VITE_PUBLIC_URL as string | undefined;
  return (env && env.replace(/\/$/, '')) || window.location.origin;
}
