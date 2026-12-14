import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { getErrorMessage } from '../api/client';

const empty = { name: '', email: '', password: '', role: 'USER', status: 'ACTIVE' };

export default function UserFormModal({ open, user, onClose, onSave }) {
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const isEdit = Boolean(user);

  useEffect(() => {
    if (!open) return;
    setForm(
      user
        ? { name: user.name || '', email: user.email || '', password: '', role: user.role, status: user.status }
        : empty
    );
    setError('');
  }, [open, user]);

  if (!open) return null;

  function update(event) {
    setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSave(
        isEdit
          ? { name: form.name.trim(), email: form.email.trim() }
          : {
              name: form.name.trim(),
              email: form.email.trim(),
              password: form.password,
              role: form.role,
              status: form.status
            }
      );
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Could not save the user account.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section className="modal-card">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">{isEdit ? 'UPDATE ACCOUNT' : 'NEW ACCOUNT'}</span>
            <h2>{isEdit ? 'Edit user account' : 'Create user account'}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X /></button>
        </div>

        <form onSubmit={submit}>
          <div className="form-grid">
            <label>Full name<input name="name" value={form.name} onChange={update} required minLength="2" maxLength="100" /></label>
            <label>Email address<input type="email" name="email" value={form.email} onChange={update} required maxLength="190" /></label>

            {!isEdit && (
              <>
                <label className="full-field">
                  Initial password
                  <input
                    type="password"
                    name="password"
                    value={form.password}
                    onChange={update}
                    minLength="10"
                    autoComplete="new-password"
                    required
                  />
                </label>
                <label>Role<select name="role" value={form.role} onChange={update}><option value="USER">USER</option><option value="ADMIN">ADMIN</option></select></label>
                <label>Status<select name="status" value={form.status} onChange={update}><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option><option value="LOCKED">LOCKED</option></select></label>
              </>
            )}
          </div>

          {isEdit && (
            <p className="field-hint">
              Role and account status are changed from the user list. Use “Reset password” to set a new password.
            </p>
          )}

          {error && <div className="form-error">{error}</div>}

          <div className="modal-actions">
            <button type="button" className="button button-light" onClick={onClose}>Cancel</button>
            <button className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Create account'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
