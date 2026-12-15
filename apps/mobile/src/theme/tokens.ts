/*
 * The design system's tokens for the native app. They mirror packages/ui/src/styles/tokens.css
 * (the web app's source of truth); tokens.test.ts fails if a colour drifts from it.
 */

export const colors = {
  lapis: '#1f4e9e',
  lapisStrong: '#163a78',
  lapisSoft: '#e3ebf8',
  gold: '#e3b23c',
  goldSoft: '#fbf1d6',
  surface: '#f5f7fb',
  surfaceRaised: '#ffffff',
  ink: '#182033',
  inkMuted: '#4a5468',
  border: '#d6dce8',
  borderStrong: '#7f8ba2',
  onLapis: '#ffffff',
  success: '#1f7a4d',
  successSoft: '#e3f3ea',
  warning: '#8a5200',
  warningSoft: '#fff4dc',
  danger: '#b42318',
  dangerStrong: '#8f1b12',
  dangerSoft: '#fdeceb',
  focus: '#1f4e9e',
} as const;

/* 1rem = 16px on the web. */
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32, 7: 48, 8: 64 } as const;

export const radius = { control: 10, card: 16, pill: 999 } as const;

/** Big enough for a thumb. */
export const touchTarget = 48;

export const fontSize = { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, '2xl': 28, '3xl': 36 } as const;

/* Arabic needs taller lines than Latin so dots and marks do not collide. */
export const leading = { body: 1.75, tight: 1.35 } as const;

/*
 * On Android a custom font has one file per weight, chosen by name, so weights map to families.
 * The names match the files loaded in src/app/_layout.tsx.
 */
export const fonts = {
  regular: 'IBMPlexSansArabic_400Regular',
  medium: 'IBMPlexSansArabic_500Medium',
  bold: 'IBMPlexSansArabic_700Bold',
  display: 'ReemKufi_600SemiBold',
} as const;

export const duration = { fast: 120, base: 200 } as const;
