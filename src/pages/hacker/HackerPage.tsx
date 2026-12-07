import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { rpc } from '../../lib/supabase';
import { useSessionState } from '../../lib/useSessionState';
import { useNewEvents } from '../../lib/useEvents';
import { eventFx } from '../../lib/eventFx';
import { LETTERS, PHASE_LABELS } from '../../lib/constants';
import { ErrorMsg, FlashOverlay, StatusBanner, Toasts, useFlash, useToasts } from '../../components/ui';

const KEY = 'quiz.hacker';

export default function HackerPage() {
  const { code: codeParam } = useParams();
  const [creds, setCreds] = useState<{ code: string; hcode: string } | null>(() => {
    try {
      const c = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      return c && (!codeParam || c.code === codeParam.toUpperCase()) ? c : null;
    } catch { return null; }
  });
  if (!creds) return <HackerLogin initialCode={codeParam || ''} onOk={(c) => { sessionStorage.setItem(KEY, JSON.stringify(c)); setCreds(c); }} />;
  return <HackerConsole creds={creds} onLogout={() => { sessionStorage.removeItem(KEY); setCreds(null); }} />;
}

function HackerLogin({ initialCode, onOk }: { initialCode: string; onOk: (c: { code: string; hcode: string }) => void }) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [hcode, setHcode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await rpc('hacker_view', { p_code: code, p_hacker: hcode });
      onOk({ code: code.toUpperCase(), hcode: hcode.toUpperCase() });
    } catch (err: any) { setError(err.message); }
  };
  return (
    <div className="center-page hero hacker-bg">
      <Link to="/" className="logo-big small"><span>1</span> contre tous</Link>
      <form className="card join-card" onSubmit={submit}>
        <h2>🕶 Accès Hacker</h2>
        <label>Code de la partie<input className="input input-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required /></label>
        <label>Code Hacker<input className="input input-code" value={hcode} onChange={(e) => setHcode(e.target.value.toUpperCase())} required /></label>
        <ErrorMsg error={error} />
        <button className="btn btn-yellow btn-lg">Entrer</button>
      </form>
    </div>
  );
}

