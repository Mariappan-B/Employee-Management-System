import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import api, { ensureCsrfToken, unwrap } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const userRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const loadSession = useCallback(async () => {
    await ensureCsrfToken();
    const { data } = await api.get('/auth/me');
    const currentUser = data?.data?.user ?? null;
    setUser(currentUser);
    return currentUser;
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        await ensureCsrfToken();
        const { data } = await api.get('/auth/me', { skipAuthEvent: true });
        if (!cancelled) setUser(data?.data?.user ?? null);
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    const onUnauthorized = () => {
      if (userRef.current) setSessionExpired(true);
      setUser(null);
    };

    bootstrap();
    window.addEventListener('auth:unauthorized', onUnauthorized);
    return () => {
      cancelled = true;
      window.removeEventListener('auth:unauthorized', onUnauthorized);
    };
  }, []);

  async function login(credentials) {
    const { data } = await api.post('/auth/login', credentials, { skipAuthEvent: true });
    const currentUser = data?.data?.user ?? null;
    setUser(currentUser);
    setSessionExpired(false);
    return currentUser;
  }

  async function register(details) {
    const { data } = await api.post('/auth/register', details, { skipAuthEvent: true });
    const currentUser = data?.data?.user ?? null;
    setUser(currentUser);
    setSessionExpired(false);
    return currentUser;
  }

  async function logout() {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
      setSessionExpired(false);
      await ensureCsrfToken(true).catch(() => {});
    }
  }

  async function refresh() {
    return loadSession();
  }

  function clearSessionNotice() {
    setSessionExpired(false);
  }

  const value = {
    user,
    loading,
    sessionExpired,
    isAdmin: user?.role === 'ADMIN',
    login,
    register,
    logout,
    refresh,
    clearSessionNotice
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}

export { unwrap };
