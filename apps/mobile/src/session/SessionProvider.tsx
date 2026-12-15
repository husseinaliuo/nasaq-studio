import type { AuthUser, FailureCode, Result } from '@nasaq/api';
import { AI_CONSENT_VERSION } from '@nasaq/api';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { dropPush, forgetPush } from '@/push/register';
import { api } from './api';
import { clearSession, loadSession, saveSession, saveUser } from './storage';

export type SessionState =
  { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; user: AuthUser };

/** A short message for the sign-in screen after the session ended (signed out, deleted, expired). */
export type ExitReason = 'signedOutEverywhere' | 'deleted' | 'expired';

interface SessionContextValue {
  state: SessionState;
  exitReason: ExitReason | null;
  requestCode: (phone: string) => ReturnType<typeof api.auth.requestCode>;
  /** `agreed`: the user ticked the AI consent on the sign-in screen; it is kept with the sign-in. */
  verifyCode: (
    phone: string,
    code: string,
    agreed?: boolean,
  ) => Promise<Result<{ isNew: boolean }>>;
  signOut: () => Promise<void>;
  signOutEverywhere: () => Promise<Result<unknown>>;
  deleteAccount: () => Promise<Result<unknown>>;
  /** Call when the server says the session is gone (SIGNED_OUT): back to sign-in with a note. */
  expire: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const [exitReason, setExitReason] = useState<ExitReason | null>(null);

  const end = useCallback(async (reason: ExitReason | null) => {
    await clearSession();
    setExitReason(reason);
    setState({ status: 'signedOut' });
  }, []);

  // On launch: open at once with the saved session, then check it with the server.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const saved = await loadSession();
      if (!alive) return;
      if (!saved) return setState({ status: 'signedOut' });
      setState({ status: 'signedIn', user: saved.user });
      const me = await api.auth.me();
      if (!alive) return;
      if (me.ok) {
        setState({ status: 'signedIn', user: me.data.user });
        await saveUser(me.data.user);
      } else if (me.code === 'SIGNED_OUT') {
        // Signed out elsewhere, deleted, or expired. No connection keeps the session as it is.
        await end('expired');
      }
    })();
    return () => {
      alive = false;
    };
  }, [end]);

  const verifyCode = useCallback(async (phone: string, code: string, agreed = false) => {
    const r = await api.auth.verifyCode(phone, code, agreed ? AI_CONSENT_VERSION : undefined);
    if (!r.ok) return r;
    if (!r.data.token) return { ok: false as const, code: 'server' as FailureCode };
    await saveSession({ token: r.data.token, user: r.data.user });
    setExitReason(null);
    setState({ status: 'signedIn', user: r.data.user });
    return { ok: true as const, data: { isNew: r.data.isNew } };
  }, []);

  const signOut = useCallback(async () => {
    // The device forgets the session even without a connection; the server is told when it can be.
    // Its notifications stop first, while the session can still ask for that.
    await forgetPush();
    await api.auth.signOut();
    await end(null);
  }, [end]);

  const signOutEverywhere = useCallback(async () => {
    await forgetPush();
    const r = await api.auth.signOutEverywhere();
    if (r.ok) await end('signedOutEverywhere');
    else if (r.code === 'SIGNED_OUT') await end('expired');
    return r;
  }, [end]);

  const deleteAccount = useCallback(async () => {
    const r = await api.auth.deleteAccount();
    if (r.ok) await dropPush();
    if (r.ok) await end('deleted');
    else if (r.code === 'SIGNED_OUT') await end('expired');
    return r;
  }, [end]);

  const expire = useCallback(() => end('expired'), [end]);

  const value = useMemo<SessionContextValue>(
    () => ({
      state,
      exitReason,
      requestCode: api.auth.requestCode,
      verifyCode,
      signOut,
      signOutEverywhere,
      deleteAccount,
      expire,
    }),
    [state, exitReason, verifyCode, signOut, signOutEverywhere, deleteAccount, expire],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
