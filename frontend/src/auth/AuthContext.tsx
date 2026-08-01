import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import { api, setAuthToken, getAuthToken, setUnauthorizedHandler } from '../api/client';

interface AuthUser {
  id: string;
  email: string;
  isAdmin: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  sessionExpired: boolean;
  login: (email: string, password: string) => Promise<void>;
  // Returns the backend's confirmation message — there's no session to log
  // into yet, the account still needs email verification + admin approval.
  register: (email: string, password: string) => Promise<string>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const STORED_USER_KEY = 'authUser';

function loadStoredUser(): AuthUser | null {
  const raw = localStorage.getItem(STORED_USER_KEY);
  if (!raw || !getAuthToken()) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(loadStoredUser);
  const [sessionExpired, setSessionExpired] = useState(false);

  const persist = useCallback((token: string, authUser: AuthUser) => {
    setAuthToken(token);
    localStorage.setItem(STORED_USER_KEY, JSON.stringify(authUser));
    setUser(authUser);
    setSessionExpired(false);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.login(email, password);
      persist(res.accessToken, res.user);
    },
    [persist],
  );

  const register = useCallback(async (email: string, password: string) => {
    const res = await api.register(email, password);
    return res.message;
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    localStorage.removeItem(STORED_USER_KEY);
    setUser(null);
  }, []);

  // An already-logged-in session that starts getting 401s (expired/invalid
  // token) forces a logout + shows "session expired" on the login screen,
  // instead of every page silently failing forever with its own error banner.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSessionExpired(true);
      logout();
    });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, sessionExpired, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
