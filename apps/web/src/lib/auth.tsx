import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, getAccessToken, onTokenChange, post, refreshSession, setAccessToken } from './api';
import type { Role, User } from './types';

interface SessionResponse {
  accessToken: string;
  expiresIn: number;
  user: User;
}

interface RegisterResponse {
  userId: string;
  phone: string;
  channel: string;
  devCode?: string;
  expiresInSeconds: number;
  message: string;
}

export interface OtpResponse {
  phone: string;
  channel: string;
  devCode?: string;
  expiresInSeconds: number;
  message?: string;
}

interface AuthContextValue {
  user: User | null;
  token: string | null;
  ready: boolean;
  login: (identifier: string, password: string) => Promise<User>;
  register: (input: { fullName: string; phone: string; email?: string; password: string }) => Promise<RegisterResponse>;
  verifyOtp: (input: { phone: string; code: string; purpose: 'verify_phone' | 'login' }) => Promise<User>;
  requestOtp: (phone: string, purpose: 'verify_phone' | 'login') => Promise<OtpResponse>;
  loginWithGoogle: (idToken: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
  updateUser: (patch: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function homeForRole(role: Role | string | undefined): string {
  switch (role) {
    case 'admin':
      return '/admin';
    case 'restaurant_owner':
    case 'restaurant_staff':
      return '/restaurant/orders';
    case 'driver':
      return '/rider';
    default:
      return '/';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(getAccessToken());
  const [ready, setReady] = useState(false);
  const booted = useRef(false);

  useEffect(() => {
    const off = onTokenChange((next) => {
      setToken(next);
      if (!next) setUser(null);
    });
    return off;
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      try {
        const ok = await refreshSession();
        if (ok) {
          const me = await api<{ user: User }>('/auth/me');
          setUser(me.user);
        }
      } catch {
        setAccessToken(null);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const applySession = useCallback((session: SessionResponse): User => {
    setAccessToken(session.accessToken);
    setToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const session = await post<SessionResponse>('/auth/login', { identifier, password }, { auth: false });
      return applySession(session);
    },
    [applySession],
  );

  const register = useCallback(async (input: { fullName: string; phone: string; email?: string; password: string }) => {
    return post<RegisterResponse>('/auth/register', input, { auth: false });
  }, []);

  const verifyOtp = useCallback(
    async (input: { phone: string; code: string; purpose: 'verify_phone' | 'login' }) => {
      const session = await post<SessionResponse>('/auth/verify-otp', input, { auth: false });
      return applySession(session);
    },
    [applySession],
  );

  const requestOtp = useCallback(async (phone: string, purpose: 'verify_phone' | 'login') => {
    return post<OtpResponse>('/auth/otp/request', { phone, purpose }, { auth: false });
  }, []);

  const loginWithGoogle = useCallback(
    async (idToken: string) => {
      const session = await post<SessionResponse>('/auth/google', { idToken }, { auth: false });
      return applySession(session);
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await post('/auth/logout', {}, { auth: false });
    } catch {
      // Even if the network call fails, clear local state.
    }
    setAccessToken(null);
    setToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await api<{ user: User }>('/auth/me');
      setUser(me.user);
      return me.user;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setUser(null);
      }
      return null;
    }
  }, []);

  const updateUser = useCallback((patch: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, token, ready, login, register, verifyOtp, requestOtp, loginWithGoogle, logout, refreshUser, updateUser }),
    [user, token, ready, login, register, verifyOtp, requestOtp, loginWithGoogle, logout, refreshUser, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
