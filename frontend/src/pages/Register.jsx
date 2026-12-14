import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, LockKeyhole, Mail, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api, { getErrorMessage, unwrap } from '../api/client';

const DEFAULT_POLICY = {
  minLength: 10,
  requirements: [
    'At least 10 characters',
    'Upper and lowercase letters',
    'At least one number and symbol',
    'Not a commonly used password'
  ]
};

export default function Register() {
  const { register, user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [policy, setPolicy] = useState(DEFAULT_POLICY);
  const [registrationEnabled, setRegistrationEnabled] = useState(true);
  const [configLoading, setConfigLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/auth/config')
      .then(response => {
        if (cancelled) return;
        const config = unwrap(response);
        setRegistrationEnabled(config.registrationEnabled !== false);
        if (config.passwordPolicy) setPolicy(config.passwordPolicy);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setConfigLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (user) return <Navigate to="/" replace />;

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await register({ name: form.name.trim(), email: form.email.trim(), password: form.password });
      navigate('/', { replace: true });
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to create account.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-visual">
        <div className="auth-brand"><div className="brand-mark"><Building2 /></div><strong>PeopleDesk</strong></div>
        <div className="visual-copy">
          <span className="eyebrow">A BETTER WAY TO WORK</span>
          <h1>Bring your<br />people together.</h1>
          <p>One simple workspace for your employee records and team overview.</p>
        </div>
        <div className="visual-footer">EMPLOYEE MANAGEMENT · MADE SIMPLE</div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <span className="eyebrow">GET STARTED</span>
          <h2>Create your account</h2>
          <p className="muted">Standard accounts are created with read-only access to the employee directory.</p>

          {!configLoading && !registrationEnabled ? (
            <div className="panel auth-panel">
              <div className="empty-icon"><ShieldCheck size={22} /></div>
              <h3>Registration is closed</h3>
              <p className="empty-state">An administrator has disabled public sign-ups. Please contact your administrator for access.</p>
              <Link className="button button-primary auth-submit" to="/login">Back to sign in</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="auth-form">
              <label>
                Full name
                <div className="input-icon">
                  <UserRound size={18} />
                  <input
                    placeholder="Your name"
                    autoComplete="name"
                    value={form.name}
                    onChange={event => setForm({ ...form, name: event.target.value })}
                    required
                    minLength="2"
                    maxLength="100"
                  />
                </div>
              </label>
              <label>
                Email address
                <div className="input-icon">
                  <Mail size={18} />
                  <input
                    type="email"
                    placeholder="you@company.com"
                    autoComplete="email"
                    value={form.email}
                    onChange={event => setForm({ ...form, email: event.target.value })}
                    required
                  />
                </div>
              </label>
              <label>
                Password
                <div className="input-icon">
                  <LockKeyhole size={18} />
                  <input
                    type="password"
                    placeholder={`At least ${policy.minLength || 10} characters`}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={event => setForm({ ...form, password: event.target.value })}
                    required
                    minLength={policy.minLength || 10}
                  />
                </div>
              </label>
              <ul className="password-hints">
                {(policy.requirements || DEFAULT_POLICY.requirements).slice(0, 4).map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              {error && <div className="form-error">{error}</div>}
              <button className="button button-primary auth-submit" disabled={busy || configLoading}>
                {busy ? 'Creating account…' : 'Create account'} <ArrowRight size={17} />
              </button>
            </form>
          )}

          <p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
