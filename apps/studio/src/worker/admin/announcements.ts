import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_KINDS,
  ANNOUNCEMENT_TITLE_MAX,
  PUSH_SCREENS,
  normalizeIraqiMobile,
  type AdminAnnouncement,
  type AnnouncementAudience,
  type AnnouncementErrorCode,
  type AnnouncementKind,
  type AnnouncementReach,
  type AnnouncementRequest,
  type AnnouncementTarget,
  type PushData,
  type PushScreen,
} from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { displayPhone as formatPhone } from '../auth/phone';
import { PUSH_CHANNELS, type PushService } from '../push/service';

/*
 * Notifications the team sends from the panel (owner, 16 Dec 2026). A notice goes to every active
 * account's phones; an offer only to the accounts that turned offers on in the app (Apple's App
 * Review Guideline 4.5.4), except a try on the sender's own phones. Every send is written to the
 * audit log, and the message keeps how many phones took it.
 */

const HISTORY_PAGE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
// Control characters other than the line break: nothing a phone should be asked to show.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/u;

export class AnnouncementError extends Error {
  constructor(readonly code: AnnouncementErrorCode) {
    super(code);
  }
}

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  (list as readonly unknown[]).includes(value);

/** The audience of a message, as the panel sent it (body or query). Null when it is not one. */
export function parseTarget(input: unknown): AnnouncementTarget | null {
  if (!input || typeof input !== 'object') return null;
  const { kind, audience, phone } = input as Record<string, unknown>;
  if (!isOneOf(ANNOUNCEMENT_KINDS, kind) || !isOneOf(ANNOUNCEMENT_AUDIENCES, audience)) return null;
  if (audience !== 'user') return { kind, audience };
  return typeof phone === 'string' && phone.trim() ? { kind, audience, phone: phone.trim() } : null;
}

/** The whole message: one line of title, a short body, and the screen it opens. */
export function parseRequest(input: unknown): AnnouncementRequest | null {
  const target = parseTarget(input);
  if (!target) return null;
  const { id, title, body, screen } = input as Record<string, unknown>;
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  if (typeof title !== 'string' || typeof body !== 'string') return null;
  if (!isOneOf(PUSH_SCREENS, screen)) return null;
  const oneLine = title.replace(/\s+/gu, ' ').trim();
  const text = body
    .replace(/\r\n?/gu, '\n')
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ *\n */gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
  if (!oneLine || oneLine.length > ANNOUNCEMENT_TITLE_MAX || CONTROL.test(oneLine)) return null;
  if (!text || text.length > ANNOUNCEMENT_BODY_MAX || CONTROL.test(text)) return null;
  return { ...target, id, title: oneLine, body: text, screen };
}

interface Row {
  id: string;
  kind: AnnouncementKind;
  audience: AnnouncementAudience;
  title: string;
  body: string;
  screen: PushScreen;
  status: AdminAnnouncement['status'];
  phones: number;
  accepted: number;
  failed: number;
  created_at: string;
  finished_at: string | null;
  sender_phone: string | null;
  target_phone: string | null;
}

const SELECT = `SELECT a.*, s.phone AS sender_phone, t.phone AS target_phone FROM announcements a
  LEFT JOIN users s ON s.id = a.actor_id LEFT JOIN users t ON t.id = a.target_user_id`;

const view = (r: Row): AdminAnnouncement => ({
  id: r.id,
  kind: r.kind,
  audience: r.audience,
  ...(r.target_phone && r.audience === 'user' ? { targetPhone: formatPhone(r.target_phone) } : {}),
  title: r.title,
  body: r.body,
  screen: r.screen,
  status: r.status,
  phones: r.phones,
  accepted: r.accepted,
  failed: r.failed,
  senderPhone: r.sender_phone ? formatPhone(r.sender_phone) : '',
  createdAt: r.created_at,
  ...(r.finished_at ? { finishedAt: r.finished_at } : {}),
});

export class AnnouncementService {
  private readonly now: () => number;

