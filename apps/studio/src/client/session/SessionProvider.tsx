import type { AuthUser, Result } from '@nasaq/api';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from './api';

/**
 * offline: the site could not ask the server whether this browser is signed in (no connection).
 * The page says so, with a way to try again.
 */
export type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'offline' }
  | { status: 'signedIn'; user: AuthUser };

interface SessionValue {
  state: SessionState;
  /** Asks the server again, after a lost connection. */
  retry: () => void;
  verifyCode: (phone: string, code: string) => Promise<Result<unknown>>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<Result<unknown>>;
}

const SessionContext = createContext<SessionValue | null>(null);

/**
 * The session, for the two pages of the site that need it: signing in, and deleting the
 * account. Videos are made in the app, so the rest of the site never asks who is signed in.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void api.auth.me().then((r) => {
      if (!live) return;
      if (r.ok) setState({ status: 'signedIn', user: r.data.user });
      else if (r.code === 'network') setState({ status: 'offline' });
      else setState({ status: 'signedOut' });
    });
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((a) => a + 1);
  }, []);

  // No AI consent is asked here: nothing is made on the site. The app asks before the first video.
  const verifyCode = useCallback(async (phone: string, code: string) => {
    const r = await api.auth.verifyCode(phone, code);
    if (r.ok) setState({ status: 'signedIn', user: r.data.user });
    return r;
  }, []);

  const signOut = useCallback(async () => {
    // The cookie goes either way: the server clears it, and the page forgets the user.
    await api.auth.signOut();
    setState({ status: 'signedOut' });
  }, []);

  const deleteAccount = useCallback(async () => {
    const r = await api.auth.deleteAccount();
    if (r.ok || r.code === 'SIGNED_OUT') setState({ status: 'signedOut' });
    return r;
  }, []);

  const value = useMemo<SessionValue>(
    () => ({ state, retry, verifyCode, signOut, deleteAccount }),
    [state, retry, verifyCode, signOut, deleteAccount],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
