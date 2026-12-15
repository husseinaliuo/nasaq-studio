/** Calls to /api/auth through the shared client. Never throws: a failure is a code the page explains. */
import { createApiClient, type AuthUser, type Result } from '@nasaq/api';

export type { AuthUser };
export type AuthResult<T> = Result<T>;

// Same origin: the session lives in an HttpOnly cookie that the page never sees.
const { auth } = createApiClient({ baseUrl: '' });

export const requestCode = auth.requestCode;
export const verifyCode = auth.verifyCode;
export const currentUser = auth.me;
export const signOut = auth.signOut;
export const signOutEverywhere = auth.signOutEverywhere;
export const deleteAccount = auth.deleteAccount;