  constructor(private readonly d: { db: SqlDatabase; push: PushService; now?: () => number }) {
    this.now = d.now ?? Date.now;
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  /** Whose phones: one account found by its number, the sender's own, or everyone (null). */
  private async targetOf(actorId: string, target: AnnouncementTarget) {
    if (target.audience === 'self') return actorId;
    if (target.audience === 'all') return null;
    const phone = normalizeIraqiMobile(target.phone ?? '');
    if (!phone) throw new AnnouncementError('INVALID_ANNOUNCEMENT');
    const user = await this.d.db
      .prepare('SELECT id FROM users WHERE phone = ?1')
      .bind(phone)
      .first<{ id: string }>();
    if (!user) throw new AnnouncementError('USER_NOT_FOUND');
    return user.id;
  }

  /** The phones a message goes to. Stopped accounts get nothing. */
  private async phonesOf(target: AnnouncementTarget, userId: string | null) {
    const where = ["u.status = 'active'"];
    if (target.kind === 'offer' && target.audience !== 'self') where.push('u.push_offers = 1');
    if (userId) where.push('t.user_id = ?1');
    const rows = await this.d.db
      .prepare(
        `SELECT t.token, t.user_id FROM push_tokens t JOIN users u ON u.id = t.user_id
         WHERE ${where.join(' AND ')} ORDER BY t.user_id, t.token`,
      )
      .bind(...(userId ? [userId] : []))
      .all<{ token: string; user_id: string }>();
    return rows.results;
  }

  async reach(actorId: string, target: AnnouncementTarget): Promise<AnnouncementReach> {
    const phones = await this.phonesOf(target, await this.targetOf(actorId, target));
    return { phones: phones.length, accounts: new Set(phones.map((p) => p.user_id)).size };
  }

  async get(id: string): Promise<AdminAnnouncement | null> {
    const row = await this.d.db.prepare(`${SELECT} WHERE a.id = ?1`).bind(id).first<Row>();
    return row ? view(row) : null;
  }

  async list(): Promise<AdminAnnouncement[]> {
    const rows = await this.d.db
      .prepare(`${SELECT} ORDER BY a.created_at DESC, a.id DESC LIMIT ?1`)
      .bind(HISTORY_PAGE)
      .all<Row>();
    return rows.results.map(view);
  }

  /**
   * Writes the message down and returns how to send it, or the message as it already is when
   * this id was sent before. Nothing is written when it would reach no phone.
   */
  async start(
    actorId: string,
    request: AnnouncementRequest,
  ): Promise<{ announcement: AdminAnnouncement; send: (() => Promise<AdminAnnouncement>) | null }> {
    const before = await this.get(request.id);
    if (before) return { announcement: before, send: null };
    const userId = await this.targetOf(actorId, request);
    const phones = await this.phonesOf(request, userId);
    if (phones.length === 0) throw new AnnouncementError('NO_PHONES');
    const at = this.iso();
    const inserted = await this.d.db
      .prepare(
        `INSERT INTO announcements
           (id, actor_id, kind, audience, target_user_id, title, body, screen, phones, status, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'sending', ?10)
         ON CONFLICT (id) DO NOTHING`,
      )
      .bind(
        request.id,
        actorId,
        request.kind,
        request.audience,
        userId,
        request.title,
        request.body,
        request.screen,
        phones.length,
        at,
      )
      .run();
    // Sent twice at once: the other request writes it and sends it.
    if (inserted.meta.changes !== 1) {
      return { announcement: (await this.get(request.id))!, send: null };
    }
    await this.d.db
      .prepare(
        'INSERT INTO audit_log (id, actor_id, action, target_type, target_id, before, after, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)',
      )
      .bind(
        crypto.randomUUID(),
        actorId,
        request.audience === 'self' ? 'announcement.test' : 'announcement.send',
        'announcement',
        request.id,
        JSON.stringify(null),
        JSON.stringify({
          kind: request.kind,
          audience: request.audience,
          screen: request.screen,
          phones: phones.length,
          ...(userId && request.audience === 'user' ? { userId } : {}),
        }),
        at,
      )
      .run();
    const tokens = phones.map((p) => p.token);
    return {
      announcement: (await this.get(request.id))!,
      send: () => this.send(request, tokens),
    };
  }

  /** Sends it, then keeps how many phones took it. Never throws: a send that broke is 'failed'. */
  private async send(request: AnnouncementRequest, tokens: string[]): Promise<AdminAnnouncement> {
    const data: PushData = { kind: 'announcement', id: request.id, screen: request.screen };
    let accepted = 0;
    let failed = tokens.length;
    try {
      ({ accepted, failed } = await this.d.push.deliver(
        tokens,
        { title: request.title, body: request.body, data },
        {
          channelId: PUSH_CHANNELS.news,
          // An offer can wait for the phone's next quiet moment; a notice is shown at once.
          priority: request.kind === 'notice' ? 'high' : 'default',
        },
      ));
    } catch (err) {
      console.error('An announcement could not be sent', err);
    }
    await this.d.db
      .prepare(
        'UPDATE announcements SET accepted = ?2, failed = ?3, status = ?4, finished_at = ?5 WHERE id = ?1',
      )
      .bind(request.id, accepted, failed, accepted > 0 ? 'sent' : 'failed', this.iso())
      .run();
    return (await this.get(request.id))!;
  }
}
