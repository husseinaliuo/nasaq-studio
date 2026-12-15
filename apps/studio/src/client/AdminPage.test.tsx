import type { AdminReport } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminPage } from './pages/AdminPage';

const REPORT: AdminReport = {
  id: 'r1',
  reason: 'violence',
  note: 'مشهد ضرب',
  status: 'open',
  createdAt: '2026-12-15T10:00:00.000Z',
  reporterPhone: '0770 123 4567',
  generation: {
    id: 'g1',
    ownerId: 'u2',
    ownerPhone: '0780 123 4567',
    ownerStatus: 'active',
    status: 'done',
    hidden: false,
    prompt: 'a man waits for the power',
    videoUrl: 'https://x/api/media/videos/g1.mp4?e=1&s=x',
  },
};

type Answer = { status?: number; body: unknown };

/** A fake server: each path answers from the table; calls are kept to check what was sent. */
function serve(table: Record<string, Answer | (() => Answer)>) {
  const calls: { path: string; method: string; body?: unknown }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'https://x');
    const path = `${url.pathname}${url.search}`;
    calls.push({
      path,
      method: init?.method ?? 'GET',
      ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
    });
    const entry = table[path] ?? table[url.pathname];
    const answer = typeof entry === 'function' ? entry() : entry;
    if (!answer) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    return Response.json(answer.body, { status: answer.status ?? 200 });
  });
  return calls;
}

