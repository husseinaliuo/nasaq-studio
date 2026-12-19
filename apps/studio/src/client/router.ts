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

/** The pages of the site. Videos are made in the app; the site tells what the app does. */
export type Route =
  | { page: 'home' }
  | { page: 'sign-in' }
  | { page: 'delete-account' }
  | { page: 'help' }
  | { page: 'status' }
  | { page: 'design' }
  | { page: 'admin' }
  | { page: 'not-found' };

const FIXED: Record<string, Route['page']> = {
  '/': 'home',
  '/sign-in': 'sign-in',
  '/delete-account': 'delete-account',
  '/help': 'help',
  '/status': 'status',
  '/design': 'design',
  '/admin': 'admin',
};

export function matchRoute(pathname: string): Route {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/u, '') : pathname;
  return { page: FIXED[path] ?? 'not-found' };
}

/**
 * Where to go after signing in: only a path on this site, so a crafted link can't send the
 * user elsewhere.
 */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  return next;
}
