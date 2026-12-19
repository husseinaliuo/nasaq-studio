/** The sign-in API (/api/auth): what each call takes and returns, for the server and clients. */

export interface AuthUser {
  id: string;
  /** As shown to the user: 0770 123 4567. */
  phone: string;
  name: string | null;
}

/** Error codes the API returns in `{ error: { code } }`. */
export const AUTH_ERROR_CODES = [
  'INVALID_PHONE',
  'TOO_MANY_REQUESTS',
  'SEND_FAILED',
  'WRONG_CODE',
  'CODE_EXPIRED',
  'TOO_MANY_GUESSES',
  'ACCOUNT_SUSPENDED',
  'NOT_CONFIGURED',
  'SIGNED_OUT',
  'INSUFFICIENT_CREDITS',
  /** Too many requests in a minute from one account or network address (any route). */
  'RATE_LIMITED',
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

/** Failures a client meets before or around the API: no connection, or an answer it can't read. */
export type ClientFailure = 'network' | 'server';

export type FailureCode = AuthErrorCode | ClientFailure;

export const isAuthErrorCode = (code: unknown): code is AuthErrorCode =>
  typeof code === 'string' && (AUTH_ERROR_CODES as readonly string[]).includes(code);

export interface RequestCodeResponse {
  sent: true;
  phone: string;
}

export interface VerifyResponse {
  user: AuthUser;
  isNew: boolean;
  /** Only for native apps (header below): they keep it in the device's secure store. */
  token?: string;
}

export interface MeResponse {
  user: AuthUser;
}

/**
 * Native apps send this header. The server then returns the session token in the body,
 * instead of a cookie, and the app sends it back as `Authorization: Bearer <token>`.
 */
export const CLIENT_HEADER = 'x-nasaq-client';
export const NATIVE_CLIENT = 'native';
