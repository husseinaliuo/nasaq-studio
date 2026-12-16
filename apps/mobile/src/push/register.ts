import { PUSH_SCREENS, type PushData, type PushScreen } from '@nasaq/api';
import type { Href } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { api } from '@/session/api';
import { phonePush } from './device';

/** The token this phone last gave the server, so sign-out can take it back. */
const TOKEN_KEY = 'nasaq.push.token';
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/**
 * 'on': the server has this phone's token. 'blocked': the phone gives none (notifications are
 * off for the app, or this build can't have them). 'failed': the server did not take it.
 */
export type PushState = 'on' | 'blocked' | 'failed';

/**
 * Gives the server this phone's push token, so a finished video can tell the user. With `ask`
 * the phone asks permission first (when a video starts, or offers are turned on); without it,
 * only a phone that already allowed is refreshed (at launch). Best effort: making a video never
 * waits on it or shows its failure.
 */
export async function enablePush(ask: boolean): Promise<PushState> {
  const phone = await phonePush(ask);
  if (!phone) return 'blocked';
  const r = await api.push.save(phone);
  if (!r.ok) return 'failed';
  await SecureStore.setItemAsync(TOKEN_KEY, phone.token, options).catch(() => undefined);
  return 'on';
}

/**
 * Before signing out: the server stops sending this account's notifications to this phone.
 * The session must still be valid, so this runs first.
 */
export async function forgetPush(): Promise<void> {
  const token = await SecureStore.getItemAsync(TOKEN_KEY, options).catch(() => null);
  if (!token) return;
  await api.push.remove(token);
  await SecureStore.deleteItemAsync(TOKEN_KEY, options).catch(() => undefined);
}

/** The phone forgets its token without telling the server (the account is gone). */
export async function dropPush(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY, options).catch(() => undefined);
}

const ID = /^[A-Za-z0-9_-]{1,64}$/u;

const isScreen = (value: unknown): value is PushScreen =>
  PUSH_SCREENS.includes(value as PushScreen);

/** What a tapped notification asks to open, if it is one of ours. */
export function pushTarget(data: unknown): PushData | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.kind === 'announcement') {
    if (typeof d.id !== 'string' || !ID.test(d.id) || !isScreen(d.screen)) return null;
    return { kind: 'announcement', id: d.id, screen: d.screen };
  }
  if (d.kind !== 'generation') return null;
  if (typeof d.projectId !== 'string' || !ID.test(d.projectId)) return null;
  if (typeof d.generationId !== 'string' || !ID.test(d.generationId)) return null;
  return { kind: 'generation', projectId: d.projectId, generationId: d.generationId };
}

const SCREENS = {
  home: '/',
  new: '/new',
  credits: '/credits',
} as const satisfies Record<PushScreen, Href>;

/** Where the app goes for a tapped notification. */
export function pushHref(target: PushData): Href {
  return target.kind === 'generation' ? `/project/${target.projectId}` : SCREENS[target.screen];
}
