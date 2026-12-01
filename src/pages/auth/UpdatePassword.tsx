import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { ErrorMsg } from '../../components/ui';
import { AuthShell } from './Login';

/** Page ouverte depuis le lien de réinitialisation (Supabase ouvre une session temporaire). */
export default function UpdatePassword() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const nav = useNavigate();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError('Au moins 8 caractères.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) setError(error.message); else nav('/app', { replace: true });
  };
  return (
    <AuthShell title="Nouveau mot de passe">
      <form className="form" onSubmit={submit}>
        <label>Nouveau mot de passe<input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
        <ErrorMsg error={error} />
        <button className="btn btn-primary">Enregistrer</button>
      </form>
    </AuthShell>
  );
}
