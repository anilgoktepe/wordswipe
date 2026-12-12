// Sprint 8 palette: every text/background pair below is at least 4.5:1 (WCAG
// AA) in its own mode — see docs/design-system.md for the measured ratios.
// `primary` is the brand colour for text, icons and tints; `primaryFill` is the
// solid colour behind white (`onPrimary`) text.  They are the same in light
// mode but not in dark, where no single indigo is legible both as text on the
// dark surface and as a fill under white text.
export const lightTheme = {
  background: '#F4F4F8',
  surface: '#FFFFFF',
  surfaceSecondary: '#EEEEF5',
  primary: '#5B52F0',
  primaryFill: '#5B52F0',
  onPrimary: '#FFFFFF',
  primaryMid: '#8B85FF',
  primaryLight: '#ECEAFF',
  cardBorder: '#E8E7F5',
  secondary: '#FF6584',
  accent: '#43D99D',
  text: '#1A1A2E',
  textSecondary: '#525868',
  textTertiary: '#62677A',
  border: '#E5E7EB',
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
};

export const darkTheme = {
  background: '#0D0D1B',
  surface: '#18182C',
  surfaceSecondary: '#23233A',
  primary: '#8F89FF',
  primaryFill: '#5B52F0',
  onPrimary: '#FFFFFF',
  primaryMid: '#9590FF',
  primaryLight: '#252250',
  cardBorder: '#2A2860',
  secondary: '#FF6584',
  accent: '#43D99D',
  text: '#F0F0F8',
  textSecondary: '#B4B4C6',
  textTertiary: '#9A9AB0',
  border: '#2E2E45',
  correct: '#34D399',
  correctLight: '#0F2A22',
  incorrect: '#F87171',
  incorrectLight: '#3A1418',
  warning: '#FBBF24',
  warningLight: '#33260A',
  info: '#60A5FA',
  infoLight: '#0F2340',
  card: '#18182C',
  cardShadow: 'rgba(0,0,0,0.35)',
  streak: '#FB923C',
  xp: '#FBBF24',
  overlay: 'rgba(0,0,0,0.6)',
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

/** Smallest tappable size (Apple HIG): 44 × 44 pt. */
export const minTouch = 44;

export const iconSize = { sm: 16, md: 20, lg: 24, xl: 32 };

/** Functional motion only: state changes, feedback, reveal. */
export const motion = { fast: 150, base: 220, slow: 300 };

export const typography = {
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
    fontSize: 18,
    fontWeight: '600' as const,
    fontFamily: 'Inter_600SemiBold',
    lineHeight: 24,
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
    fontSize: 11,
    fontWeight: '700' as const,
    letterSpacing: 1.2,
    fontFamily: 'Inter_700Bold',
    lineHeight: 15,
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

export const radius = {
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  full: 999,
};

// Neutral, low shadows: surfaces are separated mostly by hairline borders.
export const shadows = {
  sm: {
    shadowColor: '#1A1A2E',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  md: {
    shadowColor: '#1A1A2E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  lg: {
    shadowColor: '#1A1A2E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 6,
  },
};
