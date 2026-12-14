import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X
} from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../api/client';
import EmployeeModal from '../components/EmployeeModal';
import { useAuth } from '../context/AuthContext';
import { formatDate, initials, statusClass } from '../utils/format';

const PAGE_SIZE = 8;

export default function Employees() {
  const { isAdmin } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [users, setUsers] = useState([]);
  const [access, setAccess] = useState({ restricted: !isAdmin });
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: PAGE_SIZE });
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('all');
  const [status, setStatus] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError('');
      try {
        const params = { page, limit: PAGE_SIZE };
        if (search.trim()) params.search = search.trim();
        if (department !== 'all') params.department = department;
        if (status !== 'all') params.status = status;

        const [employeeResponse, departmentResponse] = await Promise.all([
          api.get('/employees', { params }),
          api.get('/departments')
        ]);

        const employeeData = unwrap(employeeResponse);
        const departmentData = unwrap(departmentResponse);
        setEmployees(employeeData.employees || []);
        setAccess(employeeData.access || { restricted: !isAdmin });
        setPagination(employeeData.pagination || { page: 1, pages: 1, total: 0, limit: PAGE_SIZE });
        setDepartments(departmentData.departments || []);
      } catch (err) {
        setError(getErrorMessage(err, 'Could not load employees.'));
      } finally {
        setLoading(false);
      }
    },
    [department, isAdmin, search, status]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  useEffect(() => {
    if (!isAdmin) {
      setUsers([]);
      return undefined;
    }
    let cancelled = false;
    api
      .get('/users', { params: { limit: 100, sort: 'name', order: 'asc' } })
      .then(response => {
        if (!cancelled) setUsers(unwrap(response).users || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  async function saveEmployee(payload) {
    const response = editing
      ? await api.put(`/employees/${editing.id}`, payload)
      : await api.post('/employees', payload);
    setNotice(unwrap(response).message || (editing ? 'Employee updated successfully.' : 'Employee added successfully.'));
    setEditing(null);
    await load(editing ? pagination.page : 1);
  }

  function startEdit(employee) {
    setEditing(employee);
    setModalOpen(true);
  }

  async function removeEmployee(employee) {
    if (!window.confirm(`Delete ${employee.first_name} ${employee.last_name}? This cannot be undone.`)) return;
    setError('');
    try {
      await api.delete(`/employees/${employee.id}`);
      setNotice('Employee deleted successfully.');
      const remainingPages = Math.max(1, Math.ceil((pagination.total - 1) / PAGE_SIZE));
      await load(Math.min(pagination.page, remainingPages));
    } catch (err) {
      setError(getErrorMessage(err, 'Could not delete employee.'));
    }
  }

  function openCreate() {
    setEditing(null);
    setModalOpen(true);
  }

  const hasFilters = Boolean(search || department !== 'all' || status !== 'all');
  const firstRow = employees.length ? (pagination.page - 1) * pagination.limit + 1 : 0;

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">PEOPLE DIRECTORY</span>
          <h1>{isAdmin ? 'Employees' : 'Employee directory'}</h1>
          <p>
            {isAdmin
              ? 'Manage your people and keep team details up to date.'
              : access.restricted
                ? 'View the employee record linked to your account.'
                : 'Browse the employee directory. Records are read-only for your role.'}
          </p>
        </div>
        {isAdmin && (
          <button className="button button-primary" onClick={openCreate}>
            <Plus size={18} /> Add employee
          </button>
        )}
      </div>

      {!isAdmin && (
        <div className="notice notice-info">
          <span>
            <ShieldCheck size={15} /> {access.restricted
              ? 'You can only see the employee record linked to your account.'
              : 'Read-only directory access. Contact an administrator to change an employee record.'}
          </span>
        </div>
      )}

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

      <section className="panel table-panel">
        <div className="table-toolbar">
          <div>
            <h2>{isAdmin ? 'All employees' : 'Visible employees'} <span className="count-badge">{pagination.total}</span></h2>
            <p>{isAdmin ? 'Search, filter and update employee records.' : 'Search the records shared with you.'}</p>
          </div>
          <div className="filters">
            <div className="search-box">
              <Search size={17} />
              <input
                placeholder="Search people…"
                value={search}
                onChange={event => setSearch(event.target.value)}
                aria-label="Search employees"
              />
            </div>
            <select value={department} onChange={event => setDepartment(event.target.value)} aria-label="Filter by department">
              <option value="all">All departments</option>
              {departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <select value={status} onChange={event => setStatus(event.target.value)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              <option value="Active">Active</option>
              <option value="On Leave">On leave</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="loading-card">Loading employee records…</div>
        ) : employees.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>EMPLOYEE</th>
                  <th>JOB TITLE</th>
                  <th>DEPARTMENT</th>
                  <th>STATUS</th>
                  <th>HIRE DATE</th>
                  <th className={isAdmin ? 'actions-head' : undefined}>{isAdmin ? 'ACTIONS' : 'ACCESS'}</th>
                </tr>
              </thead>
              <tbody>
                {employees.map(employee => (
                  <tr key={employee.id}>
                    <td>
                      <div className="employee-cell">
                        <div className="avatar avatar-soft">{initials(employee)}</div>
                        <div>
                          <strong>{employee.first_name} {employee.last_name}</strong>
                          <span>{employee.email}</span>
                        </div>
                      </div>
                    </td>
                    <td>{employee.job_title}</td>
                    <td>{employee.department_name || 'Unassigned'}</td>
                    <td><span className={`status-pill ${statusClass(employee.status)}`}>{employee.status}</span></td>
                    <td>{formatDate(employee.hire_date)}</td>
                    <td>
                      {isAdmin ? (
                        <div className="row-actions">
                          <button className="icon-button" onClick={() => startEdit(employee)} aria-label={`Edit ${employee.first_name}`}>
                            <Pencil size={16} />
                          </button>
                          <button className="icon-button danger-hover" onClick={() => removeEmployee(employee)} aria-label={`Delete ${employee.first_name}`}>
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ) : (
                        <span className="readonly-tag"><Eye size={14} /> Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-large">
            <div className="empty-icon"><Users size={25} /></div>
            <h3>No employees found</h3>
            <p>
              {hasFilters
                ? 'Try changing your search or filters.'
                : isAdmin
                  ? 'Add your first employee to get started.'
                  : access.restricted
                    ? 'No employee record is linked to your account. Contact an administrator.'
                    : 'No employee records exist yet.'}
            </p>
            {isAdmin && !hasFilters && (
              <button className="button button-primary" onClick={openCreate}>
                <Plus size={17} /> Add employee
              </button>
            )}
          </div>
        )}

        <div className="table-footer">
          <span>
            Showing {firstRow}–{employees.length ? (pagination.page - 1) * pagination.limit + employees.length : 0} of {pagination.total}
          </span>
          <div className="pagination">
            <button
              className="icon-button"
              disabled={pagination.page <= 1}
              onClick={() => load(pagination.page - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft size={18} />
            </button>
            <span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span>
            <button
              className="icon-button"
              disabled={pagination.page >= pagination.pages}
              onClick={() => load(pagination.page + 1)}
              aria-label="Next page"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </section>

      {isAdmin && (
        <EmployeeModal
          open={modalOpen}
          employee={editing}
          departments={departments}
          users={users}
          onClose={() => { setModalOpen(false); setEditing(null); }}
          onSave={saveEmployee}
        />
      )}
    </div>
  );
}
