/*
 * The design system's tokens for the native app: "Midnight Cinema" (سينما الليل), the owner's
 * choice on 17 December 2026. A dark screening room: near-black pages, slightly lifted cards, the
 * gold of Utu's sun for what you can press (with dark ink on it), and violet as the second colour.
 * The pressed state of a gold or red control is lighter, not darker. The app has its own palette;
 * the web studio keeps the shared tokens in packages/ui/src/styles/tokens.css. The app keeps every
 * colour name the web has, and tokens.test.ts checks that and that each pair passes WCAG AA.
 */

export const colors = {
  surface: '#0b0b12',
  surfaceRaised: '#16161f',
  surfaceHigh: '#1e1e2a',
  surfaceContainer: '#252532',
  surfaceContainerHigh: '#2d2d3c',
  surfaceDim: '#050508',
  surfaceBar: '#101018',
  ink: '#f4f1ea',
  inkMuted: '#b3aea4',
  inkSubtle: '#9a958c',
  border: '#2a2a3a',
  borderStrong: '#77738a',
  accent: '#f5b73e',
  accentStrong: '#ffcc66',
  accentSoft: '#2e2615',
  onAccent: '#1a1205',
  accentGradientStart: '#ffd36b',
  accentGradientEnd: '#e08a1e',
  secondary: '#8b7bff',
  secondaryContainer: '#2a2416',
  onSecondaryContainer: '#f5c45a',
  tertiary: '#3ddc97',
  inverseSurface: '#050508',
  inverseInk: '#f4f1ea',
  paper: '#1c1c27',
  paperInk: '#f4f1ea',
  paperMuted: '#b3aea4',
  paperWarn: '#ff8a96',
  success: '#3ddc97',
  successSoft: '#10291f',
  warning: '#ffb454',
  warningSoft: '#2b2010',
  danger: '#ff6b7a',
  dangerStrong: '#ff8f9b',
  dangerSoft: '#2e1519',
  focus: '#ffd36b',
  chart1: '#5aa9ff',
  chart2: '#f5b73e',
  chart3: '#e879c6',
  chartAxis: '#3a3a4c',
  chartFaint: '#6f6a62',
} as const;

/** A see-through dark layer over a video, so light words on it stay readable. */
export const scrim = colors.surfaceDim + 'b3';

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

/** A deep black shadow for raised cards (on a dark page): a hairline border first, then this. */
export const shadow = {
  shadowColor: '#000000',
  shadowOpacity: 0.45,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 1,
} as const;

/** State changes 120ms; surfaces coming in 240ms, going out 160ms. */
export const duration = { fast: 120, base: 240, exit: 160 } as const;
