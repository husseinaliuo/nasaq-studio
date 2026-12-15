import type { ProjectSummary } from '@nasaq/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { api, projectErrorMessage, useSession } from '@/session';

export type ProjectsState =
  | { status: 'loading' }
  | { status: 'ready'; projects: ProjectSummary[] }
  | { status: 'error'; message: string; projects?: ProjectSummary[] };

/**
 * Every scenario the user wrote, newest first, read again each time the screen comes back into
 * view so one written a moment ago is already there. A failed read keeps the last list.
 */
export function useProjects(): ProjectsState & { reload: () => void } {
  const { expire } = useSession();
  const [state, setState] = useState<ProjectsState>({ status: 'loading' });
  const last = useRef<ProjectSummary[] | undefined>(undefined);

  const load = useCallback(() => {
    let alive = true;
    void (async () => {
      const r = await api.projects.list();
      if (!alive) return;
      if (r.ok) {
        last.current = r.data.projects;
        setState({ status: 'ready', projects: r.data.projects });
      } else if (r.code === 'SIGNED_OUT') {
        await expire();
      } else {
        setState({ status: 'error', message: projectErrorMessage(r.code), projects: last.current });
      }
    })();
    return () => {
      alive = false;
    };
  }, [expire]);

  useFocusEffect(load);

  const reload = useCallback(() => {
    setState(last.current ? { status: 'ready', projects: last.current } : { status: 'loading' });
    load();
  }, [load]);

  return { ...state, reload };
}
