import {
  SECURITY_ALERT_EVENTS_PER_HOUR,
  type AdminAnnouncement,
  type AdminReport,
  type AdminSecurity,
  type AdminStats,
} from '@nasaq/api';
import { formatDateTime, t } from '@nasaq/i18n';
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
type Call = { path: string; method: string; body?: unknown };

/** A fake server: each path answers from the table; calls are kept to check what was sent. */
function serve(table: Record<string, Answer | ((call: Call) => Answer)>) {
  const calls: Call[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'https://x');
    const path = `${url.pathname}${url.search}`;
    const call: Call = {
      path,
      method: init?.method ?? 'GET',
      ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
    };
    calls.push(call);
    const entry = table[path] ?? table[url.pathname];
    const answer = typeof entry === 'function' ? entry(call) : entry;
    if (!answer) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    return Response.json(answer.body, { status: answer.status ?? 200 });
  });
  return calls;
}

const DAYS = [
  '2026-12-10',
  '2026-12-11',
  '2026-12-12',
  '2026-12-13',
  '2026-12-14',
  '2026-12-15',
  '2026-12-16',
];

/** The numbers of a quiet week; `money` only as an admin gets them. */
function stats(withMoney: boolean, period: 7 | 30 = 7): { stats: AdminStats } {
  return {
    stats: {
      period,
      today: '2026-12-16',
      days: DAYS.map((day, i) => ({
        day,
        videosDone: i === 6 ? 4 : i === 5 ? 2 : 1,
        videosFailed: i === 6 ? 1 : 0,
        scenarios: 2,
        newAccounts: i === 6 ? 3 : 1,
        ...(withMoney
          ? {
              creditsSpent: i === 6 ? 92 : 23,
              costUsd: { userVideos: i === 6 ? 2.4 : 0.6, scenarios: 0.01, tests: i === 6 ? 1 : 0 },
            }
          : {}),
      })),
      now: { running: 1, stuck: 1, openReports: 2, accounts: 12 },
      videos: {
        total: 12,
        done: 11,
        failed: 1,
        avgMinutes: 3.4,
        avgSeconds: 5,
        byTemplate: [
          { templateId: 'tahshish', count: 8 },
          { templateId: 'talking', count: 4 },
        ],
        failures: [{ reason: 'timed_out', count: 1 }],
      },
      scenarios: {
        total: 14,
        avgWriteSeconds: 21.6,
        byTemplate: [{ templateId: 'tahshish', count: 14, avgWriteSeconds: 21.6 }],
      },
      ...(withMoney
        ? {
            money: {
              budget: {
                totalUsd: 15,
                usedUsd: 13.98,
                leftUsd: 1.02,
                userVideosUsd: 6.6,
                testsUsd: 7.38,
                secondsLeft: 8,
              },
              videoCostUsd: { average: 0.6, perSecond: 0.12 },
              credits: { trial: 32, granted: 50, spent: 230, held: 23, inAccounts: 41 },
            },
          }
        : {}),
    },
  };
}

