#!/usr/bin/env node
/**
 * Test de charge : simule N joueurs (75 par défaut) qui rejoignent une partie, écoutent le temps réel
 * et répondent au hasard. Mesure la latence entre la mise à jour serveur et la réception.
 *
 * Usage :
 *   VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... node scripts/load-test.mjs CODE [N]
 * Puis pilotez la partie depuis le pupitre ; Ctrl+C affiche le bilan.
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync, existsSync } from 'node:fs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const URL = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_ANON_KEY;
const [code, nArg] = process.argv.slice(2);
const N = Number(nArg || 75);
if (!URL || !KEY || !code) {
  console.error('Usage : VITE_SUPABASE_URL=… VITE_SUPABASE_ANON_KEY=… node scripts/load-test.mjs CODE [N]');
  process.exit(1);
}

const latencies = [];
let errors = 0;
let answers = 0;

async function offsetOf(sb) {
  const t0 = Date.now();
  const { data } = await sb.rpc('server_now');
  const t1 = Date.now();
  return new Date(data).getTime() - (t0 + (t1 - t0) / 2);
}

async function bot(i) {
  const sb = createClient(URL, KEY, { auth: { persistSession: false } });
  const { data: me, error } = await sb.rpc('join_session', { p_code: code, p_pseudo: `bot-${String(i).padStart(3, '0')}` });
  if (error) { errors++; console.error(`bot ${i}: ${error.message}`); return; }
  const off = await offsetOf(sb);
  let lastTurn = null;
  sb.channel(`s-${me.session_id}-${i}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'session_public', filter: `session_id=eq.${me.session_id}` },
      async (payload) => {
        const st = payload.new?.state;
        if (!st) return;
        latencies.push(Date.now() + off - new Date(st.updated_at).getTime());
        const key = `${st.turn_id}-${st.question?.prompt}`;
        if (['question', 'selection_question'].includes(st.phase) && key !== lastTurn) {
          lastTurn = key;
          await new Promise((r) => setTimeout(r, 300 + Math.random() * 4000));
          const n = st.question?.choices?.length || 3;
          const { error } = await sb.rpc('submit_answer', { p_token: me.token, p_choice: Math.floor(Math.random() * n) });
          if (error && !/éliminé|closes|écoulé/.test(error.message)) { errors++; console.error(`bot ${i}: ${error.message}`); }
          else if (!error) answers++;
        }
      })
    .subscribe();
}

console.log(`Connexion de ${N} joueurs simulés à la partie ${code}…`);
await Promise.all(Array.from({ length: N }, (_, i) => bot(i + 1)));
console.log('Joueurs connectés. Pilotez la partie depuis le pupitre. Ctrl+C pour le bilan.');

const report = () => {
  const s = [...latencies].sort((a, b) => a - b);
  const p = (q) => s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
  console.log(`\nMessages reçus : ${s.length} · réponses envoyées : ${answers} · erreurs : ${errors}`);
  console.log(`Latence (ms) — médiane ${p(0.5)} · p95 ${p(0.95)} · max ${s[s.length - 1] ?? 0}`);
};
setInterval(report, 15000);
process.on('SIGINT', () => { report(); process.exit(0); });
