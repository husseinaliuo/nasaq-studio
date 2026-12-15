import type { AuthUser } from '@nasaq/api';
import * as SecureStore from 'expo-secure-store';

/*
 * The session token lives only in the device's secure store (iOS Keychain, Android Keystore),
 * never in plain storage, and never leaves this device in a backup.
 */
const TOKEN_KEY = 'nasaq.session.token';
const USER_KEY = 'nasaq.session.user';
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export interface StoredSession {
  token: string;
  user: AuthUser;
}

export async function loadSession(): Promise<StoredSession | null> {
  try {
    const [token, user] = await Promise.all([
      SecureStore.getItemAsync(TOKEN_KEY, options),
      SecureStore.getItemAsync(USER_KEY, options),
    ]);
    if (!token || !user) return null;
    return { token, user: JSON.parse(user) as AuthUser };
  } catch {
    // An unreadable store (for example after a restore to a new phone) means signing in again.
    await clearSession();
    return null;
  }
}

export async function saveSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, session.token, options);
  await SecureStore.setItemAsync(USER_KEY, JSON.stringify(session.user), options);
}

export async function saveUser(user: AuthUser): Promise<void> {
  await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user), options);
}

export async function clearSession(): Promise<void> {
  await Promise.allSettled([
    SecureStore.deleteItemAsync(TOKEN_KEY, options),
    SecureStore.deleteItemAsync(USER_KEY, options),
  ]);
}

export async function readToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY, options);
  } catch {
    return null;
  }
}
