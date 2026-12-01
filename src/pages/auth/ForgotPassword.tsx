import { useState } from 'react';
import { Link } from 'react-router-dom';
import { appBaseUrl, supabase } from '../../lib/supabase';
import { ErrorMsg } from '../../components/ui';
import { AuthShell } from './Login';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${appBaseUrl()}/update-password` });
    if (error) setError(error.message); else setSent(true);
  };
  return (
    <AuthShell title="Mot de passe oublié">
      {sent ? <div className="alert alert-ok">Si un compte existe pour {email}, un lien de réinitialisation vient d'être envoyé.</div> : (
        <form className="form" onSubmit={submit}>
          <label>E-mail<input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <ErrorMsg error={error} />
          <button className="btn btn-primary">Envoyer le lien</button>
        </form>
      )}
      <div className="auth-links"><Link to="/login">Retour à la connexion</Link></div>
    </AuthShell>
  );
}
