import { createApiClient, type FailureCode } from '@nasaq/api';
import { t, type MessageKey } from '@nasaq/i18n';

/**
 * The site's calls to the API. Same origin: the session is the page's HttpOnly cookie, which
 * the page never sees. Never throws: every failure is a code the page explains.
 */
export const api = createApiClient({ baseUrl: '' });

/** What to tell the user for a failed call: what happened and what to do next. */
export function errorMessage(code: FailureCode): string {
  if (code === 'SIGNED_OUT') return t('auth.sessionExpired');
  return t(`auth.errors.${code}` as MessageKey);
}
