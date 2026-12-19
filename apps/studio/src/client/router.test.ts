import { describe, expect, it } from 'vitest';
import { matchRoute, safeNext } from './router';

describe('matchRoute', () => {
  it('knows each page by its address, with or without a slash at the end', () => {
    expect(matchRoute('/')).toEqual({ page: 'home' });
    expect(matchRoute('/sign-in')).toEqual({ page: 'sign-in' });
    expect(matchRoute('/delete-account/')).toEqual({ page: 'delete-account' });
    expect(matchRoute('/help')).toEqual({ page: 'help' });
    expect(matchRoute('/status')).toEqual({ page: 'status' });
    expect(matchRoute('/admin')).toEqual({ page: 'admin' });
  });

  it('treats any other address as a page that does not exist', () => {
    // The pages that made videos on the site are gone: the app makes them now.
    for (const path of ['/nope', '/new', '/account', '/project/p1', '/video/g1', '/report/g1']) {
      expect(matchRoute(path)).toEqual({ page: 'not-found' });
    }
  });
});

describe('safeNext', () => {
  it('keeps a page of this site to come back to after signing in', () => {
    expect(safeNext('/delete-account')).toBe('/delete-account');
    expect(safeNext('/admin?tab=users')).toBe('/admin?tab=users');
  });

  it('goes home instead of anywhere else', () => {
    for (const next of [
      null,
      '',
      'new',
      'https://example.com',
      '//example.com',
      '/\\example.com',
    ]) {
      expect(safeNext(next)).toBe('/');
    }
  });
});
