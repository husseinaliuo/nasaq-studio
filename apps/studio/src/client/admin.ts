/** Calls to /api/admin through the shared client. Never throws: a failure is a code and a status. */
import { createApiClient } from '@nasaq/api';

// Same origin: the session is the page's HttpOnly cookie.
export const admin = createApiClient({ baseUrl: '' }).admin;
