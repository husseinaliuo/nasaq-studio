import {
  SECURITY_ALERT_EVENTS_PER_HOUR,
  SECURITY_EVENT_DAYS,
  SECURITY_EVENTS_SHOWN,
  isSecurityEventKind,
  type AdminSecurity,
  type AdminSecurityEvent,
  type SecurityEventKind,
} from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { t } from '@nasaq/i18n';
import { displayPhone } from '../auth/phone';
import { PUSH_CHANNELS, type PushService } from '../push/service';

/*
 * The security log (the owner's security review, 19 Dec 2026): what looked like an attack, kept
 * 30 days for the admins' Security tab. Too many events in an hour, or the SMS ceiling, sends one
 * alert to the admins' phones through the app, at most once an hour. Nothing here costs money:
 * the rows live in our own database and the alert goes through Expo, like a finished video's.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface SecurityEvent {
  kind: SecurityEventKind;
  /** The network address the request came from. */
  address?: string | undefined;
  /** The signed-in account, when there was one. */
  userId?: string | undefined;
  /** A number that asked for a sign-in code (9647701234567): only its last 4 digits are kept. */
  phone?: string | undefined;
}

interface EventRow {
  id: string;
  kind: string;
  address: string | null;
  phone_tail: string | null;
  account_phone: string | null;
  created_at: string;
}

export class SecurityLog {
  private readonly now: () => number;
  constructor(
    private readonly d: {
      db: SqlDatabase;
      /** Sends the alerts; without it, events are only kept. */
      push?: PushService | undefined;
      now?: (() => number) | undefined;
    },
  ) {
    this.now = d.now ?? Date.now;
  }

  private iso(ms = this.now()) {
    return new Date(ms).toISOString();
  }

