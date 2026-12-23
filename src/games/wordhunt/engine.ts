// ─── Word Hunt engine (Global 3.0) ───────────────────────────────────────────
//
// Pure: no React Native imports, so scripts/wordhunt-test.ts runs the real
// generator, selection, matching, Turkish casing and save parsing.
//
//   - A puzzle is fully determined by (lang, level, seed, pool, prefer).  A
//     save stores the puzzle itself, so adding words to the collection mid-game
//     never changes the grid being resumed; it is re-validated on load.
//   - Every loop is bounded; a pool that cannot fill the grid gives fewer
//     words, never a hang.
//   - Game points live in Word Hunt only: they are not learning XP, and a
//     found word is not a learned word.

export type GameLang = 'en' | 'tr';
export type Cell = [number, number];

export interface PlacedWord { word: string; cells: Cell[] }
export interface Puzzle { lang: GameLang; level: number; size: number; grid: string[][]; words: PlacedWord[] }

export const ALPHABET: Record<GameLang, string[]> = {
  en: Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
  tr: Array.from('ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ'),
};

interface LevelRule { size: number; words: number; minLen: number; maxLen: number; dirs: Cell[] }

const RIGHT: Cell = [0, 1], DOWN: Cell = [1, 0], LEFT: Cell = [0, -1], UP: Cell = [-1, 0];
const DIAGONALS: Cell[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ALL_DIRS: Cell[] = [RIGHT, DOWN, LEFT, UP, ...DIAGONALS];

export const LEVELS: Record<number, LevelRule> = {
  1: { size: 6, words: 5, minLen: 3, maxLen: 5, dirs: [RIGHT, DOWN] },
  2: { size: 7, words: 6, minLen: 3, maxLen: 6, dirs: [RIGHT, DOWN, LEFT, UP] },
  3: { size: 8, words: 7, minLen: 4, maxLen: 8, dirs: ALL_DIRS },
};
export const MAX_LEVEL = 3;

// ── Text ─────────────────────────────────────────────────────────────────────

/** Letters as grapheme strings (every Turkish letter is one code point after NFC). */
export const letters = (s: string): string[] => Array.from(s);

/**
 * Upper case for the game.  Turkish maps i → İ and ı → I explicitly instead
 * of trusting the JS engine's locale data (Hermes; same rule as quizGenerator).
 */
export function norm(s: string, lang: GameLang): string {
  // The grid has no Â/Î/Û: drop only the circumflex (U+0302), keep ğ ş ç ü ö.
  const n = s.normalize('NFD').replace(/\u0302/g, '').normalize('NFC').trim();
  return lang === 'tr' ? n.replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase() : n.toUpperCase();
}

/** A pack entry usable in the game: alphabet letters only, 3–8 long; else null. */
export function packWord(raw: string, lang: GameLang): string | null {
  const w = norm(raw, lang);
  const ls = letters(w);
  if (ls.length < 3 || ls.length > 8) return null;
  return ls.every(ch => ALPHABET[lang].includes(ch)) ? w : null;
}

const reverse = (w: string) => letters(w).reverse().join('');

// ── Random (deterministic) ───────────────────────────────────────────────────

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Generator ────────────────────────────────────────────────────────────────

const PLACE_TRIES = 60;
const FILL_TRIES = 20;

const inGrid = (r: number, c: number, n: number) => r >= 0 && c >= 0 && r < n && c < n;

/** How many distinct straight lines spell `word` (forward or backward). */
function occurrences(grid: string[][], word: string): number {
  const ls = letters(word), n = grid.length, seen = new Set<string>();
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) for (const [dr, dc] of ALL_DIRS) {
    const cells: string[] = [];
    let i = 0;
    for (; i < ls.length; i++) {
      const rr = r + dr * i, cc = c + dc * i;
      if (!inGrid(rr, cc, n) || grid[rr][cc] !== ls[i]) break;
      cells.push(`${rr},${cc}`);
    }
    if (i === ls.length) seen.add(cells.sort().join(' '));
  }
  return seen.size;
}

