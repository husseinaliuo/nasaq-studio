import { t } from '@nasaq/i18n';
import type { PushPlatform } from '@nasaq/api';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/*
 * The phone's side of notifications (expo-notifications), kept apart so the tests can replace it.
 * Nothing here talks to our server.
 */

/** Android's notification channels: finished videos, and the news the team sends. */
export const VIDEO_CHANNEL = 'videos';
export const NEWS_CHANNEL = 'news';

export interface PhonePush {
  token: string;
  platform: PushPlatform;
}

const projectId = () =>
  (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;

/**
 * This phone's Expo push token. With `ask`, the phone asks the user first if it has not yet;
 * without it, only a phone that already allowed notifications answers. Null when notifications
 * are off, or the build has no EAS project (a token can't be made without one).
 */
export async function phonePush(ask: boolean): Promise<PhonePush | null> {
  const id = projectId();
  if (!id || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return null;
  try {
    if (Platform.OS === 'android') {
      // Android 13 and later asks only once a channel exists. The server sends to these ids;
      // the user can quiet the news in the phone's settings and keep hearing about videos.
      await Notifications.setNotificationChannelAsync(VIDEO_CHANNEL, {
        name: t('push.channel'),
        importance: Notifications.AndroidImportance.HIGH,
      });
      await Notifications.setNotificationChannelAsync(NEWS_CHANNEL, {
        name: t('push.newsChannel'),
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && ask && permission.canAskAgain) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) return null;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    return { token: data, platform: Platform.OS };
  } catch (err) {
    // No Google services in this build, no network: the app works on without notifications.
    console.warn('Notifications are not available', err);
    return null;
  }
}

/** A notification that arrives while the app is open still shows at the top of the screen. */
export function showWhileOpen(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Calls `handler` with what a tapped notification carries: now, if the app was opened by one,
 * and on every tap after. Returns the way to stop listening.
 */
export function onTap(handler: (data: unknown) => void): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    handler(response.notification.request.content.data);
  });
  void Notifications.getLastNotificationResponseAsync().then((response) => {
    if (!response) return;
    void Notifications.clearLastNotificationResponseAsync();
    handler(response.notification.request.content.data);
  });
  return () => subscription.remove();
}
