import {
  createApiClient,
  IDEA_MAX_CHARS,
  isCharacterErrorCode,
  isGenerationErrorCode,
  isPhotoErrorCode,
  isProjectErrorCode,
  type FailureCode,
  type ProjectFailureCode,
} from '@nasaq/api';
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

/** The same for the project calls, which add their own codes. */
export function projectErrorMessage(code: ProjectFailureCode): string {
  if (isProjectErrorCode(code)) {
    return t(`project.errors.${code}` as MessageKey, { max: IDEA_MAX_CHARS });
  }
  if (isGenerationErrorCode(code)) return t(`generation.errors.${code}` as MessageKey);
  if (isCharacterErrorCode(code)) return t(`characters.errors.${code}`);
  if (isPhotoErrorCode(code)) return t(`photos.errors.${code}`);
  return errorMessage(code);
}
