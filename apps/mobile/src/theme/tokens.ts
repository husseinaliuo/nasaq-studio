/*
 * The design system's tokens for the native app. They mirror packages/ui/src/styles/tokens.css
 * (the web app's source of truth); tokens.test.ts fails if a colour drifts from it.
 */

export const colors = {
  surface: '#0f0f10',
  surfaceRaised: '#17171a',
  surfaceHigh: '#1f1f23',
  ink: '#f2f0eb',
  inkMuted: '#a3a09a',
  inkSubtle: '#8a8780',
  border: '#2a2a2e',
  borderStrong: '#6e6e75',
  accent: '#edb23a',
  accentStrong: '#f3c463',
  accentSoft: '#2a2213',
  onAccent: '#17120a',
  paper: '#f2f0eb',
  paperInk: '#1a1916',
  paperMuted: '#5c5a54',
  paperWarn: '#a0420f',
  success: '#6cc896',
  successSoft: '#14251b',
  warning: '#e8a24a',
  warningSoft: '#2a1f10',
  danger: '#e07a5f',
  dangerStrong: '#ea9580',
  dangerSoft: '#2b1712',
  focus: '#edb23a',
} as const;

/* 1rem = 16px on the web. */
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32, 7: 48, 8: 64 } as const;

export const radius = { control: 10, card: 16, pill: 999 } as const;

/** Big enough for a thumb. */
export const touchTarget = 48;

export const fontSize = { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, '2xl': 28, '3xl': 36 } as const;

/* Arabic needs open lines so dots and marks do not collide; titles sit tighter. */
export const leading = { body: 1.6, tight: 1.25 } as const;

/*
 * On Android a custom font has one file per weight, chosen by name, so weights map to families.
 * The names match the files loaded in src/app/_layout.tsx.
 */
export const fonts = {
  regular: 'Vazirmatn_400Regular',
  medium: 'Vazirmatn_500Medium',
  semibold: 'Vazirmatn_600SemiBold',
  display: 'MarkaziText_600SemiBold',
} as const;

export const duration = { fast: 120, base: 200 } as const;
