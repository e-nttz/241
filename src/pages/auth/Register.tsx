import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { appBaseUrl, supabase } from '../../lib/supabase';
import { ErrorMsg } from '../../components/ui';
import { AuthShell } from './Login';

export default function Register() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères.');
    if (password !== password2) return setError('Les mots de passe ne correspondent pas.');
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${appBaseUrl()}/app` } });
    setBusy(false);
    if (error) return setError(error.message);
    if (data.session) nav('/app', { replace: true });
    else setInfo('Compte créé. Consultez votre boîte e-mail pour confirmer votre adresse, puis connectez-vous.');
  };

  return (
    <AuthShell title="Créer un compte animateur">
      {info ? <div className="alert alert-ok">{info}</div> : (
        <form onSubmit={submit} className="form">
          <label>E-mail<input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
          <label>Mot de passe<input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
          <label>Confirmer le mot de passe<input className="input" type="password" required value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" /></label>
          <ErrorMsg error={error} />
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Création…' : 'Créer le compte'}</button>
        </form>
      )}
      <div className="auth-links"><Link to="/login">Déjà un compte ? Se connecter</Link></div>
    </AuthShell>
  );
}