export function generate({ lang, level, seed, pool, prefer = [] }: {
  lang: GameLang; level: number; seed: number; pool: string[];
  /** Tried before the pool (the player's collection); skipped if they do not fit. */
  prefer?: string[];
}): Puzzle {
  const rule = LEVELS[level] ?? LEVELS[1];
  const n = rule.size;
  const rnd = mulberry32(seed);

  // Usable, unique words; never one inside another (either way round).
  const usable = (ws: string[]) => ws.map(w => packWord(w, lang)).filter((w): w is string => !!w)
    .filter(w => { const k = letters(w).length; return k >= rule.minLen && k <= rule.maxLen; });
  const first = shuffle(usable(prefer), rnd);
  const ordered = Array.from(new Set([...first, ...shuffle(usable(pool), rnd)]));
  const chosen: string[] = [];
  for (const w of ordered) {
    const clash = chosen.some(o => o.includes(w) || w.includes(o) || o.includes(reverse(w)) || reverse(w).includes(o));
    if (!clash) chosen.push(w);
  }

  const grid: string[][] = Array.from({ length: n }, () => Array(n).fill(''));
  let words: PlacedWord[] = [];
  for (const word of chosen) {
    if (words.length >= rule.words) break;
    const ls = letters(word);
    for (let t = 0; t < PLACE_TRIES; t++) {
      const [dr, dc] = rule.dirs[Math.floor(rnd() * rule.dirs.length)];
      const r0 = Math.floor(rnd() * n), c0 = Math.floor(rnd() * n);
      const cells: Cell[] = ls.map((_, i) => [r0 + dr * i, c0 + dc * i]);
      if (!cells.every(([r, c]) => inGrid(r, c, n))) continue;
      if (!cells.every(([r, c], i) => grid[r][c] === '' || grid[r][c] === ls[i])) continue;
      if (cells.every(([r, c]) => grid[r][c] !== '')) continue; // never wholly over other words
      cells.forEach(([r, c], i) => { grid[r][c] = ls[i]; });
      words.push({ word, cells });
      break;
    }
  }

  // Filler, re-rolled until each target is found exactly once; a word that
  // still repeats is dropped (its letters stay as filler).  Ends because the
  // list only shrinks.
  const empty: Cell[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (grid[r][c] === '') empty.push([r, c]);
  const alpha = ALPHABET[lang];
  const fill = () => { for (const [r, c] of empty) grid[r][c] = alpha[Math.floor(rnd() * alpha.length)]; };
  fill();
  for (let t = 0; t < FILL_TRIES && words.some(w => occurrences(grid, w.word) !== 1); t++) fill();
  while (words.some(w => occurrences(grid, w.word) !== 1)) {
    const bad = words.findIndex(w => occurrences(grid, w.word) !== 1);
    words = words.filter((_, i) => i !== bad);
  }

  return { lang, level: LEVELS[level] ? level : 1, size: n, grid, words };
}

/** Each word spells itself on one straight line inside the grid and appears once. */
export function validate(p: Puzzle): { ok: boolean; reason: string } {
  if (new Set(p.words.map(w => w.word)).size !== p.words.length) return { ok: false, reason: 'a word is listed twice' };
  for (const w of p.words) {
    const ls = letters(w.word);
    if (w.cells.length !== ls.length) return { ok: false, reason: `${w.word}: cell count` };
    if (!w.cells.every(([r, c], i) => inGrid(r, c, p.size) && p.grid[r][c] === ls[i])) {
      return { ok: false, reason: `${w.word}: cells do not spell it` };
    }
    const [dr, dc] = [w.cells[1][0] - w.cells[0][0], w.cells[1][1] - w.cells[0][1]];
    if (!ALL_DIRS.some(([a, b]) => a === dr && b === dc)
      || !w.cells.every(([r, c], i) => r === w.cells[0][0] + dr * i && c === w.cells[0][1] + dc * i)) {
      return { ok: false, reason: `${w.word}: not a straight line` };
    }
    const k = occurrences(p.grid, w.word);
    if (k !== 1) return { ok: false, reason: `${w.word}: found ${k} times` };
  }
  return { ok: true, reason: '' };
}

// ── Selection ────────────────────────────────────────────────────────────────

/** The cell under a touch point in a square grid of `size` points; null outside. */
export function pointToCell(x: number, y: number, size: number, n: number): Cell | null {
  if (!(x >= 0 && y >= 0 && x < size && y < size)) return null;
  const cell = size / n;
  return [Math.floor(y / cell), Math.floor(x / cell)];
}

/** Cells from `start` toward `end`, snapped to the nearest of 8 directions, clipped to the grid. */
export function lineCells(start: Cell, end: Cell, n: number): Cell[] {
  const dr = end[0] - start[0], dc = end[1] - start[1];
  if (dr === 0 && dc === 0) return [start];
  const oct = Math.round(Math.atan2(dr, dc) / (Math.PI / 4));
  const sr = Math.round(Math.sin((oct * Math.PI) / 4)), sc = Math.round(Math.cos((oct * Math.PI) / 4));
  const len = Math.max(0, Math.round((dr * sr + dc * sc) / (sr * sr + sc * sc)));
  const out: Cell[] = [start];
  for (let i = 1; i <= len; i++) {
    const r = start[0] + sr * i, c = start[1] + sc * i;
    if (!inGrid(r, c, n)) break;
    out.push([r, c]);
  }
  return out;
}

/** The remaining word a selected line spells, forward or backward; else null. */
export function matchLine(p: Puzzle, cells: Cell[], found: string[]): string | null {
  if (cells.length < 2) return null;
  const s = cells.map(([r, c]) => p.grid[r]?.[c] ?? '').join('');
  const back = reverse(s);
  const hit = p.words.find(w => !found.includes(w.word) && (w.word === s || w.word === back));
  return hit ? hit.word : null;
}

// ── Score ────────────────────────────────────────────────────────────────────

export const COMBO_WINDOW_MS = 8000;

/** 10 points a letter; a find soon after the last one adds a mild bonus (max ×1.75). */
export function wordPoints(word: string, combo: number): number {
  const mult = Math.min(1 + 0.25 * (Math.max(1, combo) - 1), 1.75);
  return Math.round(10 * letters(word).length * mult);
}

// ── Save (own AsyncStorage key, never the app state) ─────────────────────────

export interface WordHuntSave { v: 1; puzzle: Puzzle; found: string[]; score: number; startedAt: number }

const isCell = (c: unknown): c is Cell =>
  Array.isArray(c) && c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]);

