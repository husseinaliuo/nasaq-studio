import type { FailureCode } from '@nasaq/api';
import { t, type MessageKey } from '@nasaq/i18n';

/** What to tell the user for a failed call: what happened and what to do next. */
export function errorMessage(code: FailureCode): string {
  if (code === 'SIGNED_OUT') return t('auth.sessionExpired');
  return t(`auth.errors.${code}` as MessageKey);
}
