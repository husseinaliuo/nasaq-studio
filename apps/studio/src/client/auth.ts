/** Calls to /api/auth. Never throws: a failure comes back as an error code the page explains. */
export type AuthUser = { id: string; phone: string; name: string | null };
export type AuthResult<T> = { ok: true; data: T } | { ok: false; code: string };

async function call<T>(path: string, init?: RequestInit): Promise<AuthResult<T>> {
  let res: Response;
  try {
    res = await fetch(`/api/auth${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      credentials: 'same-origin',
    });
  } catch {
    return { ok: false, code: 'network' };
  }
  const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
  if (!res.ok) return { ok: false, code: body?.error?.code ?? 'server' };
  return { ok: true, data: body as T };
}

export const requestCode = (phone: string) =>
  call<{ sent: true; phone: string }>('/code', { method: 'POST', body: JSON.stringify({ phone }) });
export const verifyCode = (phone: string, code: string) =>
  call<{ user: AuthUser; isNew: boolean }>('/verify', {
    method: 'POST',
    body: JSON.stringify({ phone, code }),
  });
export const currentUser = () => call<{ user: AuthUser }>('/me');
export const signOut = () => call('/sign-out', { method: 'POST', body: '{}' });
export const signOutEverywhere = () => call('/sign-out-everywhere', { method: 'POST', body: '{}' });
export const deleteAccount = () => call('/account', { method: 'DELETE' });
