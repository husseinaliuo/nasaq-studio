import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/*
 * One app, three builds (EAS profiles set APP_VARIANT):
 * - development: a development build for this repo's developers, against staging.
 * - preview: what testers get through TestFlight and Google Play's closed test, against staging.
 * - production: the store app. Its API address must be given (EXPO_PUBLIC_API_URL in eas.json)
 *   so a store build can never talk to staging by mistake.
 */
type Variant = 'development' | 'preview' | 'production';

const STAGING_API = 'https://nasaq-studio-staging.husseinalih2233.workers.dev';

/*
 * The store identity. It can't change once the app is published, so it is set in one place
 * is the id the owner registered on Apple and Google Play.
 */
const BUNDLE_ID = 'com.nasaq.studio';

/*
 * The EAS project on the owner's Expo account. The build workflow
 * (.github/workflows/mobile-build.yml) links it and leaves its id in .eas-project-id.
 */
const projectIdFile = join(__dirname, '.eas-project-id');
const EAS_PROJECT_ID =
  process.env.EAS_PROJECT_ID ??
  (existsSync(projectIdFile) ? readFileSync(projectIdFile, 'utf8').trim() : undefined);

/*
 * Android notifications go through Firebase (FCM): the owner's google-services.json for this
 * app, kept on expo.dev as a file variable named GOOGLE_SERVICES_JSON (Expo's machines hand the
 * build its path; the free GitHub build pulls it itself). A local copy next to this file also
 * works and is never committed. Without either, the app builds and runs, only without
 * notifications on Android.
 */
const localGoogleServices = join(__dirname, 'google-services.json');
const googleServicesFile =
  process.env.GOOGLE_SERVICES_JSON ??
  (existsSync(localGoogleServices) ? './google-services.json' : undefined);

// From the "Midnight Cinema" tokens (packages/ui): the gold sun on the dark page, behind the
// icon, the splash and the window behind the app, so opening the app never flashes a light colour.
const BRAND = { mark: '#0b0b12', surface: '#0b0b12' } as const;

const variant = (process.env.APP_VARIANT ?? 'development') as Variant;
if (!['development', 'preview', 'production'].includes(variant)) {
  throw new Error(`Unknown APP_VARIANT "${variant}"`);
}

function apiUrl(): string {
  const url = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (variant === 'production') {
    if (!url) throw new Error('A production build needs EXPO_PUBLIC_API_URL (set in eas.json).');
    if (!url.startsWith('https://')) throw new Error('The production API must use HTTPS.');
    return url;
  }
  return url ?? STAGING_API;
}

// The app's name comes from the strings file, like every other word the user sees.
const strings = JSON.parse(
  readFileSync(join(__dirname, '../../packages/i18n/src/locales/ar-IQ.json'), 'utf8'),
) as {
  app: { name: string; buildName: Record<'preview' | 'development', string> };
  photos: { permissionIos: string };
};

const suffix = variant === 'production' ? '' : `.${variant}`;
const appName =
  variant === 'production'
    ? strings.app.name
    : strings.app.buildName[variant].replace('{name}', strings.app.name);

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: appName,
  slug: 'nasaq-studio',
  scheme: variant === 'production' ? 'nasaq' : `nasaq-${variant}`,
  version: '0.1.0',
  platforms: ['ios', 'android'],
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: BRAND.surface,
  ios: {
    bundleIdentifier: BUNDLE_ID + suffix,
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      // Arabic is the app's language: system buttons and dialogs follow it.
      CFBundleDevelopmentRegion: 'ar',
    },
  },
  android: {
    package: BUNDLE_ID + suffix,
    adaptiveIcon: {
      backgroundColor: BRAND.mark,
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    ...(googleServicesFile ? { googleServicesFile } : {}),
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    // In-app purchases for credit packs (Apple App Store & Google Play).
    'expo-iap',
    // The phone's own video player, for finished videos.
    'expo-video',
    // "Your video is ready": the app asks the phone's permission when a video starts.
    ['expo-notifications', { defaultChannel: 'videos' }],
    // Photos of characters, picked from the library only: no camera, no microphone.
    [
      'expo-image-picker',
      {
        photosPermission: strings.photos.permissionIos,
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    [
      'expo-localization',
      {
        // The whole app is right to left from the first launch, whatever the phone's language.
        supportsRTL: true,
        forcesRTL: true,
        supportedLocales: { ios: ['ar'], android: ['ar'] },
      },
    ],
    [
      'expo-splash-screen',
      {
        backgroundColor: BRAND.mark,
        image: './assets/images/splash-icon.png',
        imageWidth: 140,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    ...config.extra,
    variant,
    apiUrl: apiUrl(),
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
});