/** A stored game, or null for anything missing, broken or not solvable (→ a new puzzle). */
export function parseSave(raw: string | null | undefined): WordHuntSave | null {
  if (!raw) return null;
  let o: any;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
  const q = o.puzzle;
  if (!q || typeof q !== 'object' || (q.lang !== 'en' && q.lang !== 'tr')) return null;
  if (!Number.isInteger(q.level) || !LEVELS[q.level] || q.size !== LEVELS[q.level].size) return null;
  const n = q.size, alpha = ALPHABET[q.lang as GameLang];
  if (!Array.isArray(q.grid) || q.grid.length !== n
    || !q.grid.every((row: unknown) => Array.isArray(row) && row.length === n
      && row.every(ch => typeof ch === 'string' && alpha.includes(ch)))) return null;
  if (!Array.isArray(q.words) || !q.words.every((w: any) => w && typeof w.word === 'string'
    && Array.isArray(w.cells) && w.cells.length >= 2 && w.cells.every(isCell))) return null;
  const puzzle: Puzzle = {
    lang: q.lang, level: q.level, size: n,
    grid: q.grid.map((row: string[]) => row.slice()),
    words: q.words.map((w: any) => ({ word: w.word, cells: w.cells.map((c: Cell) => [c[0], c[1]] as Cell) })),
  };
  if (!validate(puzzle).ok) return null;
  if (!Array.isArray(o.found) || !o.found.every((w: unknown) => typeof w === 'string')) return null;
  if (!Number.isFinite(o.score) || o.score < 0 || !Number.isFinite(o.startedAt)) return null;
  return { v: 1, puzzle, found: resumeFound(puzzle, o.found), score: o.score, startedAt: o.startedAt };
}

/** Found words that belong to the puzzle, once each. */
export function resumeFound(p: Puzzle, found: string[]): string[] {
  const words = new Set(p.words.map(w => w.word));
  return Array.from(new Set(found.filter(w => words.has(w))));
}
