import { describe, expect, it } from 'vitest';
import { matchRoute, safeNext } from './router';

describe('matchRoute', () => {
  it('knows each page by its address, with or without a slash at the end', () => {
    expect(matchRoute('/')).toEqual({ page: 'home' });
    expect(matchRoute('/new')).toEqual({ page: 'new' });
    expect(matchRoute('/sign-in')).toEqual({ page: 'sign-in' });
    expect(matchRoute('/account/')).toEqual({ page: 'account' });
    expect(matchRoute('/consent')).toEqual({ page: 'consent' });
    expect(matchRoute('/status')).toEqual({ page: 'status' });
    expect(matchRoute('/admin')).toEqual({ page: 'admin' });
  });

  it('reads the id of a project, a video and a report', () => {
    expect(matchRoute('/project/p_1-A')).toEqual({ page: 'project', id: 'p_1-A' });
    expect(matchRoute('/video/g1')).toEqual({ page: 'video', id: 'g1' });
    expect(matchRoute('/report/g1/')).toEqual({ page: 'report', id: 'g1' });
  });

  it('treats any other address as a page that does not exist', () => {
    for (const path of [
      '/nope',
      '/project',
      '/project/a/b',
      '/video/a.b',
      '/video/%E0%A4%A',
      `/video/${'x'.repeat(65)}`,
    ]) {
      expect(matchRoute(path)).toEqual({ page: 'not-found' });
    }
  });
});

describe('safeNext', () => {
  it('keeps a page of this site to come back to after signing in', () => {
    expect(safeNext('/new')).toBe('/new');
    expect(safeNext('/project/p1?from=home')).toBe('/project/p1?from=home');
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
