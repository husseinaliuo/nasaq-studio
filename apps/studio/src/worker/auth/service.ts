import type { SqlDatabase } from '@nasaq/gateway';
import { safeEqual } from '../security';
import { OtpSendError, cleanProviderMessage, type OtpSender } from './otp-sender';

/*
 * Phone sign-in rules (plan, section 6): a 6-digit code, valid 5 minutes, stored as a hash,
 * used once, with limits per number and per IP so nobody drains the SMS credit, and a limit on
 * wrong guesses. Sessions are random tokens kept only as hashes, 30 days. Since the owner's
 * security review (19 Dec 2026), all numbers together also get at most allPerHour codes an hour:
 * an attack from many addresses can't spend the SMS credit either.
 */

export const CODE_MINUTES = 5;
export const SESSION_DAYS = 30;
export const LIMITS = {
  perPhone10Min: 3,
  perPhoneDay: 10,
  perIpHour: 20,
  wrongGuesses: 5,
  /** Codes an hour for every number together (the owner's choice, 19 Dec 2026). */
  allPerHour: 200,
} as const;

export type AuthErrorCode =
  | 'INVALID_PHONE'
  | 'TOO_MANY_REQUESTS'
  | 'SEND_FAILED'
  | 'WRONG_CODE'
  | 'CODE_EXPIRED'
  | 'TOO_MANY_GUESSES'
  | 'ACCOUNT_SUSPENDED';

export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    readonly status: 400 | 401 | 403 | 429 | 502,
    /** Why, for the security log only: the client sees `code` alone. */
    readonly reason?: 'sms_cap',
  ) {
    super(code);
  }
}

const enc = new TextEncoder();

/** HMAC-SHA256 (hex) with the server's AUTH_SECRET: codes and tokens never sit in clear. */
export async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A uniform 6-digit code from the system's random source. */
export function newCode(): string {
  const n = new Uint32Array(1);
  let value: number;
  do {
    crypto.getRandomValues(n);
    value = n[0]!;
  } while (value >= 4_294_000_000); // drop the tail so every code is equally likely
  return String(value % 1_000_000).padStart(6, '0');
}

function newToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

const iso = (ms: number) => new Date(ms).toISOString();

export interface AuthDeps {
  db: SqlDatabase;
  sender: OtpSender;
  secret: string;
  now?: () => number;
}

export interface User {
  id: string;
  phone: string;
  name: string | null;
  role: string;
  status: string;
}

export class AuthService {
  private readonly now: () => number;
  constructor(private readonly d: AuthDeps) {
    this.now = d.now ?? Date.now;
  }

  private async count(sql: string, ...params: unknown[]) {
    const row = await this.d.db
      .prepare(sql)
      .bind(...params)
      .first<{ n: number }>();
    return row?.n ?? 0;
  }

  /** Sends a new code. Any older unused code for the number stops working. */
  async requestCode(phone: string, ip: string): Promise<void> {
    const t = this.now();
    const recent = await this.count(
      'SELECT COUNT(*) AS n FROM otp_codes WHERE phone = ?1 AND created_at > ?2',
      phone,
      iso(t - 10 * 60_000),
    );
    const today = await this.count(
      'SELECT COUNT(*) AS n FROM otp_codes WHERE phone = ?1 AND created_at > ?2',
      phone,
      iso(t - 86_400_000),
    );
    const fromIp = await this.count(
      'SELECT COUNT(*) AS n FROM otp_codes WHERE ip = ?1 AND created_at > ?2',
      ip,
      iso(t - 3_600_000),
    );
    if (
      recent >= LIMITS.perPhone10Min ||
      today >= LIMITS.perPhoneDay ||
      fromIp >= LIMITS.perIpHour
    ) {
      throw new AuthError('TOO_MANY_REQUESTS', 429);
    }
    const lastHour = await this.count(
      'SELECT COUNT(*) AS n FROM otp_codes WHERE created_at > ?1',
      iso(t - 3_600_000),
    );
    if (lastHour >= LIMITS.allPerHour) throw new AuthError('TOO_MANY_REQUESTS', 429, 'sms_cap');
    const code = newCode();
    await this.d.db
      .prepare('UPDATE otp_codes SET consumed_at = ?2 WHERE phone = ?1 AND consumed_at IS NULL')
      .bind(phone, iso(t))
      .run();
    await this.d.db
      .prepare(
        'INSERT INTO otp_codes (id, phone, code_hash, ip, attempts, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)',
      )
      .bind(
        crypto.randomUUID(),
        phone,
        await hmac(this.d.secret, `${phone}:${code}`),
        ip,
        iso(t + CODE_MINUTES * 60_000),
        iso(t),
      )
      .run();
    try {
      await this.d.sender.send(phone, code);
    } catch (err) {
      await this.recordSendFailure(err);
      throw new AuthError('SEND_FAILED', 502);
    }
  }

  /** Keeps the provider's reason (never the number or the code) for the owner to read. */
  private async recordSendFailure(err: unknown) {
    const status = err instanceof OtpSendError ? err.status : 0;
    const message =
      err instanceof OtpSendError
        ? err.providerMessage
        : cleanProviderMessage(err instanceof Error ? err.message : String(err));
    console.error('Sign-in code not sent', status, message);
    const at = this.now();
    try {
      await this.d.db
        .prepare('INSERT INTO otp_send_failures (status, message, created_at) VALUES (?1, ?2, ?3)')
        .bind(status, message, iso(at))
        .run();
      await this.d.db
        .prepare('DELETE FROM otp_send_failures WHERE created_at < ?1')
        .bind(iso(at - 7 * 24 * 60 * 60 * 1000))
        .run();
    } catch (dbErr) {
      console.error('Could not record the send failure', dbErr);
    }
  }

