import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, authClient } from '../services/api';
import type { Role } from '@gobuss/shared';

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  email: string;
  role: Role;
  cedula?: string | null;
  cooperativaRuc?: string | null;
  emailVerified?: boolean;
  mustChangePassword?: boolean;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  refreshProfile: async () => {},
  logout: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    try {
      const profile = await apiFetch<SessionUser>('/cuenta/perfil');
      setUser(profile);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const logout = async () => {
    await authClient.signOut().catch(() => {});
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, refreshProfile, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  return useContext(AuthContext);
}
