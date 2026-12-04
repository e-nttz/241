import { useEffect, useRef, useState } from 'react';
import { publicUrl, supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { SOUND_EVENTS } from '../../lib/constants';
import type { SoundRow } from '../../lib/types';
import { ErrorMsg } from '../../components/ui';

const MAX = 10 * 1024 * 1024;

function isMp3(f: File) {
  return f.type === 'audio/mpeg' || f.type === 'audio/mp3' || f.name.toLowerCase().endsWith('.mp3');
}

export default function Sounds() {
  const { user } = useAuth();
  const [sounds, setSounds] = useState<SoundRow[]>([]);
  const [onPlayers, setOnPlayers] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const load = async () => {
    const [s, st] = await Promise.all([
      supabase.from('sounds').select('*').order('created_at'),
      supabase.from('sound_settings').select('*'),
    ]);
    setSounds((s.data as SoundRow[]) || []);
    setOnPlayers(Object.fromEntries(((st.data as any[]) || []).map((r) => [r.event, r.play_on_players])));
  };
  useEffect(() => { load(); }, []);

  const uploadFile = async (event: string, file: File, replace?: SoundRow) => {
    if (!isMp3(file)) return setError(`« ${file.name} » : format MP3 uniquement.`);
    if (file.size > MAX) return setError(`« ${file.name} » : 10 Mo maximum.`);
    const path = `${user!.id}/${event}/${crypto.randomUUID()}.mp3`;
    const { error } = await supabase.storage.from('sounds').upload(path, file, { contentType: 'audio/mpeg' });
    if (error) throw error;
    if (replace) {
      await supabase.storage.from('sounds').remove([replace.path]);
      const r = await supabase.from('sounds').update({ path, name: file.name }).eq('id', replace.id);
      if (r.error) throw r.error;
    } else {
      const r = await supabase.from('sounds').insert({ event, path, name: file.name });
      if (r.error) throw r.error;
    }
  };

  const onUpload = async (event: string, files: FileList | null, replace?: SoundRow) => {
    if (!files?.length) return;
    setError(null); setBusy(event);
    try { for (const f of Array.from(files)) await uploadFile(event, f, replace); }
    catch (e: any) { setError(e.message); }
    setBusy(null); load();
  };

  const remove = async (s: SoundRow) => {
    if (!confirm(`Supprimer « ${s.name} » ?`)) return;
    await supabase.storage.from('sounds').remove([s.path]);
    await supabase.from('sounds').delete().eq('id', s.id);
    load();
  };

  const play = (s: SoundRow) => {
    audio.current?.pause();
    audio.current = new Audio(publicUrl('sounds', s.path));
    audio.current.play();
  };

  const togglePlayers = async (event: string, v: boolean) => {
    setOnPlayers((x) => ({ ...x, [event]: v }));
    const { error } = await supabase.from('sound_settings').upsert({ owner: user!.id, event, play_on_players: v });
    if (error) setError(error.message);
  };

  return (
    <div>
      <h1>Sons</h1>
      <p className="muted">MP3 uniquement, 10 Mo maximum par fichier. Vous pouvez ajouter plusieurs sons par événement :
        l'application en joue un au hasard. Les sons sont joués sur le grand écran ; cochez la case pour les jouer aussi
        sur les écrans des joueurs. Les sons « Bonne réponse », « Mauvaise réponse », « Élimination » et « Repêchage »
        sont joués uniquement sur l'écran du joueur concerné. Tout son en cours est coupé au passage à l'étape suivante.</p>
      <ErrorMsg error={error} />
      <div className="sound-grid">
        {SOUND_EVENTS.map((ev) => {
          const list = sounds.filter((s) => s.event === ev.key);
          return (
            <div key={ev.key} className="card sound-card">
              <div className="sound-head">
                <h3>{ev.label}</h3>
                {ev.personal
                  ? <span className="chip chip-violet small" title="Jamais sur le grand écran">uniquement chez le joueur concerné</span>
                  : <label className="check small"><input type="checkbox" checked={!!onPlayers[ev.key]} onChange={(e) => togglePlayers(ev.key, e.target.checked)} /> jouer aussi chez les joueurs</label>}
              </div>
              {ev.background && <p className="muted small">Jouée en boucle, à volume réduit, dès qu'aucun autre son ne joue. Elle s'interrompt automatiquement pendant les autres sons.</p>}
              {list.length === 0 && <p className="muted small">Aucun son.</p>}
              <ul className="sound-list">
                {list.map((s) => (
                  <li key={s.id}>
                    <button className="btn-icon" title="Écouter" onClick={() => play(s)}>▶</button>
                    <span className="sound-name">{s.name}</span>
                    <label className="btn btn-sm btn-ghost" title="Remplacer">↺
                      <input hidden type="file" accept=".mp3,audio/mpeg" onChange={(e) => onUpload(ev.key, e.target.files, s)} />
                    </label>
                    <button className="btn-icon" title="Supprimer" onClick={() => remove(s)}>🗑</button>
                  </li>
                ))}
              </ul>
              <label className="btn btn-sm">{busy === ev.key ? 'Envoi…' : '+ Ajouter des MP3'}
                <input hidden type="file" multiple accept=".mp3,audio/mpeg" onChange={(e) => onUpload(ev.key, e.target.files)} />
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}
