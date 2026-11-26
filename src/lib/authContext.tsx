import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { signOut as firebaseSignOut } from 'firebase/auth';
import { auth, signInWithGooglePopup, testFirestoreConnection } from '../firebase';
import type {
  AccountType,
  AuthenticatedUser,
  CreatorProfile,
  OrganisationWorkspace,
} from '../types/tipstars';

interface AuthContextValue {
  token: string | null;
  user: AuthenticatedUser | null;
  creator: CreatorProfile | null;
  organisations: OrganisationWorkspace[];
  loading: boolean;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  refreshSession: (overrideToken?: string) => Promise<void>;
  setSession: (token: string, user: AuthenticatedUser) => Promise<void>;
  signInGoogle: (accountType?: AccountType) => Promise<{
    ok: boolean;
    mfaRequired?: boolean;
    mfaChallengeToken?: string;
    error?: string;
  }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Hold session Bearer token strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [creator, setCreator] = useState<CreatorProfile | null>(null);
  const [organisations, setOrganisations] = useState<OrganisationWorkspace[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const authFetch = useCallback(
    (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (!headers.has('Content-Type') && init.body) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(input, { ...init, headers });
    },
    [token]
  );

  const refreshSession = useCallback(
    async (overrideToken?: string) => {
      const activeToken = overrideToken ?? token;
      if (!activeToken) {
        setUser(null);
        setCreator(null);
        setOrganisations([]);
        return;
      }
      setLoading(true);
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${activeToken}` },
        });
        if (!res.ok) {
          setToken(null);
          setUser(null);
          setCreator(null);
          setOrganisations([]);
          return;
        }
        const data = (await res.json()) as {
          user: AuthenticatedUser;
          creator: CreatorProfile | null;
          organisations: OrganisationWorkspace[];
        };
        setUser(data.user);
        setCreator(data.creator);
        setOrganisations(data.organisations || []);
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  const setSession = useCallback(
    async (newToken: string, newUser: AuthenticatedUser) => {
      setToken(newToken);
      setUser(newUser);
      await refreshSession(newToken);
    },
    [refreshSession]
  );

  const signInGoogle = useCallback(
    async (accountType: AccountType = 'supporter') => {
      try {
        const idToken = await signInWithGooglePopup();
        const res = await fetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken, accountType }),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: AuthenticatedUser;
          mfaRequired?: boolean;
          mfaChallengeToken?: string;
          error?: string;
        };
        if (res.ok && data.mfaRequired && data.mfaChallengeToken) {
          return {
            ok: true,
            mfaRequired: true,
            mfaChallengeToken: data.mfaChallengeToken,
          };
        }
        if (!res.ok || !data.token || !data.user) {
          return { ok: false, error: data.error || 'Google Sign-In failed.' };
        }
        await setSession(data.token, data.user);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Google Sign-In was cancelled.',
        };
      }
    },
    [setSession]
  );

  const logout = useCallback(async () => {
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Clear local state regardless
      }
    }
    try {
      await firebaseSignOut(auth);
    } catch {
      // Ignore if not signed in via Firebase
    }
    setToken(null);
    setUser(null);
    setCreator(null);
    setOrganisations([]);
  }, [token]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        creator,
        organisations,
        loading,
        authFetch,
        refreshSession,
        setSession,
        signInGoogle,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
