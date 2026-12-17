import { AI_CONSENT_VERSION, type AuthUser, type CreditsResponse, type Result } from '@nasaq/api';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from '../router';
import { api } from './api';

/**
 * offline: the site could not ask the server whether this browser is signed in (no connection).
 * Pages that need the account say so, with a way to try again.
 */
export type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'offline' }
  | { status: 'signedIn'; user: AuthUser };

/** A short note for the sign-in page after the session ended. */
export type ExitReason = 'signedOutEverywhere' | 'deleted' | 'expired';

interface SessionValue {
  state: SessionState;
  exitReason: ExitReason | null;
  /** Asks the server again, after a lost connection. */
  retry: () => void;
  /** `agreed`: the AI consent ticked on the sign-in page, kept with the sign-in. */
  verifyCode: (phone: string, code: string, agreed: boolean) => Promise<Result<unknown>>;
  signOut: () => Promise<void>;
  signOutEverywhere: () => Promise<Result<unknown>>;
  deleteAccount: () => Promise<Result<unknown>>;
  /** Call when the server says the session is gone (SIGNED_OUT): back to sign-in with a note. */
  expire: () => void;
  /** The credit balance and history, while signed in; null until known. */
  credits: CreditsResponse | null;
  /** Asks for the balance again, after it changed (a video started). */
  refreshCredits: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const [exitReason, setExitReason] = useState<ExitReason | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [credits, setCredits] = useState<CreditsResponse | null>(null);
  const [creditsAsk, setCreditsAsk] = useState(0);
  const pathname = usePathname();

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

  const signedIn = state.status === 'signedIn';
  // The balance is asked for again on each page, so it is right after a video starts or ends.
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void api.credits.get().then((r) => {
      if (!live) return;
      if (r.ok) setCredits(r.data);
      else if (r.code === 'SIGNED_OUT') {
        setExitReason('expired');
        setCredits(null);
        setState({ status: 'signedOut' });
      }
    });
    return () => {
      live = false;
    };
  }, [signedIn, pathname, creditsAsk]);

  // The balance goes with the session, so the next account never sees the last one's.
  const end = useCallback((reason: ExitReason | null) => {
    setExitReason(reason);
    setCredits(null);
    setState({ status: 'signedOut' });
  }, []);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((a) => a + 1);
  }, []);

  const verifyCode = useCallback(async (phone: string, code: string, agreed: boolean) => {
    const r = await api.auth.verifyCode(phone, code, agreed ? AI_CONSENT_VERSION : undefined);
    if (r.ok) {
      setExitReason(null);
      setState({ status: 'signedIn', user: r.data.user });
    }
    return r;
  }, []);

  const signOut = useCallback(async () => {
    // The cookie goes either way: the server clears it, and the page forgets the user.
    await api.auth.signOut();
    end(null);
  }, [end]);

  const signOutEverywhere = useCallback(async () => {
    const r = await api.auth.signOutEverywhere();
    if (r.ok) end('signedOutEverywhere');
    else if (r.code === 'SIGNED_OUT') end('expired');
    return r;
  }, [end]);

  const deleteAccount = useCallback(async () => {
    const r = await api.auth.deleteAccount();
    if (r.ok) end('deleted');
    else if (r.code === 'SIGNED_OUT') end('expired');
    return r;
  }, [end]);

  const expire = useCallback(() => end('expired'), [end]);
  const refreshCredits = useCallback(() => setCreditsAsk((n) => n + 1), []);

  const value = useMemo<SessionValue>(
    () => ({
      state,
      exitReason,
      retry,
      verifyCode,
      signOut,
      signOutEverywhere,
      deleteAccount,
      expire,
      credits: signedIn ? credits : null,
      refreshCredits,
    }),
    [
      state,
      signedIn,
      exitReason,
      retry,
      verifyCode,
      signOut,
      signOutEverywhere,
      deleteAccount,
      expire,
      credits,
      refreshCredits,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
