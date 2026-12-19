/**
 * The security log (/api/admin/security): suspicious things the server saw, for admins only
 * (the owner's security review, 19 Dec 2026). Each event is kept SECURITY_EVENT_DAYS days.
 */

export const SECURITY_EVENT_KINDS = [
  /** Five wrong guesses on one sign-in code: that code stops working. */
  'code_locked',
  /** Too many codes asked for one number, or from one network address. */
  'code_limit',
  /** The hourly ceiling on every sign-in code was reached, which protects the SMS credit. */
  'sms_cap',
  /** Too many requests in a minute from one network address or one account. */
  'rate_limited',
  /** A signed-in account with no team role opened the panel. */
  'admin_forbidden',
  /** A file link whose signature is wrong: edited or made up. */
  'bad_media_link',
  /** A request that changes data came from another website. */
  'bad_origin',
  /** A wrong key on the staging test tools. */
  'bad_staging_key',
] as const;
export type SecurityEventKind = (typeof SECURITY_EVENT_KINDS)[number];

export const isSecurityEventKind = (kind: unknown): kind is SecurityEventKind =>
  (SECURITY_EVENT_KINDS as readonly unknown[]).includes(kind);

/** Days an event is kept before the daily sweep deletes it. */
export const SECURITY_EVENT_DAYS = 30;
/** How many of the newest events the panel lists. */
export const SECURITY_EVENTS_SHOWN = 50;
/** Events in one hour that send an alert to the admins' phones. An SMS ceiling always does. */
export const SECURITY_ALERT_EVENTS_PER_HOUR = 20;

export interface AdminSecurityEvent {
  id: string;
  kind: SecurityEventKind;
  createdAt: string;
  /** The network address it came from, when known. */
  address?: string;
  /** The account's number as shown (0770 123 4567), when an account was signed in. */
  phone?: string;
  /** For a sign-in code: only the last 4 digits of the number it was for. */
  phoneTail?: string;
}

export interface AdminSecurity {
  /** Events in the last hour, day and week. */
  counts: { hour: number; day: number; week: number };
  /** Every kind seen this week, with its count today and this week. */
  byKind: Array<{ kind: SecurityEventKind; day: number; week: number }>;
  /** The newest events first, at most SECURITY_EVENTS_SHOWN. */
  events: AdminSecurityEvent[];
  /** When the last alert went to the admins' phones. */
  lastAlertAt?: string;
}
