import type { Result } from '@nasaq/api';
import { useEffect, useState } from 'react';

export type CallState<T> =
  { kind: 'loading' } | { kind: 'error'; network: boolean } | { kind: 'ready'; data: T };

/**
 * Runs a call when the page opens and each time the key changes; reload() runs it again. The
 * call itself is new on every render, so only the key says when it is a new one.
 */
export function useCall<T>(run: () => Promise<Result<T>>, key: string) {
  const [state, setState] = useState<CallState<T>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void run().then((r) => {
      if (!live) return;
      setState(
        r.ok ? { kind: 'ready', data: r.data } : { kind: 'error', network: r.code === 'network' },
      );
    });
    return () => {
      live = false;
    };
  }, [key, attempt]);
  return { state, reload: () => setAttempt((a) => a + 1) };
}
