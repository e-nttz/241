import { Navigate, Route, Routes } from 'react-router-dom';
import { supabaseConfigured } from './lib/supabase';
import { AuthProvider, RequireAuth } from './lib/auth';
import Home from './pages/Home';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import ForgotPassword from './pages/auth/ForgotPassword';
import UpdatePassword from './pages/auth/UpdatePassword';
import DashboardLayout from './pages/dashboard/DashboardLayout';
import Games from './pages/dashboard/Games';
import GameEditor from './pages/dashboard/GameEditor';
import Sounds from './pages/dashboard/Sounds';
import Sessions from './pages/dashboard/Sessions';
import NewSession from './pages/dashboard/NewSession';
import HostPage from './pages/host/HostPage';
import JoinPage from './pages/play/JoinPage';
import PlayPage from './pages/play/PlayPage';
import HackerPage from './pages/hacker/HackerPage';

export default function App() {
  if (!supabaseConfigured) {
    return (
      <div className="center-page">
        <div className="card">
          <h1>Configuration manquante</h1>
          <p>Définissez <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code> (voir README).</p>
        </div>
      </div>
    );
  }
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/join/:code" element={<JoinPage />} />
        <Route path="/play/:code" element={<PlayPage />} />
        <Route path="/hacker" element={<HackerPage />} />
        <Route path="/hacker/:code" element={<HackerPage />} />

        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/update-password" element={<UpdatePassword />} />

        <Route path="/app" element={<RequireAuth><DashboardLayout /></RequireAuth>}>
          <Route index element={<Navigate to="games" replace />} />
          <Route path="games" element={<Games />} />
          <Route path="games/:gameId" element={<GameEditor />} />
          <Route path="sounds" element={<Sounds />} />
          <Route path="sessions" element={<Sessions />} />
          <Route path="sessions/new" element={<NewSession />} />
        </Route>
        <Route path="/host/:sessionId" element={<RequireAuth><HostPage /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
