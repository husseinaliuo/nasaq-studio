import type { CharacterView } from '@nasaq/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { api, projectErrorMessage, useSession } from '@/session';

export type CharactersState =
  | { status: 'loading' }
  | { status: 'ready'; characters: CharacterView[] }
  | { status: 'error'; message: string; characters?: CharacterView[] };

/**
 * The user's saved characters, read again each time the screen comes back into view so one
 * added a moment ago is already there. A failed read keeps the last list.
 */
export function useCharacters(): CharactersState & { reload: () => void } {
  const { expire } = useSession();
  const [state, setState] = useState<CharactersState>({ status: 'loading' });
  const last = useRef<CharacterView[] | undefined>(undefined);

  const load = useCallback(() => {
    let alive = true;
    void (async () => {
      const r = await api.characters.list();
      if (!alive) return;
      if (r.ok) {
        last.current = r.data.characters;
        setState({ status: 'ready', characters: r.data.characters });
      } else if (r.code === 'SIGNED_OUT') {
        await expire();
      } else {
        setState({
          status: 'error',
          message: projectErrorMessage(r.code),
          characters: last.current,
        });
      }
    })();
    return () => {
      alive = false;
    };
  }, [expire]);

  useFocusEffect(load);

  const reload = useCallback(() => {
    setState(last.current ? { status: 'ready', characters: last.current } : { status: 'loading' });
    load();
  }, [load]);

  return { ...state, reload };
}
