import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { rpc } from '../../lib/supabase';
import { ErrorMsg } from '../../components/ui';

export const playerKey = (code: string) => `quiz.player.${code.toUpperCase()}`;

export interface StoredPlayer { token: string; session_id: string; pseudo: string; code: string; }

export function loadPlayer(code: string): StoredPlayer | null {
  try { return JSON.parse(localStorage.getItem(playerKey(code)) || 'null'); } catch { return null; }
}

export default function JoinPage() {
  const { code: codeParam } = useParams();
  const [code, setCode] = useState((codeParam || '').toUpperCase());
  const [pseudo, setPseudo] = useState(() => localStorage.getItem('quiz.lastPseudo') || '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  // Reconnexion : un identifiant existe déjà pour cette partie
  useEffect(() => {
    if (codeParam && loadPlayer(codeParam)) nav(`/play/${codeParam.toUpperCase()}`, { replace: true });
  }, [codeParam, nav]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const c = code.trim().toUpperCase();
    if (loadPlayer(c)) return nav(`/play/${c}`);
    setBusy(true);
    try {
      const r = await rpc<StoredPlayer>('join_session', { p_code: c, p_pseudo: pseudo });
      localStorage.setItem(playerKey(r.code), JSON.stringify(r));
      localStorage.setItem('quiz.lastPseudo', r.pseudo);
      nav(`/play/${r.code}?new=1`);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="center-page hero">
      <Link to="/" className="logo-big small"><span>1</span> contre tous</Link>
      <form className="card join-card" onSubmit={submit}>
        <h2>Rejoindre la partie</h2>
        <label>Code de la partie
          <input className="input input-code" value={code} maxLength={8} required autoCapitalize="characters" autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </label>
        <label>Votre pseudo
          <input className="input input-lg" value={pseudo} maxLength={20} required autoComplete="nickname"
            onChange={(e) => setPseudo(e.target.value)} placeholder="ex. Camille" />
        </label>
        <ErrorMsg error={error} />
        <button className="btn btn-primary btn-lg" disabled={busy || !code || !pseudo.trim()}>{busy ? 'Connexion…' : 'Jouer !'}</button>
        <p className="muted small">Aucune donnée personnelle n'est collectée : un pseudo suffit.</p>
      </form>
    </div>
  );
}
