import { useEffect, useState } from 'react';
import { Info, Settings as SettingsIcon, ShieldCheck, UserPlus, X } from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../api/client';

export default function AdminSettings() {
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState({ registrationEnabled: true, employeeVisibility: 'own' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/settings')
      .then(response => {
        if (cancelled) return;
        const data = unwrap(response).settings;
        setSettings(data);
        setForm({
          registrationEnabled: Boolean(data.registrationEnabled),
          employeeVisibility: data.employeeVisibility || 'own'
        });
      })
      .catch(err => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load system settings.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const response = await api.put('/settings', form);
      const data = unwrap(response).settings;
      setSettings(data);
      setNotice(unwrap(response).message || 'Settings updated successfully.');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update settings.'));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="loading-card">Loading settings…</div>;

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ADMINISTRATION</span>
          <h1>System settings</h1>
          <p>Control registration and how much of the employee directory standard users can read.</p>
        </div>
        <div className="date-chip"><SettingsIcon size={14} /> System configuration</div>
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

      <form className="panel settings-panel" onSubmit={submit}>
        <section className="setting-block">
          <div className="setting-heading">
            <div className="stat-icon violet"><UserPlus size={18} /></div>
            <div>
              <h2>Public registration</h2>
              <p>Allow people to create their own USER accounts from the sign-up page.</p>
            </div>
          </div>
          <label className="switch-row">
            <input
              type="checkbox"
              checked={form.registrationEnabled}
              onChange={event => setForm({ ...form, registrationEnabled: event.target.checked })}
            />
            <span className="switch" aria-hidden="true" />
            <span>{form.registrationEnabled ? 'Registration is open' : 'Registration is closed'}</span>
          </label>
          <p className="field-hint">
            Public sign-ups can never choose a role. Administrator accounts are created here or with the bootstrap command.
          </p>
        </section>

        <section className="setting-block">
          <div className="setting-heading">
            <div className="stat-icon green"><ShieldCheck size={18} /></div>
            <div>
              <h2>Employee directory visibility</h2>
              <p>Choose which employee records a standard USER can read. Users never gain edit rights.</p>
            </div>
          </div>

          <div className="radio-cards">
            <label className={`radio-card ${form.employeeVisibility === 'own' ? 'selected' : ''}`}>
              <input
                type="radio"
                name="employeeVisibility"
                value="own"
                checked={form.employeeVisibility === 'own'}
                onChange={event => setForm({ ...form, employeeVisibility: event.target.value })}
              />
              <strong>Own record only</strong>
              <span>Recommended. Each user only sees the employee record linked to their account.</span>
            </label>
            <label className={`radio-card ${form.employeeVisibility === 'all' ? 'selected' : ''}`}>
              <input
                type="radio"
                name="employeeVisibility"
                value="all"
                checked={form.employeeVisibility === 'all'}
                onChange={event => setForm({ ...form, employeeVisibility: event.target.value })}
              />
              <strong>All employees (read-only)</strong>
              <span>Users can browse the full directory but cannot add, edit or delete records.</span>
            </label>
          </div>
        </section>

        <div className="form-actions form-actions--bordered">
          <span className="field-hint">
            <Info size={14} /> Current saved values: registration {settings?.registrationEnabled ? 'open' : 'closed'}, directory {settings?.employeeVisibility === 'all' ? 'all read-only' : 'own record only'}.
          </span>
          <button className="button button-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
