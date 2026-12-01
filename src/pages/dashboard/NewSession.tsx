import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { rpc, supabase } from '../../lib/supabase';
import { DEFAULT_SETTINGS, defaultPoints } from '../../lib/constants';
import type { Settings } from '../../lib/types';
import { ErrorMsg } from '../../components/ui';

const STORAGE_KEY = 'quiz.lastSettings';

export interface StockReport {
  ok: boolean; issues: string[]; warnings: string[]; selection: number;
  levels: { level: number; available: number; needed: number; themes: number; themes_missing: string | null }[];
}

export function StockTable({ report }: { report: StockReport | null }) {
  if (!report) return null;
  return (
    <div className="stock">
      <div className={`alert ${report.ok ? 'alert-ok' : 'alert-error'}`}>
        {report.ok ? 'Stock suffisant pour mener toutes les manches.' : 'Stock insuffisant : le lancement sera bloqué.'}
      </div>
      {report.issues.map((i) => <div key={i} className="alert alert-error small">{i}</div>)}
      {report.warnings.map((w) => <div key={w} className="alert alert-warn small">{w}</div>)}
      <table className="table table-compact">
        <thead><tr><th>Niveau</th><th>Disponibles</th><th>Nécessaires</th><th>Thématiques</th><th>Thématiques sans question</th></tr></thead>
        <tbody>
          {report.levels.map((l) => (
            <tr key={l.level} className={l.available < l.needed ? 'row-bad' : ''}>
              <td>{l.level}</td><td>{l.available}</td><td>{l.needed}</td><td>{l.themes}</td><td className="muted">{l.themes_missing || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">Questions de sélection du champion : {report.selection}</p>
    </div>
  );
}

function loadSaved(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (s && typeof s === 'object') return { ...DEFAULT_SETTINGS, ...s };
  } catch { /* ignore */ }
  return DEFAULT_SETTINGS;
}

export default function NewSession() {
  const [games, setGames] = useState<{ id: string; name: string }[]>([]);
  const [gameId, setGameId] = useState('');
  const [name, setName] = useState('');
  const [s, setS] = useState<Settings>(loadSaved);
  const [report, setReport] = useState<StockReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  useEffect(() => {
    supabase.from('games').select('id, name').order('name').then(({ data }: any) => {
      setGames(data || []);
      if (data?.length) setGameId(data[0].id);
    });
  }, []);

  // ajuste la grille de points au nombre de tours
  useEffect(() => {
    if (s.points.length !== s.turns) {
      const base = defaultPoints(s.turns);
      setS((x) => ({ ...x, points: base.map((v, i) => x.points[i] ?? v) }));
    }
  }, [s.turns]);

  useEffect(() => {
    if (!gameId) return;
    const t = window.setTimeout(() => {
      rpc<StockReport>('stock_check', { p_game: gameId, p_settings: s }).then(setReport).catch((e) => setError(e.message));
    }, 300);
    return () => window.clearTimeout(t);
  }, [gameId, s]);

  const num = (k: keyof Settings, min = 1, max = 999) => (
    <input className="input" type="number" min={min} max={max} value={s[k] as number}
      onChange={(e) => setS({ ...s, [k]: Math.max(min, Math.min(max, Number(e.target.value) || min)) })} />
  );

  const create = async () => {
    setBusy(true); setError(null);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      const id = await rpc<string>('host_create_session', { p_game: gameId, p_settings: s, p_name: name || null });
      nav(`/host/${id}`);
    } catch (e: any) { setError(e.message); setBusy(false); }
  };

  return (
    <div>
      <h1>Nouvelle partie</h1>
      <div className="card form">
        <div className="grid-2">
          <label>Jeu (banque de questions)
            <select className="input" value={gameId} onChange={(e) => setGameId(e.target.value)}>
              {games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
          <label>Nom de la partie (facultatif)<input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Formation du 3 décembre" /></label>
        </div>
        <div className="grid-4">
          <label>Nombre de manches{num('rounds', 1, 20)}</label>
          <label>Tours par manche{num('turns', 1, 30)}</label>
          <label>Thématiques proposées par tour{num('themes_per_turn', 1, 6)}</label>
          <label>Bonnes réponses d'affilée pour l'immunité{num('immunity_streak', 1, 30)}</label>
          <label>Chrono sélection du champion (s){num('selection_time', 3, 300)}</label>
          <label>Chrono des questions (s){num('question_time', 3, 300)}</label>
        </div>

        <fieldset className="fieldset">
          <legend>Points gagnés par niveau</legend>
          <div className="points-grid">
            {s.points.map((p, i) => (
              <label key={i}>Tour {i + 1}
                <input className="input" type="number" min={0} value={p}
                  onChange={(e) => { const pts = [...s.points]; pts[i] = Math.max(0, Number(e.target.value) || 0); setS({ ...s, points: pts }); }} />
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid-2">
          <fieldset className="fieldset">
            <legend>Bonus du candidat (utilisations par manche)</legend>
            <div className="grid-3">
              {([['change', 'Changer de question'], ['see', 'Voir les questions'], ['remove', 'Retirer une mauvaise réponse']] as const).map(([k, l]) => (
                <label key={k}>{l}<input className="input" type="number" min={0} max={20} value={s.cand_bonus[k]}
                  onChange={(e) => setS({ ...s, cand_bonus: { ...s.cand_bonus, [k]: Math.max(0, Number(e.target.value) || 0) } })} /></label>
              ))}
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>Bonus du public (par joueur et par manche)</legend>
            <div className="grid-2">
              {([['remove', 'Retirer une mauvaise proposition'], ['dist', 'Voir les réponses les plus choisies']] as const).map(([k, l]) => (
                <label key={k}>{l}<input className="input" type="number" min={0} max={20} value={s.public_bonus[k]}
                  onChange={(e) => setS({ ...s, public_bonus: { ...s.public_bonus, [k]: Math.max(0, Number(e.target.value) || 0) } })} /></label>
              ))}
            </div>
          </fieldset>
        </div>
        <p className="muted small">Les sons se règlent dans l'onglet « Sons ». Le nombre de joueurs n'est pas limité.</p>
      </div>

      <h2>Contrôle de stock</h2>
      <StockTable report={report} />
      <ErrorMsg error={error} />
      <div className="row-end">
        <button className="btn btn-primary btn-lg" disabled={!gameId || busy} onClick={create}>Créer la partie et ouvrir le pupitre</button>
      </div>
    </div>
  );
}
