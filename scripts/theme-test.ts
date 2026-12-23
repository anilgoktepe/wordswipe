/**
 * theme-test.ts
 *
 * Design System v2 (UI/UX 2.0 Faz 1) invariants for src/utils/theme.ts:
 * WCAG contrast of every text / graphic pair the design system promises, the
 * violet-tinted neutrals, the surface hierarchy, the reserved meaning of the
 * correct / incorrect colours, and the type / motion / elevation scales.
 * Runner: tsx scripts/theme-test.ts
 *
 * Imports the real tokens — no copy of a colour lives here.  theme.ts has no
 * react-native import, so it loads under plain Node.  Ratios are computed with
 * the WCAG 2.x formula; they are calculations, not simulator measurements.
 */

import {
  lightTheme, darkTheme, brand, toneColors, exampleWell, typography, motion, radius, shadows, elevation,
  type Theme, type Tone,
} from '../src/utils/theme';

// ─── Test runner ──────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function check(label: string, ok: boolean, detail = '') {
  if (ok) {
    console.log(`  \x1b[32m✓\x1b[0m \x1b[2m${label}\x1b[0m`);
    passed++;
  } else {
    console.log(`  \x1b[31m✗ ${label}\x1b[0m${detail ? `\n      ${detail}` : ''}`);
    failed++;
  }
}

function section(title: string) {
  console.log(`\n\x1b[1m${title}\x1b[0m`);
}

// ─── Colour maths (WCAG 2.x) ──────────────────────────────────────────────────

