import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiRequest, getCsrfToken, setCsrfToken } from '../api/client';
import { playNotifySound } from '../utils/sound';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState({
    loading: true,
    authenticated: false,
    locked: false,
    user: null,
    marketOpen: false,
    hoursMode: 'auto',
    todayIst: '',
    cities: [],
    notifySound: 'chime',
    storageBackend: 'local-private',
  });
  const [toasts, setToasts] = useState([]);
  const soundRef = useRef('chime');

  const notify = useCallback((message, tone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, tone }]);
    playNotifySound(soundRef.current);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auth/session');
      setCsrfToken(data.csrfToken);
      soundRef.current = data.notifySound || 'chime';
      setSession({ loading: false, ...data });
      return data;
    } catch {
      setSession((prev) => ({ ...prev, loading: false }));
      return null;
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (identifier, portal = '') => {
      if (!getCsrfToken()) {
        await refreshSession();
      }
      const payload = identifier.includes('@')
        ? { identifier, email: identifier, ...(portal ? { portal } : {}) }
        : { identifier, clientId: identifier, ...(portal ? { portal } : {}) };
      let data;
      try {
        data = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: payload,
        });
      } catch (err) {
        if (err.status === 403) {
          await refreshSession();
          data = await apiRequest('/api/auth/login', {
            method: 'POST',
            body: payload,
          });
        } else {
          throw err;
        }
      }
      setCsrfToken(data.csrfToken);
      setSession((prev) => ({
        ...prev,
        loading: false,
        authenticated: Boolean(data.authenticated),
        locked: Boolean(data.locked),
        user: data.user || null,
      }));
      return data;
    },
    [refreshSession]
  );

  const logout = useCallback(async () => {
    const targetRoute = session.user?.role === 'admin' ? '/admin' : '/';
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setSession((prev) => ({ ...prev, authenticated: false, locked: false, user: null }));
    if (window.location.pathname !== targetRoute) {
      window.history.pushState({}, '', targetRoute);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    await refreshSession();
    notify('Signed out securely.', 'info');
  }, [notify, refreshSession, session.user?.role]);

  const accountAction = useCallback(
    async (payload) => {
      const data = await apiRequest('/api/auth/account', {
        method: 'POST',
        body: payload,
      });
      await refreshSession();
      return data;
    },
    [refreshSession]
  );

  return (
    <AuthContext.Provider
      value={{
        ...session,
        toasts,
        notify,
        refreshSession,
        login,
        logout,
        accountAction,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
