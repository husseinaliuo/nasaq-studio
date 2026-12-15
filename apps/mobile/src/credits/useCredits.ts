import type { CreditsResponse } from '@nasaq/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { api, errorMessage, useSession } from '@/session';

export type CreditsState =
  | { status: 'loading' }
  | { status: 'ready'; data: CreditsResponse }
  | { status: 'error'; message: string; data?: CreditsResponse };

/**
 * The balance and its history, read again each time the screen comes back into view, so a
 * video started elsewhere shows at once. A failed read keeps the last numbers on screen.
 */
export function useCredits(): CreditsState & { reload: () => void } {
  const { expire } = useSession();
  const [state, setState] = useState<CreditsState>({ status: 'loading' });
  const last = useRef<CreditsResponse | undefined>(undefined);

  const load = useCallback(() => {
    let alive = true;
    void (async () => {
      const r = await api.credits.get();
      if (!alive) return;
      if (r.ok) {
        last.current = r.data;
        setState({ status: 'ready', data: r.data });
      } else if (r.code === 'SIGNED_OUT') {
        await expire();
      } else {
        setState({ status: 'error', message: errorMessage(r.code), data: last.current });
      }
    })();
    return () => {
      alive = false;
    };
  }, [expire]);

  useFocusEffect(load);

  const reload = useCallback(() => {
    setState(last.current ? { status: 'ready', data: last.current } : { status: 'loading' });
    load();
  }, [load]);

  return { ...state, reload };
}
