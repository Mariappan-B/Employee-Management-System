import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { getErrorMessage } from '../api/client';

const empty = {
  first_name: '', last_name: '', email: '', phone: '', job_title: '',
  department_id: '', user_id: '', salary: '', status: 'Active', hire_date: new Date().toISOString().slice(0, 10)
};

export default function EmployeeModal({ open, onClose, onSave, employee, departments, users = [] }) {
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(employee ? {
        ...employee,
        department_id: employee.department_id || '',
        user_id: employee.user_id || '',
        salary: employee.salary ?? '',
        phone: employee.phone || ''
      } : empty);
      setError('');
    }
  }, [open, employee]);

  if (!open) return null;

  function update(event) {
    setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSave({
        ...form,
        department_id: form.department_id || null,
        user_id: form.user_id || null,
        salary: Number(form.salary)
      });
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Could not save employee.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section className="modal-card">
        <div className="modal-heading">
          <div><span className="eyebrow">{employee ? 'UPDATE RECORD' : 'NEW RECORD'}</span><h2>{employee ? 'Edit employee' : 'Add employee'}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        <form onSubmit={submit}>
          <div className="form-grid">
            <label>First name<input name="first_name" value={form.first_name} onChange={update} required maxLength="80" /></label>
            <label>Last name<input name="last_name" value={form.last_name} onChange={update} required maxLength="80" /></label>
            <label className="full-field">Work email<input type="email" name="email" value={form.email} onChange={update} required maxLength="190" /></label>
            <label>Phone<input name="phone" value={form.phone} onChange={update} maxLength="30" /></label>
            <label>Job title<input name="job_title" value={form.job_title} onChange={update} required maxLength="120" /></label>
            <label>Department<select name="department_id" value={form.department_id} onChange={update}><option value="">Unassigned</option>{departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <label>
              Linked user account
              <select name="user_id" value={form.user_id} onChange={update}>
                <option value="">Not linked</option>
                {users.map(user => <option key={user.id} value={user.id}>{user.name} ({user.email})</option>)}
              </select>
            </label>
            <label>Annual salary<input type="number" min="0" step="0.01" name="salary" value={form.salary} onChange={update} required /></label>
            <label>Status<select name="status" value={form.status} onChange={update}><option>Active</option><option>On Leave</option><option>Inactive</option></select></label>
            <label>Hire date<input type="date" name="hire_date" value={form.hire_date} onChange={update} required /></label>
          </div>
          <p className="field-hint">
            Linking an account lets that user see this employee record when directory visibility is set to “own”.
          </p>
          {error && <div className="form-error">{error}</div>}
          <div className="modal-actions"><button type="button" className="button button-light" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : employee ? 'Save changes' : 'Add employee'}</button></div>
        </form>
      </section>
    </div>
  );
}
