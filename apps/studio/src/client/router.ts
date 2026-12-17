import { useMemo, useSyncExternalStore, type MouseEvent } from 'react';

/**
 * A tiny router: the address bar is the state. Pages read the path and the query, and move
 * with navigate(); the browser's back button works as usual.
 */
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

/** The query string, for example ?next=/new on the sign-in page. */
export function useSearchParams(): URLSearchParams {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  return useMemo(() => new URLSearchParams(search), [search]);
}

/** Where the page is now, path and query, to come back to after signing in. */
export const here = () => `${window.location.pathname}${window.location.search}`;

export function navigate(path: string, { replace = false }: { replace?: boolean } = {}) {
  if (path === here()) return;
  if (replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  window.scrollTo({ top: 0 });
  listeners.forEach((listener) => listener());
}

/** Click handler for in-app links: keeps new-tab and modified clicks working. */
export function onLinkClick(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const href = event.currentTarget.getAttribute('href');
  if (!href?.startsWith('/')) return;
  event.preventDefault();
  navigate(href);
}

/** The pages of the site. */
export type Route =
  | { page: 'home' }
  | { page: 'new' }
  | { page: 'project'; id: string }
  | { page: 'video'; id: string }
  | { page: 'report'; id: string }
  | { page: 'consent' }
  | { page: 'sign-in' }
  | { page: 'account' }
  | { page: 'help' }
  | { page: 'status' }
  | { page: 'design' }
  | { page: 'admin' }
  | { page: 'not-found' };

const FIXED: Record<string, Route['page']> = {
  '/': 'home',
  '/new': 'new',
  '/consent': 'consent',
  '/sign-in': 'sign-in',
  '/account': 'account',
  '/help': 'help',
  '/status': 'status',
  '/design': 'design',
  '/admin': 'admin',
};

/** The ids the server gives projects and videos. Anything else is not a page. */
const ID = /^[A-Za-z0-9_-]{1,64}$/u;

export function matchRoute(pathname: string): Route {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/u, '') : pathname;
  const fixed = FIXED[path];
  if (fixed) return { page: fixed } as Route;
  const m = /^\/(project|video|report)\/([^/]+)$/u.exec(path);
  if (m) {
    let id: string;
    try {
      id = decodeURIComponent(m[2]!);
    } catch {
      return { page: 'not-found' };
    }
    if (ID.test(id)) return { page: m[1] as 'project' | 'video' | 'report', id };
  }
  return { page: 'not-found' };
}

/**
 * Where to go after signing in: only a path on this site, so a crafted link can't send the
 * user elsewhere.
 */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  return next;
}
