import { rpc } from './supabase';
import { downloadCsv, downloadXlsx } from './spreadsheet';

/**
 * Export des résultats : manches (candidat, cagnotte, survivants, gain),
 * joueurs (statistiques), réponses détaillées (temps de réponse) et journal des événements.
 * CSV : un fichier par feuille.
 */
export async function exportSession(sessionId: string, format: 'csv' | 'xlsx', onlyRound?: number) {
  const data = await rpc<any>('host_export', { p_sid: sessionId });
  const base = `resultats-${data.session.code}${onlyRound ? `-manche${onlyRound}` : ''}`;
  const filterRound = (rows: any[]) => (onlyRound ? rows.filter((r) => r.manche === onlyRound) : rows);

  const rounds = filterRound(data.rounds);
  const answers = filterRound(data.answers).map((a: any) => ({ ...a, temps_s: a.temps_ms != null ? (a.temps_ms / 1000).toFixed(3) : '' }));
  const players = data.players;
  const events = filterRound(data.events).map((e: any) => ({ ...e, date: new Date(e.date).toLocaleString('fr-BE') }));

  const sheets = [
    { name: 'Manches', rows: rounds, headers: ['manche', 'candidat', 'cagnotte', 'survivants', 'gain'] },
    { name: 'Joueurs', rows: players, headers: ['joueur', 'statut', 'bonnes_reponses', 'eliminations', 'temps_moyen_ms', 'fois_candidat'] },
    { name: 'Réponses', rows: answers, headers: ['manche', 'etape', 'niveau', 'joueur', 'role', 'question', 'reponse', 'correcte', 'elimine', 'temps_s'] },
    { name: 'Journal', rows: events, headers: ['date', 'manche', 'tour', 'type', 'acteur', 'detail', 'annule'] },
  ];
  if (format === 'xlsx') {
    downloadXlsx(sheets, `${base}.xlsx`);
  } else {
    for (const s of sheets) downloadCsv(s.rows, `${base}-${s.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')}.csv`, s.headers);
  }
}
