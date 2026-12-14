import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Building2, Mail, MailCheck } from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../api/client';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setResetToken('');
    setBusy(true);
    try {
      const response = await api.post('/auth/forgot-password', { email: email.trim() });
      const data = unwrap(response);
      setMessage(
        response?.data?.message ||
          'If an active account exists for that email address, a password reset link has been created.'
      );
      if (data.resetToken) setResetToken(data.resetToken);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not create a password reset request.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-visual">
        <div className="auth-brand"><div className="brand-mark"><Building2 /></div><strong>PeopleDesk</strong></div>
        <div className="visual-copy">
          <span className="eyebrow">ACCOUNT RECOVERY</span>
          <h1>Back to work<br />in a moment.</h1>
          <p>Request a single-use password reset link for your work account.</p>
        </div>
        <div className="visual-footer">EMPLOYEE MANAGEMENT · MADE SIMPLE</div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <span className="eyebrow">FORGOT PASSWORD</span>
          <h2>Reset your password</h2>
          <p className="muted">Enter your account email and we'll create a reset link if the account exists.</p>

          {message && (
            <div className="notice notice-success auth-notice">
              <span><MailCheck size={15} /> {message}</span>
            </div>
          )}

          {resetToken && (
            <div className="notice notice-info auth-notice token-notice">
              <div>
                <strong>Development reset link</strong>
                <p>This link is only shown because reset-token exposure is enabled in this environment.</p>
                <Link className="button button-light" to={`/reset-password?token=${encodeURIComponent(resetToken)}`}>
                  Open reset form
                </Link>
              </div>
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
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  required
                />
              </div>
            </label>
            {error && <div className="form-error">{error}</div>}
            <button className="button button-primary auth-submit" disabled={busy}>
              {busy ? 'Creating reset link…' : 'Send reset link'} <ArrowRight size={17} />
            </button>
          </form>
          <p className="auth-switch"><Link to="/login"><ArrowLeft size={12} /> Back to sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
