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
export const radius = {
  sm: 8,
  chip: 10,
  poster: 16,
  control: 16,
  lg: 20,
  card: 24,
  pill: 999,
} as const;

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
  /** The poster weight of "Full-Bleed Cinema": big screen titles and the balance. */
  displayHeavy: 'Changa_800ExtraBold',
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

/**
 * "Full-Bleed Cinema" (direction A, the owner's choice on 17 December 2026): pictures fill their
 * cards and words sit on dark gradients over them, like a film poster. These are the gradients,
 * as CSS strings React Native draws with backgroundImage. Most run top to bottom, so they read
 * the same from right to left.
 */
const gold3 = (angle: number) =>
  'linear-gradient(' +
  angle +
  'deg, ' +
  colors.accentGradientStart +
  ' 0%, ' +
  colors.accent +
  ' 55%, ' +
  colors.accentGradientEnd +
  ' 100%)';

export const gradients = {
  /** The gold of Utu's sun, for the main action and the create button. */
  gold: gold3(135),
  /** Over a poster: a light shade at the top for its badges, dark at the bottom for its title. */
  poster:
    'linear-gradient(180deg, rgba(5,5,8,0.35) 0%, rgba(5,5,8,0) 30%, rgba(5,5,8,0.25) 50%, rgba(5,5,8,0.95) 100%)',
  /** Over the home hero picture: it melts into the page at the bottom. */
  hero:
    'linear-gradient(180deg, rgba(11,11,18,0.8) 0%, rgba(11,11,18,0.3) 30%, rgba(11,11,18,0.65) 64%, ' +
    colors.surface +
    ' 100%)',
  /** Over a full-screen reel: shade at the top for the title, more at the bottom for the words. */
  reelTop: 'linear-gradient(180deg, rgba(5,5,8,0.7) 0%, rgba(5,5,8,0) 100%)',
  reelBottom:
    'linear-gradient(180deg, rgba(5,5,8,0) 0%, rgba(5,5,8,0.55) 45%, rgba(5,5,8,0.96) 100%)',
  /** A poster with no picture (a scenario): night lit by the sun, violet while it works, red if not. */
  posterGold:
    'linear-gradient(160deg, #3a2f14 0%, ' +
    colors.surfaceRaised +
    ' 60%, ' +
    colors.surfaceDim +
    ' 100%)',
  posterViolet:
    'linear-gradient(160deg, #2c2758 0%, ' +
    colors.surfaceRaised +
    ' 60%, ' +
    colors.surfaceDim +
    ' 100%)',
  posterRed:
    'linear-gradient(160deg, #431c24 0%, ' +
    colors.surfaceRaised +
    ' 60%, ' +
    colors.surfaceDim +
    ' 100%)',
  /** The characters strip: violet light behind the faces. */
  violet: 'linear-gradient(160deg, rgba(139,123,255,0.32) 0%, rgba(22,22,31,0.95) 70%)',
  /** The credit ticket: warm gold glow on the night page. */
  ticket: 'linear-gradient(160deg, #3a3018 0%, #1d1a16 40%, #12121a 80%)',
} as const;

/** Glass over a picture: a see-through dark fill and a light hairline. */
export const glass = {
  backgroundColor: 'rgba(11,11,18,0.5)',
  borderColor: 'rgba(255,255,255,0.18)',
} as const;
