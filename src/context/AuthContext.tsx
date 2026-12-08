import React, { createContext, useContext, useState } from 'react';
import type { UserAccount } from '../types/hmis';
import { api } from '../services/api';

interface AuthContextValue {
  user: UserAccount | null;
  signIn: (username: string) => Promise<UserAccount>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Held strictly in React memory — never stored in localStorage, sessionStorage, or URL
  const [user, setUser] = useState<UserAccount | null>(null);

  const signIn = async (username: string) => {
    const loggedIn = await api.login(username);
    setUser(loggedIn);
    return loggedIn;
  };

  const signOut = async () => {
    await api.logout();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
