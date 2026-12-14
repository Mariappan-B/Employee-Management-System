import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Building2, LockKeyhole, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getErrorMessage } from '../api/client';

export default function Login() {
  const { login, user, clearSessionNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const sessionExpired = Boolean(location.state?.sessionExpired);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const signedIn = await login({ email: form.email.trim(), password: form.password });
      clearSessionNotice();
      const fallback = signedIn?.role === 'ADMIN' ? '/admin/users' : '/';
      navigate(location.state?.from || fallback, { replace: true });
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to sign in.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-visual">
        <div className="auth-brand"><div className="brand-mark"><Building2 /></div><strong>PeopleDesk</strong></div>
        <div className="visual-copy">
          <span className="eyebrow">PEOPLE FIRST. WORK SMARTER.</span>
          <h1>Great teams<br />start with clarity.</h1>
          <p>A calmer way to organize your people, teams and work.</p>
        </div>
        <div className="visual-footer">EMPLOYEE MANAGEMENT · MADE SIMPLE</div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <span className="eyebrow">WELCOME BACK</span>
          <h2>Sign in to your workspace</h2>
          <p className="muted">Enter your details to access your employee dashboard.</p>

          {sessionExpired && (
            <div className="notice notice-info auth-notice">
              <span><AlertTriangle size={15} /> Your session ended. Please sign in again.</span>
            </div>
          )}

          <form onSubmit={submit} className="auth-form">
            <label>
              Email address
              <div className="input-icon">
                <Mail size={18} />
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="you@company.com"
                  value={form.email}
                  onChange={event => setForm({ ...form, email: event.target.value })}
                  required
                />
              </div>
            </label>
            <label>
              <span className="label-row"><span>Password</span><Link className="inline-link" to="/forgot-password">Forgot password?</Link></span>
              <div className="input-icon">
                <LockKeyhole size={18} />
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={form.password}
                  onChange={event => setForm({ ...form, password: event.target.value })}
                  required
                />
              </div>
            </label>
            {error && <div className="form-error">{error}</div>}
            <button className="button button-primary auth-submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} />
            </button>
          </form>
          <p className="auth-switch">New to PeopleDesk? <Link to="/register">Create an account</Link></p>
        </div>
      </div>
    </div>
  );
}
