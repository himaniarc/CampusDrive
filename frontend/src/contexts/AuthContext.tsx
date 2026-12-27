import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { TenantRole } from '../../../src/config/systemConfig';
import {
  apiFetch,
  clearStoredSession,
  getStoredToken,
  setStoredSession,
} from '../lib/api';
import { TenantInfo, UserProfile } from '../types';

interface AuthState {
  loading: boolean;
  user: UserProfile | null;
  tenant: TenantInfo | null;
  role: TenantRole | null;
}

interface SignupPayload {
  email: string;
  password: string;
  full_name: string;
  mode: 'create_tenant' | 'join_tenant';
  tenant_name?: string;
  tenant_description?: string;
  invite_code?: string;
}

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  signup: (payload: SignupPayload) => Promise<{ initial_invite_code?: string | null }>;
  setupTenant: (
    payload:
      | { mode: 'create_tenant'; tenant_name: string; tenant_description?: string }
      | { mode: 'join_tenant'; invite_code: string }
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    loading: true,
    user: null,
    tenant: null,
    role: null,
  });

  const refreshProfile = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setState({ loading: false, user: null, tenant: null, role: null });
      return;
    }

    try {
      const data = await apiFetch<{
        user: UserProfile;
        tenant: TenantInfo | null;
        role: TenantRole | null;
      }>('/api/auth/me');
      setState({
        loading: false,
        user: data.user,
        tenant: data.tenant,
        role: data.role,
      });
    } catch {
      clearStoredSession();
      setState({ loading: false, user: null, tenant: null, role: null });
    }
  }, []);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiFetch<{
      session: { access_token: string; refresh_token?: string };
      user: UserProfile;
      tenant: TenantInfo | null;
      role: TenantRole | null;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    setStoredSession(data.session.access_token, data.session.refresh_token);
    setState({
      loading: false,
      user: data.user,
      tenant: data.tenant,
      role: data.role,
    });
  }, []);

  const signup = useCallback(async (payload: SignupPayload) => {
    const data = await apiFetch<{
      session?: { access_token: string; refresh_token?: string };
      user: UserProfile;
      tenant: TenantInfo | null;
      role: TenantRole | null;
      initial_invite_code?: string | null;
    }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (data.session?.access_token) {
      setStoredSession(data.session.access_token, data.session.refresh_token);
      setState({
        loading: false,
        user: data.user,
        tenant: data.tenant,
        role: data.role,
      });
    }
    return { initial_invite_code: data.initial_invite_code };
  }, []);

  const setupTenant = useCallback(
    async (
      payload:
        | { mode: 'create_tenant'; tenant_name: string; tenant_description?: string }
        | { mode: 'join_tenant'; invite_code: string }
    ) => {
      const data = await apiFetch<{ tenant: TenantInfo; role: TenantRole }>(
        '/api/auth/setup-tenant',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setState((prev) => ({
        ...prev,
        tenant: data.tenant,
        role: data.role,
      }));
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    clearStoredSession();
    setState({ loading: false, user: null, tenant: null, role: null });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        ...state,
        login,
        signup,
        setupTenant,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