  /** Keeps one event, then alerts the admins if the last hour holds too many. */
  async record(event: SecurityEvent): Promise<void> {
    await this.d.db
      .prepare(
        `INSERT INTO security_events (id, kind, address, user_id, phone_tail, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(
        crypto.randomUUID(),
        event.kind,
        event.address ?? null,
        event.userId ?? null,
        event.phone ? event.phone.slice(-4) : null,
        this.iso(),
      )
      .run();
    await this.alertIfNeeded(event.kind);
  }

  private async eventsSince(ms: number): Promise<number> {
    const row = await this.d.db
      .prepare('SELECT COUNT(*) AS n FROM security_events WHERE created_at > ?1')
      .bind(this.iso(ms))
      .first<{ n: number }>();
    return row?.n ?? 0;
  }

  /**
   * One notification to every admin's phones when the last hour holds
   * SECURITY_ALERT_EVENTS_PER_HOUR events, or at once for the SMS ceiling; never twice in an
   * hour. Returns whether an alert was sent.
   */
  async alertIfNeeded(kind: SecurityEventKind): Promise<boolean> {
    if (!this.d.push) return false;
    const at = this.now();
    const events = await this.eventsSince(at - HOUR_MS);
    if (kind !== 'sms_cap' && events < SECURITY_ALERT_EVENTS_PER_HOUR) return false;
    const recent = await this.d.db
      .prepare('SELECT 1 AS yes FROM security_alerts WHERE created_at > ?1 LIMIT 1')
      .bind(this.iso(at - HOUR_MS))
      .first();
    if (recent) return false;
    // The hour is claimed before sending: two events at the same moment send one alert.
    const id = `hour-${Math.floor(at / HOUR_MS)}`;
    const claimed = await this.d.db
      .prepare(
        'INSERT INTO security_alerts (id, events, phones, created_at) VALUES (?1, ?2, 0, ?3) ON CONFLICT (id) DO NOTHING',
      )
      .bind(id, events, this.iso(at))
      .run();
    if (claimed.meta.changes !== 1) return false;
    const rows = await this.d.db
      .prepare(
        `SELECT t.token FROM push_tokens t JOIN users u ON u.id = t.user_id
         WHERE u.role = 'admin' AND u.status = 'active' ORDER BY t.updated_at DESC LIMIT 50`,
      )
      .all<{ token: string }>();
    const tokens = rows.results.map((r) => r.token);
    if (tokens.length === 0) return true;
    const { accepted } = await this.d.push.deliver(
      tokens,
      {
        title: t('push.securityAlert.title'),
        body:
          kind === 'sms_cap'
            ? t('push.securityAlert.smsBody')
            : t('push.securityAlert.body', { count: events }),
        // Opens the app's home: the log itself is in the panel on the web.
        data: { kind: 'announcement', id, screen: 'home' },
      },
      { channelId: PUSH_CHANNELS.news, priority: 'high' },
    );
    await this.d.db
      .prepare('UPDATE security_alerts SET phones = ?2 WHERE id = ?1')
      .bind(id, accepted)
      .run();
    return true;
  }

  /** The Security tab: counts for the last hour, day and week, and the newest events. */
  async summary(): Promise<AdminSecurity> {
    const at = this.now();
    const counts = await this.d.db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN created_at > ?1 THEN 1 ELSE 0 END), 0) AS hour,
                COALESCE(SUM(CASE WHEN created_at > ?2 THEN 1 ELSE 0 END), 0) AS day,
                COUNT(*) AS week
         FROM security_events WHERE created_at > ?3`,
      )
      .bind(this.iso(at - HOUR_MS), this.iso(at - DAY_MS), this.iso(at - 7 * DAY_MS))
      .first<{ hour: number; day: number; week: number }>();
    const kinds = await this.d.db
      .prepare(
        `SELECT kind, COALESCE(SUM(CASE WHEN created_at > ?1 THEN 1 ELSE 0 END), 0) AS day,
                COUNT(*) AS week
         FROM security_events WHERE created_at > ?2 GROUP BY kind ORDER BY week DESC, kind`,
      )
      .bind(this.iso(at - DAY_MS), this.iso(at - 7 * DAY_MS))
      .all<{ kind: string; day: number; week: number }>();
    const rows = await this.d.db
      .prepare(
        `SELECT e.id, e.kind, e.address, e.phone_tail, u.phone AS account_phone, e.created_at
         FROM security_events e LEFT JOIN users u ON u.id = e.user_id
         ORDER BY e.created_at DESC, e.id DESC LIMIT ?1`,
      )
      .bind(SECURITY_EVENTS_SHOWN)
      .all<EventRow>();
    const last = await this.d.db
      .prepare('SELECT MAX(created_at) AS at FROM security_alerts')
      .first<{ at: string | null }>();
    const byKind: AdminSecurity['byKind'] = [];
    for (const k of kinds.results) {
      if (isSecurityEventKind(k.kind)) byKind.push({ kind: k.kind, day: k.day, week: k.week });
    }
    const events: AdminSecurityEvent[] = [];
    for (const r of rows.results) {
      if (!isSecurityEventKind(r.kind)) continue;
      events.push({
        id: r.id,
        kind: r.kind,
        createdAt: r.created_at,
        ...(r.address ? { address: r.address } : {}),
        ...(r.account_phone ? { phone: displayPhone(r.account_phone) } : {}),
        ...(r.phone_tail ? { phoneTail: r.phone_tail } : {}),
      });
    }
    return {
      counts: { hour: counts?.hour ?? 0, day: counts?.day ?? 0, week: counts?.week ?? 0 },
      byKind,
      events,
      ...(last?.at ? { lastAlertAt: last.at } : {}),
    };
  }

  /** The daily sweep: events and alerts past SECURITY_EVENT_DAYS days. Returns how many went. */
  async sweep(): Promise<number> {
    const before = this.iso(this.now() - SECURITY_EVENT_DAYS * DAY_MS);
    const events = await this.d.db
      .prepare('DELETE FROM security_events WHERE created_at < ?1')
      .bind(before)
      .run();
    await this.d.db.prepare('DELETE FROM security_alerts WHERE created_at < ?1').bind(before).run();
    return events.meta.changes;
  }
}
