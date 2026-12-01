import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { publicUrl, supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import type { Question, Theme } from '../../lib/types';
import { ErrorMsg, Modal, QuestionMedia } from '../../components/ui';
import {
  QUESTION_HEADERS, downloadCsv, downloadQuestionTemplate, downloadXlsx, guessMediaType, norm, parseQuestions,
  readTable, type ParsedQuestion,
} from '../../lib/spreadsheet';

const MAX_LEVEL = 30;

export default function GameEditor() {
  const { gameId } = useParams();
  const [gameName, setGameName] = useState('');
  const [themes, setThemes] = useState<Theme[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filterTheme, setFilterTheme] = useState('');
  const [filterLevel, setFilterLevel] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<Question> | null>(null);
  const [importing, setImporting] = useState(false);
  const [newTheme, setNewTheme] = useState('');

  const load = async () => {
    const [g, t, q] = await Promise.all([
      supabase.from('games').select('name').eq('id', gameId).single(),
      supabase.from('themes').select('*').eq('game_id', gameId).order('name'),
      supabase.from('questions').select('*').eq('game_id', gameId).order('level').order('created_at'),
    ]);
    if (g.error) return setError(g.error.message);
    setGameName((g.data as any).name);
    setThemes((t.data as Theme[]) || []);
    setQuestions((q.data as Question[]) || []);
  };
  useEffect(() => { load(); }, [gameId]);

  const themeName = (id: string) => themes.find((t) => t.id === id)?.name || '?';
  const filtered = useMemo(() => questions.filter((q) =>
    (!filterTheme || q.theme_id === filterTheme) &&
    (!filterLevel || (filterLevel === 'sel' ? q.is_selection : q.level === Number(filterLevel))) &&
    (!search || norm(q.prompt).includes(norm(search)))), [questions, filterTheme, filterLevel, search]);

  const levelCounts = useMemo(() => {
    const m = new Map<number, { n: number; themes: Set<string> }>();
    for (const q of questions) {
      if (q.is_selection) continue;
      const e = m.get(q.level) || { n: 0, themes: new Set<string>() };
      e.n++; e.themes.add(q.theme_id); m.set(q.level, e);
    }
    return Array.from(m.entries()).sort((a, b) => a[0] - b[0]);
  }, [questions]);

  /* Thématiques */
  const addTheme = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTheme.trim()) return;
    const { error } = await supabase.from('themes').insert({ game_id: gameId, name: newTheme.trim() });
    if (error) setError(error.code === '23505' ? 'Cette thématique existe déjà.' : error.message); else { setNewTheme(''); load(); }
  };
  const renameTheme = async (t: Theme) => {
    const n = prompt('Nouveau nom de la thématique', t.name);
    if (!n?.trim()) return;
    const { error } = await supabase.from('themes').update({ name: n.trim() }).eq('id', t.id);
    if (error) setError(error.message); else load();
  };
  const deleteTheme = async (t: Theme) => {
    const n = questions.filter((q) => q.theme_id === t.id).length;
    if (!confirm(`Supprimer la thématique « ${t.name} »${n ? ` et ses ${n} question(s)` : ''} ?`)) return;
    const { error } = await supabase.from('themes').delete().eq('id', t.id);
    if (error) setError(error.message); else load();
  };

  const deleteQuestion = async (q: Question) => {
    if (!confirm('Supprimer cette question ?')) return;
    const { error } = await supabase.from('questions').delete().eq('id', q.id);
    if (error) setError(error.message.includes('foreign key') ? 'Question utilisée dans une partie.' : error.message); else load();
  };

  const exportQuestions = (format: 'csv' | 'xlsx') => {
    const rows = questions.map((q) => ({
      'thématique': themeName(q.theme_id), 'niveau': q.level, 'énoncé': q.prompt,
      'proposition 1': q.choice1, 'proposition 2': q.choice2, 'proposition 3': q.choice3,
      'numéro de la bonne réponse': q.correct + 1, '4e proposition': q.extra_choice || '',
      'lien média': q.media_url || '', 'sélection du champion': q.is_selection ? 'oui' : 'non',
    }));
    const base = `questions-${gameName.replace(/[^\w-]+/g, '_')}`;
    if (format === 'csv') downloadCsv(rows, `${base}.csv`, QUESTION_HEADERS);
    else downloadXlsx([{ name: 'Questions', rows, headers: QUESTION_HEADERS }], `${base}.xlsx`);
  };

  return (
    <div>
      <div className="breadcrumb"><Link to="/app/games">Jeux</Link> / <strong>{gameName}</strong></div>
      <h1>{gameName}</h1>
      <ErrorMsg error={error} />

      <div className="level-bar card">
        <strong>Stock par niveau (hors sélection) :</strong>
        {levelCounts.length === 0 && <span className="muted"> aucune question</span>}
        {levelCounts.map(([lvl, e]) => (
          <span key={lvl} className="chip">Niv. {lvl} : {e.n} q. / {e.themes.size} thém.</span>
        ))}
        <span className="chip chip-violet">Sélection : {questions.filter((q) => q.is_selection).length}</span>
      </div>

      <div className="editor-grid">
        <aside className="card">
          <h3>Thématiques</h3>
          <form className="row" onSubmit={addTheme}>
            <input className="input" placeholder="Nouvelle thématique" value={newTheme} onChange={(e) => setNewTheme(e.target.value)} />
            <button className="btn btn-sm btn-primary">+</button>
          </form>
          <ul className="theme-list">
            {themes.map((t) => (
              <li key={t.id} className={filterTheme === t.id ? 'active' : ''}>
                <button className="link" onClick={() => setFilterTheme(filterTheme === t.id ? '' : t.id)}>
                  {t.name} <span className="muted">({questions.filter((q) => q.theme_id === t.id).length})</span>
                </button>
                <span>
                  <button className="btn-icon" title="Renommer" onClick={() => renameTheme(t)}>✎</button>
                  <button className="btn-icon" title="Supprimer" onClick={() => deleteTheme(t)}>🗑</button>
                </span>
              </li>
            ))}
          </ul>
        </aside>

        <section>
          <div className="toolbar">
            <button className="btn btn-primary" onClick={() => setEditing({ level: 1, correct: 0, is_selection: false, theme_id: filterTheme || themes[0]?.id })}
              disabled={themes.length === 0} title={themes.length === 0 ? 'Créez d\'abord une thématique' : ''}>+ Nouvelle question</button>
            <button className="btn" onClick={() => setImporting(true)}>Importer CSV / Excel</button>
            <div className="dropdown">
              <button className="btn btn-ghost">Modèle ▾</button>
              <div className="dropdown-menu">
                <button onClick={() => downloadQuestionTemplate('xlsx')}>Modèle Excel</button>
                <button onClick={() => downloadQuestionTemplate('csv')}>Modèle CSV</button>
              </div>
            </div>
            <div className="dropdown">
              <button className="btn btn-ghost">Exporter ▾</button>
              <div className="dropdown-menu">
                <button onClick={() => exportQuestions('xlsx')}>Excel</button>
                <button onClick={() => exportQuestions('csv')}>CSV</button>
              </div>
            </div>
          </div>
          <div className="toolbar">
            <input className="input" placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="input" value={filterTheme} onChange={(e) => setFilterTheme(e.target.value)}>
              <option value="">Toutes thématiques</option>
              {themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select className="input" value={filterLevel} onChange={(e) => setFilterLevel(e.target.value)}>
              <option value="">Tous niveaux</option>
              <option value="sel">Sélection du champion</option>
              {Array.from(new Set(questions.map((q) => q.level))).sort((a, b) => a - b).map((l) => <option key={l} value={l}>Niveau {l}</option>)}
            </select>
            <span className="muted">{filtered.length} question(s)</span>
          </div>

          <table className="table">
            <thead><tr><th>Niv.</th><th>Thématique</th><th>Énoncé</th><th>Bonne réponse</th><th /></tr></thead>
            <tbody>
              {filtered.map((q) => (
                <tr key={q.id}>
                  <td>{q.level}</td>
                  <td>{themeName(q.theme_id)}</td>
                  <td>
                    {q.prompt}
                    {q.is_selection && <span className="chip chip-violet">sélection</span>}
                    {q.media_type && <span className="chip">{q.media_type === 'image' ? '🖼' : q.media_type === 'audio' ? '🔊' : '🎬'}</span>}
                  </td>
                  <td>{[q.choice1, q.choice2, q.choice3][q.correct]}</td>
                  <td className="actions">
                    <button className="btn btn-sm" onClick={() => setEditing(q)}>Modifier</button>
                    <button className="btn btn-sm btn-danger" onClick={() => deleteQuestion(q)}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {editing && <QuestionForm gameId={gameId!} themes={themes} initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {importing && <ImportDialog gameId={gameId!} themes={themes} onClose={() => setImporting(false)} onDone={() => { setImporting(false); load(); }} />}
    </div>
  );
}

/* ================================================================== */
function QuestionForm({ gameId, themes, initial, onClose, onSaved }:
  { gameId: string; themes: Theme[]; initial: Partial<Question>; onClose: () => void; onSaved: () => void }) {
  const { user } = useAuth();
  const [q, setQ] = useState<Partial<Question>>({ ...initial });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Question, v: any) => setQ((x) => ({ ...x, [k]: v }));

  const upload = async (file: File) => {
    if (file.size > 50 * 1024 * 1024) return setError('Fichier trop volumineux (50 Mo max).');
    const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
    const path = `${user!.id}/${gameId}/${crypto.randomUUID()}.${ext}`;
    setBusy(true);
    const { error } = await supabase.storage.from('media').upload(path, file, { contentType: file.type });
    setBusy(false);
    if (error) return setError(error.message);
    const url = publicUrl('media', path);
    setQ((x) => ({ ...x, media_url: url, media_type: file.type.startsWith('image') ? 'image' : file.type.startsWith('audio') ? 'audio' : 'video' }));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!q.prompt?.trim() || !q.choice1?.trim() || !q.choice2?.trim() || !q.choice3?.trim()) return setError('Énoncé et 3 propositions obligatoires.');
    if (!q.theme_id) return setError('Choisissez une thématique.');
    const correctText = [q.choice1, q.choice2, q.choice3][q.correct ?? 0];
    if (q.extra_choice && norm(q.extra_choice) === norm(correctText || '')) return setError('La 4e proposition doit être fausse.');
    const row = {
      game_id: gameId, theme_id: q.theme_id, level: Number(q.level) || 1, prompt: q.prompt.trim(),
      choice1: q.choice1.trim(), choice2: q.choice2.trim(), choice3: q.choice3.trim(), correct: q.correct ?? 0,
      extra_choice: q.extra_choice?.trim() || null, media_url: q.media_url?.trim() || null,
      media_type: q.media_url?.trim() ? (q.media_type || guessMediaType(q.media_url) || 'image') : null,
      is_selection: !!q.is_selection,
    };
    setBusy(true);
    const res = q.id ? await supabase.from('questions').update(row).eq('id', q.id) : await supabase.from('questions').insert(row);
    setBusy(false);
    if (res.error) setError(res.error.message); else onSaved();
  };

  return (
    <Modal title={q.id ? 'Modifier la question' : 'Nouvelle question'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid-3">
          <label>Thématique
            <select className="input" value={q.theme_id || ''} onChange={(e) => set('theme_id', e.target.value)}>
              {themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <label>Niveau de difficulté
            <input className="input" type="number" min={1} max={MAX_LEVEL} value={q.level ?? 1} onChange={(e) => set('level', Number(e.target.value))} />
          </label>
          <label className="check"><input type="checkbox" checked={!!q.is_selection} onChange={(e) => set('is_selection', e.target.checked)} /> Question de sélection du champion</label>
        </div>
        <label>Énoncé<textarea className="input" rows={2} value={q.prompt || ''} onChange={(e) => set('prompt', e.target.value)} /></label>
        {[1, 2, 3].map((n) => (
          <div key={n} className="choice-row">
            <label className="radio"><input type="radio" name="correct" checked={(q.correct ?? 0) === n - 1} onChange={() => set('correct', n - 1)} /> bonne</label>
            <input className="input" placeholder={`Proposition ${n}`} value={(q as any)[`choice${n}`] || ''} onChange={(e) => set(`choice${n}` as keyof Question, e.target.value)} />
          </div>
        ))}
        <label>4ᵉ proposition (fausse, optionnelle — utilisée par le malus du Hacker)
          <input className="input" value={q.extra_choice || ''} onChange={(e) => set('extra_choice', e.target.value)} />
        </label>
        <fieldset className="fieldset">
          <legend>Média (optionnel)</legend>
          <div className="grid-3">
            <select className="input" value={q.media_type || ''} onChange={(e) => set('media_type', e.target.value || null)}>
              <option value="">Aucun / auto</option><option value="image">Image</option><option value="audio">Audio</option><option value="video">Vidéo</option>
            </select>
            <input className="input" placeholder="Lien (https://…)" value={q.media_url || ''} onChange={(e) => set('media_url', e.target.value)} />
            <input className="input" type="file" accept="image/*,audio/*,video/*" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </div>
          {q.media_url && <div className="media-preview"><QuestionMedia q={{ media_type: q.media_type || guessMediaType(q.media_url), media_url: q.media_url }} />
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setQ((x) => ({ ...x, media_url: null, media_type: null }))}>Retirer le média</button></div>}
        </fieldset>
        <ErrorMsg error={error} />
        <div className="row-end">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? '…' : 'Enregistrer'}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ================================================================== */
function ImportDialog({ gameId, themes, onClose, onDone }: { gameId: string; themes: Theme[]; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<ParsedQuestion[] | null>(null);
  const [errors, setErrors] = useState<{ line: number; message: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const onFile = async (file: File) => {
    setError(null); setDone(null);
    try {
      const table = await readTable(file);
      const r = parseQuestions(table, MAX_LEVEL);
      setRows(r.rows); setErrors(r.errors);
    } catch (e: any) { setError(`Lecture impossible : ${e.message}`); }
  };

  const existing = new Map(themes.map((t) => [norm(t.name), t.id]));
  const newThemes = rows ? Array.from(new Set(rows.map((r) => r.theme).filter((t) => !existing.has(norm(t))))) : [];

  const doImport = async () => {
    if (!rows?.length) return;
    setBusy(true); setError(null);
    try {
      const map = new Map(existing);
      const toCreate = Array.from(new Map(newThemes.map((n) => [norm(n), n])).values());
      if (toCreate.length) {
        const { data, error } = await supabase.from('themes').insert(toCreate.map((name) => ({ game_id: gameId, name }))).select();
        if (error) throw error;
        (data as Theme[]).forEach((t) => map.set(norm(t.name), t.id));
      }
      const payload = rows.map((r) => ({
        game_id: gameId, theme_id: map.get(norm(r.theme)), level: r.level, prompt: r.prompt,
        choice1: r.c1, choice2: r.c2, choice3: r.c3, correct: r.correct, extra_choice: r.extra,
        media_url: r.media_url, media_type: r.media_type, is_selection: r.is_selection,
      }));
      for (let i = 0; i < payload.length; i += 500) {
        const { error } = await supabase.from('questions').insert(payload.slice(i, i + 500));
        if (error) throw error;
      }
      setDone(`${payload.length} question(s) importée(s), ${toCreate.length} thématique(s) créée(s).`);
      setRows(null);
    } catch (e: any) { setError(e.message); }
    setBusy(false);
  };

  return (
    <Modal title="Importer des questions (CSV ou Excel)" onClose={done ? onDone : onClose} wide>
      <p className="muted">Colonnes attendues : {QUESTION_HEADERS.join(' · ')}. Les deux dernières sont optionnelles.
        Le numéro de bonne réponse vaut 1, 2 ou 3. Les thématiques absentes seront créées.</p>
      <input className="input" type="file" accept=".csv,.xlsx,.xls,.txt" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      <ErrorMsg error={error} />
      {done && <div className="alert alert-ok">{done} <button className="btn btn-sm" onClick={onDone}>Fermer</button></div>}
      {rows && (
        <>
          <div className="import-summary">
            <span className="chip chip-green">{rows.length} ligne(s) valide(s)</span>
            <span className={`chip ${errors.length ? 'chip-red' : ''}`}>{errors.length} ligne(s) en erreur</span>
            {newThemes.length > 0 && <span className="chip chip-violet">Nouvelles thématiques : {newThemes.join(', ')}</span>}
          </div>
          {errors.length > 0 && (
            <div className="import-errors">
              <strong>Rapport d'erreurs (ces lignes seront ignorées) :</strong>
              <ul>{errors.map((e) => <li key={e.line}>Ligne {e.line} : {e.message}</li>)}</ul>
            </div>
          )}
          {rows.length > 0 && (
            <>
              <h4>Aperçu {rows.length > 30 ? '(30 premières lignes)' : ''}</h4>
              <div className="table-scroll">
                <table className="table table-compact">
                  <thead><tr><th>Ligne</th><th>Thématique</th><th>Niv.</th><th>Énoncé</th><th>Bonne réponse</th><th>4ᵉ</th><th>Média</th><th>Sél.</th></tr></thead>
                  <tbody>{rows.slice(0, 30).map((r) => (
                    <tr key={r.line}><td>{r.line}</td><td>{r.theme}</td><td>{r.level}</td><td>{r.prompt}</td>
                      <td>{[r.c1, r.c2, r.c3][r.correct]}</td><td>{r.extra || ''}</td><td>{r.media_type || ''}</td><td>{r.is_selection ? 'oui' : ''}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              <div className="row-end">
                <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
                <button className="btn btn-primary" disabled={busy} onClick={doImport}>{busy ? 'Import…' : `Valider l'import de ${rows.length} question(s)`}</button>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
