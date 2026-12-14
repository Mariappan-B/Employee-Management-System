import { useEffect, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { getErrorMessage } from '../api/client';

export default function ResetPasswordModal({ open, user, onClose, onReset }) {
  const [form, setForm] = useState({ newPassword: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ newPassword: '', confirmPassword: '' });
      setError('');
    }
  }, [open]);

  if (!open || !user) return null;

  async function submit(event) {
    event.preventDefault();
    setError('');

    if (form.newPassword !== form.confirmPassword) {
      setError('The new password and confirmation do not match.');
      return;
    }

    setSaving(true);
    try {
      await onReset(form.newPassword);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Could not reset the password.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section className="modal-card modal-card--compact">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">ADMIN ACTION</span>
            <h2>Reset password</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X /></button>
        </div>

        <p className="muted">
          Set a new password for <strong>{user.name}</strong> ({user.email}). Their active sessions will be signed out.
        </p>

        <form onSubmit={submit}>
          <div className="stacked-form">
            <label>
              New password
              <input
                type="password"
                value={form.newPassword}
                onChange={event => setForm({ ...form, newPassword: event.target.value })}
                minLength="10"
                autoComplete="new-password"
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                value={form.confirmPassword}
                onChange={event => setForm({ ...form, confirmPassword: event.target.value })}
                minLength="10"
                autoComplete="new-password"
                required
              />
            </label>
            <p className="field-hint">At least 10 characters with uppercase, lowercase, number and symbol.</p>
          </div>

          {error && <div className="form-error">{error}</div>}

          <div className="modal-actions">
            <button type="button" className="button button-light" onClick={onClose}>Cancel</button>
            <button className="button button-primary" disabled={saving}>
              <KeyRound size={16} /> {saving ? 'Resetting…' : 'Reset password'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
