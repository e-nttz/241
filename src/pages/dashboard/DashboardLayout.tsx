import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../lib/auth';

export default function DashboardLayout() {
  const { user, signOut } = useAuth();
  return (
    <div className="dash">
      <header className="dash-head">
        <NavLink to="/app" className="logo-small"><span>1</span> contre tous</NavLink>
        <nav>
          <NavLink to="/app/games">Jeux &amp; questions</NavLink>
          <NavLink to="/app/sounds">Sons</NavLink>
          <NavLink to="/app/sessions">Parties</NavLink>
        </nav>
        <div className="dash-user">
          <span className="muted">{user?.email}</span>
          <button className="btn btn-ghost btn-sm" onClick={signOut}>Déconnexion</button>
        </div>
      </header>
      <main className="dash-main"><Outlet /></main>
    </div>
  );
}
