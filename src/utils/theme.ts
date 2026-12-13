// Design System v2 (UI/UX 2.0 Faz 1, "Playful Premium"): violet-tinted
// neutrals (lavender page, plum text).  Every text/background pair is at least
// 4.5:1 (WCAG AA) in its own mode; scripts/theme-test.ts computes them from
// these values and docs/design-system.md §2 lists them.
// `primary` is the brand colour for text, icons and tints; `primaryFill` is the
// solid colour behind white (`onPrimary`) text.  They are the same in light
// mode but not in dark, where no single indigo is legible both as text on the
// dark surface and as a fill under white text.
// `surfaceRaised` is a card lifted off the page (the flashcard back face).  In
// light mode it is white and the depth comes from `elevation`; dark mode has no
// shadow, so it is a lighter tone with a `surfaceRaisedBorder` edge (3:1 on the
// page; the old flashcard back was 1.11:1 and nearly vanished).
// `family` holds the concept colours (Iris = lesson, Sky = review, Apricot =
// Zorlu, Blackberry = Cümle Kur, Sea green = word pool / Pekişti) and `reward`
// the points (honey) and streak (ember) colours.  On a `fill` write `ink`,
// `text` or `textSecondary`, never `textTertiary` or white; a pastel is only
// 1.1–1.35:1 from the page, so a pastel card also carries its `line` edge.
// Correct green and incorrect red are reserved for answers: no family, reward
// or Premium surface borrows them.
export const lightTheme = {
  background: '#F7F5FF',
  surface: '#FFFFFF',
  surfaceSecondary: '#EFECFA',
  surfaceRaised: '#FFFFFF',
  surfaceRaisedBorder: '#E8E7F5',
  castsShadow: true,
  primary: '#5B52F0',
  primaryFill: '#5B52F0',
  onPrimary: '#FFFFFF',
  primaryMid: '#8B85FF',
  primaryLight: '#ECEAFF',
  cardBorder: '#E8E7F5',
  secondary: '#FF6584',
  accent: '#43D99D',
  text: '#1B1530',
  textSecondary: '#554D6B',
  textTertiary: '#6B6385',
  border: '#E4DEFF',
  correct: '#047857',
  correctLight: '#D1FAE5',
  incorrect: '#B42318',
  incorrectLight: '#FEE2E2',
  warning: '#A15C07',
  warningLight: '#FEF3C7',
  info: '#1D5FD1',
  infoLight: '#E6EFFD',
  card: '#FFFFFF',
  cardShadow: 'rgba(26, 26, 46, 0.08)',
  streak: '#C2410C',
  xp: '#B45309',
  overlay: 'rgba(0,0,0,0.4)',
  family: {
    iris:       { fill: '#E9E5FF', ink: '#4B3FD9', line: '#D4CCFF' },
    sky:        { fill: '#DDEBFF', ink: '#1A56BF', line: '#BFD8FF' },
    apricot:    { fill: '#FFE6D1', ink: '#943F09', line: '#FFD0AA' },
    blackberry: { fill: '#FBDDEE', ink: '#A3247A', line: '#F6C2DF' },
    seaGreen:   { fill: '#D3F2EE', ink: '#0B6560', line: '#A9E6DE' },
  },
  // Text inks for points and streak on their pastel.  `xp` / `streak` above
  // stay the icon colours: on these fills they reach only 4.51 / 4.52.
  reward: {
    honey: { fill: '#FEF3C7', ink: '#92400E' },
    ember: { fill: '#FFEDD5', ink: '#9A3412' },
  },
};

export const darkTheme = {
  background: '#0F0D1C',
  surface: '#1A1730',
  surfaceSecondary: '#24203F',
  surfaceRaised: '#2A2550',
  surfaceRaisedBorder: '#6A5FB8',
  castsShadow: false,
  primary: '#9D95FF',
  primaryFill: '#5B52F0',
  onPrimary: '#FFFFFF',
  primaryMid: '#9590FF',
  primaryLight: '#252250',
  cardBorder: '#2A2860',
  secondary: '#FF6584',
  accent: '#43D99D',
  text: '#F2F0FA',
  textSecondary: '#BDB7D4',
  textTertiary: '#9C94B3',
  border: '#3A3466',
  correct: '#34D399',
  correctLight: '#0F2A22',
  incorrect: '#F87171',
  incorrectLight: '#3A1418',
  warning: '#FBBF24',
  warningLight: '#33260A',
  info: '#60A5FA',
  infoLight: '#0F2340',
  card: '#1A1730',
  cardShadow: 'rgba(0,0,0,0.35)',
  streak: '#FB923C',
  xp: '#FBBF24',
  overlay: 'rgba(0,0,0,0.6)',
  family: {
    iris:       { fill: '#2A2455', ink: '#B7B0FF', line: '#463E8C' },
    sky:        { fill: '#132A47', ink: '#8DBBFF', line: '#24497A' },
    apricot:    { fill: '#3A2412', ink: '#FDBA8C', line: '#6B4220' },
    blackberry: { fill: '#3A1631', ink: '#F59ACB', line: '#6A2A5B' },
    seaGreen:   { fill: '#0E302D', ink: '#5EEAD4', line: '#1D5A54' },
  },
  reward: {
    honey: { fill: '#33270B', ink: '#FCD34D' },
    ember: { fill: '#3A1E0E', ink: '#FDBA74' },
  },
};

