/** Push notifications: the phone's Expo push token, saved after sign-in. */
export const PUSH_PLATFORMS = ['ios', 'android'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export type PushErrorCode = 'INVALID_PUSH_TOKEN';

export interface PushTokenRequest {
  token: string;
  platform: PushPlatform;
}

/**
 * What a tapped notification carries. `projectId` opens that project; nothing else of the user's
 * (no title, no lines) goes through Apple's or Google's servers.
 */
export interface PushData {
  kind: 'generation';
  projectId: string;
  generationId: string;
}
