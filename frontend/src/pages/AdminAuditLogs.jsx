import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, FilterX, ScrollText, Search } from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../api/client';
import { formatDateTime, humanizeAction } from '../utils/format';

const PAGE_SIZE = 20;

export default function AdminAuditLogs() {
  const [logs, setLogs] = useState([]);
  const [actions, setActions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: PAGE_SIZE });
  const [filters, setFilters] = useState({ action: 'all', actorId: '', from: '', to: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/audit-logs/actions')
      .then(response => {
        if (!cancelled) setActions(unwrap(response).actions || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError('');
      try {
        const params = { page, limit: PAGE_SIZE };
        if (filters.action !== 'all') params.action = filters.action;
        if (filters.actorId) params.actorId = filters.actorId;
        if (filters.from) params.from = new Date(`${filters.from}T00:00:00`).toISOString();
        if (filters.to) params.to = new Date(`${filters.to}T23:59:59`).toISOString();

        const response = await api.get('/audit-logs', { params });
        const data = unwrap(response);
        setLogs(data.logs || []);
        setPagination(data.pagination || { page: 1, pages: 1, total: 0, limit: PAGE_SIZE });
      } catch (err) {
        setError(getErrorMessage(err, 'Could not load the audit log.'));
      } finally {
        setLoading(false);
      }
    },
    [filters]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  function resetFilters() {
    setFilters({ action: 'all', actorId: '', from: '', to: '' });
  }

  const hasFilters =
    filters.action !== 'all' || Boolean(filters.actorId) || Boolean(filters.from) || Boolean(filters.to);

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">SECURITY</span>
          <h1>Audit logs</h1>
          <p>An append-only record of sign-in activity, account changes and employee data changes. Passwords and tokens are never stored.</p>
        </div>
      </div>

      {error && <div className="notice notice-error">{error}</div>}

      <section className="panel table-panel">
        <div className="table-toolbar table-toolbar--wrap">
          <div>
            <h2>Activity <span className="count-badge">{pagination.total}</span></h2>
            <p>Newest events first.</p>
          </div>
          <div className="filters filters--wrap">
            <select
              value={filters.action}
              onChange={event => setFilters({ ...filters, action: event.target.value })}
              aria-label="Filter by action"
            >
              <option value="all">All actions</option>
              {actions.map(action => (
                <option key={action} value={action}>{humanizeAction(action)}</option>
              ))}
            </select>
            <div className="search-box">
              <Search size={16} />
              <input
                type="number"
                min="1"
                placeholder="Actor user ID"
                value={filters.actorId}
                onChange={event => setFilters({ ...filters, actorId: event.target.value })}
                aria-label="Filter by actor user ID"
              />
            </div>
            <label className="inline-field">
              <span>From</span>
              <input
                type="date"
                value={filters.from}
                onChange={event => setFilters({ ...filters, from: event.target.value })}
              />
            </label>
            <label className="inline-field">
              <span>To</span>
              <input
                type="date"
                value={filters.to}
                onChange={event => setFilters({ ...filters, to: event.target.value })}
              />
            </label>
            {hasFilters && (
              <button className="button button-light" onClick={resetFilters}>
                <FilterX size={15} /> Clear
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="loading-card">Loading audit events…</div>
        ) : logs.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>WHEN</th>
                  <th>ACTION</th>
                  <th>ACTOR</th>
                  <th>RESOURCE</th>
                  <th>IP ADDRESS</th>
                  <th>DETAILS</th>
                </tr>
              </thead>
              <tbody>
                {logs.map(log => (
                  <tr key={log.id}>
                    <td>{formatDateTime(log.createdAt)}</td>
                    <td><strong>{humanizeAction(log.action)}</strong><span>{log.action}</span></td>
                    <td>
                      {log.actor ? (
                        <>
                          <strong>{log.actor.name}</strong>
                          <span>{log.actor.email}</span>
                        </>
                      ) : (
                        <span>System</span>
                      )}
                    </td>
                    <td>
                      {log.resourceType ? (
                        <>
                          <strong>{log.resourceType}</strong>
                          <span>#{log.resourceId || '—'}</span>
                        </>
                      ) : (
                        <span>—</span>
                      )}
                    </td>
                    <td><span className="mono">{log.ipAddress || '—'}</span></td>
                    <td>
                      {log.metadata && Object.keys(log.metadata).length ? (
                        <details className="metadata-details">
                          <summary>View</summary>
                          <pre>{JSON.stringify(log.metadata, null, 2)}</pre>
                        </details>
                      ) : (
                        <span>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-large">
            <div className="empty-icon"><ScrollText size={25} /></div>
            <h3>No audit events found</h3>
            <p>{hasFilters ? 'Try changing or clearing the filters.' : 'Audited activity will appear here.'}</p>
          </div>
        )}

        <div className="table-footer">
          <span>
            Showing {logs.length ? (pagination.page - 1) * pagination.limit + 1 : 0}–
            {(pagination.page - 1) * pagination.limit + logs.length} of {pagination.total}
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
    </div>
  );
}