const HEX = /^#[0-9A-Fa-f]{6}$/;

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** NaN for anything that is not #RRGGBB, so a missing token fails its check instead of crashing. */
function luminance(hex: string | undefined): number {
  if (!hex || !HEX.test(hex)) return NaN;
  const [r, g, b] = rgb(hex).map(c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `fg` at `alpha` composited over the opaque `bg`. */
function over(fg: string, alpha: number, bg: string): string {
  const f = rgb(fg);
  const b = rgb(bg);
  return '#' + f.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('');
}

function atLeast(label: string, fg: string | undefined, bg: string | undefined, min: number) {
  if (!fg || !bg || !HEX.test(fg) || !HEX.test(bg)) {
    check(label, false, `not a #RRGGBB pair: ${fg} / ${bg}`);
    return;
  }
  const r = contrast(fg, bg);
  check(`${label} ${r.toFixed(2)} ≥ ${min}`, r >= min, `${fg} on ${bg} = ${r.toFixed(2)}`);
}

/** Violet-tinted: blue leads, then red, then green (lavender, plum, aubergine). */
function violet(hex: string | undefined): boolean {
  if (!hex || !HEX.test(hex)) return false;
  const [r, g, b] = rgb(hex);
  return b > r && r > g;
}

const MODES: [string, Theme][] = [['light', lightTheme], ['dark', darkTheme]];
const TEXT = 4.5;
const GRAPHIC = 3;

// ─── N: neutrals and surfaces ────────────────────────────────────────────────

section('N  Neutrals and surfaces');

for (const [mode, t] of MODES) {
  const surfaces = { background: t.background, surface: t.surface, surfaceSecondary: t.surfaceSecondary, surfaceRaised: t.surfaceRaised };
  for (const ink of ['text', 'textSecondary', 'textTertiary'] as const) {
    for (const [name, bg] of Object.entries(surfaces)) atLeast(`N1 ${mode} ${ink} on ${name}`, t[ink], bg, TEXT);
  }
  for (const name of ['background', 'surface', 'surfaceRaised', 'primaryLight'] as const) {
    atLeast(`N2 ${mode} primary on ${name}`, t.primary, t[name], TEXT);
  }
  atLeast(`N3 ${mode} onPrimary on primaryFill`, t.onPrimary, t.primaryFill, TEXT);
  for (const tone of ['neutral', 'primary', 'success', 'warning', 'error', 'info'] as Tone[]) {
    const { fg, bg } = toneColors(t, tone);
    atLeast(`N4 ${mode} toneColors(${tone}) fg on bg`, fg, bg, TEXT);
  }
  atLeast(`N5 ${mode} xp on surface`, t.xp, t.surface, TEXT);
  atLeast(`N5 ${mode} streak on surface`, t.streak, t.surface, TEXT);

  const tinted = ['background', 'surfaceSecondary', 'border', 'text', 'textSecondary', 'textTertiary'] as const;
  for (const k of tinted) check(`N6 ${mode} ${k} is violet-tinted (${t[k]})`, violet(t[k]));
  check(`N7 ${mode} card follows surface`, t.card === t.surface, `${t.card} vs ${t.surface}`);
}

// Surface hierarchy.  Dark mode has no shadow, so depth is a lighter tone plus
// an edge that holds 3:1 against the page (the flashcard back was 1.11:1).
check('N8 dark surfaceRaised is lighter than surface, surface lighter than background',
  luminance(darkTheme.surfaceRaised) > luminance(darkTheme.surface) && luminance(darkTheme.surface) > luminance(darkTheme.background));
check('N8 dark surfaceRaised is violet-tinted', violet(darkTheme.surfaceRaised));
atLeast('N9 dark surfaceRaisedBorder on background', darkTheme.surfaceRaisedBorder, darkTheme.background, GRAPHIC);
atLeast('N9 dark surfaceRaisedBorder on surface', darkTheme.surfaceRaisedBorder, darkTheme.surface, GRAPHIC);
check('N10 light surfaceRaised stays white (depth comes from the light-mode shadow)', lightTheme.surfaceRaised === '#FFFFFF');

// ─── F: concept families and rewards ─────────────────────────────────────────

section('F  Concept families (fill / ink / line) and rewards');

const FAMILIES = ['iris', 'sky', 'apricot', 'blackberry', 'seaGreen'] as const;
const REWARDS = ['honey', 'ember'] as const;

for (const [mode, t] of MODES) {
  for (const k of FAMILIES) {
    const f = t.family?.[k];
    atLeast(`F1 ${mode} ${k} ink on fill`, f?.ink, f?.fill, TEXT);
    atLeast(`F2 ${mode} text on ${k} fill`, t.text, f?.fill, TEXT);
    atLeast(`F2 ${mode} textSecondary on ${k} fill`, t.textSecondary, f?.fill, TEXT);
    // A pastel sits 1.1–1.35:1 from the page, so its card needs the line edge.
    check(`F3 ${mode} ${k} has a line edge distinct from its fill`, !!f?.line && HEX.test(f.line) && f.line !== f.fill);
  }
  for (const k of REWARDS) {
    const f = t.reward?.[k];
    atLeast(`F4 ${mode} ${k} ink on fill`, f?.ink, f?.fill, TEXT);
    atLeast(`F4 ${mode} text on ${k} fill`, t.text, f?.fill, TEXT);
    atLeast(`F4 ${mode} textSecondary on ${k} fill`, t.textSecondary, f?.fill, TEXT);
  }
  // Correct green and incorrect red are reserved: no family or reward wears them.
  const reserved = new Set([t.correct, t.correctLight, t.incorrect, t.incorrectLight].map(c => c.toUpperCase()));
  const worn = [...FAMILIES.map(k => t.family?.[k]), ...REWARDS.map(k => t.reward?.[k])]
    .flatMap(f => (f ? Object.values(f) : []))
    .filter(c => reserved.has(String(c).toUpperCase()));
  check(`F5 ${mode} no family or reward reuses the correct / incorrect colours`, worn.length === 0, worn.join(', '));
  atLeast(`F6 ${mode} correct on correctLight`, t.correct, t.correctLight, TEXT);
  atLeast(`F6 ${mode} incorrect on incorrectLight`, t.incorrect, t.incorrectLight, TEXT);
}

// ─── B: brand and celebration gradients ──────────────────────────────────────

section('B  Brand and celebration gradients (both stops, weak stop decides)');

const GRADIENTS: [string, readonly string[] | undefined][] = [
  ['brand', brand.gradient],
  ['celebration', brand.celebrationGradient],
];

for (const [name, stops] of GRADIENTS) {
  check(`B0 ${name} gradient has two stops`, !!stops && stops.length === 2);
  for (const stop of stops ?? []) {
    const tint = over('#FFFFFF', 0.16, stop);
    atLeast(`B1 ${name} ${stop} onBrand`, brand.onBrand, stop, TEXT);
    atLeast(`B1 ${name} ${stop} onBrandSecondary`, brand.onBrandSecondary, stop, TEXT);
    atLeast(`B2 ${name} ${stop} onBrand on the 16 % tint chip`, brand.onBrand, tint, TEXT);
    atLeast(`B3 ${name} ${stop} xp icon on the tint chip`, brand.xp, tint, GRAPHIC);
    atLeast(`B3 ${name} ${stop} streak icon on the tint chip`, brand.streak, tint, GRAPHIC);
    atLeast(`B4 ${name} ${stop} gold (graphics only)`, brand.gold, stop, GRAPHIC);
    atLeast(`B5 ${name} ${stop} GoalRing fill on its ringTrackOpacity track`, brand.onBrand, over('#FFFFFF', brand.ringTrackOpacity, stop), GRAPHIC);
  }
}
check('B6 brand.tint is still 16 % white (B2/B3 assume it)', brand.tint === 'rgba(255,255,255,0.16)');

// ─── T: type scale ───────────────────────────────────────────────────────────

section('T  Type scale');

for (const [name, s] of Object.entries(typography)) {
  check(`T1 ${name} is at least 11 pt`, s.fontSize >= 11, `${s.fontSize}`);
  check(`T2 ${name} line height clears its size (no clipped glyphs)`, s.lineHeight > s.fontSize, `${s.fontSize}/${s.lineHeight}`);
  check(`T3 ${name} uses Inter`, s.fontFamily.startsWith('Inter_'));
}
const display = (typography as Record<string, { fontVariant?: readonly string[] }>).display;
check('T4 display preset exists for big numbers', !!display);
check('T4 display uses tabular figures', !!display?.fontVariant?.includes('tabular-nums'));

// ─── M / R / E: motion, radius, elevation ────────────────────────────────────

section('M  Motion, R  radius, E  elevation');

const m = motion as typeof motion & { celebrate?: number; enter?: readonly number[] };
check('M1 fast < base < slow < celebrate', motion.fast < motion.base && motion.base < motion.slow && motion.slow < (m.celebrate ?? 0));
check('M2 celebrate stays within 600–900 ms', (m.celebrate ?? 0) >= 600 && (m.celebrate ?? 0) <= 900, `${m.celebrate}`);
check('M3 enter curve is a cubic bezier with x in [0, 1]',
  Array.isArray(m.enter) && m.enter.length === 4 && [m.enter[0], m.enter[2]].every(x => x >= 0 && x <= 1));

const r = radius as typeof radius & { chip?: number };
check('R1 radius scale ascends: sm < chip < md < lg < xl < full',
  radius.sm < (r.chip ?? 0) && (r.chip ?? 0) < radius.md && radius.md < radius.lg && radius.lg < radius.xl && radius.xl < radius.full);

for (const k of ['sm', 'md', 'lg'] as const) {
  check(`E1 shadows.${k} is violet-tinted (${shadows[k].shadowColor})`, violet(shadows[k].shadowColor));
  check(`E2 elevation(lightTheme, ${k}) is shadows.${k}`, typeof elevation === 'function' && elevation(lightTheme, k) === shadows[k]);
  const dark = typeof elevation === 'function' ? elevation(darkTheme, k) : undefined;
  check(`E3 elevation(darkTheme, ${k}) draws no shadow`, !!dark && dark.shadowOpacity === 0 && dark.elevation === 0);
}
check('E4 shadows deepen sm < md < lg', shadows.sm.shadowRadius < shadows.md.shadowRadius && shadows.md.shadowRadius < shadows.lg.shadowRadius);

// ─── Q: Quiz 2.0 (Faz 2) — every pair the quiz screen draws ──────────────────
//
// Text ≥ 4.5 (the direction label and chips are 12–13 pt); state icons and
// the state rings that tell correct from wrong without colour alone ≥ 3.

section('Q  Quiz 2.0 pairs');
for (const [mode, t] of MODES) {
  const iris = t.family.iris;
  const ember = t.reward.ember;
  atLeast(`Q1 ${mode} word (text) on the Iris question card`, t.text, iris.fill, TEXT);
  atLeast(`Q1 ${mode} instruction (textSecondary) on the Iris card`, t.textSecondary, iris.fill, TEXT);
  atLeast(`Q1 ${mode} direction label (iris ink) on the Iris card`, iris.ink, iris.fill, TEXT);
  atLeast(`Q2 ${mode} streak pill text (Kor ink) on Kor fill`, ember.ink, ember.fill, TEXT);
  for (const [state, ink, fill] of [['correct', t.correct, t.correctLight], ['wrong', t.incorrect, t.incorrectLight]] as const) {
    atLeast(`Q3 ${mode} ${state} option text and counter on its row`, ink, fill, TEXT);
    atLeast(`Q3 ${mode} ${state} letter on the surface badge disc`, ink, t.surface, TEXT);
    atLeast(`Q3 ${mode} ${state} ring / border / icon against its row`, ink, fill, GRAPHIC);
    atLeast(`Q3 ${mode} ${state} row border against the screen`, ink, t.background, GRAPHIC);
  }
  atLeast(`Q4 ${mode} option text on its surface`, t.text, t.surface, TEXT);
  atLeast(`Q4 ${mode} option letter on the default badge`, t.text, t.surfaceSecondary, TEXT);
  atLeast(`Q5 ${mode} "Puan yok" chip`, t.textSecondary, t.surfaceSecondary, TEXT);
  const info = toneColors(t, 'info');
  atLeast(`Q5 ${mode} "Yeniden soru" chip`, info.fg, info.bg, TEXT);
  atLeast(`Q6 ${mode} "+N XP" on its pill`, '#FFFFFF', t.primaryFill, TEXT);
}

section('C  Flashcard 2.0 back face');
// The back face is surfaceRaised.  Its inset well (example box and POS chip)
// must read as a separate area: the old dark chip / box sat 1.04–1.07:1 from
// the card and vanished.  1.2:1 fill or a 1.5:1 edge is this design system's
// separation floor for a non-interactive container — a design threshold, not
// a WCAG rule (WCAG 1.4.11 covers controls, not containers).
for (const [mode, t] of MODES) {
  const w = exampleWell(t);
  atLeast(`C1 ${mode} example sentence (text) in the well`, t.text, w.bg, TEXT);
  atLeast(`C1 ${mode} Turkish example (textSecondary) in the well`, t.textSecondary, w.bg, TEXT);
  atLeast(`C1 ${mode} highlighted target word / POS chip text (well ink) in the well`, w.ink, w.bg, TEXT);
  atLeast(`C2 ${mode} source word (well ink) on the back face`, w.ink, t.surfaceRaised, TEXT);
  atLeast(`C3 ${mode} well fill apart from the back face`, w.bg, t.surfaceRaised, 1.2);
  atLeast(`C3 ${mode} well edge apart from the back face`, w.line, t.surfaceRaised, 1.5);
  atLeast(`C4 ${mode} "Teste geç" (primary) on the page`, t.primary, t.background, TEXT);
}

// ─── H: Home 2.0 (Faz 4) — every new pair the home screen draws ──────────────
//
// Text ≥ 4.5; graphics that carry state (week-day disc / ring / dot, goal
// ring fill, family icons) ≥ 3.  The brand field is the same in both modes,
// so its pairs run once against BOTH stops; the flat hero (theme.surface,
// while the celebration panel holds the gradient) runs per mode.

section('H  Home 2.0 pairs');
for (const stop of brand.gradient) {
  atLeast(`H1 brand ${stop} week day done disc (white)`, brand.onBrand, stop, GRAPHIC);
  atLeast(`H1 brand ${stop} today's open ring (white)`, brand.onBrand, stop, GRAPHIC);
  atLeast(`H1 brand ${stop} no-record dot (onBrandSecondary)`, brand.onBrandSecondary, stop, GRAPHIC);
  atLeast(`H1 brand ${stop} day labels and "Nasıl sayılır?" (onBrandSecondary)`, brand.onBrandSecondary, stop, TEXT);
  atLeast(`H1 brand ${stop} "+N ders" chip text (white on tint)`, brand.onBrand, over('#FFFFFF', 0.16, stop), TEXT);
}
atLeast('H1 brand week day check (indigo) on its white disc', brand.gradient[0], brand.onBrand, GRAPHIC);
for (const stop of brand.celebrationGradient) {
  atLeast(`H2 celebration ${stop} white CTA against the panel`, brand.onBrand, stop, GRAPHIC);
}
atLeast('H2 celebration CTA label (indigo) on white', brand.gradient[0], brand.onBrand, TEXT);
for (const [mode, t] of MODES) {
  const ember = t.reward.ember;
  const honey = t.reward.honey;
  // Flat hero
  atLeast(`H3 ${mode} flat hero week day done disc (Kor ink) on surface`, ember.ink, t.surface, GRAPHIC);
  atLeast(`H3 ${mode} flat hero week day check (surface) on its disc`, t.surface, ember.ink, GRAPHIC);
  atLeast(`H3 ${mode} flat hero today's ring (primary) on surface`, t.primary, t.surface, GRAPHIC);
  atLeast(`H3 ${mode} flat hero no-record dot (textTertiary) on surface`, t.textTertiary, t.surface, GRAPHIC);
  atLeast(`H3 ${mode} flat hero day labels (textSecondary) on surface`, t.textSecondary, t.surface, TEXT);
  atLeast(`H3 ${mode} flat hero goal ring fill (primary) on surface`, t.primary, t.surface, GRAPHIC);
  atLeast(`H3 ${mode} flat hero streak chip text (Kor)`, ember.ink, ember.fill, TEXT);
  atLeast(`H3 ${mode} flat hero streak icon on its chip`, t.streak, ember.fill, GRAPHIC);
  atLeast(`H3 ${mode} flat hero points chip text (Bal)`, honey.ink, honey.fill, TEXT);
  atLeast(`H3 ${mode} flat hero points icon on its chip`, t.xp, honey.fill, GRAPHIC);
  atLeast(`H3 ${mode} flat hero "+N ders" chip (primary on primaryLight)`, t.primary, t.primaryLight, TEXT);
  // Plan card
  atLeast(`H4 ${mode} plan title and status (text) on surface`, t.text, t.surface, TEXT);
  atLeast(`H4 ${mode} plan subtitle (textSecondary) on surface`, t.textSecondary, t.surface, TEXT);
  atLeast(`H4 ${mode} plan text buttons (primary) on surface`, t.primary, t.surface, TEXT);
  atLeast(`H4 ${mode} plan "done" icon (correct) on surface`, t.correct, t.surface, GRAPHIC);
  atLeast(`H4 ${mode} plan "welcome back" icon (info) on surface`, t.info, t.surface, GRAPHIC);
  // Practice cards: family fill, line edge and icon tile, ink icon and count
  for (const k of ['sky', 'apricot', 'blackberry', 'seaGreen'] as const) {
    const f = t.family[k];
    atLeast(`H5 ${mode} ${k} card title (text) on its fill`, t.text, f.fill, TEXT);
    atLeast(`H5 ${mode} ${k} card subtitle (textSecondary) on its fill`, t.textSecondary, f.fill, TEXT);
    atLeast(`H5 ${mode} ${k} icon (ink) on its tile (line)`, f.ink, f.line, GRAPHIC);
    atLeast(`H5 ${mode} ${k} count badge (ink) on surface`, f.ink, t.surface, TEXT);
  }
  // A card with nothing to do is neutral: surface, border, grey icon.
  atLeast(`H6 ${mode} calm card subtitle (textSecondary) on surface`, t.textSecondary, t.surface, TEXT);
  atLeast(`H6 ${mode} calm card icon (textSecondary) on its tile`, t.textSecondary, t.surfaceSecondary, GRAPHIC);
}

// ─── X: whole words at every text size (Phase 3C.1) ──────────────────────────
//
// Widths come from the app's own Inter fonts (advance widths in the bundled
// TTFs, size × advance / unitsPerEm).  Kerning is left out; in Inter it only
// narrows text, so these widths are an upper bound.  They are calculations
// for a 375 pt iPhone SE, not simulator measurements.

section('X  Whole words at every text size (iPhone SE, Inter metrics)');
{
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const F = require('../src/utils/textFit');
  const S = require('../src/i18n/strings').STRING_TABLES as Record<string, Record<string, string>>;

  function interAdvance(weight: string) {
    const b = fs.readFileSync(path.join(__dirname, `../node_modules/@expo-google-fonts/inter/${weight}/Inter_${weight}.ttf`));
    const tables: Record<string, number> = {};
    for (let i = 0; i < b.readUInt16BE(4); i++) tables[b.toString('ascii', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16);
    const upem = b.readUInt16BE(tables.head + 18);
    const nMetrics = b.readUInt16BE(tables.hhea + 34);
    const cmap = tables.cmap;
    let groups = -1;
    for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
      const off = cmap + b.readUInt32BE(cmap + 8 + i * 8);
      if (b.readUInt16BE(off) === 12) { groups = off; break; }
    }
    if (groups < 0) throw new Error(`${weight}: no format 12 cmap`);
    const glyph = (c: number) => {
      for (let i = 0; i < b.readUInt32BE(groups + 12); i++) {
        const o = groups + 16 + i * 12;
        if (c >= b.readUInt32BE(o) && c <= b.readUInt32BE(o + 4)) return b.readUInt32BE(o + 8) + c - b.readUInt32BE(o);
      }
      throw new Error(`${weight}: no glyph for U+${c.toString(16)}`);
    };
    return (text: string, size: number, letterSpacing = 0) => [...text].reduce(
      (w, ch) => w + (b.readUInt16BE(tables.hmtx + 4 * Math.min(glyph(ch.codePointAt(0)!), nMetrics - 1)) / upem) * size + letterSpacing, 0);
  }
  const regular = interAdvance('400Regular');
  const medium = interAdvance('500Medium');
  const semi = interAdvance('600SemiBold');
  const bold = interAdvance('700Bold');
  const extra = interAdvance('800ExtraBold');
  const AXXXL = 3.571; // React Native's fontScale at the largest accessibility size
  const longest = (s: string, width: (w: string) => number) => Math.max(0, ...F.wordsOf(s).map(width));

  check('X0 the metrics read real glyphs ("W" wider than "i" in Inter Regular 16)', regular('W', 16) > 2 * regular('i', 16));

  // Fixed copy, capped (utils/textFit caps), in the room it has on an SE.
  const DIALOG = 375 - 2 * 24 - 2 * 32;     // overlay padding, card padding
  const PAGE = 375 - 2 * 24;
  const copy: [string, (w: string) => number, number, number][] = [
    ['quiz.exitTitle', w => extra(w, 20), F.DIALOG_MAX_SCALE.title, DIALOG],
    ['quiz.exitSaved', w => regular(w, 15), F.DIALOG_MAX_SCALE.body, DIALOG],
    ['quiz.exitLost', w => regular(w, 15), F.DIALOG_MAX_SCALE.body, DIALOG],
    ['flashcard.exitTitle', w => extra(w, 22), F.DIALOG_MAX_SCALE.title, DIALOG],
    ['flashcard.exitLeft.other', w => regular(w, 15), F.DIALOG_MAX_SCALE.body, DIALOG],
    ['flashcard.exitResume', w => regular(w, 15), F.DIALOG_MAX_SCALE.body, DIALOG],
    ['flashcard.knowTitle', w => extra(w, 22), F.DIALOG_MAX_SCALE.title, DIALOG],
    ['flashcard.knowBody1', w => regular(w, 15), F.DIALOG_MAX_SCALE.body, DIALOG],
    ['flashcard.knowBody2', w => regular(w, 15), F.DIALOG_MAX_SCALE.body, DIALOG],
    ['summary.title', w => bold(w, 26, -0.3), F.FIXED_COPY_MAX_SCALE, PAGE],
    ['summary.more', w => bold(w, 15), F.FIXED_COPY_MAX_SCALE, PAGE - 2 * 16],
    ['summary.quiz', w => bold(w, 15), F.FIXED_COPY_MAX_SCALE, PAGE - 2 * 16],
    ['summary.home', w => semi(w, 14), F.FIXED_COPY_MAX_SCALE, PAGE],
    ['myWords.emptyTitle', w => bold(w, 20), F.FIXED_COPY_MAX_SCALE, PAGE],
    ['myWords.emptyDesc1', w => regular(w, 16), F.FIXED_COPY_MAX_SCALE, PAGE],
    ['myWords.emptyDesc2', w => regular(w, 16), F.FIXED_COPY_MAX_SCALE, PAGE],
    ['myWords.addFirst', w => bold(w, 17, 0.2), F.FIXED_COPY_MAX_SCALE, PAGE - F.MY_WORDS_BUTTON_CHROME],
    // Uncapped: they fit at the largest size as they are.
    ['summary.note', w => medium(w, 14), AXXXL, PAGE],
    ['summary.noMore', w => medium(w, 14), AXXXL, PAGE],
    // A stat label stacked to the full row (the row choice is measured in the app).
    ['summary.studied', w => medium(w, 13), AXXXL, PAGE - 2 * 16 - 2],
    ['summary.known', w => medium(w, 13), AXXXL, PAGE - 2 * 16 - 2],
  ];
  for (const lang of Object.keys(S)) {
    for (const [key, width, cap, room] of copy) {
      const need = longest(S[lang][key], width) * Math.min(cap, AXXXL);
      check(`X1 ${lang} ${key}: longest word fits at the largest size`, need <= room * F.FIT_MARGIN, `${need.toFixed(1)} pt > ${(room * F.FIT_MARGIN).toFixed(1)} pt`);
    }
  }
  const screens = ['QuizScreen', 'FlashcardScreen', 'MyWordsScreen'].map(f => fs.readFileSync(path.join(__dirname, `../src/screens/${f}.tsx`), 'utf8'));
  check('X1 the screens apply those caps (dialog title / body, fixed copy)',
    /DIALOG_MAX_SCALE\.title/.test(screens[0]) && /DIALOG_MAX_SCALE\.body/.test(screens[0])
    && /DIALOG_MAX_SCALE\.title/.test(screens[1]) && /DIALOG_MAX_SCALE\.body/.test(screens[1]) && /FIXED_COPY_MAX_SCALE/.test(screens[1])
    && /FIXED_COPY_MAX_SCALE/.test(screens[2]));

  // Every built-in word, as a quiz option and as a Word Match tile.
  const { vocabulary } = require('../src/data/vocabulary');
  const meanings: Record<string, string[]> = { tr: vocabulary.map((w: any) => w.translation) };
  for (const l of ['de', 'es', 'fr', 'pt-BR']) {
    const pack = require(`../src/content/packs/${l}.generated`)[`${l.replace('-', '_').toUpperCase()}_PACK`];
    meanings[l] = pack.translations.map((t: any) => t.meaning);
  }
  const terms: string[] = vocabulary.map((w: any) => w.word);
  const SE_ROW = 375 - 2 * 24;
  for (const [lang, list] of [['en terms', terms] as const, ...Object.entries(meanings)]) {
    const widest = Math.max(...list.map(s => longest(s, w => semi(w, 16))));
    const atDefault = F.quizOptionFit([widest], SE_ROW, 1);
    check(`X2 quiz ${lang}: the widest word needs no shrink at the default size (regular row, 16 pt)`, atDefault.scale === 1 && atDefault.layout === 0, `widest ${widest.toFixed(1)} pt`);
    const atMax = F.quizOptionFit([widest * Math.min(AXXXL, 2)], SE_ROW, AXXXL);
    check(`X2 quiz ${lang}: at the largest size one shared size ≥ 16 pt still fits it`, atMax.fits && 32 * atMax.scale >= 16 - 1e-9, `${(32 * atMax.scale).toFixed(1)} pt`);

    const tile = (s: string) => longest(s, w => (list === terms ? semi : regular)(w, 16));
    const widestTile = Math.max(...list.map(tile));
    for (const fsc of [1, AXXXL]) {
      const fit = F.matchBoardFit([widestTile * Math.min(fsc, 1.8)], SE_ROW, fsc);
      check(`X3 Word Match ${lang} at fontScale ${fsc}: the widest word fits a tile without breaking (${(16 * Math.min(fsc, 1.8) * fit.scale).toFixed(1)} pt)`, fit.fits);
    }
  }

  // My Words practice buttons (Button md outline: SemiBold 16, letter spacing 0.1).
  for (const lang of Object.keys(S)) {
    const labels = ['myWords.flashcard', 'myWords.quiz', 'myWords.match'].map(k => semi(S[lang][k], 16, 0.1));
    check(`X4 ${lang} My Words on an SE at the default size: stacked, not broken mid-word`, !F.rowFits(labels, SE_ROW, 3, 8, F.MY_WORDS_BUTTON_CHROME));
    const stackedRoom = (SE_ROW - F.MY_WORDS_BUTTON_CHROME) * F.FIT_MARGIN;
    const words = ['myWords.flashcard', 'myWords.quiz', 'myWords.match'].map(k => longest(S[lang][k], w => semi(w, 16, 0.1)) * AXXXL);
    check(`X4 ${lang} stacked at the largest size, every label word still fits`, Math.max(...words) <= stackedRoom, `${Math.max(...words).toFixed(1)} > ${stackedRoom.toFixed(1)}`);
  }
}

// ─── Summary ──────────────────────────────────────────────────────────────────

console.log(`\n\x1b[1m\x1b[36m══════════════════════════════════════════\x1b[0m`);
console.log(`\x1b[1mTotal: ${passed + failed}\x1b[0m  |  \x1b[32mPass: ${passed}\x1b[0m  |  \x1b[31mFail: ${failed}\x1b[0m`);
console.log(`\x1b[1m\x1b[36m══════════════════════════════════════════\x1b[0m\n`);

if (failed > 0) process.exit(1);
