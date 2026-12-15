import type { PushPlatform } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';

/** Expo's push service: it passes each message on to Apple (APNs) or Google (FCM). */
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

/** What an Expo push token looks like: ExponentPushToken[...] (older) or ExpoPushToken[...]. */
export const isPushToken = (token: unknown): token is string =>
  typeof token === 'string' &&
  token.length <= 200 &&
  /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/u.test(token);

export interface PushMessage {
  title: string;
  body: string;
  /** Read by the app when the notification is tapped. */
  data: Record<string, string>;
}

interface Ticket {
  status: 'ok' | 'error';
  details?: { error?: string };
}

/**
 * The phones of each user, and the messages sent to them. Sending is best effort: a phone that
 * no longer takes notifications (DeviceNotRegistered) is forgotten, anything else is only logged.
 */
export class PushService {
  private readonly now: () => number;
  constructor(private readonly d: { db: SqlDatabase; fetch?: typeof fetch; now?: () => number }) {
    this.now = d.now ?? Date.now;
  }

  /** Saves a phone for this user. The same phone signed in on another account moves to it. */
  async save(userId: string, token: string, platform: PushPlatform): Promise<void> {
    const at = new Date(this.now()).toISOString();
    await this.d.db
      .prepare(
        `INSERT INTO push_tokens (token, user_id, platform, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT (token) DO UPDATE SET user_id = ?2, platform = ?3, updated_at = ?4`,
      )
      .bind(token, userId, platform, at)
      .run();
  }

  /** Forgets a phone of this user (on sign-out). */
  async remove(userId: string, token: string): Promise<void> {
    await this.d.db
      .prepare('DELETE FROM push_tokens WHERE token = ?1 AND user_id = ?2')
      .bind(token, userId)
      .run();
  }

  async tokensOf(userId: string): Promise<string[]> {
    const rows = await this.d.db
      .prepare('SELECT token FROM push_tokens WHERE user_id = ?1 ORDER BY updated_at DESC LIMIT 20')
      .bind(userId)
      .all<{ token: string }>();
    return rows.results.map((r) => r.token);
  }

  /** Sends one message to every phone of the user. Returns how many Expo accepted. */
  async send(userId: string, message: PushMessage): Promise<number> {
    const tokens = await this.tokensOf(userId);
    if (tokens.length === 0) return 0;
    const response = await (this.d.fetch ?? fetch)(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(
        tokens.map((to) => ({
          to,
          ...message,
          sound: 'default',
          priority: 'high',
          // The app's Android channel for finished videos (apps/mobile/src/push/device.ts).
          channelId: 'videos',
        })),
      ),
    });
    if (!response.ok) {
      console.error(`Expo push answered ${response.status}`);
      return 0;
    }
    const { data } = (await response.json()) as { data?: Ticket[] };
    let sent = 0;
    for (const [i, ticket] of (data ?? []).entries()) {
      if (ticket.status === 'ok') sent += 1;
      else if (ticket.details?.error === 'DeviceNotRegistered') {
        await this.d.db.prepare('DELETE FROM push_tokens WHERE token = ?1').bind(tokens[i]).run();
      } else console.error('Expo push refused a message', ticket.details?.error);
    }
    return sent;
  }
}