const NOTICE: AdminAnnouncement = {
  id: 'a1',
  kind: 'notice',
  audience: 'all',
  title: 'صار عدنا قالب جديد',
  body: 'جرّب قالب العرس هسه',
  screen: 'new',
  status: 'sent',
  phones: 3,
  accepted: 3,
  failed: 0,
  senderPhone: '0770 000 0001',
  createdAt: '2026-12-16T09:00:00.000Z',
  finishedAt: '2026-12-16T09:00:01.000Z',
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
    // After signing in, back to the panel.
    expect(screen.getByRole('link', { name: t('admin.signIn') }).getAttribute('href')).toBe(
      '/sign-in?next=%2Fadmin',
    );
    cleanup();
    vi.restoreAllMocks();
    serve({ '/api/admin/me': { status: 403, body: { error: { code: 'FORBIDDEN' } } } });
    render(<AdminPage />);
    expect(await screen.findByText(t('admin.forbidden'))).toBeTruthy();
  });

  it('shows a moderator the counts and the reports, but no money, accounts or notifications', async () => {
    serve({
      '/api/admin/me': { body: { role: 'moderator' } },
      '/api/admin/stats': { body: stats(false) },
    });
    render(<AdminPage />);
    expect(await screen.findByText(t('admin.numbers.tiles.videos'))).toBeTruthy();
    expect(screen.getByText(t('admin.numbers.tiles.failed'))).toBeTruthy();
    expect(screen.getByText(t('admin.numbers.now.stuck', { count: 1 }))).toBeTruthy();
    expect(screen.getByText(t('admin.numbers.now.openReports', { count: 2 }))).toBeTruthy();
    expect(screen.getByText(t('admin.numbers.failures.timed_out'))).toBeTruthy();
    expect(screen.getByText('مقطع تحشيش')).toBeTruthy();
    expect(screen.queryByText(t('admin.numbers.budget.title'))).toBeNull();
    expect(screen.queryByText(t('admin.numbers.tiles.cost'))).toBeNull();
    expect(screen.queryByText(t('admin.numbers.costSplit'))).toBeNull();
    expect(screen.queryByText(t('admin.numbers.credits'))).toBeNull();
    const tabs = screen.getByRole('navigation');
    expect(within(tabs).getByText(t('admin.tabs.reports'))).toBeTruthy();
    expect(within(tabs).queryByText(t('admin.tabs.users'))).toBeNull();
    expect(within(tabs).queryByText(t('admin.tabs.audit'))).toBeNull();
    expect(within(tabs).queryByText(t('admin.tabs.announce'))).toBeNull();
    expect(within(tabs).queryByText(t('admin.tabs.security'))).toBeNull();
  });

  it('shows an admin the budget, what was spent and the credits, for the period chosen', async () => {
    const calls = serve({
      '/api/admin/me': { body: { role: 'admin' } },
      '/api/admin/stats?days=7': { body: stats(true) },
      '/api/admin/stats?days=30': { body: stats(true, 30) },
    });
    render(<AdminPage />);
    expect(await screen.findByText(t('admin.numbers.budget.title'))).toBeTruthy();
    expect(screen.getByText(t('admin.numbers.budget.left', { amount: '1.02' }))).toBeTruthy();
    // 93% of it is used: the panel says so, and how to raise it.
    expect(screen.getByText(t('admin.numbers.budget.low'))).toBeTruthy();
    expect(screen.getByText(t('admin.numbers.budget.raise'))).toBeTruthy();
    expect(screen.getByRole('meter').getAttribute('aria-valuetext')).toBe(
      t('admin.numbers.budget.share', { share: 93 }),
    );
    expect(document.body.textContent).toContain(
      t('admin.numbers.budget.secondsLeft', { seconds: 8 }),
    );
    expect(screen.getByText(t('admin.numbers.tiles.cost'))).toBeTruthy();
    expect(screen.getByText(t('admin.numbers.usd', { amount: '0.60' }))).toBeTruthy();
    expect(
      screen.getByText(
        t('admin.numbers.costSplitTotal', {
          amount: '7.07',
          period: t('admin.numbers.periodName.7'),
        }),
      ),
    ).toBeTruthy();
    expect(screen.getByText(t('admin.numbers.inAccounts'))).toBeTruthy();

    const month = screen.getByRole('button', { name: t('admin.numbers.periods.30') });
    expect(month.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(month);
    expect(
      await screen.findByText(
        t('admin.numbers.costSplitTotal', {
          amount: '7.07',
          period: t('admin.numbers.periodName.30'),
        }),
      ),
    ).toBeTruthy();
    expect(month.getAttribute('aria-pressed')).toBe('true');
    expect(calls.map((c) => c.path)).toContain('/api/admin/stats?days=30');
  });

  it('shows the days of a chart as a table too, and reads out a day picked with the keys', async () => {
    serve({
      '/api/admin/me': { body: { role: 'moderator' } },
      '/api/admin/stats': { body: stats(false) },
    });
    render(<AdminPage />);
    const plot = await screen.findByRole('group', { name: t('admin.numbers.videosChart') });
    fireEvent.focus(plot);
    fireEvent.keyDown(plot, { key: 'ArrowRight' });
    expect(document.body.textContent).toContain(
      t('admin.numbers.chart.value', { label: t('admin.numbers.done'), value: '2' }),
    );

    fireEvent.click(
      screen.getAllByRole('button', { name: t('admin.numbers.chart.showTable') })[0]!,
    );
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(DAYS.length + 1);
  });

  it('sends a notification only after the admin confirms it, named, and lists it', async () => {
    let sent = false;
    const calls = serve({
      '/api/admin/me': { body: { role: 'admin' } },
      '/api/admin/stats': { body: stats(true) },
      '/api/admin/announcements/reach': { body: { reach: { phones: 3, accounts: 2 } } },
      '/api/admin/announcements': (call) => {
        if (call.method !== 'POST') return { body: { announcements: sent ? [NOTICE] : [] } };
        sent = true;
        return { body: { announcement: NOTICE } };
      },
    });
    render(<AdminPage />);
    fireEvent.click(await screen.findByText(t('admin.tabs.announce')));
    expect(await screen.findByText(t('admin.announce.historyEmpty'))).toBeTruthy();
    expect(
      await screen.findByText(t('admin.announce.reach', { phones: 3, accounts: 2 })),
    ).toBeTruthy();
    expect(calls.map((c) => c.path)).toContain(
      '/api/admin/announcements/reach?kind=notice&audience=all',
    );

    // Nothing written yet: it says what is missing and asks nothing.
    fireEvent.click(screen.getByRole('button', { name: t('admin.announce.send') }));
    expect(screen.getByText(t('admin.announce.needTitle'))).toBeTruthy();
    expect(screen.getByText(t('admin.announce.needBody'))).toBeTruthy();

    fireEvent.change(screen.getByLabelText(t('admin.announce.title')), {
      target: { value: NOTICE.title },
    });
    fireEvent.change(screen.getByLabelText(t('admin.announce.body')), {
      target: { value: NOTICE.body },
    });
    fireEvent.click(screen.getByLabelText(t('admin.announce.screens.new')));
    expect(screen.queryByText(t('admin.announce.needTitle'))).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: t('admin.announce.send') }));
    expect(
      screen.getByText(t('admin.announce.confirm', { title: NOTICE.title, phones: 3 })),
    ).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: t('admin.announce.confirmSend') }));
    expect(
      await screen.findByText(t('admin.announce.sent', { accepted: 3, phones: 3 })),
    ).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post).toMatchObject({
      path: '/api/admin/announcements',
      body: {
        kind: 'notice',
        audience: 'all',
        title: NOTICE.title,
        body: NOTICE.body,
        screen: 'new',
      },
    });
    expect((post?.body as { id: string }).id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText(NOTICE.title)).toBeTruthy();
    expect((screen.getByLabelText(t('admin.announce.title')) as HTMLInputElement).value).toBe('');
  });

  it('says a message is still going out when the server is still sending it', async () => {
    serve({
      '/api/admin/me': { body: { role: 'admin' } },
      '/api/admin/stats': { body: stats(true) },
      '/api/admin/announcements/reach': { body: { reach: { phones: 3, accounts: 2 } } },
      '/api/admin/announcements': (call) =>
        call.method === 'POST'
          ? { body: { announcement: { ...NOTICE, status: 'sending', accepted: 0 } } }
          : { body: { announcements: [] } },
    });
    render(<AdminPage />);
    fireEvent.click(await screen.findByText(t('admin.tabs.announce')));
    await screen.findByText(t('admin.announce.reach', { phones: 3, accounts: 2 }));
    fireEvent.change(screen.getByLabelText(t('admin.announce.title')), {
      target: { value: NOTICE.title },
    });
    fireEvent.change(screen.getByLabelText(t('admin.announce.body')), {
      target: { value: NOTICE.body },
    });
    fireEvent.click(screen.getByRole('button', { name: t('admin.announce.send') }));
    fireEvent.click(screen.getByRole('button', { name: t('admin.announce.confirmSend') }));
    expect(await screen.findByText(t('admin.announce.stillSending'))).toBeTruthy();
    expect(screen.queryByText(t('admin.announce.sent', { accepted: 0, phones: 3 }))).toBeNull();
  });

  it('asks for the number of the one account, and says when no account has it', async () => {
    const calls = serve({
      '/api/admin/me': { body: { role: 'admin' } },
      '/api/admin/stats': { body: stats(true) },
      '/api/admin/announcements/reach': (call) =>
        call.path.endsWith('phone=9647701234567')
          ? { status: 404, body: { error: { code: 'USER_NOT_FOUND' } } }
          : { body: { reach: { phones: 1, accounts: 1 } } },
      '/api/admin/announcements': { body: { announcements: [] } },
    });
    render(<AdminPage />);
    fireEvent.click(await screen.findByText(t('admin.tabs.announce')));
    fireEvent.click(await screen.findByLabelText(t('admin.announce.audiences.user')));
    const phone = screen.getByLabelText(t('admin.announce.phone'));
    fireEvent.blur(phone);
    expect(screen.getByText(t('admin.announce.needPhone'))).toBeTruthy();

    fireEvent.change(phone, { target: { value: '0770 123 4567' } });
    expect(screen.queryByText(t('admin.announce.needPhone'))).toBeNull();
    expect(await screen.findByText(t('admin.announce.errors.USER_NOT_FOUND'))).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: t('admin.announce.send') }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.change(phone, { target: { value: '07801234567' } });
    expect(
      await screen.findByText(t('admin.announce.reach', { phones: 1, accounts: 1 })),
    ).toBeTruthy();
    expect(calls.map((c) => c.path)).toContain(
      '/api/admin/announcements/reach?kind=notice&audience=user&phone=9647801234567',
    );
  });

  it('hides a reported video only after the moderator confirms', async () => {
    let decided = false;
    const calls = serve({
      '/api/admin/me': { body: { role: 'moderator' } },
      '/api/admin/stats': { body: stats(false) },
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
      '/api/admin/stats': { body: stats(false) },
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
      '/api/admin/stats': { body: stats(false) },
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
      '/api/admin/stats': { body: stats(false) },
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
    expect(screen.queryByText(t('admin.tabs.security'))).toBeNull();
    fireEvent.click(await screen.findByText(t('admin.tabs.jobs')));
    expect(
      await screen.findByText(`${t('admin.jobs.failed')}: ${t('generation.failed.timed_out')}`),
    ).toBeTruthy();
    expect(screen.getByText(t('admin.jobs.model', { model: 'hf-wan-3.0-i2v' }))).toBeTruthy();
  });

  it('shows an admin the security log: the counts, each kind and the newest events', async () => {
    const security: AdminSecurity = {
      counts: { hour: 2, day: 5, week: 9 },
      byKind: [
        { kind: 'code_locked', day: 3, week: 6 },
        { kind: 'admin_forbidden', day: 2, week: 3 },
      ],
      events: [
        {
          id: 'e1',
          kind: 'admin_forbidden',
          createdAt: '2026-12-19T08:30:00.000Z',
          address: '203.0.113.9',
          phone: '0770 123 4567',
        },
        {
          id: 'e2',
          kind: 'code_locked',
          createdAt: '2026-12-19T08:00:00.000Z',
          phoneTail: '6543',
        },
      ],
      lastAlertAt: '2026-12-19T08:31:00.000Z',
    };
    serve({
      '/api/admin/me': { body: { role: 'admin' } },
      '/api/admin/stats': { body: stats(true) },
      '/api/admin/security': { body: { security } },
    });
    render(<AdminPage />);
    fireEvent.click(await screen.findByText(t('admin.tabs.security')));
    const week = (await screen.findByText(t('admin.security.counts.week'))).closest('.tile');
    expect(within(week as HTMLElement).getByText('9')).toBeTruthy();
    expect(
      screen.getByText(
        t('admin.security.lastAlert', { when: formatDateTime(new Date(security.lastAlertAt!)) }),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(t('admin.security.alertRule', { count: SECURITY_ALERT_EVENTS_PER_HOUR })),
    ).toBeTruthy();
    // Each kind in the table and again in the list of events.
    const table = screen.getByRole('table');
    expect(within(table).getByText(t('admin.security.kinds.code_locked'))).toBeTruthy();
    expect(screen.getAllByText(t('admin.security.kinds.admin_forbidden'))).toHaveLength(2);
    // Numbers stay left to right inside the Arabic line.
    const ltr = (text: string) => `\u2066${text}\u2069`;
    expect(
      screen.getByText(
        `${t('admin.security.account', { phone: ltr('0770 123 4567') })} · ${t(
          'admin.security.address',
          { address: ltr('203.0.113.9') },
        )}`,
      ),
    ).toBeTruthy();
    expect(screen.getByText(t('admin.security.phoneTail', { tail: ltr('6543') }))).toBeTruthy();
  });

  it('says so when the security log is empty and no alert went out', async () => {
    serve({
      '/api/admin/me': { body: { role: 'admin' } },
      '/api/admin/stats': { body: stats(true) },
      '/api/admin/security': {
        body: { security: { counts: { hour: 0, day: 0, week: 0 }, byKind: [], events: [] } },
      },
    });
    render(<AdminPage />);
    fireEvent.click(await screen.findByText(t('admin.tabs.security')));
    expect(await screen.findByText(t('admin.security.empty'))).toBeTruthy();
    expect(screen.getByText(t('admin.security.noAlert'))).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