const OVERVIEW = {
  overview: {
    users: { total: 12, newToday: 3 },
    videos: { today: 4, done: 9, failed: 1, running: 1 },
    openReports: 1,
    costUsd: { scenarios: 0.5, videos: 6.66, today: 1.2 },
    credits: { charged: 120, held: 14 },
  },
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the admin panel', () => {
  it('asks a signed-out visitor to sign in, and turns away an ordinary account', async () => {
    serve({ '/api/admin/me': { status: 401, body: { error: { code: 'SIGNED_OUT' } } } });
    render(<AdminPage />);
    expect(await screen.findByText(t('admin.signedOut'))).toBeTruthy();
    cleanup();
    vi.restoreAllMocks();
    serve({ '/api/admin/me': { status: 403, body: { error: { code: 'FORBIDDEN' } } } });
    render(<AdminPage />);
    expect(await screen.findByText(t('admin.forbidden'))).toBeTruthy();
  });

  it('shows a moderator the counts and the reports, but not the accounts', async () => {
    serve({
      '/api/admin/me': { body: { role: 'moderator' } },
      '/api/admin/overview': { body: OVERVIEW },
    });
    render(<AdminPage />);
    expect(await screen.findByText(t('admin.overview.costVideos'))).toBeTruthy();
    expect(screen.getByText(t('admin.overview.usd', { amount: '6.66' }))).toBeTruthy();
    const tabs = screen.getByRole('navigation');
    expect(within(tabs).getByText(t('admin.tabs.reports'))).toBeTruthy();
    expect(within(tabs).queryByText(t('admin.tabs.users'))).toBeNull();
    expect(within(tabs).queryByText(t('admin.tabs.audit'))).toBeNull();
  });

  it('hides a reported video only after the moderator confirms', async () => {
    let decided = false;
    const calls = serve({
      '/api/admin/me': { body: { role: 'moderator' } },
      '/api/admin/overview': { body: OVERVIEW },
      '/api/admin/reports': () => ({ body: { reports: decided ? [] : [REPORT] } }),
      '/api/admin/reports/r1/decision': () => {
        decided = true;
        return { body: { ok: true } };
      },
    });
    render(<AdminPage />);
    fireEvent.click(await screen.findByText(t('admin.tabs.reports')));
    expect(await screen.findByText(t('report.reasons.violence'))).toBeTruthy();
    expect(screen.getByText(t('admin.reports.note', { note: 'مشهد ضرب' }))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: t('admin.reports.hide') }));
    expect(screen.getByText(t('admin.reports.confirmHint'))).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith('/decision'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: t('admin.reports.confirmHide') }));
    expect(await screen.findByText(t('admin.reports.decided'))).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/decision'))).toMatchObject({
      method: 'POST',
      body: { decision: 'hide' },
    });
    expect(await screen.findByText(t('admin.reports.empty'))).toBeTruthy();
  });

  it('finds an account by its last digits and opens its credit history', async () => {
    const calls = serve({
      '/api/admin/me': { body: { role: 'admin' } },
      '/api/admin/overview': { body: OVERVIEW },
      '/api/admin/users': {
        body: {
          users: [
            {
              id: 'u1',
              phone: '0770 123 4567',
              role: 'user',
              status: 'active',
              balance: 2,
              createdAt: '2026-12-15T09:00:00.000Z',
            },
          ],
        },
      },
      '/api/admin/users/u1': {
        body: {
          user: {
            id: 'u1',
            phone: '0770 123 4567',
            role: 'user',
            status: 'active',
            balance: 2,
            createdAt: '2026-12-15T09:00:00.000Z',
            projects: 1,
            history: [
              {
                delta: 16,
                reason: 'trial',
                balanceAfter: 16,
                createdAt: '2026-12-15T09:00:00.000Z',
              },
            ],
            generations: [],
          },
        },
      },
    });
    render(<AdminPage />);
    fireEvent.click(await screen.findByText(t('admin.tabs.users')));
    fireEvent.change(await screen.findByLabelText(t('admin.users.searchLabel')), {
      target: { value: '4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('admin.users.search') }));
    expect(await screen.findByText('0770 123 4567')).toBeTruthy();
    expect(calls.some((c) => c.path === '/api/admin/users?q=4567')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: t('admin.users.open') }));
    expect(await screen.findByText(t('admin.users.projects', { count: 1 }))).toBeTruthy();
    expect(screen.getByText('trial')).toBeTruthy();
    expect(screen.getByText(t('admin.users.noVideos'))).toBeTruthy();
  });

  it('stops the owner of a reported video only with a reason and a second press', async () => {
    const calls = serve({
      '/api/admin/me': { body: { role: 'moderator' } },
      '/api/admin/overview': { body: OVERVIEW },
      '/api/admin/reports': { body: { reports: [REPORT] } },
      '/api/admin/users/u2/status': { body: { ok: true } },
    });
    render(<AdminPage />);
    fireEvent.click(await screen.findByText(t('admin.tabs.reports')));
    fireEvent.click(await screen.findByRole('button', { name: t('admin.account.suspend') }));
    fireEvent.click(screen.getByRole('button', { name: t('admin.account.confirmSuspend') }));
    expect(await screen.findByText(t('admin.account.needReason'))).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith('/status'))).toBe(false);

    fireEvent.change(screen.getByLabelText(t('admin.account.reasonLabel')), {
      target: { value: 'عنف متكرر' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('admin.account.confirmSuspend') }));
    expect(await screen.findByText(t('admin.reports.decided'))).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/status'))).toMatchObject({
      method: 'POST',
      body: { status: 'suspended', reason: 'عنف متكرر' },
    });
  });

  it('shows support the videos that failed, with what went wrong', async () => {
    serve({
      '/api/admin/me': { body: { role: 'support' } },
      '/api/admin/overview': { body: OVERVIEW },
      '/api/admin/jobs': {
        body: {
          jobs: [
            {
              id: 'g9',
              ownerPhone: '0770 123 4567',
              status: 'failed',
              stuck: false,
              failure: 'timed_out',
              videoModel: 'hf-wan-3.0-i2v',
              credits: 23,
              costUsd: 0,
              createdAt: '2026-12-15T09:00:00.000Z',
            },
          ],
        },
      },
    });
    render(<AdminPage />);
    expect(screen.queryByText(t('admin.tabs.reports'))).toBeNull();
    fireEvent.click(await screen.findByText(t('admin.tabs.jobs')));
    expect(
      await screen.findByText(`${t('admin.jobs.failed')}: ${t('generation.failed.timed_out')}`),
    ).toBeTruthy();
    expect(screen.getByText(t('admin.jobs.model', { model: 'hf-wan-3.0-i2v' }))).toBeTruthy();
  });
});
