/*
 * The design system's tokens for the native app: "Saffron & Crimson" on ivory. They mirror
 * packages/ui/src/styles/tokens.css (the web app's source of truth); tokens.test.ts fails if a
 * colour drifts from it.
 */

export const colors = {
  surface: '#f8f5ee',
  surfaceRaised: '#ffffff',
  surfaceHigh: '#f3eee4',
  surfaceContainer: '#ece5d8',
  surfaceContainerHigh: '#e5ddce',
  surfaceDim: '#d8cebc',
  ink: '#211a15',
  inkMuted: '#52463b',
  inkSubtle: '#6a5f53',
  border: '#dcd2c0',
  borderStrong: '#817769',
  accent: '#780026',
  accentStrong: '#9f1239',
  accentSoft: '#fddadc',
  onAccent: '#ffffff',
  secondary: '#805600',
  secondaryContainer: '#feb63c',
  onSecondaryContainer: '#442c00',
  tertiary: '#004231',
  inverseSurface: '#372f29',
  inverseInk: '#f8f5ee',
  paper: '#ffffff',
  paperInk: '#211a15',
  paperMuted: '#52463b',
  paperWarn: '#93000a',
  success: '#1b6a52',
  successSoft: '#d9f2e6',
  warning: '#805600',
  warningSoft: '#ffefd2',
  danger: '#ba1a1a',
  dangerStrong: '#93000a',
  dangerSoft: '#ffdad6',
  focus: '#780026',
  chart1: '#2a6fb0',
  chart2: '#c27e00',
  chart3: '#a0457f',
  chartAxis: '#cfc4b1',
  chartFaint: '#a89c88',
} as const;

/** Multiples of 4. The page margin is 16 and the gap between sections is 24. */
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32, 7: 48, 8: 64 } as const;

/** Fields and chips 16, cards 24, buttons and pills fully round. */
export const radius = { sm: 8, control: 16, lg: 20, card: 24, pill: 999 } as const;

/** Big enough for a thumb. */
export const touchTarget = 48;

export const fontSize = { xs: 12, sm: 14, md: 16, lg: 18, xl: 20, '2xl': 24, '3xl': 28 } as const;

/** Arabic needs taller lines than Latin so dots and marks do not collide. */
export const leading = { body: 1.55, tight: 1.35 } as const;

/**
 * Changa for headlines, Almarai for everything you read and press, JetBrains Mono for times
 * and sizes like 9:16. Almarai has no medium weight, so labels use its bold.
 */
export const fonts = {
  regular: 'Almarai_400Regular',
  medium: 'Almarai_700Bold',
  semibold: 'Almarai_700Bold',
  display: 'Changa_600SemiBold',
  displayBold: 'Changa_700Bold',
  mono: 'JetBrainsMono_500Medium',
} as const;

/** Soft shadow in the ink's warm brown for raised cards: a hairline border first, then this. */
export const shadow = {
  shadowColor: '#211a15',
  shadowOpacity: 0.06,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
  elevation: 1,
} as const;

/** State changes 120ms; surfaces coming in 240ms, going out 160ms. */
export const duration = { fast: 120, base: 240, exit: 160 } as const;