  /** Checks the code; on success makes the account if new and returns a session token. */
  async verifyCode(
    phone: string,
    code: string,
  ): Promise<{ user: User; token: string; isNew: boolean }> {
    const t = this.now();
    const row = await this.d.db
      .prepare(
        'SELECT id, code_hash, attempts, expires_at FROM otp_codes WHERE phone = ?1 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1',
      )
      .bind(phone)
      .first<{ id: string; code_hash: string; attempts: number; expires_at: string }>();
    if (!row) throw new AuthError('CODE_EXPIRED', 400);
    if (Date.parse(row.expires_at) <= t) throw new AuthError('CODE_EXPIRED', 400);
    // Count this guess atomically before checking it, so parallel guesses cannot all read the
    // same attempts value and get more than the allowed number of tries.
    const counted = await this.d.db
      .prepare(
        'UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?1 AND consumed_at IS NULL AND attempts < ?2 RETURNING attempts',
      )
      .bind(row.id, LIMITS.wrongGuesses)
      .first<{ attempts: number }>();
    if (!counted) throw new AuthError('TOO_MANY_GUESSES', 429);
    const given = await hmac(this.d.secret, `${phone}:${code.trim()}`);
    if (!safeEqual(given, row.code_hash)) {
      throw new AuthError(
        counted.attempts >= LIMITS.wrongGuesses ? 'TOO_MANY_GUESSES' : 'WRONG_CODE',
        400,
      );
    }
    // Used once: a second verify with the same code fails.
    const used = await this.d.db
      .prepare('UPDATE otp_codes SET consumed_at = ?2 WHERE id = ?1 AND consumed_at IS NULL')
      .bind(row.id, iso(t))
      .run();
    if (used.meta.changes !== 1) throw new AuthError('CODE_EXPIRED', 400);

    let user = await this.userByPhone(phone);
    const isNew = !user;
    if (!user) {
      const id = crypto.randomUUID();
      await this.d.db
        .prepare(
          'INSERT INTO users (id, phone, created_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT (phone) DO NOTHING',
        )
        .bind(id, phone, iso(t))
        .run();
      user = (await this.userByPhone(phone))!;
    }
    if (user.status !== 'active') throw new AuthError('ACCOUNT_SUSPENDED', 403);
    const token = newToken();
    await this.d.db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)',
      )
      .bind(await hmac(this.d.secret, token), user.id, iso(t), iso(t + SESSION_DAYS * 86_400_000))
      .run();
    return { user, token, isNew };
  }

  private userByPhone(phone: string) {
    return this.d.db
      .prepare('SELECT id, phone, name, role, status FROM users WHERE phone = ?1')
      .bind(phone)
      .first<User>();
  }

  /** The signed-in user of a session token, or null. */
  async userOf(token: string | undefined): Promise<User | null> {
    if (!token) return null;
    return this.d.db
      .prepare(
        `SELECT u.id, u.phone, u.name, u.role, u.status FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?1 AND s.revoked_at IS NULL AND s.expires_at > ?2 AND u.status = 'active'`,
      )
      .bind(await hmac(this.d.secret, token), iso(this.now()))
      .first<User>();
  }

  async signOut(token: string) {
    await this.d.db
      .prepare('UPDATE sessions SET revoked_at = ?2 WHERE token_hash = ?1')
      .bind(await hmac(this.d.secret, token), iso(this.now()))
      .run();
  }

  /** "Sign out of every device". */
  async signOutEverywhere(userId: string) {
    await this.d.db
      .prepare('UPDATE sessions SET revoked_at = ?2 WHERE user_id = ?1 AND revoked_at IS NULL')
      .bind(userId, iso(this.now()))
      .run();
  }

  /**
   * Deletes the account with its sessions, codes, credit history, projects and videos' records
   * (the route removes the video files first). Only trial_grants keeps an HMAC of the number, so
   * the free trial is once per number.
   */
  async deleteAccount(user: User) {
    await this.d.db.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user.id).run();
    await this.d.db.prepare('DELETE FROM push_tokens WHERE user_id = ?1').bind(user.id).run();
    await this.d.db.prepare('DELETE FROM reports WHERE reporter_id = ?1').bind(user.id).run();
    await this.d.db.prepare('DELETE FROM consents WHERE user_id = ?1').bind(user.id).run();
    await this.d.db.prepare('DELETE FROM characters WHERE user_id = ?1').bind(user.id).run();
    await this.d.db.prepare('DELETE FROM generations WHERE user_id = ?1').bind(user.id).run();
    await this.d.db.prepare('DELETE FROM credit_ledger WHERE user_id = ?1').bind(user.id).run();
    await this.d.db.prepare('DELETE FROM projects WHERE user_id = ?1').bind(user.id).run();
    await this.d.db.prepare('DELETE FROM otp_codes WHERE phone = ?1').bind(user.phone).run();
    await this.d.db.prepare('DELETE FROM users WHERE id = ?1').bind(user.id).run();
  }
}