function HackerConsole({ creds, onLogout }: { creds: { code: string; hcode: string }; onLogout: () => void }) {
  const [hv, setHv] = useState<any>(null);
  const [extra, setExtra] = useState('');
  const { state, connected } = useSessionState(hv?.session_id);
  const { flash, banner, show, setBanner, close } = useFlash();
  const [traps, setTraps] = useState<Record<number, string>>({});
  const { items, push } = useToasts();
  const nav = useNavigate();

  const refresh = useCallback(() => {
    rpc('hacker_view', { p_code: creds.code, p_hacker: creds.hcode }).then(setHv).catch((e) => {
      if (/invalide/i.test(e.message)) onLogout();
    });
  }, [creds.code, creds.hcode]);
  useEffect(() => { refresh(); }, [state?.updated_at, refresh]);
  useEffect(() => { const id = window.setInterval(refresh, 2000); return () => window.clearInterval(id); }, [refresh]);
  useEffect(() => { setExtra(hv?.current?.extra_choice || ''); }, [hv?.current?.prompt]);
  // propositions pré-remplies avec la 4e proposition enregistrée de chaque question du tour
  const optionsKey = (hv?.options || []).map((o: any) => o.prompt).join('|');
  useEffect(() => {
    setTraps(Object.fromEntries((hv?.options || []).map((o: any) => [o.idx, o.extra_choice || ''])));
  }, [optionsKey]);

  useNewEvents(state, (e, s) => {
    const fx = eventFx(e, s, null);
    if (!fx) return;
    if (fx.full) show(fx.color, fx.title, fx.text, fx.blink); else setBanner({ color: fx.color, text: fx.title });
  });

  const act = async (action: string, arg: Record<string, unknown> = {}) => {
    try {
      await rpc('hacker_action', { p_code: creds.code, p_hacker: creds.hcode, p_action: action, p_arg: arg });
      push('Malus déclenché !', 'ok');
      refresh();
    } catch (e: any) { push(e.message, 'error'); }
  };

  if (!hv || !state) return <div className="center-page hacker-bg"><div className="spinner" /></div>;
  const phase = state.phase;
  const eliminated = hv.players.filter((p: any) => p.status === 'eliminated');

  return (
    <div className="hacker">
      <header className="hacker-head">
        <strong>🕶 HACKER</strong>
        <span>{PHASE_LABELS[phase]}</span>
        <span>M{state.round_no}/{state.rounds_total}{state.turn_no ? ` · T${state.turn_no}/${state.turns_total}` : ''}</span>
        <span>💰 {state.pot}</span>
        <span>👥 {state.alive_count} en jeu</span>
        <span className={`conn ${connected ? 'on' : 'off'}`} />
        <button className="btn btn-sm btn-ghost" onClick={() => { onLogout(); nav('/hacker'); }}>Quitter</button>
      </header>
      <StatusBanner banner={banner} />

      <section className="hacker-grid">
        <div className="card">
          <h3>Malus</h3>
          <div className="malus">
            <button className="btn btn-yellow" disabled={state.status !== 'running' || hv.double_rescue} onClick={() => act('double_rescue')}>
              ⚡ Double repêchage {hv.double_rescue && '(armé)'}
            </button>
            <p className="muted small">Le prochain repêchage (mauvaise réponse du candidat) ramènera deux joueurs.</p>
            <button className="btn btn-yellow" disabled={state.status !== 'running' || eliminated.length === 0} onClick={() => act('rescue')}>🎲 Repêchage au hasard</button>
            <div className="row">
              <input className="input" placeholder="4ᵉ proposition (fausse)" value={extra} onChange={(e) => setExtra(e.target.value)} />
              <button className="btn btn-yellow" disabled={phase !== 'question' || !!hv.current?.extra_shown} onClick={() => act('extra_choice', { text: extra })}>➕ 4ᵉ proposition</button>
            </div>
            <button className="btn btn-yellow" disabled={phase !== 'theme_choice' || !(hv.options || []).some((o: any) => !o.armed_extra && o.extra_choice)}
              onClick={() => act('extra_all')}>🪤 Piéger toutes les thématiques</button>
            <p className="muted small">Ajoute à chaque thématique du tour la 4ᵉ proposition enregistrée pour sa question, avant le choix du candidat.</p>
            <p className="muted small">Pendant la question : ajoutée immédiatement. Avant le choix de la thématique : piégez une
              thématique dans « Questions du tour » ; la 4ᵉ proposition n'apparaîtra que si le candidat la choisit.</p>
            <button className="btn btn-yellow" disabled={phase !== 'theme_choice'} onClick={() => act('reroll_themes')}>🔀 Changer les questions des thématiques</button>
          </div>
        </div>

        <div className="card">
          <h3>Questions du tour</h3>
          {hv.options ? hv.options.map((o: any) => (
            <div key={o.idx} className={`hq ${state.chosen_theme === o.theme ? 'hq-chosen' : ''}`}>
              <div className="hq-theme">{o.theme}</div>
              <div className="hq-prompt">{o.prompt}</div>
              <div className="hq-answer">✔ {o.choices[o.correct]}</div>
              {o.armed_extra ? <span className="chip chip-trap">🪤 Piégée : « {o.armed_extra} »</span>
                : phase === 'theme_choice' && (
                  <div className="trap-row">
                    <input className="input" placeholder="4ᵉ proposition (fausse)" value={traps[o.idx] ?? ''}
                      onChange={(e) => setTraps({ ...traps, [o.idx]: e.target.value })} />
                    <button className="btn btn-sm btn-yellow" onClick={() => act('extra_choice', { idx: o.idx, text: traps[o.idx] ?? '' })}>🪤 Piéger</button>
                  </div>
                )}
            </div>
          )) : <p className="muted">—</p>}
          {hv.current && (
            <div className="hq hq-current">
              <div className="hq-theme">Question en cours</div>
              <div className="hq-prompt">{hv.current.prompt}</div>
              <ol type="A">{(hv.current.order || [0, 1, 2]).map((i: number) => {
                const all = [...hv.current.choices, ...(hv.current.extra_shown ? [hv.current.extra_shown] : [])];
                return <li key={i} className={i === hv.current.correct ? 'good' : ''}>{all[i]}{i === 3 && ' 🪤'}</li>;
              })}</ol>
              {phase === 'question' && <div className="muted small">Candidat : {hv.candidate_answered ? 'a répondu' : 'réfléchit…'}</div>}
            </div>
          )}
        </div>

        <div className="card hacker-players">
          <h3>Joueurs ({hv.players.length})</h3>
          <table className="table table-compact">
            <thead><tr><th>Pseudo</th><th>Statut</th><th>Score</th><th /></tr></thead>
            <tbody>
              {hv.players.map((p: any) => (
                <tr key={p.id} className={`p-${p.status}`}>
                  <td>{p.role === 'candidate' && '👑 '}{p.pseudo}{p.immunity && ' 🛡'}</td>
                  <td>{p.role === 'candidate' ? 'candidat' : p.status === 'alive' ? 'en jeu' : 'éliminé'}</td>
                  <td>{p.score}</td>
                  <td>{p.status === 'eliminated' && <button className="btn btn-sm btn-yellow" onClick={() => act('rescue', { player_id: p.id })}>Repêcher</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <FlashOverlay flash={flash} onClose={close} />
      <Toasts items={items} />
    </div>
  );
}
