/** Push notifications: the phone's Expo push token, saved after sign-in. */
export const PUSH_PLATFORMS = ['ios', 'android'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export type PushErrorCode = 'INVALID_PUSH_TOKEN' | 'INVALID_PREFERENCES';

export interface PushTokenRequest {
  token: string;
  platform: PushPlatform;
}

/** Where the app opens when a notification from the team is tapped. */
export const PUSH_SCREENS = ['home', 'new', 'credits'] as const;
export type PushScreen = (typeof PUSH_SCREENS)[number];

/**
 * What a tapped notification carries. `projectId` opens that project; nothing else of the user's
 * (no title, no lines) goes through Apple's or Google's servers. A message from the team opens
 * one of the app's own screens.
 */
export type PushData =
  | { kind: 'generation'; projectId: string; generationId: string }
  | { kind: 'announcement'; id: string; screen: PushScreen };

/** What the account chose to get by notification. */
export interface PushPreferences {
  /**
   * Offers and news from the team. Off until the user turns it on in the app, as Apple asks of
   * promotional notifications (App Review Guideline 4.5.4); they can turn it off at any time.
   */
  offers: boolean;
}
