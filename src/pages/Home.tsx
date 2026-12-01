import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

export default function Home() {
  const [code, setCode] = useState('');
  const nav = useNavigate();
  return (
    <div className="center-page hero">
      <div className="logo-big"><span>1</span> contre tous</div>
      <form className="card join-card" onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/join/${code.trim().toUpperCase()}`); }}>
        <h2>Rejoindre une partie</h2>
        <input className="input input-code" placeholder="CODE" value={code} maxLength={8}
          onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" />
        <button className="btn btn-primary btn-lg" type="submit" disabled={!code.trim()}>Continuer</button>
      </form>
      <div className="home-links">
        <Link to="/app">Espace animateur</Link>
        <span>·</span>
        <Link to="/hacker">Accès Hacker</Link>
      </div>
    </div>
  );
}
