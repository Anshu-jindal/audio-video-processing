import { createContext, useContext } from 'react';

import type { User } from '@/lib/api/types';

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

export interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  login: (email: string, password: string) => Promise<User>;
  register: (input: { name: string; email: string; password: string }) => Promise<User>;
  logout: () => Promise<void>;
  /** Replace the cached user after a profile update. */
  setUser: (user: User) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }

  return context;
}

/** For components that only render inside protected routes. */
export function useCurrentUser(): User {
  const { user } = useAuth();

  if (!user) {
    throw new Error('useCurrentUser called outside an authenticated route');
  }

  return user;
}