export type Theme = typeof lightTheme;

// Sprint 8.1 brand surface: one deep indigo → violet field, the same in both
// modes, used only where WordSwipe signs its name (Home status, the flashcard
// front, Results, the paywall hero).  Everything on it is measured against
// BOTH stops (docs/design-system.md §2): white ≥ 6.33, onBrandSecondary ≥ 4.98,
// white on a `tint` chip ≥ 4.56.  The `xp`/`streak` icons sit ON a `tint` chip,
// so they are measured there: ≥ 3.16 / 3.37 (graphics, 3:1).  `streak` was
// #FDBA74, which reached only 2.70 on the chip.
export const brand = {
  gradient: ['#4B3FD9', '#6A3FD8'] as const,
  onBrand: '#FFFFFF',
  onBrandSecondary: '#E4E1FF',
  tint: 'rgba(255,255,255,0.16)',
  xp: '#FCD34D',
  streak: '#FED7AA',
  // Reward gold, graphics only and only on this field (GoalRing's complete
  // frame): ≥ 3.89 on #6A3FD8, 4.29 on #4B3FD9.  Never text, never on white.
  gold: '#F5C451',
  // GoalRing's empty track: white at this opacity, drawn as ONE faded layer so
  // overlapping pieces don't double it.  White fill on it ≥ 4.03 (#6A3FD8) /
  // 4.34 (#4B3FD9); the track itself is ≥ 1.57 against the field (`tint`'s
  // 16 % gave 1.39 and read as disabled on the simulator).
  ringTrackOpacity: 0.22,
  // The second permitted gradient: only the daily-goal / milestone
  // celebration panel.  Everything above is measured on its stops too: white
  // ≥ 6.65, onBrandSecondary ≥ 5.23, white on `tint` ≥ 4.75, gold ≥ 4.08,
  // xp / streak icons on `tint` ≥ 3.29 / 3.51.
  celebrationGradient: ['#5B3FD9', '#8B2F8F'] as const,
};

export const getTheme = (darkMode: boolean): Theme =>
  darkMode ? darkTheme : lightTheme;

/** The user's appearance choice; 'system' follows the device setting. */
export type ThemePreference = 'system' | 'light' | 'dark';

export const isThemePreference = (v: unknown): v is ThemePreference =>
  v === 'system' || v === 'light' || v === 'dark';

export const resolveDarkMode = (preference: ThemePreference, systemDark: boolean): boolean =>
  preference === 'system' ? systemDark : preference === 'dark';

/** Semantic tones shared by Notice, StageBadge, ActionRow and status chips. */
export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info';

/** Foreground (text/icon) and tinted background for a tone; both modes ≥ 4.5:1. */
export const toneColors = (theme: Theme, tone: Tone): { fg: string; bg: string } => {
  switch (tone) {
    case 'primary': return { fg: theme.primary, bg: theme.primaryLight };
    case 'success': return { fg: theme.correct, bg: theme.correctLight };
    case 'warning': return { fg: theme.warning, bg: theme.warningLight };
    case 'error':   return { fg: theme.incorrect, bg: theme.incorrectLight };
    case 'info':    return { fg: theme.info, bg: theme.infoLight };
    default:        return { fg: theme.textSecondary, bg: theme.surfaceSecondary };
  }
};

/**
 * Inset well on the raised flashcard back (example box, back POS chip), in the
 * Iris (lesson) family.  Where depth comes from a shadow (light) the well is
 * the Iris fill; where depth comes from tone (dark) the Iris fill equals
 * surfaceRaised (1.00:1), so the well drops to the page tone instead.  Both
 * carry the Iris line edge; the ink marks the target word.
 */
