import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Building2, LockKeyhole, ShieldCheck } from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../api/client';

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';
  const [form, setForm] = useState({ newPassword: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    if (form.newPassword !== form.confirmPassword) {
      setError('The new password and confirmation do not match.');
      return;
    }

    setBusy(true);
    try {
      const response = await api.post('/auth/reset-password', {
        token,
        newPassword: form.newPassword
      });
      setNotice(unwrap(response).message || 'Your password has been reset. Please sign in.');
      setTimeout(() => navigate('/login', { replace: true }), 1200);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not reset your password.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-visual">
        <div className="auth-brand"><div className="brand-mark"><Building2 /></div><strong>PeopleDesk</strong></div>
        <div className="visual-copy">
          <span className="eyebrow">SECURE RESET</span>
          <h1>Choose a new<br />password.</h1>
          <p>Reset links are single-use and expire automatically. All other sessions will be signed out.</p>
        </div>
        <div className="visual-footer">EMPLOYEE MANAGEMENT · MADE SIMPLE</div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <span className="eyebrow">RESET PASSWORD</span>
          <h2>Set a new password</h2>
          <p className="muted">Use at least 10 characters with upper and lowercase letters, a number and a symbol.</p>

          {!token ? (
            <div className="panel auth-panel">
              <div className="empty-icon"><ShieldCheck size={22} /></div>
              <h3>Reset link missing</h3>
              <p className="empty-state">This page needs a valid reset token. Request a new link to continue.</p>
              <Link className="button button-primary auth-submit" to="/forgot-password">Request a reset link</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="auth-form">
              <label>
                New password
                <div className="input-icon">
                  <LockKeyhole size={18} />
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder="At least 10 characters"
                    value={form.newPassword}
                    onChange={event => setForm({ ...form, newPassword: event.target.value })}
                    minLength="10"
                    required
                  />
                </div>
              </label>
              <label>
                Confirm new password
                <div className="input-icon">
                  <LockKeyhole size={18} />
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder="Repeat the new password"
                    value={form.confirmPassword}
                    onChange={event => setForm({ ...form, confirmPassword: event.target.value })}
                    minLength="10"
                    required
                  />
                </div>
              </label>
              {notice && <div className="notice notice-success">{notice}</div>}
              {error && <div className="form-error">{error}</div>}
              <button className="button button-primary auth-submit" disabled={busy}>
                {busy ? 'Resetting…' : 'Reset password'} <ArrowRight size={17} />
              </button>
            </form>
          )}

          <p className="auth-switch"><Link to="/login"><ArrowLeft size={12} /> Back to sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
