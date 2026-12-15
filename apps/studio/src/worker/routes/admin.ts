import {
  GRANT_MAX_CREDITS,
  isStaffRole,
  STAFF_CAN,
  type AdminAuditEntry,
  type AdminJob,
  type AdminOverview,
  type AdminReport,
  type AdminUserDetail,
  type AdminUserRow,
  type StaffRole,
} from '@nasaq/api';
import { Hono, type Context } from 'hono';
import { sql } from '../budget';
import { AdminError, AdminService } from '../admin/service';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { sessionToken, type AuthSecrets } from './auth';
import { VIDEO_LINK_HOURS, mediaLink } from './media';

/*
 * /api/admin (task 1.8): the team's panel. Every route checks the caller's role on the server;
 * a role is set by hand in the database (see the README), never from the app.
 */

export function createAdminRoutes(options: { now?: () => number } = {}) {
  const admin = new Hono<{ Bindings: Env }>();
  const now = options.now ?? Date.now;

  async function staff(c: Context, roles: readonly StaffRole[]) {
    const env = c.env as Env & AuthSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return { error: c.json({ error: { code: 'NOT_CONFIGURED' } }, 503) };
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return { error: c.json({ error: { code: 'SIGNED_OUT' } }, 401) };
    if (!isStaffRole(user.role) || !roles.includes(user.role)) {
      return { error: c.json({ error: { code: 'FORBIDDEN' } }, 403) };
    }
    return { user, secret: env.AUTH_SECRET, service: new AdminService({ db, now }) };
  }

  const anyStaff = ['support', 'moderator', 'admin'] as const;

  admin.get('/me', async (c) => {
    const s = await staff(c, anyStaff);
    if ('error' in s) return s.error;
    return c.json({ role: s.user.role as StaffRole });
  });

  admin.get('/overview', async (c) => {
    const s = await staff(c, anyStaff);
    if ('error' in s) return s.error;
    return c.json<{ overview: AdminOverview }>({ overview: await s.service.overview() });
  });

  admin.get('/users', async (c) => {
    const s = await staff(c, STAFF_CAN.accounts);
    if ('error' in s) return s.error;
    return c.json<{ users: AdminUserRow[] }>({ users: await s.service.users(c.req.query('q')) });
  });

  admin.get('/users/:id', async (c) => {
    const s = await staff(c, STAFF_CAN.accounts);
    if ('error' in s) return s.error;
    const user = await s.service.user(c.req.param('id'));
    if (!user) return c.json({ error: { code: 'USER_NOT_FOUND' } }, 404);
    return c.json<{ user: AdminUserDetail }>({ user });
  });

  admin.get('/reports', async (c) => {
    const s = await staff(c, STAFF_CAN.reports);
    if ('error' in s) return s.error;
    const status = c.req.query('status') === 'reviewed' ? 'reviewed' : 'open';
    const origin = new URL(c.req.url).origin;
    const at = now();
    const rows = await s.service.reports(status);
    const reports: AdminReport[] = await Promise.all(
      rows.map(async ({ report, generation: g, ownerPhone, ownerStatus }) => ({
        ...report,
        generation: g
          ? {
              id: g.id,
              ownerId: g.userId,
              ownerPhone: ownerPhone ?? '',
              ownerStatus,
              status: g.status,
              hidden: Boolean(g.hiddenAt),
              prompt: g.videoPrompt,
              ...(g.videoKey && !g.hiddenAt
                ? {
                    videoUrl: await mediaLink(origin, g.videoKey, s.secret, at, VIDEO_LINK_HOURS),
                  }
                : {}),
            }
          : null,
      })),
    );
    return c.json<{ reports: AdminReport[] }>({ reports });
  });

  admin.post('/reports/:id/decision', async (c) => {
    const s = await staff(c, STAFF_CAN.reports);
    if ('error' in s) return s.error;
    const body = (await c.req.json().catch(() => null)) as { decision?: unknown } | null;
    const decision = body?.decision;
    if (decision !== 'dismiss' && decision !== 'hide') {
      return c.json({ error: { code: 'INVALID_DECISION' } }, 400);
    }
    try {
      await s.service.decide(s.user.id, c.req.param('id'), decision);
    } catch (err) {
      if (err instanceof AdminError) return c.json({ error: { code: err.code } }, 404);
      throw err;
    }
    return c.json({ ok: true });
  });

  admin.post('/users/:id/status', async (c) => {
    const s = await staff(c, STAFF_CAN.suspend);
    if ('error' in s) return s.error;
    const body = (await c.req.json().catch(() => null)) as {
      status?: unknown;
      reason?: unknown;
    } | null;
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (
      (body?.status !== 'active' && body?.status !== 'suspended') ||
      !reason ||
      reason.length > 300
    ) {
      return c.json({ error: { code: 'INVALID_STATUS' } }, 400);
    }
    if (c.req.param('id') === s.user.id) {
      return c.json({ error: { code: 'CANNOT_SUSPEND_STAFF' } }, 409);
    }
    try {
      await s.service.setStatus(s.user.id, c.req.param('id'), body.status, reason);
    } catch (err) {
      if (err instanceof AdminError) {
        return c.json({ error: { code: err.code } }, err.code === 'USER_NOT_FOUND' ? 404 : 409);
      }
      throw err;
    }
    return c.json({ ok: true });
  });

  admin.post('/users/:id/credits', async (c) => {
    const s = await staff(c, STAFF_CAN.credits);
    if ('error' in s) return s.error;
    const body = (await c.req.json().catch(() => null)) as {
      amount?: unknown;
      reason?: unknown;
    } | null;
    const amount = body?.amount;
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (
      typeof amount !== 'number' ||
      !Number.isInteger(amount) ||
      amount < 1 ||
      amount > GRANT_MAX_CREDITS ||
      !reason ||
      reason.length > 300
    ) {
      return c.json({ error: { code: 'INVALID_GRANT' } }, 400);
    }
    try {
      const balance = await s.service.grantCredits(s.user.id, c.req.param('id'), amount, reason);
      return c.json({ balance });
    } catch (err) {
      if (err instanceof AdminError) return c.json({ error: { code: err.code } }, 404);
      throw err;
    }
  });

  admin.get('/jobs', async (c) => {
    const s = await staff(c, STAFF_CAN.jobs);
    if ('error' in s) return s.error;
    return c.json<{ jobs: AdminJob[] }>({ jobs: await s.service.jobs() });
  });

  admin.get('/audit', async (c) => {
    const s = await staff(c, STAFF_CAN.audit);
    if ('error' in s) return s.error;
    return c.json<{ entries: AdminAuditEntry[] }>({ entries: await s.service.audit() });
  });

  return admin;
}
