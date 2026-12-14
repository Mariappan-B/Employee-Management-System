import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BriefcaseBusiness,
  Clock3,
  LockKeyhole,
  ShieldCheck,
  UserRoundCheck,
  Users
} from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatDate, humanizeAction, initials, relativeTime, statusClass } from '../utils/format';
export default function Dashboard() {
  const { isAdmin, user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    api
      .get('/dashboard/stats')
      .then(response => {
        if (!cancelled) setData(unwrap(response));
      })
      .catch(err => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load your dashboard.'));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <div className="notice notice-error">{error}</div>;
  if (!data) return <div className="loading-card">Loading your dashboard…</div>;

  return isAdmin ? <AdminDashboard data={data} /> : <UserDashboard data={data} user={user} />;
}

function AdminDashboard({ data }) {
  const cards = [
    { label: 'Total employees', value: data.employees.total, icon: Users, tint: 'violet' },
    { label: 'Active employees', value: data.employees.active, icon: UserRoundCheck, tint: 'green' },
    { label: 'On leave', value: data.employees.onLeave, icon: Clock3, tint: 'amber' },
    { label: 'Platform accounts', value: data.users.total, icon: ShieldCheck, tint: 'slate' }
  ];

  const locked = Number(data.users.locked || 0);
  const inactiveUsers = Number(data.users.inactive || 0);

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ADMINISTRATION</span>
          <h1>Good work starts here.</h1>
          <p>Here's what's happening across your team and platform accounts.</p>
        </div>
        <div className="date-chip"><span className="status-dot" /> Live workspace</div>
      </div>

      <div className="stats-grid">
        {cards.map(({ label, value, icon: Icon, tint }) => (
          <article className="stat-card" key={label}>
            <div className={`stat-icon ${tint}`}><Icon size={19} /></div>
            <span className="stat-label">{label}</span>
            <strong className="stat-value">{value}</strong>
            <span className="stat-foot">Current records</span>
          </article>
        ))}
      </div>

      <div className="dashboard-grid">
        <section className="panel department-panel">
          <div className="panel-heading">
            <div><span className="eyebrow">TEAM DISTRIBUTION</span><h2>Employees by department</h2></div>
            <BriefcaseBusiness size={19} className="subtle-icon" />
          </div>
          {data.departments.length ? (
            <div className="department-list">
              {data.departments.map((department, index) => (
                <div className="department-row" key={department.id}>
                  <div className="department-meta">
                    <span className={`department-dot dot-${index % 5}`} />
                    {department.name}
                    <strong>{department.employee_count}</strong>
                  </div>
                  <div className="bar-track">
                    <div
                      className={`bar-fill fill-${index % 5}`}
                      style={{ width: `${data.employees.total ? (department.employee_count / data.employees.total) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-state">No department data yet.</p>
          )}
        </section>

        <section className="panel recent-panel">
          <div className="panel-heading">
            <div><span className="eyebrow">LATEST ADDITIONS</span><h2>Recently added</h2></div>
            <ArrowUpRight size={19} className="subtle-icon" />
          </div>
          {data.recentEmployees.length ? (
            <div className="recent-list">
              {data.recentEmployees.map(person => (
                <div className="recent-row" key={person.id}>
                  <div className="avatar avatar-soft">{initials(person)}</div>
                  <div className="recent-person">
                    <strong>{person.first_name} {person.last_name}</strong>
                    <span>{person.job_title}</span>
                  </div>
                  <span className={`status-pill ${statusClass(person.status)}`}>{person.status}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-state">Add your first employee to see them here.</p>
          )}
        </section>
      </div>

      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-heading">
            <div><span className="eyebrow">ACCOUNT HEALTH</span><h2>Sign-in access</h2></div>
            <LockKeyhole size={19} className="subtle-icon" />
          </div>
          <div className="metric-list">
            <MetricRow label="Active accounts" value={data.users.active} tone="green" />
            <MetricRow label="Inactive accounts" value={inactiveUsers} tone="amber" />
            <MetricRow label="Locked accounts" value={locked} tone="red" />
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div><span className="eyebrow">AUDIT TRAIL</span><h2>Recent activity</h2></div>
            <Activity size={19} className="subtle-icon" />
          </div>
          {data.recentActivities.length ? (
            <div className="activity-list">
              {data.recentActivities.map(entry => (
                <div className="activity-row" key={entry.id}>
                  <span className="activity-dot" />
                  <div>
                    <strong>{humanizeAction(entry.action)}</strong>
                    <span>{entry.actor_name || 'System'} · {relativeTime(entry.created_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-state">No audited activity yet.</p>
          )}
        </section>
      </div>

      <div className="dashboard-note">
        <Activity size={17} />
        <span>Dashboard figures are calculated directly from your MySQL records and audit log.</span>
      </div>
    </div>
  );
}

function MetricRow({ label, value, tone }) {
  return (
    <div className="metric-row">
      <span>{label}</span>
      <strong className={`metric-value ${tone}`}>{value}</strong>
    </div>
  );
}

function UserDashboard({ data, user }) {
  const profile = data.profile;
  const permitted = data.permittedEmployees;

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">MY WORKSPACE</span>
          <h1>Welcome back, {user?.name?.split(' ')[0] || 'there'}.</h1>
          <p>Your account summary and the employee records shared with you.</p>
        </div>
        <div className="date-chip"><span className="status-dot" /> {data.permissions.canReadAllEmployees ? 'Directory access' : 'Personal access'}</div>
      </div>

      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-heading">
            <div><span className="eyebrow">MY ACCOUNT</span><h2>Access summary</h2></div>
            <UserRoundCheck size={19} className="subtle-icon" />
          </div>
          <div className="metric-list">
            <MetricRow label="Role" value={data.permissions.role} tone="purple" />
            <MetricRow label="Account status" value={data.account.status} tone="green" />
            <MetricRow label="Employee directory" value={data.permissions.canReadAllEmployees ? 'Read-only (all)' : 'Own record only'} tone="slate" />
            <MetricRow label="Last sign-in" value={relativeTime(data.account.lastLoginAt)} tone="slate" />
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div><span className="eyebrow">MY EMPLOYEE RECORD</span><h2>Profile</h2></div>
            <BriefcaseBusiness size={19} className="subtle-icon" />
          </div>
          {profile ? (
            <div className="profile-summary">
              <div className="profile-summary-head">
                <div className="avatar avatar-soft">{initials(profile)}</div>
                <div>
                  <strong>{profile.first_name} {profile.last_name}</strong>
                  <span>{profile.job_title}</span>
                </div>
                <span className={`status-pill ${statusClass(profile.status)}`}>{profile.status}</span>
              </div>
              <dl className="detail-grid">
                <div><dt>Department</dt><dd>{profile.department_name || 'Unassigned'}</dd></div>
                <div><dt>Work email</dt><dd>{profile.email}</dd></div>
                <div><dt>Hire date</dt><dd>{formatDate(profile.hire_date)}</dd></div>
              </dl>
            </div>
          ) : (
            <p className="empty-state">No employee record is linked to your account yet. Contact an administrator to link one.</p>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="eyebrow">VISIBLE RECORDS</span><h2>Employees you can view <span className="count-badge">{permitted.total}</span></h2></div>
          <Users size={19} className="subtle-icon" />
        </div>
        {permitted.items.length ? (
          <div className="recent-list">
            {permitted.items.map(person => (
              <div className="recent-row" key={person.id}>
                <div className="avatar avatar-soft">{initials(person)}</div>
                <div className="recent-person">
                  <strong>{person.first_name} {person.last_name}</strong>
                  <span>{person.job_title} · {person.department_name || 'Unassigned'}</span>
                </div>
                <span className={`status-pill ${statusClass(person.status)}`}>{person.status}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-state">
            {data.permissions.canReadAllEmployees
              ? 'No employee records exist yet.'
              : 'No employee record is linked to your account yet.'}
          </p>
        )}
      </section>

      <div className="dashboard-note">
        <ShieldCheck size={17} />
        <span>Access is limited to the records your role permits. Employee data is read-only for standard users.</span>
      </div>
    </div>
  );
}
