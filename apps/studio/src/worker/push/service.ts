import type { PushPlatform, PushPreferences } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';

/** Expo's push service: it passes each message on to Apple (APNs) or Google (FCM). */
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

/**
 * Set by the owner as a Worker secret: an access token of the Expo robot user that sends the
 * notifications. Sent with every request to Expo, so the account's enhanced push security can be
 * turned on without a deploy. Without it, the requests go as before.
 */
export interface PushSecrets {
  EXPO_ACCESS_TOKEN?: string;
}
/** Expo takes at most this many messages in one request. */
export const EXPO_CHUNK = 100;

/**
 * The app's Android channels (apps/mobile/src/push/device.ts): finished videos, and the team's
 * news and offers, so a user can silence one and keep the other.
 */
export const PUSH_CHANNELS = { videos: 'videos', news: 'news' } as const;

export interface Delivery {
  channelId: (typeof PUSH_CHANNELS)[keyof typeof PUSH_CHANNELS];
  /** 'default' is normal on Android and high on iOS (Expo's own default). */
  priority: 'default' | 'high';
}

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
  constructor(
    private readonly d: {
      db: SqlDatabase;
      fetch?: typeof fetch;
      now?: () => number;
      /** EXPO_ACCESS_TOKEN, when it is set. */
      accessToken?: string | undefined;
    },
  ) {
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
    const { accepted } = await this.deliver(tokens, message, {
      channelId: PUSH_CHANNELS.videos,
      priority: 'high',
    });
    return accepted;
  }

  /**
   * Sends one message to these phones, EXPO_CHUNK at a time. Returns how many Expo accepted and
   * how many it did not (refused, or not answered). Never throws for Expo: a chunk it does not
   * take is counted and logged, and the next one is still sent.
   */
  async deliver(
    tokens: readonly string[],
    message: PushMessage,
    delivery: Delivery,
  ): Promise<{ accepted: number; failed: number }> {
    let accepted = 0;
    let failed = 0;
    for (let start = 0; start < tokens.length; start += EXPO_CHUNK) {
      const chunk = tokens.slice(start, start + EXPO_CHUNK);
      const tickets = await this.post(chunk, message, delivery);
      for (const [i, to] of chunk.entries()) {
        const ticket = tickets?.[i];
        if (ticket?.status === 'ok') {
          accepted += 1;
          continue;
        }
        failed += 1;
        if (ticket?.details?.error === 'DeviceNotRegistered') {
          await this.d.db.prepare('DELETE FROM push_tokens WHERE token = ?1').bind(to).run();
        } else if (ticket) console.error('Expo push refused a message', ticket.details?.error);
      }
    }
    return { accepted, failed };
  }

  /** One request to Expo; null when it did not answer with tickets. */
  private async post(chunk: readonly string[], message: PushMessage, delivery: Delivery) {
    try {
      const response = await (this.d.fetch ?? fetch)(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'accept-encoding': 'gzip, deflate',
          'content-type': 'application/json',
          ...(this.d.accessToken ? { authorization: `Bearer ${this.d.accessToken}` } : {}),
        },
        body: JSON.stringify(
          chunk.map((to) => ({ to, ...message, sound: 'default', ...delivery })),
        ),
      });
      if (!response.ok) {
        // Expo says why in its body, e.g. UNAUTHORIZED when the access token is not taken.
        const why = (await response.json().catch(() => null)) as {
          errors?: { code?: string }[];
        } | null;
        console.error(`Expo push answered ${response.status}`, why?.errors?.[0]?.code ?? '');
        return null;
      }
      const { data } = (await response.json()) as { data?: Ticket[] };
      return Array.isArray(data) ? data : null;
    } catch (err) {
      console.error('Expo push could not be reached', err);
      return null;
    }
  }

  /** What the account chose to get. Offers are off until the user turns them on. */
  async preferences(userId: string): Promise<PushPreferences> {
    const row = await this.d.db
      .prepare('SELECT push_offers FROM users WHERE id = ?1')
      .bind(userId)
      .first<{ push_offers: number }>();
    return { offers: row?.push_offers === 1 };
  }

  async setPreferences(userId: string, preferences: PushPreferences): Promise<PushPreferences> {
    await this.d.db
      .prepare('UPDATE users SET push_offers = ?2, updated_at = ?3 WHERE id = ?1')
      .bind(userId, preferences.offers ? 1 : 0, new Date(this.now()).toISOString())
      .run();
    return this.preferences(userId);
  }
}
