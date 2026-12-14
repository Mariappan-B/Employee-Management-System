import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  UserRound,
  X
} from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../api/client';
import UserFormModal from '../components/UserFormModal';
import ResetPasswordModal from '../components/ResetPasswordModal';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, initials, statusClass } from '../utils/format';

const PAGE_SIZE = 10;

export default function AdminUsers() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: PAGE_SIZE });
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError('');
      try {
        const params = { page, limit: PAGE_SIZE };
        if (search.trim()) params.search = search.trim();
        if (role !== 'all') params.role = role;
        if (status !== 'all') params.status = status;

        const response = await api.get('/users', { params });
        const data = unwrap(response);
        setUsers(data.users || []);
        setPagination(data.pagination || { page: 1, pages: 1, total: 0, limit: PAGE_SIZE });
      } catch (err) {
        setError(getErrorMessage(err, 'Could not load user accounts.'));
      } finally {
        setLoading(false);
      }
    },
    [role, search, status]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  async function saveUser(payload) {
    const response = editing
      ? await api.patch(`/users/${editing.id}`, payload)
      : await api.post('/users', payload);
    setNotice(unwrap(response).message || (editing ? 'User updated successfully.' : 'User created successfully.'));
    await load(editing ? pagination.page : 1);
  }

  async function changeRole(target, nextRole) {
    if (
      !window.confirm(
        `Change ${target.name}'s role from ${target.role} to ${nextRole}? ${
          nextRole === 'ADMIN' ? 'Administrators can manage all data and users.' : 'Administrative access will be removed.'
        }`
      )
    ) {
      return;
    }
    setBusyId(target.id);
    setError('');
    setNotice('');
    try {
      const response = await api.patch(`/users/${target.id}/role`, { role: nextRole });
      setNotice(unwrap(response).message || 'Role updated successfully.');
      await load(pagination.page);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update the role.'));
    } finally {
      setBusyId(null);
    }
  }

  async function changeStatus(target, nextStatus) {
    if (!window.confirm(`Set ${target.name}'s account status to ${nextStatus}?`)) return;
    setBusyId(target.id);
    setError('');
    setNotice('');
    try {
      const response = await api.patch(`/users/${target.id}/status`, { status: nextStatus });
      setNotice(unwrap(response).message || 'Account status updated successfully.');
      await load(pagination.page);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update the account status.'));
    } finally {
      setBusyId(null);
    }
  }

  async function resetPassword(newPassword) {
    const response = await api.post(`/users/${resetTarget.id}/password-reset`, { newPassword });
    setNotice(unwrap(response).message || 'Password reset successfully.');
    await load(pagination.page);
  }

  const hasFilters = Boolean(search || role !== 'all' || status !== 'all');

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ADMINISTRATION</span>
          <h1>User access</h1>
          <p>Create accounts, assign roles and control sign-in access. At least one active administrator is always kept.</p>
        </div>
        <button
          className="button button-primary"
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
        >
          <Plus size={18} /> Add user
        </button>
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

      <section className="panel table-panel">
        <div className="table-toolbar">
          <div>
            <h2>Accounts <span className="count-badge">{pagination.total}</span></h2>
            <p>Role and status changes take effect on the account's next request.</p>
          </div>
          <div className="filters">
            <div className="search-box">
              <Search size={17} />
              <input
                placeholder="Search name or email…"
                value={search}
                onChange={event => setSearch(event.target.value)}
                aria-label="Search users"
              />
            </div>
            <select value={role} onChange={event => setRole(event.target.value)} aria-label="Filter by role">
              <option value="all">All roles</option>
              <option value="ADMIN">ADMIN</option>
              <option value="USER">USER</option>
            </select>
            <select value={status} onChange={event => setStatus(event.target.value)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="INACTIVE">INACTIVE</option>
              <option value="LOCKED">LOCKED</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="loading-card">Loading user accounts…</div>
        ) : users.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>USER</th>
                  <th>ROLE</th>
                  <th>STATUS</th>
                  <th>LAST SIGN-IN</th>
                  <th>CREATED</th>
                  <th className="actions-head">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {users.map(item => {
                  const isSelf = item.id === currentUser?.id;
                  const busy = busyId === item.id;
                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="employee-cell">
                          <div className="avatar avatar-soft">{initials(item)}</div>
                          <div>
                            <strong>
                              {item.name} {isSelf && <span className="self-tag">You</span>}
                            </strong>
                            <span>{item.email}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <select
                          className="table-select"
                          value={item.role}
                          disabled={isSelf || busy}
                          onChange={event => changeRole(item, event.target.value)}
                          aria-label={`Role for ${item.name}`}
                          title={isSelf ? 'You cannot change your own role.' : undefined}
                        >
                          <option value="USER">USER</option>
                          <option value="ADMIN">ADMIN</option>
                        </select>
                      </td>
                      <td>
                        <select
                          className={`table-select table-select--${statusClass(item.status)}`}
                          value={item.status}
                          disabled={isSelf || busy}
                          onChange={event => changeStatus(item, event.target.value)}
                          aria-label={`Status for ${item.name}`}
                          title={isSelf ? 'You cannot change your own status.' : undefined}
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="INACTIVE">INACTIVE</option>
                          <option value="LOCKED">LOCKED</option>
                        </select>
                      </td>
                      <td>{formatDateTime(item.lastLoginAt)}</td>
                      <td>{formatDateTime(item.createdAt)}</td>
                      <td>
                        <div className="row-actions">
                          <button
                            className="icon-button"
                            onClick={() => {
                              setEditing(item);
                              setModalOpen(true);
                            }}
                            aria-label={`Edit ${item.name}`}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            className="icon-button"
                            onClick={() => setResetTarget(item)}
                            aria-label={`Reset password for ${item.name}`}
                          >
                            <KeyRound size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-large">
            <div className="empty-icon"><UserRound size={25} /></div>
            <h3>No user accounts found</h3>
            <p>{hasFilters ? 'Try changing your search or filters.' : 'Create the first account to get started.'}</p>
            {!hasFilters && (
              <button
                className="button button-primary"
                onClick={() => {
                  setEditing(null);
                  setModalOpen(true);
                }}
              >
                <Plus size={17} /> Add user
              </button>
            )}
          </div>
        )}

        <div className="table-footer">
          <span>
            Showing {users.length ? (pagination.page - 1) * pagination.limit + 1 : 0}–
            {(pagination.page - 1) * pagination.limit + users.length} of {pagination.total}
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

      <div className="notice notice-info">
        <span><ShieldCheck size={15} /> You cannot change your own role or status, and the last active administrator cannot be removed.</span>
      </div>

      <UserFormModal
        open={modalOpen}
        user={editing}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onSave={saveUser}
      />
      <ResetPasswordModal
        open={Boolean(resetTarget)}
        user={resetTarget}
        onClose={() => setResetTarget(null)}
        onReset={resetPassword}
      />
    </div>
  );
}
