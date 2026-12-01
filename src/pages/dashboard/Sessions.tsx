import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { PHASE_LABELS } from '../../lib/constants';
import { exportSession } from '../../lib/exportSession';
import { ErrorMsg } from '../../components/ui';

interface Row { id: string; name: string | null; code: string; status: string; phase: string; created_at: string; round_no: number; games: { name: string } | null; }

export default function Sessions() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    const { data, error } = await supabase.from('sessions')
      .select('id, name, code, status, phase, created_at, round_no, games(name)').order('created_at', { ascending: false });
    if (error) setError(error.message); else setRows(data as any);
  };
  useEffect(() => { load(); }, []);

  const remove = async (r: Row) => {
    if (!confirm('Supprimer cette partie et son historique ?')) return;
    const { error } = await supabase.from('sessions').delete().eq('id', r.id);
    if (error) setError(error.message); else load();
  };

  return (
    <div>
      <div className="row-between">
        <h1>Parties</h1>
        <Link className="btn btn-primary" to="/app/sessions/new">+ Nouvelle partie</Link>
      </div>
      <ErrorMsg error={error} />
      <table className="table">
        <thead><tr><th>Date</th><th>Nom</th><th>Jeu</th><th>Code</th><th>État</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.created_at).toLocaleString('fr-BE', { dateStyle: 'short', timeStyle: 'short' })}</td>
              <td>{r.name || '—'}</td>
              <td>{r.games?.name}</td>
              <td><code>{r.code}</code></td>
              <td><span className={`chip ${r.status === 'running' ? 'chip-green' : r.status === 'finished' ? '' : 'chip-violet'}`}>
                {r.status === 'running' ? `En cours — ${PHASE_LABELS[r.phase] || r.phase}` : r.status === 'finished' ? 'Terminée' : "Salle d'attente"}</span></td>
              <td className="actions">
                {r.status !== 'finished' && <Link className="btn btn-sm btn-primary" to={`/host/${r.id}`}>{r.status === 'lobby' ? 'Ouvrir' : 'Reprendre'}</Link>}
                {r.status !== 'lobby' && <>
                  <button className="btn btn-sm" onClick={() => exportSession(r.id, 'xlsx').catch((e) => setError(e.message))}>Excel</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => exportSession(r.id, 'csv').catch((e) => setError(e.message))}>CSV</button>
                </>}
                <button className="btn btn-sm btn-danger" onClick={() => remove(r)}>✕</button>
              </td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">Aucune partie.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
