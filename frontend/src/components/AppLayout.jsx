import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Settings,
  ShieldCheck,
  UserRound,
  Users,
  X
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

const ADMIN_LINKS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/employees', label: 'Employees', icon: Users },
  { to: '/admin/users', label: 'User access', icon: ShieldCheck },
  { to: '/admin/audit-logs', label: 'Audit logs', icon: ScrollText },
  { to: '/admin/settings', label: 'Settings', icon: Settings }
];

const USER_LINKS = [
  { to: '/', label: 'My dashboard', icon: LayoutDashboard, end: true },
  { to: '/employees', label: 'Directory', icon: Users },
  { to: '/profile', label: 'My profile', icon: UserRound }
];

const BREADCRUMBS = {
  '/': 'Dashboard',
  '/employees': 'Employees',
  '/profile': 'My profile',
  '/admin/users': 'User access',
  '/admin/audit-logs': 'Audit logs',
  '/admin/settings': 'Settings'
};

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const isAdmin = user?.role === 'ADMIN';
  const links = isAdmin ? ADMIN_LINKS : USER_LINKS;
  const current = BREADCRUMBS[location.pathname] || 'Workspace';

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Building2 size={21} /></div>
          <div><strong>PeopleDesk</strong><span>WORKFORCE HUB</span></div>
          <button className="icon-button mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X /></button>
        </div>
        <div className="nav-caption">{isAdmin ? 'ADMINISTRATION' : 'WORKSPACE'}</div>
        <nav className="side-nav">
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={() => setMenuOpen(false)}>
              <Icon size={18} /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-row">
            <div className="avatar">{user?.name?.charAt(0)?.toUpperCase() || 'U'}</div>
            <div className="profile-info">
              <strong>{user?.name}</strong>
              <span>{user?.email}</span>
            </div>
            <span className={`role-badge ${isAdmin ? 'admin' : 'user'}`}>{isAdmin ? 'ADMIN' : 'USER'}</span>
          </div>
          <button className="logout-button" onClick={handleLogout}><LogOut size={17} /> Sign out</button>
        </div>
      </aside>
      {menuOpen && <button className="mobile-scrim" onClick={() => setMenuOpen(false)} aria-label="Close navigation" />}
      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu /></button>
          <div className="breadcrumb">Workspace <span>/</span> <strong>{current}</strong></div>
          <div className="topbar-user"><div className="status-dot" /> {isAdmin ? 'Administrator session' : 'Signed in'}</div>
        </header>
        <div className="page-content"><Outlet /></div>
      </main>
    </div>
  );
}
