import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { rpc, supabase } from '../../lib/supabase';
import { ErrorMsg } from '../../components/ui';

interface GameRow { id: string; name: string; created_at: string; questions: { count: number }[]; themes: { count: number }[]; }

export default function Games() {
  const [games, setGames] = useState<GameRow[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const { data, error } = await supabase.from('games').select('id, name, created_at, questions(count), themes(count)').order('created_at', { ascending: false });
    if (error) setError(error.message); else setGames(data as any);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const { error } = await supabase.from('games').insert({ name: name.trim() });
    if (error) setError(error.message); else { setName(''); load(); }
  };
  const rename = async (g: GameRow) => {
    const n = prompt('Nouveau nom du jeu', g.name);
    if (!n?.trim()) return;
    const { error } = await supabase.from('games').update({ name: n.trim() }).eq('id', g.id);
    if (error) setError(error.message); else load();
  };
  const duplicate = async (g: GameRow) => {
    try { await rpc('duplicate_game', { p_game: g.id, p_name: `${g.name} (copie)` }); load(); }
    catch (e: any) { setError(e.message); }
  };
  const remove = async (g: GameRow) => {
    if (!confirm(`Supprimer le jeu « ${g.name} » et toutes ses questions ?`)) return;
    const { error } = await supabase.from('games').delete().eq('id', g.id);
    if (error) setError(error.message.includes('foreign key') ? 'Ce jeu est utilisé par des parties : supprimez-les d\'abord.' : error.message);
    else load();
  };

  return (
    <div>
      <h1>Jeux de questions</h1>
      <form className="row card" onSubmit={create}>
        <input className="input" placeholder="Nom du nouveau jeu" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn btn-primary">Créer</button>
      </form>
      <ErrorMsg error={error} />
      {loading ? <div className="spinner" /> : games.length === 0 ? <p className="muted">Aucun jeu pour l'instant.</p> : (
        <table className="table">
          <thead><tr><th>Nom</th><th>Thématiques</th><th>Questions</th><th>Créé le</th><th /></tr></thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.id}>
                <td><Link to={`/app/games/${g.id}`}><strong>{g.name}</strong></Link></td>
                <td>{g.themes?.[0]?.count ?? 0}</td>
                <td>{g.questions?.[0]?.count ?? 0}</td>
                <td>{new Date(g.created_at).toLocaleDateString('fr-BE')}</td>
                <td className="actions">
                  <Link className="btn btn-sm" to={`/app/games/${g.id}`}>Ouvrir</Link>
                  <button className="btn btn-sm btn-ghost" onClick={() => rename(g)}>Renommer</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => duplicate(g)}>Dupliquer</button>
                  <button className="btn btn-sm btn-danger" onClick={() => remove(g)}>Supprimer</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