export const exampleWell = (theme: Theme): { bg: string; line: string; ink: string } => ({
  bg: theme.castsShadow ? theme.family.iris.fill : theme.background,
  line: theme.family.iris.line,
  ink: theme.family.iris.ink,
});

/** Smallest tappable size (Apple HIG): 44 × 44 pt. */
export const minTouch = 44;

export const iconSize = { sm: 16, md: 20, lg: 24, xl: 32 };

/**
 * Functional motion only: state changes, feedback, reveal (ms).  `celebrate`
 * is the floor for a real progress event; a multi-step one may run to 900.
 * `enter` is the cubic-bezier control points for entrances
 * (`Easing.bezier(...motion.enter)`), `press` the RN `Animated.spring` config
 * for a pressed control.  Reduce Motion skips decoration, never state.
 */
export const motion = {
  fast: 150,
  base: 220,
  slow: 320,
  celebrate: 600,
  enter: [0.2, 0.8, 0.2, 1] as const,
  press: { stiffness: 220, damping: 18, mass: 1 },
};

/**
 * Type scale.  `display` is for big numbers (goal count, celebration) and uses
 * tabular figures so digits do not shift as they change; any other number
 * that updates in place takes `fontVariant: ['tabular-nums']` too.
 */
export const typography = {
  display: {
    fontSize: 40,
    fontWeight: '800' as const,
    letterSpacing: -0.8,
    fontFamily: 'Inter_800ExtraBold',
    lineHeight: 44,
    fontVariant: ['tabular-nums' as const],
  },
  h1: {
    fontSize: 32,
    fontWeight: '800' as const,
    letterSpacing: -0.5,
    fontFamily: 'Inter_800ExtraBold',
    lineHeight: 38,
  },
  h2: {
    fontSize: 26,
    fontWeight: '700' as const,
    letterSpacing: -0.3,
    fontFamily: 'Inter_700Bold',
    lineHeight: 32,
  },
  h3: {
    fontSize: 20,
    fontWeight: '700' as const,
    fontFamily: 'Inter_700Bold',
    lineHeight: 26,
  },
  h4: {
    fontSize: 17,
    fontWeight: '600' as const,
    fontFamily: 'Inter_600SemiBold',
    lineHeight: 22,
  },
  body: {
    fontSize: 16,
    fontWeight: '400' as const,
    fontFamily: 'Inter_400Regular',
    lineHeight: 23,
  },
  bodyBold: {
    fontSize: 16,
    fontWeight: '600' as const,
    fontFamily: 'Inter_600SemiBold',
    lineHeight: 23,
  },
  caption: {
    fontSize: 13,
    fontWeight: '500' as const,
    fontFamily: 'Inter_500Medium',
    lineHeight: 18,
  },
  small: {
    fontSize: 11,
    fontWeight: '500' as const,
    fontFamily: 'Inter_500Medium',
    lineHeight: 15,
  },
  label: {
    fontSize: 12,
    fontWeight: '700' as const,
    letterSpacing: 1.2,
    fontFamily: 'Inter_700Bold',
    lineHeight: 16,
  },
  word: {
    fontSize: 36,
    fontWeight: '800' as const,
    letterSpacing: -0.5,
    fontFamily: 'Inter_800ExtraBold',
    lineHeight: 42,
  },
  meaning: {
    fontSize: 22,
    fontWeight: '600' as const,
    fontFamily: 'Inter_600SemiBold',
    lineHeight: 28,
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

/** Corners: chip 10, row / answer option 16 (md), card 24 (lg), hero / panel 32 (xl), pill. */
export const radius = {
  sm: 8,
  chip: 10,
  md: 16,
  lg: 24,
  xl: 32,
  full: 999,
};

// Light-mode depth, low and violet-tinted: sm / md / lg are the design
// system's e1 / e2 / e3.  Dark mode draws no shadow (a coloured glow on a dark
// page reads as decoration); depth there is `surfaceRaised` + its border.
// Apply them through `elevation(theme, level)`, not by spreading `shadows`.
const SHADOW = '#3E2FB8';
export const shadows = {
  sm: {
    shadowColor: SHADOW,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 1,
  },
  md: {
    shadowColor: SHADOW,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 24,
    elevation: 3,
  },
  lg: {
    shadowColor: SHADOW,
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.14,
    shadowRadius: 40,
    elevation: 6,
  },
};

const NO_SHADOW = { ...shadows.sm, shadowOpacity: 0, elevation: 0 };

export const elevation = (theme: { castsShadow?: boolean }, level: keyof typeof shadows) =>
  theme.castsShadow === false ? NO_SHADOW : shadows[level];
