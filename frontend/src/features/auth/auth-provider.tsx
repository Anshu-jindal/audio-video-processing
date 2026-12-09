import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useToast } from '@/components/feedback/toast-context';
import { authApi } from '@/lib/api/endpoints';
import type { AuthPayload, User } from '@/lib/api/types';
import { endSession, onSessionEnded, refreshSession, setSession } from '@/lib/auth/session';
import { AuthContext, type AuthContextValue, type AuthStatus } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();

  const adopt = useCallback((payload: AuthPayload) => {
    setSession(payload);
    setUser(payload.user);
    setStatus('authenticated');
    return payload.user;
  }, []);

  // Restore the session on page load from the httpOnly refresh cookie.
  useEffect(() => {
    let cancelled = false;

    refreshSession()
      .then((payload) => !cancelled && adopt(payload))
      .catch(() => !cancelled && setStatus('anonymous'));

    return () => {
      cancelled = true;
    };
  }, [adopt]);

  // Any path that ends the session (expiry, revocation, sign-out in another tab) lands here.
  useEffect(
    () =>
      onSessionEnded((reason) => {
        // Never show one user's cached data to the next person at this keyboard.
        queryClient.clear();
        setUser(null);
        setStatus('anonymous');

        if (reason === 'expired' || reason === 'revoked') {
          toast.info('Your session has ended', 'Please sign in again to continue.');
        }
      }),
    [queryClient, toast],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      login: async (email, password) => adopt(await authApi.login(email, password)),
      register: async (input) => adopt(await authApi.register(input)),
      logout: async () => {
        try {
          await authApi.logout();
        } finally {
          endSession('logout');
        }
      },
      setUser,
    }),
    [status, user, adopt],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
