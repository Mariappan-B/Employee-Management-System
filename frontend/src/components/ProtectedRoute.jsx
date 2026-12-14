import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Client-side route guard. This is a usability layer only: every API call is
 * still authorized by the backend.
 */
export default function ProtectedRoute({ roles }) {
  const { user, loading, sessionExpired } = useAuth();
  const location = useLocation();

  if (loading) return <div className="screen-loader">Checking your session…</div>;

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname, sessionExpired }}
      />
    );
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/forbidden" replace />;
  }

  return <Outlet />;
}
