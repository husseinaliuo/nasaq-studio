import type { Result } from '@nasaq/api';
import { useEffect, useState } from 'react';

export type CallState<T> =
  | { kind: 'loading' }
  | { kind: 'error'; network: boolean }
  /** `at`: when the answer came, for "last updated". */
  | { kind: 'ready'; data: T; at: number };

/**
 * Runs a call when the page opens and each time the key changes; reload() runs it again. The
 * call itself is new on every render, so only the key says when it is a new one. What was shown
 * stays on the screen while the next answer comes (`busy`), so a reload never empties the page.
 */
export function useCall<T>(run: () => Promise<Result<T>>, key: string) {
  const [state, setState] = useState<CallState<T>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [answered, setAnswered] = useState<string | null>(null);
  const asking = `${attempt}:${key}`;
  useEffect(() => {
    let live = true;
    const asked = `${attempt}:${key}`;
    void run().then((r) => {
      if (!live) return;
      setState(
        r.ok
          ? { kind: 'ready', data: r.data, at: Date.now() }
          : { kind: 'error', network: r.code === 'network' },
      );
      setAnswered(asked);
    });
    return () => {
      live = false;
    };
  }, [key, attempt]);
  return { state, busy: answered !== asking, reload: () => setAttempt((a) => a + 1) };
}
