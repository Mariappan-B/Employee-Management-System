import { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, UserRound, X } from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatDateTime, initials, statusClass } from '../utils/format';

const emptyPassword = { currentPassword: '', newPassword: '', confirmPassword: '' };

export default function Profile() {
  const { refresh } = useAuth();
  const [profile, setProfile] = useState(null);
  const [name, setName] = useState('');
  const [passwords, setPasswords] = useState(emptyPassword);
  const [loading, setLoading] = useState(true);
  const [savingName, setSavingName] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/profile')
      .then(response => {
        if (cancelled) return;
        const data = unwrap(response);
        setProfile(data);
        setName(data.user?.name || '');
      })
      .catch(err => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load your profile.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveName(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSavingName(true);
    try {
      const response = await api.patch('/profile', { name: name.trim() });
      const updated = unwrap(response).user;
      setProfile(current => ({ ...current, user: { ...current.user, ...updated } }));
      await refresh().catch(() => {});
      setNotice(unwrap(response).message || 'Profile updated successfully.');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update your profile.'));
    } finally {
      setSavingName(false);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    if (passwords.newPassword !== passwords.confirmPassword) {
      setError('The new password and confirmation do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      const response = await api.post('/profile/password', {
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword
      });
      setPasswords(emptyPassword);
      setNotice(unwrap(response).message || 'Password changed successfully.');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not change your password.'));
    } finally {
      setSavingPassword(false);
    }
  }

  if (loading) return <div className="loading-card">Loading your profile…</div>;
  if (!profile) return <div className="notice notice-error">{error || 'Could not load your profile.'}</div>;

  const { user, employee, permissions } = profile;

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ACCOUNT</span>
          <h1>My profile</h1>
          <p>Manage your display name and password. Role and status are controlled by an administrator.</p>
        </div>
        <span className={`role-badge ${user.role === 'ADMIN' ? 'admin' : 'user'}`}>{user.role}</span>
      </div>

      {notice && (
        <div className="notice notice-success">
          {notice}
          <button onClick={() => setNotice('')} aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}
      {error && (
        <div className="notice notice-error">
          {error}
          <button onClick={() => setError('')} aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}

      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-heading">
            <div><span className="eyebrow">IDENTITY</span><h2>Account details</h2></div>
            <UserRound size={19} className="subtle-icon" />
          </div>

          <div className="profile-summary-head profile-summary-head--plain">
            <div className="avatar avatar-soft">{initials(user)}</div>
            <div>
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </div>
            <span className={`status-pill ${statusClass(user.status)}`}>{user.status}</span>
          </div>

          <dl className="detail-grid">
            <div><dt>Role</dt><dd>{user.role}</dd></div>
            <div><dt>Account created</dt><dd>{formatDate(user.createdAt)}</dd></div>
            <div><dt>Last sign-in</dt><dd>{formatDateTime(user.lastLoginAt)}</dd></div>
          </dl>

          <form className="stacked-form" onSubmit={saveName}>
            <label>
              Display name
              <input value={name} onChange={event => setName(event.target.value)} minLength="2" maxLength="100" required />
            </label>
            <p className="field-hint">Email addresses can only be changed by an administrator.</p>
            <div className="form-actions">
              <button className="button button-primary" disabled={savingName}>
                {savingName ? 'Saving…' : 'Save name'}
              </button>
            </div>
          </form>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div><span className="eyebrow">SECURITY</span><h2>Change password</h2></div>
            <KeyRound size={19} className="subtle-icon" />
          </div>
          <form className="stacked-form" onSubmit={changePassword}>
            <label>
              Current password
              <input
                type="password"
                autoComplete="current-password"
                value={passwords.currentPassword}
                onChange={event => setPasswords({ ...passwords, currentPassword: event.target.value })}
                required
              />
            </label>
            <label>
              New password
              <input
                type="password"
                autoComplete="new-password"
                value={passwords.newPassword}
                onChange={event => setPasswords({ ...passwords, newPassword: event.target.value })}
                minLength="10"
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                autoComplete="new-password"
                value={passwords.confirmPassword}
                onChange={event => setPasswords({ ...passwords, confirmPassword: event.target.value })}
                minLength="10"
                required
              />
            </label>
            <p className="field-hint">At least 10 characters with uppercase, lowercase, number and symbol. Changing your password signs out other devices.</p>
            <div className="form-actions">
              <button className="button button-primary" disabled={savingPassword}>
                {savingPassword ? 'Updating…' : 'Update password'}
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="eyebrow">EMPLOYMENT</span><h2>Linked employee record</h2></div>
          <ShieldCheck size={19} className="subtle-icon" />
        </div>
        {employee ? (
          <dl className="detail-grid detail-grid--wide">
            <div><dt>Name</dt><dd>{employee.first_name} {employee.last_name}</dd></div>
            <div><dt>Job title</dt><dd>{employee.job_title}</dd></div>
            <div><dt>Department</dt><dd>{employee.department_name || 'Unassigned'}</dd></div>
            <div><dt>Work email</dt><dd>{employee.email}</dd></div>
            <div><dt>Status</dt><dd><span className={`status-pill ${statusClass(employee.status)}`}>{employee.status}</span></dd></div>
            <div><dt>Hire date</dt><dd>{formatDate(employee.hire_date)}</dd></div>
          </dl>
        ) : (
          <p className="empty-state">No employee record is linked to your account. An administrator can link one from the employee record.</p>
        )}
        <p className="field-hint">
          Directory access: {permissions.canReadAllEmployees ? 'all records (read-only)' : 'your linked record only'}.
        </p>
      </section>
    </div>
  );
}
