/**
 * Text that must not break mid-word, sized for a group of labels at once.
 *
 * iOS breaks a word that is wider than its line letter by letter, and
 * `adjustsFontSizeToFit` shrinks each label on its own.  On a quiz that made a
 * long correct answer the only small option (a visual hint), and in Word Match
 * one column much smaller than the other (Phase 3B.2.4 simulator QA).
 *
 * The screens measure each label's widest unbreakable run with a hidden Text
 * (hooks/useTextWidths) and ask here for ONE scale for the whole group, so the
 * size never depends on which label is long.  No react-native import: tested
 * under plain Node (scripts/quiz-test.ts TF, scripts/wordmatch-test.ts F).
 */

import { spacing } from './theme';

/** Room left for rounding between the measured and the laid-out text. */
export const FIT_MARGIN = 0.97;

/** Runs iOS may break between; a no-break space (U+00A0, U+202F) holds its words together. */
export function wordsOf(text: string): string[] {
  return text.split(/[^\S\u00A0\u202F]+/).filter(Boolean);
}

/** What a measuring Text renders: one run per line, so its widest line is the run that must fit. */
export function measureLines(text: string): string {
  return wordsOf(text).join('\n');
}

export interface FitInput {
  /** Widest unbreakable run of each label, measured at `naturalSize`. */
  tokenWidths: readonly number[];
  /** Text width each candidate layout leaves, the regular one first. */
  layouts: readonly number[];
  /** The labels' size at the user's text size. */
  naturalSize: number;
  /** Not shrunk below this while some layout can avoid it (never above `naturalSize`). */
  floorSize: number;
  /** Hard minimum when no layout can keep the floor. */
  minSize: number;
}

export interface Fit {
  /** One multiplier for every label of the group, ≤ 1. */
  scale: number;
  /** Index into `layouts`. */
  layout: number;
  /** False only when even `minSize` in the last layout is too wide. */
  fits: boolean;
}

export function sharedFit({ tokenWidths, layouts, naturalSize, floorSize, minSize }: FitInput): Fit {
  const widest = Math.max(0, ...tokenWidths);
  if (widest === 0 || layouts.length === 0) return { scale: 1, layout: 0, fits: true };
  const floor = Math.min(1, floorSize / naturalSize);
  for (let layout = 0; layout < layouts.length; layout++) {
    const scale = Math.min(1, (layouts[layout] * FIT_MARGIN) / widest);
    if (scale >= floor) return { scale, layout, fits: true };
  }
  const last = layouts.length - 1;
  const scale = (layouts[last] * FIT_MARGIN) / widest;
  const min = Math.min(floor, minSize / naturalSize);
  return { scale: Math.max(scale, min), layout: last, fits: scale >= min };
}

/** Width of each of `count` equal cells in a row with `gap` between them. */
export function equalShare(rowWidth: number, count: number, gap: number): number {
  return (rowWidth - gap * (count - 1)) / count;
}

/** True when every label fits on one line in an equal share of the row. */
export function rowFits(labelWidths: readonly number[], rowWidth: number, count: number, gap: number, chrome: number): boolean {
  return Math.max(0, ...labelWidths) <= (equalShare(rowWidth, count, gap) - chrome) * FIT_MARGIN;
}

/**
 * Dynamic Type caps for fixed copy that must keep whole words on a 375 pt
 * screen (confirm dialogs, end-of-session titles, empty states).  theme-test
 * checks every UI language's longest word against them with Inter's metrics.
 */
export const DIALOG_MAX_SCALE = { title: 2, body: 1.75 };
export const FIXED_COPY_MAX_SCALE = 2;

// ─── Quiz option row ────────────────────────────────────────────────────────

/** QuizScreen's option row; its styles read these numbers. */
export const QUIZ_OPTION = {
  fontSize: 16,
  maxScale: 2,
  minSize: 12,
  border: 2,
  badge: 38,
  icon: 24,
  /** Padding and gap of the regular, then the compact row. */
  pads: [spacing.md, spacing.sm] as const,
};

export function quizOptionLayouts(rowWidth: number): number[] {
  const { border, badge, icon, pads } = QUIZ_OPTION;
  // Two paddings and two gaps (badge | text | icon) of the same size.
  return pads.map(pad => rowWidth - 2 * border - badge - icon - 4 * pad);
}

export function quizOptionFit(tokenWidths: readonly number[], rowWidth: number, fontScale: number): Fit {
  const { fontSize, maxScale, minSize } = QUIZ_OPTION;
  return sharedFit({
    tokenWidths,
    layouts: quizOptionLayouts(rowWidth),
    naturalSize: fontSize * Math.min(fontScale, maxScale),
    floorSize: fontSize,
    minSize,
  });
}

// ─── Word Match board ───────────────────────────────────────────────────────

/** WordMatchScreen's two columns of tiles; its styles read these numbers. */
export const MATCH_TILE = {
  fontSize: 16,
  maxScale: 1.8,
  minSize: 12,
  /** The thickest tile border (selected / wrong), so a tap never reflows a label. */
  border: 2,
  layouts: [{ pad: spacing.sm, gap: spacing.md }, { pad: spacing.xs, gap: spacing.sm }] as const,
};

export function matchTileLayouts(boardWidth: number): number[] {
  return MATCH_TILE.layouts.map(({ pad, gap }) => equalShare(boardWidth, 2, gap) - 2 * pad - 2 * MATCH_TILE.border);
}

export function matchBoardFit(tokenWidths: readonly number[], boardWidth: number, fontScale: number): Fit {
  const { fontSize, maxScale, minSize } = MATCH_TILE;
  return sharedFit({
    tokenWidths,
    layouts: matchTileLayouts(boardWidth),
    naturalSize: fontSize * Math.min(fontScale, maxScale),
    floorSize: fontSize,
    minSize,
  });
}

// ─── My Words practice buttons ──────────────────────────────────────────────

/**
 * Horizontal space a Button (components/Button.tsx) keeps from its label:
 * padding lg and a 1.5 pt outline on each side.  The icon is not counted:
 * iOS wraps the label at the padded width and the icon overhangs the padding.
 */
export const MY_WORDS_BUTTON_CHROME = 2 * spacing.lg + 2 * 1.5;
